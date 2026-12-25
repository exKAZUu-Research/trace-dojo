import type { Argument, Expression, Position } from './ast';
import type { BoundExpression } from './bound';
import type { ArgumentInfo } from './callBinder';
import type { BindContext } from './convertBinder';
import type { MemberBinder } from './memberBinder';
import {
  isSpecial,
  LocalSymbol,
  type MethodSymbol,
  type NamedType,
  namedType,
  type ParameterSymbol,
  type Type,
} from './types';

type FromEnd = Extract<Expression, { kind: 'fromEnd' }>;
type Range = Extract<Expression, { kind: 'range' }>;

const INDEX = 'System.Index';
const RANGE = 'System.Range';

export function isIndexType(type: Type): boolean {
  return type.kind === 'named' && type.symbol.fullName === INDEX;
}

export function isRangeType(type: Type): boolean {
  return type.kind === 'named' && type.symbol.fullName === RANGE;
}

/** `^n` as a value, a `System.Index`, which must not be negative. */
export function bindFromEnd(binder: MemberBinder, node: FromEnd, context: BindContext): BoundExpression {
  return libraryCall(binder, INDEX, 'FromEnd', [bindInt(binder, node.operand, context)], node);
}

/** `a..b` as a value, a `System.Range`, whose missing ends are the start and the end of what it slices. */
export function bindRange(binder: MemberBinder, node: Range, context: BindContext): BoundExpression {
  const end = (expression: Expression): BoundExpression =>
    binder.convert(binder.bindValue(expression, context), libraryTypeOf(binder, INDEX), expression);
  const start = node.start && end(node.start);
  const stop = node.end && end(node.end);
  if (start && stop) return libraryCall(binder, RANGE, 'Create', [start, stop], node);
  if (start) return libraryCall(binder, RANGE, 'StartAt', [start], node);
  if (stop) return libraryCall(binder, RANGE, 'EndAt', [stop], node);
  return libraryCall(binder, RANGE, 'CreateAll', [], node);
}

/**
 * An index into an array or an indexer. `a[^n]` reads at `a.Length - n` without the check that a `System.Index` makes
 * of `n`, so a negative `n` fails as an index past the end.
 */
export function bindIndexValue(binder: MemberBinder, node: Expression, context: BindContext): BoundExpression {
  if (node.kind !== 'fromEnd') return binder.bindValue(node, context);
  return libraryCall(binder, INDEX, 'FromEndUnchecked', [bindInt(binder, node.operand, context)], node);
}

/** `array[range]`, a new array of the elements in the range. */
export function sliceArray(
  binder: MemberBinder,
  array: BoundExpression,
  range: BoundExpression,
  position: Position
): BoundExpression {
  const element = (array.type as Extract<Type, { kind: 'array' }>).element;
  const call = libraryCall(binder, RANGE, 'SliceArray', [array, range], position);
  return { ...call, typeArgs: [element], type: array.type } as BoundExpression;
}

/** `target[^n]` or `target[a..b]` as written, placed by the target's length; undefined for any other access. */
export function bindWrittenAccess(
  binder: MemberBinder,
  target: BoundExpression,
  argNodes: Argument[],
  position: Position,
  context: BindContext
): BoundExpression | undefined {
  const [{ name, value }] = argNodes;
  if (argNodes.length !== 1 || name || (value.kind !== 'fromEnd' && value.kind !== 'range')) return undefined;
  return bindImplicitAccess(binder, target, value, position, context);
}

/** `target[index]` or `target[range]` of an `Index` or `Range` value, as {@link bindWrittenAccess} of a written one. */
export function bindValueAccess(
  binder: MemberBinder,
  target: BoundExpression,
  args: ArgumentInfo[],
  position: Position,
  context: BindContext
): BoundExpression | undefined {
  const [{ expression }] = args;
  if (args.length !== 1 || !(isIndexType(expression.type) || isRangeType(expression.type))) return undefined;
  return bindImplicitAccess(binder, target, expression, position, context);
}

/**
 * `target[index]` or `target[range]` where the target's type has no indexer that takes the `Index` or `Range` itself
 * (C# spec §11.2.7.4): its `Length` or `Count` places the index for its `int` indexer, or the range for its
 * `Slice(int, int)`, or `Substring` of a string. The index or range is one as written, or a bound value of the type;
 * undefined where the type lacks the members, which leaves the access to its own indexers.
 */
function bindImplicitAccess(
  binder: MemberBinder,
  target: BoundExpression,
  index: FromEnd | Range | BoundExpression,
  position: Position,
  context: BindContext
): BoundExpression | undefined {
  const isRange = index.kind === 'range' || ('type' in index && isRangeType(index.type));
  const { typeContext } = context.fn;
  const indexers = binder.lookupIndexers(target.type, typeContext).map(({ property }) => property.parameters);
  if (indexers.some((parameters) => parameters.some(({ type }) => (isRange ? isRangeType : isIndexType)(type))))
    return undefined;
  const isPlaced = isRange
    ? canSlice(binder, target.type, context)
    : indexers.some((parameters) => areInts(parameters, 1));
  const countName = ['Length', 'Count'].find((name) => {
    const { found } = binder.lookupMember(target.type, name, typeContext);
    return found?.kind === 'property' && isSpecial(found.property.type, 'int');
  });
  if (!isPlaced || !countName) return undefined;
  if (index.kind === 'fromEnd')
    return bindIndexed(binder, target, bindIndexValue(binder, index, context), countName, position, context);
  return isRange
    ? bindSlice(binder, target, index, countName, position, context)
    : bindIndexed(binder, target, index as BoundExpression, countName, position, context);
}

function canSlice(binder: MemberBinder, type: Type, context: BindContext): boolean {
  if (isSpecial(type, 'string')) return true;
  const { found } = binder.lookupMember(type, 'Slice', context.fn.typeContext);
  return found?.kind === 'methods' && found.candidates.some(({ method }) => areInts(method.parameters, 2));
}

function areInts(parameters: ParameterSymbol[], count: number): boolean {
  return parameters.length === count && parameters.every(({ type }) => isSpecial(type, 'int'));
}

/** The target's `int` indexer at an `Index`, which the evaluator places by the target's length. */
function bindIndexed(
  binder: MemberBinder,
  target: BoundExpression,
  index: BoundExpression,
  countName: string,
  position: Position,
  context: BindContext
): BoundExpression {
  const { row } = position;
  const offset: BoundExpression = { kind: 'default', type: intTypeOf(binder), row };
  const access = binder.bindIndexer(target, [plainArgument(offset)], position, context);
  if (access.kind !== 'property') return access;
  const receiver: BoundExpression = { kind: 'compoundOperand', type: target.type, row };
  const length = memberValue(binder, receiver, countName, position, context);
  return { ...access, args: [index], indexLength: length };
}

/** The target's `Slice(start, length)`, or a string's `Substring`, of a written range or of a `Range` value. */
function bindSlice(
  binder: MemberBinder,
  target: BoundExpression,
  range: Range | BoundExpression,
  countName: string,
  position: Position,
  context: BindContext
): BoundExpression | undefined {
  const { row } = position;
  const sideEffects: BoundExpression[] = [];
  const locals: LocalSymbol[] = [];
  const hold = (name: string, value: BoundExpression): BoundExpression => {
    const local = new LocalSymbol(`\0${name}`, value.type, row, position.column);
    local.isHidden = true;
    context.fn.addLocal(local);
    locals.push(local);
    const read = { kind: 'local', local, type: value.type, row } as const;
    sideEffects.push({ kind: 'assign', target: read, value, type: value.type, row });
    return read;
  };
  const sliced = hold('sliced', target);
  const method = isSpecial(target.type, 'string') ? 'Substring' : 'Slice';
  const group = binder.bindInstanceMember(sliced, method, undefined, position, context, true);
  if (group.kind !== 'methodGroup') return undefined;
  const length = memberValue(binder, sliced, countName, position, context);
  const place = (end: Expression): BoundExpression => bindPlace(binder, end, length, context);
  let start: BoundExpression;
  let stop: BoundExpression;
  if (range.kind === 'range') {
    const zero: BoundExpression = { kind: 'constant', value: 0, type: intTypeOf(binder), row };
    start = hold('start', range.start ? place(range.start) : zero);
    stop = hold('end', range.end ? place(range.end) : length);
  } else {
    const held = hold('range', range);
    start = hold('start', offsetOf(binder, memberValue(binder, held, 'Start', position, context), length));
    stop = hold('end', offsetOf(binder, memberValue(binder, held, 'End', position, context), length));
  }
  const args = [start, minus(binder, stop, start, row)].map((expression) => plainArgument(expression));
  const value = binder.invokeMethodGroup(group, args, position, context);
  return { kind: 'sequence', locals, sideEffects, value, type: value.type, row };
}

/** A written end as an offset, which reads `^n` as `length - n` and an int as it is, without making an `Index`. */
function bindPlace(
  binder: MemberBinder,
  end: Expression,
  length: BoundExpression,
  context: BindContext
): BoundExpression {
  if (end.kind === 'fromEnd') return minus(binder, length, bindInt(binder, end.operand, context), end.row);
  const value = binder.bindValue(end, context);
  return isIndexType(value.type) ? offsetOf(binder, value, length) : binder.convert(value, intTypeOf(binder), end);
}

function offsetOf(binder: MemberBinder, index: BoundExpression, length: BoundExpression): BoundExpression {
  return libraryCall(binder, INDEX, 'GetOffset', [length], index, index);
}

function plainArgument(expression: BoundExpression): ArgumentInfo {
  return {
    expression,
    name: undefined,
    refKind: undefined,
    row: expression.row,
    target: undefined,
  };
}

function memberValue(
  binder: MemberBinder,
  receiver: BoundExpression,
  name: string,
  position: Position,
  context: BindContext
): BoundExpression {
  return binder.toValue(binder.bindInstanceMember(receiver, name, undefined, position, context), position);
}

function minus(binder: MemberBinder, left: BoundExpression, right: BoundExpression, row: number): BoundExpression {
  return {
    kind: 'binary',
    operator: '-',
    left,
    right,
    operandKind: 'int',
    isLifted: false,
    isChecked: false,
    type: intTypeOf(binder),
    row,
  };
}

function bindInt(binder: MemberBinder, node: Expression, context: BindContext): BoundExpression {
  return binder.convert(binder.bindValue(node, context), intTypeOf(binder), node);
}

function intTypeOf(binder: MemberBinder): NamedType {
  return libraryTypeOf(binder, 'System.Int32');
}

function libraryTypeOf(binder: MemberBinder, fullName: string): NamedType {
  return namedType(binder.library.typeNamed(fullName));
}

/** A call of a library type's one method of the name, which overload resolution need not find. */
function libraryCall(
  binder: MemberBinder,
  typeName: string,
  name: string,
  args: BoundExpression[],
  { row }: Pick<Position, 'row'>,
  receiver?: BoundExpression
): BoundExpression {
  const owner = libraryTypeOf(binder, typeName);
  const method = owner.symbol.methods.find((candidate) => candidate.name === name) as MethodSymbol;
  return {
    kind: 'call',
    method,
    receiver,
    args,
    typeArgs: [],
    owner,
    isVirtual: false,
    type: method.returnType,
    row,
  };
}
