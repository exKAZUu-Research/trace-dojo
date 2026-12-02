import { ExecutionLimitError, LIMITS } from '../interpreter/limits';
import { boundAssocType, projectionOf } from './assocTypes';
import type { Expr, Span } from './ast';
import type { Checker } from './checker';
import { deepNormalize, normalize } from './infer';
import { compileError } from './items';
import {
  allSupertraits,
  F32,
  F64,
  freshVar,
  hasVars,
  INT_NAMES,
  intType,
  REF_STR,
  resolve,
  sameTraitInputs,
  sameType,
  shallow,
  type TraitRef,
  type Type,
  typeToString,
  UNIT,
} from './types';

export const BINARY_TRAITS: Record<string, [string, string]> = {
  '+': ['Add', 'add'],
  '-': ['Sub', 'sub'],
  '*': ['Mul', 'mul'],
  '/': ['Div', 'div'],
  '%': ['Rem', 'rem'],
  '&': ['BitAnd', 'bitand'],
  '|': ['BitOr', 'bitor'],
  '^': ['BitXor', 'bitxor'],
  '<<': ['Shl', 'shl'],
  '>>': ['Shr', 'shr'],
};

export function ambiguousOperator(c: Checker, traitName: string, left: Type, right: Type): boolean {
  if (!hasVars(left) && !hasVars(right)) return false;
  const trait = c.program.traitDef(traitName);
  let found = primitiveCandidate(traitName, left, right);
  for (const impl of c.program.impls) {
    if (impl.trait?.trait !== trait) continue;
    c.program.budget.spend();
    const snapshot = c.unifier.snapshot();
    const matches = c.solver.matchImpl(impl, left, [right]);
    c.unifier.rollback(snapshot);
    if (!matches) continue;
    if (found) return true;
    found = true;
  }
  return false;
}

function primitiveCandidate(trait: string, left: Type, right: Type): boolean {
  const lhs = sharedOperand(left);
  const rhs = sharedOperand(right);
  if (rhs.kind !== 'var' || rhs.v.literal) return false;
  const kind = lhs.kind === 'var' ? lhs.v.literal : lhs.kind;
  if (kind === 'bool') return trait.startsWith('Bit');
  if (kind === 'float') return !trait.startsWith('Bit') && !trait.startsWith('Sh');
  return kind === 'int';
}

function sharedOperand(type: Type): Type {
  const t = normalize(shallow(type));
  return t.kind === 'ref' && !t.mutable ? normalize(shallow(t.target)) : t;
}

export function primitiveOperandHint(c: Checker, trait: string, left: Type, rhs: Expr): Type | undefined {
  const hint = sharedOperand(left);
  if (rhs.kind === 'int' || rhs.kind === 'float' || rhs.kind === 'path') return hint;
  return ambiguousOperator(c, trait, left, freshVar()) ? undefined : hint;
}

export function checkOperatorChoice(c: Checker, trait: string, left: Type, right: Type, span: Span): void {
  if (!ambiguousOperator(c, trait, left, right)) return;
  resolve(left, true);
  resolve(right, true);
  if (ambiguousOperator(c, trait, left, right))
    compileError(span, '演算子の実装を決められません（オペランドの型を書いてください）（E0283）。');
}

export function isStringAddition(op: string, left: Type): boolean {
  const type = normalize(shallow(left));
  return op === '+' && type.kind === 'adt' && type.def.builtin === 'String';
}

export function stringAddition(
  c: Checker,
  expr: Extract<Expr, { kind: 'binary' | 'compoundAssign' }>,
  left: Type,
  right: Type
): Type {
  const assign = expr.kind === 'compoundAssign';
  const trait = assign ? 'AddAssign' : 'Add';
  const ref = { trait: c.program.traitDef(trait), args: [right] };
  if (isOverloadable(right) && c.solver.implements(left, ref) !== 'no') {
    const method = assign ? 'add_assign' : 'add';
    return overloadedOperator(c, expr, trait, method, left, [right], expr.span, assign ? '+=' : '+');
  }
  c.coerce(assign ? expr.value : expr.right, right, REF_STR);
  return assign ? UNIT : left;
}

/** Whether an operand's type is one whose operators an impl of an operator trait gives, not the language. */
export function isOverloadable(type: Type): boolean {
  const t = operatorReferent(type);
  if (t.kind === 'adt') return t.def.builtin !== 'String';
  return t.kind === 'param' || t.kind === 'opaque' || t.kind === 'tuple' || t.kind === 'array' || t.kind === 'dyn';
}

export function unknownOperand(type: Type): boolean {
  const t = operatorReferent(type);
  return t.kind === 'var' && !t.v.literal;
}

export function operatorReferent(type: Type): Type {
  let t = normalize(shallow(type));
  for (let depth = 0; t.kind === 'ref'; depth++) {
    if (depth >= LIMITS.maxCallDepth) throw new ExecutionLimitError('operations');
    t = normalize(shallow(t.target));
  }
  return t;
}

/**
 * An operator that an impl of its trait gives (`impl Add for Point`): it calls the trait's method, and its result is
 * the impl's `Output`.
 */
// code-gauge-allow functionParameterCount -- Takes both operands, their types and spans, which every operator check needs.
export function overloadedOperator(
  c: Checker,
  expr: Expr,
  traitName: string,
  method: string,
  self: Type,
  operands: Type[],
  span: Span,
  describe: string
): Type {
  const trait = c.program.traitDef(traitName);
  const args = operands.map(deepNormalize);
  const ref = { trait, args };
  if (c.solver.implements(self, ref) === 'no') {
    compileError(
      span,
      `${typeToString(resolve(self))} に演算子 ${describe} は使えません（${traitName} が実装されていません）。`
    );
  }
  c.require(self, ref, span);
  const assumption = operatorAssumption(c, normalize(shallow(self)), ref);
  const output = assumption?.output;
  c.annotations.operators.set(expr, {
    fn: trait.methods.get(method)!,
    typeArgs: [self, ...args],
    boundSignature: assumption &&
      output && {
        params: [...c.body.typeParams.values()],
        inputs: [assumption.type, ...assumption.args],
        output,
      },
  });
  return output ?? (trait.assocTypes.has('Output') ? projectionOf(trait, 'Output', self, args) : UNIT);
}

function operatorAssumption(
  c: Checker,
  self: Type,
  requested: TraitRef
): { type: Type; args: Type[]; output: Type } | undefined {
  const own = self.kind === 'param' ? self.param.bounds.map((bound) => ({ type: self, bound })) : [];
  for (const { type, bound } of [...own, ...c.solver.assumptions]) {
    if (!sameType(type, self)) continue;
    const candidates = allSupertraits([bound], type);
    const output = boundAssocType(candidates, type, requested, 'Output');
    const matched = output && candidates.find((candidate) => sameTraitInputs(candidate, requested));
    if (matched && output) return { type, args: matched.args, output };
  }
  return undefined;
}

/**
 * The one integer type whose impl of an operator trait takes the right operand, for an integer literal on the left
 * (`3 * Duration::from_millis(7)` is a `u32`), as rustc picks it before falling back to `i32`.
 */
export function literalSelf(
  c: Checker,
  left: Type & { kind: 'var' },
  traitName: string,
  right: Type
): Type | undefined {
  if (left.v.literal !== 'int' && left.v.literal !== 'float') return undefined;
  const ref = { trait: c.program.traitDef(traitName), args: [right] };
  const candidates = left.v.literal === 'int' ? INT_NAMES.map(intType) : [F32, F64];
  const [only, ...others] = candidates.filter((type) => c.solver.implements(type, ref) === 'yes');
  if (!only || others.length > 0) return undefined;
  c.unifier.tryUnify(left, only);
  return only;
}
