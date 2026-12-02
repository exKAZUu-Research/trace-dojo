import type { ExecutionBudget } from '../interpreter/limits';
import type { Span } from './ast';
import { callableBinders, meteredLifetimeNames, traitBoundTypes } from './boundLifetimes';
import { compileError } from './items';
import { callableSignature, childTypes, type Type } from './types';

export function checkConstCallbackTypes(expected: Type, actual: Type, span: Span, budget: ExecutionBudget): void {
  const direct = directCallback(expected);
  const compare = (left: Type, right: Type): void => {
    budget.spend();
    if (left === right) return;
    if (left.kind === 'fn' || (left.kind === 'dyn' && left.trait.fnSig)) {
      checkCallbackBorrows(callbackBorrows(left, budget), callbackBorrows(right, budget), left === direct, span);
    }
    const keys = left.kind === 'dyn' ? [...(left.trait.assoc?.keys() ?? [])] : [];
    const other = parts(right, keys);
    for (const [index, child] of parts(left, keys).entries()) compare(child, other[index]);
  };
  compare(expected, actual);
}

function checkCallbackBorrows(a: (string | undefined)[], b: (string | undefined)[], direct: boolean, span: Span): void {
  if (a.length === b.length && a.every((name, index) => name === b[index])) return;
  if (direct && a.length === 1 && b.length === 1) {
    if (a[0] === "'static" && b[0] === '#0') return;
    if (a[0] === '#0' && b[0] === "'static")
      compileError(span, "この関連定数には、'static 以外の参照も引数に取れる関数が必要です（E0308）。");
  }
  compileError(span, '関連定数における異なる高階関数のライフタイムの比較は、この採点環境では使えません。');
}

function directCallback(type: Type): Type {
  if (type.kind === 'ref' && !type.mutable) return directCallback(type.target);
  if (type.kind === 'adt' && (type.def.builtin === 'Option' || type.def.builtin === 'Box'))
    return directCallback(type.args[0]);
  return type;
}

function parts(type: Type, assocNames: string[]): Type[] {
  if (type.kind === 'array') return [type.elem];
  if (type.kind !== 'dyn') return childTypes(type);
  return [
    ...traitBoundTypes({ ...type.trait, assoc: undefined }),
    ...assocNames.map((key) => type.trait.assoc!.get(key)!),
  ];
}

function callbackBorrows(type: Type, budget: ExecutionBudget): (string | undefined)[] {
  const sig = callableSignature(type)!;
  const names = callableBinders(type) ?? [];
  budget.spend(names.length);
  const bound = new Set(names);
  const positions = new Map<string, string>();
  let next = 0;
  const position = (name: string | undefined): string => {
    if (!name || name === "'_") return `#${next++}`;
    if (!bound.has(name)) return name;
    if (!positions.has(name)) positions.set(name, `#${next++}`);
    return positions.get(name)!;
  };
  const inputs = sig.params.flatMap((p) => meteredLifetimeNames(p, budget, true)).map(position);
  const elided = new Set(inputs).size === 1 ? inputs[0] : undefined;
  const output = meteredLifetimeNames(sig.ret, budget, true).map((name) =>
    !name || name === "'_" ? elided : position(name)
  );
  if (inputs.length === 1 && output.length === 0 && sig.params.some((p) => p.kind === 'ref')) return inputs;
  return [...inputs, '->', ...output];
}
