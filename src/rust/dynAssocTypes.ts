import type { Span } from './ast';
import { compileError } from './items';
import { allSupertraits, type TraitRef, type Type } from './types';

/** Rejects a trait object that leaves an associated type of its trait or a supertrait unspecified, as rustc does (E0191). */
export function checkDynAssocTypes(t: Extract<Type, { kind: 'dyn' }>, span: Span): void {
  const bounds = allSupertraits([t.trait]);
  for (const bound of bounds) {
    // The `Output` of the `Fn` traits is bound by their own syntax (`Fn(i32) -> i32`).
    if (bound.fnSig) continue;
    const missing = [...bound.trait.assocTypes.keys()].find((name) => !isSpecified(bound, name, bounds));
    if (missing) {
      compileError(span, `dyn ${t.trait.trait.name} には、関連型 ${missing} の型を書いてください（E0191）。`);
    }
  }
}

/**
 * Whether the trait object specifies the associated type `name` of `bound`: on the bound itself, or on a subtrait that
 * names it as its supertrait's (`dyn MyAdd<Output = i32>` where `MyAdd: Add<i32>`). A supertrait's bound only carries
 * what its own path writes, so another trait's `Output` (`Add<i32, Output = i32> + Mul<i32>`) does not count.
 */
function isSpecified(bound: TraitRef, name: string, bounds: TraitRef[]): boolean {
  if (binds(bound, name)) return true;
  return bounds.some(
    (sub) =>
      sub.trait !== bound.trait &&
      !sub.trait.assocTypes.has(name) &&
      binds(sub, name) &&
      allSupertraits([sub]).some((inherited) => inherited.trait === bound.trait)
  );
}

function binds(bound: TraitRef, name: string): boolean {
  return Boolean(bound.assoc?.has(name) || (name === 'Item' && bound.item));
}
