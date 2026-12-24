import { type ClassSymbol, TypeParameterSymbol } from './symbols';
import {
  childTypes,
  type ClassType,
  classType,
  type FunctionType,
  hasOpenVariables,
  type InferenceVariable,
  isNothing,
  isNullable,
  isPlatform,
  type KType,
  mayBeNull,
  nonNull,
  NOTHING,
  nullable,
  type ParameterType,
  physicalType,
  platform,
  resolved,
  substitute,
  type TypeArgument,
  withNullability,
} from './types';

/** The classes the type relations treat specially. */
export interface CoreClasses {
  any: ClassSymbol;
  /** `kotlin.Function`, the supertype of every function type. */
  function: ClassSymbol;
  /** `kotlin.jvm.functions.Function0` and the others, by their number of parameters. */
  functionInterfaces: ClassSymbol[];
}

let core: CoreClasses | undefined;

export function setCoreClasses(classes: CoreClasses): void {
  core = classes;
}

function coreClasses(): CoreClasses {
  if (!core) throw new Error('The core classes are not loaded');
  return core;
}

export function anyType(isNullableAny = false): ClassType {
  return { kind: 'class', cls: coreClasses().any, args: [], nullable: isNullableAny };
}

/** The substitution of a class's type parameters by the arguments of a type of it. */
export function substitutionOf(type: ClassType): Map<TypeParameterSymbol, KType> {
  return substitutionWithCaptures(type, false);
}

const capturesOfReceiver = new WeakMap<
  TypeArgument[],
  Map<ClassType | undefined, Map<TypeParameterSymbol, TypeParameterSymbol>>
>();

const callArgumentProjections = new WeakSet<TypeArgument[]>();

export function openCallArgument(operand: KType): KType {
  const type = resolved(operand);
  return type.kind === 'class' ? openClassArgument(type) : operand;
}

function openClassArgument(type: ClassType): ClassType {
  const outer = type.outer && openClassArgument(type.outer);
  if (type.args.every((argument) => argument.variance === 'inv')) {
    return outer === type.outer ? type : { ...type, outer };
  }
  const args = [...type.args];
  callArgumentProjections.add(args);
  return { ...type, outer, args };
}

export function memberSubstitutionOf(type: ClassType): Map<TypeParameterSymbol, KType> {
  return substitutionWithCaptures(type, true);
}

function substitutionWithCaptures(type: ClassType, capture: boolean): Map<TypeParameterSymbol, KType> {
  const substitution = type.outer
    ? substitutionWithCaptures(type.outer, capture)
    : new Map<TypeParameterSymbol, KType>();
  const stars = new Map<TypeParameterSymbol, KType>();
  const pending: { param: TypeParameterSymbol; capture: TypeParameterSymbol }[] = [];
  for (const [index, param] of type.cls.typeParameters.entries()) {
    const argument = type.args[index];
    if (!argument) continue;
    if (!capture && argument.variance === 'star') {
      stars.set(param, upperBoundOf(param));
      continue;
    }
    const value =
      capture && argument.variance !== 'inv' && argument.variance !== param.variance
        ? capturedArgument(type, param, argument, pending)
        : argument.variance === 'star'
          ? substitute(upperBoundOf(param), substitution)
          : argument.type;
    substitution.set(param, value);
  }
  for (const param of stars.keys()) resolveStarBound({ kind: 'param', param, nullable: false }, stars, substitution);
  for (const { param, capture: variable } of pending) {
    const bounds = param.bounds.length > 0 ? param.bounds : [anyType(true)];
    variable.bounds = bounds.map((bound) => substitute(bound, substitution));
  }
  return substitution;
}

function resolveStarBound(
  type: KType,
  stars: Map<TypeParameterSymbol, KType>,
  substitution: Map<TypeParameterSymbol, KType>
): void {
  if (type.kind !== 'param') {
    for (const part of childTypes(type)) resolveStarBound(part, stars, substitution);
    return;
  }
  const bound = stars.get(type.param);
  if (!bound) return;
  stars.delete(type.param);
  resolveStarBound(bound, stars, substitution);
  substitution.set(type.param, substitute(bound, substitution));
}

function capturedArgument(
  receiver: ClassType,
  parameter: TypeParameterSymbol,
  argument: TypeArgument,
  pending: { param: TypeParameterSymbol; capture: TypeParameterSymbol }[]
): KType {
  let contexts = capturesOfReceiver.get(receiver.args);
  if (!contexts) capturesOfReceiver.set(receiver.args, (contexts = new Map()));
  let captures = contexts.get(receiver.outer);
  if (!captures) contexts.set(receiver.outer, (captures = new Map()));
  let capture = captures.get(parameter);
  if (!capture) {
    capture = new TypeParameterSymbol(parameter.name, 'inv', false);
    if (argument.variance === 'out') capture.bounds = [argument.type];
    else pending.push({ param: parameter, capture });
    capture.projectionLowerBound = argument.variance === 'in' ? argument.type : NOTHING;
    captures.set(parameter, capture);
  }
  return { kind: 'param', param: capture, nullable: false };
}

export function projectedWriteType(type: KType): KType {
  const actual = resolved(type);
  if (actual.kind !== 'param' || !actual.param.projectionLowerBound) return actual;
  return projectedWriteType(qualifiedCaptureBound(actual, actual.param.projectionLowerBound));
}

function qualifiedCaptureBound(capture: ParameterType, bound: KType): KType {
  if (capture.definitelyNonNull) return nonNull(bound);
  if (capture.nullable) return nullable(bound);
  return capture.platform ? platform(bound) : bound;
}

const projectedReadParameters = new WeakMap<TypeParameterSymbol, TypeParameterSymbol>();

export function approximatedReadType(type: KType): KType {
  const actual = resolved(type);
  if (actual.kind !== 'param' || !actual.param.projectionLowerBound) return actual;
  if (actual.param.bounds.length > 1) {
    let read = projectedReadParameters.get(actual.param);
    if (!read) {
      read = new TypeParameterSymbol(actual.param.name, 'inv', false);
      read.bounds = actual.param.bounds;
      projectedReadParameters.set(actual.param, read);
    }
    return { ...actual, param: read };
  }
  return qualifiedCaptureBound(actual, upperBoundOf(actual.param));
}

export function upperBoundOf(param: TypeParameterSymbol): KType {
  return param.bounds[0] ?? anyType(true);
}

/** The supertype of `type` whose class is `target`, with the type arguments the hierarchy gives it. */
export function asSuper(type: ClassType, target: ClassSymbol): ClassType | undefined {
  return findSupertype(type, (candidate) => candidate.cls === target);
}

function findSupertype(type: ClassType, matches: (type: ClassType) => boolean): ClassType | undefined {
  if (matches(type)) return type;
  const substitution = memberSubstitutionOf(type);
  for (const supertype of declaredSupertypes(type)) {
    const found = findSupertype(substitute(supertype, substitution) as ClassType, matches);
    if (found) return withNullability(found, type.nullable);
  }
  return undefined;
}

export function declaredSupertypes(type: ClassType): ClassType[] {
  if (type.isJvmView) return type.cls.supertypes.map((supertype) => physicalType(supertype) as ClassType);
  return type.commonContract?.supertypes ?? type.cls.supertypes;
}

function sameClassifier(first: ClassType, second: ClassType): boolean {
  return first.cls === second.cls && first.commonContract === second.commonContract;
}

/** The class types a type is a subtype of through its bounds, for a type parameter or a fixed variable. */
function classBoundsOf(type: KType): KType[] {
  if (type.kind === 'param') {
    const bounds = type.param.bounds.length > 0 ? type.param.bounds : [anyType(true)];
    if (type.nullable) return bounds.map(nullable);
    return type.platform ? bounds.map(platform) : bounds;
  }
  return [type];
}

/**
 * Whether `sub` is a subtype of `sup`. Inference variables that are not fixed take the other side as a bound, which
 * makes the check succeed; {@link checkVariableBounds} later rejects bounds no type satisfies.
 */
// code-gauge-allow functionCognitiveComplexity -- One case per pair of kinds of types.
export function isSubtype(subType: KType, superType: KType): boolean {
  const sub = resolved(subType);
  const sup = resolved(superType);
  if (sub.kind === 'variable' || sup.kind === 'variable') return constrainSubtype(sub, sup);
  if (sup.kind === 'param' && sup.param.projectionLowerBound && (sub.kind !== 'param' || sub.param !== sup.param)) {
    return isSubtype(sub, qualifiedCaptureBound(sup, sup.param.projectionLowerBound));
  }
  if (isNullable(sub) && !mayBeNull(sup)) return false;
  if (sub.kind === 'nothing') return true;
  if (sup.kind === 'class' && sup.cls === coreClasses().any && !sup.commonContract) return true;
  if (sub.kind === 'param') {
    if (sup.kind === 'param' && sup.param === sub.param) return true;
    return classBoundsOf(withNullability(sub, false)).some((bound) => isSubtype(bound, withNullability(sup, true)));
  }
  if (sup.kind === 'param' || sup.kind === 'nothing') return false;
  if (sub.kind === 'function') return isFunctionSubtypeOf(sub, sup);
  if (sup.kind === 'function') {
    const asInterface = functionInterfaceOf(sup);
    return asInterface !== undefined && isSubtype(sub, asInterface);
  }
  const supertype = findSupertype(withNullability(sub, false), (candidate) => sameClassifier(candidate, sup));
  if (!supertype) return false;
  if (sup.outer && (!supertype.outer || !isSubtype(supertype.outer, sup.outer))) return false;
  return sup.args.every((argument, index) => isArgumentSubtype(supertype, argument, index));
}

function isFunctionSubtypeOf(sub: FunctionType, sup: ClassType | FunctionType): boolean {
  if (sup.kind === 'function') return isFunctionSubtype(sub, sup);
  if (isSubtype(functionSupertype(sub), sup)) return true;
  const asInterface = functionInterfaceOf(sub);
  return asInterface !== undefined && isSubtype(asInterface, sup);
}

/**
 * The `FunctionN` interface a function type stands for, as `Function1<Int, String>` for `(Int) -> String`, where a
 * receiver is the first parameter.
 */
export function functionInterfaceOf(type: FunctionType): ClassType | undefined {
  if (type.isSuspend) return undefined;
  const params = type.receiver ? [type.receiver, ...type.params] : type.params;
  const cls = functionInterfaceForArity(params.length);
  if (!cls) return undefined;
  return {
    kind: 'class',
    cls,
    args: [...params, type.returnType].map((argument) => ({ variance: 'inv', type: argument })),
    nullable: type.nullable,
    platform: type.platform,
  };
}

export function functionInterfaceForArity(arity: number): ClassSymbol | undefined {
  return coreClasses().functionInterfaces[arity];
}

function functionSupertype(type: FunctionType): ClassType {
  const base = classType(type.reflectiveInterface ?? coreClasses().function, [type.returnType], type.nullable);
  return type.platform ? platform(base) : base;
}

function constrainSubtype(sub: KType, sup: KType): boolean {
  if (sup.kind === 'variable') return constrainSuperVariable(sub, sup);
  if (sub.kind !== 'variable') throw new Error('A subtype constraint needs an inference variable');
  addBound(sub.variable, 'upper', sub.definitelyNonNull ? nullable(sup) : sup);
  return !sub.nullable || mayBeNull(sup);
}

function constrainSuperVariable(sub: KType, sup: Extract<KType, { kind: 'variable' }>): boolean {
  if (sup.definitelyNonNull && isNullable(sub)) return false;
  if (sub.kind === 'variable') {
    if (sub.variable === sup.variable) return true;
    addBound(sub.variable, 'upper', sub.definitelyNonNull ? nullable(sup) : sup);
  }
  addBound(sup.variable, 'lower', sup.nullable || sup.definitelyNonNull ? nonNull(sub) : sub);
  return true;
}

function isFunctionSubtype(sub: FunctionType, sup: FunctionType): boolean {
  if ((sub.isSuspend ?? false) !== (sup.isSuspend ?? false)) return false;
  if (sup.reflectiveInterface && sub.reflectiveInterface !== sup.reflectiveInterface) return false;
  const subParams = sub.receiver ? [sub.receiver, ...sub.params] : sub.params;
  const supParams = sup.receiver ? [sup.receiver, ...sup.params] : sup.params;
  if (subParams.length !== supParams.length) return false;
  return (
    supParams.every((param, index) => isSubtype(param, subParams[index] as KType)) &&
    isSubtype(sub.returnType, sup.returnType)
  );
}

function isArgumentSubtype(receiver: ClassType, sup: TypeArgument, index: number): boolean {
  if (sup.variance === 'star') return true;
  const sub = receiver.args[index];
  const parameter = receiver.cls.typeParameters[index];
  if (!sub) return false;
  const variance = sup.variance === 'inv' ? (parameter?.variance ?? 'inv') : sup.variance;
  if (
    variance === 'inv' &&
    parameter &&
    sub.variance !== 'inv' &&
    (sup.type.kind === 'variable' || callArgumentProjections.has(receiver.args))
  ) {
    const capture = memberSubstitutionOf(receiver).get(parameter);
    return capture !== undefined && isSameType(capture, sup.type);
  }
  if (variance !== 'out') {
    const write = sub.variance === 'out' || sub.variance === 'star' ? NOTHING : sub.type;
    if (!isSubtype(sup.type, write)) return false;
  }
  if (variance === 'in') return true;
  const read =
    sub.variance === 'in' || sub.variance === 'star' ? projectionReadType(receiver, parameter, sup.type) : sub.type;
  return isSubtype(read, sup.type);
}

function projectionReadType(receiver: ClassType, parameter: TypeParameterSymbol | undefined, target: KType): KType {
  const capture = parameter && memberSubstitutionOf(receiver).get(parameter);
  if (target.kind === 'variable' && capture?.kind === 'param' && capture.param.bounds.length === 1) {
    const upper = approximatedReadType(capture);
    if (upper.kind === 'class' && upper.cls === coreClasses().any && upper.nullable) return upper;
  }
  return capture ?? anyType(true);
}

/** Whether two types are the same, which invariant type arguments require. */
export function isSameType(a: KType, b: KType): boolean {
  const left = resolved(a);
  const right = resolved(b);
  if (left.kind === 'variable' || right.kind === 'variable') return isSubtype(left, right) && isSubtype(right, left);
  return isSubtype(left, right) && isSubtype(right, left);
}

function addBound(variable: InferenceVariable, side: 'lower' | 'upper', type: KType): void {
  if (variable.fixed) return;
  const bounds = side === 'lower' ? variable.lower : variable.upper;
  if (bounds.some((existing) => existing === type)) return;
  bounds.push(type);
}

/**
 * The least upper bound of types, as Kotlin computes the type of an `if` or `when` and of a type variable's lower
 * bounds: the first supertype of the first type that the others are subtypes of.
 */
export function commonSupertype(types: KType[]): KType {
  const candidates = types.map(resolved).filter((type) => !isNothing(type));
  if (candidates.length === 0) return types.some((type) => type.nullable) ? nullable(NOTHING) : NOTHING;
  const parameterResult = commonParameterSupertype(candidates);
  if (parameterResult) return parameterResult;
  const isAnyNullable = types.some((type) => isNullable(resolved(type)));
  const isAnyPlatform = !isAnyNullable && types.some((type) => isPlatform(resolved(type)));
  const nonNullTypes = candidates.filter((type) => !(type.kind === 'nothing')).map((type) => nonNull(type));
  if (nonNullTypes.length === 0) return nullable(NOTHING);
  const result = nonNullCommonSupertype(nonNullTypes);
  if (isAnyNullable) return nullable(result);
  return isAnyPlatform ? platform(result) : result;
}

function commonParameterSupertype(candidates: KType[]): KType | undefined {
  const parameter = candidates.find((type) => type.kind === 'param');
  if (
    !parameter ||
    !candidates.every((type) => type.kind === 'nothing' || (type.kind === 'param' && type.param === parameter.param))
  )
    return undefined;
  if (candidates.some((type) => type.nullable)) return nullable(parameter);
  if (candidates.some((type) => isPlatform(type))) return platform(parameter);
  return candidates.find((type) => type.kind === 'param' && !type.definitelyNonNull) ?? parameter;
}

/**
 * Whether the types have two or more most specific common supertypes, which kotlinc infers as their intersection, as
 * `Number & Comparable<*>` for `1` and `2.0`.
 */
export function hasIntersectionSupertype(types: KType[]): boolean {
  const classes = types
    .map(resolved)
    .filter((type) => type.kind !== 'nothing')
    .map((type) => nonNull(type));
  if (classes.length < 2 || classes.some((type) => type.kind !== 'class')) return false;
  const [first] = classes as ClassType[];
  if (classes.every((type) => isSubtype(type, first))) return false;
  const common = supertypesInOrder(first).filter(
    (candidate): candidate is ClassType =>
      candidate.kind === 'class' &&
      candidate.cls !== coreClasses().any &&
      classes.every((type) => type.kind === 'class' && asSuper(type, candidate.cls) !== undefined)
  );
  const mostSpecific = common.filter(
    (candidate) => !common.some((other) => other !== candidate && asSuper(other, candidate.cls) !== undefined)
  );
  const serializable = classes.every((type) => type.kind === 'class' && isJvmSerializable(type.cls)) ? 1 : 0;
  return mostSpecific.length + serializable >= 2;
}

const JVM_SERIALIZABLE = new Set([
  'kotlin.Boolean',
  'kotlin.Byte',
  'kotlin.Char',
  'kotlin.Double',
  'kotlin.Float',
  'kotlin.Int',
  'kotlin.Long',
  'kotlin.Number',
  'kotlin.Short',
  'kotlin.String',
  'kotlin.text.StringBuilder',
]);

/**
 * Whether a class is java.io.Serializable on the JVM, which the prelude does not declare: the boxed primitives,
 * String, StringBuilder, Number, and enums.
 */
function isJvmSerializable(cls: ClassSymbol): boolean {
  return cls.kind === 'enum' || JVM_SERIALIZABLE.has(cls.kotlinName);
}

const expandingCallableParameters = new Set<TypeParameterSymbol>();

function nonNullCommonSupertype(types: KType[]): KType {
  const [first] = types;
  if (types.length === 1) return first;
  if (!hasInwardProjection(first) && types.every((type) => isSubtype(type, first))) return first;
  const bounded = types.some((type) => type.kind === 'param') ? commonCallableBound(types) : undefined;
  if (bounded && invocationType(bounded)) return bounded;
  const callable = commonFunctionType(types);
  if (callable && types.every((type) => isSubtype(type, callable))) return callable;
  // The first type itself merges its arguments first, as `Pair<Int, String>` and `Pair<Int, Nothing?>` make a
  // `Pair<Int, String?>`.
  for (const candidate of [first, ...supertypesInOrder(first)]) {
    if (candidate.kind === 'class' && candidate.cls === coreClasses().any) continue;
    if (!hasInwardProjection(candidate) && types.every((type) => isSubtype(type, candidate))) return candidate;
    // Type arguments that differ between the types become their common supertype, as for `List<Int>` and `List<String>`.
    if (candidate.kind === 'class' && (candidate.args.length > 0 || candidate.outer)) {
      const merged = mergeArguments(candidate, types);
      if (merged && types.every((type) => isSubtype(type, merged))) return merged;
    }
  }
  return bounded ?? anyType();
}

function hasInwardProjection(type: KType): boolean {
  return (
    type.kind === 'class' &&
    (type.args.some((arg) => arg.variance === 'in') || (type.outer !== undefined && hasInwardProjection(type.outer)))
  );
}

function commonCallableBound(types: KType[]): KType | undefined {
  const expanded: TypeParameterSymbol[] = [];
  const operands = types.map((type) => {
    if (type.kind !== 'param') return type;
    const bound = callableBound(type, new Set());
    if (!bound) return type;
    expanded.push(type.param);
    return nonNull(bound);
  });
  if (expanded.length > 0) {
    if (expanded.some((param) => expandingCallableParameters.has(param))) return anyType();
    for (const param of expanded) expandingCallableParameters.add(param);
    try {
      return nonNullCommonSupertype(operands);
    } finally {
      for (const param of expanded) expandingCallableParameters.delete(param);
    }
  }
  return undefined;
}

/**
 * Function types of one arity, whose results merge as `out` arguments do and whose parameters take the most specific
 * one, as `in` arguments do: `(Any) -> String` and `(String) -> Int` make `(String) -> Any`.
 */
function commonFunctionType(types: KType[]): FunctionType | undefined {
  if (!types.some((type) => type.kind === 'function')) return undefined;
  const functions = types.map((type) => invocationType(type));
  if (!functions.every((type): type is FunctionType => type !== undefined)) return undefined;
  const [first] = functions;
  if (!functions.every((type) => (type.isSuspend ?? false) === (first.isSuspend ?? false))) return undefined;
  // A receiver is the first parameter of the invocation, as `String.() -> Int` is a `(String) -> Int`.
  const invocations = functions.map((type) => (type.receiver ? [type.receiver, ...type.params] : type.params));
  if (invocations.some((params) => params.length !== invocations[0].length)) return undefined;
  const params = invocations[0].map((_, index) => mostSpecific(invocations.map((invocation) => invocation[index])));
  if (params.some((param) => !param)) return undefined;
  const keepsReceiver = functions.every((type) => type.receiver);
  return {
    kind: 'function',
    isSuspend: first.isSuspend,
    reflectiveInterface: functions.every((type) => type.reflectiveInterface === first.reflectiveInterface)
      ? first.reflectiveInterface
      : undefined,
    receiver: keepsReceiver ? params[0] : undefined,
    params: (keepsReceiver ? params.slice(1) : params) as KType[],
    returnType: commonSupertype(functions.map((type) => type.returnType)),
    nullable: false,
  };
}

export function callableParameterType(type: KType): KType {
  if (type.kind !== 'param') return type;
  const bound = callableBound(type, new Set());
  if (bound?.kind !== 'function') return type;
  if (isNullable(type)) return nullable(bound);
  return isPlatform(type) ? platform(bound) : nonNull(bound);
}

function callableBound(type: KType, seen: Set<TypeParameterSymbol>): KType | undefined {
  if (type.kind !== 'param') return invocationType(type) ? type : undefined;
  if (seen.has(type.param)) return undefined;
  seen.add(type.param);
  for (const bound of type.param.bounds) {
    const callable = callableBound(bound, seen);
    if (callable) return callable;
  }
  return undefined;
}

function invocationType(type: KType): FunctionType | undefined {
  if (type.kind === 'function') return type;
  if (type.kind !== 'class') return undefined;
  const signature = findSupertype(type, (candidate) => coreClasses().functionInterfaces.includes(candidate.cls));
  if (!signature) return undefined;
  const substitution = memberSubstitutionOf(signature);
  const args = signature.cls.typeParameters.map((parameter) => substitution.get(parameter) as KType);
  return {
    kind: 'function',
    receiver: undefined,
    params: args.slice(0, -1),
    returnType: args.at(-1) as KType,
    nullable: type.nullable,
    platform: type.platform,
  };
}

/** The type among `types` that is a subtype of all the others, if one is. */
function mostSpecific(types: KType[]): KType | undefined {
  return types.find((candidate) => types.every((type) => isSubtype(candidate, type)));
}

// code-gauge-allow functionCognitiveComplexity -- Projection rules depend on variance at the same generic parameter.
function mergeArguments(candidate: ClassType, types: KType[]): ClassType | undefined {
  const supers = types.map((type) => {
    if (type.kind === 'function') {
      const signature = functionInterfaceOf(type);
      if (signature?.cls === candidate.cls) return signature;
      return asSuper(functionSupertype(type), candidate.cls);
    }
    return type.kind === 'class' ? asSuper(type, candidate.cls) : undefined;
  });
  if (supers.some((type) => !type)) return undefined;
  const outerTypes = supers.flatMap((type) => (type?.outer ? [type.outer] : []));
  const outer = outerTypes.length === 0 ? undefined : commonSupertype(outerTypes);
  if (outer && (outer.kind !== 'class' || outer.cls !== candidate.cls.outer)) return undefined;
  const args = candidate.cls.typeParameters.map((param, index): TypeArgument => {
    const projections = supers.map((type) => (type as ClassType).args[index]);
    const argumentTypes: KType[] = [];
    for (const projection of projections) {
      if (!projection || projection.variance === 'star') return { variance: 'star' };
      argumentTypes.push(projection.type);
    }
    if (param.variance === 'inv' && projections.some((arg) => arg?.variance === 'in')) return { variance: 'star' };
    if (param.variance === 'out' || param.variance === 'inv') {
      const merged = commonSupertype(argumentTypes);
      return {
        variance:
          param.variance === 'inv' &&
          (projections.some((arg) => arg?.variance !== 'inv') ||
            !argumentTypes.every((type) => isSameType(type, merged)))
            ? 'out'
            : 'inv',
        type: merged,
      };
    }
    if (projections.every((argument) => argument?.variance === 'inv' || argument?.variance === 'in')) {
      const input = mostSpecific(argumentTypes);
      if (input) return { variance: 'inv', type: input };
    }
    return { variance: 'star' };
  });
  return { ...candidate, args, nullable: false, outer };
}

export function conflictingSupertypeClassifier(types: KType[]): ClassSymbol | undefined {
  const seen = new Map<ClassSymbol, TypeArgument[]>();
  for (const root of types) {
    for (const type of [root, ...supertypesInOrder(root)]) {
      if (type.kind !== 'class' || type.args.length === 0) continue;
      const previous = seen.get(type.cls);
      if (
        previous &&
        type.args.some((arg, index) => {
          const other = previous[index];
          if (!other || arg.variance === 'star' || other.variance === 'star') return arg.variance !== other?.variance;
          return !isSameType(arg.type, other.type);
        })
      )
        return type.cls;
      seen.set(type.cls, type.args);
    }
  }
  return undefined;
}

/** The supertypes of a type, nearest first, as breadth-first search finds them. */
function supertypesInOrder(type: KType): KType[] {
  if (type.kind === 'param') return classBoundsOf(type).flatMap((bound) => [bound, ...supertypesInOrder(bound)]);
  if (type.kind === 'function') {
    const cls = functionSupertype(type);
    const signature = functionInterfaceOf(type);
    return [...(signature ? [signature] : []), cls, ...supertypesInOrder(cls)];
  }
  if (type.kind !== 'class') return [];
  const result: KType[] = [];
  const queue: ClassType[] = [type];
  while (queue.length > 0) {
    const current = queue.shift() as ClassType;
    const substitution = substitutionOf(current);
    for (const supertype of declaredSupertypes(current)) {
      const next = substitute(supertype, substitution) as ClassType;
      // Any comes last, after the interfaces that a class without a superclass implements.
      if (next.cls === coreClasses().any) continue;
      if (!result.some((existing) => existing.kind === 'class' && sameClassifier(existing, next))) {
        result.push(next);
        queue.push(next);
      }
    }
  }
  result.push(anyType());
  return result;
}

/**
 * Fixes an inference variable to the type its bounds give it: the common supertype of its lower bounds, or else its
 * most specific upper bound when one exists. Returns `undefined` when nothing constrains it.
 */
export function fixVariable(variable: InferenceVariable): KType | undefined {
  if (variable.fixed) return variable.fixed;
  // A lower bound that is another open variable stands for what that variable's own lower bounds give it.
  const lower = variable.lower
    .map(resolved)
    .flatMap((type) => (type.kind === 'variable' && !type.variable.fixed ? type.variable.lower.map(resolved) : [type]))
    .filter((type) => type.kind !== 'variable');
  const upper = variable.upper.map(resolved).filter((type) => type.kind !== 'variable');
  let fixed: KType | undefined;
  if (lower.length > 0) fixed = commonSupertype(lower);
  else if (upper.length > 0) {
    fixed = upper[0];
    if (upper.length > 1 && !upper.some(hasOpenVariables))
      fixed = upper.find((candidate) => upper.every((bound) => isSubtype(candidate, bound))) ?? fixed;
  }
  if (fixed) variable.fixed = fixed;
  return fixed;
}

/** The type that all lower bounds of an open variable agree on, which an integer literal passed for it may take. */
export function soleLowerBound(type: KType): KType | undefined {
  if (type.kind !== 'variable' || type.variable.fixed) return undefined;
  const [first, ...rest] = type.variable.lower.map(resolved);
  if (!first || first.kind !== 'class' || rest.some((other) => !isSameType(other, first))) return undefined;
  return type.definitelyNonNull ? nonNull(first) : first;
}

/** Whether every bound of a fixed variable holds. */
export function checkVariableBounds(variable: InferenceVariable): boolean {
  const { fixed } = variable;
  if (!fixed) return true;
  return (
    variable.lower.every((bound) => isSubtype(bound, fixed)) && variable.upper.every((bound) => isSubtype(fixed, bound))
  );
}

/**
 * A type, or for a variable still being inferred the type its upper bounds require, as `V` of `getOrPut` has from the
 * map's type, so that the lambda `{ mutableListOf() }` infers its element type.
 */
export function determinedType(type: KType | undefined): KType | undefined {
  if (type?.kind !== 'variable') return type;
  const [upper, ...others] = type.variable.upper;
  if (!upper || hasOpenVariables(upper) || others.some((other) => !isSameType(other, upper))) return undefined;
  return type.definitelyNonNull ? nonNull(upper) : upper;
}

export function acceptsInferredUnit(unit: KType, type: KType | undefined): boolean {
  const expected = determinedType(type);
  return expected === undefined || isSubtype(unit, expected);
}

export function lambdaResultHint(type: KType | undefined): KType | undefined {
  if (type?.kind === 'variable' && type.variable.lower.length > 0) return type;
  return determinedType(type) ?? type;
}

export function commonGenericHint(result: KType, known: KType): KType | undefined {
  if (result.kind !== 'class' || known.kind !== 'class') return undefined;
  for (const type of [result, ...supertypesInOrder(result)]) {
    if (type.kind !== 'class' || !hasOpenVariables(type)) continue;
    const projection = asSuper(known, type.cls);
    if (projection) return projection;
  }
}

export function fillOpenTypeArguments(shape: KType, evidence: KType): KType | undefined {
  const partial = resolved(shape);
  if (!hasOpenVariables(partial)) return withDeterminedVariables(partial);
  if (partial.kind === 'variable') return evidence;
  const known = resolved(evidence);
  if (partial.kind !== 'class' || known.kind !== 'class') return undefined;
  for (const projection of [partial, ...supertypesInOrder(partial)]) {
    if (projection.kind !== 'class' || !hasOpenVariables(projection)) continue;
    const target = asSuper(known, projection.cls);
    if (!target) continue;
    return {
      ...projection,
      args: projection.args.map((argument, index) => fillOpenTypeArgument(argument, target.args[index])),
    };
  }
}

function fillOpenTypeArgument(argument: TypeArgument, hint: TypeArgument | undefined): TypeArgument {
  if (argument.variance === 'star' || !hasOpenVariables(argument.type)) return argument;
  if (!hint || hint.variance === 'star') return { variance: 'star' };
  const type = fillOpenTypeArguments(argument.type, hint.type);
  return type ? { ...argument, type } : { variance: 'star' };
}

/**
 * The expected type of a later branch of an `if`, `when`, or `?:` whose value is a call without arguments, such as
 * `emptyList()`: an earlier branch's generic type, which gives the call its type arguments, where it fits the expected
 * type of the whole. A call with arguments infers its own, so that `listOf("a")` still meets `listOf(1)` as a List<Any>.
 */
export function branchHint(earlier: KType, expected: KType | undefined, isBareCall: boolean): KType | undefined {
  const actual = resolved(earlier);
  const isHint = isBareCall && actual.kind === 'class' && actual.args.length > 0 && !hasOpenVariables(actual);
  if (!isHint || (expected && (hasOpenVariables(expected) || !isSubtype(actual, expected)))) return expected;
  // The earlier branch's type may still hold fixed variables, which the later call should see as their types.
  return withDeterminedVariables(actual);
}

/** A type with each variable that its upper bounds already determine replaced by the type they require. */
export function withDeterminedVariables(type: KType): KType {
  switch (type.kind) {
    case 'variable': {
      return determinedVariableType(type);
    }
    case 'class': {
      return {
        ...type,
        outer: type.outer && (withDeterminedVariables(type.outer) as ClassType),
        args: type.args.map((argument) =>
          argument.variance === 'star' ? argument : { ...argument, type: withDeterminedVariables(argument.type) }
        ),
      };
    }
    case 'function': {
      return {
        ...type,
        receiver: type.receiver && withDeterminedVariables(type.receiver),
        params: type.params.map(withDeterminedVariables),
        returnType: withDeterminedVariables(type.returnType),
      };
    }
    default: {
      return type;
    }
  }
}

function determinedVariableType(type: Extract<KType, { kind: 'variable' }>): KType {
  if (type.variable.fixed) return withDeterminedVariables(resolved(type));
  const determined = determinedType(type);
  if (!determined) return type;
  if (type.nullable || isNullable(determined)) return nullable(determined);
  return type.platform || isPlatform(determined) ? platform(determined) : determined;
}
