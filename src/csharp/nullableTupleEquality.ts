import type { BoundExpression, BoundLValue } from './bound';
import type { BindContext } from './convertBinder';
import {
  type ExpressionBinder,
  isTupleEqualityOperand,
  type TupleEqualityElement,
  type TupleEqualityOperand,
} from './expressionBinder';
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
  left: TupleEqualityElement,
  right: TupleEqualityElement,
  row: number,
  context: BindContext
): BoundExpression {
  return isNullableElement(left) || isNullableElement(right)
    ? bindNullableTupleEquality(binder, operator, left, right, row, context)
    : binder.bindTupleEquality(operator, left, right, row, context);
}

/**
 * `==` or `!=` of tuples of which one or both are nullable (C# spec §12.12.11): each operand is evaluated once, in
 * order, whatever the other's value; when both have a value, their elements compare as tuples do; otherwise two nulls
 * are equal and a null and a value are not.
 */
function bindNullableTupleEquality(
  binder: ExpressionBinder,
  operator: '==' | '!=',
  left: TupleEqualityElement,
  right: TupleEqualityElement,
  row: number,
  context: BindContext
): BoundExpression {
  const locals: LocalSymbol[] = [];
  const sideEffects: BoundExpression[] = [];
  // A nullable operand's elements are evaluated only once it has a value; the other's before either is tested.
  const operandOf = (
    value: TupleEqualityElement
  ): { operand: TupleEqualityOperand; hasValue: BoundExpression | undefined } => {
    if (!isNullableElement(value)) {
      const operand = binder.tupleEqualityOperand(value, row, context);
      locals.push(...operand.locals);
      sideEffects.push(...operand.sideEffects);
      return { operand: { elements: operand.elements, locals: [], sideEffects: [] }, hasValue: undefined };
    }
    const local = new LocalSymbol('\0tuple', value.type, row, 0);
    local.isHidden = true;
    context.fn.addLocal(local);
    locals.push(local);
    const temporary: BoundExpression = { kind: 'local', local, type: value.type, row };
    sideEffects.push({ kind: 'assign', target: temporary as BoundLValue, value, type: value.type, row });
    const nullValue: BoundExpression = { kind: 'constant', value: undefined, type: { kind: 'null' }, row };
    const underlying = binder.convert(temporary, nullableUnderlying(value.type) as Type, row, 'explicit');
    return {
      operand: binder.tupleEqualityOperand(underlying, row, context),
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
      whenTrue: binder.compareTupleOperands(operator, a.operand, b.operand, row, context),
      whenFalse: whenNull,
      type: binder.boolType,
      row,
    },
    type: binder.boolType,
    row,
  };
}

function isNullableElement(element: TupleEqualityElement): element is BoundExpression {
  return !isTupleEqualityOperand(element) && isNullableTuple(element.type);
}
