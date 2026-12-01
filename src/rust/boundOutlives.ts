import type { ExecutionBudget } from '../interpreter/limits';
import { impliedTypeBounds } from './adtOutlives';
import type { BoundAst, FnItem, ImplItem, Span, TypeAst } from './ast';
import { compileError } from './items';
import type { LoanError } from './loanGraph';
import type { ImplDef, TraitDef } from './types';

interface Outlives {
  param: string;
  lifetime: string;
  span: Span;
}

/**
 * The error when the `impl Trait` of a function's parameter names a reference to its type parameter
 * (`impl Fn(&'a T)`) that it neither declares to outlive the reference (`T: 'a`) nor implies by the types of its
 * parameters and result (`x: &'a T`), as rustc requires (E0309). Only the function's own generics are checked.
 */
export function boundOutlivesError({ generics, params, ret }: FnItem): LoanError | undefined {
  const scope = {
    params: new Set(generics.params.filter((param) => !param.constType).map((param) => param.name)),
    lifetimes: new Set(["'static", ...generics.lifetimes]),
  };
  if (scope.params.size === 0) return undefined;
  // Only an argument's `impl Trait` is checked, where rustc's requirement is certain; a bound in the generics or a
  // `where` clause is left as accepted.
  const required = params
    .flatMap((param) => argumentImplBounds(param.type))
    .flatMap((bound) => boundReferences(bound, scope));
  const implied = [...params.map((param) => param.type), ...(ret ? [ret] : [])].flatMap((type) =>
    references(type, scope, 'implied')
  );
  const outlived = [...implied, ...declaredTypeOutlives(generics)];
  const longer = lifetimeOutlives(generics.lifetimeBounds ?? []);
  const missing = required.find(
    ({ param, lifetime }) => !outlived.some((each) => each.param === param && longer(each.lifetime, lifetime))
  );
  return (
    missing && {
      span: missing.span,
      message: `型引数 ${missing.param} が ${missing.lifetime} のあいだ生きているとは限りません。${missing.param}: ${missing.lifetime} を書いてください（${missing.lifetime === "'static" ? 'E0310' : 'E0309'}）。`,
    }
  );
}

/**
 * Rejects an impl that does not name a lifetime for each of a trait's lifetime parameters, or names them without
 * declaring the bounds the trait declares between them (`impl<'a, 'b> Tr<'a, 'b>` for `trait Tr<'a, 'b: 'a>`), as rustc does (E0726, E0107, E0478).
 */
export function checkImplLifetimeBounds(item: ImplItem, impl: ImplDef, trait: TraitDef, budget: ExecutionBudget): void {
  const written = item.trait?.segments.at(-1)?.lifetimes ?? [];
  checkLifetimeCount(item, trait, written);
  if (!trait.lifetimeBounds?.length) return;
  // Each `'_` is a lifetime of its own, which no declared bound relates to another.
  const named = new Map(
    trait.lifetimes.map((name, index) => [name, written[index] === "'_" ? `'_${index}` : written[index]])
  );
  const holds = implHeaderOutlives(item, impl, budget);
  for (const bound of trait.lifetimeBounds) {
    for (const shorter of bound.outlives) {
      const longer = named.get(bound.name);
      const target = shorter === "'static" ? shorter : named.get(shorter);
      if (!longer || !target || holds(longer, target)) continue;
      missingImplBound(item, trait.name, bound.name, shorter, longer, target);
    }
  }
}

function missingImplBound(
  item: ImplItem,
  traitName: string,
  required: string,
  shorter: string,
  longer: string,
  target: string
): never {
  const fix = `${longer}${target}`.includes("'_")
    ? "impl では '_ の代わりにライフタイムに名前を付け、その間の境界を書いてください"
    : `impl に ${longer}: ${target} を書いてください`;
  return compileError(
    item.span,
    `ライフタイムが足りません。トレイト ${traitName} は ${required}: ${shorter} を求めているので、${fix}（E0478）。`
  );
}

function implHeaderOutlives(
  item: ImplItem,
  impl: ImplDef,
  budget: ExecutionBudget
): (longer: string, shorter: string) => boolean {
  const bounds: { name: string; outlives: string[] }[] = [...(item.generics.lifetimeBounds ?? [])];
  impliedTypeBounds([impl.selfType, ...(impl.trait?.args ?? [])], budget, (name, shorter) =>
    bounds.push({ name, outlives: [shorter] })
  );
  return lifetimeOutlives(bounds, budget);
}

function checkLifetimeCount(item: ImplItem, trait: TraitDef, written: readonly string[]): void {
  if (written.length === trait.lifetimes.length) return;
  const code = written.length === 0 ? 'E0726' : 'E0107';
  compileError(
    item.span,
    `トレイト ${trait.name} にはライフタイムを ${trait.lifetimes.length} 個書いてください（${code}）。`
  );
}

function declaredTypeOutlives(generics: FnItem['generics']): { param: string; lifetime: string }[] {
  const declared = [
    ...generics.params.map((param) => ({ name: param.name, bounds: param.bounds })),
    ...generics.where.flatMap(({ type, bounds }) =>
      type.kind === 'path' ? [{ name: typeParamName(type), bounds }] : []
    ),
  ];
  return declared.flatMap(({ name, bounds }) => (name ? bounds.flatMap((bound) => declaredOutlives(name, bound)) : []));
}

function declaredOutlives(param: string, bound: BoundAst): { param: string; lifetime: string }[] {
  if (bound.kind === 'static') return [{ param, lifetime: "'static" }];
  return bound.kind === 'lifetime' ? [{ param, lifetime: bound.name }] : [];
}

/** The bounds of the `impl Trait`s a parameter's type has. */
function argumentImplBounds(type: TypeAst): BoundAst[] {
  if (type.kind === 'impl') return type.bounds;
  return typeChildren(type).flatMap(argumentImplBounds);
}

function boundReferences(bound: BoundAst, scope: Scope): Outlives[] {
  const types =
    bound.kind === 'trait'
      ? pathTypes(bound.path.segments)
      : bound.kind === 'fn'
        ? [...bound.params, ...(bound.ret ? [bound.ret] : [])]
        : [];
  return types.flatMap((type) => references(type, scope, 'required'));
}

interface Scope {
  params: Set<string>;
  lifetimes: Set<string>;
}

/**
 * The type parameters a type makes outlive lifetimes: for a bound, those under its references (`&'a T`) and in the bounds
 * of `impl Trait`, `dyn Trait` and closure types it has; for a parameter's or the result's type, also those of a type
 * with a lifetime (`S<'a, T>`), which may hold `&'a T`.
 */
function references(type: TypeAst, scope: Scope, mode: 'required' | 'implied'): Outlives[] {
  const own = ownLifetimes(type, mode).filter((lifetime) => scope.lifetimes.has(lifetime));
  const held = type.kind === 'path' ? pathTypes(type.path.segments) : typeChildren(type);
  const mentioned = held.flatMap((each) => mentionedParams(each, scope.params));
  return [
    ...own.flatMap((lifetime) => mentioned.map((param) => ({ param, lifetime, span: type.span }))),
    ...typeChildren(type).flatMap((each) => references(each, scope, mode)),
    ...(mode === 'required' ? typeBounds(type).flatMap((bound) => boundReferences(bound, scope)) : []),
  ];
}

function ownLifetimes(type: TypeAst, mode: 'required' | 'implied'): string[] {
  if (type.kind === 'ref') return type.lifetime ? [type.lifetime] : [];
  if (type.kind === 'path' && mode === 'implied')
    return type.path.segments.flatMap((segment) => segment.lifetimes ?? []);
  return [];
}

/** The type parameters a type names, outside the bounds of `impl Trait`, `dyn Trait` and closure types. */
function mentionedParams(type: TypeAst, params: Set<string>): string[] {
  const name = type.kind === 'path' ? typeParamName(type) : undefined;
  return [
    ...(name && params.has(name) ? [name] : []),
    ...typeChildren(type).flatMap((each) => mentionedParams(each, params)),
  ];
}

function typeParamName(type: TypeAst & { kind: 'path' }): string | undefined {
  const [segment, ...rest] = type.path.segments;
  return rest.length === 0 && !segment.qualified && !segment.args ? segment.name : undefined;
}

/** The types a type holds directly, outside the bounds of `impl Trait`, `dyn Trait` and closure types. */
function typeChildren(type: TypeAst): TypeAst[] {
  switch (type.kind) {
    case 'path': {
      return pathTypes(type.path.segments);
    }
    case 'ref':
    case 'pointer': {
      return [type.target];
    }
    case 'tuple': {
      return type.elems;
    }
    case 'array':
    case 'slice': {
      return [type.elem];
    }
    default: {
      return [];
    }
  }
}

function pathTypes(segments: (TypeAst & { kind: 'path' })['path']['segments']): TypeAst[] {
  return segments.flatMap((segment) => [...(segment.args ?? []), ...(segment.bindings ?? []).map(({ type }) => type)]);
}

function typeBounds(type: TypeAst): BoundAst[] {
  if (type.kind === 'impl' || type.kind === 'dyn') return type.bounds;
  if (type.kind === 'fnBound') return [type.bound];
  return [];
}

/** Whether `longer: shorter` holds by being the same lifetime, `'static`, or by the declared lifetime bounds. */
export function lifetimeOutlives(
  bounds: { name: string; outlives: string[] }[],
  budget?: ExecutionBudget
): (longer: string, shorter: string) => boolean {
  const edges = new Map<string, Set<string>>();
  for (const { name, outlives } of bounds) {
    budget?.spend(1 + outlives.length);
    const children = edges.get(name) ?? new Set<string>();
    for (const shorter of outlives) children.add(shorter);
    edges.set(name, children);
  }
  return (longer, shorter) => {
    const seen = new Set([longer]);
    for (const current of seen) {
      if (current === shorter || current === "'static") return true;
      const children = edges.get(current);
      budget?.spend(1 + (children?.size ?? 0));
      for (const next of children ?? []) seen.add(next);
    }
    return false;
  };
}
