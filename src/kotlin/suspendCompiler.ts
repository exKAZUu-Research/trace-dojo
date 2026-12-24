// code-gauge-allow-file fileNcss -- the file holds one layer of the compiler, whose parts share its state.
import {
  type Block,
  type DestructuringDecl,
  type Expression,
  type ForStatement,
  type FunctionDecl,
  isShortCircuit,
  type LambdaExpression,
  type PropertyDecl,
  type Statement,
} from './ast';
import { restartTailCall } from './bodyCompiler';
import {
  type Compiled,
  convertRepr,
  type ExpressionUse,
  Flow,
  FunctionContext,
  Handoff,
  ReceiverSymbol,
  reprOf,
  Scope,
} from './compilerBase';
import { throwNoWhenBranch } from './controlEvaluation';
import { type FunctionEntry } from './declarationCompiler';
import { erasedArgumentAdapter, instanceOf, returnRepr } from './dispatch';
import { forEachWithPendingWrites } from './flowWrites';
import { LocalCompiler } from './localCompiler';
import {
  type Frame,
  KotlinThrow,
  LoopSignal,
  MISSING,
  ProgramExit,
  ReturnSignal,
  SuspendCall,
  type Suspension,
  UNASSIGNED,
} from './runtime';
import { assignedForm, forAsWhile, hiddenName, propertyStatement, safeCallAsIf, whenAsIf } from './suspendRewrites';
import type { ClassSymbol, FunctionSymbol, VariableSymbol } from './symbols';
import { acceptsInferredUnit, callableParameterType, commonSupertype, lambdaResultHint } from './typeRelations';
import { type FunctionType, hasOpenVariables, isNonNullClass, isNothing, type KType, NOTHING, resolved } from './types';
import { KObject, UNIT, type Value } from './values';

/** A step of a coroutine: what a statement or an expression does, suspending where a suspend call it makes suspends. */
type Gen = (frame: Frame) => Suspension;

interface SuspendCondition {
  gen: Gen;
  whenTrue: Flow;
  whenFalse: Flow;
}

/** The code a suspension cannot reach through, as kotlinc allows suspend calls only outside it. */
const OPAQUE_KINDS = new Set(['lambda', 'anonymousFunction', 'object', 'class', 'function']);

/** Runs a value that may be a suspend call, which the coroutine performs, giving the call's result. */
function* settle(frame: Frame, value: Value, traceRow: number | undefined): Suspension {
  if (!((value as unknown) instanceof SuspendCall)) return value;
  const invocation = (value as unknown as SuspendCall).run(frame);
  if (traceRow === undefined) return yield* invocation;
  const { runtime } = frame;
  let progress = invocation.next();
  try {
    while (!progress.done) {
      const yielded = progress.value;
      runtime.stepYield(frame, traceRow, yielded);
      yield yielded;
      progress = invocation.next();
    }
    return progress.value;
  } finally {
    if (!progress.done) invocation.return(UNIT);
  }
}

function synchronous(evaluate: (frame: Frame) => Value): Gen {
  // oxlint-disable-next-line require-yield -- a step that never suspends is still a coroutine's step.
  return function* (frame) {
    return evaluate(frame);
  };
}

/**
 * Compiles suspend functions and suspend lambdas as coroutines' steps: generators that yield where a suspend call
 * suspends, as `yield` of a sequence builder does. A statement that makes no suspend call compiles as any other; the
 * rest compile here, where a suspend call may be a statement, a variable's initializer, an assignment's value, or a
 * returned value, inside `if`, `when`, `try`, loops, and the lambdas of `repeat` and `forEach`.
 */
export abstract class SuspendCompiler extends LocalCompiler {
  protected compileSuspendFunction(
    entry: FunctionEntry,
    scope: Scope,
    context: FunctionContext,
    defaults: (Eval | undefined)[],
    hiddenEnd: number
  ): void {
    const { decl, symbol } = entry;
    const run = withDefaults(defaults, this.compileSuspendBody(scope, context, decl, symbol));
    const body = context.tailrec ? restartSuspendTailCalls(run, hiddenEnd) : run;
    const { info } = context;
    const local = this.localCapture(symbol.owner, context);
    const none: unknown[] = [];
    symbol.invokeSuspend = (caller, receiver, args, callRow) => {
      const { captured, enclosing } = local?.(caller, instanceOf(symbol, receiver, args)) ?? {
        captured: none,
        enclosing: undefined,
      };
      return caller.runtime.callSuspend(info, caller, captured, receiver, args, callRow, body, enclosing);
    };
    symbol.invoke = suspendOnly(symbol.name);
  }

  /** A local suspend function's body with its parameters' defaults, which its declaration's frame runs as a coroutine's step. */
  protected compileLocalSuspendBody(
    scope: Scope,
    context: FunctionContext,
    decl: FunctionDecl,
    symbol: FunctionSymbol
  ): (frame: Frame) => Suspension {
    this.suspendFunctionNames.add(symbol.name);
    const variables = symbol.params.map((param, index) => {
      const variable = this.newParameter(
        scope,
        context,
        param.name,
        this.parameterValueType(param),
        decl.params[index].row,
        param.inlineMode
      );
      this.flow.assigned.add(variable);
      return variable;
    });
    const hiddenEnd = context.info.slotCount;
    const defaults = this.compileParameterDefaults(decl.params, symbol.params, variables, scope, context);
    context.isSuspend = true;
    symbol.invoke = suspendOnly(symbol.name);
    const body = withDefaults(defaults, this.compileSuspendBody(scope, context, decl, symbol));
    return context.tailrec ? restartSuspendTailCalls(body, hiddenEnd) : body;
  }

  /** A suspend function's body, which returns its value as the function's result representation. */
  private compileSuspendBody(scope: Scope, context: FunctionContext, decl: FunctionDecl, symbol: FunctionSymbol): Gen {
    const body = decl.body as NonNullable<FunctionDecl['body']>;
    context.restrictedScope = this.restrictedScopeOf(scope.receiver);
    let gen: Gen;
    if (body.kind === 'expression') {
      if (symbol.returnType) {
        context.returnType = symbol.returnType;
        context.returnRepr = returnRepr(symbol);
      }
      const value = this.compileSuspendDestination(scope, context, body.expression, symbol.returnType);
      this.finishExpressionBody(symbol, context, resolved(value.type), body.expression.row);
      const convert = this.reprConverter(value.repr, returnRepr(symbol));
      gen = function* (frame) {
        return convert(frame, yield* value.gen(frame));
      };
    } else {
      context.returnType = symbol.returnType as KType;
      context.returnRepr = returnRepr(symbol);
      gen = this.compileSuspendStatements(scope, context, body.block.statements, 'function');
      if (!isNonNullClass(symbol.returnType, this.core.unit) && !this.flow.isDead)
        this.error(body.block.endRow, `関数 ${symbol.name} の最後に return を書いてください。`);
      const statements = gen;
      gen = function* (frame) {
        yield* statements(frame);
        return UNIT;
      };
    }
    return gen;
  }

  // code-gauge-allow functionNcss -- the parts of the construct this function compiles follow one another, and splitting them would only rename them.
  // code-gauge-allow functionCognitiveComplexity -- an inline lambda and a suspend lambda differ only in a few of the parts a lambda has.
  // code-gauge-allow functionParameterCount -- The expected type, contextual flags, and lexical and function scopes are independently needed.
  protected compileSuspendLambda(
    scope: Scope,
    context: FunctionContext,
    lambda: LambdaExpression,
    expected: FunctionType,
    inline = false,
    invokesExactlyOnce = false,
    isSynthetic = false,
    receiverOrigin?: ReceiverSymbol
  ): Compiled {
    // An inline lambda's `return` leaves the function around it, and its `break` the loops around it.
    const returnTarget = inline ? (context.returnTarget ?? (context.isLambda ? undefined : context)) : undefined;
    const lambdaContext = new FunctionContext(
      context,
      true,
      'lambda',
      context.info.isLibrary || isSynthetic,
      returnTarget
    );
    lambdaContext.isSuspend = true;
    lambdaContext.inlineLambda = inline;
    lambdaContext.invokesExactlyOnce = invokesExactlyOnce;
    if (inline) lambdaContext.loops = [...context.loops];
    lambdaContext.label = lambda.label;
    const lambdaScope = new Scope(scope, lambdaContext);
    const params = this.lambdaParameters(scope, lambda, expected.params);
    const receiverType = expected.receiver;
    if (receiverType) lambdaScope.receiver = new ReceiverSymbol(receiverType, lambdaContext, undefined, lambda.label);
    if (lambdaScope.receiver) lambdaScope.receiver.origin = receiverOrigin;
    lambdaContext.restrictedScope = expected.isSuspend
      ? this.restrictedScopeOf(lambdaScope.receiver)
      : suspendScopeOf(context);
    const outerFlow = this.flow;
    this.flow = outerFlow.copy();
    if (!invokesExactlyOnce) this.forgetAssignedIn(scope, lambda.statements);
    const unboxers = params.map((param) => {
      const variable = this.newParameter(lambdaScope, lambdaContext, param.name, param.type, param.row);
      this.flow.assigned.add(variable);
      return erasedArgumentAdapter(variable.type, reprOf(this.core, variable.type), true);
    });
    const expectedReturn = resolved(expected.returnType);
    const returnsUnit = isNonNullClass(expectedReturn, this.core.unit);
    lambdaContext.lambdaResult = {
      expected: hasOpenVariables(expectedReturn) ? undefined : expectedReturn,
      hint: lambdaResultHint(expectedReturn),
      returnsUnit,
      returned: [],
      exits: [],
    };
    let compiledBody: ReturnType<SuspendCompiler['compileSuspendLambdaBody']>;
    try {
      compiledBody = this.compileSuspendLambdaBody(lambdaScope, lambdaContext, lambda.statements, isSynthetic);
    } catch (error) {
      this.flow = outerFlow;
      throw error;
    }
    const { body, resultType, value } = compiledBody;
    this.finishLambdaFlow(lambdaContext, outerFlow);
    const build = this.captureBuilder(context, lambdaContext);
    const { info } = lambdaContext;
    const hasReceiver = receiverType !== undefined;
    const unboxReceiver = receiverType && erasedArgumentAdapter(receiverType, reprOf(this.core, receiverType), true);
    const type: FunctionType = {
      kind: 'function',
      receiver: receiverType,
      params: params.map((param) => param.type),
      returnType: resultType,
      nullable: false,
      isSuspend: true,
    };
    const functionClass = this.core.function;
    return {
      type,
      repr: 'ref',
      calledFunction: isSynthetic ? value?.calledFunction : undefined,
      referenceArguments: isSynthetic ? value?.referenceArguments : undefined,
      eval: (frame) => {
        const env = build(frame);
        return suspendLambdaValue(functionClass, env, params.length + (hasReceiver ? 1 : 0), (caller, args) => {
          const receiver = unboxReceiver?.(caller, args[0]);
          const values = (hasReceiver ? args.slice(1) : args).map((value, index) => unboxers[index](caller, value));
          return caller.runtime.callSuspend(info, caller, env, receiver, values, undefined, body, frame);
        });
      },
    };
  }

  private compileSuspendLambdaBody(
    scope: Scope,
    context: FunctionContext,
    statements: Statement[],
    isSynthetic: boolean
  ): { body: Gen; resultType: KType; value?: SuspendValue } {
    const result = context.lambdaResult;
    if (!result) throw new Error('A suspend lambda needs its result context');
    const { returnsUnit, returned, hint } = result;
    const resultTypeOf = (fallthrough: KType): KType =>
      returnsUnit
        ? this.unitType
        : returned.length === 0
          ? fallthrough
          : commonSupertype([fallthrough, ...returned.map(({ type }) => type)]);
    const last = statements.at(-1);
    if ((returnsUnit && !isSynthetic) || last?.kind !== 'expressionStatement') {
      const execute = this.compileSuspendStatements(scope, context, statements);
      return {
        resultType: resultTypeOf(this.unitType),
        *body(frame) {
          yield* execute(frame);
          return UNIT;
        },
      };
    }
    const before = this.compileSuspendStatements(scope, context, statements.slice(0, -1), 'shared');
    const use = acceptsInferredUnit(this.unitType, result.expected ?? hint) ? 'inferUnit' : false;
    const value = this.compileSuspendValue(scope, context, last.expression, returnsUnit ? undefined : hint, use);
    const convert = this.reprConverter(value.repr, 'ref');
    return {
      resultType: resultTypeOf(value.type),
      value,
      *body(frame) {
        yield* before(frame);
        const produced = yield* value.gen(frame);
        return returnsUnit ? UNIT : convert(frame, produced);
      },
    };
  }

  protected compileSuspendingInlineLambda(
    scope: Scope,
    context: FunctionContext,
    lambda: LambdaExpression,
    expected: FunctionType,
    invokesExactlyOnce: boolean,
    receiverOrigin?: ReceiverSymbol
  ): Compiled | undefined {
    if (this.inlineSuspendProbe || !this.mayYield(scope, lambda.statements, true)) return undefined;
    let suspends = false;
    const failure = this.probeApplicability(
      context,
      (probe) => {
        probe.invokesExactlyOnce = invokesExactlyOnce;
        const observation = { context: probe, suspends: false };
        this.inlineSuspendProbe = observation;
        try {
          this.compileLambda(scope, probe, lambda, expected, true, invokesExactlyOnce, false, receiverOrigin);
        } finally {
          suspends = observation.suspends;
          this.inlineSuspendProbe = undefined;
        }
      },
      true
    );
    if (!suspends) {
      if (failure) throw failure;
      return undefined;
    }
    const compiled = this.compileSuspendLambda(
      scope,
      context,
      lambda,
      expected,
      true,
      invokesExactlyOnce,
      false,
      receiverOrigin
    );
    // Its type is the inline function's parameter type, which calls resolve against.
    return { ...compiled, type: { ...(compiled.type as FunctionType), isSuspend: undefined }, suspending: true };
  }

  private inlineSuspendProbe: { context: FunctionContext; suspends: boolean } | undefined;

  protected noteSuspendCall(context: FunctionContext): void {
    const observation = this.inlineSuspendProbe;
    if (!observation) return;
    for (let current: FunctionContext | undefined = context; current; current = current.parent) {
      if (current === observation.context) {
        observation.suspends = true;
        return;
      }
      if (!current.inlineLambda || current.isProbeRoot) return;
    }
  }

  /** The class of a sequence builder's scope that a suspend context's receiver is, which restricts its suspend calls. */
  private restrictedScopeOf(receiver: ReceiverSymbol | undefined): FunctionContext['restrictedScope'] {
    if (!receiver) return undefined;
    const scopeClass = this.findQualifiedClass(['kotlin', 'sequences', 'SequenceScope']);
    return scopeClass && this.isRestrictedReceiver(receiver.type, scopeClass)
      ? { cls: scopeClass, receiver }
      : undefined;
  }

  // Statements.

  private compileSuspendStatements(
    scope: Scope,
    context: FunctionContext,
    statements: Statement[],
    mode: 'block' | 'function' | 'shared' = 'block'
  ): Gen {
    const firstSlot = context.info.slotCount;
    const blockScope = mode === 'shared' ? scope : new Scope(scope, context);
    const steps: Gen[] = [];
    forEachWithPendingWrites(blockScope, statements, (statement) => {
      steps.push(this.compileSuspendStatement(blockScope, context, statement));
    });
    const run: Gen = function* (frame) {
      for (const step of steps) yield* step(frame);
      return UNIT;
    };
    return mode === 'block' ? releaseScopedSlots(run, firstSlot, context.info.slotCount) : run;
  }

  private compileSuspendBlock(scope: Scope, context: FunctionContext, block: Block): Gen {
    return this.compileSuspendStatements(scope, context, block.statements);
  }

  private compileSuspendStatement(scope: Scope, context: FunctionContext, statement: Statement): Gen {
    if (!this.mayYield(scope, statement)) {
      const exec = this.compileStatement(scope, context, statement);
      return synchronous((frame) => {
        exec(frame);
        return UNIT;
      });
    }
    this.recordExceptionEntry(scope, context, statement);
    switch (statement.kind) {
      case 'expressionStatement': {
        const value = this.compileSuspendValue(scope, context, statement.expression, undefined, true);
        // A statement whose value never comes, as a call of an inline function whose lambda returns, ends the code.
        if (isNothing(resolved(value.type))) this.flow.isDead = true;
        const traceRow = this.recordsExpressionStep(statement) ? statement.row : undefined;
        return this.withSuspendStep(traceRow, value.isCall === true || value.isCreation === true, value.gen, true);
      }
      case 'property': {
        return this.withLocalDeclarationOptIns(scope, statement, () =>
          this.compileSuspendProperty(scope, context, statement)
        );
      }
      case 'assignment': {
        return this.compileSuspendAssignment(scope, context, statement);
      }
      case 'while':
      case 'doWhile': {
        return this.withLoopAnnotations(scope, statement, () => this.compileSuspendLoop(scope, context, statement));
      }
      case 'for': {
        return this.withLoopAnnotations(scope, statement, () => this.compileSuspendFor(scope, context, statement));
      }
      case 'destructuring': {
        return this.withLocalDeclarationOptIns(scope, statement, () =>
          this.compileSuspendDestructuring(scope, context, statement)
        );
      }
      default: {
        return this.unsupportedSuspension(statement.row);
      }
    }
  }

  private compileSuspendDestructuring(scope: Scope, context: FunctionContext, statement: DestructuringDecl): Gen {
    const holder = hiddenName('destructured');
    const run = this.compileSuspendStatements(
      scope,
      context,
      [
        propertyStatement(statement.row, holder, statement.initializer),
        { ...statement, initializer: { kind: 'name', row: statement.row, name: holder } },
      ],
      'shared'
    );
    const { slot } = scope.variables.get(holder) as VariableSymbol;
    return releaseScopedSlots(run, slot, slot + 1);
  }

  private compileSuspendProperty(scope: Scope, context: FunctionContext, statement: PropertyDecl): Gen {
    if (statement.delegate) {
      const held = hiddenName('delegate');
      const run = this.compileSuspendStatements(
        scope,
        context,
        [
          propertyStatement(statement.row, held, statement.delegate),
          { ...statement, delegate: { kind: 'name', row: statement.row, name: held } },
        ],
        'shared'
      );
      const { slot } = scope.variables.get(held) as VariableSymbol;
      return releaseScopedSlots(run, slot, slot + 1);
    }
    if (!statement.initializer) return this.unsupportedSuspension(statement.row);
    const declared = this.validateLocalProperty(scope, statement);
    const value = this.compileSuspendValue(scope, context, statement.initializer, declared);
    const run = this.applySuspendValue(value, (result) =>
      this.initializeLocalProperty(scope, context, statement, declared, result)
    );
    return this.withSuspendStep(statement.isSynthetic ? undefined : statement.row, value.isCreation === true, run);
  }

  private applySuspendValue(value: SuspendValue, finish: (result: Compiled) => (frame: Frame) => void): Gen {
    const held = new Handoff<Value>();
    const write = finish({ ...value, eval: () => held.get() });
    return function* (frame) {
      const result = yield* value.gen(frame);
      held.run(frame, result, () => write(frame));
      return UNIT;
    };
  }

  private withSuspendWriteStep(row: number | undefined, name: string | undefined, value: SuspendValue, run: Gen): Gen {
    return this.withSuspendStep(name?.startsWith('\0') ? undefined : row, value.isCreation === true, run);
  }

  private withSuspendStep(row: number | undefined, onlyCalls: boolean, run: Gen, isExpressionStatement = false): Gen {
    const traceRow = this.recordsSteps && !this.file.isLibrary ? row : undefined;
    return function* (frame) {
      const { runtime } = frame;
      runtime.spend();
      const { steps, sequenceTrace } = runtime;
      const mark = steps.statementMark();
      const result = yield* run(frame);
      if (traceRow !== undefined) {
        const resumed =
          isExpressionStatement && runtime.sequenceTrace !== sequenceTrace ? runtime.sequenceTrace?.resumed : undefined;
        const showedSuspension = resumed !== undefined;
        const showsState = showedSuspension && resumed.mark === steps.statementMark() ? resumed.isCurrent : undefined;
        steps.completeStatement(traceRow, onlyCalls || showedSuspension, mark, showsState);
      }
      return result;
    };
  }

  private compileSuspendFor(scope: Scope, context: FunctionContext, statement: ForStatement): Gen {
    if (!this.mayYield(scope, statement.body) || this.hasSynchronousProgressionBody(scope, context, statement)) {
      const iterable = this.compileSuspendValue(scope, context, statement.iterable, undefined);
      return this.applySuspendValue(iterable, (value) => this.compileFor(scope, context, statement, value));
    }
    const firstSlot = context.info.slotCount;
    const iteratorScope = new Scope(scope, context);
    const { initializer, loop, element } = forAsWhile(statement);
    const prepare = this.compileSuspendStatement(iteratorScope, context, initializer);
    const run = this.compileSuspendLoop(iteratorScope, context, loop, { variable: statement.variable, next: element });
    const iterate: Gen = function* (frame) {
      yield* prepare(frame);
      return yield* run(frame);
    };
    return releaseScopedSlots(iterate, firstSlot, context.info.slotCount);
  }

  private hasSynchronousProgressionBody(scope: Scope, context: FunctionContext, statement: ForStatement): boolean {
    if (this.inlineSuspendProbe) return false;
    let synchronous = false;
    const failure = this.probeApplicability(
      context,
      (probe) => {
        const iterable = this.compileExpression(scope, probe, statement.iterable);
        if (!this.progressionOf(iterable.type)) return;
        const observation = { context: probe, suspends: false };
        this.inlineSuspendProbe = observation;
        try {
          this.compileFor(scope, probe, statement, iterable);
          synchronous = !observation.suspends;
        } finally {
          this.inlineSuspendProbe = undefined;
        }
      },
      true
    );
    return !failure && synchronous;
  }

  // code-gauge-allow functionNcss -- the parts of the construct this function compiles follow one another, and splitting them would only rename them.
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private compileSuspendLoop(
    scope: Scope,
    context: FunctionContext,
    statement: Extract<Statement, { kind: 'while' | 'doWhile' }>,
    iteration?: { variable: ForStatement['variable']; next: Expression }
  ): Gen {
    this.forgetAssignedIn(scope, [...statement.body.statements]);
    this.forgetAssignedIn(scope, statement.condition);
    const loop = this.newLoop(scope, statement.label);
    const isDoWhile = statement.kind === 'doWhile';
    const bodyScope = new Scope(scope, context);
    const tests: { exit?: Flow } = {};
    const compileTest = (testScope: Scope): Gen => {
      const tested = this.withLoopCondition(context, loop, isDoWhile, () =>
        this.compileSuspendCondition(testScope, context, statement.condition, true)
      );
      tests.exit = tested.whenFalse;
      this.flow = tested.whenTrue;
      return tested.gen;
    };
    let condition = isDoWhile ? undefined : compileTest(scope);
    const firstSlot = context.info.slotCount;
    const bind = iteration && this.compileSuspendIteration(bodyScope, context, iteration, statement.row);
    context.loops.push(loop);
    let body: Gen;
    try {
      // A do-while's condition sees the variables its body declares.
      body = this.compileSuspendStatements(
        bodyScope,
        context,
        statement.body.statements,
        isDoWhile ? 'shared' : 'block'
      );
    } finally {
      context.loops.pop();
    }
    this.flow = Flow.merge([this.flow, ...loop.continues.splice(0)]);
    if (isDoWhile) condition = compileTest(bodyScope);
    this.checkLoopBackEdge(loop, Flow.merge([this.flow, ...loop.continues]));
    // The loop ends where its condition is false, as far as the flow can tell, or where it breaks.
    const { exit } = tests;
    this.flow = Flow.merge([exit ?? this.flow, ...loop.breaks]);
    const test = condition as Gen;
    const { identity } = loop;
    const iterationBody: Gen = function* (frame) {
      try {
        if (bind) yield* bind(frame);
        yield* body(frame);
      } catch (error) {
        if (!(error instanceof LoopSignal) || error.loop !== identity) throw error;
        if (error.isBreak) return false;
      }
      if (!isDoWhile) return true;
      while (true) {
        try {
          return (yield* test(frame)) as boolean;
        } catch (error) {
          if (!(error instanceof LoopSignal) || error.loop !== identity) throw error;
          if (error.isBreak) return false;
          frame.runtime.spend();
        }
      }
    };
    const iterate =
      isDoWhile || bind ? releaseScopedSlots(iterationBody, firstSlot, context.info.slotCount) : iterationBody;
    return function* (frame) {
      // `do { } while (c)` tests only after each run of its body, `while (c) { }` only before.
      while (isDoWhile || ((yield* test(frame)) as boolean)) {
        frame.runtime.spend();
        if (!(yield* iterate(frame))) break;
      }
      return UNIT;
    };
  }

  private compileSuspendIteration(
    scope: Scope,
    context: FunctionContext,
    iteration: { variable: ForStatement['variable']; next: Expression },
    row: number
  ): Gen {
    const next = this.compileSuspendValue(scope, context, iteration.next, undefined);
    const write = this.compileLoopBinding(scope, context, iteration.variable, next.type, next.repr, row);
    return function* (frame) {
      write(frame, yield* next.gen(frame));
      return UNIT;
    };
  }

  // Expressions.

  // code-gauge-allow functionCognitiveComplexity -- Short-circuit evaluation preserves flow and suspension order together.
  private compileSuspendCondition(
    scope: Scope,
    context: FunctionContext,
    expression: Expression,
    usesConstantReachability = false
  ): SuspendCondition {
    if (expression.annotations?.length) {
      return this.withExpressionAnnotations(scope, expression, () =>
        this.compileSuspendCondition(
          scope,
          context,
          { ...expression, annotations: undefined },
          usesConstantReachability
        )
      );
    }
    if (!this.mayYield(scope, expression)) {
      const tested = this.compileCondition(scope, context, expression);
      const whenTrue = this.withNarrowing(this.flow, tested.whenTrue);
      const whenFalse = this.withNarrowing(this.flow, tested.whenFalse);
      whenTrue.isDead ||= usesConstantReachability && tested.compiled.constant === false;
      whenFalse.isDead ||= usesConstantReachability && tested.compiled.constant === true;
      return { gen: synchronous(tested.compiled.eval), whenTrue, whenFalse };
    }
    if (expression.kind === 'parenthesized') return this.compileSuspendCondition(scope, context, expression.expression);
    if (
      expression.kind === 'prefix' &&
      expression.operator === '!' &&
      isNonNullClass(
        this.probeResultType(context, (probe) => this.compileExpression(scope, probe, expression.operand)),
        this.core.boolean
      )
    ) {
      const { gen, whenTrue, whenFalse } = this.compileSuspendCondition(scope, context, expression.operand);
      return {
        *gen(frame) {
          return !(yield* gen(frame));
        },
        whenTrue: whenFalse,
        whenFalse: whenTrue,
      };
    }
    if (isShortCircuit(expression) && expression.operator !== '?:') {
      const left = this.compileSuspendCondition(scope, context, expression.left);
      const isAnd = expression.operator === '&&';
      this.flow = isAnd ? left.whenTrue : left.whenFalse;
      const right = this.compileSuspendCondition(scope, context, expression.right);
      return {
        *gen(frame) {
          const result = (yield* left.gen(frame)) as boolean;
          return result === isAnd ? yield* right.gen(frame) : result;
        },
        whenTrue: isAnd ? right.whenTrue : Flow.merge([left.whenTrue, right.whenTrue]),
        whenFalse: isAnd ? Flow.merge([left.whenFalse, right.whenFalse]) : right.whenFalse,
      };
    }
    return this.compileSuspendingTest(scope, context, expression);
  }

  private compileSuspendingTest(scope: Scope, context: FunctionContext, expression: Expression): SuspendCondition {
    let facts: Compiled['narrowing'];
    this.probeApplicability(
      context,
      (probe) => {
        facts = this.compileCondition(scope, probe, expression).compiled.narrowing;
      },
      true
    );
    const { gen } = this.compileSuspendDestination(scope, context, expression, this.core.boolean.type);
    return {
      gen,
      whenTrue: facts ? this.withNarrowing(this.flow, facts.whenTrue) : this.flow.copy(),
      whenFalse: facts ? this.withNarrowing(this.flow, facts.whenFalse) : this.flow.copy(),
    };
  }

  // code-gauge-allow functionCognitiveComplexity -- one case per kind of expression that suspends in its own way.
  // code-gauge-allow functionNcss -- one case per kind of expression that suspends in its own way.
  private compileSuspendValue(
    scope: Scope,
    context: FunctionContext,
    expression: Expression,
    expected: KType | undefined,
    use: ExpressionUse = false
  ): SuspendValue {
    if (expression.annotations?.length) {
      return this.withExpressionAnnotations(
        scope,
        expression,
        () => this.compileSuspendValue(scope, context, { ...expression, annotations: undefined }, expected, use),
        expected
      );
    }
    switch (expression.kind) {
      case 'parenthesized': {
        const innerUse = use === true || use === 'discardValue' ? 'discardValue' : false;
        return this.compileSuspendValue(scope, context, expression.expression, expected, innerUse);
      }
      case 'call': {
        if (this.isYieldingSafeCall(scope, expression)) {
          const call = this.compileSuspendValue(scope, context, safeCallAsIf(expression), expected, use);
          return { ...call, isCall: true };
        }
        return this.compileHoisted(scope, context, expression, expected);
      }
      case 'binary': {
        if (isShortCircuit(expression) && this.mayYield(scope, expression.right))
          return this.compileBranchValue(scope, context, expression, expected);
        return this.compileHoisted(scope, context, expression, expected);
      }
      case 'if': {
        if (use !== true) return this.compileBranchValue(scope, context, expression, expected, use);
        const condition = this.compileSuspendCondition(scope, context, expression.condition);
        this.flow = condition.whenTrue;
        const thenBranch = this.compileSuspendBlock(scope, context, expression.thenBranch);
        const afterThen = this.flow;
        this.flow = condition.whenFalse;
        if (expression.elseIsUnreachable) this.flow.isDead = true;
        const elseBranch = expression.elseBranch
          ? this.compileSuspendBlock(scope, context, expression.elseBranch)
          : synchronous(expression.elseIsUnreachable ? throwNoWhenBranch : () => UNIT);
        this.flow = Flow.merge([afterThen, this.flow]);
        return {
          *gen(frame) {
            const branch = (yield* condition.gen(frame)) as boolean;
            return yield* (branch ? thenBranch : elseBranch)(frame);
          },
          type: this.unitType,
          repr: 'ref',
        };
      }
      case 'when': {
        if (use !== true) return this.compileBranchValue(scope, context, expression, expected, use);
        const { exhaustiveWhen } = this.probeSuspendBranch(scope, context, expression, undefined, use);
        return {
          gen: this.compileSuspendStatements(scope, context, whenAsIf(expression, exhaustiveWhen === true)),
          type: this.unitType,
          repr: 'ref',
        };
      }
      case 'try': {
        if (use !== true) return this.compileBranchValue(scope, context, expression, expected, use);
        return this.compileSuspendTry(scope, context, expression);
      }
      case 'return': {
        return this.compileSuspendReturn(scope, context, expression);
      }
      default: {
        return this.compileHoisted(scope, context, expression, expected);
      }
    }
  }

  /**
   * The value of an `if`, `when`, `try`, or short-circuit expression whose branches suspend: its type is the one the
   * expression has, and its branches run as statements that end by assigning their values to a variable it reads.
   */
  private compileBranchValue(
    scope: Scope,
    context: FunctionContext,
    expression: Expression,
    expected: KType | undefined,
    use: Exclude<ExpressionUse, true> = false
  ): SuspendValue {
    const compiled = this.probeSuspendBranch(scope, context, expression, expected, use);
    if (compiled.inferredUnit || use === 'discardValue')
      return this.compileSuspendValue(scope, context, expression, undefined, true);
    const { type } = compiled;
    const firstSlot = context.info.slotCount;
    const holderScope = new Scope(scope, context);
    const name = hiddenName('value');
    const variable = this.newVariable(holderScope, context, name, type, true, expression.row);
    const target: Expression = { kind: 'name', row: expression.row, name };
    const statements = assignedForm(
      expression,
      (value) => ({ kind: 'assignment', isSynthetic: true, row: value.row, operator: '=', target, value }),
      compiled.exhaustiveWhen === true
    );
    const run = this.compileSuspendStatements(holderScope, context, statements, 'shared');
    this.flow.assigned.add(variable);
    const { read } = this.variableAccess(context, variable);
    const evaluate: Gen = function* (frame) {
      yield* run(frame);
      return read(frame);
    };
    return {
      gen: releaseScopedSlots(evaluate, firstSlot, context.info.slotCount),
      type,
      repr: reprOf(this.core, type),
    };
  }

  private probeSuspendBranch(
    scope: Scope,
    context: FunctionContext,
    expression: Expression,
    expected: KType | undefined,
    use: ExpressionUse
  ): Compiled {
    let compiled: Compiled | undefined;
    const error = this.probeApplicability(
      context,
      (probe) => {
        compiled = this.compileAny(scope, probe, expression, expected, use);
      },
      true
    );
    if (error) throw error;
    if (!compiled) throw new Error('A branch probe must produce a compiled expression');
    return compiled;
  }

  /**
   * An assignment whose value or target suspends, as the statements that give its target's receiver and indices,
   * then its value, to variables, in kotlinc's order, before the assignment itself.
   */
  // code-gauge-allow functionNcss -- Target preparation, value evaluation, and tracing share the evaluation order.
  private compileSuspendAssignment(
    scope: Scope,
    context: FunctionContext,
    statement: Extract<Statement, { kind: 'assignment' }>
  ): Gen {
    const { row } = statement;
    if (statement.operator === '=' && statement.target.kind === 'index') {
      const write = this.indexedWrite(statement.target, statement.value, row);
      const value = this.compileSuspendValue(scope, context, write, undefined, true);
      return this.withSuspendStep(row, value.isCreation === true, value.gen);
    }
    const before: Statement[] = [];
    const held = (expression: Expression, type?: KType): Expression => {
      if (expression.kind === 'this' || expression.kind === 'super') return expression;
      return this.holdSuspendPart(expression, before, type);
    };
    let { target } = statement;
    if (target.kind === 'member') {
      if (target.isSafe) return this.compileSafeSuspendAssignment(scope, context, statement, target);
      const qualifier = this.compileQualifier(scope, target.receiver);
      if (qualifier?.kind !== 'package') target = { ...target, receiver: held(target.receiver) };
    } else if (target.kind === 'index') {
      const types = this.probeIndexArgumentTypes(scope, context, target);
      target = {
        ...target,
        receiver: held(target.receiver),
        indices: target.indices.map((index, position) => held(index, types[position])),
      };
    }
    const savedTarget = statement.operator === '=' ? undefined : held(target);
    const assignment = { ...statement, target };
    if (!savedTarget && before.length === 0) return this.compileSuspendStore(scope, context, assignment);
    const firstSlot = context.info.slotCount;
    const assignmentScope = new Scope(scope, context);
    const prepare = this.compileSuspendStatements(assignmentScope, context, before, 'shared');
    const assign = savedTarget
      ? this.compilePreparedCompoundAssignment(assignmentScope, context, assignment, savedTarget)
      : this.compileSuspendStore(assignmentScope, context, assignment);
    const run: Gen = function* (frame) {
      yield* prepare(frame);
      yield* assign(frame);
      return UNIT;
    };
    return releaseScopedSlots(run, firstSlot, context.info.slotCount);
  }

  private compileSafeSuspendAssignment(
    scope: Scope,
    context: FunctionContext,
    statement: Extract<Statement, { kind: 'assignment' }>,
    target: Extract<Expression, { kind: 'member' }>
  ): Gen {
    const { row } = statement;
    const firstSlot = context.info.slotCount;
    const assignmentScope = new Scope(scope, context);
    const name = hiddenName('receiver');
    const receiver: Expression = { kind: 'name', row, name };
    const prepare = this.compileSuspendStatement(
      assignmentScope,
      context,
      propertyStatement(row, name, target.receiver)
    );
    const condition = this.compileSuspendCondition(assignmentScope, context, {
      kind: 'binary',
      row,
      operator: '!=',
      left: receiver,
      right: { kind: 'null', row },
    });
    this.flow = condition.whenTrue;
    const assignment = { ...statement, target: { ...target, receiver, isSafe: false } };
    const guard: Gen = function* (frame) {
      yield* prepare(frame);
      frame.runtime.spend();
      return yield* condition.gen(frame);
    };
    let run: Gen;
    if (statement.operator === '=') {
      this.recordExceptionEntry(assignmentScope, context, assignment);
      run = this.compileSuspendStore(assignmentScope, context, assignment, guard);
    } else {
      const assign = this.compileSuspendStatement(assignmentScope, context, assignment);
      const skip = this.withSuspendStep(
        statement.isSynthetic ? undefined : row,
        false,
        synchronous(() => UNIT)
      );
      run = function* (frame) {
        const branch = (yield* guard(frame)) ? assign : skip;
        return yield* branch(frame);
      };
    }
    this.flow = Flow.merge([this.flow, condition.whenFalse]);
    return releaseScopedSlots(run, firstSlot, context.info.slotCount);
  }

  private compilePreparedCompoundAssignment(
    scope: Scope,
    context: FunctionContext,
    statement: Extract<Statement, { kind: 'assignment' }>,
    savedTarget: Expression
  ): Gen {
    const operandType = this.compoundOperandType(scope, context, statement, savedTarget);
    const before: Statement[] = [];
    const value = this.holdSuspendPart(statement.value, before, operandType);
    const prepareOperand = this.compileSuspendStatements(scope, context, before, 'shared');
    const assign = this.withStep(
      statement.row,
      this.compileCompoundAssignment(scope, context, { ...statement, value }, savedTarget).assign,
      false
    );
    return function* (frame) {
      yield* prepareOperand(frame);
      assign(frame);
      return UNIT;
    };
  }

  private compoundOperandType(
    scope: Scope,
    context: FunctionContext,
    statement: Extract<Statement, { kind: 'assignment' }>,
    savedTarget: Expression
  ): KType | undefined {
    let type: KType | undefined;
    const error = this.withUseSiteChecksDeferred(true, () =>
      this.probeApplicability(
        context,
        (probe) => {
          type = this.compileCompoundAssignment(scope, probe, statement, savedTarget).operandType;
        },
        true
      )
    );
    if (error) throw error;
    return type;
  }

  private compileSuspendStore(
    scope: Scope,
    context: FunctionContext,
    statement: Extract<Statement, { kind: 'assignment' }>,
    guard?: Gen
  ): Gen {
    const { row, target } = statement;
    const place = this.compilePlace(scope, context, target, row, 'assignment');
    const value = this.compileSuspendValue(scope, context, statement.value, place.type);
    const assign = this.applySuspendValue(value, (result) => this.assignToPlace(statement, place, result));
    const run: Gen = guard
      ? function* (frame) {
          return (yield* guard(frame)) ? yield* assign(frame) : UNIT;
        }
      : assign;
    const traceRow = statement.isSynthetic ? undefined : row;
    return this.withSuspendWriteStep(traceRow, target.kind === 'name' ? target.name : undefined, value, run);
  }

  /** A safe call settles its arguments and result only on the non-null path. */
  private isYieldingSafeCall(scope: Scope, call: Extract<Expression, { kind: 'call' }>): boolean {
    return (
      call.callee.kind === 'member' &&
      call.callee.isSafe &&
      (this.isSuspendingCall(scope, call) ||
        this.mayYield(scope, call.args) ||
        this.mayYield(scope, call.trailingLambda))
    );
  }

  /**
   * An expression whose parts make suspend calls, which run first, each into a variable that the expression then
   * reads, so that only the expression itself, when it is a suspend call, suspends as it ends.
   */
  private compileHoisted(
    scope: Scope,
    context: FunctionContext,
    expression: Expression,
    expected: KType | undefined
  ): SuspendValue {
    const before: Statement[] = [];
    const preparation = { receiverSteps: 0 };
    const rewritten = this.hasNestedSuspension(scope, expression)
      ? this.hoistParts(scope, expression, before, expected, preparation)
      : expression;
    const firstSlot = context.info.slotCount;
    const hoistScope = new Scope(scope, context);
    const prepareReceiver = this.compileSuspendStatements(
      hoistScope,
      context,
      before.slice(0, preparation.receiverSteps),
      'shared'
    );
    const prepareArgs = this.compileSuspendStatements(
      hoistScope,
      context,
      before.slice(preparation.receiverSteps),
      'shared'
    );
    const tailrec = context.tailrec;
    if (rewritten !== expression && tailrec?.calls.has(expression))
      context.tailrec = { ...tailrec, calls: new Set([...tailrec.calls, rewritten]) };
    let compiled: Compiled;
    try {
      compiled = this.compileExpression(hoistScope, context, rewritten, expected);
    } finally {
      context.tailrec = tailrec;
    }
    const evaluate = compiled.eval;
    const { functionInvocation } = compiled;
    const traceRow = this.recordsSteps && !this.file.isLibrary ? expression.row : undefined;
    const gen: Gen =
      expression.kind === 'call' && functionInvocation && before.length > 0
        ? this.compileHeldInvocation(functionInvocation, prepareReceiver, prepareArgs, traceRow)
        : function* (frame) {
            yield* prepareReceiver(frame);
            yield* prepareArgs(frame);
            return yield* settle(frame, evaluate(frame), traceRow);
          };
    return {
      gen: releaseScopedSlots(gen, firstSlot, context.info.slotCount),
      type: compiled.type,
      repr: compiled.repr,
      integerLiteral: compiled.integerLiteral,
      isCall: compiled.isCall,
      isCreation: compiled.isCreation,
      calledFunction: compiled.calledFunction,
      referenceArguments: compiled.referenceArguments,
      stableKey: compiled.stableKey,
      unnarrowedType: compiled.unnarrowedType,
    };
  }

  private compileHeldInvocation(
    invocation: NonNullable<Compiled['functionInvocation']>,
    prepareReceiver: Gen,
    prepareArgs: Gen,
    traceRow: number | undefined
  ): Gen {
    return function* (frame) {
      if (!invocation.precedesReceiver) yield* prepareReceiver(frame);
      const target = invocation.capture(frame);
      const mark = frame.temporaries.length;
      frame.temporaries.push(target);
      try {
        if (invocation.precedesReceiver) yield* prepareReceiver(frame);
        yield* prepareArgs(frame);
        return yield* settle(frame, invocation.invoke(frame, target), traceRow);
      } finally {
        frame.temporaries.length = mark;
      }
    };
  }

  /**
   * An expression with the suspend calls in its parts replaced by variables that `before` assigns. Parts run in
   * kotlinc's order: a part before one that suspends, which may have effects or read what the suspend call changes,
   * runs into a variable first as well.
   */
  // code-gauge-allow functionNcss -- one case per kind of expression whose parts may suspend.
  private hoistParts(
    scope: Scope,
    expression: Expression,
    before: Statement[],
    expected?: KType,
    preparation?: { receiverSteps: number }
  ): Expression {
    const hold = (part: Expression, type?: KType): Expression => this.holdSuspendPart(part, before, type);
    const hoist = (part: Expression, type?: KType): Expression => this.hoistSuspendingPart(scope, part, before, type);
    const inOrder = (parts: Expression[]): Expression[] => this.hoistPartsInOrder(scope, parts, before);
    switch (expression.kind) {
      case 'call': {
        return this.hoistCallParts(scope, expression, before, expected, preparation);
      }
      case 'member': {
        return { ...expression, receiver: hoist(expression.receiver) };
      }
      case 'reference': {
        return this.mapReferenceReceiver(scope, expression, hoist, expected);
      }
      case 'binary':
      case 'infix': {
        // A right side that suspends runs only when the left side asks; a left side alone runs first anyway.
        if (isShortCircuit(expression) && this.mayYield(scope, expression.right)) return hold(expression);
        const [left, right] = inOrder([expression.left, expression.right]);
        return { ...expression, left, right } as Expression;
      }
      case 'in': {
        const [right, left] = inOrder([expression.right, expression.left]);
        return { ...expression, left, right } as Expression;
      }
      case 'prefix':
      case 'postfix':
      case 'is':
      case 'as': {
        return { ...expression, operand: hoist(expression.operand) } as Expression;
      }
      case 'throw': {
        return { ...expression, value: hoist(expression.value) };
      }
      case 'index': {
        const indexTypes = scope.context && this.probeIndexArgumentTypes(scope, scope.context, expression, expected);
        const [receiver, ...indices] = this.hoistPartsInOrder(
          scope,
          [expression.receiver, ...expression.indices],
          before,
          indexTypes && { types: [undefined, ...indexTypes] }
        );
        return { ...expression, receiver: receiver as Expression, indices };
      }
      case 'string': {
        return withTemplateParts(expression, (parts) => {
          const last = parts.findLastIndex((part) => this.mayYield(scope, part));
          return parts.map((part, index) => {
            if (index < last) return hold({ kind: 'string', row: part.row, parts: [part] }, this.core.string.type);
            return index === last ? hoist(part) : part;
          });
        });
      }
      case 'collectionLiteral': {
        return { ...expression, elements: inOrder(expression.elements) };
      }
      case 'parenthesized': {
        return { ...expression, expression: hoist(expression.expression) };
      }
      case 'if':
      case 'when':
      case 'try': {
        return hold(expression);
      }
      default: {
        return this.unsupportedSuspension(expression.row);
      }
    }
  }

  private hoistCallParts(
    scope: Scope,
    expression: Extract<Expression, { kind: 'call' }>,
    before: Statement[],
    expected: KType | undefined,
    preparation: { receiverSteps: number } | undefined
  ): Expression {
    const operand = this.callOperand(scope, expression.callee);
    const offset = Number(operand !== undefined);
    const { types = [], spreads = [], packAfter } = this.callArgumentInfo(scope, expression, expected) ?? {};
    const afterReceiver =
      operand && preparation
        ? () => {
            preparation.receiverSteps = before.length;
          }
        : undefined;
    const packPart = packAfter === undefined ? undefined : packAfter + offset;
    let snapshots: ReadonlySet<number> = new Set();
    const call = withCallParts(expression, operand, (parts) => {
      if (spreads.length > 0) {
        const last = parts.findLastIndex((part) => this.mayYield(scope, part));
        snapshots = new Set(spreads.map((index) => index + offset).filter((index) => (packPart ?? index) < last));
      }
      return this.hoistPartsInOrder(scope, parts, before, {
        types: operand ? [undefined, ...types] : types,
        afterReceiver,
        snapshots,
        packPart,
      });
    });
    if (snapshots.size === 0) return call;
    const args = call.args.map((argument, index) =>
      snapshots.has(index + offset) ? { ...argument, preparedSpread: true as const } : argument
    );
    return { ...call, args };
  }

  private hoistPartsInOrder(
    scope: Scope,
    parts: Expression[],
    before: Statement[],
    preparation?: {
      types: readonly (KType | undefined)[];
      afterReceiver?: () => void;
      snapshots?: ReadonlySet<number>;
      packPart?: number;
    }
  ): Expression[] {
    const holdIfRead = (part: Expression, type?: KType): Expression =>
      readsState(part) ? this.holdSuspendPart(part, before, type) : part;
    const last = parts.findLastIndex((part) => this.mayYield(scope, part));
    let packStep: number | undefined;
    const held = parts.map((part, index) => {
      if (index > last) return part;
      const type = preparation?.types[index];
      if (preparation?.packPart === undefined && preparation?.snapshots?.has(index)) {
        const expression = this.hoistSuspendingPart(scope, part, before, type);
        return this.holdSuspendPart({ kind: 'spreadSnapshot', row: part.row, expression }, before, type);
      }
      const prepared =
        index === last
          ? this.hoistSuspendingPart(scope, part, before, type)
          : this.mayYield(scope, part)
            ? this.holdSuspendPart(part, before, type)
            : this.holdEarlyPart(scope, part, holdIfRead, type);
      if (index === 0) preparation?.afterReceiver?.();
      if (index === preparation?.packPart) packStep = before.length;
      return prepared;
    });
    if (packStep !== undefined && preparation?.snapshots?.size) {
      const copies: Statement[] = [];
      for (const index of preparation.snapshots) {
        const expression = held[index];
        held[index] = this.holdSuspendPart(
          { kind: 'spreadSnapshot', row: expression.row, expression },
          copies,
          preparation.types[index]
        );
      }
      before.splice(packStep, 0, ...copies);
    }
    return held;
  }

  private hoistSuspendingPart(scope: Scope, part: Expression, before: Statement[], type?: KType): Expression {
    if (!this.mayYield(scope, part)) return part;
    if (
      part.annotations?.length ||
      this.isBranchValue(scope, part) ||
      (part.kind === 'call' && this.mayYield(scope, part.args))
    )
      return this.holdSuspendPart(part, before, type);
    const inner = this.hoistParts(scope, part, before, type);
    return this.isSuspendingCall(scope, part) ? this.holdSuspendPart(inner, before, type) : inner;
  }

  private holdSuspendPart(part: Expression, before: Statement[], type: KType | undefined): Expression {
    const name = hiddenName('suspended');
    const statement = propertyStatement(part.row, name, part);
    if (type && !hasOpenVariables(type)) this.hoistedTypes.set(statement, type);
    before.push(statement);
    return { kind: 'name', row: part.row, name };
  }

  private callArgumentInfo(
    scope: Scope,
    expression: Extract<Expression, { kind: 'call' }>,
    expected: KType | undefined
  ): Compiled['callArguments'] {
    if (!scope.context || !this.mayYield(scope, expression.args)) return undefined;
    let arguments_: Compiled['callArguments'];
    this.probeApplicability(scope.context, (probe) => {
      arguments_ = this.compileExpression(scope, probe, expression, expected).callArguments;
    });
    return arguments_;
  }

  private holdEarlyPart(
    scope: Scope,
    part: Expression,
    hold: (expression: Expression, type?: KType) => Expression,
    type: KType | undefined
  ): Expression {
    if (this.inlineParameterAt(scope, part)) return part;
    if (part.kind === 'reference') return this.mapReferenceReceiver(scope, part, hold, type);
    if (part.kind === 'parenthesized')
      return { ...part, expression: this.holdEarlyPart(scope, part.expression, hold, type) };
    return hold(part, part.kind === 'name' || part.kind === 'member' ? undefined : type);
  }

  private mapReferenceReceiver(
    scope: Scope,
    reference: Extract<Expression, { kind: 'reference' }>,
    transform: (receiver: Expression) => Expression,
    expected?: KType
  ): Expression {
    if (reference.receiver?.kind !== 'expression') return reference;
    const { expression } = reference.receiver;
    const qualifier = this.compileReferenceQualifier(scope, expression);
    if (
      qualifier &&
      (qualifier.kind !== 'class' ||
        reference.isClassLiteral ||
        !this.bindsClassReference(scope, qualifier, reference, expected))
    )
      return reference;
    return { ...reference, receiver: { kind: 'expression', expression: transform(expression) } };
  }

  private callOperand(scope: Scope, callee: Expression): Expression | undefined {
    if (callee.kind === 'name') return undefined;
    if (callee.kind !== 'member') return callee;
    if (callee.isSafe) return callee.receiver;
    const qualifier = this.compileQualifier(scope, callee.receiver);
    if (!qualifier) return callee.receiver;
    if (qualifier.kind === 'package') return undefined;
    const { cls } = qualifier;
    if (cls.nested.has(callee.name)) return undefined;
    if (cls.kind === 'enum' && (callee.name === 'values' || callee.name === 'valueOf')) return undefined;
    return cls.isObject || cls.companion ? callee.receiver : undefined;
  }

  /** Whether an expression is a call that suspends: of a suspend function, or of a suspend function value. */
  private isSuspendingCall(scope: Scope, expression: Expression, unresolvedNamesMaySuspend = false): boolean {
    if (expression.kind !== 'call') return false;
    if (
      this.isSuspendCallee(scope, expression.callee, unresolvedNamesMaySuspend) ||
      this.passesSuspendingFunction(scope, expression)
    )
      return true;
    const { callee } = expression;
    if (!scope.context || (callee.kind !== 'member' && !this.mayResolveSuspendingName(callee))) return false;
    let suspends = false;
    const failure = this.probeApplicability(scope.context, (probe) => {
      suspends = this.compileExpression(scope, probe, expression).invocationSuspends === true;
    });
    return suspends || (failure !== undefined && unresolvedNamesMaySuspend);
  }

  private mayResolveSuspendingName(callee: Expression): boolean {
    if (callee.kind !== 'name') return false;
    const { name } = callee;
    return (
      this.propertyNames.has(name) ||
      this.file.importedProperties.has(name) ||
      this.file.importedFunctions.get(name)?.some(({ isSuspend }) => isSuspend) === true
    );
  }

  /** Whether an expression gives its value through branches, some of which suspend. */
  private isBranchValue(scope: Scope, expression: Expression): boolean {
    if (expression.kind === 'if' || expression.kind === 'when' || expression.kind === 'try') return true;
    if (isShortCircuit(expression)) return this.mayYield(scope, expression.right);
    return expression.kind === 'call' && this.isYieldingSafeCall(scope, expression);
  }

  // code-gauge-allow duplicateLines -- Suspend catch handlers yield through the body that owns the exception slot.
  // code-gauge-allow functionCognitiveComplexity -- The generator preserves exception, return, and exit signals across finally.
  // code-gauge-allow functionNcss -- The suspend try, catch, and finally handlers share the pending result lifetime.
  private compileSuspendTry(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'try' }>
  ): { gen: Gen; type: KType; repr: 'ref' } {
    const { body, catches, final } = this.compileTryPaths(scope, context, expression, (branch, block) =>
      this.compileSuspendBlock(branch, context, block)
    );
    const execute: Gen = function* (frame) {
      try {
        return yield* body(frame);
      } catch (error) {
        if (!(error instanceof KotlinThrow)) throw error;
        const clause = catches.find(({ test }) => test(frame, error.value));
        if (!clause) throw error;
        clause.write(frame, error.value);
        try {
          return yield* clause.value(frame);
        } finally {
          frame.locals[clause.slot] = UNASSIGNED;
        }
      }
    };
    if (!final) return { gen: execute, type: this.unitType, repr: 'ref' };
    return {
      *gen(frame) {
        let pending: Value;
        let exits = false;
        try {
          pending = yield* execute(frame);
          return pending;
        } catch (error) {
          exits = error instanceof ProgramExit;
          if (error instanceof ReturnSignal || error instanceof KotlinThrow) pending = error.value;
          throw error;
        } finally {
          if (!exits) {
            frame.temporaries.push(pending);
            try {
              yield* final(frame);
            } finally {
              frame.temporaries.pop();
            }
          }
        }
      },
      type: this.unitType,
      repr: 'ref',
    };
  }

  private compileSuspendReturn(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'return' }>
  ): SuspendValue {
    const operand = expression.value;
    if (!operand) {
      const compiled = this.compileExpression(scope, context, expression);
      return { ...compiled, gen: synchronous(compiled.eval) };
    }
    const labeled =
      expression.label === undefined ? undefined : this.labeledReturnTarget(context, expression.label, expression.row);
    if (labeled?.isLambda) {
      const value = this.compileSuspendValue(scope, context, operand, labeled.lambdaResult?.hint);
      const gen = this.applySuspendValue(
        value,
        (held) => this.compileLambdaReturnValue(context, labeled, expression, () => held).eval
      );
      return { gen, type: NOTHING, repr: 'ref' };
    }
    const target = this.functionReturnTarget(context, expression, labeled);
    const returnType = target.returnType;
    const value = this.withReturnTailCalls(context, target, () =>
      this.compileSuspendDestination(scope, context, operand, returnType)
    );
    const to = target.returnRepr ?? reprOf(this.core, returnType ?? value.type);
    let convert = this.reprConverter(value.repr, to);
    if (!returnType) {
      if (!context.isProbe || target.isProbe) target.returnedTypes.push(value.type);
      target.inferredReturns.push((repr) => (convert = this.reprConverter(value.repr, repr)));
    }
    const frameOf = this.frameAccess(context, target);
    this.flow.isDead = true;
    return {
      *gen(frame) {
        throw new ReturnSignal(frameOf(frame), convert(frame, yield* value.gen(frame)));
      },
      type: NOTHING,
      repr: 'ref',
    };
  }

  private compileSuspendDestination(
    scope: Scope,
    context: FunctionContext,
    expression: Expression,
    expected: KType | undefined
  ): SuspendValue {
    const value = this.compileSuspendValue(scope, context, expression, expected);
    if (!expected) return value;
    const result = new Handoff<Value>();
    const convert = this.expectType({ ...value, eval: () => result.get() }, expected, expression.row);
    return {
      type: expected,
      repr: reprOf(this.core, expected),
      isCreation: value.isCreation,
      *gen(frame) {
        const evaluated = yield* value.gen(frame);
        return result.run(frame, evaluated, () => convert(frame));
      },
    };
  }

  private reprConverter(from: Compiled['repr'], to: Compiled['repr']): (frame: Frame, value: Value) => Value {
    if (from === to) return (_frame, value) => value;
    return (frame, value) => convertRepr(() => value, from, to)(frame);
  }

  private unsupportedSuspension(row: number): never {
    return this.unavailable(row, '式の途中や関数の値の中での suspend 関数の呼び出し');
  }

  // What may suspend.

  /** Whether code makes a suspend call outside lambdas and local declarations, which then suspends the coroutine. */
  private mayYield(scope: Scope, node: unknown, unresolvedNamesMaySuspend = false): boolean {
    if (!node || typeof node !== 'object') return false;
    if (Array.isArray(node)) return node.some((child) => this.mayYield(scope, child, unresolvedNamesMaySuspend));
    const { kind } = node as { kind?: string };
    if (kind === 'call' && this.isSuspendingCall(scope, node as Expression, unresolvedNamesMaySuspend)) return true;
    if (kind !== undefined && OPAQUE_KINDS.has(kind)) return false;
    // Nested blocks and when subjects introduce bindings that are resolved only when the block compiles.
    const nestedBindings =
      unresolvedNamesMaySuspend || 'statements' in node || (kind === 'when' && 'subjectVariable' in node);
    return Object.values(node).some((child) => this.mayYield(scope, child, nestedBindings));
  }

  /**
   * Whether a call passes a function that suspends: a lambda that makes suspend calls, or a function parameter of an
   * inline function's suspend version. An inline function then runs as its suspend version.
   */
  private passesSuspendingFunction(scope: Scope, call: Extract<Expression, { kind: 'call' }>): boolean {
    const values = [
      ...call.args.map((argument) => argument.value),
      ...(call.trailingLambda ? [call.trailingLambda] : []),
    ];
    return values.some((value) => {
      if (value.kind === 'lambda') return this.mayYield(scope, value.statements, true);
      return value.kind === 'name' && this.findVariable(scope, value.name)?.suspendInvocable === true;
    });
  }

  // code-gauge-allow functionCognitiveComplexity -- The call shape and resolution context determine whether evaluation can suspend.
  private isSuspendCallee(scope: Scope, callee: Expression, unresolvedNamesMaySuspend = false): boolean {
    if (callee.kind === 'name' && unresolvedNamesMaySuspend) return true;
    const name = callee.kind === 'name' || callee.kind === 'member' ? callee.name : undefined;
    if (name === undefined) return this.isSuspendFunctionValue(scope, callee) ?? true;
    if (callee.kind === 'member' && name === 'invoke') {
      const target = callee.receiver;
      return (
        this.suspendFunctionNames.has(name) ||
        (target.kind === 'name' && this.findVariable(scope, target.name)?.suspendInvocable === true) ||
        (this.isSuspendFunctionValue(scope, target) ?? true)
      );
    }
    if (this.suspendFunctionNames.has(name)) return true;
    if (this.inferredPropertyNames.has(name) && this.isSuspendFunctionValue(scope, callee)) return true;
    const variable = this.findVariable(scope, name);
    if (callee.kind === 'member' && !variable) return false;
    if (variable?.suspendInvocable) return true;
    if (variable) return this.isPossiblySuspendInvocable(variable.type);
    // A name that no variable in scope has may still be a lambda's parameter, which is typed only when the lambda is
    // compiled: with a suspend `invoke` declared, calling it may suspend, and running it as a step is always correct.
    if (callee.kind === 'name' && this.suspendFunctionNames.has('invoke')) return true;
    return false;
  }

  private isSuspendFunctionValue(scope: Scope, expression: Expression): boolean | undefined {
    if (!scope.context) return undefined;
    const inferred = this.probeResultType(scope.context, (probe) => this.compileExpression(scope, probe, expression));
    return inferred && this.isPossiblySuspendInvocable(inferred);
  }

  private isPossiblySuspendInvocable(value: KType): boolean {
    const type = callableParameterType(resolved(value));
    if (type.kind === 'function') return type.isSuspend === true;
    return (type.kind === 'class' || type.kind === 'param') && this.suspendFunctionNames.has('invoke');
  }

  /** Whether a call's parts other than the call itself make suspend calls, which only its own call may make. */
  private hasNestedSuspension(scope: Scope, expression: Expression): boolean {
    if (expression.kind !== 'call') return this.mayYield(scope, expression);
    return (
      this.mayYield(scope, expression.args) ||
      this.mayYield(scope, expression.trailingLambda) ||
      this.mayYield(scope, this.callOperand(scope, expression.callee))
    );
  }
}

type Eval = (frame: Frame) => Value;

/** A call with its receiver and arguments, which run in that order, replaced by what `inOrder` gives for them. */
function withCallParts(
  call: Extract<Expression, { kind: 'call' }>,
  operand: Expression | undefined,
  inOrder: (parts: Expression[]) => Expression[]
): Extract<Expression, { kind: 'call' }> {
  const { callee } = call;
  const lambda = call.trailingLambda ? [call.trailingLambda] : [];
  const parts = inOrder([...(operand ? [operand] : []), ...call.args.map((argument) => argument.value), ...lambda]);
  const args = call.args.map((argument, index) => ({
    ...argument,
    value: parts[(operand ? 1 : 0) + index] as Expression,
  }));
  return {
    ...call,
    callee: operand ? (callee.kind === 'member' ? { ...callee, receiver: parts[0] } : parts[0]) : callee,
    args,
  };
}

/** A string template with the expressions it shows replaced by what `inOrder` gives for them. */
function withTemplateParts(
  template: Extract<Expression, { kind: 'string' }>,
  inOrder: (parts: Expression[]) => Expression[]
): Expression {
  const held = inOrder(template.parts.filter((part) => typeof part !== 'string'));
  let next = 0;
  return {
    ...template,
    parts: template.parts.map((part) => (typeof part === 'string' ? part : (held[next++] as Expression))),
  };
}

/** What a step gives: the value of an expression that may suspend, with its type and representation. */
interface SuspendValue extends Pick<
  Compiled,
  'calledFunction' | 'referenceArguments' | 'stableKey' | 'unnarrowedType'
> {
  gen: Gen;
  type: KType;
  repr: Compiled['repr'];
  integerLiteral?: Compiled['integerLiteral'];
  isCall?: boolean;
  isCreation?: boolean;
}

/** The parts of an expression whose value no later code can change: constants, and the code a lambda or reference is. */
const CONSTANT_KINDS = new Set([
  'integer',
  'real',
  'char',
  'boolean',
  'null',
  'this',
  'super',
  'lambda',
  'anonymousFunction',
  'reference',
]);

/**
 * Whether running a part of an expression may have effects or read what a later suspend call changes, so that it has
 * to run before that call, as kotlinc evaluates parts from left to right: anything but a constant, such as a variable's
 * value, a property, a call, or a template with values in it. A lambda or reference stays where it is written, as an
 * inline call needs its lambda there.
 */
function readsState(part: Expression): boolean {
  if (part.kind === 'string') return part.parts.some((piece) => typeof piece !== 'string');
  return !CONSTANT_KINDS.has(part.kind);
}

/** The scope class that restricts the suspend calls of the coroutine an inline lambda runs in. */
function suspendScopeOf(context: FunctionContext): FunctionContext['restrictedScope'] {
  for (let current: FunctionContext | undefined = context; current; current = current.parent) {
    if (current.isSuspend) return current.restrictedScope;
    if (!current.isLambda || !current.inlineLambda) return undefined;
  }
  return undefined;
}

function restartSuspendTailCalls(run: Gen, hiddenEnd: number): Gen {
  return function* (frame) {
    for (;;) {
      try {
        return yield* run(frame);
      } catch (error) {
        restartTailCall(frame, error, hiddenEnd);
      }
    }
  };
}

function withDefaults(defaults: (Eval | undefined)[], gen: Gen): Gen {
  return function* (frame) {
    for (const [index, evaluate] of defaults.entries()) {
      if (evaluate && frame.locals[index] === MISSING) frame.locals[index] = evaluate(frame);
    }
    return yield* gen(frame);
  };
}

function releaseScopedSlots(gen: Gen, firstSlot: number, lastSlot: number): Gen {
  if (firstSlot === lastSlot) return gen;
  return function* (frame) {
    try {
      return yield* gen(frame);
    } finally {
      frame.locals.fill(UNASSIGNED, firstSlot, lastSlot);
    }
  };
}

/** The ordinary call of a suspend function, which only a coroutine's suspend call reaches, as kotlinc rules out others. */
function suspendOnly(name: string): NonNullable<FunctionSymbol['invoke']> {
  return (caller) =>
    caller.runtime.throwError(caller, 'java.lang.IllegalStateException', `${name} is a suspend function`);
}

/** A suspend lambda's value, which a coroutine calls through `suspendFunction`. */
function suspendLambdaValue(
  functionClass: ClassSymbol,
  env: unknown[],
  arity: number,
  call: (caller: Frame, args: Value[]) => Suspension
): Value {
  const value = new KObject(functionClass, 0);
  value.env = env;
  value.suspendFunction = { arity, call };
  return value;
}
