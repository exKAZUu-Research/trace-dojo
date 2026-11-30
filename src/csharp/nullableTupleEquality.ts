import type { BoundExpression, BoundLValue } from './bound';
import type { BindContext } from './convertBinder';
import type { ExpressionBinder } from './expressionBinder';
import { LocalSymbol, nullableUnderlying, type Type } from './types';

/** Whether a type is a nullable tuple, `(int, int)?`. */
export function isNullableTuple(type: Type): boolean {
  const underlying = nullableUnderlying(type);
  return underlying?.kind === 'named' && underlying.symbol.special === 'valueTuple';
}

/** `==` or `!=` of tuples, lifted when either is nullable. */
export function bindTupleEqualityOperator(
  binder: ExpressionBinder,
  operator: '==' | '!=',
  left: BoundExpression,
  right: BoundExpression,
  row: number,
  context: BindContext
): BoundExpression {
  return isNullableTuple(left.type) || isNullableTuple(right.type)
    ? bindNullableTupleEquality(binder, operator, left, right, row, context)
    : binder.bindTupleEquality(operator, left, right, row, context);
}

/**
 * `==` or `!=` of tuples of which one or both are nullable (C# spec §12.12.11): each operand is evaluated once; when
 * both have a value, their elements compare as tuples do; otherwise two nulls are equal and a null and a value are not.
 */
function bindNullableTupleEquality(
  binder: ExpressionBinder,
  operator: '==' | '!=',
  left: BoundExpression,
  right: BoundExpression,
  row: number,
  context: BindContext
): BoundExpression {
  const locals: LocalSymbol[] = [];
  const sideEffects: BoundExpression[] = [];
  const operandOf = (value: BoundExpression): { value: BoundExpression; hasValue: BoundExpression | undefined } => {
    if (!isNullableTuple(value.type)) return { value, hasValue: undefined };
    const local = new LocalSymbol('\0tuple', value.type, row, 0);
    local.isHidden = true;
    context.fn.addLocal(local);
    locals.push(local);
    const temporary: BoundExpression = { kind: 'local', local, type: value.type, row };
    sideEffects.push({ kind: 'assign', target: temporary as BoundLValue, value, type: value.type, row });
    const nullValue: BoundExpression = { kind: 'constant', value: undefined, type: { kind: 'null' }, row };
    return {
      value: binder.convert(temporary, nullableUnderlying(value.type) as Type, row, 'explicit'),
      hasValue: binder.bindBinary('!=', temporary, nullValue, row),
    };
  };
  const a = operandOf(left);
  const b = operandOf(right);
  const both = [a.hasValue, b.hasValue].filter((test) => test !== undefined);
  const hasBoth: BoundExpression =
    both.length === 2
      ? { kind: 'logical', operator: '&&', left: both[0], right: both[1], type: binder.boolType, row }
      : both[0];
  // With one operand nullable, its null is unequal to the other's value; with both, their nulls compare as bools do.
  const whenNull: BoundExpression =
    both.length === 2
      ? binder.bindBinary(operator, both[0], both[1], row)
      : { kind: 'constant', value: operator === '!=', type: binder.boolType, row };
  return {
    kind: 'sequence',
    locals,
    sideEffects,
    value: {
      kind: 'conditional',
      condition: hasBoth,
      whenTrue: binder.bindTupleEquality(operator, a.value, b.value, row, context),
      whenFalse: whenNull,
      type: binder.boolType,
      row,
    },
    type: binder.boolType,
    row,
  };
}
