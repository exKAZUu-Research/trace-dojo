import { commonSupertype, isSubtype, withDeterminedVariables } from './typeRelations';
import { type ClassType, hasOpenVariables, type KType, resolved, type TypeArgument, withNullability } from './types';

export function siblingResultType(
  types: KType[],
  expected: KType | undefined,
  allowsFunction = false
): KType | undefined {
  const informative = types.filter((type) => resolved(type).kind !== 'nothing' && !hasOpenVariables(type));
  if (informative.length === 0) return undefined;
  const outer = expected && !hasOpenVariables(expected) ? expected : undefined;
  const type = withDeterminedVariables(commonSupertype(informative));
  return (type.kind === 'class' || (allowsFunction && type.kind === 'function')) && (!outer || isSubtype(type, outer))
    ? type
    : undefined;
}

export function needsSiblingHint(expected: KType | undefined): boolean {
  if (!expected || hasOpenVariables(expected)) return true;
  const type = resolved(expected);
  return type.kind !== 'class' || type.args.length === 0 || type.args.some(({ variance }) => variance === 'star');
}

type VariancePosition = 'in' | 'out';

interface AnonymousResultContext {
  any: ClassType;
  rejectMultipleParents: () => never;
}

export function approximateAnonymousResult(type: KType, any: ClassType, rejectMultipleParents: () => never): KType {
  return approximateAnonymousType(type, 'out', { any, rejectMultipleParents });
}

function approximateAnonymousType(type: KType, position: VariancePosition, context: AnonymousResultContext): KType {
  const actual = resolved(type);
  if (actual.kind === 'class') {
    const approximated = approximateAnonymousClass(actual, position, context);
    return approximated === actual ? type : approximated;
  }
  if (actual.kind !== 'function') return type;
  const input = reverseVariance(position);
  const receiver = actual.receiver && approximateAnonymousType(actual.receiver, input, context);
  const params = actual.params.map((param) => approximateAnonymousType(param, input, context));
  const returnType = approximateAnonymousType(actual.returnType, position, context);
  if (
    receiver === actual.receiver &&
    returnType === actual.returnType &&
    params.every((p, i) => p === actual.params[i])
  )
    return type;
  return { ...actual, receiver, params, returnType };
}

function approximateAnonymousClass(
  type: ClassType,
  position: VariancePosition,
  context: AnonymousResultContext
): ClassType {
  if (type.cls.isAnonymous && position === 'out') {
    const parents = type.cls.supertypes.filter((supertype) => supertype.cls !== context.any.cls);
    if (parents.length > 1) context.rejectMultipleParents();
    return withNullability(approximateAnonymousClass(parents[0] ?? context.any, position, context), type.nullable);
  }
  const args = type.args.map((argument, index) =>
    approximateAnonymousArgument(argument, type.cls.typeParameters[index]?.variance ?? 'inv', position, context)
  );
  const outer = type.outer && approximateAnonymousClass(type.outer, position, context);
  if (outer === type.outer && args.every((argument, index) => argument === type.args[index])) return type;
  return { ...type, args, outer };
}

function approximateAnonymousArgument(
  argument: TypeArgument,
  declared: 'in' | 'out' | 'inv',
  position: VariancePosition,
  context: AnonymousResultContext
): TypeArgument {
  if (argument.variance === 'star') return argument;
  const variance = argument.variance === 'inv' ? declared : argument.variance;
  const nested = variance === 'in' ? reverseVariance(position) : position;
  const approximated = approximateAnonymousType(argument.type, nested, context);
  return approximated === argument.type
    ? argument
    : { variance: variance === 'inv' ? position : argument.variance, type: approximated };
}

function reverseVariance(position: VariancePosition): VariancePosition {
  return position === 'out' ? 'in' : 'out';
}
