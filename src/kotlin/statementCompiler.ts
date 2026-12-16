import { annotationSite } from './annotationSites';
// code-gauge-allow-file fileNcss -- One method per kind of Kotlin statement and control structure.
import type {
  AssignmentStatement,
  Block,
  ClassDecl,
  DestructuringDecl,
  DoWhileStatement,
  Expression,
  ForStatement,
  FunctionDecl,
  PropertyDecl,
  Statement,
  WhenCondition,
  WhileStatement,
} from './ast';
import { isNullLiteral } from './ast';
import type { ArgumentSyntax } from './callCompiler';
import {
  checkedBoolean,
  checkPlatformNotNull,
  type Compiled,
  convertRepr,
  type Eval,
  excludingCases,
  type ExpressionUse,
  Flow,
  type FunctionContext,
  Handoff,
  isBareCall,
  type LoopContext,
  type Repr,
  reprOf,
  Scope,
  typeMismatchMessage,
} from './compilerBase';
import type { ClassBinding } from './compilerCore';
import { discardResult, ifEval, tryEval, whenEval } from './controlEvaluation';
import { getPropertyValue, setPropertyValue } from './dispatch';
import { type BoundPlace, type Place, type PlaceUse } from './expressionCompiler';
import { applyFinallyJumpFields, finallyEffect, keepAssignedBefore, throughFinally } from './finallyFlow';
import { caseOf, keyOf } from './flowKeys';
import { assignedNames, forEachWithPendingWrites } from './flowWrites';
import { valueEquals } from './format';
import { isExclusion, OperatorCompiler } from './operatorCompiler';
import { NUMBER_OPERATOR_NAMES } from './operators';
import { framedInstanceTest } from './reified';
import { needsSiblingHint, siblingResultType } from './resultInference';
import { type Frame, LoopSignal, UNASSIGNED } from './runtime';
import { type ClassSymbol, type PropertySymbol, type TypeParameterSymbol, VariableSymbol } from './symbols';
import { commonSupertype, isSubtype } from './typeRelations';
import {
  type ClassType,
  hasOpenVariables,
  isNonNullClass,
  isNullable,
  isPlatform,
  type KType,
  mayBeNull,
  nonNull,
  resolved,
  substitute,
  typeToString,
} from './types';
import { Boxed, Cell, type KObject, NULL, type PrimitiveKind, UNIT, type Value } from './values';
import { WhenCoverage } from './whenCoverage';

export type Exec = (frame: Frame) => void;

/** Learners answer the values of primitive types and strings, so a loop variable of those records a step. */
const ANSWERED_CLASSES = new Set([
  'Int',
  'Long',
  'Short',
  'Byte',
  'Double',
  'Float',
  'Char',
  'Boolean',
  'String',
  'UInt',
  'ULong',
  'UShort',
  'UByte',
]);

interface CatchBinding {
  scope: Scope;
  test: (frame: Frame, value: Value) => boolean;
  write: (frame: Frame, value: Value) => void;
  slot: number;
}

interface PendingFinallyExit {
  exits: Flow[];
  pending: Flow[];
}

interface CompiledCompoundAssignment {
  assign: Exec;
  operandType: KType | undefined;
}

export abstract class StatementCompiler extends OperatorCompiler {
  /** Records the step of a statement after it runs, as `StepTracker.runStatement` says. */
  protected withStep<T>(row: number | undefined, exec: (frame: Frame) => T, onlyCalls: boolean): (frame: Frame) => T {
    if (row === undefined || !this.recordsSteps || this.file.isLibrary) return exec;
    return (frame) => frame.runtime.steps.runStatement(row, onlyCalls, () => exec(frame));
  }

  /** Whether learners write down the value of a variable of the type, for the step rules of loop variables. */
  protected isAnswered(type: KType): boolean {
    const actual = resolved(type);
    return actual.kind === 'class' && ANSWERED_CLASSES.has(actual.cls.name) && actual.cls.isLibrary;
  }

  compileBlockValue(
    scope: Scope,
    context: FunctionContext,
    block: Pick<Block, 'statements'>,
    expected: KType | undefined,
    use: ExpressionUse
  ): Compiled {
    return this.compileStatementsValue(new Scope(scope, context), context, block.statements, expected, use, true);
  }

  /**
   * Compiles statements whose last one, when it is an expression, gives their value.
   *
   * @param clearsLocals Function bodies keep their locals so that a trace can report `main`'s final variables.
   */
  protected compileStatementsValue(
    scope: Scope,
    context: FunctionContext,
    statements: Statement[],
    expected: KType | undefined,
    use: ExpressionUse,
    clearsLocals: boolean
  ): Compiled {
    const firstSlot = context.info.slotCount;
    const execs: Exec[] = [];
    let last: Compiled | undefined;
    forEachWithPendingWrites(scope, statements, (statement, index) => {
      if (index === statements.length - 1 && use !== true && statement.kind === 'expressionStatement') {
        last = this.compileResultStatement(scope, context, statement, expected, use);
      } else {
        execs.push(this.compileStatement(scope, context, statement));
      }
    });
    const lastSlot = context.info.slotCount;
    const value = last ?? { type: this.unitType, repr: 'ref' as const, eval: () => UNIT };
    const lastEval = value.eval;
    const clears = clearsLocals && lastSlot > firstSlot;
    const run: Eval =
      execs.length === 0 && !clears
        ? lastEval
        : (frame) => {
            try {
              for (const exec of execs) exec(frame);
              return lastEval(frame);
            } finally {
              if (clears) frame.locals.fill(UNASSIGNED, firstSlot, lastSlot);
            }
          };
    return {
      ...value,
      eval: run,
      isCall: false,
      isCreation: false,
      floatRangeBounds: undefined,
      stableKey: undefined,
      constant: undefined,
    };
  }

  private compileResultStatement(
    scope: Scope,
    context: FunctionContext,
    statement: Extract<Statement, { kind: 'expressionStatement' }>,
    expected: KType | undefined,
    use: Exclude<ExpressionUse, true>
  ): Compiled {
    this.recordExceptionEntry(scope, context, statement);
    const value = this.compileAny(scope, context, statement.expression, expected, use);
    if (use !== 'discardValue' || !this.recordsExpressionStep(statement)) return value;
    const onlyCalls = value.isCall === true || value.isCreation === true;
    return { ...value, eval: this.withStep(statement.row, value.eval, onlyCalls) };
  }

  /** Whether an expression statement records a step: `if`, `when`, `try`, and jumps record none, as Java's do not. */
  protected recordsExpressionStep(statement: Extract<Statement, { kind: 'expressionStatement' }>): boolean {
    if (statement.isSynthetic) return false;
    let { expression } = statement;
    while (expression.kind === 'parenthesized') expression = expression.expression;
    return !['if', 'when', 'try', 'return', 'throw', 'break', 'continue', 'lambda'].includes(expression.kind);
  }

  protected compileStatement(scope: Scope, context: FunctionContext, statement: Statement): Exec {
    this.recordExceptionEntry(scope, context, statement);
    const exec = this.withLoopAnnotations(scope, statement, () => this.compileStatementBody(scope, context, statement));
    return (frame) => {
      frame.runtime.spend();
      exec(frame);
    };
  }

  protected withLoopAnnotations<T>(scope: Scope, statement: Statement, compile: () => T): T {
    if (
      (statement.kind === 'for' || statement.kind === 'while' || statement.kind === 'doWhile') &&
      statement.annotations?.length
    ) {
      return this.withExpressionAnnotations(scope, statement, compile);
    }
    return compile();
  }

  private compileStatementBody(scope: Scope, context: FunctionContext, statement: Statement): Exec {
    switch (statement.kind) {
      case 'property': {
        return this.compileLocalProperty(scope, context, statement);
      }
      case 'destructuring': {
        return this.withLocalDeclarationOptIns(scope, statement, () =>
          this.compileDestructuring(scope, context, statement)
        );
      }
      case 'assignment': {
        return this.compileAssignment(scope, context, statement);
      }
      case 'for': {
        return this.compileFor(scope, context, statement);
      }
      case 'while': {
        return this.compileWhile(scope, context, statement);
      }
      case 'doWhile': {
        return this.compileDoWhile(scope, context, statement);
      }
      case 'expressionStatement': {
        const compiled = this.compileForEffect(scope, context, statement.expression);
        const evaluate = compiled.eval;
        const exec: Exec = (frame) => {
          evaluate(frame);
        };
        if (!this.recordsExpressionStep(statement)) return exec;
        return this.withStep(statement.row, exec, compiled.isCall === true || compiled.isCreation === true);
      }
      case 'function': {
        return this.compileLocalFunction(scope, context, statement);
      }
      case 'class': {
        return this.compileLocalClass(scope, context, statement);
      }
      case 'typeAlias': {
        return this.error(statement.row, '型の別名（typealias）は、関数の中には書けません。');
      }
    }
  }

  // Declarations.

  protected abstract checkLateinitType(type: KType | undefined, row: number): void;

  /** Declares a function in a function body, whose body sees the variables declared before it. */
  protected abstract compileLocalFunction(scope: Scope, context: FunctionContext, decl: FunctionDecl): Exec;

  /** Declares a class in a function body, whose members see the variables declared before it. */
  protected abstract compileLocalClass(scope: Scope, context: FunctionContext, decl: ClassDecl): Exec;

  protected readonly hoistedTypes = new WeakMap<Statement, KType>();

  private compileLocalProperty(scope: Scope, context: FunctionContext, statement: PropertyDecl): Exec {
    return this.withLocalDeclarationOptIns(scope, statement, () =>
      this.compileLocalPropertyOpted(scope, context, statement)
    );
  }

  protected withLocalDeclarationOptIns<T>(
    scope: Scope,
    statement: PropertyDecl | DestructuringDecl,
    compile: () => T
  ): T {
    const { annotations } = statement.modifiers;
    if (annotations.length === 0) return compile();
    return this.withOptIns(this.optInsOf(scope, annotations), compile);
  }

  private compileLocalPropertyOpted(scope: Scope, context: FunctionContext, statement: PropertyDecl): Exec {
    const { row, name } = statement;
    const declared = this.validateLocalProperty(scope, statement);
    if (statement.delegate) return this.compileLocalDelegate(scope, context, statement, declared);
    if (!statement.initializer) {
      if (!declared) this.error(row, `変数 ${name} の型を書くか、初期値を書いてください。`);
      const variable = this.newVariable(scope, context, name, declared, statement.isVar, row);
      variable.awaitsValue = !statement.isVar;
      variable.isLateinit = statement.modifiers.keywords.has('lateinit');
      return (frame) => {
        if (variable.isCell) frame.locals[variable.slot] = new Cell(undefined, false);
      };
    }
    const initializer = this.compileExpression(scope, context, statement.initializer, declared);
    const initialize = this.initializeLocalProperty(scope, context, statement, declared, initializer);
    return statement.isSynthetic ? initialize : this.withStep(row, initialize, initializer.isCreation === true);
  }

  protected validateLocalProperty(scope: Scope, statement: PropertyDecl): KType | undefined {
    this.validateAnnotations(scope, statement.modifiers, annotationSite(['LOCAL_VARIABLE']));
    const { row } = statement;
    if (statement.getter || statement.setter) this.error(row, 'ローカル変数には get・set を書けません。');
    const misplaced = [...statement.modifiers.keywords].find((keyword) => keyword !== 'lateinit');
    if (misplaced) this.error(row, `ローカル変数には ${misplaced} 修飾子を付けられません。`);
    const isLateinit = statement.modifiers.keywords.has('lateinit');
    const declared = statement.type ? this.resolveType(scope, statement.type) : this.hoistedTypes.get(statement);
    if (isLateinit) {
      if (!statement.isVar) this.error(row, 'lateinit は var にだけ付けられます。');
      if (statement.initializer || statement.delegate) this.error(row, 'lateinit の変数には初期値を書けません。');
      this.checkLateinitType(declared, row);
    }
    return declared;
  }

  protected initializeLocalProperty(
    scope: Scope,
    context: FunctionContext,
    statement: PropertyDecl,
    declared: KType | undefined,
    initializer: Compiled
  ): Exec {
    const { row, name } = statement;
    // A `var` that a smart-cast value initializes takes the value's declared type, starting smart-cast, as kotlinc infers
    // it, so that `var c = head` may later hold `c.next`.
    const unnarrowed = statement.isVar && !declared ? initializer.unnarrowedType : undefined;
    const type = declared ?? this.inferredVariableType(unnarrowed ? { ...initializer, type: unnarrowed } : initializer);
    const value = this.expectType(initializer, type, statement.initializer?.row ?? row);
    const variable = this.newVariable(scope, context, name, type, statement.isVar, row);
    this.flow.assigned.add(variable);
    this.flow.maybeAssigned.add(variable);
    if (unnarrowed) this.flow.narrowed.set(keyOf(variable), initializer.type);
    if (!declared) this.narrowToCase(keyOf(variable), initializer);
    if (statement.isWhenSubject && !declared && initializer.stableKey)
      this.flow.bindSubject(keyOf(variable), initializer.stableKey);
    const write = this.variableAccess(context, variable).write;
    return (frame) => write(frame, value(frame));
  }

  /** The type of a variable declared without one, which `null` alone cannot give. */
  private inferredVariableType(initializer: Compiled): KType {
    const type = resolved(initializer.type);
    if (initializer.integerLiteral) return this.primitiveType(this.primitiveOf(type) ?? 'Int');
    return type;
  }

  private compileLocalDelegate(
    scope: Scope,
    context: FunctionContext,
    statement: PropertyDecl,
    declared: KType | undefined
  ): Exec {
    const { row, name } = statement;
    const args = [this.nullArgument(row), this.propertyReference(scope, name, row)];
    const source = this.compileDelegateExpression(
      scope,
      context,
      statement.delegate as Expression,
      declared,
      statement.isVar
    );
    const delegate = this.providedDelegate(scope, context, source, args, row);
    const holder = this.newVariable(scope, context, `\0${name}`, delegate.type, false, row, false);
    scope.variables.delete(`\0${name}`);
    this.flow.assigned.add(holder);
    const held = new Handoff<{ delegate: Value; value?: Value }>();
    const delegateCompiled: Compiled = { type: delegate.type, repr: delegate.repr, eval: () => held.get().delegate };
    const getter = this.compileDelegateCall(scope, context, delegateCompiled, 'getValue', args, row, declared);
    const type = declared ?? getter.type;
    if (declared && !isSubtype(getter.type, declared)) this.error(row, typeMismatchMessage(declared, getter.type));
    const evaluateGet = this.convertTo(getter, type, row);
    const setter = statement.isVar
      ? this.compileLocalDelegateSetter(scope, context, delegateCompiled, args, type, row, held)
      : undefined;
    const variable = new VariableSymbol(name, type, statement.isVar, 0, holder.slot, row);
    variable.owner = context;
    variable.localDelegate = {
      holder,
      read: (frame, instance) => held.run(frame, { delegate: instance }, () => evaluateGet(frame)),
      write:
        setter && ((frame, instance, value) => held.run(frame, { delegate: instance, value }, () => setter(frame))),
    };
    this.bindLocalVariable(scope, variable);
    this.flow.assigned.add(variable);
    const write = this.variableAccess(context, holder).write;
    const evaluate = delegate.eval;
    return this.withStep(row, (frame) => write(frame, evaluate(frame)), delegate.isCreation === true);
  }

  // code-gauge-allow functionParameterCount -- the declaration's scope, receiver, arguments and runtime value are distinct.
  private compileLocalDelegateSetter(
    scope: Scope,
    context: FunctionContext,
    delegate: Compiled,
    args: ArgumentSyntax[],
    type: KType,
    row: number,
    held: Handoff<{ delegate: Value; value?: Value }>
  ): Eval {
    const setterScope = new Scope(scope, context);
    const value = new VariableSymbol('\0delegateValue', type, false, 0, -1, row);
    value.owner = context;
    value.delegateRead = () => held.get().value;
    setterScope.variables.set(value.name, value);
    const argument: ArgumentSyntax = { row, name: undefined, value: { kind: 'name', row, name: value.name } };
    return this.compileDelegateCall(setterScope, context, delegate, 'setValue', [...args, argument], row).eval;
  }

  /** A `null` argument, as delegated local variables pass for the object that holds them. */
  private nullArgument(row: number): ArgumentSyntax {
    return { row, name: undefined, value: { kind: 'null', row } };
  }

  /** The `KProperty` argument of a delegate's `getValue` and `setValue`, as a name the compiler understands. */
  protected abstract propertyReference(scope: Scope, name: string, row: number): ArgumentSyntax;

  protected providedDelegate(
    scope: Scope,
    context: FunctionContext,
    source: Compiled,
    args: ArgumentSyntax[],
    row: number
  ): Compiled {
    const name = 'provideDelegate';
    const levels = this.syntaxCandidateLevels(scope, source, name, row, undefined, 'isOperator');
    const syntax = { args, row, name, hasTrailingLambda: false, explicitTypeArgs: [] };
    if (
      !this.hasApplicableLevel(
        scope,
        context,
        levels.map((candidates) => ({ candidates, receiver: source })),
        syntax,
        undefined
      )
    )
      return source;
    return this.compileDelegateCall(scope, context, source, name, args, row);
  }

  // code-gauge-allow functionParameterCount -- The delegate, synthetic arguments, call kind, and lexical and function scopes are independently needed.
  protected compileDelegateCall(
    scope: Scope,
    context: FunctionContext,
    delegate: Compiled,
    name: string,
    args: ArgumentSyntax[],
    row: number,
    expected?: KType
  ): Compiled {
    // A getValue gives the property's declared type, which may infer its type arguments, as a map's V1 does.
    return this.compileOperatorCall(scope, context, delegate, name, args, row, `by（${name}）`, expected);
  }

  private compileDestructuring(scope: Scope, context: FunctionContext, statement: DestructuringDecl): Exec {
    const { row, modifiers } = statement;
    this.validateAnnotations(scope, modifiers, annotationSite(['LOCAL_VARIABLE']));
    const initializer = this.compileExpression(scope, context, statement.initializer);
    const holder = this.newVariable(scope, context, '\0destructured', initializer.type, false, row, false);
    scope.variables.delete('\0destructured');
    this.flow.assigned.add(holder);
    const holderCompiled: Compiled = {
      type: initializer.type,
      repr: initializer.repr,
      eval: this.variableAccess(context, holder).read,
    };
    const parts = this.compileComponents(scope, context, holderCompiled, statement.names, row);
    const writes = parts.map((part) => {
      if (!part) return;
      const variable = this.newVariable(scope, context, part.name, part.type, statement.isVar, part.row);
      this.flow.assigned.add(variable);
      const { write } = this.variableAccess(context, variable);
      return (frame: Frame) => write(frame, part.value(frame));
    });
    const holderWrite = this.variableAccess(context, holder).write;
    const evaluate = initializer.eval;
    // Releasing the initializer lets the collector remove what no component keeps, such as a skipped `_` turtle.
    const releasesHolder = initializer.repr === 'ref';
    const exec: Exec = (frame) => {
      holderWrite(frame, evaluate(frame));
      try {
        for (const write of writes) write?.(frame);
      } finally {
        if (releasesHolder) holderWrite(frame, NULL);
      }
    };
    if (statement.isParameter) return exec;
    return this.withStep(row, exec, false);
  }

  // Assignments.

  private compileAssignment(scope: Scope, context: FunctionContext, statement: AssignmentStatement): Exec {
    const { operator, row, target } = statement;
    const traceRow = statement.isSynthetic ? undefined : row;
    if (operator === '=') {
      if (target.kind === 'index') {
        const value = this.compileExpression(scope, context, this.indexedWrite(target, statement.value, row));
        return this.withStep(traceRow, value.eval, value.isCreation === true);
      }
      const place = this.compilePlace(scope, context, target, row, 'assignment');
      const skipped = place.canSkip ? this.flow.copy() : undefined;
      const value = this.compileExpression(scope, context, statement.value, place.type);
      const assign = this.assignToPlace(statement, place, value);
      if (skipped) this.flow = Flow.merge([skipped, this.flow]);
      return this.withStep(traceRow, assign, value.isCreation === true);
    }
    return this.withStep(traceRow, this.compileCompoundAssignment(scope, context, statement).assign, false);
  }

  protected indexedWrite(
    target: Extract<Expression, { kind: 'index' }>,
    value: Expression,
    row: number
  ): Extract<Expression, { kind: 'call' }> {
    return {
      kind: 'call',
      row,
      operatorSyntax: 'indexedWrite',
      callee: { kind: 'member', row, receiver: target.receiver, name: 'set', isSafe: false },
      args: [...target.indices, value].map((argument) => ({
        row: argument.row,
        name: undefined,
        value: argument,
        isSpread: false,
      })),
      typeArgs: [],
      trailingLambda: undefined,
    };
  }

  protected assignToPlace(statement: AssignmentStatement, place: Place, value: Compiled): Exec {
    if (!statement.isReferenceSetter) place.checkSetterOptIn?.();
    const converted = this.expectType(value, place.type, statement.value.row);
    const toPlace = convertRepr(converted, reprOf(this.core, place.type), place.repr);
    place.recordAssignment?.(value);
    return (frame) =>
      place.withBound(frame, (bound) => {
        if (!bound.isSkipped) bound.set(toPlace(frame));
      });
  }

  protected compileCompoundAssignment(
    scope: Scope,
    context: FunctionContext,
    statement: AssignmentStatement,
    savedTarget?: Expression
  ): CompiledCompoundAssignment {
    const { operator, row } = statement;
    const operation = operator.slice(0, -1) as keyof typeof ASSIGN_OPERATORS;
    const assignName = ASSIGN_OPERATORS[operation];
    const mutating = (owner: FunctionContext): CompiledCompoundAssignment =>
      this.compileMutatingCompoundAssignment(
        scope,
        owner,
        savedTarget ? { ...statement, target: savedTarget } : statement,
        assignName
      );
    if (!this.isApplicableAssignment(context, mutating))
      return this.compileStoredCompoundAssignment(scope, context, statement, operation, savedTarget);
    if (
      this.isApplicableAssignment(context, (owner) =>
        this.compileStoredCompoundAssignment(scope, owner, statement, operation, savedTarget)
      )
    ) {
      this.error(
        row,
        `${operator} が ${assignName} と ${NUMBER_OPERATOR_NAMES[operation]} のどちらのことか決められません。val にするか、x = x ${operation} y と書いてください。`
      );
    }
    return mutating(context);
  }

  private compileMutatingCompoundAssignment(
    scope: Scope,
    context: FunctionContext,
    statement: AssignmentStatement,
    name: string
  ): CompiledCompoundAssignment {
    const { operator, row, value } = statement;
    const { target } = statement;
    const args: ArgumentSyntax[] = [{ row: value.row, name: undefined, value }];
    const call = (receiver: Compiled): Compiled => {
      const result = this.compileOperatorCall(scope, context, receiver, name, args, row, operator);
      if (!isNonNullClass(result.type, this.core.unit)) this.error(row, `${name} の戻り値の型は Unit にしてください。`);
      return result;
    };
    const compiled =
      target.kind === 'member' && target.isSafe
        ? this.compileMemberAccess(scope, context, target, call)
        : call(this.compileExpression(scope, context, target));
    return {
      assign: (frame) => {
        compiled.eval(frame);
      },
      operandType: compiled.callArguments?.types[0],
    };
  }

  private isApplicableAssignment(context: FunctionContext, compile: (probe: FunctionContext) => void): boolean {
    return this.withUseSiteChecksDeferred(true, () => this.probeApplicability(context, compile, true) === undefined);
  }

  private compileStoredCompoundAssignment(
    scope: Scope,
    context: FunctionContext,
    statement: AssignmentStatement,
    operation: keyof typeof ASSIGN_OPERATORS,
    savedTarget: Expression | undefined
  ): CompiledCompoundAssignment {
    const { row, target } = statement;
    const place = this.compilePlace(scope, context, target, row, 'compound');
    place.checkSetterOptIn?.();
    const skipped = place.canSkip ? this.flow.copy() : undefined;
    const current = new Handoff<BoundPlace>();
    const currentHolder: Compiled = savedTarget
      ? this.compileExpression(scope, context, savedTarget)
      : {
          type: place.readType ?? place.type,
          repr: place.repr,
          eval: () => current.get().get(),
        };
    const combined = this.compileArithmeticWith(scope, context, operation, currentHolder, statement.value, row);
    const toPlace = this.compoundWriteValue(place, combined, row);
    place.recordAssignment?.(combined);
    if (skipped) this.flow = Flow.merge([skipped, this.flow]);
    return {
      assign: (frame) =>
        place.withBound(frame, (bound) => {
          if (bound.isSkipped) return;
          const value = current.run(frame, bound, () => toPlace(frame));
          bound.set(value);
        }),
      operandType: combined.callArguments?.types[0],
    };
  }

  private compoundWriteValue(place: Place, combined: Compiled, row: number): Eval {
    if (place.selectSetterFor) {
      place.selectSetterFor(combined.type, combined.repr);
      return combined.eval;
    }
    return convertRepr(this.expectType(combined, place.type, row), reprOf(this.core, place.type), place.repr);
  }

  /** After `x = value`, a stable `x` has the value's type, which may be narrower than its declared one. */
  private narrowAfterAssignment(variable: VariableSymbol, value: Pick<Compiled, 'type' | 'stableKey'>): void {
    const key = keyOf(variable);
    const valueType = value.type;
    const declared = variable.type;
    this.flow.forget(key);
    const strictlyNarrower =
      !isSubtype(declared, valueType) ||
      (isPlatform(declared) && !mayBeNull(valueType)) ||
      (isNullable(declared) && !isNullable(valueType));
    if (isSubtype(valueType, declared) && strictlyNarrower && resolved(valueType).kind !== 'nothing')
      this.flow.narrowed.set(key, valueType);
    this.narrowToCase(key, value);
  }

  /** After a stable value takes an enum entry, a `when` on it need not cover the other entries, as in Kotlin 2.4. */
  private narrowToCase(key: string, value: Pick<Compiled, 'type' | 'stableKey'>): void {
    const found = caseOf(value);
    if (found) this.applyNarrowing(excludingCases(key, found.others));
  }

  compilePlace(scope: Scope, context: FunctionContext, target: Expression, row: number, use: PlaceUse): Place {
    const isCompound = use !== 'assignment';
    if (target.kind === 'name') return this.namePlace(scope, context, target, row, isCompound);
    if (target.kind === 'member') return this.memberPlace(scope, context, target, row, isCompound);
    if (target.kind === 'index') return this.indexPlace(scope, context, target, row);
    return this.error(row, 'ここには代入できません。');
  }

  /** A name as a place: a variable, a property of an implicit receiver or a companion object, or a top-level property. */
  // code-gauge-allow functionCognitiveComplexity -- Each resolved declaration supplies the receiver and assignment checks for the same target.
  private namePlace(
    scope: Scope,
    context: FunctionContext,
    target: Extract<Expression, { kind: 'name' }>,
    row: number,
    isCompound: boolean
  ): Place {
    const referenced = this.referenceProperties.get(target);
    if (referenced) {
      const receiver = this.freePropertyReceiver(referenced, context);
      return receiver
        ? this.propertyPlace(referenced, receiver, row, scope)
        : this.topLevelPlace(scope, context, referenced.symbol, row, isCompound);
    }
    const variable = this.findVariable(scope, target.name);
    if (variable) return this.variablePlace(scope, context, variable, row, isCompound);
    for (const receiver of this.receiversOf(scope)) {
      const property = this.findProperty(this.receiverTypeOf(receiver), target.name, row, scope);
      if (property) {
        if (isCompound) this.checkInitialized(context, property.symbol, property.symbol.name, row);
        return this.propertyPlace(
          property,
          {
            type: receiver.type,
            repr: reprOf(this.core, receiver.type),
            eval: this.receiverAccess(context, receiver),
            thisOf: receiver,
          },
          row,
          scope,
          !isCompound && receiver.context === context ? context : undefined
        );
      }
    }
    const companion = this.findCompanionProperty(scope, target.name, row);
    if (companion) return this.propertyPlace(companion.property, this.singletonValue(companion.holder), row, scope);
    const property = this.topLevelPlainProperty(target.name, row);
    if (property) return this.topLevelPlace(scope, context, property, row, isCompound);
    return this.error(row, `${target.name} が見つかりません。`);
  }

  // code-gauge-allow functionCognitiveComplexity -- qualifiers and safe calls share property legality and assignment flow.
  private memberPlace(
    scope: Scope,
    context: FunctionContext,
    target: Extract<Expression, { kind: 'member' }>,
    row: number,
    isCompound: boolean
  ): Place {
    if (target.receiver.kind === 'super') {
      if (target.isSafe) this.error(row, 'super には ?. を使えません。');
      const { property, receiver } = this.resolveSuperProperty(scope, context, target.name, row, target.receiver);
      return this.propertyPlace(property, receiver, row, scope);
    }
    const qualified = target.isSafe ? undefined : this.compileQualifier(scope, target.receiver);
    if (qualified?.kind === 'class')
      return this.classPropertyPlace(scope, context, qualified, target.name, row, isCompound);
    if (qualified) {
      const property = qualified.scope?.properties
        .get(target.name)
        ?.find((candidate) => !candidate.extensionReceiver && !this.isHidden(candidate));
      if (!property) this.error(row, `${qualified.path}.${target.name} が見つかりません。`);
      return this.topLevelPlace(scope, context, this.memberInSource(property), row, isCompound);
    }
    const receiver = this.compileExpression(scope, context, target.receiver);
    const property = this.findQualifiedProperty(
      target.isSafe ? nonNull(receiver.type) : receiver.type,
      target.name,
      row,
      scope
    );
    if (!target.isSafe) this.requirePropertyReceiver(receiver, property?.symbol, row);
    if (!property)
      return this.error(row, `${typeToString(resolved(receiver.type))} には ${target.name} がありません。`);
    if (target.isSafe) return this.safePlace(receiver, (holder) => this.propertyPlace(property, holder, row, scope));
    const isOwnReceiver = this.isCurrentClassInstance(receiver, context);
    if (isOwnReceiver && isCompound) this.checkInitialized(context, property.symbol, target.name, row);
    return this.propertyPlace(property, receiver, row, scope, isOwnReceiver && !isCompound ? context : undefined);
  }

  private classPropertyPlace(
    scope: Scope,
    context: FunctionContext,
    { cls, contract }: ClassBinding,
    name: string,
    row: number,
    isCompound: boolean
  ): Place {
    const holder = this.singletonType(cls, contract);
    const property = holder && this.findQualifiedProperty(holder, name, row, scope);
    if (!property || !holder) this.error(row, `${cls.name}.${name} が見つかりません。`);
    // A compound write reads the property first, which the object's own initializer may not do before it is set.
    if (isCompound) this.checkInitialized(context, property.symbol, name, row);
    return this.propertyPlace(property, this.singletonValue(holder), row, scope);
  }

  private topLevelPlace(
    scope: Scope,
    context: FunctionContext,
    property: PropertySymbol,
    row: number,
    isCompound: boolean
  ): Place {
    if (isCompound) this.checkGlobalInitialized(context, property, row);
    // A property imported from an object, such as `Config.count`, is stored on that object.
    const { owner } = property;
    const holder: Compiled | undefined = owner?.isObject
      ? { type: owner.type, repr: 'ref', eval: this.objectInstance(owner) }
      : undefined;
    return this.propertyPlace({ symbol: property, substitution: new Map() }, holder, row, scope);
  }

  private variablePlace(
    scope: Scope,
    context: FunctionContext,
    variable: VariableSymbol,
    row: number,
    isCompound: boolean
  ): Place {
    const { backingField, delegateRead, localDelegate } = variable;
    if (localDelegate) return this.localDelegatePlace(context, variable, localDelegate, row);
    if (backingField) return this.backingFieldPlace(context, variable, backingField, row);
    if (delegateRead) return this.unavailable(row, '委譲したローカル変数への代入');
    if (!variable.isVar) {
      // Parameters, loop variables, and the other variables a declaration gives a value are read-only as well.
      if (!variable.awaitsValue || isCompound)
        this.error(row, `val で宣言した ${variable.name} には、再び代入できません。`);
      if (!context.canInitializeIn(variable.owner))
        this.error(row, `val で宣言した ${variable.name} には、ラムダ式の中で代入できません。`);
      if (variable.owner !== context && !context.isProbe) variable.isCell = true;
    }
    const access = this.variableAccess(context, variable);
    const valueRead = isCompound ? this.readVariableValue(scope, context, variable, row) : undefined;
    const read = valueRead?.eval ?? access.read;
    return {
      type: variable.type,
      readType: valueRead?.type,
      repr: reprOf(this.core, variable.type),
      recordAssignment: (value) => {
        this.recordLocalWrite(context, variable, value.type);
        this.recordAssignment(context, variable, row);
        this.narrowAfterAssignment(variable, value);
      },
      withBound: (frame, use) => use({ get: () => read(frame), set: (value) => access.write(frame, value) }),
    };
  }

  private backingFieldPlace(
    context: FunctionContext,
    variable: VariableSymbol,
    field: NonNullable<VariableSymbol['backingField']>,
    row: number
  ): Place {
    if (!variable.isVar) this.error(row, `val で宣言した ${variable.name} には、再び代入できません。`);
    const { read, write } = this.backingFieldAccess(context, field);
    return {
      type: variable.type,
      repr: reprOf(this.core, variable.type),
      withBound: (frame, use) => use({ get: () => read(frame), set: (value) => write(frame, value) }),
    };
  }

  private recordLocalWrite(context: FunctionContext, variable: VariableSymbol, type: KType): void {
    for (
      let current = context;
      current !== variable.owner && current.inlineLambda && current.parent && (!context.isProbe || current.isProbe);
      current = current.parent
    )
      current.inlineWrites.add(variable);
    if (
      (!context.isProbe || variable.owner?.isProbe) &&
      context.directExecutionContext() !== variable.owner?.directExecutionContext()
    ) {
      variable.capturedWriteTypes.add(type);
    }
  }

  private localDelegatePlace(
    context: FunctionContext,
    variable: VariableSymbol,
    delegate: NonNullable<VariableSymbol['localDelegate']>,
    row: number
  ): Place {
    const { write } = delegate;
    if (!write) this.error(row, `val で宣言した ${variable.name} には、再び代入できません。`);
    const { read } = this.variableAccess(context, delegate.holder);
    return {
      type: variable.type,
      repr: reprOf(this.core, variable.type),
      readsBackAfterUpdate: true,
      withBound: (frame, use) => {
        const instance = read(frame);
        return frame.runtime.withNativeRoots([instance], () =>
          use({ get: () => delegate.read(frame, instance), set: (value) => write(frame, instance, value) })
        );
      },
    };
  }

  private propertyPlace(
    member: {
      symbol: PropertySymbol;
      isSuper?: true;
      substitution: Map<TypeParameterSymbol, KType> | ReadonlyMap<TypeParameterSymbol, KType>;
    },
    receiver: Compiled | undefined,
    row: number,
    scope: Scope,
    initializer?: FunctionContext
  ): Place {
    const { symbol } = member;
    const type = resolved(substitute(this.ensurePropertyType(symbol, row), member.substitution));
    const initializes = initializer !== undefined && this.mayInitializeVal(initializer, symbol);
    if (!symbol.isVar && !initializes) this.error(row, `val で宣言した ${symbol.name} には、再び代入できません。`);
    const receiverType = member.isSuper ? undefined : receiver?.type;
    this.checkAccessible(scope, symbol, row, receiverType);
    this.checkPrivateVarianceReceiver(symbol, receiver, row);
    if (symbol.isVar && !this.isVisible(scope, symbol, receiverType, symbol.setterVisibility)) {
      this.error(row, `${symbol.name} の set は ${symbol.setterVisibility} なので、ここからは代入できません。`);
    }
    if (symbol.isVar && symbol.setterVisibility !== symbol.visibility)
      this.checkInlineVisibility(scope.context, symbol, row, symbol.setterVisibility);
    const receiverEval: Eval = receiver ? this.memberReceiverEval(receiver, symbol) : () => NULL;
    const repr = this.propertyReprOf(symbol);
    return {
      type,
      repr,
      readsBackAfterUpdate: true,
      checkSetterOptIn:
        symbol.setterOptInMarkers.length > 0
          ? () => this.requireOptIn(symbol.setterOptInMarkers, symbol.name, row)
          : undefined,
      recordAssignment: initializes ? () => this.recordAssignment(initializer, symbol, row) : undefined,
      withBound: (frame, use) => {
        const target = receiverEval(frame);
        return frame.runtime.withNativeRoots([target], () =>
          use({
            get: () => getPropertyValue(symbol, frame, target, !member.isSuper),
            set: (value) => setPropertyValue(symbol, frame, target, value, !member.isSuper),
          })
        );
      },
    };
  }

  protected abstract propertyReprOf(symbol: PropertySymbol): Repr;

  /**
   * Keeps the receiver and indexes of `a[i]` rooted across its getter, operator, and setter.
   */
  // code-gauge-allow functionNcss -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private indexPlace(
    scope: Scope,
    context: FunctionContext,
    target: Extract<Expression, { kind: 'index' }>,
    row: number
  ): Place {
    const indexTypes = this.probeIndexArgumentTypes(scope, context, target);
    const receiver = this.compileExpression(scope, context, target.receiver);
    const indexValues = target.indices.map((index, position) =>
      this.compileExpression(scope, context, index, indexTypes[position])
    );
    const handoff = new Handoff<HeldIndex>();
    const held = (): HeldIndex => handoff.get();
    const receiverHolder: Compiled = { type: receiver.type, repr: receiver.repr, eval: () => held().receiver };
    const indexScope = new Scope(scope, context);
    const heldName = (name: string, type: KType, read: (frame: Frame) => Value): ArgumentSyntax => {
      const variable = new VariableSymbol(name, type, false, 0, -1, row);
      variable.owner = context;
      variable.delegateRead = read;
      indexScope.variables.set(name, variable);
      this.flow.assigned.add(variable);
      return { row, name: undefined, value: { kind: 'name', row, name } };
    };
    const indexArgs = indexValues.map((compiled, index) =>
      heldName(`\0index${index}`, compiled.type, () => held().indexes[index])
    );
    const heldValue: Eval = () => held().value;
    const getter = this.resolveOperator(indexScope, context, receiverHolder, 'get', indexArgs, row, '[]');
    const { type } = getter.compiled;
    const repr = reprOf(this.core, type);
    let setEval: Eval;
    const getEval = convertRepr(getter.compiled.eval, getter.compiled.repr, repr);
    const receiverEval = this.checkedMemberReceiver(receiver, getter.call.symbol);
    const indexEvals = indexValues.map((compiled) => this.convertTo(compiled, compiled.type, row));
    return {
      type,
      repr,
      readsBackAfterUpdate: true,
      selectSetterFor: (written, valueRepr = repr) => {
        const evaluate = convertRepr(heldValue, valueRepr, reprOf(this.core, written));
        const valueArg = heldName('\0assigned', written, evaluate);
        setEval = this.resolveOperator(indexScope, context, receiverHolder, 'set', [...indexArgs, valueArg], row, '[]=')
          .compiled.eval;
      },
      withBound: (frame, use) => {
        const state: HeldIndex = { receiver: receiverEval(frame), indexes: [], value: undefined };
        return handoff.run(frame, state, () => {
          for (const evaluate of indexEvals) state.indexes.push(evaluate(frame));
          return use({
            get: () => getEval(frame),
            set: (value) => {
              state.value = value;
              setEval(frame);
            },
          });
        });
      },
    };
  }

  protected probeIndexArgumentTypes(
    scope: Scope,
    context: FunctionContext,
    target: Extract<Expression, { kind: 'index' }>,
    expected?: KType
  ): (KType | undefined)[] {
    let types: (KType | undefined)[] | undefined;
    const error = this.withUseSiteChecksDeferred(true, () =>
      this.probeApplicability(
        context,
        (probe) => {
          const { call } = this.resolveIndexRead(scope, probe, target, expected);
          types = call.compiledArgs.map((argument) => argument?.type);
        },
        true
      )
    );
    if (error) throw error;
    if (!types) throw new Error('An indexed read probe must provide its argument types');
    return types;
  }

  // Loops.

  protected newLoop(scope: Scope, label: string | undefined): LoopContext {
    const outerVals = new Set<VariableSymbol>();
    for (let current: Scope | undefined = scope; current; current = current.parent) {
      for (const variable of current.variables.values()) if (!variable.isVar) outerVals.add(variable);
    }
    return { identity: {}, label, outerVals, breaks: [], continues: [], valWrites: new Map() };
  }

  protected recordAssignment(context: FunctionContext, target: VariableSymbol | PropertySymbol, row: number): void {
    if (!target.isVar) {
      if (this.flow.maybeAssigned.has(target))
        this.error(row, `val で宣言した ${target.name} には、再び代入できません。`);
      const initializer = this.uninitializedProperties;
      if (
        !(target instanceof VariableSymbol) &&
        !context.isProbe &&
        initializer?.context === context.directExecutionContext()
      )
        initializer.deferred?.write({ property: target, row });
      this.recordLoopValWrite(context, target, row);
    }
    this.flow.assigned.add(target);
    this.flow.maybeAssigned.add(target);
  }

  private recordLoopValWrite(context: FunctionContext, target: VariableSymbol | PropertySymbol, row: number): void {
    if (this.flow.isDead) return;
    for (const loop of context.loops) {
      if (!(target instanceof VariableSymbol) || loop.outerVals.has(target)) loop.valWrites.set(target, row);
    }
  }

  protected withLoopCondition<T>(
    context: FunctionContext,
    loop: LoopContext,
    allowsJumps: boolean,
    compile: () => T
  ): T {
    context.loops.push(allowsJumps ? loop : { ...loop, conditionWritesOnly: true });
    try {
      return compile();
    } finally {
      context.loops.pop();
    }
  }

  protected checkLoopBackEdge(loop: LoopContext, backEdge: Flow): void {
    if (backEdge.isDead) return;
    for (const [target, row] of loop.valWrites) {
      if (backEdge.maybeAssigned.has(target))
        this.error(row, `val で宣言した ${target.name} には、再び代入できません。`);
    }
  }

  private runLoopBody(loop: LoopContext, body: Exec, frame: Frame): 'break' | undefined {
    try {
      body(frame);
    } catch (error) {
      if (error instanceof LoopSignal && error.loop === loop.identity) return error.isBreak ? 'break' : undefined;
      throw error;
    }
    return undefined;
  }

  private compileLoopBody(
    scope: Scope,
    context: FunctionContext,
    loop: LoopContext,
    body: Block,
    bodyScope?: Scope
  ): Exec {
    context.loops.push(loop);
    try {
      const compiled = this.compileStatementsValue(
        bodyScope ?? new Scope(scope, context),
        context,
        body.statements,
        undefined,
        true,
        true
      );
      const evaluate = compiled.eval;
      return (frame) => {
        evaluate(frame);
      };
    } finally {
      context.loops.pop();
    }
  }

  private compileWhile(scope: Scope, context: FunctionContext, statement: WhileStatement): Exec {
    this.forgetAssignedIn(scope, [...statement.body.statements]);
    this.forgetAssignedIn(scope, statement.condition);
    const loop = this.newLoop(scope, statement.label);
    const condition = this.withLoopCondition(context, loop, false, () =>
      this.compileCondition(scope, context, statement.condition)
    );
    const normalExit = this.withNarrowing(this.flow, condition.whenFalse);
    normalExit.isDead ||= condition.compiled.constant === true;
    this.applyNarrowing(condition.whenTrue);
    this.flow.isDead ||= condition.compiled.constant === false;
    const body = this.compileLoopBody(scope, context, loop, statement.body);
    this.checkLoopBackEdge(loop, Flow.merge([this.flow, ...loop.continues]));
    this.flow = Flow.merge([normalExit, ...loop.breaks]);
    const test = condition.compiled.eval;
    return (frame) => {
      while (test(frame) as boolean) {
        frame.runtime.spend();
        if (this.runLoopBody(loop, body, frame) === 'break') return;
      }
    };
  }

  // code-gauge-allow functionNcss -- the loop shares its locals and condition between analysis and execution.
  private compileDoWhile(scope: Scope, context: FunctionContext, statement: DoWhileStatement): Exec {
    this.forgetAssignedIn(scope, [...statement.body.statements]);
    this.forgetAssignedIn(scope, statement.condition);
    const loop = this.newLoop(scope, statement.label);
    // The condition sees the body's variables, as Kotlin's scoping of do-while does.
    const bodyScope = new Scope(scope, context);
    context.loops.push(loop);
    let bodyEval: Eval;
    const firstSlot = context.info.slotCount;
    try {
      bodyEval = this.compileStatementsValue(
        bodyScope,
        context,
        statement.body.statements,
        undefined,
        true,
        false
      ).eval;
    } finally {
      context.loops.pop();
    }
    this.flow = Flow.merge([this.flow, ...loop.continues.splice(0)]);
    const condition = this.withLoopCondition(context, loop, true, () =>
      this.compileCondition(bodyScope, context, statement.condition)
    );
    const backEdge = this.withNarrowing(this.flow, condition.whenTrue);
    backEdge.isDead ||= condition.compiled.constant === false;
    this.checkLoopBackEdge(loop, Flow.merge([backEdge, ...loop.continues]));
    const test = condition.compiled.eval;
    const lastSlot = context.info.slotCount;
    const conditionExit = this.withNarrowing(this.flow, condition.whenFalse);
    conditionExit.isDead ||= condition.compiled.constant === true;
    this.flow = Flow.merge([conditionExit, ...loop.breaks]);
    const body: Exec = (frame) => {
      bodyEval(frame);
    };
    return (frame) => {
      while (true) {
        try {
          frame.runtime.spend();
          if (this.runLoopBody(loop, body, frame) === 'break') return;
          while (true) {
            try {
              if (!(test(frame) as boolean)) return;
              break;
            } catch (error) {
              if (!(error instanceof LoopSignal) || error.loop !== loop.identity) throw error;
              if (error.isBreak) return;
              frame.runtime.spend();
            }
          }
        } finally {
          for (let slot = firstSlot; slot < lastSlot; slot++) frame.locals[slot] = UNASSIGNED;
        }
      }
    };
  }

  protected compileFor(
    scope: Scope,
    context: FunctionContext,
    statement: ForStatement,
    iterable = this.compileExpression(scope, context, statement.iterable)
  ): Exec {
    this.forgetAssignedIn(scope, [...statement.body.statements]);
    const loopScope = new Scope(scope, context);
    const loop = this.newLoop(scope, statement.label);
    const firstSlot = context.info.slotCount;
    const progression = this.progressionOf(iterable.type);
    const { elementType, elementRepr, start, next } = progression
      ? this.progressionStepping(progression)
      : this.iteratorStepping(loopScope, context, iterable, statement.row);
    const bind = this.compileLoopBinding(
      loopScope,
      context,
      statement.variable,
      elementType,
      elementRepr,
      statement.row
    );
    const beforeBody = this.flow.copy();
    const body = this.compileLoopBody(loopScope, context, loop, statement.body);
    const nextIteration = Flow.merge([this.flow, ...loop.continues]);
    this.checkLoopBackEdge(loop, nextIteration);
    this.flow = Flow.merge([beforeBody, nextIteration, ...loop.breaks]);
    const lastSlot = context.info.slotCount;
    const iterableEval = iterable.eval;
    return (frame) => {
      const value = iterableEval(frame);
      const mark = frame.temporaries.length;
      frame.temporaries.push(value);
      try {
        const state = start(frame, value);
        frame.temporaries.push(state as unknown as Value);
        while (next(frame, state)) {
          frame.runtime.spend();
          bind(frame, state.value);
          if (this.runLoopBody(loop, body, frame) === 'break') return;
        }
      } finally {
        frame.temporaries.length = mark;
        for (let slot = firstSlot; slot < lastSlot; slot++) frame.locals[slot] = UNASSIGNED;
      }
    };
  }

  /** Steps through a range or progression of numbers or characters, without an iterator, as Kotlin compiles it. */
  private progressionStepping(progression: PrimitiveKind): LoopStepping {
    const isLong = progression === 'Long';
    return {
      elementType: this.primitiveType(progression),
      elementRepr: progression,
      start: (frame, value) => {
        // An overridden range property read by a superclass initializer is still null.
        if (value === undefined) return frame.runtime.throwError(frame, 'java.lang.NullPointerException');
        const [first, last, stepValue] = (value as KObject).fields as (number | bigint)[];
        return {
          current: first,
          last,
          step: stepValue,
          isDone: isEmptyProgression(first, last, stepValue),
          iterator: undefined,
        };
      },
      next: (_, state) => {
        if (state.isDone) return false;
        state.value = state.current;
        if (state.current === state.last) state.isDone = true;
        else
          state.current = isLong
            ? (state.current as bigint) + (state.step as bigint)
            : ((state.current as number) + (state.step as number)) & (progression === 'Char' ? 0xff_ff : -1);
        return true;
      },
    };
  }

  /** Steps through an iterable with the `iterator()`, `hasNext()`, and `next()` that it resolves to. */
  private iteratorStepping(loopScope: Scope, context: FunctionContext, iterable: Compiled, row: number): LoopStepping {
    const iterableHandoff = new Handoff<Value>();
    const stateHandoff = new Handoff<LoopState>();
    const iteratorCall = this.compileOperatorCall(
      loopScope,
      context,
      { ...iterable, eval: () => iterableHandoff.get() },
      'iterator',
      [],
      row,
      'for の in'
    );
    const iterator = { ...iteratorCall, eval: () => stateHandoff.get().iterator };
    const callOnIterator = (name: string): Compiled =>
      this.compileOperatorCall(loopScope, context, iterator, name, [], row, `for の ${name}`);
    const hasNext = callOnIterator('hasNext');
    const nextCall = callOnIterator('next');
    const iteratorEval = iteratorCall.eval;
    const hasNextEval = checkedBoolean(hasNext, convertRepr(hasNext.eval, hasNext.repr, 'ref'));
    const nextEval = nextCall.eval;
    return {
      elementType: nextCall.type,
      elementRepr: nextCall.repr,
      start: (frame, value) =>
        iterableHandoff.run(frame, value, () => ({
          current: 0,
          last: 0,
          step: 0,
          isDone: false,
          iterator: iteratorEval(frame),
        })),
      next: (frame, state) =>
        stateHandoff.run(frame, state, () => {
          if (!(hasNextEval(frame) as boolean)) return false;
          state.value = nextEval(frame);
          return true;
        }),
    };
  }

  /** The kind of the numbers a range or progression of the standard library steps through. */
  protected abstract progressionOf(type: KType): 'Int' | 'Long' | 'Char' | undefined;

  // code-gauge-allow functionNcss -- The loop binding and destructured slots belong to the same iteration scope.
  protected compileLoopBinding(
    scope: Scope,
    context: FunctionContext,
    variable: ForStatement['variable'],
    elementType: KType,
    elementRepr: Repr,
    row: number
  ): (frame: Frame, value: Value) => void {
    const stepRow = this.recordsSteps && !this.file.isLibrary ? row : undefined;
    if ('name' in variable) {
      if (variable.annotations?.length)
        this.checkAnnotationAfterHeaders(scope, variable.annotations, annotationSite(['VALUE_PARAMETER']));
      const declared = variable.type ? this.resolveType(scope, variable.type) : undefined;
      if (declared && !isSubtype(elementType, declared)) this.error(row, typeMismatchMessage(declared, elementType));
      const type = declared ?? elementType;
      const write = this.bindLoopLocal(scope, context, variable.name, type, variable.row);
      const element = new Handoff<Value>();
      const targetRepr = reprOf(this.core, type);
      const convert = checkPlatformNotNull(
        convertRepr(() => element.get(), elementRepr, targetRepr),
        elementType,
        type,
        targetRepr
      );
      const isAnswered = this.isAnswered(type);
      return (frame, value) => {
        element.run(frame, value, () => write(frame, convert(frame)));
        frame.runtime.steps.stepBinding(stepRow, isAnswered);
      };
    }
    const holder = this.newVariable(scope, context, '\0element', elementType, false, row, false);
    scope.variables.delete('\0element');
    this.flow.assigned.add(holder);
    const holderAccess = this.variableAccess(context, holder);
    const holderCompiled: Compiled = { type: elementType, repr: elementRepr, eval: holderAccess.read };
    const parts = this.compileComponents(scope, context, holderCompiled, variable.names, row);
    const writes = parts.map((part) => {
      if (!part) return;
      const write = this.bindLoopLocal(scope, context, part.name, part.type, part.row);
      return (frame: Frame) => write(frame, part.value(frame));
    });
    return (frame, value) => {
      holderAccess.write(frame, value);
      for (const write of writes) write?.(frame);
      frame.runtime.steps.stepBinding(stepRow, true);
    };
  }

  private bindLoopLocal(
    scope: Scope,
    context: FunctionContext,
    name: string,
    type: KType,
    row: number
  ): (frame: Frame, value: Value) => void {
    const symbol = this.newVariable(scope, context, name, type, false, row);
    this.flow.assigned.add(symbol);
    return this.variableAccess(context, symbol).write;
  }

  private compileComponents(
    scope: Scope,
    context: FunctionContext,
    holderCompiled: Compiled,
    names: DestructuringDecl['names'],
    row: number
  ): ({ name: string; type: KType; value: Eval; row: number } | undefined)[] {
    return names.map((part, index) => {
      if (part.annotations?.length)
        this.checkAnnotationAfterHeaders(scope, part.annotations, annotationSite(['LOCAL_VARIABLE']));
      if (part.name === undefined) {
        if (part.type) this.resolveType(scope, part.type);
        return;
      }
      const component = this.compileOperatorCall(
        scope,
        context,
        holderCompiled,
        `component${index + 1}`,
        [],
        row,
        `分解宣言の ${index + 1} 番目`
      );
      const declared = part.type ? this.resolveType(scope, part.type) : undefined;
      const type = declared ?? component.type;
      const value = this.expectType(component, type, row);
      return { name: part.name, type, value, row: part.row };
    });
  }

  // Control structures as expressions.

  protected compileIf(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'if' }>,
    expected: KType | undefined,
    use: ExpressionUse
  ): Compiled {
    const { row } = expression;
    const branchUse = use === 'inferUnit' && !expression.elseBranch ? true : use;
    if (branchUse !== true && !expression.elseBranch)
      this.error(row, 'if を式として使うときは、else も書いてください。');
    const condition = this.compileCondition(scope, context, expression.condition);
    const before = this.flow.copy();
    const { thenBranch, elseBranch } = expression;
    const thenFlow = this.withNarrowing(before, condition.whenTrue);
    const elseFlow = this.withNarrowing(before, condition.whenFalse);
    if (expression.elseIsUnreachable) elseFlow.isDead = true;
    const entries = [{ body: thenBranch, flow: thenFlow }];
    if (elseBranch) entries.push({ body: elseBranch, flow: elseFlow });
    const compiled = this.compileResultBranches(scope, context, entries, expected, branchUse);
    const branches = compiled.map(({ value }) => value);
    const flows = compiled.map(({ flow }) => flow);
    if (!elseBranch) flows.push(elseFlow);
    this.flow = Flow.merge(flows);
    const inferredUnit = use === 'inferUnit' && (branchUse === true || branches.some((branch) => branch.inferredUnit));
    const asStatement = branchUse === true || inferredUnit;
    const type = asStatement ? this.unitType : this.branchType(branches, expected);
    const repr = asStatement ? 'ref' : reprOf(this.core, type);
    const [thenEval, elseEval] = branches.map((branch) =>
      asStatement
        ? discardResult(branch.eval)
        : convertRepr(this.convertTo(branch, type, row), reprOf(this.core, type), repr)
    );
    return {
      type,
      repr,
      inferredUnit: inferredUnit || undefined,
      eval: ifEval(condition.compiled.eval, thenEval, elseEval),
    };
  }

  private compileResultBranches(
    scope: Scope,
    context: FunctionContext,
    branches: { body: Block; flow: Flow }[],
    expected: KType | undefined,
    use: ExpressionUse
  ): { value: Compiled; flow: Flow }[] {
    const hint = this.inferBranchType(
      context,
      branches.map(({ body }) => body),
      expected,
      use,
      (index, probe) => {
        const { body, flow } = branches[index];
        this.flow = flow.copy();
        return this.compileBlockValue(scope, probe, body, undefined, use);
      }
    );
    return branches.map(({ body, flow }) => {
      this.flow = flow;
      const value = this.compileBlockValue(scope, context, body, typeForBranch(body, expected, hint), use);
      return { value, flow: this.flow };
    });
  }

  private inferBranchType(
    context: FunctionContext,
    blocks: Block[],
    expected: KType | undefined,
    use: ExpressionUse,
    compile: (index: number, probe: FunctionContext) => Compiled
  ): KType | undefined {
    if (use === true || !needsSiblingHint(expected) || !blocks.some(isBareCall)) return undefined;
    const types = blocks.flatMap((block, index) => {
      if (isBareCall(block)) return [];
      const type = this.probeResultType(context, (probe) => compile(index, probe));
      return type ? [type] : [];
    });
    return siblingResultType(types, expected);
  }

  private isConstantTrue(compiled: Compiled): boolean {
    return compiled.constant === true;
  }

  /** The common type of the branches of an `if`, `when`, or `try` used as an expression. */
  private branchType(branches: Compiled[], expected: KType | undefined): KType {
    // A variable bound from elsewhere, as `V` of `getOrElse` on a Long map, types the literals as its bounds' integer type
    // does a sibling's; one nothing has bound yet, as `R` of `sortedBy`, leaves them to their siblings.
    const hint = expected && resolved(expected);
    const bounds =
      hint?.kind === 'variable' && !hint.variable.fixed
        ? hint.variable.lower.map((type): Compiled => ({ type, repr: 'ref', eval: () => {} }))
        : [];
    const joined = this.joinedTypes([...branches, ...bounds]);
    const decides = hint && !hasOpenVariables(hint);
    const types = branches.map((branch, index) =>
      branch.integerLiteral && decides
        ? this.acceptsArgument(branch, expected)
          ? expected
          : branch.type
        : joined[index]
    );
    if (expected && types.every((type, index) => this.acceptsArgument({ ...branches[index], type }, expected))) {
      const common = commonSupertype(types);
      return isSubtype(common, expected) ? common : expected;
    }
    return commonSupertype(types);
  }

  // code-gauge-allow functionCognitiveComplexity -- exhaustiveness selects the result type and participates in branch flow.
  // code-gauge-allow functionNcss -- the parts of the construct this function compiles follow one another, and splitting them would only rename them.
  protected compileWhen(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'when' }>,
    expected: KType | undefined,
    use: ExpressionUse
  ): Compiled {
    const { row } = expression;
    if (expression.subjectVariable) scope = new Scope(scope, context);
    const firstSubjectSlot = context.info.slotCount;
    const subject = expression.subject && this.compileWhenSubject(scope, context, expression);
    const subjectSlot = subject ? context.allocate('\0subject', subject.type, false) : -1;
    const subjectValue: Compiled | undefined = subject && {
      type: subject.type,
      repr: subject.repr,
      eval: (frame) => frame.locals[subjectSlot] as Value,
      stableKey: subject.stableKey,
      whenNonNull: subject.whenNonNull,
      narrowing: subject.narrowing,
    };
    const before = this.flow.copy();
    const covered = new WhenCoverage();
    let hasElse = false;
    const heads = expression.entries.map((entry) => {
      if (hasElse) this.error(entry.row, 'else は、when の最後に書いてください。');
      hasElse = entry.conditions.length === 0 && !entry.guard;
      return entry.guard
        ? this.compileGuardedEntryHead(scope, context, subjectValue, entry)
        : this.compileWhenEntryHead(scope, context, subjectValue, entry, covered);
    });
    const afterHeads = this.flow;
    const branches = this.compileResultBranches(
      scope,
      context,
      expression.entries.map((entry, index) => ({ body: entry.body, flow: heads[index].flow })),
      expected,
      use
    );
    const entries = heads.map(({ tests }, index) => ({ tests, body: branches[index].value }));
    const branchFlows = branches.map(({ flow }) => flow);
    const isExhaustive = hasElse || (subject !== undefined && this.coversSubject(subject, covered.cases, before));
    const inferredUnit = use === 'inferUnit' && (!isExhaustive || entries.some((entry) => entry.body.inferredUnit));
    const asStatement = use === true || inferredUnit;
    this.checkWhenExhaustive(subject, isExhaustive, asStatement, row);
    if (!isExhaustive) branchFlows.push(afterHeads);
    this.flow = branchFlows.length > 0 ? Flow.merge(branchFlows) : before;
    const bodies = entries.map((entry) => entry.body);
    const type = asStatement || bodies.length === 0 ? this.unitType : this.branchType(bodies, expected);
    const repr = asStatement ? 'ref' : reprOf(this.core, type);
    const compiledEntries = entries.map((entry) => ({
      tests: entry.tests,
      body: asStatement
        ? discardResult(entry.body.eval)
        : convertRepr(this.convertTo(entry.body, type, row), reprOf(this.core, type), repr),
    }));
    return {
      type,
      repr,
      inferredUnit: inferredUnit || undefined,
      exhaustiveWhen: isExhaustive || undefined,
      // A non-null Boolean subject is consumed as a condition is.
      eval: whenEval(
        subject &&
          (isNonNullClass(subject.type, this.core.boolean) ||
            (isPlatform(resolved(subject.type)) &&
              this.isClass(subject.type, this.core.boolean) &&
              !hasElse &&
              !covered.cases.has('null')))
          ? checkedBoolean(subject, subject.eval)
          : subject?.eval,
        subjectSlot,
        firstSubjectSlot,
        compiledEntries
      ),
    };
  }

  /** The subject of `when`, which `when (val x = ...)` also stores in its variable, whose smart casts the branches see. */
  private compileWhenSubject(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'when' }>
  ): Compiled {
    const declaration = expression.subjectVariable;
    const subject = expression.subject as Expression;
    if (!declaration) return this.compileExpression(scope, context, subject);
    const annotations = declaration.annotations ?? [];
    const { declared, initializer } = this.withOptIns(this.optInsOf(scope, annotations), () => {
      this.checkAnnotationAfterHeaders(scope, annotations, annotationSite(['LOCAL_VARIABLE']));
      const declared = declaration.type && this.resolveType(scope, declaration.type);
      return { declared, initializer: this.compileExpression(scope, context, subject, declared) };
    });
    const type = declared ?? this.inferredVariableType(initializer);
    const value = this.expectType(initializer, type, declaration.row);
    const variable = this.newVariable(scope, context, declaration.name, type, false, declaration.row);
    this.flow.assigned.add(variable);
    this.flow.maybeAssigned.add(variable);
    if (!declared) {
      if (initializer.stableKey) this.flow.bindSubject(keyOf(variable), initializer.stableKey);
      this.narrowToCase(keyOf(variable), initializer);
    }
    const { write } = this.variableAccess(context, variable);
    const read = this.readVariable(scope, context, variable, declaration.row);
    const readEval = read.eval;
    return {
      ...read,
      eval: (frame) => {
        write(frame, value(frame));
        return readEval(frame);
      },
    };
  }

  /** Checks where a when's branch may have an `if` guard, as kotlinc does. */
  protected checkGuardedEntry(
    hasSubject: boolean,
    entry: Extract<Expression, { kind: 'when' }>['entries'][number]
  ): void {
    if (!hasSubject) this.error(entry.row, 'if のガードは、主語のある when にだけ書けます。');
    if (entry.conditions.length > 1)
      this.error(entry.conditions[1].row, 'if のガードがある分岐には、条件を1つだけ書けます。');
  }

  /**
   * The head of a branch with a guard, as `is Int if x > 0 ->` or `else if c ->`, which matches when its condition and
   * then its guard hold. A later branch can be reached through either a failed condition or a failed guard.
   */
  private compileGuardedEntryHead(
    scope: Scope,
    context: FunctionContext,
    subject: Compiled | undefined,
    entry: Extract<Expression, { kind: 'when' }>['entries'][number]
  ): { tests: ((frame: Frame) => boolean)[]; flow: Flow } {
    this.checkGuardedEntry(subject !== undefined, entry);
    const [condition] = entry.conditions;
    let matches: (frame: Frame) => boolean = alwaysMatches;
    let unmatched: Flow | undefined;
    if (condition) {
      const compiled = this.compileWhenCondition(scope, context, subject, condition, new WhenCoverage());
      matches = compiled.test;
      unmatched = this.withNarrowing(this.flow, compiled.whenFalse);
      this.applyNarrowing(compiled.whenTrue);
    }
    const guard = this.compileCondition(scope, context, entry.guard as Expression);
    const flow = this.withNarrowing(this.flow, guard.whenTrue);
    const rejected = this.withNarrowing(this.flow, guard.whenFalse);
    this.flow = unmatched ? Flow.merge([unmatched, rejected]) : rejected;
    const guardEval = guard.compiled.eval;
    return { tests: [(frame) => matches(frame) && (guardEval(frame) as boolean)], flow };
  }

  private compileWhenEntryHead(
    scope: Scope,
    context: FunctionContext,
    subject: Compiled | undefined,
    entry: Extract<Expression, { kind: 'when' }>['entries'][number],
    covered: WhenCoverage
  ): { tests: ((frame: Frame) => boolean)[]; flow: Flow } {
    if (entry.conditions.length === 0) return { tests: [], flow: this.flow.copy() };
    if (!subject && entry.conditions.length > 1)
      this.error(entry.conditions[1].row, '主語のない when では、条件をカンマで区切らずに || でつないでください。');
    const tests: ((frame: Frame) => boolean)[] = [];
    // A condition runs only after the earlier ones failed, and any may match, skipping the later ones.
    const matches: Flow[] = [];
    for (const condition of entry.conditions) {
      const compiled = this.compileWhenCondition(scope, context, subject, condition, covered);
      tests.push(compiled.test);
      matches.push(this.withNarrowing(this.flow, compiled.whenTrue));
      this.flow = this.withNarrowing(this.flow, compiled.whenFalse);
    }
    return { tests, flow: Flow.merge(matches) };
  }

  /** Rejects a `when` that misses cases, where an expression or a statement over a sealed type must cover all. */
  private checkWhenExhaustive(
    subject: Compiled | undefined,
    isExhaustive: boolean,
    asStatement: boolean,
    row: number
  ): void {
    const needsExhaustive = !asStatement || (subject !== undefined && this.isSealedLike(subject.type));
    if (!needsExhaustive || isExhaustive) return;
    this.error(
      row,
      asStatement
        ? 'when の分岐が足りません。すべての場合か else を書いてください。'
        : 'when を式として使うときは、すべての場合か else を書いてください。'
    );
  }

  private compileWhenCondition(
    scope: Scope,
    context: FunctionContext,
    subject: Compiled | undefined,
    condition: WhenCondition,
    covered: WhenCoverage
  ): { test: (frame: Frame) => boolean; whenTrue: Map<string, KType>; whenFalse: Map<string, KType> } {
    if (!subject) {
      if (condition.kind !== 'expression')
        this.error(condition.row, '主語のない when には、is や in の条件を書けません。');
      const compiled = this.compileCondition(scope, context, condition.expression);
      const evaluate = compiled.compiled.eval;
      return {
        test: (frame) => evaluate(frame) as boolean,
        whenTrue: compiled.whenTrue,
        whenFalse: compiled.whenFalse,
      };
    }
    if (condition.kind === 'is') {
      const type = this.checkableType(scope, condition.type, condition.row, subject.type);
      const test = framedInstanceTest(this.core, type);
      const evaluate = convertRepr(subject.eval, subject.repr, 'ref');
      const narrowing = this.typeTestNarrowing(subject, type);
      covered.coverTypeCases(subject.type, type, condition.negated, this.core.boolean);
      const exclusion = isExclusion(subject, type);
      return condition.negated
        ? { test: (frame) => !test(frame, evaluate(frame)), whenTrue: exclusion, whenFalse: narrowing }
        : { test: (frame) => test(frame, evaluate(frame)), whenTrue: narrowing, whenFalse: exclusion };
    }
    if (condition.kind === 'in') return this.compileWhenIn(scope, context, subject, condition);
    return this.compileWhenValue(scope, context, subject, condition.expression, condition.row, covered.cases);
  }

  /** A `when` branch's `in` or `!in` condition, which tests the subject. */
  private compileWhenIn(
    scope: Scope,
    context: FunctionContext,
    subject: Compiled,
    condition: Extract<WhenCondition, { kind: 'in' }>
  ): { test: (frame: Frame) => boolean; whenTrue: Map<string, KType>; whenFalse: Map<string, KType> } {
    const subjectName = '\0whenSubject';
    const conditionScope = new Scope(scope, context);
    const variable = new VariableSymbol(subjectName, subject.type, false, 0, -1, condition.row);
    variable.owner = context;
    variable.delegateRead = convertRepr(subject.eval, subject.repr, reprOf(this.core, subject.type));
    conditionScope.variables.set(subjectName, variable);
    this.flow.assigned.add(variable);
    const compiled = this.compileIn(
      conditionScope,
      context,
      { kind: 'name', row: condition.row, name: subjectName },
      condition.expression,
      condition.negated,
      condition.row
    );
    const evaluate = compiled.eval;
    return { test: (frame) => evaluate(frame) as boolean, whenTrue: new Map(), whenFalse: new Map() };
  }

  /** A `when` branch's value, which the subject equals for the branch to run. */
  private compileWhenValue(
    scope: Scope,
    context: FunctionContext,
    subject: Compiled,
    expression: Expression,
    row: number,
    covered: Set<string>
  ): { test: (frame: Frame) => boolean; whenTrue: Map<string, KType>; whenFalse: Map<string, KType> } {
    // A literal keeps its own type here, as kotlinc rejects `6` among a Long subject's branches and `6u` among a ULong's.
    const subjectKind = this.primitiveOf(nonNull(subject.type));
    const keepsIntLiterals = subjectKind !== undefined && LITERAL_KEEPING_KINDS.has(subjectKind);
    const value = this.compileExpression(
      scope,
      context,
      expression,
      keepsIntLiterals ? undefined : nonNull(subject.type)
    );
    this.checkEqualityApplicable(subject, value, row, '==');
    this.recordCovered(value, expression, covered);
    const subjectEval = convertRepr(subject.eval, subject.repr, 'ref');
    const valueEval = convertRepr(
      this.convertTo(value, value.integerLiteral ? nonNull(subject.type) : value.type, row),
      reprOf(this.core, value.integerLiteral ? nonNull(subject.type) : value.type),
      'ref'
    );
    // Two primitive operands compare as numbers, as `0.0 == -0.0` does; an `Any` operand compares with `equals`.
    const comparesPrimitives =
      subjectKind !== undefined &&
      (value.integerLiteral !== undefined || this.primitiveOf(nonNull(value.type)) !== undefined);
    // Compiled on its own, a literal has the type its suffixes and magnitude give it, as `2147483648` is a Long.
    if (keepsIntLiterals && value.integerLiteral && this.primitiveOf(value.type) !== subjectKind) {
      this.error(
        row,
        `演算子 == は ${typeToString(resolved(subject.type))} と ${typeToString(resolved(value.type))} には使えません。`
      );
    }
    const nullLiteral = isNullLiteral(expression);
    const valueCase = caseOf(value);
    const narrowing =
      subject.stableKey && valueCase ? excludingCases(subject.stableKey, [valueCase.id]) : new Map<string, KType>();
    if (resolved(value.type).kind === 'nothing' && subject.stableKey)
      narrowing.set(subject.stableKey, nonNull(subject.type));
    const equality = this.equalityNarrowing(subject, value, false, [undefined, expression]);
    for (const [key, type] of equality.whenFalse) narrowing.set(key, type);
    return {
      test: whenValueTest(subjectEval, nullLiteral ? undefined : valueEval, comparesPrimitives),
      whenTrue: nullLiteral ? new Map() : equality.whenTrue,
      whenFalse: narrowing,
    };
  }

  /** Notes the constants a `when` branch covers: enum entries, objects, `true`, `false`, and `null`. */
  private recordCovered(value: Compiled, expression: Expression, covered: Set<string>): void {
    if (expression.kind === 'boolean') covered.add(String(expression.value));
    if (expression.kind === 'null') covered.add('null');
    const found = caseOf(value);
    if (found) covered.add(found.id);
  }

  /** Whether a `when` statement on the subject must cover every case, as one on an enum, sealed type, or Boolean must. */
  private isSealedLike(type: KType): boolean {
    const actual = resolved(type);
    return (
      actual.kind === 'class' && (actual.cls.kind === 'enum' || actual.cls.isSealed || actual.cls === this.core.boolean)
    );
  }

  /**
   * Whether the branches cover every case of the subject, where the cases a smart cast rules out need no branch, as
   * `if (c == C.R) return` before `when (c)` in Kotlin 2.4.
   */
  private coversSubject(subject: Compiled, covered: Set<string>, flow: Flow): boolean {
    const all = new Set([...covered, ...(subject.stableKey ? flow.excludedCases(subject.stableKey) : [])]);
    return this.isExhaustive(subject.type, all);
  }

  private isExhaustive(type: KType, covered: Set<string>): boolean {
    const actual = resolved(type);
    if (actual.nullable && !covered.has('null')) return false;
    if (actual.kind === 'nothing') return true;
    if (actual.kind !== 'class') return false;
    if (actual.commonContract && (actual.cls.kind === 'enum' || actual.cls.isSealed)) return false;
    const coversClass = (cls: ClassSymbol): boolean => {
      if (covered.has(`class:${keyOf(cls)}`)) return true;
      if (cls.kind === 'enum')
        return cls.enumEntries.every((entry) => covered.has(`entry:${keyOf(cls)}.${entry.name}`));
      if (cls.isSealed) return cls.sealedSubclasses.length > 0 && cls.sealedSubclasses.every(coversClass);
      return false;
    };
    if (actual.cls === this.core.boolean) return covered.has('true') && covered.has('false');
    return coversClass(actual.cls);
  }

  private readonly exceptionEntries = new WeakMap<FunctionContext, Flow[]>();

  protected recordExceptionEntry(scope: Scope, context: FunctionContext, statement: Statement): void {
    const entries = this.exceptionEntries.get(context);
    if (!entries || this.flow.isDead) return;
    if (statement.kind === 'expressionStatement' && this.isNonThrowingExpression(scope, statement.expression)) return;
    if (statement.kind === 'assignment' && statement.operator === '=' && statement.target.kind === 'name') {
      const local = this.findVariable(scope, statement.target.name);
      if (local && !local.backingField && !local.delegateRead && this.isNonThrowingExpression(scope, statement.value))
        return;
    }
    entries.push(this.flow.copy());
  }

  private isNonThrowingExpression(scope: Scope, expression: Expression): boolean {
    switch (expression.kind) {
      case 'break':
      case 'continue':
      case 'integer':
      case 'real':
      case 'boolean':
      case 'char':
      case 'null': {
        return true;
      }
      case 'string': {
        return expression.parts.every((part) => typeof part === 'string');
      }
      case 'name': {
        const variable = this.findVariable(scope, expression.name);
        return Boolean(
          variable && !variable.backingField && !variable.delegateRead && this.flow.assigned.has(variable)
        );
      }
      default: {
        return false;
      }
    }
  }

  protected compileTry(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'try' }>,
    expected: KType | undefined,
    use: ExpressionUse
  ): Compiled {
    const before = this.flow.copy();
    const blocks = [expression.body, ...expression.catches.map((clause) => clause.body)];
    const hint = this.inferBranchType(context, blocks, expected, use, (index, probe) => {
      this.flow = before.copy();
      const clause = expression.catches[index - 1];
      if (clause) this.forgetAssignedIn(scope, expression.body.statements);
      const branchScope = clause ? this.catchParameter(scope, probe, clause).scope : scope;
      return this.compileBlockValue(branchScope, probe, blocks[index], undefined, use);
    });
    const { body, catches, final } = this.compileTryPaths(scope, context, expression, (branch, block, inFinally) =>
      inFinally
        ? this.compileBlockValue(branch, context, block, undefined, true)
        : this.compileBlockValue(branch, context, block, typeForBranch(block, expected, hint), use)
    );
    const branches = [body, ...catches.map((clause) => clause.value)];
    const inferredUnit = use === 'inferUnit' && branches.some((branch) => branch.inferredUnit);
    const asStatement = use === true || inferredUnit;
    const type = asStatement ? this.unitType : this.branchType(branches, expected);
    const repr = asStatement ? 'ref' : reprOf(this.core, type);
    const convert = (compiled: Compiled): Eval =>
      asStatement
        ? discardResult(compiled.eval)
        : convertRepr(this.convertTo(compiled, type, expression.row), reprOf(this.core, type), repr);
    const clauses = catches.map(({ test, write, slot, value }) => ({ test, write, slot, value: convert(value) }));
    return { type, repr, inferredUnit: inferredUnit || undefined, eval: tryEval(convert(body), clauses, final?.eval) };
  }

  protected compileTryPaths<T>(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'try' }>,
    compile: (scope: Scope, block: Block, inFinally: boolean) => T
  ): { body: T; catches: (CatchBinding & { value: T })[]; final: T | undefined } {
    const exits = expression.finally
      ? [...context.loops.flatMap(({ breaks, continues }) => [breaks, continues]), ...this.inlineLambdaExits(context)]
      : [];
    const returns = (context.isLambda ? context.returnTarget : context)?.constructorReturns;
    const exitStarts = exits.map((flows) => flows.length);
    const returnStart = returns?.length ?? 0;
    const before = this.flow.copy();
    const bodyThrows: Flow[] = [];
    const catchThrows: Flow[] = [];
    const body = this.compileTryBlock(context, bodyThrows, () => compile(scope, expression.body, false));
    const flows = [this.flow];
    const assignmentsBeforeThrow = Flow.merge([before, ...bodyThrows]).maybeAssigned;
    for (const target of this.flow.maybeAssigned) assignmentsBeforeThrow.add(target);
    const catches = expression.catches.map((clause) => {
      this.flow = before.copy();
      this.forgetAssignedIn(scope, expression.body.statements);
      for (const variable of assignmentsBeforeThrow) this.flow.maybeAssigned.add(variable);
      const binding = this.catchParameter(scope, context, clause);
      const value = this.compileTryBlock(context, catchThrows, () => compile(binding.scope, clause.body, false));
      flows.push(this.flow);
      return { ...binding, value };
    });
    this.flow = Flow.merge(flows);
    const block = expression.finally;
    const final = block
      ? this.compileFinally(
          scope,
          context,
          block,
          before,
          {
            throws: [...bodyThrows, ...catchThrows],
            jumps: exits.map((flows, index) => ({ exits: flows, pending: flows.splice(exitStarts[index]) })),
            returns: returns && { exits: returns, pending: returns.splice(returnStart) },
          },
          () => compile(scope, block, true)
        )
      : undefined;
    return { body, catches, final };
  }

  private inlineLambdaExits(context: FunctionContext): Flow[][] {
    const exits: Flow[][] = [];
    for (let each: FunctionContext | undefined = context; each?.isLambda; each = each.parent) {
      if (each.invokesExactlyOnce && each.lambdaResult) exits.push(each.lambdaResult.exits);
      if (!each.inlineLambda) break;
    }
    return exits;
  }

  private compileTryBlock<T>(context: FunctionContext, thrown: Flow[], compile: () => T): T {
    const previous = this.exceptionEntries.get(context);
    this.exceptionEntries.set(context, thrown);
    try {
      return compile();
    } finally {
      if (previous) this.exceptionEntries.set(context, previous);
      else this.exceptionEntries.delete(context);
    }
  }

  private catchParameter(
    scope: Scope,
    context: FunctionContext,
    clause: Extract<Expression, { kind: 'try' }>['catches'][number]
  ): CatchBinding {
    const catchScope = new Scope(scope, context);
    if (clause.annotations?.length)
      this.checkAnnotationAfterHeaders(scope, clause.annotations, annotationSite(['VALUE_PARAMETER']));
    const type = resolved(this.resolveType(scope, clause.type));
    if (type.kind === 'param' && !type.param.isReified)
      this.error(clause.row, 'catch の型に使う型引数には reified を付けてください。');
    if (!isSubtype(type, this.core.throwable.type))
      this.error(clause.row, typeMismatchMessage(this.core.throwable.type, type));
    const variable = this.newVariable(catchScope, context, clause.name, type, false, clause.row);
    this.flow.assigned.add(variable);
    const { write } = this.variableAccess(context, variable);
    return { scope: catchScope, test: framedInstanceTest(this.core, type), write, slot: variable.slot };
  }

  private compileFinally<T>(
    scope: Scope,
    context: FunctionContext,
    block: Block,
    beforeTry: Flow,
    {
      throws,
      jumps,
      returns,
    }: { throws: Flow[]; jumps: PendingFinallyExit[]; returns: PendingFinallyExit | undefined },
    compile: () => T
  ): T {
    const afterTry = this.flow;
    const pending = returns ? [...jumps, returns] : jumps;
    this.flow = Flow.merge([afterTry, ...throws, ...pending.flatMap((exit) => exit.pending)]);
    keepAssignedBefore(this.flow, beforeTry);
    const atEntry = this.flow.copy();
    const exitStarts = jumps.map(({ exits }) => exits.length);
    const returnStart = returns?.exits.length ?? 0;
    const result = this.compileFinallyBody(context, atEntry, afterTry, compile);
    const afterFinally = this.flow;
    const finallyJumps = jumps.flatMap(({ exits }, index) => exits.slice(exitStarts[index]));
    applyFinallyJumpFields(finallyJumps, beforeTry, afterTry);
    if (returns) {
      const incomingReturns = Flow.merge([afterTry, ...returns.pending]);
      applyFinallyJumpFields(returns.exits.slice(returnStart), beforeTry, incomingReturns);
    }
    const assignedKeys = [...assignedNames(block.statements)].flatMap((name) => {
      const variable = this.findVariable(scope, name);
      return variable ? [keyOf(variable)] : [];
    });
    const effect = finallyEffect(afterFinally, atEntry, assignedKeys);
    const transfer = (flow: Flow): Flow => throughFinally(flow, effect);
    this.flow = transfer(afterTry);
    if (afterFinally.isDead) return result;
    for (const exit of pending) {
      for (const flow of exit.pending) exit.exits.push(transfer(flow));
    }
    return result;
  }

  private compileFinallyBody<T>(context: FunctionContext, atEntry: Flow, afterTry: Flow, compile: () => T): T {
    const outerThrows = this.exceptionEntries.get(context);
    if (!outerThrows) return compile();
    const cleanupThrows: Flow[] = [];
    const result = this.compileTryBlock(context, cleanupThrows, compile);
    const throwEntry = afterTry.copy();
    throwEntry.isDead = atEntry.isDead;
    for (const thrown of cleanupThrows) {
      outerThrows.push(throughFinally(throwEntry, finallyEffect(thrown, atEntry, [])));
    }
    return result;
  }
}

interface LoopState {
  current: number | bigint;
  last: number | bigint;
  step: number | bigint;
  isDone: boolean;
  iterator: Value;
  value?: Value;
}

interface HeldIndex {
  receiver: Value;
  indexes: Value[];
  value: Value;
}

const ASSIGN_OPERATORS = {
  '+': 'plusAssign',
  '-': 'minusAssign',
  '*': 'timesAssign',
  '/': 'divAssign',
  '%': 'remAssign',
} as const;

export type { ClassType };

function alwaysMatches(): boolean {
  return true;
}

function typeForBranch(block: Block, expected: KType | undefined, inferred: KType | undefined): KType | undefined {
  return inferred && isBareCall(block) ? inferred : expected;
}

/** How a `for` loop starts and steps through its iterable, and the type and representation of its elements. */
interface LoopStepping {
  elementType: KType;
  elementRepr: Repr;
  start: (frame: Frame, iterableValue: Value) => LoopState;
  next: (frame: Frame, state: LoopState) => boolean;
}

function isEmptyProgression(first: number | bigint, last: number | bigint, step: number | bigint): boolean {
  return step > 0 ? first > last : first < last;
}

/** @param valueEval The branch value, or `undefined` for the `null` literal. */
function whenValueTest(
  subjectEval: Eval,
  valueEval: Eval | undefined,
  comparesPrimitives: boolean
): (frame: Frame) => boolean {
  return (frame) => {
    const a = subjectEval(frame);
    if (!valueEval) return a === NULL;
    const b = valueEval(frame);
    if (a instanceof Boxed && b instanceof Boxed && comparesPrimitives) return a.value === b.value;
    return valueEquals(frame, a, b);
  };
}

/** The integer kinds that an integer literal does not convert to among a `when` subject's branches. */
const LITERAL_KEEPING_KINDS: ReadonlySet<string> = new Set(['Long', 'Byte', 'Short', 'ULong', 'UByte', 'UShort']);
