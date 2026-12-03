import { implicitConversion } from './conversions';
import { Coroutine, type Resumable, type Resumption, type Suspension } from './coroutines';
import { CppException } from './errors';
import type { Expr } from './expr';
import { hasMemberNamed } from './expressionCompiler';
import { destroyTemporaries, initializeAt, type Resolved } from './objectCompiler';
import { overloadedOperator } from './operatorOverloads';
import { parseStatementAt } from './parse';
import { BREAK, type CompiledFunction, type Eval, type Exec, type Frame, RETURN } from './runtime';
import { Scope } from './scopes';
import { endScope, runHandler, StatementCompiler, type StatementMode } from './statementCompiler';
import { fieldOf, findReturnStatement, OTHER_BODIES, type Syntax } from './syntax';
import { type ClassInfo, type FunctionInfo, nonReference, referenceTo, type Type, unqualified } from './types';
import { Box, endLifetime, Ptr, type Store, UNINIT, type Value } from './values';

/** The row of the statements the interpreter writes for a coroutine, which record no steps. */
const HIDDEN_ROW = -1;

/**
 * The prefix of the identifiers in the statements the interpreter writes, which `hiddenStatement` renames to
 * `\0coro <name>` so that no identifier a program writes can name them.
 */
const HIDDEN_PREFIX = '__coro_';

/** The nodes that make a function a coroutine (C++20 [dcl.fct.def.coroutine]p1). */
const SUSPENDING_NODES = new Set(['co_await_expression', 'co_yield_statement']);
const COROUTINE_NODES = new Set([...SUSPENDING_NODES, 'co_return_statement']);

/** The expressions whose operands are evaluated in the order they are written, before the expression itself. */
const OPERAND_EXPRESSIONS = new Set([
  'parenthesized_expression',
  'unary_expression',
  'pointer_expression',
  'cast_expression',
  'named_cast_expression',
  'field_expression',
  'subscript_expression',
  'subscript_argument_list',
  'binary_expression',
  'call_expression',
  'argument_list',
  'initializer_list',
  'compound_literal_expression',
  'new_expression',
]);

const SHORT_CIRCUIT_OPERATORS = new Set(['&&', '||', 'and', 'or']);

/** The expressions that have no side effects, which a `co_await` written after them need not evaluate first. */
const PURE_EXPRESSIONS = new Set([
  'identifier',
  'qualified_identifier',
  'number_literal',
  'string_literal',
  'char_literal',
  'raw_string_literal',
  'concatenated_string',
  'true',
  'false',
  'nullptr',
  'this',
  'parenthesized_expression',
  'field_expression',
  'pointer_expression',
  'unary_expression',
]);

export function isCoroutineCode(node: Syntax): boolean {
  return firstCoroutineNode(node) !== undefined;
}

function firstCoroutineNode(node: Syntax, nodes: ReadonlySet<string> = COROUTINE_NODES): Syntax | undefined {
  if (nodes.has(node.type)) return node;
  if (OTHER_BODIES.has(node.type)) return undefined;
  for (const child of node.children) {
    const found = firstCoroutineNode(child, nodes);
    if (found) return found;
  }
  return undefined;
}

function firstSuspendingNode(node: Syntax): Syntax | undefined {
  return firstCoroutineNode(node, SUSPENDING_NODES);
}

/**
 * Compiles coroutines: their statements run as generators, which suspend where the coroutine does. A statement whose
 * expressions await is compiled as statements the interpreter writes: one that evaluates the operand into a hidden
 * variable, the suspension, and one that evaluates the rest with the result of `await_resume`.
 */
export abstract class CoroutineCompiler extends StatementCompiler {
  private hiddenCount = 0;
  /**
   * The slots of the hidden variables of the statements being lowered, which hold their awaitables, awaiters, results
   * and operands, and which end their lifetime with the statement, as the temporaries they stand for do.
   */
  private readonly hiddenSlots: number[] = [];
  /** The last `await_resume()` call whose prvalue result a hidden variable holds, which `resultInPlace` may undo. */
  private prvalueResult: { piece: Resumable; text: string; call: Syntax } | undefined;
  private promiseClass: ClassInfo | undefined;
  /** The objects of class type that operands evaluated before an operand that awaits designate after it resumes. */
  private readonly objectsReadAfterResuming = new WeakSet<Expr>();
  /** The hidden variables that hold scalar operands evaluated before an operand that awaits, to the operands. */
  private readonly capturedOperands = new WeakMap<Expr, Expr>();

  private readonly resumableMode: StatementMode<Resumable> = {
    statement: (node) => this.resumableStatement(node),
    statements: (nodes) => this.resumableStatements(nodes),
    scopeExit: (run, scope) => resumableScopeExit(run, scope),
    exec: synchronous,
    suspends: isCoroutineCode,
  };

  /**
   * Compiles the body of a coroutine in the context of the function, whose parameters are declared, as the
   * coroutine's frame runs it (C++20 [dcl.fct.def.coroutine]p5).
   */
  protected coroutineFunction(fn: FunctionInfo, body: Syntax): CompiledFunction {
    this.checkCoroutine(fn, body);
    const { row } = body;
    const context = this.context;
    const outerScope = context.scope;
    const savedPromise = this.promiseClass;
    const savedCount = this.hiddenCount;
    this.hiddenCount = 0;
    try {
      const parameterCopies = this.parameterCopies(fn, row);
      const { setup, promiseLocation } = this.promiseSetup(fn, row);
      const statements = this.inScopeWith(this.resumableMode, () => this.resumableStatements(body.children));
      // The frames whose initial suspend point has called `await_resume`.
      const initialResumed = new WeakSet<Frame>();
      const run = coroutineRun({
        initial: this.suspendPoint(`${HIDDEN_PREFIX}promise.initial_suspend()`, row, false, initialResumed),
        initialResumed,
        statements,
        fallsOff: this.hasPromiseMember('return_void')
          ? this.compileStatement(this.hiddenStatement(`${HIDDEN_PREFIX}promise.return_void();`, {}))
          : undefined,
        unhandled: this.compileStatement(this.hiddenStatement(`${HIDDEN_PREFIX}promise.unhandled_exception();`, {})),
        final: this.suspendPoint(`${HIDDEN_PREFIX}promise.final_suspend()`, row, true),
      });
      const [jump] = this.context.gotos;
      if (jump) this.unsupported(jump.row, 'コルーチンの中の goto');
      this.endBody('コルーチンの中の goto');
      const teardown = (frame: Frame, madeCopies = parameterCopies): void => {
        // The promise is destroyed before the parameter copies, which the end of its scope leaves alone.
        const destroyCopies = madeCopies.map((copy) => copy.destroyer(frame));
        endScope(frame, outerScope);
        for (const destroyCopy of destroyCopies.toReversed()) destroyCopy();
      };
      return {
        slotCount: context.slotCount,
        locals: context.locals,
        body: (frame) => {
          let madeCount = 0;
          try {
            for (const copy of parameterCopies) {
              copy.make(frame);
              madeCount++;
            }
            setup(frame);
          } catch (error) {
            // A parameter whose copy was not made still holds the caller's argument, which the caller destroys.
            if (error instanceof CppException) teardown(frame, parameterCopies.slice(0, madeCount));
            throw error;
          }
          // A handle's address, the promise's, designates the promise's storage.
          new Coroutine(frame, promiseLocation(frame).store as Store, run(teardown), teardown).start();
        },
      };
    } finally {
      this.promiseClass = savedPromise;
      this.hiddenCount = savedCount;
    }
  }

  private checkCoroutine(fn: FunctionInfo, body: Syntax): void {
    const { row } = body;
    if (fn.isConstructor || fn.isDestructor || (fn.name === 'main' && !fn.owner))
      this.error((firstCoroutineNode(body) as Syntax).row, `${fn.displayName} はコルーチンにできません。`);
    if (fn.isVariadic) this.error(row, '可変長引数（...）の関数はコルーチンにできません。');
    if (this.context.returnType.kind !== 'class')
      this.error(row, 'コルーチンの戻り値の型には、promise_type を持つクラスを書いてください。');
    const returnStatement = findReturnStatement(body);
    if (returnStatement) this.error(returnStatement.row, 'コルーチンでは return ではなく co_return を使ってください。');
  }

  /**
   * The promise of a coroutine and its handle, as hidden variables, and the setup that makes them and the object the
   * call returns from `get_return_object`.
   */
  private promiseSetup(fn: FunctionInfo, row: number): { setup: (frame: Frame) => void; promiseLocation: Eval<Ptr> } {
    const traits = this.coroutineTraitsArguments(fn);
    const statements = [
      `std::coroutine_traits<${traits}>::promise_type ${HIDDEN_PREFIX}promise;`,
      `auto ${HIDDEN_PREFIX}handle = std::coroutine_handle<decltype(${HIDDEN_PREFIX}promise)>::from_promise(${HIDDEN_PREFIX}promise);`,
    ].map((text) => this.compileStatement(this.hiddenStatement(text, {})));
    const promise = this.hiddenExpression(`${HIDDEN_PREFIX}promise`, row);
    const promiseType = unqualified(promise.type);
    if (promiseType.kind !== 'class') return this.error(row, 'promise_type にはクラスを書いてください。');
    this.promiseClass = promiseType.cls;
    const returnObject = this.copyInitializer(
      this.context.returnType,
      this.hiddenExpression(`${HIDDEN_PREFIX}promise.get_return_object()`, row),
      row,
      false
    );
    return {
      setup: (frame) => {
        for (const statement of statements) statement(frame);
        frame.returnValue = returnObject(frame, undefined, false, 'full-expression');
      },
      promiseLocation: promise.run as Eval<Ptr>,
    };
  }

  /**
   * The copies of the parameters a coroutine's frame keeps, which it moves the arguments of class types into, since
   * the coroutine outlives the call (C++20 [dcl.fct.def.coroutine]p13).
   */
  private parameterCopies(
    fn: FunctionInfo,
    row: number
  ): { make: (frame: Frame) => void; destroyer: (frame: Frame) => () => void }[] {
    return fn.params.flatMap((param, slot) => {
      const { type } = param;
      if (type.kind !== 'class') return [];
      let source: Store | undefined;
      const argument: Expr = { type, isLvalue: true, row, run: () => new Ptr(source as Store, 0) };
      const initialize = this.copyInitializer(type, this.implicitMoveSource(argument, type), row, false);
      const destroy = this.destroyerOf(type, row);
      return [
        {
          make: (frame: Frame) => {
            source = frame.slots[slot] as Store;
            const storage = new Box();
            initializeAt(frame, type, storage.location(0), UNINIT, (target) =>
              initialize(frame, target, false, 'full-expression')
            );
            frame.slots[slot] = storage;
          },
          destroyer: (frame: Frame) => {
            const storage = frame.slots[slot] as Box;
            frame.slots[slot] = undefined;
            return () => {
              destroy?.(frame, storage.value);
              endLifetime(storage);
            };
          },
        },
      ];
    });
  }

  /**
   * The types `std::coroutine_traits` takes for a function, as hidden type names: the return type, the type of the
   * object of a member function, and the parameter types.
   */
  private coroutineTraitsArguments(fn: FunctionInfo): string {
    const types: Type[] = [this.context.returnType];
    const cls = this.context.cls;
    if (cls && !fn.isStatic && !cls.isLambda) {
      const object: Type = { kind: 'class', cls };
      types.push(referenceTo(fn.isConst ? { ...object, isConst: true } : object));
    }
    types.push(...fn.params.map((param) => param.type));
    return types
      .map((type, index) => {
        const name = `traits${index}`;
        this.context.scope.names.set(`\0coro ${name}`, { kind: 'type', type });
        return `${HIDDEN_PREFIX}${name}`;
      })
      .join(', ');
  }

  // Statements -----------------------------------------------------------------------------------------------------

  private resumableStatements(nodes: readonly Syntax[]): Resumable {
    if (!nodes.some((node) => isCoroutineCode(node))) return synchronous(this.compileStatements(nodes));
    for (const node of nodes) {
      if (node.type === 'labeled_statement') this.unsupported(node.row, 'co_await や co_yield があるブロックのラベル');
    }
    const statements = nodes.map((node) => this.resumableStatement(node));
    return function* (frame): Resumption {
      for (const statement of statements) {
        const completion = yield* statement(frame);
        if (completion !== undefined) return completion;
      }
      return;
    };
  }

  private resumableStatement(node: Syntax): Resumable {
    if (!isCoroutineCode(node)) return synchronous(this.compileStatement(node));
    if (node.row >= 0) this.userRow = node.row;
    switch (node.type) {
      case 'compound_statement': {
        return this.inScopeWith(this.resumableMode, () => this.resumableStatements(node.children));
      }
      case 'expression_statement':
      case 'declaration':
      case 'co_yield_statement':
      case 'co_return_statement': {
        return this.loweredStatement(node);
      }
      case 'if_statement': {
        return this.resumableIf(node);
      }
      case 'while_statement': {
        return this.resumableWhile(node);
      }
      case 'do_statement': {
        return this.resumableDo(node);
      }
      case 'for_statement': {
        return this.resumableFor(node);
      }
      case 'for_range_loop': {
        return this.resumableRangeFor(node);
      }
      case 'try_statement': {
        return this.resumableTry(node);
      }
      case 'switch_statement': {
        return this.resumableSwitch(node);
      }
      default: {
        return this.unsupported(node.row, 'この位置の co_await・co_yield・co_return');
      }
    }
  }

  private resumableWhile(node: Syntax): Resumable {
    if (isCoroutineCode(fieldOf(node, 'condition') as Syntax)) return this.awaitingWhile(node);
    const mode = this.resumableMode;
    return this.inScopeWith(mode, () => {
      const { condition, body } = this.whileParts(node, mode);
      return function* (frame): Resumption {
        while (condition(frame)) {
          frame.runtime.spend();
          const completion = yield* body(frame);
          if (completion === BREAK) break;
          if (completion === RETURN) return completion;
        }
        return;
      };
    });
  }

  private resumableDo(node: Syntax): Resumable {
    this.rejectAwaitIn(fieldOf(node, 'condition'), 'ループの条件');
    const { body, condition } = this.doParts(node, this.resumableMode);
    return function* (frame): Resumption {
      do {
        frame.runtime.spend();
        const completion = yield* body(frame);
        if (completion === BREAK) break;
        if (completion === RETURN) return completion;
      } while (condition(frame));
      return;
    };
  }

  private resumableFor(node: Syntax): Resumable {
    const mode = this.resumableMode;
    const initializer = fieldOf(node, 'initializer');
    // `for (init; cond; update) ...` runs as `{ init; for (; cond; update) ... }`, as an `if` with an initializer does.
    if (initializer && isCoroutineCode(initializer)) {
      return this.inScopeWith(mode, () =>
        sequence([mode.statement(asStatement(initializer)), this.resumableFor(withoutChild(node, initializer))])
      );
    }
    for (const field of ['condition', 'update']) this.rejectAwaitIn(fieldOf(node, field), 'for 文の条件・更新');
    const scope = new Scope();
    return this.inScopeWith(
      mode,
      () => {
        const { init, condition, update, body } = this.forParts(node, mode, scope);
        return function* (frame): Resumption {
          init(frame);
          while (condition(frame)) {
            frame.runtime.spend();
            const completion = yield* body(frame);
            if (completion === BREAK) break;
            if (completion === RETURN) return completion;
            update(frame);
          }
          return;
        };
      },
      scope
    );
  }

  private resumableRangeFor(node: Syntax): Resumable {
    const mode = this.resumableMode;
    const initializer = fieldOf(node, 'initializer');
    const range = fieldOf(node, 'right') as Syntax;
    // `for (init; x : range)` runs as `{ init; for (x : range) ... }`, so the initializer runs before a range that awaits.
    if (initializer && (isCoroutineCode(initializer) || isCoroutineCode(range))) {
      return this.inScopeWith(mode, () =>
        sequence([mode.statement(asStatement(initializer)), this.resumableRangeFor(withoutChild(node, initializer))])
      );
    }
    // `for (x : range)` evaluates the range once into `auto&& __range` (C++20 [stmt.ranged]), which may await.
    if (isCoroutineCode(range)) {
      return this.inScopeWith(mode, () => {
        const name = this.hiddenName('range');
        const declaration = this.hiddenStatement(
          `auto&& ${name} = ${HIDDEN_PREFIX}value;`,
          { value: range },
          range.row
        );
        const reference = this.hiddenExpressionSyntax(name, {}, range.row);
        return sequence([mode.statement(declaration), this.resumableRangeFor(replaceChild(node, range, reference))]);
      });
    }
    return this.inScopeWith(mode, () => {
      const { init, start, notDone, advance, enter, body, bodyScope } = this.rangeForParts(node, mode);
      const iteration = resumableScopeExit(function* (frame): Resumption {
        enter(frame);
        return yield* body(frame);
      }, bodyScope);
      return function* (frame): Resumption {
        const completion = init?.(frame);
        if (completion !== undefined) return completion;
        start(frame);
        while (notDone(frame)) {
          frame.runtime.spend();
          const completion = yield* iteration(frame);
          if (completion === BREAK) break;
          if (completion === RETURN) return completion;
          advance(frame);
        }
        return;
      };
    });
  }

  private resumableSwitch(node: Syntax): Resumable {
    const mode = this.resumableMode;
    const clause = fieldOf(node, 'condition') as Syntax;
    const initializer = fieldOf(clause, 'initializer');
    // `switch (init; cond)` runs as `{ init; switch (cond) ... }`, so the initializer runs before a condition that awaits.
    if (initializer && isCoroutineCode(clause)) {
      return this.inScopeWith(mode, () =>
        sequence([
          mode.statement(asStatement(initializer)),
          this.resumableSwitch(replaceChild(node, clause, withoutChild(clause, initializer))),
        ])
      );
    }
    const value = fieldOf(clause, 'value');
    // The condition is evaluated once before the cases, so one that awaits is declared first (into a hidden variable
    // unless it declares one itself), and the switch tests the variable.
    if (value && isCoroutineCode(value)) {
      return this.inScopeWith(mode, () => {
        const declared = value.type === 'declaration' ? declaredName(value) : undefined;
        const name = declared ?? this.hiddenName('condition');
        const reference = this.hiddenExpressionSyntax(name, {}, value.row);
        return sequence([
          mode.statement(this.conditionDeclaration(value, declared ? undefined : name)),
          this.resumableSwitch(replaceChild(node, clause, replaceChild(clause, value, reference))),
        ]);
      });
    }
    return this.inScopeWith(mode, () =>
      this.switchParts(
        node,
        mode,
        (begin, statements) =>
          function* (frame): Resumption {
            const start = begin(frame);
            if (start === undefined) return;
            for (let index = start; index < statements.length; index++) {
              const completion = yield* (statements[index] as Resumable)(frame);
              if (completion === BREAK) return;
              if (completion !== undefined) return completion;
            }
            return;
          }
      )
    );
  }

  /**
   * A switch condition as a declaration statement, since a condition's declaration has no init_declarator:
   * `int a = <value>;`, braced `int a{<element>, ...};`, or, for an expression, `auto <hidden> = <value>;`.
   */
  private conditionDeclaration(value: Syntax, hiddenName: string | undefined): Syntax {
    const initializer = hiddenName ? value : (fieldOf(value, 'value') as Syntax);
    const head = hiddenName ? `auto ${hiddenName} = ` : value.text.slice(0, initializer.start - value.start);
    const isBraced = initializer.type === 'initializer_list';
    const elements = isBraced ? initializer.children : [initializer];
    const holes = elements.map((_, index) => `${HIDDEN_PREFIX}value${index}`).join(', ');
    return this.hiddenStatement(
      `${head}${isBraced ? `{${holes}}` : holes};`,
      Object.fromEntries(elements.map((element, index) => [`value${index}`, element])),
      value.row
    );
  }

  /** A `co_return` in a handler of the coroutine's `try`, which returns without suspending. */
  protected override coReturnStatement(node: Syntax): Exec {
    if (!this.promiseClass) return super.coReturnStatement(node);
    const statement = this.loweredStatement(node);
    return (frame) => {
      const step = statement(frame).next();
      // A handler holds no co_await or co_yield (resumableTry), so the statement completes without suspending.
      if (!step.done) throw new Error('co_return suspended in a handler');
      return step.value;
    };
  }

  private resumableTry(node: Syntax): Resumable {
    for (const clause of node.children.filter((child) => child.type === 'catch_clause')) {
      const awaiting = firstSuspendingNode(clause);
      if (awaiting) return this.error(awaiting.row, 'catch の中では co_await や co_yield を使えません。');
    }
    const { body, matches, handle } = this.tryParts(node, this.resumableMode);
    return function* (frame): Resumption {
      const { tryBlocks } = frame.runtime;
      tryBlocks.push(matches);
      let isActive = true;
      try {
        return yield* body(frame);
      } catch (error) {
        if (!(error instanceof CppException)) throw error;
        tryBlocks.pop();
        isActive = false;
        return handle(frame, error);
      } finally {
        if (isActive) tryBlocks.pop();
      }
    };
  }

  /**
   * A `while` loop whose condition awaits, which awaits again before each test: every iteration runs in a scope of its
   * own, which holds what the condition declares.
   */
  private awaitingWhile(node: Syntax): Resumable {
    const clause = fieldOf(node, 'condition') as Syntax;
    const scope = new Scope();
    const iteration = this.inScopeWith(
      this.resumableMode,
      () => {
        const start = this.hiddenSlots.length;
        const pieces: Resumable[] = [];
        const lowered = this.lowerCondition(pieces, clause);
        const { condition, body } = this.whileParts(replaceChild(node, clause, lowered), this.resumableMode);
        const test = this.fullStatement(
          [
            ...pieces,
            function* (frame): Resumption {
              return condition(frame) ? undefined : BREAK;
            },
          ],
          start
        );
        return function* (frame): Resumption {
          return (yield* test(frame)) ?? (yield* body(frame));
        };
      },
      scope
    );
    return function* (frame): Resumption {
      for (;;) {
        frame.runtime.spend();
        const completion = yield* iteration(frame);
        if (completion === BREAK) break;
        if (completion === RETURN) return completion;
      }
      return;
    };
  }

  private resumableIf(node: Syntax): Resumable {
    const mode = this.resumableMode;
    if (node.all.some((child) => child.type === 'consteval'))
      return this.unsupported(node.row, 'if consteval の中の co_await');
    if (node.all.some((child) => child.type === 'constexpr')) {
      return this.inScopeWith(mode, () => {
        const { init, branch } = this.constexprIfParts(node, mode);
        return function* (frame): Resumption {
          init?.(frame);
          return branch ? yield* branch(frame) : undefined;
        };
      });
    }
    const clause = fieldOf(node, 'condition') as Syntax;
    const initializer = fieldOf(clause, 'initializer');
    // `if (init; cond) ...` runs as `{ init; if (cond) ... }`, so an initializer that awaits is a statement of its own.
    if (initializer && isCoroutineCode(clause)) {
      return this.inScopeWith(mode, () =>
        sequence([
          mode.statement(asStatement(initializer)),
          this.resumableIf(replaceChild(node, clause, withoutChild(clause, initializer))),
        ])
      );
    }
    if (isCoroutineCode(clause)) return this.awaitingIf(node, clause);
    return this.inScopeWith(mode, () => {
      const { init, condition, consequence, alternative } = this.ifParts(node, mode);
      return function* (frame): Resumption {
        init?.(frame);
        if (condition(frame)) return yield* consequence(frame);
        return alternative ? yield* alternative(frame) : undefined;
      };
    });
  }

  /** An `if` statement whose condition awaits, which ends the condition's full-expression before either branch. */
  private awaitingIf(node: Syntax, clause: Syntax): Resumable {
    const mode = this.resumableMode;
    return this.inScopeWith(mode, () => {
      const start = this.hiddenSlots.length;
      const pieces: Resumable[] = [];
      const lowered = this.lowerCondition(pieces, clause);
      const { condition, consequence, alternative } = this.ifParts(replaceChild(node, clause, lowered), mode);
      const test = this.fullStatement(
        [
          ...pieces,
          function* (frame): Resumption {
            return condition(frame) ? undefined : BREAK;
          },
        ],
        start
      );
      return function* (frame): Resumption {
        if ((yield* test(frame)) === undefined) return yield* consequence(frame);
        return alternative ? yield* alternative(frame) : undefined;
      };
    });
  }

  private lowerCondition(pieces: Resumable[], clause: Syntax): Syntax {
    const value = fieldOf(clause, 'value') as Syntax;
    const lower = (node: Syntax): Syntax => this.resultInPlace(pieces, this.lowerExpression(pieces, node));
    if (value.type !== 'declaration') return replaceChild(clause, value, lower(value));
    const initializer = fieldOf(value, 'value') as Syntax;
    return replaceChild(clause, value, replaceChild(value, initializer, lower(initializer)));
  }

  private rejectAwaitIn(node: Syntax | undefined, place: string): void {
    if (node && isCoroutineCode(node)) this.unsupported(node.row, `${place}の中の co_await`);
  }

  /** A statement whose expressions await, as the statements that await and then evaluate the rest. */
  private loweredStatement(node: Syntax): Resumable {
    const start = this.hiddenSlots.length;
    const pieces: Resumable[] = [];
    switch (node.type) {
      case 'expression_statement': {
        const expression = node.children[0] as Syntax;
        const awaited = unparenthesized(expression);
        if (awaited.type === 'co_await_expression') {
          const operand = this.lowerExpression(pieces, awaited.children[0] as Syntax);
          this.awaitPieces(pieces, operand, { transforms: true, row: node.row, keepsResult: false });
        } else {
          const lowered = this.resultInPlace(pieces, this.lowerExpression(pieces, expression));
          pieces.push(synchronous(this.compileStatement(replaceChild(node, expression, lowered))));
        }
        break;
      }
      case 'declaration': {
        const declarators = node.children.filter((child) => child.type === 'init_declarator');
        const awaiting = declarators.filter((declarator) => isCoroutineCode(declarator));
        if (awaiting.length > 1 || (awaiting[0] && awaiting[0] !== declarators[0]))
          this.unsupported(node.row, '2つ目以降の変数の初期化子の co_await');
        const declarator = awaiting[0] as Syntax;
        const value = fieldOf(declarator, 'value') as Syntax;
        const lowered = replaceChild(
          declarator,
          value,
          this.resultInPlace(pieces, this.lowerExpression(pieces, value))
        );
        pieces.push(synchronous(this.compileStatement(replaceChild(node, declarator, lowered))));
        break;
      }
      case 'co_yield_statement': {
        const operand = this.lowerExpression(pieces, node.children[0] as Syntax);
        const yielded = this.hiddenExpressionSyntax(`${HIDDEN_PREFIX}promise.yield_value(${HIDDEN_PREFIX}operand)`, {
          operand,
        });
        this.awaitPieces(pieces, yielded, { transforms: false, row: node.row, keepsResult: false });
        break;
      }
      case 'co_return_statement': {
        const valueNode = node.children[0];
        const lowered = valueNode && this.resultInPlace(pieces, this.lowerExpression(pieces, valueNode));
        const compiled = lowered && lowered.type !== 'initializer_list' ? this.compileExpression(lowered) : undefined;
        const value = compiled ? this.compiledSyntax(compiled) : lowered;
        // A `co_return` of a void expression evaluates it and returns nothing (C++20 [stmt.return.coroutine]p2).
        const returnsValue = value !== undefined && compiled?.type.kind !== 'void';
        if (value && !returnsValue) pieces.push(this.hiddenPiece(`${HIDDEN_PREFIX}value;`, { value }, node.row));
        const text = returnsValue
          ? `${HIDDEN_PREFIX}promise.return_value(${HIDDEN_PREFIX}value);`
          : `${HIDDEN_PREFIX}promise.return_void();`;
        const statement = this.compileStatement(this.hiddenStatement(text, returnsValue ? { value } : {}, node.row));
        pieces.push(function* (frame): Resumption {
          statement(frame);
          return RETURN;
        });
        break;
      }
      default: {
        return this.unsupported(node.row, 'この位置の co_await');
      }
    }
    return this.fullStatement(pieces, start);
  }

  private hasPromiseMember(name: string): boolean {
    return this.promiseClass !== undefined && hasMemberNamed(this.promiseClass, name);
  }

  // Expressions ----------------------------------------------------------------------------------------------------

  /**
   * An expression with its `co_await`s replaced by the results of the statements that await them, which `pieces`
   * receives in the order the expression evaluates its operands: an operand evaluated before one that awaits is
   * evaluated into a hidden variable first, unless evaluating it has no side effects.
   */
  private lowerExpression(pieces: Resumable[], node: Syntax): Syntax {
    if (!isCoroutineCode(node)) return node;
    if (node.type === 'co_await_expression') {
      const operand = this.lowerExpression(pieces, node.children[0] as Syntax);
      return this.awaitPieces(pieces, operand, { transforms: true, row: node.row, keepsResult: true }) as Syntax;
    }
    if (node.type === 'assignment_expression') {
      const left = fieldOf(node, 'left') as Syntax;
      const right = fieldOf(node, 'right') as Syntax;
      // The right operand of an assignment is evaluated before the left one (C++20 [expr.ass]p1).
      const loweredRight = this.lowerExpression(pieces, right);
      if (!isCoroutineCode(left)) return replaceChild(node, right, loweredRight);
      const first = this.readFirst(pieces, loweredRight);
      return replaceChildren(
        node,
        new Map([
          [right, first],
          [left, this.lowerExpression(pieces, left)],
        ])
      );
    }
    if (evaluatesFirstOperandFirst(node)) {
      // The other operands are evaluated after the first one completes, if at all.
      const [first, ...rest] = node.children as [Syntax, ...Syntax[]];
      if (rest.some((child) => isCoroutineCode(child)))
        return this.unsupported(node.row, '&&・||・?:・カンマ演算子の右側の co_await');
      return replaceChild(node, first, this.lowerExpression(pieces, first));
    }
    if (!OPERAND_EXPRESSIONS.has(node.type)) return this.unsupported(node.row, 'この位置の co_await');
    if (node.type === 'call_expression') {
      const callee = fieldOf(node, 'function') as Syntax;
      const args = fieldOf(node, 'arguments') as Syntax;
      // `T(...)` constructs an object, whose constructor's arguments are operands like those of an operator.
      if (this.namedClassTemplate(callee) || this.callTypeTarget(callee))
        return replaceChild(node, args, this.lowerExpression(pieces, args));
      if (isCoroutineCode(args)) {
        const first = this.calledFirst(pieces, this.lowerExpression(pieces, callee));
        return replaceChildren(
          node,
          new Map([
            [callee, first],
            [args, this.lowerArguments(pieces, args, first)],
          ])
        );
      }
    }
    // The type of a cast or a compound literal is no operand.
    const operands = node.children.filter((child) => child.field !== 'type');
    const last = operands.findLastIndex((child) => isCoroutineCode(child));
    const replacements = new Map<Syntax, Syntax>();
    for (const [index, operand] of operands.entries()) {
      if (index > last) break;
      const lowered = this.lowerExpression(pieces, operand);
      replacements.set(operand, index < last ? this.readFirst(pieces, lowered) : lowered);
    }
    return replaceChildren(node, replacements);
  }

  /**
   * The arguments of a call that awaits in an argument other than the first. A scalar argument evaluated before one
   * that awaits and passed by value is read then; an object of class type passed by value is left out, since its
   * parameter would have to be constructed before the suspension.
   */
  private lowerArguments(pieces: Resumable[], args: Syntax, callee: Syntax): Syntax {
    const operands = args.children;
    const last = operands.findLastIndex((child) => isCoroutineCode(child));
    const replacements = new Map<Syntax, Syntax>();
    const reads: { index: number; at: number }[] = [];
    const temporaries: number[] = [];
    for (const [index, operand] of operands.entries()) {
      if (index > last) break;
      const lowered = this.lowerExpression(pieces, operand);
      if (index < last && this.isProgramTemporary(lowered)) temporaries.push(index);
      const first = index < last ? this.evaluatedFirst(pieces, lowered, true) : lowered;
      replacements.set(operand, first);
      if (index < last && (this.readsScalar(first) || this.isClassLvalue(first))) {
        // An lvalue argument passed by reference keeps designating its object; any other value is read now.
        if (this.compileExpression(first).isLvalue) reads.push({ index, at: pieces.length });
        else replacements.set(operand, this.capturedValue(pieces, first, pieces.length));
      }
    }
    if (temporaries.length > 0) {
      // A temporary bound to a reference parameter is the hidden object itself; a by-value one would be moved from it.
      const byValue = this.passesByValue(
        callee,
        operands.map((operand) => replacements.get(operand) ?? operand)
      );
      if (temporaries.some((index) => byValue(index) !== false)) return this.rejectProgramTemporary(args.row);
    }
    if (reads.length > 0) {
      const lowered = operands.map((operand) => replacements.get(operand) ?? operand);
      const byValue = this.passesByValue(callee, lowered);
      for (const { index, at } of reads.toReversed()) {
        const isClassObject = this.isClassLvalue(lowered[index] as Syntax);
        // A library member written natively shows no parameters; libc++ takes class arguments by reference there.
        const passing = byValue(index) ?? (isClassObject && !this.hasKnownCandidates(callee) ? false : undefined);
        if (passing === undefined)
          return this.unsupported(args.row, 'co_await を引数に書いた、引数の渡し方が決まらない関数呼び出し');
        if (passing && isClassObject)
          return this.unsupported(args.row, 'co_await の前の引数で、クラスのオブジェクトを値渡しすること');
        if (passing) replacements.set(operands[index] as Syntax, this.capturedValue(pieces, lowered[index], at));
      }
    }
    return replaceChildren(args, replacements);
  }

  /** Whether the function a callee names has candidates whose parameters are known. */
  private hasKnownCandidates(callee: Syntax): boolean {
    return (this.compileExpression(callee).functions?.candidates.length ?? 0) > 0;
  }

  /**
   * Whether a call passes each argument by value rather than by reference, as every function it may call does, or
   * undefined when they differ or the call's functions are unknown.
   */
  private passesByValue(callee: Syntax, args: readonly Syntax[]): (index: number) => boolean | undefined {
    const calleeExpr = this.compileExpression(callee);
    const argExprs = args.map((arg) => this.compileExpression(arg));
    const viable = (fn: FunctionInfo): FunctionInfo | undefined => {
      const instance = fn.instantiate ? fn.instantiate(argExprs, calleeExpr.functions?.templateArgs) : fn;
      if (!instance || (args.length > instance.params.length && !instance.isVariadic)) return undefined;
      // A function whose parameter an argument cannot convert to is no candidate (std::string's `const char*` ones).
      const converts = argExprs.every(
        (arg, index) =>
          index >= instance.params.length ||
          arg.functions !== undefined ||
          arg.braced !== undefined ||
          implicitConversion(this, arg, (instance.params[index] as { type: Type }).type) !== undefined
      );
      return converts ? instance : undefined;
    };
    const type = unqualified(nonReference(calleeExpr.type));
    const target = type.kind === 'pointer' ? unqualified(type.to) : type;
    const paramLists: (readonly Type[] | undefined)[] = calleeExpr.functions
      ? calleeExpr.functions.candidates.map((fn) => viable(fn)?.params.map((param) => param.type))
      : target.kind === 'function'
        ? [target.params]
        : target.kind === 'class'
          ? (target.cls.methods.get('operator()') ?? []).map((fn) => viable(fn)?.params.map((param) => param.type))
          : [];
    const lists = paramLists.filter((list) => list !== undefined);
    return (index) => {
      const passings = new Set(lists.map((params) => params[index]?.kind !== 'reference'));
      return passings.size === 1 ? passings.has(true) : undefined;
    };
  }

  /** The function a call that awaits in an argument calls: an object whose member it calls is evaluated first. */
  private calledFirst(pieces: Resumable[], callee: Syntax): Syntax {
    if (isPure(callee) || this.compileExpression(callee).functions) return callee;
    if (callee.type === 'field_expression') {
      const object = fieldOf(callee, 'argument') as Syntax;
      return replaceChild(callee, object, this.evaluatedFirst(pieces, object));
    }
    return this.unsupported(callee.row, 'co_await を引数に書いた、この形の関数呼び出し');
  }

  /**
   * An operand evaluated before an operand that awaits, whose value is read then: a scalar is read into a hidden
   * variable unless a parameter of reference type binds it, and an object of class type keeps designating itself,
   * which `copyObject` and `callConversion` reject when they read it.
   */
  private readFirst(pieces: Resumable[], operand: Syntax): Syntax {
    const first = this.evaluatedFirst(pieces, operand);
    if (this.isClassLvalue(first)) {
      const object = this.compileExpression(first);
      this.objectsReadAfterResuming.add(object);
      return this.compiledSyntax(object);
    }
    if (!this.readsScalar(first)) return first;
    const value = this.compileExpression(this.capturedValue(pieces, first, pieces.length));
    this.capturedOperands.set(value, this.compileExpression(first));
    return this.compiledSyntax(value);
  }

  /**
   * An operand evaluated before an operand that awaits, into a hidden variable unless pure; a pure operator expression
   * on an object calls its operator function, whose result is evaluated first too.
   */
  private evaluatedFirst(pieces: Resumable[], operand: Syntax, bindsTemporary = false): Syntax {
    if (isPure(operand) && !this.isClassPrvalue(operand)) return operand;
    if (operand.type === 'initializer_list') return this.unsupported(operand.row, 'co_await の前の {...}');
    // A by-value parameter or operand would be initialized from the object directly, which a hidden variable cannot
    // give; a reference binds the hidden object itself (`bindsTemporary`).
    if (!bindsTemporary && this.isProgramTemporary(operand)) return this.rejectProgramTemporary(operand.row);
    const name = this.hiddenName('operand');
    pieces.push(this.retainingPiece(`auto&& ${name} = ${HIDDEN_PREFIX}value;`, { value: operand }));
    return this.forwarded(name, operand.row);
  }

  /** Whether an operand makes a temporary of a program class, whose extra move is observable (a library one's is not). */
  private isProgramTemporary(operand: Syntax): boolean {
    if (!this.isClassPrvalue(operand)) return false;
    const { type } = this.unevaluated(() => this.compileExpression(operand));
    return type.kind === 'class' && !type.cls.library && !type.cls.isLibrarySource;
  }

  private rejectProgramTemporary(row: number): never {
    return this.unsupported(row, 'co_await の前の値渡しの引数やオペランドで、クラスの一時オブジェクトを作ること');
  }

  protected override convertArguments(resolved: Resolved, args: Expr[]): Expr[] {
    const bound = args.map((arg, index) => {
      const original = this.capturedOperands.get(arg);
      const bindsReference = resolved.fn.params[index]?.type.kind === 'reference';
      return original && bindsReference && !original.isBitField ? original : arg;
    });
    return super.convertArguments(resolved, bound);
  }

  override copyObject(object: Expr, cls: ClassInfo, isCopyInitialization = false): Expr {
    if (this.objectsReadAfterResuming.has(object))
      return this.unsupported(object.row, 'co_await の前のオペランドで、クラスのオブジェクトをコピーすること');
    return super.copyObject(object, cls, isCopyInitialization);
  }

  override callConversion(expr: Expr, fn: FunctionInfo): Expr {
    if (this.objectsReadAfterResuming.has(expr))
      return this.unsupported(expr.row, 'co_await の前のオペランドで、クラスのオブジェクトを変換関数で変換すること');
    return super.callConversion(expr, fn);
  }

  /** Whether an expression gives a scalar value that is no constant, which resuming the coroutine may change. */
  private readsScalar(node: Syntax): boolean {
    const expr = this.compileExpression(node);
    const { kind } = unqualified(nonReference(expr.type));
    return (
      expr.constant === undefined &&
      !expr.functions &&
      kind !== 'class' &&
      kind !== 'array' &&
      kind !== 'function' &&
      kind !== 'void'
    );
  }

  private isClassPrvalue(node: Syntax): boolean {
    const expr = this.compileExpression(node);
    return !expr.isLvalue && unqualified(expr.type).kind === 'class';
  }

  private isClassLvalue(node: Syntax): boolean {
    const expr = this.compileExpression(node);
    return expr.isLvalue && !expr.isXvalue && unqualified(nonReference(expr.type)).kind === 'class';
  }

  /** The value of a scalar lvalue, read into a hidden variable by a statement inserted into `pieces` at `at`. */
  private capturedValue(pieces: Resumable[], lvalue: Syntax, at: number): Syntax {
    const name = this.hiddenName('operand');
    pieces.splice(at, 0, this.hiddenPiece(`auto ${name} = ${HIDDEN_PREFIX}value;`, { value: lvalue }));
    return this.hiddenExpressionSyntax(name, {}, lvalue.row);
  }

  /**
   * The statements of `co_await operand` (C++20 [expr.await]p3): the awaitable, which `await_transform` of the
   * promise makes when it has one, the awaiter, which `operator co_await` makes from it when there is one, the
   * suspension unless the awaiter is ready, and the call of `await_resume`, whose result the returned expression
   * designates when `keepsResult`.
   */
  private awaitPieces(
    pieces: Resumable[],
    operand: Syntax,
    { transforms, row, keepsResult }: { transforms: boolean; row: number; keepsResult: boolean }
  ): Syntax | undefined {
    operand = this.resultInPlace(pieces, operand);
    const awaitable =
      transforms && this.hasPromiseMember('await_transform')
        ? this.hiddenExpressionSyntax(`${HIDDEN_PREFIX}promise.await_transform(${HIDDEN_PREFIX}value)`, {
            value: operand,
          })
        : operand;
    const awaitableName = this.hiddenName('awaitable');
    pieces.push(this.retainingPiece(`auto&& ${awaitableName} = ${HIDDEN_PREFIX}value;`, { value: awaitable }));
    const awaiterName = this.awaiterOf(pieces, awaitableName, row);
    pieces.push(this.suspension(awaiterName, row, false));
    if (!keepsResult) {
      pieces.push(this.hiddenPiece(`${awaiterName}.await_resume();`, {}, row));
      return undefined;
    }
    const call = this.hiddenExpressionSyntax(`${awaiterName}.await_resume()`, {}, row);
    const result = this.compileExpression(call);
    // A void result is no object to bind: the call runs as a statement, and the operand is a void expression.
    if (result.type.kind === 'void') {
      pieces.push(this.hiddenPiece(`${awaiterName}.await_resume();`, {}, row));
      return this.hiddenExpressionSyntax('static_cast<void>(0)', {}, row);
    }
    const resultName = this.hiddenName('result');
    const piece = this.retainingPiece(`auto&& ${resultName} = ${awaiterName}.await_resume();`, {});
    pieces.push(piece);
    if (!result.isLvalue && !result.isXvalue)
      this.prvalueResult = { piece, text: this.forwardedText(resultName), call };
    return this.forwarded(resultName, row);
  }

  /**
   * An expression that uses the prvalue result of the last `co_await` right after the statements that await it: it
   * initializes its destination from the call of `await_resume()` itself, as no copy or move may come between them
   * (C++20 [dcl.init.general]p16.6.1).
   */
  private resultInPlace(pieces: Resumable[], node: Syntax): Syntax {
    const result = this.prvalueResult;
    this.prvalueResult = undefined;
    if (!result || pieces.at(-1) !== result.piece) return node;
    const replaced = replaceHidden(node, result.text, result.call);
    if (replaced === node) return node;
    pieces.pop();
    return replaced;
  }

  /** The awaiter of an awaitable: what its `operator co_await` returns when it has one. */
  private awaiterOf(pieces: Resumable[], awaitableName: string, row: number): string {
    const awaitable = this.compileExpression(this.forwarded(awaitableName, row));
    const overloaded = overloadedOperator(this, ' co_await', [awaitable], row);
    if (!overloaded) return awaitableName;
    const call = this.compiledSyntax(overloaded.expr);
    const name = this.hiddenName('awaiter');
    pieces.push(this.retainingPiece(`auto&& ${name} = ${HIDDEN_PREFIX}value;`, { value: call }));
    return name;
  }

  /** The suspension of `co_await` with an awaiter: `await_ready`, then `await_suspend` once suspended. */
  private suspension(awaiterName: string, row: number, isFinal: boolean): Resumable {
    const ready = this.fullExpression(this.condition(this.hiddenExpression(`${awaiterName}.await_ready()`, row), row));
    const suspendExpr = this.hiddenExpression(`${awaiterName}.await_suspend(${HIDDEN_PREFIX}handle)`, row);
    const suspendType = unqualified(nonReference(suspendExpr.type));
    let result: Suspension['result'];
    if (suspendType.kind === 'void') result = 'void';
    else if (suspendType.kind === 'int' && suspendType.name === 'bool') result = 'bool';
    else if (suspendType.kind === 'class' && this.isLibraryInstance(suspendType.cls, 'coroutine_handle'))
      return this.unsupported(row, 'std::coroutine_handle を返す await_suspend（対称転送）');
    else return this.error(row, 'await_suspend は void・bool・std::coroutine_handle のどれかを返してください。');
    // Not a full-expression of its own: await_suspend may resume the coroutine, whose next statements retain their
    // temporaries in the same frame, and its own temporaries belong to the statement that awaits.
    const awaitSuspend = suspendExpr.run as Eval<Value | Ptr>;
    const suspension: Suspension = { awaitSuspend, result, isFinal };
    return function* (frame): Resumption {
      if (!ready(frame)) yield suspension;
      return;
    };
  }

  /** The initial or the final suspend point, which awaits what a member function of the promise returns. */
  private suspendPoint(text: string, row: number, isFinal: boolean, resumed?: WeakSet<Frame>): Resumable {
    const start = this.hiddenSlots.length;
    const pieces: Resumable[] = [];
    const awaitableName = this.hiddenName('awaitable');
    pieces.push(this.retainingPiece(`auto&& ${awaitableName} = ${text};`, {}));
    const awaiterName = this.awaiterOf(pieces, awaitableName, row);
    pieces.push(this.suspension(awaiterName, row, isFinal));
    if (resumed)
      pieces.push(
        synchronous((frame) => {
          resumed.add(frame);
        })
      );
    pieces.push(this.hiddenPiece(`${awaiterName}.await_resume();`, {}));
    return this.fullStatement(pieces, start);
  }

  /**
   * The pieces of a statement that awaits, which end the lifetimes of the temporaries they retain and of the hidden
   * variables declared since `start` when they complete.
   */
  private fullStatement(pieces: readonly Resumable[], start: number): Resumable {
    const hidden = {
      slots: this.hiddenSlots.splice(start),
      statics: [],
      destructibles: this.context.scope.destructibles,
    };
    const run = sequence(pieces);
    return function* (frame): Resumption {
      const mark = frame.temporaries.length;
      let endsProgram = false;
      try {
        return yield* run(frame);
      } catch (error) {
        if (!(error instanceof CppException)) endsProgram = true;
        throw error;
      } finally {
        if (!endsProgram) {
          destroyTemporaries(frame, mark);
          endScope(frame, hidden);
        }
      }
    };
  }

  // Hidden code ----------------------------------------------------------------------------------------------------

  private hiddenPiece(text: string, holes: Record<string, Syntax | undefined>, row = HIDDEN_ROW): Resumable {
    return synchronous(this.compileStatement(this.hiddenStatement(text, holes, row)));
  }

  /**
   * A declaration the interpreter writes for part of an expression that awaits, whose temporaries live until the end
   * of the statement that awaits, as they would until the end of its full-expression.
   */
  private retainingPiece(text: string, holes: Record<string, Syntax | undefined>): Resumable {
    const { slots } = this.context.scope;
    const first = slots.length;
    const declaration = this.compileStatement(this.hiddenStatement(text, holes));
    this.hiddenSlots.push(...slots.slice(first));
    return synchronous((frame) => {
      const retains = frame.retainsTemporaries;
      frame.retainsTemporaries = true;
      try {
        return declaration(frame);
      } finally {
        frame.retainsTemporaries = retains;
      }
    });
  }

  private hiddenName(kind: string): string {
    return `${HIDDEN_PREFIX}${kind}${this.hiddenCount++}`;
  }

  /** The expression that designates a hidden reference variable as its initializer did: an lvalue or an xvalue. */
  private forwarded(name: string, row: number): Syntax {
    return this.hiddenExpressionSyntax(this.forwardedText(name), {}, row);
  }

  private forwardedText(name: string): string {
    return `static_cast<decltype(${name})&&>(${name})`;
  }

  private hiddenExpression(text: string, row: number): Expr {
    return this.compileExpression(this.hiddenExpressionSyntax(text, {}, row));
  }

  private hiddenExpressionSyntax(text: string, holes: Record<string, Syntax>, row = HIDDEN_ROW): Syntax {
    const statement = this.hiddenStatement(`${text};`, holes, row);
    return statement.children[0] as Syntax;
  }

  /**
   * A statement the interpreter writes, whose identifiers `__coro_name` name the hidden entities `\0coro name`, except
   * those that name a hole, which the given node replaces.
   */
  private hiddenStatement(text: string, holes: Record<string, Syntax | undefined>, row = HIDDEN_ROW): Syntax {
    const fill = (node: Syntax): Syntax => {
      if ((node.type === 'identifier' || node.type === 'type_identifier') && node.text.startsWith(HIDDEN_PREFIX)) {
        const name = node.text.slice(HIDDEN_PREFIX.length);
        const hole = holes[name];
        if (hole) return { ...hole, field: node.field };
        return { ...node, text: `\0coro ${name}` };
      }
      if (node.all.length === 0) return node;
      const all = node.all.map(fill);
      return { ...node, all, children: all.filter((child) => child.isNamed) };
    };
    return fill(parseStatementAt(text, row));
  }
  protected abstract isLibraryInstance(cls: ClassInfo, name: string): boolean;
}

/**
 * The run of a coroutine's body after the setup: the initial suspend point and the body in a handler, the final suspend
 * point, and then the end of the frame. The handler gives `unhandled_exception` an exception from the initial suspend
 * point's `await_resume` or from the body, and passes one raised before that `await_resume` to the caller (C++20
 * [dcl.fct.def.coroutine]p5).
 */
function coroutineRun(parts: {
  initial: Resumable;
  initialResumed: WeakSet<Frame>;
  statements: Resumable;
  fallsOff: Exec | undefined;
  unhandled: Exec;
  final: Resumable;
}): (teardown: (frame: Frame) => void) => Resumable {
  const { initial, initialResumed, statements, fallsOff, unhandled, final } = parts;
  return (teardown) =>
    function* (frame): Resumption {
      const { tryBlocks } = frame.runtime;
      tryBlocks.push(() => initialResumed.has(frame));
      let isActive = true;
      try {
        yield* initial(frame);
        const completion = yield* statements(frame);
        if (completion !== RETURN) fallsOff?.(frame);
      } catch (error) {
        if (!(error instanceof CppException)) throw error;
        tryBlocks.pop();
        isActive = false;
        if (!initialResumed.has(frame)) throw error;
        runHandler(frame, unhandled, error);
      } finally {
        if (isActive) tryBlocks.pop();
      }
      yield* final(frame);
      teardown(frame);
      return;
    };
}

function synchronous(exec: Exec): Resumable {
  return function* (frame): Resumption {
    return exec(frame);
  };
}

function sequence(pieces: readonly Resumable[]): Resumable {
  if (pieces.length === 1) return pieces[0] as Resumable;
  return function* (frame): Resumption {
    for (const piece of pieces) {
      const completion = yield* piece(frame);
      if (completion !== undefined) return completion;
    }
    return;
  };
}

/**
 * Ends the lifetime of a scope's variables when its statements complete, or when the coroutine is destroyed while
 * suspended in them.
 */
function resumableScopeExit(run: Resumable, scope: Scope): Resumable {
  if (scope.slots.length === 0 && scope.statics.length === 0) return run;
  return function* (frame): Resumption {
    let endsProgram = false;
    try {
      return yield* run(frame);
    } catch (error) {
      // Only a caught exception unwinds the stack; other errors end the program where they occur.
      if (!(error instanceof CppException)) endsProgram = true;
      throw error;
    } finally {
      if (!endsProgram) endScope(frame, scope);
    }
  };
}

function evaluatesFirstOperandFirst(node: Syntax): boolean {
  if (node.type === 'conditional_expression' || node.type === 'comma_expression') return true;
  const operator = node.type === 'binary_expression' && node.all.find((child) => child.field === 'operator')?.type;
  return operator !== undefined && operator !== false && SHORT_CIRCUIT_OPERATORS.has(operator);
}

function unparenthesized(node: Syntax): Syntax {
  let current = node;
  while (current.type === 'parenthesized_expression' && current.children.length === 1)
    current = current.children[0] as Syntax;
  return current;
}

function isPure(node: Syntax): boolean {
  if (!PURE_EXPRESSIONS.has(node.type)) return false;
  if (node.type === 'unary_expression' || node.type === 'pointer_expression') {
    const operator = node.all.find((child) => child.field === 'operator')?.type;
    if (operator === '++' || operator === '--') return false;
  }
  return node.children.every((child) => child.type === 'field_identifier' || isPure(child));
}

/** The node with the expression whose text is `text` replaced, or the node itself when it has none. */
function replaceHidden(node: Syntax, text: string, replacement: Syntax): Syntax {
  if (node.text === text) return { ...replacement, field: node.field };
  let changed = false;
  const all = node.all.map((child) => {
    const replaced = replaceHidden(child, text, replacement);
    if (replaced !== child) changed = true;
    return replaced;
  });
  return changed ? { ...node, all, children: all.filter((child) => child.isNamed) } : node;
}

function declaredName(declaration: Syntax): string | undefined {
  let declarator = fieldOf(declaration, 'declarator');
  while (declarator && declarator.type !== 'identifier') declarator = fieldOf(declarator, 'declarator');
  return declarator?.text;
}

function withoutChild(node: Syntax, child: Syntax): Syntax {
  const all = node.all.filter((candidate) => candidate !== child);
  return { ...node, all, children: all.filter((candidate) => candidate.isNamed) };
}

/** An initializer of an `if` or a `for` as a statement: a declaration as it is, an expression as its statement. */
function asStatement(initializer: Syntax): Syntax {
  if (initializer.type === 'init_statement') return initializer.children[0] as Syntax;
  if (initializer.type === 'declaration' || initializer.type.endsWith('_statement')) return initializer;
  return {
    ...initializer,
    type: 'expression_statement',
    field: undefined,
    all: [initializer],
    children: [initializer],
  };
}

function replaceChild(node: Syntax, child: Syntax, replacement: Syntax): Syntax {
  return replaceChildren(node, new Map([[child, replacement]]));
}

function replaceChildren(node: Syntax, replacements: ReadonlyMap<Syntax, Syntax>): Syntax {
  const all = node.all.map((child) => {
    const replacement = replacements.get(child);
    return replacement ? { ...replacement, field: child.field } : child;
  });
  return { ...node, all, children: all.filter((child) => child.isNamed) };
}
