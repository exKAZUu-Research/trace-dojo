import type { Expression, ReferenceCall } from './ast';
import { type Eval, isBareCallExpression } from './compilerBase';
import { type Frame, MISSING } from './runtime';
import type { FunctionSymbol } from './symbols';
import {
  branchHint,
  commonSupertype,
  determinedType,
  isSameType,
  soleLowerBound,
  withDeterminedVariables,
} from './typeRelations';
import {
  hasOpenVariables,
  type KType,
  nonNull,
  nullable,
  platform,
  resolved,
  substitute,
  type Substitution,
  type VariableType,
} from './types';
import type { KObject, Value } from './values';

/** What the expected type of an argument needs of an attempt to call a candidate. */
interface ArgumentAttempt {
  candidate: { symbol: { params: { type: KType }[] } };
  substitution: Substitution;
  /** The arguments of each parameter, by their indexes among the call's arguments. */
  mapping: number[][];
}

/** The attempts of the first level of candidates where any takes the arguments, as members come before extensions. */
export function firstAttempts<C, A>(levels: C[][], start: (candidate: C) => A | undefined): A[] {
  for (const level of levels) {
    const attempts = level.flatMap((candidate) => start(candidate) ?? []);
    if (attempts.length > 0) return attempts;
  }
  return [];
}

/**
 * The type an argument is compiled against: that of the parameter which takes it in every attempt, when they agree on
 * it. A call without arguments, such as `emptyList()`, can use an earlier argument of the same vararg when the
 * parameter does not determine its type.
 */
export function expectedArgumentType(
  attempts: ArgumentAttempt[],
  compiledType: (index: number) => KType | undefined,
  index: number,
  argument: Expression,
  isOverloaded: boolean,
  useLowerHints: boolean
): KType | undefined {
  const hints = useLowerHints && argument.kind === 'call' ? argumentTypeHints(attempts, index) : undefined;
  const agreed = agreedParameterType(attempts, index, isOverloaded, hints);
  if (!isBareCallExpression(argument) || (agreed && !hasOpenVariables(agreed))) return agreed;
  const sibling = attempts
    .flatMap(
      (attempt) => attempt.mapping.find((indexes) => indexes.includes(index))?.filter((other) => other < index) ?? []
    )
    .map(compiledType)
    .findLast((compiled) => compiled !== undefined);
  return (sibling && branchHint(sibling, undefined, true)) ?? agreed;
}

export function siblingArguments(attempts: ArgumentAttempt[], index: number): number[] {
  const related = attempts.flatMap(({ candidate, mapping, substitution }) => {
    const position = mapping.findIndex((indexes) => indexes.includes(index));
    if (position === -1) return [];
    const type = resolved(substitute(candidate.symbol.params[position].type, substitution));
    return mapping.flatMap((indexes, other) => {
      if (position === other) return indexes;
      const sibling = resolved(substitute(candidate.symbol.params[other].type, substitution));
      return type.kind === 'variable' && sibling.kind === 'variable' && type.variable === sibling.variable
        ? indexes
        : [];
    });
  });
  return [...new Set(related)].filter((other) => other !== index);
}

/**
 * The type of the parameter that takes an argument in every attempt, when they agree on it, with the variables the
 * receiver and the expected type determine. Several candidates agree only on a type without inference variables, as
 * `add(E)` and `add(Int, E)` of a `MutableList<List<Int>>` do, and `listOf(T)` and `listOf(vararg T)` for `List<Long>`.
 */
function agreedParameterType(
  attempts: ArgumentAttempt[],
  argumentIndex: number,
  isOverloaded: boolean,
  hints?: (KType | undefined)[]
): KType | undefined {
  let agreed: KType | undefined;
  for (const [index, attempt] of attempts.entries()) {
    const paramIndex = attempt.mapping.findIndex((indexes) => indexes.includes(argumentIndex));
    const param = attempt.candidate.symbol.params[paramIndex];
    if (!param) return undefined;
    const type = hints?.[index] ?? withDeterminedVariables(substitute(param.type, attempt.substitution));
    if (isOverloaded && (hasOpenVariables(type) || (agreed && !isSameType(agreed, type)))) return undefined;
    agreed = type;
  }
  return agreed;
}

export function argumentTypeHints(
  attempts: ArgumentAttempt[],
  argumentIndex: number,
  joinLowerBounds = false
): (KType | undefined)[] {
  return attempts.map((attempt) => {
    const paramIndex = attempt.mapping.findIndex((indexes) => indexes.includes(argumentIndex));
    const parameter = attempt.candidate.symbol.params[paramIndex];
    if (!parameter) return;
    const inferred = hintSubstitution(attempt.substitution, joinLowerBounds);
    return withDeterminedVariables(substitute(parameter.type, inferred));
  });
}

export function hintSubstitution(substitution: Substitution, joinLowerBounds: boolean): Substitution {
  const inferred = new Map(substitution);
  for (const [param, type] of inferred) {
    const actual = resolved(type);
    // kotlinc fixes a variable to its lowest proper bound, so `T` of `words.maxWith(...)` takes the receiver's element
    // type rather than an upper bound, such as `String?`, that the expected result type gives.
    const lower = actual.kind === 'variable' && joinLowerBounds ? joinedLowerBound(actual) : undefined;
    const hint = actual.kind === 'variable' ? (lower ?? soleLowerBound(actual) ?? determinedType(actual)) : actual;
    if (hint) inferred.set(param, hint);
  }
  for (const [param, type] of inferred) {
    if (type.kind !== 'variable') continue;
    const bound = param.bounds
      .map((item) => resolved(substitute(item, inferred)))
      .find((item) => !hasOpenVariables(item));
    if (bound) inferred.set(param, bound);
  }
  return inferred;
}

function joinedLowerBound(type: VariableType): KType | undefined {
  const bounds = type.variable.lower.map(resolved).filter((bound) => !hasOpenVariables(bound));
  if (bounds.length === 0) return undefined;
  const common = commonSupertype(bounds);
  return type.definitelyNonNull
    ? nonNull(common)
    : type.nullable
      ? nullable(common)
      : type.platform
        ? platform(common)
        : common;
}

/** An argument's evaluation, by its index among the written arguments and the index of the parameter that takes it. */
export interface ArgumentEvaluation {
  index: number;
  paramIndex: number;
  expectedType: KType;
  eval: Eval;
  isSpread: boolean;
  preparedSpread?: true;
  referenceCall?: ReferenceCall;
}

/**
 * Evaluates the arguments in the order they are written into the values the parameters receive, collecting a vararg's
 * values into its array, while the values are held as temporaries for the garbage collector.
 */
// code-gauge-allow functionCognitiveComplexity -- Direct and spread arguments are evaluated and rooted in source order.
// code-gauge-allow functionNcss -- The argument loop and its GC roots share one invocation lifetime.
export function argumentEvaluator(
  symbol: FunctionSymbol,
  evaluations: ArgumentEvaluation[],
  packAfter: number | undefined,
  varargArrayFactory: (type: KType) => (frame: Frame, values: Value[], singleSpread: KObject | undefined) => KObject
): (frame: Frame) => Value[] {
  const paramCount = symbol.params.length;
  const varargIndex = symbol.params.findIndex((param) => param.isVararg);
  const varargArray = varargIndex === -1 ? undefined : varargArrayFactory(symbol.params[varargIndex].type);
  const varargArguments = evaluations.filter(({ paramIndex }) => paramIndex === varargIndex);
  const forwardsOneArray = varargArguments.length === 1 && varargArguments[0].isSpread;
  const entireArray = forwardsOneArray ? varargArguments[0] : undefined;
  return (frame) => {
    const values: Value[] = Array.from({ length: paramCount }, () => MISSING);
    let varargs: Value[] = [];
    const forwardsArray = entireArray?.preparedSpread || entireArray?.referenceCall?.forwardsVarargArray === true;
    let singleSpread: KObject | undefined;
    const { temporaries } = frame;
    const mark = temporaries.length;
    try {
      for (const { index, paramIndex, eval: evaluate, isSpread } of evaluations) {
        const value = evaluate(frame);
        temporaries.push(value);
        if (packAfter !== undefined && paramIndex === varargIndex) {
          varargs.push(value);
          if (index === packAfter)
            varargs = varargs.flatMap((item, position) =>
              varargArguments[position].isSpread ? ((item as KObject).items as Value[]) : [item]
            );
        } else if (isSpread) {
          const array = value as KObject;
          if (forwardsOneArray) singleSpread = array;
          if (forwardsArray) continue;
          for (const item of array.items as Value[]) {
            varargs.push(item);
            temporaries.push(item);
          }
        } else if (paramIndex === varargIndex) varargs.push(value);
        else values[paramIndex] = value;
      }
      if (varargArray)
        values[varargIndex] = forwardsArray && singleSpread ? singleSpread : varargArray(frame, varargs, singleSpread);
      return values;
    } finally {
      temporaries.length = mark;
    }
  };
}
