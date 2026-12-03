import type { ExecutionBudget } from '../interpreter/limits';
import { lifetimeOutlives } from './boundOutlives';
import { type AdtDef, childTypes, shallow, type Type, type TypeParam } from './types';

type Adt = Extract<Type, { kind: 'adt' }>;
interface Bound {
  name: string;
  outlives: string[];
}
interface FieldUse {
  owner: AdtDef;
  type: Adt;
}

export function paramLifetimes(param: TypeParam): string[] {
  const lifetimes = param.outlives ?? [];
  return param.bounds.some(({ trait }) => trait.builtin === 'Static') ? [...lifetimes, "'static"] : lifetimes;
}

/** Each new bound flows to every field using its definition, including recursive uses with permuted arguments. */
export function adtOutlives(root: AdtDef, budget: ExecutionBudget): (longer: string, shorter: string) => boolean {
  const inference = new AdtBounds(root, budget);
  return lifetimeOutlives(inference.infer());
}

export function impliedTypeBounds(
  types: Type[],
  budget: ExecutionBudget,
  require: (a: string, b: string) => void
): void {
  const declarations = new Map<AdtDef, Bound[]>();
  const register = (type: Adt): void => {
    if (!type.lifetimes?.length) return;
    let bounds = declarations.get(type.def);
    if (!bounds) {
      bounds = new AdtBounds(type.def, budget).infer();
      declarations.set(type.def, bounds);
    }
    for (const { name, outlives } of bounds) {
      budget.spend(1 + outlives.length);
      for (const shorter of outlives) applyBound(type, name, shorter, require);
    }
  };
  for (const type of types) fieldBounds(type, undefined, require, register, budget);
}

class AdtBounds {
  private readonly uses: Map<AdtDef, FieldUse[]>;
  private readonly bounds = new Map<AdtDef, Map<string, Set<string>>>();
  private readonly pending: { owner: AdtDef; longer: string; shorter: string }[] = [];

  constructor(
    private readonly root: AdtDef,
    private readonly budget: ExecutionBudget
  ) {
    this.uses = new Map([[root, []]]);
  }

  infer(): Bound[] {
    for (const owner of this.uses.keys()) this.readDeclaration(owner);
    for (const { owner, longer, shorter } of this.pending) {
      for (const field of this.uses.get(owner) ?? []) {
        this.budget.spend();
        applyBound(field.type, longer, shorter, (name, target) => this.add(field.owner, name, target));
      }
    }
    return Array.from(this.bounds.get(this.root) ?? [], ([name, outlives]) => ({ name, outlives: [...outlives] }));
  }

  private readDeclaration(owner: AdtDef): void {
    const require = (longer: string, shorter: string): void => this.add(owner, longer, shorter);
    for (const { name, outlives } of declaredBounds(owner)) for (const shorter of outlives) require(name, shorter);
    const register = (type: Adt): void => {
      const fields = this.uses.get(type.def) ?? [];
      fields.push({ owner, type });
      this.uses.set(type.def, fields);
    };
    for (const variant of owner.variants)
      for (const field of variant.fields) fieldBounds(field.type, undefined, require, register, this.budget);
  }

  private add(owner: AdtDef, longer: string, shorter: string): void {
    this.budget.spend();
    if (longer === shorter || longer === "'static") return;
    // Function pointer binders have their own names, which cannot become predicates of the containing ADT.
    if (shorter !== "'static" && !owner.lifetimeParams?.includes(shorter)) return;
    if (longer.startsWith("'") && !owner.lifetimeParams?.includes(longer)) return;
    const declared = this.bounds.get(owner) ?? new Map<string, Set<string>>();
    const outlives = declared.get(longer) ?? new Set<string>();
    if (outlives.has(shorter)) return;
    outlives.add(shorter);
    declared.set(longer, outlives);
    this.bounds.set(owner, declared);
    this.pending.push({ owner, longer, shorter });
  }
}

function declaredBounds(def: AdtDef): Bound[] {
  return [
    ...(def.lifetimeBounds ?? []),
    ...def.params.map((param) => ({ name: param.name, outlives: paramLifetimes(param) })),
  ];
}

function fieldBounds(
  field: Type,
  outer: string | undefined,
  require: (longer: string, shorter: string) => void,
  register: (type: Adt) => void,
  budget: ExecutionBudget
): void {
  budget.spend();
  const type = outlivesType(field);
  if (type?.kind === 'adt') register(type);
  if (type && outer) {
    const names = type.kind === 'fn' ? signatureComponents(type) : ownNames(type);
    for (const name of names) require(name, outer);
  }
  const region = fieldRegion(type, outer);
  for (const part of childTypes(type ?? field)) fieldBounds(part, region, require, register, budget);
}

function fieldRegion(type: Type | undefined, outer: string | undefined): string | undefined {
  if (!type || type.kind === 'fn') return undefined;
  return type.kind === 'ref' ? type.lifetime : outer;
}

function applyBound(type: Adt, longer: string, shorter: string, require: (name: string, target: string) => void): void {
  const target = appliedLifetime(type, shorter);
  if (target) for (const name of appliedNames(type, longer)) require(name, target);
}

function appliedLifetime(type: Adt, name: string): string | undefined {
  if (name === "'static") return name;
  return type.lifetimes?.[type.def.lifetimeParams?.indexOf(name) ?? -1];
}

function appliedNames(type: Adt, name: string): string[] {
  const lifetime = appliedLifetime(type, name);
  if (lifetime) return [lifetime];
  const arg = type.args[type.def.params.findIndex((param) => param.name === name)];
  return arg ? typeComponents(arg) : [];
}

export function typeComponents(field: Type): string[] {
  const type = outlivesType(field);
  if (!type) return [];
  if (type.kind === 'fn') return signatureComponents(type);
  if (type.kind === 'ref' || type.kind === 'dyn') return ownNames(type);
  return [...ownNames(type), ...childTypes(type).flatMap(typeComponents)];
}

function signatureComponents(field: Type): string[] {
  const type = outlivesType(field);
  if (!type) return [];
  const names = [...ownNames(type), ...childTypes(type).flatMap(signatureComponents)];
  return type.kind === 'fn' && type.boundLifetimes
    ? names.filter((name) => !type.boundLifetimes?.includes(name))
    : names;
}

/** Only equalities supplied by the ADT's own bounds (resolved during lowering) imply outlives predicates here. */
function outlivesType(type: Type): Type | undefined {
  const resolved = shallow(type);
  return resolved.kind === 'adt' && resolved.def.projection ? undefined : resolved;
}

function ownNames(type: Type): string[] {
  if (type.kind === 'adt') return type.lifetimes ?? [];
  if (type.kind === 'param') return [type.param.name];
  if ((type.kind === 'ref' || type.kind === 'dyn') && type.lifetime) return [type.lifetime];
  return [];
}
