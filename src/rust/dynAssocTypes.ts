import type { Span } from './ast';
import { compileError, type Module } from './items';
import { dynIteratorTarget, intoIterItem } from './iterTypes';
import { allSupertraits, type Type } from './types';

/** Rejects a trait object that leaves an associated type of its trait or a supertrait unspecified, as rustc does (E0191). */
export function checkDynAssocTypes(t: Extract<Type, { kind: 'dyn' }>, span: Span): void {
  if (dynIteratorTarget(t) && !intoIterItem(t)) compileError(span, 'dyn Iterator には Item の型を書いてください。');
  const bounds = allSupertraits([t.trait]);
  const specified = new Set(bounds.flatMap((bound) => [...(bound.assoc?.keys() ?? [])]));
  // std's declarations leave out associated types that pseudo-types stand for, so only user traits are checked here.
  for (const { trait } of bounds.filter((bound) => !(bound.trait.module as Module | undefined)?.isStd)) {
    const missing = [...trait.assocTypes.keys()].find((name) => !specified.has(name));
    if (missing) {
      compileError(span, `dyn ${t.trait.trait.name} には、関連型 ${missing} の型を書いてください（E0191）。`);
    }
  }
}
