import type { Expr } from './ast';
import type { Checker } from './checker';
import { isIntegral, numericOperand } from './checkerOperators';
import { isPlaceExpr, requireMutablePlace } from './checkerPlaces';
import { normalize } from './infer';
import { compileError } from './items';
import {
  ambiguousOperator,
  BINARY_TRAITS,
  checkOperatorChoice,
  isOverloadable,
  isStringAddition,
  literalSelf,
  overloadedOperator,
  primitiveOperandHint,
  stringAddition,
} from './operatorImpls';
import { rejectReferenceCastWrite } from './referenceCasting';
import { resolve, shallow, type Type, typeToString, UNIT } from './types';

function overloadedCompound(
  c: Checker,
  expr: Extract<Expr, { kind: 'compoundAssign' }>,
  targetType: Type,
  valueType: Type
): void {
  const [trait, method] = BINARY_TRAITS[expr.op];
  const left = normalize(shallow(targetType));
  const self =
    left.kind === 'var' ? (literalSelf(c, left, `${trait}Assign`, valueType) ?? resolve(left, true)) : targetType;
  overloadedOperator(c, expr, `${trait}Assign`, `${method}_assign`, self, [valueType], expr.span, `${expr.op}=`);
}

export function checkCompoundAssign(c: Checker, expr: Extract<Expr, { kind: 'compoundAssign' }>): Type {
  const targetType = c.expr(expr.target, undefined);
  if (!isPlaceExpr(c, expr.target))
    compileError(expr.target.span, '代入の左辺には、変数やフィールドなどを書いてください。');
  const t = normalize(shallow(targetType));
  // A target not known yet (a closure's parameter) picks the operator once its type is known, as `a + b` does: even a
  // number on the right may go to a program's impl (`impl AddAssign<i64> for P`).
  const unknown = t.kind === 'var' && !t.v.literal;
  const early = unknown || isStringAddition(expr.op, t) ? c.expr(expr.value, undefined) : undefined;
  if (early) {
    c.deferredChecks.push(() => deferredCompound(c, expr, targetType, early));
  } else {
    const shift = expr.op === '<<' || expr.op === '>>';
    const hint =
      shift || isOverloadable(t)
        ? undefined
        : primitiveOperandHint(c, `${BINARY_TRAITS[expr.op][0]}Assign`, t, expr.value);
    const value = c.expr(expr.value, hint);
    checkKnownCompound(c, expr, targetType, value);
  }
  requireMutablePlace(c, expr.target, '書き換える');
  rejectReferenceCastWrite(c, expr.target, 'assign');
  return UNIT;
}

function checkKnownCompound(
  c: Checker,
  expr: Extract<Expr, { kind: 'compoundAssign' }>,
  target: Type,
  value: Type
): void {
  const right = numericOperand(value);
  if (ambiguousOperator(c, `${BINARY_TRAITS[expr.op][0]}Assign`, target, value)) {
    c.deferredChecks.push(() => deferredCompound(c, expr, target, value));
    return;
  }
  if (isOverloadable(target) || isOverloadable(right)) overloadedCompound(c, expr, target, value);
  else if (expr.op === '<<' || expr.op === '>>') {
    if (right.kind === 'var' && !right.v.literal) c.deferredChecks.push(() => deferredCompound(c, expr, target, value));
    else checkShiftCompound(expr, target, value);
  } else numericCompound(c, expr, target, value);
}

/** `a <<= b` and `a >>= b`: integers of any types on both sides. */
function checkShiftCompound(expr: Extract<Expr, { kind: 'compoundAssign' }>, target: Type, value: Type): void {
  if (!isIntegral(normalize(shallow(resolve(target)))) || !isIntegral(numericOperand(value)))
    compileError(expr.span, missingAssignTrait(expr, target));
}

/** `a += b` of a target known only once the program's types are: `String += &str`, an operator impl, a shift, or numbers. */
function deferredCompound(
  c: Checker,
  expr: Extract<Expr, { kind: 'compoundAssign' }>,
  target: Type,
  value: Type
): void {
  const known = normalize(shallow(resolve(target)));
  // A target still unknown when the body is checked has no operator to pick, as for `a + b` (E0283).
  if (known.kind === 'var' && !known.v.literal) {
    compileError(expr.span, `型が決まりません（${typeToString(resolve(target))} の型を書いてください）。`);
  }
  checkOperatorChoice(c, `${BINARY_TRAITS[expr.op][0]}Assign`, target, value, expr.span);
  if (isStringAddition(expr.op, known)) stringAddition(c, expr, known, value);
  else if (isOverloadable(known) || isOverloadable(numericOperand(value))) overloadedCompound(c, expr, target, value);
  else if (expr.op === '<<' || expr.op === '>>') checkShiftCompound(expr, target, value);
  else {
    numericCompound(c, expr, target, value);
    if (['&', '|', '^'].includes(expr.op) && normalize(shallow(resolve(target, true))).kind === 'float') {
      compileError(expr.span, missingAssignTrait(expr, target));
    }
  }
}

/** `a += b` on numbers and `bool`: both sides of one type, and bitwise operators for integers and `bool` only. */
function numericCompound(
  c: Checker,
  expr: Extract<Expr, { kind: 'compoundAssign' }>,
  targetType: Type,
  valueType: Type
): void {
  const t = normalize(shallow(targetType));
  const v = numericOperand(valueType);
  const numeric = t.kind === 'int' || t.kind === 'float' || t.kind === 'var';
  const bitwise = ['&', '|', '^'].includes(expr.op);
  const boolOp = t.kind === 'bool' && bitwise;
  if ((!numeric && !boolOp) || !c.unifier.tryUnify(t, v)) {
    if (t.kind === 'adt' || t.kind === 'param') {
      compileError(expr.span, missingAssignTrait(expr, targetType));
    }
    compileError(
      expr.span,
      `${typeToString(resolve(targetType))} に ${typeToString(resolve(valueType))} を ${expr.op}= で計算できません（型をそろえてください）。`
    );
  }
  if (bitwise) {
    c.deferredChecks.push(() => {
      if (normalize(shallow(resolve(targetType, true))).kind === 'float') {
        compileError(expr.span, missingAssignTrait(expr, targetType));
      }
    });
  }
}

/** E0368: the target's type has no `<Op>Assign` for the operator. */
function missingAssignTrait(expr: Extract<Expr, { kind: 'compoundAssign' }>, target: Type): string {
  const trait = `${BINARY_TRAITS[expr.op]?.[0] ?? ''}Assign`;
  return `${typeToString(resolve(target))} に演算子 ${expr.op}= は使えません（${trait} が実装されていません）。`;
}
