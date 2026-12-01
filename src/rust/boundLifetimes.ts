import { childTypes, shallow, type TraitRef, type Type } from './types';

/**
 * The lifetimes a bound of an `impl Trait` names in its arguments and associated types, and those its `Fn` sugar's
 * parameters and result name (its own elided ones being the sugar's).
 */
export function boundLifetimes(bound: TraitRef): (string | undefined)[] {
  const types = traitArgumentTypes(bound);
  const sugarTypes = bound.fnSig ? [...bound.fnSig.params, bound.fnSig.ret] : [];
  const sugar = sugarTypes.flatMap(lifetimeNames).filter((name) => name !== undefined && name !== "'_");
  return [...types.flatMap(lifetimeNames), ...sugar];
}

export function traitArgumentTypes(bound: TraitRef): Type[] {
  return [...bound.args, ...(bound.item ? [bound.item] : []), ...(bound.assoc?.values() ?? [])];
}

export function traitBoundTypes(bound: TraitRef): Type[] {
  return bound.fnSig
    ? [...traitArgumentTypes(bound), ...bound.fnSig.params, bound.fnSig.ret]
    : traitArgumentTypes(bound);
}

/** The lifetimes a type names, with undefined for each it leaves out. */
export function lifetimeNames(type: Type): (string | undefined)[] {
  const t = shallow(type);
  const own = t.kind === 'ref' ? [t.lifetime] : t.kind === 'adt' ? (t.lifetimes ?? []) : [];
  if (t.kind === 'dyn' && t.lifetime) own.push(t.lifetime);
  return [...own, ...childTypes(t).flatMap((child) => lifetimeNames(child))];
}

/** Whether a bound names a lifetime of its own (`dyn Fn(&'b i32)`), whose borrows a trait object then holds. */
export function namesBoundLifetime(bound: TraitRef): boolean {
  return boundLifetimes(bound).some((name) => name !== undefined && name !== "'_");
}
