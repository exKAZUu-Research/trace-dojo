import type { MemberRef } from './compilerCore';
import { overriddenMembers } from './jvmSignatures';
import type { ClassSymbol, MemberSymbol, ParameterSymbol, PropertySymbol, TypeParameterSymbol } from './symbols';
import { anyType, isSameType, isSubtype } from './typeRelations';
import { type ClassType, type KType, substitute, type Substitution } from './types';

export interface InheritedBridge {
  cls: ClassSymbol;
  implementation: MemberRef;
  contract: MemberRef;
}

type SameSignature = (first: MemberRef, second: MemberRef) => boolean;

export function linkInheritedMembers(
  cls: ClassSymbol,
  lookup: (parent: ClassType, name: string, kind: MemberSymbol['kind']) => MemberRef[],
  sameSignature: SameSignature,
  reportConflict: (name: string) => never
): InheritedBridge[] {
  const parents = cls.supertypes;
  if (parents.length < 2) return [];
  const bridges: InheritedBridge[] = [];
  const checked = new Set<string>();
  for (const { kind, name } of cls.vtable.keys()) {
    const key = `${kind}:${name}`;
    if (checked.has(key)) continue;
    checked.add(key);
    const inherited = parents.flatMap((parent) => lookup(parent, name, kind));
    const candidates = inherited.filter(
      ({ symbol }) => symbol.visibility !== 'private' && cls.dispatch(symbol).owner !== cls
    );
    if (hasConflictingDefaults(candidates, sameSignature)) reportConflict(name);
    const implementations = candidates.filter(
      ({ symbol }) => !symbol.isAbstract || (symbol.kind === 'property' && symbol.isVar && !symbol.owner?.isInterface)
    );
    bridges.push(...linkInheritedBridges(cls, inherited, implementations, sameSignature));
  }
  return bridges;
}

function linkInheritedBridges(
  cls: ClassSymbol,
  inherited: MemberRef[],
  implementations: MemberRef[],
  sameSignature: SameSignature
): InheritedBridge[] {
  if (implementations.length === 0) return [];
  const bridges: InheritedBridge[] = [];
  for (const contract of inherited) {
    const base = contract.symbol;
    const current = cls.dispatch(base);
    if (!base.owner || !current.isAbstract || current.owner === cls) continue;
    const implementation = implementations.find(
      (member) =>
        member.symbol.owner?.isInterface !== base.owner?.isInterface &&
        !overriddenMembers(base).has(member.symbol) &&
        sameSignature(member, contract)
    );
    if (!implementation) continue;
    const target = implementation.symbol;
    if (base.owner.isInterface && (!target.isAbstract || (base.kind === 'property' && !base.isVar)))
      cls.vtable.set(base.root, target);
    else if (base.kind === 'property' && base.isVar && target.kind === 'property' && !target.isVar)
      cls.vtable.set(target.root, base);
    bridges.push({ cls, implementation, contract });
  }
  return bridges;
}

export function mostSpecificProperties(properties: MemberRef<PropertySymbol>[]): MemberRef<PropertySymbol>[] {
  const unique = new Map(properties.filter(({ symbol }) => !symbol.isAbstract).map((ref) => [ref.symbol, ref]));
  const concrete = [...unique.values()];
  return concrete.filter(
    ({ symbol }) =>
      !concrete.some(
        ({ symbol: other }) =>
          symbol.owner && other.owner && other.owner !== symbol.owner && other.owner.isSubclassOf(symbol.owner)
      )
  );
}

export function aliasedOverrides(cls: ClassSymbol, bases: MemberSymbol[]): MemberSymbol[] {
  const targets = new Set(bases.map((base) => cls.dispatch(base)));
  const expanded = new Set(bases);
  for (const [root, target] of cls.vtable) {
    if (targets.has(target)) expanded.add(root);
  }
  return [...expanded];
}

export function prefersImplementation(implementation: MemberSymbol, inherited: MemberSymbol | undefined): boolean {
  if (!inherited || overriddenMembers(implementation).has(inherited)) return true;
  if (overriddenMembers(inherited).has(implementation)) return false;
  if (implementation.owner && inherited.owner && implementation.owner.isInterface !== inherited.owner.isInterface)
    return !implementation.owner.isInterface;
  return inherited.isAbstract && !implementation.isAbstract;
}

function hasConflictingDefaults(candidates: MemberRef[], sameSignature: SameSignature): boolean {
  const overrides = new Map(candidates.map(({ symbol }) => [symbol, overriddenMembers(symbol)]));
  for (const [index, first] of candidates.entries()) {
    for (const second of candidates.slice(index + 1)) {
      if (first.symbol.isAbstract && second.symbol.isAbstract) continue;
      if (
        (first.symbol.isAbstract || second.symbol.isAbstract) &&
        !(first.symbol.owner?.isInterface && second.symbol.owner?.isInterface)
      )
        continue;
      if (first.symbol === second.symbol) continue;
      if (overrides.get(first.symbol)?.has(second.symbol) || overrides.get(second.symbol)?.has(first.symbol)) continue;
      if (sameSignature(first, second)) return true;
    }
  }
  return false;
}

export function sameInheritedSignature(
  first: MemberRef,
  second: MemberRef,
  parameterType: (parameter: ParameterSymbol) => KType
): boolean {
  const left = first.symbol;
  const right = second.symbol;
  if (left.kind !== right.kind || left.name !== right.name) return false;
  const rightTypes = alignedTypes(second, first);
  if (left.kind === 'function' && right.kind === 'function') {
    if (
      left.isSuspend !== right.isSuspend ||
      left.typeParameters.length !== right.typeParameters.length ||
      left.params.length !== right.params.length ||
      !sameTypeParameterBounds(left.typeParameters, first.substitution, right.typeParameters, rightTypes)
    )
      return false;
    const sameParameters = left.params.every((param, index) =>
      isSameType(
        substitute(parameterType(param), first.substitution),
        substitute(parameterType(right.params[index]), rightTypes)
      )
    );
    if (!sameParameters) return false;
  }
  if (!left.extensionReceiver || !right.extensionReceiver) return left.extensionReceiver === right.extensionReceiver;
  return isSameType(
    substitute(left.extensionReceiver, first.substitution),
    substitute(right.extensionReceiver, rightTypes)
  );
}

export function fitsInheritedContract(implementation: MemberRef, contract: MemberRef): boolean {
  const target = implementation.symbol;
  const base = contract.symbol;
  const actual = resultType(implementation);
  const expected = resultType(contract, implementation);
  if (base.kind === 'property' && base.isVar) {
    const needsSetter = base.owner?.isInterface;
    return (
      target.kind === 'property' &&
      (!needsSetter || target.isVar) &&
      (!actual || !expected || isSameType(actual, expected))
    );
  }
  return !actual || !expected || isSubtype(actual, expected);
}

export function resultType(member: MemberRef, relativeTo?: MemberRef): KType | undefined {
  const { symbol } = member;
  const substitution = relativeTo ? alignedTypes(member, relativeTo) : member.substitution;
  const declared = symbol.kind === 'function' ? symbol.returnType : symbol.type;
  return declared && substitute(declared, substitution);
}

function alignedTypes(member: MemberRef, relativeTo: MemberRef): Substitution {
  const source = member.symbol;
  const target = relativeTo.symbol;
  if (
    source.kind !== 'function' ||
    target.kind !== 'function' ||
    source.typeParameters.length === 0 ||
    source.typeParameters.length !== target.typeParameters.length
  )
    return member.substitution;
  const types = new Map(member.substitution);
  for (const [index, parameter] of source.typeParameters.entries()) {
    types.set(parameter, { kind: 'param', param: target.typeParameters[index], nullable: false });
  }
  return types;
}

export function sameTypeParameterBounds(
  first: TypeParameterSymbol[],
  firstTypes: Substitution,
  second: TypeParameterSymbol[],
  secondTypes?: Substitution
): boolean {
  return first.every(({ bounds }, index) => {
    const expected = second[index].bounds;
    const left = bounds.length > 0 ? bounds.map((bound) => substitute(bound, firstTypes)) : [anyType(true)];
    const right = expected.length > 0 ? expected : [anyType(true)];
    return (
      left.length === right.length &&
      right.every((bound) =>
        left.some((actual) => isSameType(actual, secondTypes ? substitute(bound, secondTypes) : bound))
      )
    );
  });
}
