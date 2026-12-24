// code-gauge-allow-file fileNcss -- the compiler of one area of Kotlin, whose parts call each other closely.
import { CompileError } from '../interpreter/diagnostics';
import {
  type ArgumentEvaluation,
  argumentEvaluator,
  argumentTypeHints,
  expectedArgumentType,
  firstAttempts,
  hintSubstitution,
  siblingArguments,
} from './argumentTypes';
import type { Expression, LambdaExpression, ReferenceCall } from './ast';
import {
  type CallArguments,
  checkNotNull,
  checkPlatformNotNull,
  type Compiled,
  type Eval,
  FunctionContext,
  type InlineParameterUse,
  isBareCallExpression,
  nullableReceiverMessage,
  OverloadAmbiguity,
  ReceiverSymbol,
  type ReferenceArgumentBinding,
  reprOf,
  type Scope,
  typeMismatchMessage,
} from './compilerBase';
import { CompilerCore } from './compilerCore';
import { findVarianceConflict } from './declarationVariance';
import {
  callFunction,
  callSuspendFunction,
  getPropertyValue,
  parameterReprs,
  receiverRepr,
  returnRepr,
} from './dispatch';
import { mostSpecificReceivers, type ReceiverSpecificity } from './extensionResolution';
import { literalFits } from './literals';
import { nonReifiedRuntimeParameter, runtimeType } from './reified';
import { siblingResultType } from './resultInference';
import { type Frame, SuspendCall } from './runtime';
import type {
  ClassSymbol,
  FunctionSymbol,
  ParameterSymbol,
  PropertySymbol,
  TypeAliasSymbol,
  TypeParameterSymbol,
} from './symbols';
import {
  approximatedReadType,
  asSuper,
  checkVariableBounds,
  commonGenericHint,
  commonSupertype,
  determinedType,
  fillOpenTypeArguments,
  fixVariable,
  hasIntersectionSupertype,
  isSameType,
  isSubtype,
  openCallArgument,
  projectedWriteType,
  soleLowerBound,
} from './typeRelations';
import {
  type ClassType,
  type CommonClassContract,
  type FunctionType,
  hasOpenVariables,
  type InferenceVariable,
  isNonNullClass,
  isNullable,
  isPlatform,
  type KType,
  mentionsVariable,
  nonNull,
  nullable,
  resolved,
  substitute,
  type Substitution,
  type TypeArgument,
  typeToString,
  withTemporaryInference,
} from './types';
import { KObject, NULL, type Value } from './values';

/** An argument as written at a call: positional or named, possibly the trailing lambda. */
export interface ArgumentSyntax {
  row: number;
  name: string | undefined;
  value: Expression;
  /** Whether the argument is `*array`, which passes the array's elements to a `vararg` parameter. */
  isSpread?: boolean;
  preparedSpread?: true;
  boundReferenceReceiver?: Compiled;
  referenceCall?: ReferenceCall;
}

export interface DelegateContext {
  type: KType;
  isVar: boolean;
}

/** A function a call may mean, with the receiver it would be called on. */
export interface Candidate {
  symbol: FunctionSymbol;
  kind: 'member' | 'extension' | 'function' | 'constructor';
  isSamConstructor?: boolean;
  /** The type arguments supplied by a receiver or an explicitly declared superclass. */
  substitution: Substitution;
  typeAlias?: { declaration: TypeAliasSymbol; parameters: TypeParameterSymbol[]; expansion: ClassType };
  commonContract?: CommonClassContract;
  /** The receiver's static type, for a member or an extension. */
  receiverType: KType | undefined;
  innerReceiver?: Compiled;
  /** For an extension declared in a class, the implicit receiver that is the class's instance the call passes. */
  dispatch?: ReceiverSymbol | ClassSymbol;
  importedDispatch?: true;
}

export interface DeclaredCallLevel {
  inaccessible?: true;
  candidates: Candidate[];
  receiver: Compiled | undefined;
}

export interface FunctionValueCandidate {
  functionValue: (context: FunctionContext) => Compiled;
  explicitReceiver?: Compiled;
  specificity?: ReceiverSpecificity | undefined;
}

export type CallLevel = DeclaredCallLevel | { functionValues: FunctionValueCandidate[] };

/** A call whose function and type arguments are decided. */
export interface ResolvedCall {
  symbol: FunctionSymbol;
  candidate: Candidate;
  type: KType;
  repr: ReturnType<typeof reprOf>;
  /** Evaluates the arguments in the order they are written and calls the function on the receiver. */
  call: (frame: Frame, receiver: Value, dispatch?: Value) => Value;
  /** As `call`, calling the resolved function itself without dispatching on the receiver's class, as `super.f()` does. */
  nonVirtualCall: (frame: Frame, receiver: Value) => Value;
  /** Evaluates the arguments in the order they are written, as the function's parameters receive them. */
  evaluateArgs: (frame: Frame) => Value[];
  callRow: number | undefined;
  receiverRepr: ReturnType<typeof reprOf>;
  /** The substitution of the function's type parameters, for reified ones. */
  typeArguments: Map<TypeParameterSymbol, KType>;
  /** Whether every argument creates an object, which makes `arrayOf(A(), B())` a creation, as Java's `{ new A(), new B() }` is. */
  argumentsCreateObjects: boolean;
  usesDefaultArguments: boolean;
  /** The compiled arguments in the order they are written. */
  compiledArgs: (Compiled | undefined)[];
  callArguments: CallArguments;
  referenceArguments?: ReferenceArgumentBinding;
  /** The argument of the first parameter, whose smart casts the library's contracts, as `require`'s, carry on. */
  firstParameterArg: Compiled | undefined;
}

interface Attempt {
  candidate: Candidate;
  variables: InferenceVariable[];
  substitution: Map<TypeParameterSymbol, KType>;
  /** The arguments of each parameter, by their indexes among the call's arguments. */
  mapping: number[][];
  referenceArguments?: ArgumentSyntax[];
  hasProjectedVararg?: boolean;
  samArguments?: Set<number>;
  /** Whether a lambda argument declares a parameter type that the candidate's function type cannot pass. */
  hasMismatchedLambda?: boolean;
}

interface ApplicableArrayCall {
  attempt: Attempt;
  compiledArgs: (Compiled | undefined)[];
}

interface ProjectedReferenceSelection {
  candidate: Candidate;
  bindingKey: string;
}

/** The indexes of the arguments assigned to each parameter. */
// code-gauge-allow functionCognitiveComplexity -- mapping keeps the positional cursor, named assignments, and trailing lambda in source order.
export function mapArguments(
  params: ParameterSymbol[],
  args: ArgumentSyntax[],
  hasTrailingLambda: boolean
): number[][] | undefined {
  const mapping: number[][] = params.map(() => []);
  let position = 0;
  const positionalCount = hasTrailingLambda ? args.length - 1 : args.length;
  for (let index = 0; index < positionalCount; index++) {
    const { name } = args[index];
    const target = name === undefined ? position : params.findIndex((param) => param.name === name);
    if (target < 0 || target >= params.length) return undefined;
    if (name !== undefined && mapping[target].length > 0) return undefined;
    mapping[target].push(index);
    if (target !== position) position = -1;
    else if (name !== undefined || !params[target].isVararg) position++;
  }
  if (hasTrailingLambda) {
    const last = params.at(-1);
    const tail = mapping.at(-1);
    if (!last || last.isVararg || !tail || tail.length > 0) return undefined;
    tail.push(args.length - 1);
  }
  return params.every((param, index) => mapping[index].length > 0 || param.hasDefault || param.isVararg)
    ? mapping
    : undefined;
}

/**
 * A lambda's probed result that is still a variable, as `if (c) 1 else 2` leaves one with an Int lower bound, is the
 * type inference would fix it to, so it matches the overload a lone literal does.
 */
function settledResult(result: KType | undefined): KType | undefined {
  const actual = result && resolved(result);
  if (actual?.kind !== 'variable' || actual.variable.fixed) return result;
  const lower = actual.variable.lower.map(resolved).filter((type) => !hasOpenVariables(type));
  return lower.length > 0 ? commonSupertype(lower) : result;
}

/** The suspend context a context's suspend calls run in: its own, or the one around the inline lambdas it is in. */
function suspendContextOf(context: FunctionContext): FunctionContext | undefined {
  for (let current: FunctionContext | undefined = context; current; current = current.parent) {
    if (current.isSuspend) return current;
    // A probe compiles code only to learn its types, in the place of the code it stands for.
    if (current.isProbeRoot) continue;
    if (!current.isLambda || !current.inlineLambda) return undefined;
  }
  return undefined;
}

/** Whether a context may call suspend functions: a suspend function's or lambda's, or an inline lambda inside one. */
export function allowsSuspendCalls(context: FunctionContext): boolean {
  return suspendContextOf(context) !== undefined;
}

function callOrSuspend(
  symbol: FunctionSymbol,
  frame: Frame,
  receiver: Value,
  values: Value[],
  callRow: number | undefined,
  virtual: boolean
): Value {
  if (symbol.isSuspend)
    return new SuspendCall((caller) =>
      callSuspendFunction(symbol, caller, receiver, values, callRow, virtual)
    ) as unknown as Value;
  if (!virtual) return (symbol.invoke as NonNullable<FunctionSymbol['invoke']>)(frame, receiver, values, callRow);
  return callFunction(symbol, frame, receiver, values, callRow);
}

/** Whether an argument's spread fits its parameter: a spread argument goes only to a vararg parameter, as kotlinc requires. */
function spreadFits(argument: ArgumentSyntax, param: ParameterSymbol): boolean {
  return argument.isSpread !== true || param.isVararg;
}

/** Whether an argument passes a vararg parameter's array, spread as `*array` or named. */
function passesArray(argument: ArgumentSyntax, param: ParameterSymbol): boolean {
  return argument.isSpread === true || (argument.name !== undefined && param.isVararg);
}

function isLambdaArgument(expression: Expression): expression is LambdaExpression {
  return expression.kind === 'lambda';
}

function collectionLiteralOf(expression: Expression): Extract<Expression, { kind: 'collectionLiteral' }> | undefined {
  while (expression.kind === 'parenthesized') expression = expression.expression;
  return expression.kind === 'collectionLiteral' ? expression : undefined;
}

function isAnnotationConstructor({ symbol }: Candidate): boolean {
  return symbol.isConstructor && symbol.owner?.isAnnotation === true;
}

/**
 * Whether an argument waits until the call's other arguments give its function type, as a lambda does and a callable
 * reference, whose overloads that type selects, does too.
 */
function isPostponedArgument(expression: Expression): boolean {
  return isLambdaArgument(expression) || (expression.kind === 'reference' && !expression.isClassLiteral);
}

function projectedLambdaInput(type: KType): KType {
  const actual = resolved(type);
  const writable = projectedWriteType(actual);
  if (writable === actual || writable.kind !== 'function' || !writable.receiver) return writable;
  return { ...writable, params: [writable.receiver, ...writable.params], receiver: undefined };
}

function hasTypedParameters(expression: Expression | undefined): boolean {
  return (
    expression !== undefined &&
    isLambdaArgument(expression) &&
    expression.params !== undefined &&
    expression.params.some((param) => param.type !== undefined)
  );
}

/** Resolves calls: picks among overloads, infers type arguments, and evaluates arguments. */
export abstract class CallCompiler extends CompilerCore {
  private readonly inlineCalls = new Map<FunctionSymbol, Set<FunctionSymbol>>();
  protected readonly delegateCalls = new WeakMap<ArgumentSyntax[], DelegateContext>();

  abstract compileExpression(
    scope: Scope,
    context: FunctionContext,
    expression: Expression,
    expected?: KType,
    inlineUse?: InlineParameterUse
  ): Compiled;

  abstract compileLambda(
    scope: Scope,
    context: FunctionContext,
    lambda: LambdaExpression,
    expected: FunctionType | undefined,
    isInline: boolean,
    invokesExactlyOnce?: boolean,
    isSynthetic?: boolean,
    receiverOrigin?: ReceiverSymbol
  ): Compiled;

  /** Converts a value to a type the checker accepted it for, including integer literals of other widths. */
  abstract convertTo(compiled: Compiled, type: KType, row: number): Eval;

  /** Whether an argument's value may be passed where `type` is expected, counting integer literals' other types. */
  protected acceptsArgument(compiled: Compiled, type: KType): boolean {
    if (compiled.integerLiteral) {
      // A variable that the receiver already determines, as `T` of `plusAssign` on a `MutableList<Long>`, takes the
      // literal as the type it requires; one that other arguments give a type, as `T` of `listOf(1, 2L)`, takes it as
      // that type.
      const target = determinedType(resolved(type)) ?? soleLowerBound(resolved(type)) ?? resolved(type);
      if (target.kind === 'class' && literalFits(compiled.integerLiteral, target.cls.name))
        return isSubtype(target, type);
    }
    return isSubtype(compiled.type, type);
  }

  protected abstract objectInstance(cls: ClassSymbol): Eval;

  /**
   * Reads a property by its simple name; one imported from an object, such as `Duration.Companion.ZERO`, reads that
   * object as its receiver.
   */
  protected topLevelPropertyRead(symbol: PropertySymbol, row: number): Eval {
    const holder = symbol.owner?.isObject ? this.objectInstance(symbol.owner) : undefined;
    const callRow = this.callRowAt(row);
    return (frame) =>
      symbol.constantSlot === undefined
        ? getPropertyValue(symbol, frame, holder ? (holder(frame) as Value) : NULL, true, callRow)
        : frame.runtime.globals[symbol.constantSlot];
  }

  protected abstract finishCall(call: ResolvedCall, receiver: Compiled | undefined, row: number): Compiled;

  protected abstract noteSuspendCall(context: FunctionContext): void;

  protected abstract compileInvoke(
    scope: Scope,
    context: FunctionContext,
    functionValue: Compiled,
    args: ArgumentSyntax[],
    hasTrailingLambda: boolean,
    row: number,
    receiverSyntax?: Compiled | 'invoke'
  ): Compiled;

  // code-gauge-allow functionParameterCount -- the call and its local fallback diagnostic are supplied by the source form.
  protected resolveInLevels(
    scope: Scope,
    context: FunctionContext,
    levels: CallLevel[],
    args: ArgumentSyntax[],
    hasTrailingLambda: boolean,
    explicitTypeArgs: KType[],
    expected: KType | undefined,
    row: number,
    name: string,
    fallbackError?: CompileError
  ): Compiled {
    const call: CallSyntax = {
      args,
      hasTrailingLambda,
      explicitTypeArgs,
      row,
      name,
    };
    const declared: DeclaredCallLevel[] = [];
    for (const level of levels) {
      if ('candidates' in level) {
        declared.push(level);
        continue;
      }
      if (explicitTypeArgs.length > 0) continue;
      const values = level.functionValues.filter((candidate) => {
        const error = this.probeApplicability(context, (probe) => {
          this.invokeValueCandidate(scope, probe, candidate, call);
        });
        fallbackError ??= error;
        return error === undefined;
      });
      if (values.length === 0) continue;
      if (this.hasApplicableLevel(scope, context, declared, call, expected)) break;
      const best = mostSpecificReceivers(values, (candidate) => candidate.specificity);
      if (best.length > 1) throw new OverloadAmbiguity(row, `${name} の呼び出しが、どの関数のことか決められません。`);
      return this.invokeValueCandidate(scope, context, best[0], call);
    }
    if (declared.length === 0 && fallbackError) throw fallbackError;
    const receiverOf = this.levelReceivers(declared);
    const chosen = this.resolveCall(
      scope,
      context,
      declared.map((level) => level.candidates),
      args,
      hasTrailingLambda,
      explicitTypeArgs,
      expected,
      receiverOf,
      row,
      name,
      fallbackError
    );
    return this.finishCall(chosen, receiverOf(chosen.candidate), row);
  }

  private invokeValueCandidate(
    scope: Scope,
    context: FunctionContext,
    candidate: FunctionValueCandidate,
    call: CallSyntax
  ): Compiled {
    const value = candidate.functionValue(context);
    const type = resolved(value.type);
    if (candidate.explicitReceiver && (type.kind !== 'function' || !type.receiver))
      this.error(call.row, 'この関数型にはレシーバーがありません。');
    return this.compileInvoke(
      scope,
      context,
      value,
      call.args,
      call.hasTrailingLambda,
      call.row,
      candidate.explicitReceiver
    );
  }

  protected hasApplicableLevel(
    scope: Scope,
    context: FunctionContext,
    levels: DeclaredCallLevel[],
    syntax: CallSyntax,
    expected: KType | undefined
  ): boolean {
    if (levels.length === 0) return false;
    const candidates = levels.map((level) => level.candidates);
    const receiverOf = this.callReceivers(candidates, this.levelReceivers(levels));
    const call = { ...syntax, checkingApplicability: true };
    let hasCandidate = false;
    this.probeApplicability(context, (probe) => {
      hasCandidate = this.selectCall(scope, probe, candidates, call, receiverOf, expected).chosen !== undefined;
    });
    return hasCandidate;
  }

  private levelReceivers(levels: DeclaredCallLevel[]): (candidate: Candidate) => Compiled | undefined {
    const receivers = new Map<Candidate, Compiled | undefined>();
    for (const level of levels)
      for (const candidate of level.candidates) {
        const owner = candidate.symbol.owner;
        const receiver =
          !level.receiver && owner?.isObject && candidate.kind !== 'constructor'
            ? {
                type: owner.type,
                repr: 'ref' as const,
                eval: this.objectInstance(owner),
              }
            : (candidate.innerReceiver ?? level.receiver);
        receivers.set(candidate, receiver);
      }
    return (candidate) => receivers.get(candidate);
  }

  /**
   * Resolves a call among candidate levels, the nearest first: the first level with an applicable candidate decides,
   * as Kotlin's resolution goes from inner scopes to outer ones.
   */
  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  protected resolveCall(
    scope: Scope,
    context: FunctionContext,
    levels: Candidate[][],
    args: ArgumentSyntax[],
    hasTrailingLambda: boolean,
    explicitTypeArgs: KType[],
    expected: KType | undefined,
    receiver: Compiled | ((candidate: Candidate) => Compiled | undefined) | undefined,
    row: number,
    name: string,
    fallbackError?: CompileError
  ): ResolvedCall {
    const receiverOf = this.callReceivers(levels, receiver);
    const call: CallSyntax = {
      args,
      hasTrailingLambda,
      explicitTypeArgs,
      row,
      name,
    };
    const { all, compiledArgs, chosen } = this.selectCall(scope, context, levels, call, receiverOf, expected);
    if (!chosen) {
      if (fallbackError) throw fallbackError;
      return this.reportInapplicable(
        all,
        args,
        compiledArgs,
        hasTrailingLambda,
        explicitTypeArgs,
        all.length === 1 ? receiverOf(all[0]) : undefined,
        row,
        name
      );
    }
    this.checkAccessible(scope, chosen.candidate.symbol, row, chosen.candidate.receiverType);
    const { candidate } = chosen;
    const dispatch =
      candidate.symbol.extensionReceiver && candidate.dispatch instanceof ReceiverSymbol
        ? candidate.dispatch
        : undefined;
    this.checkPrivateVarianceReceiver(candidate.symbol, dispatch ?? receiverOf(candidate), row);
    if (candidate.typeAlias) this.checkTypeAliasUse(candidate.typeAlias.declaration, row);
    this.recordInlineCall(context, candidate.symbol, row);
    if (candidate.symbol.isSuspend && !this.file.isLibrary) {
      if (!allowsSuspendCalls(context))
        this.error(row, `suspend 関数 ${candidate.symbol.name} は、suspend 関数かコルーチンの中でだけ呼べます。`);
      const dispatch = candidate.dispatch instanceof ReceiverSymbol ? candidate.dispatch : undefined;
      this.checkRestrictedSuspension(context, row, [receiverOf(candidate)?.thisOf, dispatch]);
    }
    if (candidate.symbol.isSuspend) this.noteSuspendCall(context);
    return this.completeCall(
      scope,
      context,
      chosen,
      chosen.referenceArguments ?? args,
      compiledArgs,
      expected,
      row,
      receiverOf(candidate)
    );
  }

  private callReceivers(
    levels: Candidate[][],
    receiver: Compiled | ((candidate: Candidate) => Compiled | undefined) | undefined
  ): (candidate: Candidate) => Compiled | undefined {
    const receivers = new Map<Candidate, Compiled | undefined>();
    for (const candidate of levels.flat()) {
      const actual = typeof receiver === 'function' ? receiver(candidate) : receiver;
      receivers.set(candidate, actual && candidate.symbol.extensionReceiver ? this.openArgument(actual) : actual);
    }
    return (candidate) => receivers.get(candidate);
  }

  // code-gauge-allow functionCognitiveComplexity -- Property and function signatures share the receiver restriction.
  protected checkPrivateVarianceReceiver(
    symbol: FunctionSymbol | PropertySymbol,
    receiver: Compiled | ReceiverSymbol | undefined,
    row: number
  ): void {
    const owner = symbol.owner;
    if (!owner || symbol.visibility !== 'private' || !receiver) return;
    const binding = receiver instanceof ReceiverSymbol ? receiver : receiver.thisOf;
    const receiverClass = binding?.cls;
    if (receiverClass === owner) return;
    const parameters = new Set<TypeParameterSymbol>();
    for (let current: ClassSymbol | undefined = owner; current; current = current.isInner ? current.outer : undefined) {
      for (const parameter of current.typeParameters) if (parameter.variance !== 'inv') parameters.add(parameter);
    }
    const conflicts = (type: KType | undefined, position: TypeParameterSymbol['variance']): boolean =>
      type !== undefined && findVarianceConflict(type, position, parameters) !== undefined;
    const conflict =
      conflicts(symbol.extensionReceiver, 'in') ||
      (symbol.kind === 'property'
        ? conflicts(symbol.type, symbol.isVar ? 'inv' : 'out')
        : symbol.params.some((param) => conflicts(param.type, 'in')) ||
          conflicts(this.ensureReturnType(symbol, row), 'out'));
    if (conflict) this.error(row, `${symbol.name} は、このインスタンスからだけ使えます。`);
  }

  protected readonly referenceFunctionFilters = new WeakMap<ReferenceCall, (symbol: FunctionSymbol) => boolean>();
  protected readonly referenceCalls = new WeakMap<ArgumentSyntax[], ReferenceCall>();
  protected readonly referenceReceiverTypes = new WeakMap<ReferenceCall, KType>();
  protected readonly reflectiveReferenceResults = new WeakMap<ReferenceCall, KType>();
  protected readonly projectedReferenceCalls = new WeakMap<
    ReferenceCall,
    { selection?: ProjectedReferenceSelection }
  >();
  protected readonly projectedReferenceInput: KType = { kind: 'nothing', nullable: false };

  private selectCall(
    scope: Scope,
    context: FunctionContext,
    levels: Candidate[][],
    call: CallSyntax,
    receiverOf: (candidate: Candidate) => Compiled | undefined,
    expected: KType | undefined
  ): {
    all: Candidate[];
    compiledArgs: (Compiled | undefined)[];
    chosen: Attempt | undefined;
  } {
    const all = levels.flat();
    const { args, hasTrailingLambda, explicitTypeArgs, row, name } = call;
    if (all.length === 0) this.error(row, `${name} が見つかりません。`);
    if (this.referenceCalls.has(args)) {
      const compiledArgs = this.compileArguments(scope, context, args, [], false);
      const chosen = this.chooseReferenceAttempt(scope, context, levels, call, compiledArgs, receiverOf, expected);
      return { all, compiledArgs, chosen };
    }
    // A lone candidate gives its parameter types to the arguments, which literals and nested generic calls need.
    const lone = all.length === 1 ? all[0] : undefined;
    const contextualArrayCall = args.some(
      ({ name, value }) =>
        (context.isAnnotationValue && collectionLiteralOf(value)) ||
        (name !== undefined &&
          all.some(({ symbol }) => symbol.params.some((param) => param.name === name && param.isVararg)) &&
          all.some(({ symbol }) => symbol.params.some((param) => param.name === name && !param.isVararg)))
    );
    if (!lone && contextualArrayCall) {
      const annotationCall = this.selectContextualArrayCall(scope, context, levels, call, receiverOf, expected);
      if (annotationCall) return { all, ...annotationCall };
    }
    const loneAttempt = lone ? this.startLoneAttempt(lone, call, receiverOf(lone), expected) : undefined;
    // The candidates of the first level that take the arguments, or the lone one, give an argument the type they agree
    // on, as members come before extensions.
    const attempts = loneAttempt
      ? [loneAttempt]
      : firstAttempts(levels, (candidate) => this.startAttempt(candidate, args, hasTrailingLambda, explicitTypeArgs));
    if (!loneAttempt) this.constrainInitialHints(attempts, receiverOf, expected, row);
    const compiledArgs = this.compileArguments(scope, context, args, attempts, !lone);
    const chosen = this.chooseAttempt(scope, context, levels, call, compiledArgs, loneAttempt, receiverOf);
    return { all, compiledArgs, chosen };
  }

  private selectContextualArrayCall(
    scope: Scope,
    context: FunctionContext,
    levels: Candidate[][],
    call: CallSyntax,
    receiverOf: (candidate: Candidate) => Compiled | undefined,
    expected: KType | undefined
  ): { chosen: Attempt; compiledArgs: (Compiled | undefined)[] } | undefined {
    const { args, row, name, hasTrailingLambda } = call;
    for (const level of levels) {
      const { matches, annotation, annotationArrayTypes } = this.probeContextualArrayLevel(
        scope,
        context,
        level,
        call,
        receiverOf,
        expected
      );
      if (matches.length === 0) continue;
      const attempts = matches.map(({ attempt }) => attempt);
      const chosenAttempt =
        call.checkingApplicability || attempts.length === 1
          ? attempts[0]
          : this.mostSpecific(
              attempts,
              annotation?.compiledArgs ?? matches[0].compiledArgs,
              args,
              scope,
              context,
              row,
              name
            );
      const receiver = receiverOf(chosenAttempt.candidate);
      const chosen = this.startLoneAttempt(chosenAttempt.candidate, call, receiver, expected);
      const compiledArgs = this.compileArguments(scope, context, args, [chosen], false, annotationArrayTypes);
      if (this.isApplicable(chosen, args, compiledArgs, receiver)) return { chosen, compiledArgs };
      return this.reportInapplicable(
        [chosen.candidate],
        args,
        compiledArgs,
        hasTrailingLambda,
        call.explicitTypeArgs,
        receiver,
        row,
        name
      );
    }
    return undefined;
  }

  private probeContextualArrayLevel(
    scope: Scope,
    context: FunctionContext,
    level: Candidate[],
    call: CallSyntax,
    receiverOf: (candidate: Candidate) => Compiled | undefined,
    expected: KType | undefined
  ): {
    matches: ApplicableArrayCall[];
    annotation: ApplicableArrayCall | undefined;
    annotationArrayTypes: (KType | undefined)[] | undefined;
  } {
    const constructor = level.find(isAnnotationConstructor);
    const annotation =
      constructor &&
      this.probeContextualArrayCall(scope, context, constructor, call, receiverOf(constructor), expected);
    const annotationArrayTypes =
      annotation &&
      call.args.map(({ value }, index) =>
        collectionLiteralOf(value) ? annotation.compiledArgs[index]?.type : undefined
      );
    const contextualCall = { ...call, annotationArrayTypes };
    const matches = level.flatMap((candidate) => {
      const match =
        candidate === constructor
          ? annotation
          : this.probeContextualArrayCall(scope, context, candidate, contextualCall, receiverOf(candidate), expected);
      return match ? [match] : [];
    });
    return { matches, annotation, annotationArrayTypes };
  }

  private probeContextualArrayCall(
    scope: Scope,
    context: FunctionContext,
    candidate: Candidate,
    call: CallSyntax,
    receiver: Compiled | undefined,
    expected: KType | undefined
  ): ApplicableArrayCall | undefined {
    let match: ApplicableArrayCall | undefined;
    this.probeApplicability(context, (probe) => {
      const attempt = this.startLoneAttempt(candidate, call, receiver, expected);
      const compiledArgs = this.compileArguments(scope, probe, call.args, [attempt], false, call.annotationArrayTypes);
      if (this.isApplicable(attempt, call.args, compiledArgs, receiver)) match = { attempt, compiledArgs };
    });
    return match;
  }

  // code-gauge-allow functionParameterCount -- Overload selection needs the reference target, arguments, and lexical and function scopes.
  // code-gauge-allow functionCognitiveComplexity -- The projected probe and final compilation share candidate selection and forward the same argument binding.
  private chooseReferenceAttempt(
    scope: Scope,
    context: FunctionContext,
    levels: Candidate[][],
    call: CallSyntax,
    compiled: (Compiled | undefined)[],
    receiverOf: (candidate: Candidate) => Compiled | undefined,
    expected: KType | undefined
  ): Attempt | undefined {
    const referenceCall = this.referenceCalls.get(call.args);
    const projected = referenceCall && this.projectedReferenceCalls.get(referenceCall);
    const selection = projected?.selection;
    const filter = referenceCall && this.referenceFunctionFilters.get(referenceCall);
    for (const level of levels) {
      const applicable = level.flatMap((candidate) => {
        if (filter && !filter(candidate.symbol)) return [];
        if (selection && !this.sameReferenceCandidate(selection.candidate, candidate)) return [];
        const attempt = this.referenceAttempt(
          candidate,
          call,
          compiled,
          receiverOf(candidate),
          expected,
          selection?.bindingKey
        );
        return attempt ? [attempt] : [];
      });
      if (applicable.length === 0) continue;
      const withoutProjectedVararg = applicable.filter((attempt) => !attempt.hasProjectedVararg);
      const fitting = withoutProjectedVararg.length > 0 ? withoutProjectedVararg : applicable;
      if (call.checkingApplicability) return fitting[0];
      const chosen =
        fitting.length === 1
          ? fitting[0]
          : this.mostSpecific(
              fitting,
              compiled,
              call.args,
              scope,
              context,
              call.row,
              referenceCall?.source?.name ?? call.name
            );
      if (projected && !selection && chosen.referenceArguments) {
        projected.selection = {
          candidate: chosen.candidate,
          bindingKey: referenceBindingKey(chosen.mapping, chosen.referenceArguments),
        };
      }
      return chosen;
    }
    return undefined;
  }

  private sameReferenceCandidate(selected: Candidate, candidate: Candidate): boolean {
    if (selected.kind !== candidate.kind || selected.isSamConstructor !== candidate.isSamConstructor) return false;
    if (candidate.isSamConstructor) return selected.symbol.owner === candidate.symbol.owner;
    return this.implementationMemberOf(selected.symbol) === this.implementationMemberOf(candidate.symbol);
  }

  // code-gauge-allow functionCognitiveComplexity -- Whole-array and element bindings are tried in order using the candidate’s inference state.
  private referenceAttempt(
    candidate: Candidate,
    { args, explicitTypeArgs, row }: CallSyntax,
    compiled: (Compiled | undefined)[],
    receiver: Compiled | undefined,
    expected: KType | undefined,
    bindingKey?: string
  ): Attempt | undefined {
    const { params } = candidate.symbol;
    const { expectedResult, reflective } = this.referenceResultExpectation(args, expected);
    const caller = this.referenceCallerOf(this.referenceCalls.get(args)?.source);
    if (reflective && candidate.symbol.isSuspend) return undefined;
    const vararg = params.findIndex((param) => param.isVararg);
    const array = compiled[vararg]?.type;
    const projectedVararg = array === this.projectedReferenceInput;
    if (projectedVararg && this.inferredTypeParameters(candidate).length > 0) return undefined;
    const forwarded =
      (projectedVararg || (array && this.arrayElementType(resolved(array)))) && args.length <= params.length
        ? args.map((argument, index) => ({
            ...argument,
            name: index > vararg ? params[index].name : argument.name,
            isSpread: index === vararg,
          }))
        : undefined;
    for (const binding of forwarded ? [forwarded, args] : [args]) {
      const attempt = this.startAttempt(candidate, binding, false, explicitTypeArgs);
      if (!attempt) continue;
      if (bindingKey !== undefined && bindingKey !== referenceBindingKey(attempt.mapping, binding)) continue;
      if (reflective && !hasDirectReferenceArguments(attempt, binding)) continue;
      this.constrainByKnownExpected(attempt, expectedResult, row);
      const fits = (): boolean =>
        this.isApplicable(attempt, binding, compiled, receiver) &&
        this.fitsReferenceResult(attempt, expectedResult, row, reflective, caller !== undefined) &&
        (!caller || this.inferenceCanApply(caller)) &&
        this.inferenceCanApply(attempt);
      if (caller ? withTemporaryInference(caller.variables, fits) : fits()) {
        attempt.referenceArguments = binding;
        attempt.hasProjectedVararg = projectedVararg;
        return attempt;
      }
    }
    return undefined;
  }

  private referenceResultExpectation(
    args: ArgumentSyntax[],
    expected: KType | undefined
  ): { expectedResult: KType | undefined; reflective: boolean } {
    const reference = this.referenceCalls.get(args);
    const reflectiveResult = reference && this.reflectiveReferenceResults.get(reference);
    return { expectedResult: reflectiveResult ?? expected, reflective: reflectiveResult !== undefined };
  }

  private fitsReferenceResult(
    attempt: Attempt,
    expected: KType | undefined,
    row: number,
    reflective: boolean,
    checkOpenResult: boolean
  ): boolean {
    return (
      !expected ||
      (!checkOpenResult && hasOpenVariables(expected)) ||
      (!reflective && isNonNullClass(expected, this.core.unit)) ||
      isSubtype(this.callResultType(attempt, row), expected)
    );
  }

  private constrainInitialHints(
    attempts: Attempt[],
    receiverOf: (candidate: Candidate) => Compiled | undefined,
    expected: KType | undefined,
    row: number
  ): void {
    for (const attempt of attempts) {
      this.constrainByKnownExpected(attempt, expected, row);
      const { candidate, substitution } = attempt;
      const receiver = receiverOf(candidate);
      const extension = candidate.symbol.extensionReceiver;
      if (receiver && extension && !hasOpenVariables(receiver.type))
        isSubtype(receiver.type, substitute(extension, substitution));
    }
  }

  /**
   * The attempt of a lone candidate, whose receiver and expected type constrain its variables before the arguments
   * compile, so that the arguments see the types they give them, as `List<Long>` does to the literals of `listOf(1, 2)`.
   */
  private startLoneAttempt(
    lone: Candidate,
    { args, hasTrailingLambda, explicitTypeArgs, row, name }: CallSyntax,
    receiver: Compiled | undefined,
    expected: KType | undefined
  ): Attempt {
    const attempt = this.startAttempt(lone, args, hasTrailingLambda, explicitTypeArgs);
    if (!attempt) return this.reportUnmappable(lone, args, hasTrailingLambda, explicitTypeArgs, row, name);
    if (lone.symbol.extensionReceiver && receiver) {
      isSubtype(receiver.type, substitute(lone.symbol.extensionReceiver, attempt.substitution));
    }
    this.constrainByKnownExpected(attempt, expected, row);
    return attempt;
  }

  private compileArgument(
    scope: Scope,
    context: FunctionContext,
    value: Expression,
    expected: KType | undefined,
    canDiscardHint: boolean
  ): Compiled {
    if (
      canDiscardHint &&
      expected &&
      this.probeApplicability(context, (probe) => this.compileExpression(scope, probe, value, expected, 'argument'))
    ) {
      expected = undefined;
    }
    return this.openArgument(this.compileExpression(scope, context, value, expected, 'argument'));
  }

  private openArgument(compiled: Compiled): Compiled {
    const type = openCallArgument(compiled.type);
    return type === compiled.type ? compiled : { ...compiled, type };
  }

  /** The arguments other than lambdas, which compile against the parameter types the attempts agree on. */
  // code-gauge-allow functionCognitiveComplexity -- Type hints and gradual overload narrowing share each argument's position and prior compiled values.
  private compileArguments(
    scope: Scope,
    context: FunctionContext,
    args: ArgumentSyntax[],
    attempts: Attempt[],
    isOverloaded: boolean,
    annotationArrayTypes?: (KType | undefined)[]
  ): (Compiled | undefined)[] {
    const compiledArgs: (Compiled | undefined)[] = [];
    let viable = attempts;
    const passesArrayAt = (position: number): boolean =>
      (args[position].isSpread === true || args[position].name !== undefined) &&
      viable.length > 0 &&
      viable.every((attempt) => {
        const param = parameterOf(attempt, position);
        return param !== undefined && passesArray(args[position], param);
      });
    for (const attempt of attempts) this.constrainFromLambdaParameters(scope, attempt, args);
    for (const [index, argument] of args.entries()) {
      if (isPostponedArgument(argument.value)) {
        if (argument.value.kind === 'reference')
          argument.boundReferenceReceiver = this.compileBoundReferenceReceiver(scope, context, argument.value);
        compiledArgs.push(undefined);
        continue;
      }
      const siblings = siblingArguments(viable, index);
      const arrayArgument = passesArrayAt(index);
      const isAnnotationLiteral = context.isAnnotationValue && collectionLiteralOf(argument.value) !== undefined;
      const annotationAttempt = isAnnotationLiteral && viable.length === 1 ? viable[0] : undefined;
      const contextualArray = annotationArrayTypes?.[index];
      const expectedType =
        contextualArray ??
        (annotationAttempt && this.mappedArgumentType(annotationAttempt, argument, index)) ??
        expectedArgumentType(
          viable,
          (other) => this.siblingElementType(passesArrayAt(other), compiledArgs[other]?.type),
          index,
          argument.value,
          isOverloaded && viable.length > 1,
          siblings.length === 0 || isBareCallExpression(argument.value)
        );
      const sibling = this.siblingArgumentHint(
        scope,
        context,
        index,
        expectedType,
        args,
        compiledArgs,
        siblings,
        passesArrayAt
      );
      const known = expectedType && !hasOpenVariables(expectedType) ? expectedType : undefined;
      const expected = sibling ?? known;
      const mapped = expected && this.varargArgumentHint(viable, argument, index, expected);
      const argumentHint =
        contextualArray ??
        (annotationAttempt ? expectedType : mapped) ??
        this.laterArgumentHint(scope, context, args, viable, index) ??
        (expectedType && this.varargArgumentHint(viable, argument, index, expectedType)) ??
        (argument.name !== undefined || containsBareCall(argument.value) || isTrailingLambdaCall(argument.value)
          ? this.checkArgumentHints(
              scope,
              context,
              argument.value,
              argumentTypeHints(viable, index).map(
                (hint, i) => hint && this.argumentHintForCandidate(viable[i], argument, index, hint)
              )
            )
          : undefined);
      const canDiscardHint = isOverloaded || arrayArgument || sibling?.kind === 'function';
      const receivesAnnotationContext =
        contextualArray !== undefined ||
        (context.allowsPrimitiveAnnotationArrayLiterals &&
          annotationAttempt !== undefined &&
          isAnnotationConstructor(annotationAttempt.candidate));
      const ordinaryLiteral = isAnnotationLiteral && !receivesAnnotationContext;
      const compiled = ordinaryLiteral
        ? this.withOrdinaryAnnotationArray(context, () =>
            this.compileArgument(
              scope,
              context,
              argument.value,
              this.ordinaryAnnotationArrayType(argumentHint),
              canDiscardHint
            )
          )
        : this.compileArgument(scope, context, argument.value, argumentHint, canDiscardHint);
      compiledArgs.push(compiled);
      if (!argument.isSpread && !compiled.integerLiteral)
        viable = viable.filter((attempt) => this.constrainArgumentHint(attempt, index, compiled, argument));
    }
    return compiledArgs;
  }

  private varargArgumentHint(
    attempts: Attempt[],
    argument: ArgumentSyntax,
    index: number,
    element: KType
  ): KType | undefined {
    if (!argument.isSpread && argument.name === undefined) return element;
    let agreed: KType | undefined;
    for (const attempt of attempts) {
      const type = this.argumentHintForCandidate(attempt, argument, index, element);
      if (!type) return undefined;
      if (agreed && !isSameType(agreed, type)) return undefined;
      agreed = type;
    }
    return agreed;
  }

  private argumentHintForCandidate(
    attempt: Attempt,
    argument: ArgumentSyntax,
    index: number,
    element: KType
  ): KType | undefined {
    const param = parameterOf(attempt, index);
    if (!param) return undefined;
    return passesArray(argument, param) ? this.varargArrayOf(param, element) : element;
  }

  private ordinaryAnnotationArrayType(expected: KType | undefined): KType | undefined {
    const type = expected && resolved(expected);
    if (type?.kind !== 'class' || type.cls === this.core.array || !this.arrayElementType(type)) return expected;
    return { kind: 'class', cls: this.core.array, args: [{ variance: 'star' }], nullable: false };
  }

  private withOrdinaryAnnotationArray<T>(context: FunctionContext, compile: () => T): T {
    const saved = context.allowsPrimitiveAnnotationArrayLiterals;
    context.allowsPrimitiveAnnotationArrayLiterals = false;
    try {
      return compile();
    } finally {
      context.allowsPrimitiveAnnotationArrayLiterals = saved;
    }
  }

  private mappedArgumentType(attempt: Attempt, argument: ArgumentSyntax, index: number): KType | undefined {
    const param = parameterOf(attempt, index);
    if (!param) return undefined;
    const type = resolved(substitute(param.type, attempt.substitution));
    return passesArray(argument, param) ? this.varargArrayOf(param, type) : type;
  }

  private laterArgumentHint(
    scope: Scope,
    context: FunctionContext,
    args: ArgumentSyntax[],
    attempts: Attempt[],
    index: number
  ): KType | undefined {
    const expression = args[index].value;
    if (this.probingArgumentHint || (args[index].name === undefined && !isTrailingLambdaCall(expression)))
      return undefined;
    const witnesses = args
      .flatMap(({ value }, position) => {
        if (position <= index || isPostponedArgument(value)) return [];
        let inferred: Compiled | undefined;
        this.probeApplicability(context, (probe) => {
          inferred = this.compileExpression(scope, probe, value);
        });
        return inferred && !hasOpenVariables(inferred.type) ? [{ position, inferred }] : [];
      })
      .toSorted(
        (a, b) => Number(a.inferred.integerLiteral !== undefined) - Number(b.inferred.integerLiteral !== undefined)
      );
    if (witnesses.length === 0) return undefined;
    const hints = attempts.flatMap((attempt) => {
      const saved = attempt.variables.map((variable) => ({
        variable,
        lower: [...variable.lower],
        upper: [...variable.upper],
      }));
      try {
        if (
          !witnesses.every(({ position, inferred }) =>
            this.constrainArgumentHint(attempt, position, inferred, args[position])
          )
        )
          return [];
        const [element] = argumentTypeHints([attempt], index, true);
        return element ? [this.argumentHintForCandidate(attempt, args[index], index, element)] : [];
      } finally {
        for (const { variable, lower, upper } of saved) {
          variable.lower.splice(0, variable.lower.length, ...lower);
          variable.upper.splice(0, variable.upper.length, ...upper);
        }
      }
    });
    return this.checkArgumentHints(scope, context, expression, hints);
  }

  // code-gauge-allow functionParameterCount -- argument evidence depends on the original scope, flow, and sibling positions.
  private siblingArgumentHint(
    scope: Scope,
    context: FunctionContext,
    position: number,
    expected: KType | undefined,
    args: ArgumentSyntax[],
    compiledArgs: (Compiled | undefined)[],
    siblings: number[],
    passesArrayAt: (position: number) => boolean
  ): KType | undefined {
    const argument = args[position];
    const arrayArgument = passesArrayAt(position);
    if (context.allowOpenCallTypes || siblings.length === 0 || (expected && !hasOpenVariables(expected)))
      return undefined;
    const hasArrayEvidence = arrayArgument || siblings.some(passesArrayAt);
    if (!hasArrayEvidence && !containsBareCall(argument.value)) return undefined;
    const types = siblings.flatMap((index) => {
      const other = args[index];
      if (!hasArrayEvidence && isLambdaArgument(other.value)) return [];
      const type =
        compiledArgs[index]?.type ??
        this.probeResultType(context, (probe) => this.compileExpression(scope, probe, other.value));
      const element = this.siblingElementType(passesArrayAt(index), type);
      return element ? [element] : [];
    });
    const witness = siblingResultType(types, undefined, hasArrayEvidence);
    if (
      !witness ||
      arrayArgument ||
      (hasArrayEvidence && witness.kind === 'function') ||
      isBareCallExpression(argument.value)
    )
      return witness;
    const shape = this.probeResultType(context, (probe) => {
      probe.allowOpenCallTypes = true;
      return this.compileExpression(scope, probe, argument.value);
    });
    return shape && hasOpenVariables(shape) ? fillOpenTypeArguments(shape, witness) : undefined;
  }

  private siblingElementType(arrayArgument: boolean, type: KType | undefined): KType | undefined {
    return type && arrayArgument ? this.arrayElementType(resolved(type)) : type;
  }

  private constrainFromLambdaParameters(scope: Scope, attempt: Attempt, args: ArgumentSyntax[]): void {
    for (const [index, { value }] of args.entries()) {
      if (!isLambdaArgument(value) || !value.params?.some((param) => param.type)) continue;
      const declared = parameterOf(attempt, index)?.type;
      if (!declared) continue;
      const type = resolved(substitute(declared, attempt.substitution));
      const callable = this.samOf(type)?.functionType ?? type;
      if (callable.kind !== 'function') continue;
      for (const [position, param] of value.params.entries()) {
        const input = callable.params[position];
        if (input && param.type && !isSubtype(input, this.resolveType(scope, param.type)))
          attempt.hasMismatchedLambda = true;
      }
    }
  }

  private constrainArgumentHint(
    attempt: Attempt,
    index: number,
    compiled: Compiled,
    argument: ArgumentSyntax
  ): boolean {
    const paramIndex = attempt.mapping.findIndex((indexes) => indexes.includes(index));
    const param = attempt.candidate.symbol.params[paramIndex];
    if (!param) return false;
    const type = substitute(param.type, attempt.substitution);
    const expected = passesArray(argument, param)
      ? this.varargArrayOf(param, type)
      : param.isVararg
        ? this.varargElementType(type)
        : type;
    if (!this.acceptsCallArgument(compiled, expected)) return false;
    return attempt.variables.every((variable) => nominalBoundsFit(variable, attempt.substitution));
  }

  private probingArgumentHint = false;

  // code-gauge-allow functionCognitiveComplexity -- the hint loop restores its compiler state even when it rejects an ambiguous result.
  private checkArgumentHints(
    scope: Scope,
    context: FunctionContext,
    expression: Expression,
    hints: (KType | undefined)[]
  ): KType | undefined {
    if (this.probingArgumentHint) return undefined;
    let applicable: { hint: KType; result: KType } | undefined;
    const saved = this.flow;
    for (const hint of hints) {
      if (!hint || hasOpenVariables(hint) || (applicable && isSameType(applicable.hint, hint))) continue;
      this.flow = saved.copy();
      this.probingArgumentHint = true;
      try {
        const probe = this.compileExpression(scope, this.probeContext(context), expression, hint);
        if (!isSubtype(probe.type, hint)) continue;
        if (applicable && !isSameType(applicable.result, probe.type)) return undefined;
        applicable ??= { hint, result: probe.type };
      } catch (error) {
        if (!(error instanceof CompileError)) throw error;
      } finally {
        this.flow = saved;
        this.probingArgumentHint = false;
      }
    }
    return applicable?.hint;
  }

  /** The most specific applicable candidate of the nearest level that has one. */
  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  private chooseAttempt(
    scope: Scope,
    context: FunctionContext,
    levels: Candidate[][],
    call: CallSyntax,
    compiledArgs: (Compiled | undefined)[],
    loneAttempt: Attempt | undefined,
    receiverOf: (candidate: Candidate) => Compiled | undefined
  ): Attempt | undefined {
    const { args, row, name, checkingApplicability } = call;
    for (const level of levels) {
      const applicable = level.flatMap((candidate) => {
        const attempt =
          loneAttempt?.candidate === candidate ? loneAttempt : this.startChoiceAttempt(scope, candidate, call);
        return attempt && this.isApplicable(attempt, args, compiledArgs, receiverOf(candidate)) ? [attempt] : [];
      });
      if (applicable.length === 0) continue;
      const fitting = applicable.length > 1 ? this.fittingReferences(scope, context, applicable, args) : applicable;
      return checkingApplicability || fitting.length === 1
        ? fitting[0]
        : this.mostSpecific(fitting, compiledArgs, args, scope, context, row, name);
    }
    return undefined;
  }

  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private startAttempt(
    candidate: Candidate,
    args: ArgumentSyntax[],
    hasTrailingLambda: boolean,
    explicitTypeArgs: KType[]
  ): Attempt | undefined {
    const { symbol } = candidate;
    const owner = symbol.owner;
    if (
      (symbol.positionalArgumentsOnly ||
        (symbol.isConstructor && owner?.isLibrary && owner.isNative && owner.qualifiedName.startsWith('java.'))) &&
      args.some(({ name }) => name !== undefined)
    )
      return undefined;
    const mapping = mapArguments(symbol.params, args, hasTrailingLambda);
    if (!mapping) return undefined;
    const substitution = new Map(candidate.substitution);
    const typeParameters = this.inferredTypeParameters(candidate);
    const variables: InferenceVariable[] = [];
    if (explicitTypeArgs.length > 0) {
      // A candidate with another number of type parameters does not apply, as maxOf(Int, Int) to maxOf<Int>(...).
      if (explicitTypeArgs.length !== typeParameters.length) return undefined;
      for (const [index, param] of typeParameters.entries()) substitution.set(param, explicitTypeArgs[index]);
    } else {
      for (const param of typeParameters) {
        const variable: InferenceVariable = {
          param,
          lower: [],
          upper: [],
          fixed: undefined,
        };
        variables.push(variable);
        substitution.set(param, {
          kind: 'variable',
          variable,
          nullable: false,
        });
      }
      // A bound that names another type parameter, as `T : S` in `reduce`, relates the two variables.
      for (const variable of variables) {
        for (const bound of variable.param.bounds) {
          const substituted = substitute(this.typeInSource(bound), substitution);
          if (resolved(substituted).kind === 'variable')
            isSubtype({ kind: 'variable', variable, nullable: false }, substituted);
        }
      }
    }
    this.applyAliasParameters(candidate, substitution);
    const attempt = { candidate, variables, substitution, mapping };
    this.constrainDelegateResult(attempt, args);
    return attempt;
  }

  private constrainDelegateResult({ candidate, variables, substitution }: Attempt, args: ArgumentSyntax[]): void {
    const delegate = this.delegateCalls.get(args);
    if (!delegate || variables.length === 0) return;
    const { type, isVar } = delegate;
    const { symbol } = candidate;
    const returnType = candidate.kind === 'constructor' ? symbol.owner?.selfType : symbol.returnType;
    if (!returnType) return;
    const result = substitute(returnType, substitution);
    if (result.kind !== 'class') return;
    const properties = this.packages.get('kotlin.properties')?.classes;
    const contracts = [
      properties?.get(isVar ? 'ReadWriteProperty' : 'ReadOnlyProperty'),
      this.packages.get('kotlin')?.classes.get('Lazy'),
    ];
    for (const contract of contracts) {
      const projection = contract && asSuper(result, contract);
      if (!projection) continue;
      const projectedArgs = projection.args.map<TypeArgument>((_, index) =>
        index === projection.args.length - 1 ? { variance: 'inv', type } : { variance: 'star' }
      );
      this.constrainReturnType(result, { ...projection, args: projectedArgs });
      return;
    }
  }

  /** The type parameters a call infers: the function's, and for a constructor its class's. */
  private inferredTypeParameters(candidate: Candidate): TypeParameterSymbol[] {
    const { symbol } = candidate;
    if (candidate.typeAlias) return [...candidate.typeAlias.parameters, ...symbol.typeParameters];
    if (candidate.kind === 'constructor' && symbol.owner)
      return [
        ...symbol.owner.typeParameters.filter((parameter) => !candidate.substitution.has(parameter)),
        ...symbol.typeParameters,
      ];
    return symbol.typeParameters;
  }

  private applyAliasParameters(candidate: Candidate, substitution: Map<TypeParameterSymbol, KType>): void {
    if (!candidate.typeAlias) return;
    for (const [parameter, type] of candidate.substitution) substitution.set(parameter, substitute(type, substitution));
  }

  /** A candidate's attempt, which a lambda declaring a parameter type it cannot pass rules out. */
  private startChoiceAttempt(
    scope: Scope,
    candidate: Candidate,
    { args, hasTrailingLambda, explicitTypeArgs }: CallSyntax
  ): Attempt | undefined {
    const attempt = this.startAttempt(candidate, args, hasTrailingLambda, explicitTypeArgs);
    if (attempt) this.constrainFromLambdaParameters(scope, attempt, args);
    return attempt;
  }

  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private isApplicable(
    attempt: Attempt,
    args: ArgumentSyntax[],
    compiledArgs: (Compiled | undefined)[],
    receiver: Compiled | undefined
  ): boolean {
    const { symbol } = attempt.candidate;
    if (attempt.hasMismatchedLambda) return false;
    if (symbol.extensionReceiver && receiver) {
      const receiverType = substitute(symbol.extensionReceiver, attempt.substitution);
      if (!isSubtype(receiver.type, receiverType)) return false;
    }
    // Integer literals come last, so that they take the type the other arguments give a type parameter.
    const checks = [...attempt.mapping.entries()]
      .flatMap(([paramIndex, indexes]) => indexes.map((index) => ({ param: symbol.params[paramIndex], index })))
      .toSorted((a, b) => Number(isLiteralAt(compiledArgs, a.index)) - Number(isLiteralAt(compiledArgs, b.index)));
    for (const { param, index } of checks) {
      const paramType = substitute(param.type, attempt.substitution);
      const compiled = compiledArgs[index];
      if (!compiled) {
        const { value } = args[index];
        if (value.kind === 'lambda' ? !this.lambdaFits(value, paramType) : !this.referenceFits(paramType)) return false;
        continue;
      }
      if (!spreadFits(args[index], param)) return false;
      if (passesArray(args[index], param)) {
        if (!this.acceptsArgument(compiled, this.varargArrayOf(param, paramType))) return false;
        continue;
      }
      if (!this.acceptsCallArgument(compiled, param.isVararg ? this.varargElementType(paramType) : paramType))
        return false;
    }
    return this.inferenceCanApply(attempt, receiver);
  }

  private acceptsCallArgument(compiled: Compiled, target: KType): boolean {
    return this.acceptsArgument(compiled, target) || !!this.functionArgumentSam(compiled, target);
  }

  private functionArgumentSam(compiled: Compiled, target: KType): ReturnType<CallCompiler['samOf']> {
    const sam = this.samOf(target);
    if (!sam || this.acceptsArgument(compiled, target)) return undefined;
    const signature = sam.acceptsNull ? nullable(sam.functionType) : sam.functionType;
    return this.acceptsArgument(compiled, signature) ? sam : undefined;
  }

  private inferenceCanApply({ candidate, variables, substitution }: Attempt, receiver?: Compiled): boolean {
    if (variables.length === 0)
      return (
        this.inferredTypeParameters(candidate).every((param) =>
          this.fitsClosedBounds(param, substitution.get(param) as KType, substitution)
        ) && !this.unsatisfiedAliasBound(candidate, substitution)
      );
    const inferred = new Map(substitution);
    for (const variable of variables) {
      const copy: InferenceVariable = {
        ...variable,
        lower: [...variable.lower],
        upper: [...variable.upper],
        fixed: undefined,
      };
      fixVariable(copy);
      if (!fitsInferenceBounds(copy)) return false;
      if (copy.fixed) inferred.set(copy.param, copy.fixed);
    }
    const extension = candidate.symbol.extensionReceiver;
    if (receiver && extension) {
      const target = substitute(extension, inferred);
      if (!hasOpenVariables(target) && !isSubtype(receiver.type, target)) return false;
    }
    return (
      variables.every(({ param }) => this.fitsClosedBounds(param, inferred.get(param) as KType, inferred)) &&
      !this.unsatisfiedAliasBound(candidate, inferred)
    );
  }

  private unsatisfiedAliasBound(
    candidate: Candidate,
    substitution: Substitution
  ): { argument: KType; bound: KType } | undefined {
    const alias = candidate.typeAlias;
    if (!alias) return;
    const type = resolved(substitute(alias.expansion, substitution));
    for (const constraint of this.typeBounds(type, true)) {
      const { argument, bound } = constraint;
      if (!hasOpenVariables(argument) && !hasOpenVariables(bound) && !isSubtype(argument, bound)) return constraint;
    }
    return;
  }

  private fitsClosedBounds(param: TypeParameterSymbol, type: KType, substitution: Substitution): boolean {
    if (hasOpenVariables(type)) return true;
    return param.bounds.every((declared) => {
      const bound = substitute(this.typeInSource(declared), substitution);
      return hasOpenVariables(bound) || isSubtype(type, bound);
    });
  }

  protected abstract receiverTypeOf(receiver: ReceiverSymbol): KType;

  /** Rejects a suspend call that a sequence builder's scope does not allow, as `@RestrictsSuspension` makes kotlinc. */
  protected checkRestrictedSuspension(
    context: FunctionContext,
    row: number,
    receivers: readonly (ReceiverSymbol | undefined)[],
    receiverArgumentType?: KType
  ): void {
    const active = suspendContextOf(context)?.restrictedScope;
    if (!active || receivers.includes(active.receiver)) return;
    if (receiverArgumentType && this.isRestrictedReceiver(receiverArgumentType, active.cls)) return;
    this.error(row, `sequence や iterator の中では、実行中の ${active.cls.name} に対する suspend 関数だけを呼べます。`);
  }

  protected isRestrictedReceiver(receiver: KType, scopeClass: ClassSymbol): boolean {
    const type = resolved(receiver);
    return (
      (type.kind === 'class' || type.kind === 'param') &&
      isSubtype(type, { ...scopeClass.type, args: [{ variance: 'star' }], nullable: true })
    );
  }

  /** The type a `vararg` parameter has inside its function: an array of its elements. */
  protected abstract varargType(elementType: KType): KType;

  /**
   * The array a vararg parameter holds, whose class its declared type decides: `IntArray` for `vararg xs: Int`, and
   * `Array<out T>` for `vararg xs: T` whatever `T` is.
   */
  protected varargArrayOf(param: ParameterSymbol, paramType: KType): KType {
    if (resolved(param.type).kind === 'class') return this.varargType(paramType);
    return { kind: 'class', cls: this.core.array, args: [{ variance: 'out', type: paramType }], nullable: false };
  }

  /** The type of each element a `vararg` parameter collects; its declared type is that of one element. */
  protected varargElementType(type: KType): KType {
    return type;
  }

  /**
   * The function type of a `fun interface`, which a lambda converts to, with its single abstract method: for
   * `Comparator<T>`, `(T, T) -> Int`.
   */
  protected samOf(
    type: KType
  ): { functionType: FunctionType; method: FunctionSymbol; cls: ClassSymbol; acceptsNull: boolean } | undefined {
    const actual = projectedWriteType(type);
    if (actual.kind !== 'class' || (actual.commonContract && !actual.commonContract.isFunInterface)) return undefined;
    const method = actual.cls.samMethod;
    if (!method) return undefined;
    const constructed: ClassType = {
      ...actual,
      args: actual.args.map((argument) =>
        argument.variance === 'star' ? argument : { variance: 'inv', type: argument.type }
      ),
    };
    const candidates = this.membersOf<FunctionSymbol>(constructed, method.name, 'function');
    const member =
      candidates.find(({ symbol }) => this.implementationMemberOf(symbol) === method) ??
      candidates.find(({ symbol }) => actual.cls.dispatch(this.implementationMemberOf(symbol)) === method);
    if (!member) return undefined;
    const { symbol: signature, substitution } = member;
    return {
      functionType: {
        kind: 'function',
        receiver: signature.extensionReceiver && substitute(signature.extensionReceiver, substitution),
        params: signature.params.map((param) => {
          const type = substitute(param.type, substitution);
          return param.isVararg ? this.varargArrayOf(param, type) : type;
        }),
        returnType: substitute(signature.returnType ?? this.core.unit.type, substitution),
        nullable: false,
        isSuspend: signature.isSuspend || undefined,
      },
      method,
      cls: actual.cls,
      acceptsNull: actual.nullable,
    };
  }

  /** Wraps a lambda in an object of a `fun interface`, whose abstract method calls it. */
  protected abstract samWrap(
    lambda: Compiled,
    sam: NonNullable<ReturnType<CallCompiler['samOf']>>,
    type: KType
  ): Compiled;

  /**
   * The candidates whose function types the call's callable references fit, as `sumOf(String::length)` picks the
   * overload whose selector returns Int and `pick(String::length)` the one whose function takes one parameter. A
   * reference compiled for each candidate's function type tells, which `referenceFits` cannot before inference; when
   * it rules out every candidate, they all stay, for the call to report as it would.
   */
  private fittingReferences(
    scope: Scope,
    context: FunctionContext,
    attempts: Attempt[],
    args: ArgumentSyntax[]
  ): Attempt[] {
    const references = [...args.keys()].filter((index) => args[index].value.kind === 'reference');
    if (references.length === 0) return attempts;
    const fitting = attempts.filter((attempt) =>
      references.every((index) => {
        const paramIndex = attempt.mapping.findIndex((indexes) => indexes.includes(index));
        const param = attempt.candidate.symbol.params[paramIndex];
        if (!param || passesArray(args[index], param)) return true;
        const paramType = substitute(param.type, attempt.substitution);
        const elementType = param.isVararg ? this.varargElementType(paramType) : paramType;
        // The probe's bounds on the candidate's type variables are undone, as a candidate kept is checked again.
        return withTemporaryInference(attempt.variables, () => {
          let fits = false;
          const error = this.probeApplicability(context, (probe) => {
            fits = this.compileReferenceArgument(scope, probe, args[index], elementType, attempt).fits;
          });
          return !error && fits;
        });
      })
    );
    return fitting.length > 0 ? fitting : attempts;
  }

  /**
   * A callable reference compiled for a parameter's type, and whether it fits: the one place a reference is checked,
   * for a function type and a fun interface's function alike. Relating the reference's type to the expected one gives
   * the call's type variables their types, as `R` of `map(String::length)`.
   */
  private compileReferenceArgument(
    scope: Scope,
    context: FunctionContext,
    argument: ArgumentSyntax,
    elementType: KType,
    attempt: Attempt
  ): { reference: Compiled; sam: ReturnType<CallCompiler['samOf']>; fits: boolean } {
    const { value, boundReferenceReceiver } = argument;
    const reflective = this.reflectiveFunctionSignature(elementType);
    if (reflective) {
      const inputs = reflective.args
        .slice(0, -1)
        .flatMap((projection) => (projection.variance === 'star' ? [] : [projection.type]));
      const result = reflective.args.at(-1);
      this.fixCallableInputs(inputs, result?.variance === 'star' ? undefined : result?.type, attempt);
    }
    const sam = this.samOf(elementType);
    const lambdaType = this.lambdaTypeFor(sam ? sam.functionType : projectedWriteType(elementType), attempt);
    const saved = this.referenceInference;
    this.referenceInference = { expression: value, attempt, boundReferenceReceiver };
    let reference: Compiled;
    try {
      reference = this.compileExpression(scope, context, value, lambdaType ?? elementType);
    } finally {
      this.referenceInference = saved;
    }
    const fits = this.acceptsArgument(reference, sam ? (lambdaType ?? sam.functionType) : elementType);
    return { reference, sam, fits };
  }

  protected abstract compileBoundReferenceReceiver(
    scope: Scope,
    context: FunctionContext,
    reference: Extract<Expression, { kind: 'reference' }>
  ): Compiled | undefined;

  protected referenceInference:
    | { expression: Expression; attempt: Attempt; boundReferenceReceiver?: Compiled }
    | undefined;

  protected referenceSignatureFits(expression: Expression, signature: FunctionType, expected: FunctionType): boolean {
    const caller = this.referenceCallerOf(expression);
    if (!caller) return isSubtype(signature, expected);
    return withTemporaryInference(
      caller.variables,
      () => isSubtype(signature, expected) && this.inferenceCanApply(caller)
    );
  }

  private referenceCallerOf(expression: Expression | undefined): Attempt | undefined {
    const inference = this.referenceInference;
    return inference?.expression === expression ? inference?.attempt : undefined;
  }

  protected reflectiveFunctionSignature(type: KType | undefined): ClassType | undefined {
    const actual = type && resolved(type);
    if (actual?.kind !== 'class' || !actual.cls.isLibrary) return undefined;
    const arity = actual.cls.typeParameters.length - 1;
    return this.findQualifiedClass(['kotlin', 'reflect', `KFunction${arity}`]) === actual.cls ? actual : undefined;
  }

  /** Whether a callable reference may stand for a value of the type, which its expected function type then selects. */
  private referenceFits(type: KType): boolean {
    if (this.samOf(type)) return true;
    const actual = projectedWriteType(type);
    if (actual.kind === 'class') {
      return (
        actual.cls === this.core.function ||
        actual.cls === this.core.any ||
        this.core.functionInterfaces.includes(actual.cls) ||
        this.isReflectionCallable(actual)
      );
    }
    return actual.kind !== 'nothing';
  }

  private isReflectionCallable(type: KType): boolean {
    const actual = resolved(type);
    if (actual.kind !== 'class') return false;
    const callable = this.findQualifiedClass(['kotlin', 'reflect', 'KCallable']);
    return callable !== undefined && actual.cls.isSubclassOf(callable);
  }

  /** Whether a lambda's parameters fit a function type, which only its number of parameters can tell before inference. */
  private lambdaFits(lambda: LambdaExpression, type: KType): boolean {
    const sam = this.samOf(type);
    if (sam) return this.lambdaFits(lambda, sam.functionType);
    const actual = projectedLambdaInput(type);
    if (actual.kind === 'variable' || actual.kind === 'param') return true;
    if (actual.kind === 'class') return actual.cls === this.core.function || actual.cls === this.core.any;
    if (actual.kind !== 'function') return false;
    if (lambda.params === undefined) {
      const implicitArity = resolved(type).kind === 'param' ? 0 : 1;
      return actual.params.length <= implicitArity;
    }
    return lambda.params.length === actual.params.length;
  }

  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  private mostSpecific(
    attempts: Attempt[],
    compiledArgs: (Compiled | undefined)[],
    args: ArgumentSyntax[],
    scope: Scope,
    context: FunctionContext,
    row: number,
    name: string
  ): Attempt {
    for (const attempt of attempts) attempt.samArguments = this.samArgumentIndexes(attempt, compiledArgs, args);
    let best = this.mostApplicable(attempts, compiledArgs, args);
    if (best.length === 1) return best[0];
    let contenders = best.length > 0 ? best : attempts;
    const preferred = this.resolveGenericTie(contenders, args, scope, context);
    if (preferred) {
      contenders = preferred;
      best = best.length > 0 ? preferred : this.mostApplicable(preferred, compiledArgs, args);
    }
    if (best.length > 1) {
      const fixed = best.filter(({ candidate }) => !candidate.symbol.params.some((param) => param.isVararg));
      if (fixed.length > 0) best = fixed;
      const fewest = Math.min(...best.map(omittedDefaults));
      best = best.filter((attempt) => omittedDefaults(attempt) === fewest);
    }
    if (best.length > 1) {
      const direct = best.filter((attempt) => !attempt.samArguments?.size);
      if (direct.length > 0) best = direct;
    }
    const declared = best.filter(({ candidate }) => !candidate.isSamConstructor);
    if (declared.length > 0) best = declared;
    if (best.length === 1) return best[0];
    const byLambda = this.chooseByLambdaResult(best.length > 0 ? best : contenders, args, scope, context);
    if (byLambda) return byLambda;
    if (
      best.length > 1 &&
      best.every(({ candidate }) => candidate.symbol.isLibrary && !candidate.symbol.resolvesByLambdaResult)
    )
      return best[0];
    throw new OverloadAmbiguity(row, `${name} の呼び出しが、どの関数のことか決められません。`);
  }

  private samArgumentIndexes(
    attempt: Attempt,
    compiledArgs: (Compiled | undefined)[],
    args: ArgumentSyntax[]
  ): Set<number> {
    const adapted = new Set<number>();
    const inferred = hintSubstitution(attempt.substitution, true);
    for (const [index, arg] of args.entries()) {
      const param = parameterOf(attempt, index);
      if (!param) continue;
      const type = this.specificityParameterType(param, attempt.referenceArguments?.[index] ?? arg);
      const target = substitute(type, inferred);
      if (!this.samOf(target)) continue;
      const compiled = compiledArgs[index];
      if (
        !compiled ||
        withTemporaryInference(attempt.variables, () => Boolean(this.functionArgumentSam(compiled, target)))
      )
        adapted.add(index);
    }
    return adapted;
  }

  private resolveGenericTie(
    contenders: Attempt[],
    args: ArgumentSyntax[],
    scope: Scope,
    context: FunctionContext
  ): Attempt[] | undefined {
    const nonGeneric = contenders.filter(({ candidate }) => this.inferredTypeParameters(candidate).length === 0);
    if (nonGeneric.length === 0 || nonGeneric.length === contenders.length) return undefined;
    const byLambda = this.chooseByLambdaResult(contenders, args, scope, context);
    return byLambda ? [byLambda] : nonGeneric;
  }

  private mostApplicable(
    attempts: Attempt[],
    compiledArgs: (Compiled | undefined)[],
    args: ArgumentSyntax[]
  ): Attempt[] {
    const mostSpecific = (candidates: Attempt[], useWritableTypes: boolean): Attempt[] =>
      candidates.filter((attempt) =>
        candidates.every(
          (other) => other === attempt || this.isAsSpecific(attempt, other, compiledArgs, args, useWritableTypes)
        )
      );
    const effective = mostSpecific(attempts, true);
    if (effective.length < 2 || !effective.some((attempt) => attempt.samArguments?.size)) return effective;
    const nominal = mostSpecific(effective, false);
    return nominal.length > 0 ? nominal : effective;
  }

  /**
   * Whether `a` is as specific as `b` for the arguments. As Kotlin compares overloads, `a`'s type parameters stay as
   * they are and `b`'s become fresh variables, which keeps the comparison from constraining the variables the call
   * infers.
   */
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  // code-gauge-allow functionNcss -- The receiver and parameter comparisons must share the same fresh inference variables.
  private isAsSpecific(
    a: Attempt,
    b: Attempt,
    compiledArgs: (Compiled | undefined)[],
    args: ArgumentSyntax[],
    useWritableTypes: boolean
  ): boolean {
    const aSubstitution = a.candidate.substitution;
    const { substitution: bSubstitution, variables } = this.freshSubstitution(b);
    for (const [index, compiled] of compiledArgs.entries()) {
      const aParam = parameterOf(a, index);
      const bParam = parameterOf(b, index);
      if (!aParam || !bParam) continue;
      const argument = args[index];
      const aType = this.specificityParameterType(aParam, a.referenceArguments?.[index] ?? argument);
      const bType = this.specificityParameterType(bParam, b.referenceArguments?.[index] ?? argument);
      // A lambda that declares a parameter's type compares as a value of either function type would, as
      // `(Number) -> Unit` is more specific than `(Int) -> Unit`; an untyped one is ranked by its result later.
      const comparesSam = a.candidate.isSamConstructor !== b.candidate.isSamConstructor;
      const expression = argument?.value;
      const comparesReference =
        expression?.kind === 'reference' && (this.isReflectionCallable(aType) || this.isReflectionCallable(bType));
      const comparesAdaptation =
        expression && isPostponedArgument(expression) && (a.samArguments?.has(index) || b.samArguments?.has(index));
      if (!comparesSam && !comparesReference && !comparesAdaptation && !compiled && !hasTypedParameters(expression))
        continue;
      let from = substitute(aType, aSubstitution);
      let to = substitute(bType, bSubstitution);
      if (useWritableTypes) {
        from = projectedWriteType(from);
        to = projectedWriteType(to);
      }
      const source = a.samArguments?.has(index) ? this.adaptedSamType(from) : from;
      const target = b.samArguments?.has(index) ? this.adaptedSamType(to) : to;
      if (!this.isMoreSpecificInteger(source, target) && !isSubtype(source, target)) return false;
    }
    const aReceiver = a.candidate.symbol.extensionReceiver;
    const bReceiver = b.candidate.symbol.extensionReceiver;
    if (
      aReceiver &&
      bReceiver &&
      !isSubtype(substitute(aReceiver, aSubstitution), substitute(bReceiver, bSubstitution))
    )
      return false;
    return this.specificityBoundsHold(variables);
  }

  private isMoreSpecificInteger(source: KType, target: KType): boolean {
    if (source.kind !== 'class' || target.kind !== 'class') return false;
    const from = this.core.primitives.get(source.cls);
    const to = this.core.primitives.get(target.cls);
    return (
      (from === 'Int' && (to === 'Short' || to === 'Byte' || to === 'Long')) ||
      (from === 'Short' && to === 'Byte') ||
      (from === 'UInt' && (to === 'UShort' || to === 'UByte' || to === 'ULong')) ||
      (from === 'UShort' && to === 'UByte')
    );
  }

  private adaptedSamType(type: KType): KType {
    const sam = this.samOf(type);
    if (!sam) return type;
    return sam.acceptsNull ? nullable(sam.functionType) : sam.functionType;
  }

  private specificityParameterType(param: ParameterSymbol, argument: ArgumentSyntax | undefined): KType {
    return argument && passesArray(argument, param) ? this.varargArrayOf(param, param.type) : param.type;
  }

  private freshSubstitution(attempt: Attempt): { substitution: Substitution; variables: InferenceVariable[] } {
    const substitution = new Map(attempt.candidate.substitution);
    const variables: InferenceVariable[] = [];
    for (const param of this.inferredTypeParameters(attempt.candidate)) {
      const variable: InferenceVariable = {
        param,
        lower: [],
        upper: [],
        fixed: undefined,
      };
      variables.push(variable);
      substitution.set(param, { kind: 'variable', variable, nullable: false });
    }
    this.applyAliasParameters(attempt.candidate, substitution);
    for (const variable of variables)
      variable.upper.push(...variable.param.bounds.map((bound) => substitute(this.typeInSource(bound), substitution)));
    return { substitution, variables };
  }

  private specificityBoundsHold(variables: InferenceVariable[]): boolean {
    const pending = new Set(variables);
    while (pending.size > 0) {
      const next = [...pending].find(({ lower }) => lower.some((bound) => !hasOpenVariables(bound)));
      if (!next) break;
      pending.delete(next);
      fixVariable(next);
      if (!checkVariableBounds(next)) return false;
    }
    return variables.every(checkVariableBounds);
  }

  /** Overloads that differ only in a lambda's result, such as `sumOf`, are chosen by the type the lambda returns. */
  // code-gauge-allow functionCognitiveComplexity -- candidates use inferred results and expected results in resolution order.
  // code-gauge-allow functionNcss -- parameter compatibility and the resulting overload decision are one inference step.
  private chooseByLambdaResult(
    attempts: Attempt[],
    args: ArgumentSyntax[],
    scope: Scope,
    context: FunctionContext
  ): Attempt | undefined {
    if (!attempts.some(({ candidate }) => candidate.symbol.resolvesByLambdaResult)) return undefined;
    const lambdaArgs = args.filter((argument) => isLambdaArgument(argument.value));
    if (lambdaArgs.length !== 1) return undefined;
    const lambdaIndex = args.indexOf(lambdaArgs[0]);
    // The lambda's parameter types are fixed before it is compiled to probe its result, which would otherwise add bounds.
    const lambdaTypes = attempts.map((attempt) => {
      const paramIndex = attempt.mapping.findIndex((indexes) => indexes.includes(lambdaIndex));
      const type = substitute(attempt.candidate.symbol.params[paramIndex].type, attempt.substitution);
      return this.lambdaTypeFor(type, attempt) ?? resolved(type);
    });
    const first = lambdaTypes[0];
    if (first.kind !== 'function' || !lambdaTypes.every((type) => hasSameLambdaParameters(first, type)))
      return undefined;
    const lambda = args[lambdaIndex].value as LambdaExpression;
    // An inline function's lambda may return from the enclosing function, as `sumOf { if (it < 0) return 0L; ... }` does.
    const isInline = attempts.every(({ candidate, mapping }) => {
      const param = candidate.symbol.params[mapping.findIndex((indexes) => indexes.includes(lambdaIndex))];
      return param?.inlineMode === 'inline';
    });
    const probe = settledResult(this.compileLambdaProbe(scope, context, lambda, first, { isInline }));
    const matching =
      probe === undefined || hasOpenVariables(probe)
        ? []
        : attempts.filter((_, index) => {
            const type = lambdaTypes[index];
            return (
              type.kind === 'function' && !hasOpenVariables(type.returnType) && isExactlyType(probe, type.returnType)
            );
          });
    const fitting =
      matching.length > 0
        ? matching
        : attempts.filter((_, index) => {
            const type = lambdaTypes[index];
            if (type.kind !== 'function' || hasOpenVariables(type.returnType)) return false;
            const result = this.compileLambdaProbe(scope, context, lambda, type, { isInline, useExpectedResult: true });
            return result !== undefined && isSubtype(result, type.returnType);
          });
    if (fitting.length === 1) return fitting[0];
    if (fitting.length === 0 && probe && !hasOpenVariables(probe) && resolved(probe).kind !== 'nothing') {
      // A result type with variables still fits only when the lambda's result is of its class, as a Sequence fits
      // flatMap's Sequence<R> and not its Iterable<R>.
      const result = resolved(probe);
      const inferred = attempts.filter((_, index) => {
        const type = lambdaTypes[index];
        if (type.kind !== 'function' || !hasOpenVariables(type.returnType)) return false;
        const expected = resolved(type.returnType);
        return expected.kind !== 'class' || result.kind !== 'class' || result.cls.isSubclassOf(expected.cls);
      });
      if (inferred.length === 1) return inferred[0];
    }
    const unannotated = fitting.filter(({ candidate }) => !candidate.symbol.resolvesByLambdaResult);
    return unannotated.length === 1 ? unannotated[0] : undefined;
  }

  /** The result type a lambda would have with the parameter types of `type`, computed without keeping its code. */
  protected abstract compileLambdaProbe(
    scope: Scope,
    context: FunctionContext,
    lambda: LambdaExpression,
    type: FunctionType,
    options: { isInline: boolean; useExpectedResult?: boolean }
  ): KType | undefined;

  /** Rejects a use of a member whose opt-in markers, or its class's, the code is not opted in to. */
  protected requireMemberOptIn(symbol: FunctionSymbol | PropertySymbol, row: number): void {
    if (this.file.isLibrary) return;
    const owner = symbol.owner;
    if (owner?.isObject) this.requireClassifierOptIn(owner, row, this.commonMemberContracts.get(symbol));
    const markers = new Set(symbol.optInMarkers);
    if (!symbol.isLibrary) {
      const signature =
        symbol.kind === 'function'
          ? [
              symbol.extensionReceiver,
              this.ensureReturnType(symbol, row),
              ...symbol.params.map((parameter) => parameter.type),
            ]
          : [symbol.extensionReceiver, this.ensurePropertyType(symbol, row)];
      const seen = new Set<KType>();
      for (const type of signature) this.collectTypeOptIns(type, markers, seen);
    }
    this.requireOptIn([...markers], symbol.name, row);
  }

  protected collectTypeOptIns(type: KType | undefined, markers: Set<ClassSymbol>, seen: Set<KType>): void {
    if (!type || seen.has(type)) return;
    seen.add(type);
    const actual = resolved(type);
    switch (actual.kind) {
      case 'class': {
        this.collectClassifierOptIns(actual, markers);
        this.collectTypeOptIns(actual.outer, markers, seen);
        const arguments_ = actual.args.filter((argument) => argument.variance !== 'star');
        for (const argument of arguments_) this.collectTypeOptIns(argument.type, markers, seen);
        return;
      }
      case 'function': {
        for (const part of [actual.receiver, actual.returnType, ...actual.params])
          this.collectTypeOptIns(part, markers, seen);
        return;
      }
      case 'param': {
        for (const bound of actual.param.bounds) this.collectTypeOptIns(bound, markers, seen);
        return;
      }
      default: {
        return;
      }
    }
  }

  private collectClassifierOptIns(type: ClassType, markers: Set<ClassSymbol>): void {
    for (const { owner, common } of this.classifierOwnersWithContracts(type.cls, type.commonContract)) {
      const requiredMarkers = common ? common.annotations?.optInMarkers : owner.optInMarkers;
      for (const marker of requiredMarkers ?? []) markers.add(marker);
    }
  }

  /**
   * Rejects a use of a `private` or `protected` member outside the code that may see it, as kotlinc does. A subclass
   * uses a protected member only through a receiver of the subclass, or through `super`, whose receiver is undefined.
   */
  protected checkAccessible(
    scope: Scope,
    member: FunctionSymbol | PropertySymbol,
    row: number,
    receiverType: KType | undefined
  ): void {
    if (!this.isDeclarationInFileScope(member)) this.error(row, `${member.name} はこのファイルから使えません。`);
    this.requireMemberOptIn(member, row);
    this.checkDeprecated(member, row);
    this.checkInlineVisibility(scope.context, member, row);
    const { owner, visibility } = member;
    if (owner && member.kind === 'function' && member.isConstructor)
      this.checkNestedAccessible(scope, owner, row, this.commonContractOf(owner), true);
    if (!this.file.isLibrary && member.kind === 'property' && member.name === 'name' && owner?.isLibrary) {
      const callable = this.findQualifiedClass(['kotlin', 'reflect', 'KCallable']);
      if (callable && owner.isSubclassOf(callable)) this.unavailable(row, '呼び出し可能な参照の名前');
    }
    // The library's internal declarations are the prelude's helpers, which programs, another module, cannot see: a
    // top-level one is no name of kotlinc's library at all.
    if (visibility === 'internal' && member.isLibrary && !this.file.isLibrary)
      this.error(
        row,
        owner
          ? `${member.name} は internal なので、${owner.name} のモジュールの外からは使えません。`
          : `${member.name} が見つかりません。`
      );
    if (!owner || this.isVisible(scope, member, receiverType)) return;
    if (visibility === 'private')
      this.error(row, `${member.name} は private なので、${owner.name} の外からは使えません。`);
    this.error(row, `${member.name} は protected なので、${owner.name} とそのサブクラスの外からは使えません。`);
  }

  private recordInlineCall(context: FunctionContext, target: FunctionSymbol, row: number): void {
    if (context.isProbe || this.file.isLibrary || !target.isInline) return;
    const caller = this.enclosingInlineDeclaration(context)?.symbol;
    if (caller?.kind !== 'function') return;
    const pending = new Set([target]);
    for (const function_ of pending) {
      if (function_ === caller) this.error(row, `インライン関数 ${caller.name} は再帰呼び出しできません。`);
      for (const callee of this.inlineCalls.get(function_) ?? []) pending.add(callee);
    }
    const calls = this.inlineCalls.get(caller) ?? new Set<FunctionSymbol>();
    calls.add(target);
    this.inlineCalls.set(caller, calls);
  }

  /**
   * Whether code of a scope may use a private or protected member, as kotlinc decides: a private one inside its class at
   * any depth, or its companion's class, and a protected one inside a subclass, through a receiver of that subclass.
   */
  protected isVisible(
    scope: Scope,
    member: FunctionSymbol | PropertySymbol,
    receiverType: KType | undefined,
    visibility = member.visibility
  ): boolean {
    if (!this.isDeclarationInFileScope(member, this.file, visibility)) return false;
    const { owner } = member;
    if (!owner || visibility === 'public' || visibility === 'internal') return true;
    const classes = this.enclosingClasses(scope);
    // A class sees the private members of its companion object.
    if (visibility === 'private')
      return classes.includes(owner) || (owner.outer?.companion === owner && classes.includes(owner.outer));
    return classes.some(
      (cls) => cls.isSubclassOf(owner) && (!receiverType || hasProtectedReceiverClass(receiverType, cls))
    );
  }

  /** The classes whose declarations hold the code of a scope, nested classes' outer classes included. */
  protected enclosingClasses(scope: Scope): ClassSymbol[] {
    const classes: ClassSymbol[] = [];
    for (let current: Scope | undefined = scope; current; current = current.parent) {
      for (let cls = current.receiver?.cls ?? current.staticClass; cls; cls = cls.outer) {
        if (!classes.includes(cls)) classes.push(cls);
      }
    }
    return classes;
  }

  /** A call's result type: for a constructor its class with the type parameters, which the expected type may infer. */
  private declaredReturnOf(candidate: Candidate, row: number): KType {
    const { symbol } = candidate;
    return candidate.kind === 'constructor' && symbol.owner
      ? this.typeInSource({ ...symbol.owner.selfType, commonContract: candidate.commonContract })
      : this.ensureReturnType(symbol, row);
  }

  /**
   * Constrains the variables by an expected type before the arguments compile, unless the expected type is itself still
   * being inferred, as `B` of `"a" to listOf(...)` is, whose bounds would then name variables of a discarded attempt.
   */
  private constrainByKnownExpected(attempt: Attempt, expected: KType | undefined, row: number): void {
    if (expected && !hasOpenVariables(expected)) this.constrainByExpected(attempt, expected, row);
  }

  /** The expected type constrains the variables, where the result's type mentions them and it can hold. */
  private constrainByExpected(attempt: Attempt, expected: KType | undefined, row: number): void {
    const { candidate, substitution, variables } = attempt;
    const declaredReturn = this.declaredReturnOf(candidate, row);
    if (!expected) return;
    const result = substitute(declaredReturn, substitution);
    if (variables.every((variable) => variable.lower.length === 0 && variable.upper.length === 0)) {
      const lower = soleLowerBound(resolved(expected));
      const hint = commonGenericHint(result, lower ?? resolved(expected)) ?? lower;
      if (hint) this.constrainReturnType(result, hint);
    }
    this.constrainReturnType(result, expected);
  }

  private constrainReturnType(result: KType, expected: KType): void {
    if (!hasOpenVariables(result)) return;
    const saved = new Map<InferenceVariable, { lower: KType[]; upper: KType[] }>();
    for (const type of [result, expected]) {
      mentionsVariable(type, (variable) => {
        if (!saved.has(variable))
          saved.set(variable, {
            lower: [...variable.lower],
            upper: [...variable.upper],
          });
        return false;
      });
    }
    if (isSubtype(result, expected)) return;
    for (const [variable, { lower, upper }] of saved) {
      variable.lower = lower;
      variable.upper = upper;
    }
  }

  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  // code-gauge-allow functionCognitiveComplexity -- Inference, bound arguments, and result metadata share the selected overload.
  // code-gauge-allow functionNcss -- The selected overload supplies the argument, dispatch and result metadata for one resolved call.
  private completeCall(
    scope: Scope,
    context: FunctionContext,
    attempt: Attempt,
    args: ArgumentSyntax[],
    compiledArgs: (Compiled | undefined)[],
    expected: KType | undefined,
    row: number,
    receiver: Compiled | undefined
  ): ResolvedCall {
    const { candidate, substitution } = attempt;
    const { symbol } = candidate;
    this.constrainByExpected(attempt, expected, row);
    const receiverOrigin = this.scopeFunctionReceiver(attempt, compiledArgs, receiver);
    for (const [paramIndex, indexes] of attempt.mapping.entries()) {
      for (const index of indexes) {
        compiledArgs[index] ??= this.compileLambdaArgument(
          scope,
          context,
          attempt,
          paramIndex,
          args[index],
          receiverOrigin
        );
      }
    }
    this.checkInlineArgumentForwarding(attempt, args, compiledArgs);
    this.fixVariables(attempt, row, context.allowOpenCallTypes);
    if (symbol.extensionReceiver && receiver) {
      const required = substitute(symbol.extensionReceiver, substitution);
      if (!isSubtype(receiver.type, required)) this.error(row, typeMismatchMessage(required, receiver.type));
    }
    const evaluations = this.argumentEvaluations(attempt, args, compiledArgs as Compiled[]);
    const spread = evaluations.find((argument) => argument.isSpread);
    const spreadType = spread && resolved(spread.expectedType);
    const varargs = spread && attempt.mapping[spread.paramIndex];
    const packAfter =
      varargs && varargs.length > 1 && spreadType?.kind === 'class' && spreadType.cls !== this.core.array
        ? varargs.at(-1)
        : undefined;
    const evaluateArgs = argumentEvaluator(symbol, evaluations, packAfter, (type) =>
      this.varargArrayFactory(type, substitute(type, substitution))
    );
    const callRow = this.callRowAt(row);
    const { dispatch } = candidate;
    const dispatchEval =
      dispatch instanceof ReceiverSymbol
        ? this.receiverAccess(context, dispatch)
        : dispatch && this.objectInstance(dispatch);
    this.useLocalEnv(
      context,
      symbol.localEnv ?? (candidate.kind === 'constructor' ? symbol.owner?.localEnv : undefined)
    );
    const reifiedParams = symbol.typeParameters.filter((param) => param.isReified);
    const reifiedTypes = reifiedParams.map((param) =>
      substitute({ kind: 'param', param, nullable: false }, substitution)
    );
    for (const [index, type] of reifiedTypes.entries()) {
      const parameter = nonReifiedRuntimeParameter(this.core, type);
      if (parameter)
        this.error(
          row,
          `型引数 ${parameter.name} は reified でないので、reified な型引数 ${reifiedParams[index].name} には渡せません。`
        );
    }
    const suspends = symbol.isInline && compiledArgs.some((compiled) => compiled?.suspending === true);
    const suspendVersion = suspends ? this.suspendVersionOf(symbol, row) : undefined;
    const callOf = this.resolvedCallInvoker(
      candidate,
      evaluateArgs,
      dispatchEval,
      reifiedTypes,
      callRow,
      suspendVersion
    );
    const typeArguments = new Map<TypeParameterSymbol, KType>();
    for (const param of this.inferredTypeParameters(candidate))
      typeArguments.set(param, resolved(substitution.get(param) as KType));
    const argumentTypes = evaluations.map((argument) => argument.expectedType);
    return {
      symbol,
      candidate,
      type: this.callResultType(attempt, row),
      repr: candidate.kind === 'constructor' ? 'ref' : returnRepr(symbol),
      call: callOf(true),
      nonVirtualCall: callOf(false),
      evaluateArgs,
      callRow,
      argumentsCreateObjects: args.length > 0 && compiledArgs.every((compiled) => compiled?.isCreation === true),
      usesDefaultArguments: symbol.params.some(
        (param, index) => param.hasDefault && attempt.mapping[index].length === 0
      ),
      compiledArgs,
      callArguments: {
        types: argumentTypes,
        packAfter,
        spreads: evaluations.flatMap((argument) => (argument.isSpread ? [argument.index] : [])),
      },
      referenceArguments: attempt.referenceArguments && referenceBindingOf(attempt, args, argumentTypes),
      firstParameterArg: compiledArgs[attempt.mapping[0]?.[0] ?? -1],
      receiverRepr: receiverRepr(symbol),
      typeArguments,
    };
  }

  private scopeFunctionReceiver(
    { candidate: { symbol }, mapping }: Attempt,
    args: (Compiled | undefined)[],
    receiver: Compiled | undefined
  ): ReceiverSymbol | undefined {
    if (!symbol.isLibrary || symbol.packageName !== 'kotlin') return undefined;
    const binding =
      symbol.name === 'with'
        ? args[mapping[0][0]]?.thisOf
        : symbol.name === 'apply' || symbol.name === 'run'
          ? receiver?.thisOf
          : undefined;
    return binding?.origin ?? binding;
  }

  // code-gauge-allow functionCognitiveComplexity -- Class initialization, argument evaluation, hidden arguments, and roots share a call frame.
  private resolvedCallInvoker(
    candidate: Candidate,
    evaluateArgs: (frame: Frame) => Value[],
    dispatchEval: Eval | undefined,
    reifiedTypes: KType[],
    callRow: number | undefined,
    suspendVersion: FunctionSymbol | undefined
  ): (virtual: boolean) => ResolvedCall['call'] {
    const { symbol } = candidate;
    // A virtual call dispatches on the instance's class; `super.f()` calls the function it resolved to itself.
    return (virtual) =>
      (frame: Frame, receiver: Value, preparedDispatch?: Value): Value => {
        const { temporaries } = frame;
        const mark = temporaries.length;
        temporaries.push(receiver);
        try {
          if (candidate.kind === 'constructor' && symbol.owner) this.ensureClassInitialized(frame, symbol.owner);
          const values = evaluateArgs(frame);
          const dispatchReceiver = dispatchEval ? (preparedDispatch ?? dispatchEval(frame)) : receiver;
          if (dispatchEval) values.push(dispatchReceiver);
          if (symbol.passesTypeArguments)
            values.push(reifiedTypes.map((type) => runtimeType(resolved(type), frame)) as unknown as Value);
          for (const value of values) temporaries.push(value);
          return callOrSuspend(suspendVersion ?? symbol, frame, receiver, values, callRow, virtual);
        } finally {
          temporaries.length = mark;
        }
      };
  }

  private checkInlineArgumentForwarding(
    { candidate, mapping }: Attempt,
    args: ArgumentSyntax[],
    compiledArgs: (Compiled | undefined)[]
  ): void {
    for (const [paramIndex, indexes] of mapping.entries()) {
      const target = candidate.symbol.params[paramIndex];
      for (const index of indexes) {
        const source = compiledArgs[index]?.inlineArgument;
        if (!source) continue;
        const { row } = args[index];
        if (!target.inlineMode) this.rejectInlineParameterValue(source, row);
        if (source.inlineMode === 'inline' && target.inlineMode === 'crossinline')
          this.error(row, `引数 ${target.name} に渡すには、${source.name} に crossinline を付けてください。`);
      }
    }
  }

  protected abstract ensureClassInitialized(frame: Frame, cls: ClassSymbol): void;

  /** The suspend version of an inline function, which runs its body as a coroutine's steps. */
  protected abstract suspendVersionOf(symbol: FunctionSymbol, row: number): FunctionSymbol;

  /** A lambda argument, compiled now that the other arguments constrain the types of its parameters. */
  private compileLambdaArgument(
    scope: Scope,
    context: FunctionContext,
    attempt: Attempt,
    paramIndex: number,
    argument: ArgumentSyntax,
    receiverOrigin: ReceiverSymbol | undefined
  ): Compiled {
    const { symbol } = attempt.candidate;
    const param = symbol.params[paramIndex];
    const paramType = substitute(param.type, attempt.substitution);
    const elementType = param.isVararg ? this.varargElementType(paramType) : paramType;
    const sam = this.samOf(elementType);
    if (argument.value.kind === 'reference') {
      const {
        reference,
        sam: referenceSam,
        fits,
      } = this.compileReferenceArgument(scope, context, argument, elementType, attempt);
      if (!fits) this.error(argument.row, typeMismatchMessage(elementType, reference.type));
      return referenceSam ? this.samWrap(reference, referenceSam, resolved(elementType)) : reference;
    }
    const lambda = argument.value as LambdaExpression;
    const writable = projectedLambdaInput(elementType);
    const knowsInputs =
      writable.kind === 'function' &&
      (writable.params.length === 0 || lambda.params?.every((parameter) => parameter.type !== undefined));
    const lambdaType = this.lambdaTypeFor(sam?.functionType ?? (knowsInputs ? writable : elementType), attempt);
    const compiled = this.compileLambda(
      scope,
      context,
      lambda,
      lambdaType,
      param.inlineMode === 'inline' && !sam,
      param.invokesExactlyOnce,
      false,
      receiverOrigin
    );
    if (lambdaType) {
      const bodyType = (resolved(compiled.type) as FunctionType).returnType;
      if (!isNonNullClass(lambdaType.returnType, this.core.unit) && !isSubtype(bodyType, lambdaType.returnType)) {
        this.error(argument.row, typeMismatchMessage(lambdaType.returnType, bodyType));
      }
    }
    if (sam) return this.samWrap(compiled, sam, resolved(elementType));
    // A lambda for a type variable, as each of `listOf({ 1 }, { 2 })`, gives the variable its type.
    if (!lambdaType || resolved(elementType).kind === 'variable') isSubtype(compiled.type, elementType);
    return compiled;
  }

  /**
   * Fixes the call's type variables and checks their bounds. Checking a fixed variable's bounds constrains the variables
   * they mention, as `C : Iterable<T>` in `onEach` gives `T` its type from `C`, so a variable nothing constrains yet
   * waits for the others.
   */
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private fixVariables({ candidate, substitution, variables }: Attempt, row: number, allowOpen: boolean): void {
    const { symbol } = candidate;
    let pending = variables;
    while (pending.length > 0) {
      let waiting = pending.filter((variable) => !fixVariable(variable));
      if (waiting.length === pending.length)
        waiting = waiting.filter((variable) => !forwardTypeVariable(variable, variables));
      for (const variable of pending) {
        if (!variable.fixed) continue;
        this.checkFixedVariable(symbol.name, variable, row);
        if (waiting.length > 0)
          for (const bound of variable.param.bounds)
            isSubtype(variable.fixed, substitute(this.typeInSource(bound), substitution));
      }
      if (waiting.length === pending.length) {
        if (allowOpen) break;
        this.error(row, `型引数 ${waiting[0].param.name} を推論できません。型を書いてください。`);
      }
      pending = waiting;
    }
    for (const param of this.inferredTypeParameters(candidate)) {
      const type = resolved(substitution.get(param) as KType);
      for (const bound of param.bounds) {
        if (!isSubtype(type, substitute(this.typeInSource(bound), substitution))) {
          this.error(
            row,
            `型引数 ${typeToString(type)} は ${typeToString(resolved(substitute(this.typeInSource(bound), substitution)))} を満たしません。`
          );
        }
      }
    }
    const invalid = this.unsatisfiedAliasBound(candidate, substitution);
    if (invalid) this.error(row, typeMismatchMessage(invalid.bound, invalid.argument));
  }

  /**
   * Rejects a fixed variable that misses its bounds, or that is reified and fixed to an intersection of types, which
   * kotlinc rejects as `arrayOf(1, "a")` makes `Comparable<*> & Serializable`.
   */
  private checkFixedVariable(name: string, variable: InferenceVariable, row: number): void {
    if (!fitsInferenceBounds(variable))
      this.error(row, `${name} の型引数 ${variable.param.name} に合う型がありません。`);
    if (variable.param.isReified && hasIntersectionSupertype(variable.lower))
      this.error(
        row,
        `${name} の型引数 ${variable.param.name} が、複数の型の組み合わせになります。${name}<Any> のように型を書いてください。`
      );
  }

  /** The arguments, in the order they are written, converted to the parameters' declared representations. */
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private argumentEvaluations(
    { candidate, substitution, mapping }: Attempt,
    args: ArgumentSyntax[],
    compiledArgs: Compiled[]
  ): ArgumentEvaluation[] {
    const { symbol } = candidate;
    const reprs = parameterReprs(symbol);
    const evaluations = mapping.flatMap((indexes, paramIndex) =>
      indexes.map((index): ArgumentEvaluation => {
        const param = symbol.params[paramIndex];
        const compiled = compiledArgs[index];
        const paramType = substitute(param.type, substitution);
        const elementType = param.isVararg ? this.varargElementType(paramType) : paramType;
        // A named argument of a vararg parameter is the whole array, as `*array` spreads one.
        const isSpread = passesArray(args[index], param);
        if (isSpread) {
          const arrayType = this.varargArrayOf(param, paramType);
          if (!this.acceptsArgument(compiled, arrayType))
            this.error(args[index].row, typeMismatchMessage(arrayType, compiled.type));
          return {
            index,
            paramIndex,
            eval: isPlatform(resolved(compiled.type)) ? checkNotNull(compiled.eval) : compiled.eval,
            isSpread,
            expectedType: arrayType,
            preparedSpread: args[index].preparedSpread,
            referenceCall: args[index].referenceCall,
          };
        }
        const sam = this.functionArgumentSam(compiled, elementType);
        const value = sam ? this.samWrap(compiled, sam, elementType) : compiled;
        if (!this.acceptsArgument(value, elementType)) {
          this.error(args[index].row, typeMismatchMessage(elementType, compiled.type));
        }
        const actual = resolved(elementType);
        const target =
          !param.isVararg && actual.kind === 'class' && actual.cls === this.core.array ? param.type : elementType;
        const converted = this.convertTo(value, target, args[index].row);
        const checked = checkPlatformNotNull(converted, value.type, param.type, reprOf(this.core, target));
        const declaredRepr = param.isVararg ? reprOf(this.core, param.type) : reprs[paramIndex];
        const fromRepr = reprOf(this.core, elementType);
        return {
          index,
          paramIndex,
          eval: this.reprConvert(checked, fromRepr, declaredRepr),
          isSpread,
          expectedType: elementType,
        };
      })
    );
    return evaluations.toSorted((a, b) => a.index - b.index);
  }

  /** The type of a call's result, which for a constructor is its class with the inferred type arguments. */
  private callResultType({ candidate, substitution }: Attempt, row: number): KType {
    const type = substitute(this.declaredReturnOf(candidate, row), substitution);
    return candidate.kind === 'constructor' ? resolved(type) : approximatedReadType(type);
  }

  protected abstract ensurePropertyType(property: PropertySymbol, row: number): KType;

  protected abstract ensureReturnType(func: FunctionSymbol, row: number): KType;

  protected abstract reprConvert(eval_: Eval, from: ReturnType<typeof reprOf>, to: ReturnType<typeof reprOf>): Eval;

  /** Creates the array a `vararg` parameter receives from the arguments it collects. */
  protected abstract varargArrayFactory(
    declaredElement: KType,
    resolvedElement: KType
  ): (frame: Frame, values: Value[], singleSpread: KObject | undefined) => KObject;

  protected abstract arrayElementType(type: KType): KType | undefined;

  /** The function type a lambda argument is checked against, fixing the variables its parameters need. */
  private lambdaTypeFor(type: KType, attempt: Attempt): FunctionType | undefined {
    const target = resolved(type);
    const declaredBounds = target.kind === 'variable' ? target.variable.param.bounds : [];
    const actual =
      determinedType(target) ??
      declaredBounds.map((bound) => substitute(bound, attempt.substitution)).find((bound) => bound.kind === 'function');
    if (actual?.kind !== 'function') return undefined;
    const inputs = actual.receiver ? [actual.receiver, ...actual.params] : actual.params;
    this.fixCallableInputs(inputs, actual.returnType, attempt);
    return resolved(actual) as FunctionType;
  }

  private fixCallableInputs(inputs: KType[], result: KType | undefined, { variables, substitution }: Attempt): void {
    for (const variable of variables) {
      if (variable.fixed) continue;
      const refersTo = (candidate: InferenceVariable): boolean => candidate === variable;
      const isInput = inputs.some((input) => mentionsVariable(input, refersTo));
      if (isInput || (result && mentionsVariable(result, refersTo)))
        this.constrainThroughBounds(variable, variables, substitution);
      if (isInput) fixVariable(variable);
    }
  }

  /**
   * Fixes the variables whose bounds mention `target` and checks those bounds, which gives `target` its lower bounds, as
   * `C : Iterable<T>` of `onEach` gives `T` the element type of the receiver before the lambda's body is compiled.
   */
  private constrainThroughBounds(
    target: InferenceVariable,
    variables: InferenceVariable[],
    substitution: Substitution
  ): void {
    for (const other of variables) {
      if (other === target || other.fixed) continue;
      const bounds = other.param.bounds.map((bound) => substitute(this.typeInSource(bound), substitution));
      if (!bounds.some((bound) => mentionsVariable(bound, (candidate) => candidate === target))) continue;
      const fixed = fixVariable(other);
      if (fixed) for (const bound of bounds) isSubtype(fixed, bound);
    }
  }

  private reportUnmappable(
    candidate: Candidate,
    args: ArgumentSyntax[],
    hasTrailingLambda: boolean,
    explicitTypeArgs: KType[],
    row: number,
    name: string
  ): never {
    if (explicitTypeArgs.length > 0 && explicitTypeArgs.length !== this.inferredTypeParameters(candidate).length)
      this.error(row, `${name} の型引数の数が違います。`);
    const { params } = candidate.symbol;
    const positional = args.filter((argument) => argument.name === undefined).length;
    const named = args.find(
      (argument) => argument.name !== undefined && !params.some((param) => param.name === argument.name)
    );
    if (named) this.error(named.row, `${name} には ${named.name} という引数がありません。`);
    if (positional > params.length && !params.some((param) => param.isVararg)) {
      this.error(row, `${name} に渡す引数が多すぎます。`);
    }
    const missing = params.find(
      (param, index) =>
        !param.hasDefault &&
        !param.isVararg &&
        index >= positional &&
        !args.some((argument) => argument.name === param.name)
    );
    if (missing) this.error(row, `${name} の引数 ${missing.name} が足りません。`);
    if (hasTrailingLambda) this.error(row, `${name} には、ここでラムダ式を渡せません。`);
    return this.error(row, `${name} の引数の書き方に誤りがあります。`);
  }

  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private reportInapplicable(
    all: Candidate[],
    args: ArgumentSyntax[],
    compiledArgs: (Compiled | undefined)[],
    hasTrailingLambda: boolean,
    explicitTypeArgs: KType[],
    receiver: Compiled | undefined,
    row: number,
    name: string
  ): never {
    if (all.length === 1) {
      const attempt = this.startAttempt(all[0], args, hasTrailingLambda, explicitTypeArgs);
      if (!attempt) return this.reportUnmappable(all[0], args, hasTrailingLambda, explicitTypeArgs, row, name);
      const { symbol } = all[0];
      if (symbol.extensionReceiver && receiver) {
        const receiverType = substitute(symbol.extensionReceiver, attempt.substitution);
        if (!isSubtype(receiver.type, receiverType)) {
          if (isNullable(resolved(receiver.type)) && isSubtype(receiver.type, nullable(receiverType))) {
            this.error(row, nullableReceiverMessage(receiver.type));
          }
          this.error(row, `${typeToString(resolved(receiver.type))} には ${name} がありません。`);
        }
      }
      for (const indexes of attempt.mapping) {
        for (const index of indexes) {
          const compiled = compiledArgs[index];
          if (!compiled) continue;
          const paramType = this.mappedArgumentType(attempt, args[index], index);
          if (paramType && !this.acceptsCallArgument(compiled, paramType)) {
            this.error(args[index].row, typeMismatchMessage(paramType, compiled.type));
          }
        }
      }
    }
    return this.error(row, `${name} に、この引数で呼び出せるものがありません。`);
  }

  protected probeResultType(
    context: FunctionContext,
    compile: (probe: FunctionContext) => Compiled
  ): KType | undefined {
    let inferred: KType | undefined;
    this.probeApplicability(context, (probe) => {
      inferred = compile(probe).type;
    });
    return inferred;
  }

  protected probeApplicability(
    context: FunctionContext,
    check: (probe: FunctionContext) => void,
    inline = false
  ): CompileError | undefined {
    const savedFlow = this.flow;
    const probe = this.probeContext(context);
    probe.inlineLambda = inline;
    this.flow = savedFlow.copy();
    try {
      check(probe);
      return undefined;
    } catch (error) {
      if (error instanceof CompileError) return error;
      throw error;
    } finally {
      this.flow = savedFlow;
    }
  }

  /**
   * A context for compiling code only to learn its types, whose code is thrown away. It keeps the function an inline
   * lambda's `return` leaves and the loops its `break` and `continue` may leave, with their jumps not recorded.
   */
  protected probeContext(context: FunctionContext): FunctionContext {
    const returnTarget = context.isLambda ? context.returnTarget : context;
    const probe = new FunctionContext(context, true, '<probe>', context.info.isLibrary, returnTarget, true);
    probe.isAnnotationValue = context.isAnnotationValue;
    probe.allowsPrimitiveAnnotationArrayLiterals = context.allowsPrimitiveAnnotationArrayLiterals;
    probe.isProbeRoot = true;
    probe.loops = context.loops.map((loop) => ({ ...loop, breaks: [], continues: [], valWrites: new Map() }));
    return probe;
  }
}

function hasSameLambdaParameters(first: FunctionType, second: KType): boolean {
  if (second.kind !== 'function' || first.params.length !== second.params.length) return false;
  const { receiver } = first;
  const sameReceiver =
    receiver && second.receiver ? isSameType(receiver, second.receiver) : receiver === second.receiver;
  return sameReceiver && first.params.every((param, index) => isSameType(param, second.params[index]));
}

function forwardTypeVariable(variable: InferenceVariable, owned: readonly InferenceVariable[]): boolean {
  if (variable.param.isReified) return false;
  const upper = variable.upper.map(resolved);
  const target = upper.find((type) => type.kind === 'variable' && !owned.includes(type.variable));
  if (!target || target.kind !== 'variable') return false;
  if (upper.some((type) => type.kind !== 'variable' || type.variable !== target.variable)) return false;
  variable.fixed = target;
  return true;
}

function containsBareCall(expression: Expression): boolean {
  switch (expression.kind) {
    case 'call': {
      return isBareCallExpression(expression) || expression.args.some(({ value }) => containsBareCall(value));
    }
    case 'infix':
    case 'binary': {
      return containsBareCall(expression.left) || containsBareCall(expression.right);
    }
    default: {
      return false;
    }
  }
}

function isTrailingLambdaCall(expression: Expression): boolean {
  return (
    expression.kind === 'call' &&
    expression.typeArgs.length === 0 &&
    expression.args.length === 0 &&
    expression.trailingLambda !== undefined
  );
}

function nominalBoundsFit(variable: InferenceVariable, substitution: Substitution): boolean {
  const hint = variable.fixed ?? soleLowerBound({ kind: 'variable', nullable: false, variable });
  if (!hint || hint.kind !== 'class') return true;
  return variable.param.bounds.every((declared) => {
    const bound = resolved(substitute(declared, substitution));
    return bound.kind !== 'class' || asSuper(hint, bound.cls) !== undefined;
  });
}

function fitsInferenceBounds(variable: InferenceVariable): boolean {
  if (!checkVariableBounds(variable)) return false;
  const { fixed } = variable;
  return (
    !variable.param.onlyInputTypes ||
    !fixed ||
    variable.lower.some((input) => isSameType(nonNull(fixed), nonNull(input)))
  );
}

function isExactlyType(a: KType, b: KType): boolean {
  const left = resolved(a);
  const right = resolved(b);
  if (left.kind === 'class' && right.kind === 'class')
    return left.cls === right.cls && left.nullable === right.nullable;
  return isSubtype(left, right) && isSubtype(right, left);
}

function hasProtectedReceiverClass(type: KType, target: ClassSymbol): boolean {
  const receiver = resolved(type);
  if (receiver.kind === 'class') return asSuper(receiver, target) !== undefined;
  if (receiver.kind === 'param') return receiver.param.bounds.some((bound) => hasProtectedReceiverClass(bound, target));
  return receiver.kind === 'nothing';
}

export { KObject };

/** The parts of a call that resolving it reads. */
interface CallSyntax {
  args: ArgumentSyntax[];
  annotationArrayTypes?: (KType | undefined)[];
  hasTrailingLambda: boolean;
  explicitTypeArgs: KType[];
  row: number;
  name: string;
  checkingApplicability?: boolean;
}

function parameterOf(attempt: Attempt, argIndex: number): ParameterSymbol | undefined {
  const paramIndex = attempt.mapping.findIndex((indexes) => indexes.includes(argIndex));
  return attempt.candidate.symbol.params[paramIndex];
}

function referenceBindingOf(attempt: Attempt, args: ArgumentSyntax[], types: KType[]): ReferenceArgumentBinding {
  return {
    direct: hasDirectReferenceArguments(attempt, args),
    key: referenceBindingKey(attempt.mapping, args),
    types,
  };
}

function hasDirectReferenceArguments({ candidate, mapping }: Attempt, args: ArgumentSyntax[]): boolean {
  return mapping.every(
    (indexes, paramIndex) =>
      indexes.length === 1 && (!candidate.symbol.params[paramIndex].isVararg || args[indexes[0]].isSpread)
  );
}

function referenceBindingKey(mapping: number[][], args: ArgumentSyntax[]): string {
  return mapping
    .map((indexes) => indexes.map((index) => `${args[index].isSpread ? '*' : ''}${index}`).join(','))
    .join('/');
}

function omittedDefaults(attempt: Attempt): number {
  const { params } = attempt.candidate.symbol;
  return attempt.mapping.filter((indexes, index) => indexes.length === 0 && params[index].hasDefault).length;
}

function isLiteralAt(compiledArgs: (Compiled | undefined)[], index: number): boolean {
  return compiledArgs[index]?.integerLiteral !== undefined;
}
