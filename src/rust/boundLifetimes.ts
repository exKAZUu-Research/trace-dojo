import type { ExecutionBudget } from '../interpreter/limits';
import { childTypes, shallow, type TraitRef, type Type } from './types';

interface AliasArguments {
  lifetimes: (string | undefined)[];
  types: Type[];
}

const aliasArguments = new WeakMap<Type, AliasArguments>();

export function withAliasArguments(type: Type, lifetimes: (string | undefined)[], types: Type[]): Type {
  const use = { ...type };
  aliasArguments.set(use, { lifetimes, types });
  return use;
}

export function writtenAliasArguments(type: Type): AliasArguments | undefined {
  return aliasArguments.get(type);
}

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
  return meteredLifetimeNames(type);
}

export function meteredLifetimeNames(
  type: Type,
  budget?: ExecutionBudget,
  ownCallback = false
): (string | undefined)[] {
  budget?.spend();
  const t = shallow(type);
  const own = t.kind === 'dyn' && !t.lifetime ? [] : directLifetimes(t);
  if (ownCallback && (t.kind === 'fn' || (t.kind === 'dyn' && t.trait.fnSig))) return own;
  const children = ownCallback && t.kind === 'dyn' ? traitBoundTypes(t.trait) : childTypes(t);
  return [...own, ...children.flatMap((child) => meteredLifetimeNames(child, budget, ownCallback))];
}

/** Whether a bound names a lifetime of its own (`dyn Fn(&'b i32)`), whose borrows a trait object then holds. */
export function namesBoundLifetime(bound: TraitRef): boolean {
  return boundLifetimes(bound).some((name) => name !== undefined && name !== "'_");
}

export function containsFreeLifetime(
  roots: Type[],
  name: string,
  budget: ExecutionBudget,
  skipProjections = false
): boolean {
  const types = new Set(roots);
  for (const type of types) {
    budget.spend();
    if (skipProjections && type.kind === 'adt' && type.def.projection) continue;
    if (directLifetimes(type).includes(name)) return true;
    if (callableBinders(type)?.includes(name)) continue;
    if (type.kind === 'dyn' && type.trait.lifetimes?.includes(name)) return true;
    const children = type.kind === 'dyn' ? traitBoundTypes(type.trait) : childTypes(type);
    budget.spend(children.length);
    for (const child of children) types.add(child);
  }
  return false;
}

export function callableBinders(type: Type): string[] | undefined {
  return type.kind === 'dyn' ? type.trait.boundLifetimes : type.kind === 'fn' ? type.boundLifetimes : undefined;
}

export function directLifetimes(type: Type): (string | undefined)[] {
  if (type.kind === 'ref' || type.kind === 'dyn') return [type.lifetime];
  return type.kind === 'adt' ? (type.lifetimes ?? []) : [];
}
