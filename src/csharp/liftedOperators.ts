import type { MethodCandidate } from './lookup';
import { MethodSymbol, specialOf, type Type } from './types';
import type { Value } from './values';

/**
 * The lifted forms of the operators of value types (C# spec §12.4.8), which take the nullable forms of their operand
 * types. An arithmetic or other operator gives null for a null operand, `==` and `!=` compare two nulls as equal, and
 * `<`, `<=`, `>`, `>=` are false for a null operand.
 */
export type LiftKind = 'value' | 'equality' | 'inequality' | 'relational';

const COMPARISONS: Readonly<Record<string, LiftKind>> = {
  op_Equality: 'equality',
  op_Inequality: 'inequality',
  op_LessThan: 'relational',
  op_LessThanOrEqual: 'relational',
  op_GreaterThan: 'relational',
  op_GreaterThanOrEqual: 'relational',
};

/** The operators that C# never lifts: `true`, `false`, and the conversions, which lift by rules of their own. */
const NOT_LIFTED = new Set(['op_True', 'op_False', 'op_Implicit', 'op_Explicit']);

export function liftKindOf(name: string): LiftKind | undefined {
  if (NOT_LIFTED.has(name)) return undefined;
  return COMPARISONS[name] ?? 'value';
}

function isNonNullableValueType(type: Type): boolean {
  return type.kind === 'named' && type.symbol.isValueType && type.symbol.special !== 'nullable';
}

/**
 * The lifted form of a user-defined operator, which takes the nullable forms of its value type operands and gives the
 * nullable form of its value type result, or `bool` for a comparison; undefined when C# does not lift it.
 */
function liftedForm(method: MethodSymbol, nullableOf: (type: Type) => Type): MethodSymbol | undefined {
  const kind = liftKindOf(method.name);
  if (!kind || method.typeParameters.length > 0) return undefined;
  // An `in` parameter lifts as a value one does, as Roslyn lifts it.
  if (method.parameters.some((parameter) => !isNonNullableValueType(parameter.type))) return undefined;
  const isResultLifted = kind === 'value' && isNonNullableValueType(method.returnType);
  if (!isResultLifted && !(kind !== 'value' && specialOf(method.returnType) === 'bool')) return undefined;
  const form = Object.assign(Object.create(MethodSymbol.prototype) as MethodSymbol, method);
  form.parameters = method.parameters.map((parameter) => ({ ...parameter, type: nullableOf(parameter.type) }));
  form.returnType = isResultLifted ? nullableOf(method.returnType) : method.returnType;
  return form;
}

/** The lifted forms of operator candidates, with the declared operator of each form, which a call of it runs. */
export function liftedCandidates(
  candidates: readonly MethodCandidate[],
  nullableOf: (type: Type) => Type
): { candidates: MethodCandidate[]; originals: Map<MethodSymbol, MethodSymbol> } {
  const originals = new Map<MethodSymbol, MethodSymbol>();
  const forms = candidates.flatMap((candidate) => {
    const form = liftedForm(candidate.method, nullableOf);
    if (!form) return [];
    originals.set(form, candidate.method);
    return [{ ...candidate, method: form }];
  });
  return { candidates: forms, originals };
}

/** What a lifted operator gives when an operand is null, which its arguments hold as undefined. */
export function liftedNullResult(kind: LiftKind, args: readonly unknown[]): Value {
  const isBothNull = args.every((arg) => arg === undefined);
  switch (kind) {
    case 'value': {
      return undefined;
    }
    case 'equality': {
      return isBothNull;
    }
    case 'inequality': {
      return !isBothNull;
    }
    case 'relational': {
      return false;
    }
  }
}
