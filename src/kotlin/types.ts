import type {
  ClassSymbol,
  DeclarationAnnotationEffects,
  FunctionSymbol,
  MemberSymbol,
  TypeParameterSymbol,
  Visibility,
} from './symbols';

/** A Kotlin type as the compiler checks it. JVM array component classes survive erasure. */
export type KType = ClassType | ParameterType | FunctionType | NothingType | VariableType;

export interface ClassType {
  kind: 'class';
  cls: ClassSymbol;
  args: TypeArgument[];
  nullable: boolean;
  platform?: true;
  outer?: ClassType;
  commonContract?: CommonClassContract;
  isJvmView?: true;
}

export interface CommonClassContract {
  name: string;
  visibility: Visibility;
  annotations?: DeclarationAnnotationEffects;
  annotationOrigin?: ClassSymbol['annotationOrigin'];
  supertypes: ClassType[] | undefined;
  members: Map<string, MemberSymbol[]>;
  constructors: FunctionSymbol[];
  nested: Map<string, CommonClassContract>;
  enumEntries: Map<string, DeclarationAnnotationEffects | undefined>;
  isFunInterface: boolean;
  isInheritable: boolean;
}

export interface ParameterType {
  kind: 'param';
  param: TypeParameterSymbol;
  nullable: boolean;
  platform?: true;
  allowsUnsafeVariance?: true;
  /** Whether the type is `T & Any`, which no `null` is of, whatever `T` is. */
  definitelyNonNull?: boolean;
}

export interface FunctionType {
  kind: 'function';
  receiver: KType | undefined;
  params: KType[];
  returnType: KType;
  nullable: boolean;
  platform?: true;
  /** Whether the type is `suspend () -> R`, whose values only coroutines and suspend functions call. */
  isSuspend?: boolean;
  reflectiveInterface?: ClassSymbol;
  hasImmediateProjections?: true;
}

/** `Nothing`, whose nullable form `Nothing?` is the type of `null`. */
export interface NothingType {
  kind: 'nothing';
  nullable: boolean;
}

/** A type variable of a generic call that inference has not yet fixed. */
export interface VariableType {
  kind: 'variable';
  variable: InferenceVariable;
  nullable: boolean;
  platform?: true;
  definitelyNonNull?: boolean;
}

export interface InferenceVariable {
  param: TypeParameterSymbol;
  /** Types the variable must be a supertype of. */
  lower: KType[];
  /** Types the variable must be a subtype of. */
  upper: KType[];
  fixed: KType | undefined;
}

export type TypeArgument = { variance: 'inv' | 'out' | 'in'; type: KType } | { variance: 'star' };

export const NOTHING: NothingType = { kind: 'nothing', nullable: false };
export const NULL_TYPE: NothingType = { kind: 'nothing', nullable: true };

export function withTemporaryInference<T>(variables: Iterable<InferenceVariable>, check: () => T): T {
  const saved = Array.from(variables, (variable) => ({
    variable,
    lower: [...variable.lower],
    upper: [...variable.upper],
    fixed: variable.fixed,
  }));
  try {
    return check();
  } finally {
    for (const { variable, lower, upper, fixed } of saved) Object.assign(variable, { lower, upper, fixed });
  }
}

export function classType(cls: ClassSymbol, args: KType[] = [], nullable = false): ClassType {
  return { kind: 'class', cls, args: args.map((type) => ({ variance: 'inv', type })), nullable };
}

export function withNullability<T extends KType>(type: T, nullable: boolean): T {
  if ((type.kind === 'param' || type.kind === 'variable') && nullable && type.definitelyNonNull)
    return { ...type, nullable, platform: undefined, definitelyNonNull: undefined };
  if (type.nullable === nullable && !(type.kind !== 'nothing' && type.platform)) return type;
  return type.kind === 'nothing' ? { ...type, nullable } : { ...type, nullable, platform: undefined };
}

export function nullable(type: KType): KType {
  return withNullability(type, true);
}

export function platform<T extends KType>(type: T): T {
  if (type.kind === 'nothing' || type.nullable) return type;
  if ((type.kind === 'param' || type.kind === 'variable') && type.definitelyNonNull)
    return { ...type, nullable: false, definitelyNonNull: undefined, platform: true };
  if (type.platform) return type;
  return { ...type, platform: true };
}

export function nonNull(type: KType): KType {
  if (type.kind === 'variable' && type.variable.fixed) return nonNull(type.variable.fixed);
  // A type parameter that may stand for a nullable type is `T & Any` once a value of it is known not to be null.
  if (type.kind === 'param' && !type.definitelyNonNull && isNullable({ ...type, nullable: false, platform: undefined }))
    return { ...type, nullable: false, platform: undefined, definitelyNonNull: true };
  return withNullability(type, false);
}

/** Whether a value of the type is strictly nullable (cannot fill a non-null type without a check). */
export function isNullable(type: KType): boolean {
  if (type.nullable) return true;
  if (type.kind === 'param')
    return (
      !type.definitelyNonNull &&
      !type.platform &&
      (type.param.bounds.length === 0 || type.param.bounds.every(isNullable))
    );
  if (type.kind === 'variable' && type.variable.fixed) return isNullable(resolved(type));
  return false;
}

/** Whether the type has Java platform nullability (`T!`), usable as either `T` or `T?`. */
export function isPlatform(type: KType): boolean {
  const actual = resolved(type);
  return actual.kind !== 'nothing' && !actual.nullable && actual.platform === true;
}

/** Whether a value of the type may hold `null` at run time (strictly nullable or platform). */
export function mayBeNull(type: KType): boolean {
  return isNullable(type) || isPlatform(type);
}

/** Whether the type is `Nothing` itself, the type of expressions that never complete. */
export function isNothing(type: KType): boolean {
  return type.kind === 'nothing' && !type.nullable;
}

export function isNonNullClass(type: KType | undefined, cls: ClassSymbol): boolean {
  const actual = type && resolved(type);
  return actual?.kind === 'class' && actual.cls === cls && !actual.nullable && !actual.platform;
}

/** The argument types of a class type, with a star projection read as its bound. */
export function argumentTypes(type: ClassType, starBound: () => KType): KType[] {
  return type.args.map((argument) => (argument.variance === 'star' ? starBound() : argument.type));
}

export type Substitution = ReadonlyMap<TypeParameterSymbol, KType>;

/** Replaces the type parameters a substitution maps, keeping the nullability the use adds. */
export function substitute(type: KType, substitution: Substitution): KType {
  if (substitution.size === 0) return type;
  switch (type.kind) {
    case 'param': {
      return substituteParameter(type, substitution);
    }
    case 'class': {
      return mapClassArguments(type, (argument) => substitute(argument, substitution));
    }
    case 'function': {
      return {
        ...type,
        receiver: type.receiver ? substitute(type.receiver, substitution) : undefined,
        params: type.params.map((param) => substitute(param, substitution)),
        returnType: substitute(type.returnType, substitution),
      };
    }
    default: {
      return type;
    }
  }
}

function substituteParameter(type: ParameterType, substitution: Substitution): KType {
  const replacement = substitution.get(type.param);
  if (!replacement) return type;
  if (type.definitelyNonNull)
    return replacement.kind === 'variable' && !replacement.variable.fixed
      ? { ...replacement, nullable: false, platform: undefined, definitelyNonNull: true }
      : nonNull(replacement);
  if (type.nullable) return nullable(replacement);
  return type.platform ? platform(replacement) : replacement;
}

/** Follows fixed inference variables to the types they stand for. */
export function resolved(type: KType): KType {
  switch (type.kind) {
    case 'variable': {
      const { fixed } = type.variable;
      if (!fixed) return type;
      const inner = resolved(fixed);
      if (type.definitelyNonNull) return nonNull(inner);
      if (type.nullable) return nullable(inner);
      return type.platform ? platform(inner) : inner;
    }
    case 'class': {
      return mapClassArguments(type, resolved);
    }
    case 'function': {
      return mapFunctionTypes(type, resolved);
    }
    default: {
      return type;
    }
  }
}

function mapClassArguments(type: ClassType, map: (argument: KType) => KType): ClassType {
  if (type.args.length === 0 && !type.outer) return type;
  const outer = type.outer && (map(type.outer) as ClassType);
  const args = type.args.map((argument) => {
    if (argument.variance === 'star') return argument;
    const updated = map(argument.type);
    return updated === argument.type ? argument : { ...argument, type: updated };
  });
  const sameArgs = args.every((argument, index) => argument === type.args[index]);
  return sameArgs && outer === type.outer ? type : { ...type, outer, args: sameArgs ? type.args : args };
}

export function physicalType(type: KType): KType {
  if (type.kind === 'class') {
    const actual = mapClassArguments(type, physicalType);
    if (actual.cls.isCommonSource && !actual.isJvmView)
      return { ...actual, commonContract: undefined, isJvmView: true };
    return actual.commonContract ? { ...actual, commonContract: undefined } : actual;
  }
  return type.kind === 'function' ? mapFunctionTypes(type, physicalType) : type;
}

function mapFunctionTypes(type: FunctionType, map: (part: KType) => KType): FunctionType {
  const receiver = type.receiver && map(type.receiver);
  const params = type.params.map(map);
  const returnType = map(type.returnType);
  if (
    receiver === type.receiver &&
    returnType === type.returnType &&
    params.every((param, i) => param === type.params[i])
  )
    return type;
  return { ...type, receiver, params, returnType };
}

/** Whether a type mentions an inference variable that is not fixed yet. */
export function hasOpenVariables(type: KType): boolean {
  return mentionsVariable(type, (variable) => variable.fixed === undefined);
}

export function childTypes(type: KType): KType[] {
  if (type.kind === 'class') {
    const args = type.args.flatMap((arg) => (arg.variance === 'star' ? [] : [arg.type]));
    return type.outer ? [type.outer, ...args] : args;
  }
  if (type.kind === 'function') {
    const parts = [...type.params, type.returnType];
    return type.receiver ? [type.receiver, ...parts] : parts;
  }
  return [];
}

/** Whether a type mentions an inference variable that `test` accepts, looking through fixed variables to their types. */
export function mentionsVariable(type: KType, test: (variable: InferenceVariable) => boolean): boolean {
  switch (type.kind) {
    case 'variable': {
      return test(type.variable) || (type.variable.fixed !== undefined && mentionsVariable(type.variable.fixed, test));
    }
    case 'class': {
      return (
        (type.outer !== undefined && mentionsVariable(type.outer, test)) ||
        type.args.some((argument) => argument.variance !== 'star' && mentionsVariable(argument.type, test))
      );
    }
    case 'function': {
      return (
        (type.receiver !== undefined && mentionsVariable(type.receiver, test)) ||
        type.params.some((param) => mentionsVariable(param, test)) ||
        mentionsVariable(type.returnType, test)
      );
    }
    default: {
      return false;
    }
  }
}

/** Writes a type as Kotlin's compiler does in its messages. */
// code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
export function typeToString(type: KType): string {
  const suffix = type.nullable ? '?' : type.kind !== 'nothing' && type.platform ? '!' : '';
  switch (type.kind) {
    case 'class': {
      const args =
        type.args.length === 0
          ? ''
          : `<${type.args
              .map((argument) => {
                if (argument.variance === 'star') return '*';
                const variance = argument.variance === 'inv' ? '' : `${argument.variance} `;
                return `${variance}${typeToString(argument.type)}`;
              })
              .join(', ')}>`;
      const outer = type.outer ? `${typeToString(type.outer)}.` : '';
      return `${outer}${type.commonContract?.name ?? type.cls.name}${args}${suffix}`;
    }
    case 'param': {
      return type.definitelyNonNull ? `${type.param.name} & Any` : `${type.param.name}${suffix}`;
    }
    case 'function': {
      const receiver = type.receiver ? `${typeToString(type.receiver)}.` : '';
      const text = `${type.isSuspend ? 'suspend ' : ''}${receiver}(${type.params.map(typeToString).join(', ')}) -> ${typeToString(type.returnType)}`;
      return suffix ? `(${text})${suffix}` : text;
    }
    case 'nothing': {
      return `Nothing${suffix}`;
    }
    case 'variable': {
      return type.variable.fixed
        ? typeToString(withNullabilityOf(type.variable.fixed, type.nullable, type.platform))
        : `${type.variable.param.name}${suffix}`;
    }
  }
}

function withNullabilityOf(type: KType, addsNullable: boolean, addsPlatform?: true): KType {
  if (addsNullable) return nullable(type);
  return addsPlatform ? platform(type) : type;
}
