import type { ExecutionBudget } from '../interpreter/limits';
import type { Expr, Span } from './ast';
import { normalize } from './infer';
import { inputElision } from './lifetimeElision';
import type { LoanError } from './loanGraph';
import { type Layout, regionsOf, type RVar } from './regions';
import { type AdtDef, childTypes, shallow, type TraitRef, type Type, type TypeParam } from './types';

/** A lifetime a function's signature names, or a place it leaves out (`'_`, `&self`), given a name of its own. */
interface NamedRegion {
  region: RVar;
  name: string;
  anonymous: boolean;
  /** The lifetimes of the references and types it is inside, which it outlives by the signature's types. */
  within: string[];
  param?: { name: string; span: Span };
}

export interface SignatureNames {
  params: { name: string; span: Span }[];
  bounds: { name: string; outlives: string[] }[];
  /** The return type as written, whose `impl Trait` parts the body's return type has as their hidden types. */
  declaredRet: Type | undefined;
  span: Span;
}

export function signatureLifetimeError(
  names: SignatureNames,
  body: {
    inputs: Layout[];
    inputTypes: Type[];
    receivers: number;
    ret: { layout: Layout; type: Type };
    outlives: readonly (readonly [RVar, RVar])[];
    itemBounds: readonly (readonly [RVar, RVar])[];
    staticRegion: RVar | undefined;
    requiredStaticInputs: Set<RVar>;
    budget: ExecutionBudget;
    body: Expr;
  }
): LoanError | undefined {
  return checkLifetimeRelations({
    inputs: body.inputTypes.map((type, index) => ({
      layout: body.inputs[index],
      type,
      ...(index < body.receivers ? { name: 'self', span: names.span } : names.params[index - body.receivers]),
    })),
    ret: body.ret,
    hidden: hiddenParts(names.declaredRet, body.ret.layout),
    receivers: body.receivers,
    refSelf: body.inputTypes.slice(0, body.receivers).some((type) => {
      const t = shallow(type);
      return t.kind === 'ref' || (t.kind === 'adt' && t.def.builtin === 'Pin' && shallow(t.args[0]).kind === 'ref');
    }),
    bounds: names.bounds,
    outlives: body.outlives,
    itemBounds: body.itemBounds,
    staticRegion: body.staticRegion,
    requiredStaticInputs: body.requiredStaticInputs,
    budget: body.budget,
    span: bodyResultSpan(body.body),
  });
}

export interface SignatureRegions {
  inputs: { layout: Layout; type: Type; name: string; span: Span }[];
  ret: { layout: Layout; type: Type };
  hidden: HiddenPart[];
  receivers: number;
  /** Whether the first input is `&self` or `&mut self`, whose lifetime a left-out return lifetime is. */
  refSelf: boolean;
  /** The bounds the generics declare (`'b: 'a`), of the function and of its impl. */
  bounds: { name: string; outlives: string[] }[];
  outlives: readonly (readonly [RVar, RVar])[];
  /** `[sup, sub]`: a call's `impl Trait + 'a` result `sup` outlives the callee's `'a`, `sub`, by that bound. */
  itemBounds: readonly (readonly [RVar, RVar])[];
  staticRegion: RVar | undefined;
  requiredStaticInputs: Set<RVar>;
  budget: ExecutionBudget;
  span: Span;
}

export interface HiddenPart {
  layout: Layout;
  bounds: TraitRef[];
  outlives: string[];
}

/**
 * Checks that what the body makes one lifetime of the signature outlive another, the signature declares, as rustc does
 * (E0621, "lifetime may not live long enough"): a reference flowing from a parameter into the return value needs the
 * parameter's lifetime to outlive the return value's.
 */
function checkLifetimeRelations(signature: SignatureRegions): LoanError | undefined {
  let anonymousCount = 0;
  const anonymous = (): string => `'#${anonymousCount++}`;
  const { inputs, elided } = nameInputRegions(signature, anonymous);
  const elidedName = (): string => elided ?? anonymous();
  const hidden = new Set(signature.hidden.flatMap(({ layout }) => regionsOf(layout)));
  const items = signature.hidden.flatMap((part) => hiddenItemRegions(part, elidedName));
  const ret = [
    ...namedRegions(signature.ret.layout, signature.ret.type, elidedName).filter(({ region }) => !hidden.has(region)),
    ...items,
  ];
  const named = [...inputs, ...ret];
  const byRegion = new Map(named.map((entry) => [entry.region, entry]));
  const relation = inputOutlives(signature, inputs);
  const edges = outlivesEdges(signature.outlives);
  for (const shorter of named) {
    for (const region of reachedNamed(shorter.region, edges, byRegion, signature.staticRegion)) {
      const longer = byRegion.get(region)!;
      if (!relation(longer.name, shorter.name)) return relationError(longer, shorter, signature.span);
    }
  }
  const reached = (region: RVar): NamedRegion[] =>
    reachedNamed(region, edges, byRegion, signature.staticRegion).map((each) => byRegion.get(each)!);
  // A lifetime of a hidden type that its bounds do not name is one of the lifetimes it captures, which edition 2024
  // makes every lifetime of the signature: one that each lifetime flowing into it outlives.
  const candidates = [...inputs.map(({ name }) => name), "'static"];
  // An iterator's one region holds the borrows of all its sources, which rustc keeps apart (`a.iter().zip(b.iter())`).
  const iterated = new Set(signature.hidden.flatMap(({ layout }) => iteratorRegions(layout)));
  const members = signature.hidden
    .flatMap(({ layout }) => regionsOf(layout, 'structured'))
    .filter((region) => !items.some((item) => item.region === region) && !iterated.has(region));
  for (const member of members) {
    const longer = reached(member);
    if (candidates.some((name) => longer.every((each) => relation(each.name, name)))) continue;
    const [first, ...rest] = longer;
    return relationError(
      rest.find((each) => !relation(each.name, first.name))!,
      first,
      signature.span
    );
  }
  const bounded = boundedReached(signature, edges, byRegion);
  return writtenBoundError(signature.hidden, bounded, relation, signature.span, elided);
}

function nameInputRegions(
  signature: SignatureRegions,
  anonymous: () => string
): { inputs: NamedRegion[]; elided: string | undefined } {
  if (signature.refSelf) {
    const inputs = inputRegions(signature.inputs, anonymous);
    return { inputs, elided: inputs[0]?.name };
  }
  const types = signature.inputs.slice(signature.receivers).map(({ type }) => type);
  const candidate = inputElision(types, signature.budget);
  if (candidate.kind !== 'one') return { inputs: inputRegions(signature.inputs, anonymous), elided: undefined };
  const elided = candidate.lifetime ?? anonymous();
  const unnamed =
    candidate.lifetime === undefined ? { index: candidate.index + signature.receivers, elided } : undefined;
  return { inputs: inputRegions(signature.inputs, anonymous, unnamed), elided };
}

/**
 * The named regions of the parameters, one name per left-out lifetime written: normalizing a type can copy one to
 * several places (`Peekable<Iter<i32>>` holds the item of the `Iter` twice), which are then the same type object.
 */
function inputRegions(
  inputs: SignatureRegions['inputs'],
  anonymous: () => string,
  unnamed?: { index: number; elided: string }
): NamedRegion[] {
  return inputs.flatMap(({ layout, type, name, span }, index) => {
    const names = new Map<Type, string[]>();
    const written = (type: Type, position: number): string => {
      if (index === unnamed?.index) return unnamed.elided;
      const ofType = names.get(type) ?? [];
      ofType[position] ??= anonymous();
      names.set(type, ofType);
      return ofType[position];
    };
    const param = { name, span };
    return namedRegions(layout, type, written).map((named) => ({ ...named, param }));
  });
}

/**
 * The named regions a region must outlive for the written bounds of a hidden type: a call's `impl Trait + 'a` result
 * those its `'a` can be, whatever else it captures.
 */
function boundedReached(
  signature: SignatureRegions,
  edges: Map<RVar, RVar[]>,
  byRegion: Map<RVar, NamedRegion>
): (region: RVar) => NamedRegion[] {
  const bounded = new Map(edges);
  for (const [result] of signature.itemBounds) bounded.set(result, []);
  for (const [result, bound] of signature.itemBounds) bounded.get(result)?.push(bound);
  return (region) => reachedNamed(region, bounded, byRegion, signature.staticRegion).map((each) => byRegion.get(each)!);
}

function iteratorRegions(layout: Layout): RVar[] {
  if (layout.kind === 'adt') {
    return [...(layout.def.builtin === 'Iter' ? layout.own : []), ...layout.args.flatMap(iteratorRegions)];
  }
  if (layout.kind === 'ref' || layout.kind === 'seq')
    return iteratorRegions(layout.kind === 'ref' ? layout.target : layout.elem);
  if (layout.kind === 'tuple') return layout.elems.flatMap(iteratorRegions);
  return [];
}

/**
 * The error when a lifetime flowing into a hidden type, through what it captures too, does not outlive a lifetime its
 * bounds write (`impl Trait + 'a` needs the hidden type to outlive `'a`).
 */
function writtenBoundError(
  parts: HiddenPart[],
  reached: (region: RVar) => NamedRegion[],
  relation: (longer: string, shorter: string) => boolean,
  span: Span,
  elided: string | undefined
): LoanError | undefined {
  for (const { layout, outlives } of parts) {
    const flowing = regionsOf(layout).flatMap(reached);
    // `+ '_` is the lifetime a left-out return lifetime is.
    for (const name of outlives.flatMap((written) => (written === "'_" ? (elided ?? []) : written))) {
      const longer = flowing.find((each) => !relation(each.name, name));
      if (longer) return relationError(longer, { name, anonymous: name.startsWith("'#") }, span);
    }
  }
  return undefined;
}

export function hiddenParts(declared: Type | undefined, layout: Layout): HiddenPart[] {
  if (!declared) return [];
  const t = shallow(declared);
  if (t.kind === 'opaque') return [{ layout, bounds: t.opaque.bounds, outlives: t.opaque.outlives }];
  return typedParts(t, layout).flatMap(([type, part]) => hiddenParts(type, part));
}

/** The parts of a layout with the declared types they hold, where the layout has the structure of the type. */
function typedParts(t: Type, layout: Layout): [Type, Layout][] {
  if (layout.kind === 'ref' && t.kind === 'ref') return [[t.target, layout.target]];
  if (layout.kind === 'adt' && t.kind === 'adt') return paired(t.args, layout.args);
  if (layout.kind === 'tuple' && t.kind === 'tuple') return paired(t.elems, layout.elems);
  if (layout.kind === 'seq' && (t.kind === 'array' || t.kind === 'slice')) return [[t.elem, layout.elem]];
  return [];
}

function paired(types: readonly Type[], parts: Layout[]): [Type, Layout][] {
  return parts.flatMap((part, index) => (types[index] ? [[types[index], part]] : []));
}

/** The regions of the hidden types of `impl Trait + 'static`s, which hold no shorter borrow. */
export function staticHiddenRegions(hidden: HiddenPart[]): RVar[] {
  return hidden
    .filter(({ bounds }) => bounds.some(({ trait }) => trait.builtin === 'Static'))
    .flatMap(({ layout }) => regionsOf(layout));
}

/**
 * The regions of the items of a hidden iterator (`IterImpl<T, S>`), named as its `Iterator<Item = ..>` bound names
 * them.
 */
function hiddenItemRegions({ layout, bounds }: HiddenPart, elided: () => string): NamedRegion[] {
  const item = bounds.find((bound) => bound.trait.builtin === 'Iterator' && bound.item)?.item;
  if (!item || layout.kind !== 'adt' || layout.def.builtin !== 'Iter' || !layout.args[0]) return [];
  return namedRegions(layout.args[0], item, elided);
}

/** `anonymous` names the left-out lifetime of a reference type, or the one at an index of an ADT type's lifetimes. */
function namedRegions(
  layout: Layout,
  type: Type,
  anonymous: (written: Type, index: number) => string,
  within: string[] = []
): NamedRegion[] {
  const t = normalize(shallow(type));
  const named = (region: RVar, lifetime: string | undefined, index = 0): NamedRegion =>
    lifetime && lifetime !== "'_"
      ? { region, name: lifetime, anonymous: false, within }
      : { region, name: anonymous(t, index), anonymous: true, within };
  if (layout.kind === 'ref' && t.kind === 'ref') {
    const outer = named(layout.region, t.lifetime);
    return [outer, ...namedRegions(layout.target, t.target, anonymous, [...within, outer.name])];
  }
  if (layout.kind === 'adt' && t.kind === 'adt') {
    const own = layout.own.map((region, index) => named(region, t.lifetimes?.[index], index));
    const args = paired(t.args, layout.args).flatMap(([argType, arg], index) => {
      const bounds = own.filter((_, lifetime) => paramOutlives(t.def, index, lifetime));
      return namedRegions(arg, argType, anonymous, [...within, ...bounds.map(({ name }) => name)]);
    });
    return [...own, ...args];
  }
  if (layout.kind === 'tuple' && t.kind === 'tuple') {
    return layout.elems.flatMap((elem, index) => namedRegions(elem, t.elems[index], anonymous, within));
  }
  if (layout.kind === 'seq' && (t.kind === 'array' || t.kind === 'slice')) {
    return namedRegions(layout.elem, t.elem, anonymous, within);
  }
  return namedObjectRegion(layout, t, named);
}

/** Whether a field or a declared bound requires the parameter at `index` to outlive this ADT lifetime. */
function paramOutlives(
  def: AdtDef,
  index: number,
  lifetime: number,
  checked = new Map<TypeParam, Set<string>>()
): boolean {
  const name = def.lifetimeParams?.[lifetime];
  const param = def.params[index];
  if (!name || !param) return false;
  if (param.outlives?.includes(name)) return true;
  // Native types such as Ref and MutexGuard keep their borrowed payload outside their Rust fields.
  if (def.builtin) return true;
  const names = checked.get(param) ?? new Set<string>();
  if (names.has(name)) return false;
  names.add(name);
  checked.set(param, names);
  return def.variants.some((variant) =>
    variant.fields.some((field) => fieldRequiresLifetime(field.type, param, name, checked))
  );
}

function fieldRequiresLifetime(
  type: Type,
  param: TypeParam,
  name: string,
  checked: Map<TypeParam, Set<string>>
): boolean {
  const t = shallow(type);
  if (t.kind === 'fn') return false;
  if (t.kind === 'ref' && t.lifetime === name && mentionsParam(t.target, param)) return true;
  if (
    t.kind === 'adt' &&
    t.lifetimes?.some(
      (lifetime, i) =>
        lifetime === name && t.args.some((arg, j) => mentionsParam(arg, param) && paramOutlives(t.def, j, i, checked))
    )
  )
    return true;
  return childTypes(t).some((child) => fieldRequiresLifetime(child, param, name, checked));
}

function mentionsParam(type: Type, param: TypeParam): boolean {
  const t = shallow(type);
  return t.kind === 'param'
    ? t.param === param
    : t.kind !== 'fn' && childTypes(t).some((child) => mentionsParam(child, param));
}

/** The region of a trait object whose lifetime the signature names (`dyn Fn() + 'a`), not `'static`, `'_` or a reference's. */
function namedObjectRegion(
  layout: Layout,
  t: Type,
  named: (region: RVar, lifetime: string) => NamedRegion
): NamedRegion[] {
  if (layout.kind !== 'opaque' || t.kind !== 'dyn' || t.objectLifetime === 'reference') return [];
  return t.lifetime && t.lifetime !== "'_" && t.lifetime !== "'static" ? [named(layout.region, t.lifetime)] : [];
}

function inputOutlives(
  signature: SignatureRegions,
  inputs: NamedRegion[]
): (longer: string, shorter: string) => boolean {
  const relation = declaredRelation(signature, inputs);
  for (const { region, name } of inputs) {
    if (signature.requiredStaticInputs.has(region) && relation(name, "'static"))
      signature.requiredStaticInputs.delete(region);
  }
  return relation;
}

/**
 * Whether `longer: shorter` holds by the declared bounds, by the bounds a parameter's type implies (`&'a T<'b>` needs
 * `'b: 'a`), or by being the same lifetime or `'static`.
 */
// code-gauge-allow functionCognitiveComplexity -- Closes the declared lifetime bounds transitively.
function declaredRelation(
  signature: SignatureRegions,
  inputs: NamedRegion[]
): (longer: string, shorter: string) => boolean {
  const outlives = new Map<string, Set<string>>();
  const add = (longer: string, shorter: string): void => {
    const set = outlives.get(longer) ?? new Set();
    set.add(shorter);
    outlives.set(longer, set);
  };
  for (const { name, outlives: shorter } of signature.bounds) for (const each of shorter) add(name, each);
  for (const { name, within } of inputs) for (const outer of within) add(name, outer);
  return (longer, shorter) => {
    if (longer === shorter || longer === "'static") return true;
    const seen = new Set([longer]);
    for (const current of seen) {
      signature.budget.spend(1 + (outlives.get(current)?.size ?? 0));
      for (const next of outlives.get(current) ?? []) {
        if (next === shorter) return true;
        seen.add(next);
      }
    }
    return false;
  };
}

/** The named regions that must outlive `start` through regions the body makes, stopping at each named one. */
function reachedNamed(
  start: RVar,
  edges: Map<RVar, RVar[]>,
  named: Map<RVar, NamedRegion>,
  staticRegion: RVar | undefined
): RVar[] {
  const found: RVar[] = [];
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    for (const next of edges.get(queue.pop()!) ?? []) {
      if (seen.has(next) || next === staticRegion) continue;
      seen.add(next);
      if (named.has(next)) found.push(next);
      else queue.push(next);
    }
  }
  return found;
}

function relationError(longer: NamedRegion, shorter: Pick<NamedRegion, 'name' | 'anonymous'>, span: Span): LoanError {
  if (shorter.name === "'static") {
    return {
      span,
      message: `ライフタイムが足りません。${longer.param ? `引数 ${longer.param.name} から借りた参照` : '借りた参照'}を、'static の参照として使っています。`,
    };
  }
  // rustc asks for a lifetime on a parameter's type (E0621), but not on `self`'s.
  if (longer.anonymous && !shorter.anonymous && longer.param?.name === 'self') {
    return {
      span,
      message: `ライフタイムが足りません。self から借りた参照を、${shorter.name} の参照として使っています。`,
    };
  }
  if (longer.anonymous && !shorter.anonymous && longer.param) {
    return {
      span: longer.param.span,
      message: `引数 ${longer.param.name} の型の参照に、ライフタイム ${shorter.name} を書いてください（E0621）。`,
    };
  }
  if (longer.anonymous || shorter.anonymous) {
    return {
      span,
      message:
        'ライフタイムが足りません。返す参照が、戻り値の型が示す引数とは別の引数から借りたものです（ライフタイムを書いて、どの引数から借りるのかを示してください）。',
    };
  }
  return {
    span,
    message: `ライフタイムが足りません。${longer.name} の参照を ${shorter.name} の参照として使っていますが、${longer.name}: ${shorter.name} が宣言されていません。`,
  };
}

export function requiredStaticInputs(
  outlives: readonly (readonly [RVar, RVar])[],
  inputs: readonly Layout[],
  staticRegion: RVar | undefined,
  budget: ExecutionBudget
): Set<RVar> {
  const required = new Set<RVar>();
  if (staticRegion === undefined || inputs.length === 0) return required;
  budget.spend(outlives.length);
  const edges = outlivesEdges(outlives);
  const reachable = new Set([staticRegion]);
  for (const region of reachable) for (const next of edges.get(region) ?? []) reachable.add(next);
  for (const layout of inputs) {
    const regions = regionsOf(layout, 'borrowed');
    budget.spend(regions.length);
    for (const region of regions) if (region !== staticRegion && reachable.has(region)) required.add(region);
  }
  return required;
}

export function staticInputError(span: Span): LoanError {
  return {
    span,
    message:
      "ライフタイムが足りません。引数から借りた参照を、'static が必要なところ（T: 'static の制約、impl Trait + 'static の戻り値、Box<dyn Trait> のようにライフタイムを書いていないトレイトオブジェクト、for<'a> Fn(&'a T) -> &'a U のような境界のクロージャーが返す値）で使っています。",
  };
}

/** For each region, the regions that must outlive it. */
function outlivesEdges(outlives: readonly (readonly [RVar, RVar])[]): Map<RVar, RVar[]> {
  const edges = new Map<RVar, RVar[]>();
  for (const [sup, sub] of outlives) {
    const destinations = edges.get(sub);
    if (destinations) destinations.push(sup);
    else edges.set(sub, [sup]);
  }
  return edges;
}

function bodyResultSpan(body: Expr): Span {
  if (body.kind !== 'block') return body.span;
  return body.tail?.span ?? body.stmts.at(-1)?.span ?? body.span;
}

/**
 * The error for a parameter bounded by a trait whose associated type names `'static` (`impl Iterator<Item = &'static
 * str>`), whose own borrows the region graph cannot keep apart from the borrows of those items.
 */
export function staticItemBoundError(params: readonly { type: Type | undefined }[], span: Span): LoanError | undefined {
  if (!params.some(({ type }) => type !== undefined && boundNamesStatic(type))) return undefined;
  return {
    span,
    message:
      "関連型に 'static を書いた境界（Iterator<Item = &'static str> など）を持つ引数は、この採点環境では使えません。",
  };
}

function boundNamesStatic(type: Type): boolean {
  const t = shallow(type);
  const bounds = t.kind === 'param' ? t.param.bounds : t.kind === 'opaque' ? t.opaque.bounds : [];
  if (t.kind === 'ref') return boundNamesStatic(t.target);
  return bounds.some((bound) => [bound.item, ...(bound.assoc?.values() ?? [])].some((assoc) => namesStatic(assoc)));
}

function namesStatic(type: Type | undefined): boolean {
  const t = type && shallow(type);
  if (!t) return false;
  if (t.kind === 'ref') return t.lifetime === "'static" || namesStatic(t.target);
  if (t.kind === 'adt') return t.args.some((arg) => namesStatic(arg));
  if (t.kind === 'tuple') return t.elems.some((elem) => namesStatic(elem));
  return false;
}
