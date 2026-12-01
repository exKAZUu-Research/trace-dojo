import type { ExecutionBudget } from '../interpreter/limits';
import { impliedTypeBounds, typeComponents } from './adtOutlives';
import { lifetimeOutlives } from './boundOutlives';
import { earlyBoundLifetimes } from './implChecks';
import { compileError } from './items';
import { childTypes, type FnDef, type TraitRef, type Type, type TypeParam } from './types';
import { outlivesBounds } from './whereClauses';

export function checkMethodTypeOutlives(
  fn: FnDef,
  decl: FnDef,
  subst: Map<TypeParam, Type>,
  budget: ExecutionBudget
): Set<string> {
  const provenStatic = new Set<string>();
  if (!fn.ast || !decl.ast || !fn.impl || !decl.trait) return provenStatic;
  const required = methodTypePredicates(fn, budget);
  if (required.length === 0) return provenStatic;
  const holds = allowedBounds(fn, decl, subst, budget);
  for (const { param, lifetime } of required) {
    if (holds(param, lifetime)) {
      if (lifetime === "'static") provenStatic.add(param);
      continue;
    }
    compileError(
      fn.ast.span,
      `メソッド ${fn.name} の境界 ${param}: ${lifetime} はトレイトの宣言より厳しいです（E0276）。`
    );
  }
  return provenStatic;
}

function methodTypePredicates(fn: FnDef, budget: ExecutionBudget): { param: string; lifetime: string }[] {
  const ast = fn.ast!;
  const predicates = ast.generics.params.flatMap(({ name, bounds }) =>
    outlivesBounds(bounds).map((lifetime) => ({ param: name, lifetime }))
  );
  const impliedStatic = (fn.wherePredicates ?? []).flatMap(({ type, bound }) =>
    bound.trait.builtin !== 'Static' && impliesStatic([bound], budget) ? [{ type, lifetime: "'static" }] : []
  );
  for (const { type, lifetime } of [...(fn.whereOutlives ?? []), ...impliedStatic]) {
    checkPredicateType(type, fn, budget);
    for (const param of typeComponents(type)) predicates.push({ param, lifetime });
  }
  return predicates;
}

function checkPredicateType(type: Type, fn: FnDef, budget: ExecutionBudget): void {
  budget.spend();
  if ((type.kind === 'adt' && type.def.projection) || (type.kind === 'fn' && type.boundLifetimes?.length)) {
    compileError(fn.ast!.span, '関連型や高階の型を含むメソッドのライフタイム境界は、この採点環境では使えません。');
  }
  for (const part of childTypes(type)) checkPredicateType(part, fn, budget);
}

function allowedBounds(
  fn: FnDef,
  decl: FnDef,
  subst: Map<TypeParam, Type>,
  budget: ExecutionBudget
): (a: string, b: string) => boolean {
  const impl = fn.impl!;
  const regions = methodRegions(fn, decl, budget);
  const region = (name: string): string => regions.get(name) ?? name;
  const types = new Map([...subst].map(([param, type]) => [param.name, type]));
  const allowed = [...(impl.lifetimeBounds ?? [])];
  const add = (name: string, lifetime: string): void => {
    budget.spend();
    allowed.push({ name, outlives: [lifetime] });
  };
  const fromTrait = (name: string, lifetime: string): void => {
    const type = types.get(name);
    for (const longer of type ? typeComponents(type) : [region(name)]) add(longer, region(lifetime));
  };
  recordParamBounds(impl.params, add, budget);
  for (const { name, outlives } of [
    ...(decl.trait!.lifetimeBounds ?? []),
    ...(decl.ast!.generics.lifetimeBounds ?? []),
  ]) {
    for (const lifetime of outlives) fromTrait(name, lifetime);
  }
  for (const { param, lifetime } of methodTypePredicates(decl, budget)) fromTrait(param, lifetime);
  recordParamBounds(decl.params, fromTrait, budget);
  for (const { param, bound } of decl.extraBounds ?? []) {
    if (impliesStatic([bound], budget)) fromTrait(param.name, "'static");
  }
  impliedTypeBounds([impl.selfType, ...(impl.trait?.args ?? [])], budget, add);
  impliedTypeBounds([...decl.paramTypes, decl.ret], budget, fromTrait);
  const receiver = decl.ast!.selfParam?.lifetime;
  if (receiver) fromTrait('Self', receiver);
  return lifetimeOutlives(allowed, budget);
}

function recordParamBounds(
  params: TypeParam[],
  add: (name: string, lifetime: string) => void,
  budget: ExecutionBudget
): void {
  for (const param of params) {
    for (const lifetime of param.outlives ?? []) add(param.name, lifetime);
    if (param.outlivesStatic || impliesStatic(param.bounds, budget)) add(param.name, "'static");
  }
}

function impliesStatic(bounds: TraitRef[], budget: ExecutionBudget): boolean {
  const traits = new Set(bounds.map(({ trait }) => trait));
  for (const trait of traits) {
    budget.spend(1 + trait.supertraits.length);
    if (trait.builtin === 'Static') return true;
    for (const parent of trait.supertraits) traits.add(parent.trait);
  }
  return false;
}

function methodRegions(fn: FnDef, decl: FnDef, budget: ExecutionBudget): Map<string, string | undefined> {
  const regions = new Map(decl.trait!.lifetimes.map((name, i) => [name, fn.impl!.traitLifetimeArgs?.[i]]));
  const actual = earlyBoundLifetimes(fn, budget);
  const declared = earlyBoundLifetimes(decl, budget);
  for (const [i, name] of declared.entries()) regions.set(name, actual[i]);
  const actualEarly = new Set(actual);
  const declaredEarly = new Set(declared);
  const actualLate = fn.ast!.generics.lifetimes.filter((name) => !actualEarly.has(name));
  const declaredLate = decl.ast!.generics.lifetimes.filter((name) => !declaredEarly.has(name));
  for (const [i, name] of declaredLate.entries()) regions.set(name, actualLate[i]);
  return regions;
}
