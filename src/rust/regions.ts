import { normalize } from './infer';
import {
  type AdtDef,
  childTypes,
  type ClosureType,
  type DerefKind,
  type ImplDef,
  shallow,
  type Type,
  type TypeParam,
} from './types';

/** A region: the points where the borrows of a reference (or of a lifetime parameter) must stay valid. */
export type RVar = number;

/**
 * Where the regions of a value of a type are: one for each reference and each lifetime parameter it contains, as rustc
 * gives each a region variable.
 */
export type Layout =
  /** `elided`: the reference's lifetime is left out where its type is written (`&str`, `&'_ str`). */
  | { kind: 'ref'; region: RVar; mutable: boolean; target: Layout; elided?: true }
  /** `elided`: the regions of `own` whose lifetimes are left out where the type is written (`Foo`, `Foo<'_>`). */
  | { kind: 'adt'; def: AdtDef; own: RVar[]; args: Layout[]; elided?: RVar[] }
  | { kind: 'tuple'; elems: Layout[] }
  | { kind: 'seq'; elem: Layout }
  /** A closure, a trait object, or a type parameter: borrows whose structure the type does not show. */
  | {
      kind: 'opaque';
      region: RVar;
      closure?: ClosureType;
      object?: true;
      referenceObject?: boolean;
      /** A trait object whose lifetime is neither written nor a reference's (`Arc<dyn Job>` in a closure's type). */
      unwrittenObject?: boolean;
    }
  | { kind: 'none' };

type AdtLayout = Extract<Layout, { kind: 'adt' }>;

export const NONE: Layout = { kind: 'none' };

/**
 * Where a type's lifetimes come from, which decides which of its regions are elided: `written` marks the lifetimes
 * its text leaves out; `implied` (behind a named reference, `&'a &str`, whose elided lifetimes are implied to outlive
 * it) and `inferred` (through `_`) mark none.
 */
type Elision = 'written' | 'implied' | 'inferred';

// code-gauge-allow functionNcss -- Each Rust type contributes its own region layout.
export function layoutOf(
  type: Type | undefined,
  fresh: () => RVar,
  staticRegion = fresh,
  elision: Elision = 'written'
): Layout {
  if (!type) return NONE;
  const t = normalize(shallow(type));
  const scope = type.kind === 'var' ? 'inferred' : elision;
  const inner = (part: Type, within = scope): Layout => layoutOf(part, fresh, staticRegion, within);
  switch (t.kind) {
    case 'ref': {
      return refLayout(t, scope, inner, fresh, staticRegion);
    }
    case 'adt': {
      const own = Array.from({ length: lifetimeCount(t) }, () => fresh());
      const args = t.args.map((arg) => inner(arg));
      return adtLayout(t.def, own, args, elidedOwn(own, t.lifetimes, scope));
    }
    case 'tuple': {
      const elems = t.elems.map((elem) => inner(elem));
      return elems.every(isNone) ? NONE : { kind: 'tuple', elems };
    }
    case 'array':
    case 'slice': {
      const elem = inner(t.elem);
      return isNone(elem) ? NONE : { kind: 'seq', elem };
    }
    case 'closure': {
      return { kind: 'opaque', region: fresh(), closure: t.closure };
    }
    case 'dyn': {
      return {
        kind: 'opaque',
        region: t.objectLifetime === 'static' ? staticRegion() : fresh(),
        object: true,
        referenceObject: t.objectLifetime === 'reference',
        unwrittenObject: t.objectLifetime === undefined && t.lifetime === undefined,
      };
    }
    case 'param':
    case 'opaque': {
      const bounds = t.kind === 'param' ? t.param.bounds : t.opaque.bounds;
      const fixed = bounds.some(({ trait }) => trait.builtin === 'Static');
      return { kind: 'opaque', region: fixed ? staticRegion() : fresh() };
    }
    default: {
      return NONE;
    }
  }
}

function refLayout(
  t: Type & { kind: 'ref' },
  scope: Elision,
  inner: (part: Type, within: Elision) => Layout,
  fresh: () => RVar,
  staticRegion: () => RVar
): Layout {
  const region = t.lifetime === "'static" ? staticRegion() : fresh();
  const named = !isElided(t.lifetime) && t.lifetime !== "'static";
  const target = referencedObject(t.target, region) ?? inner(t.target, named ? 'implied' : scope);
  const elided = scope === 'written' && isElided(t.lifetime);
  return { kind: 'ref', region, mutable: t.mutable, target, ...(elided ? { elided } : {}) };
}

function elidedOwn(own: RVar[], lifetimes: string[] | undefined, scope: Elision): RVar[] {
  return scope === 'written' ? own.filter((_, index) => isElided(lifetimes?.[index])) : [];
}

function isElided(lifetime: string | undefined): boolean {
  return lifetime === undefined || lifetime === "'_";
}

function referencedObject(type: Type, region: RVar): Layout | undefined {
  return isReferenceObject(type) ? { kind: 'opaque', region, object: true, referenceObject: true } : undefined;
}

/** Whether a reference's target is a trait object of the reference's lifetime (`&'a dyn T` is `&'a (dyn T + 'a)`). */
export function isReferenceObject(type: Type): boolean {
  const target = shallow(type);
  return target.kind === 'dyn' && target.objectLifetime === 'reference';
}

function lifetimeCount(type: Extract<Type, { kind: 'adt' }>): number {
  return Math.max(type.def.lifetimeParams?.length ?? 0, type.lifetimes?.length ?? 0);
}

function adtLayout(def: AdtDef, own: RVar[], args: Layout[], elided: RVar[] = []): Layout {
  const declared = def.variants.some((variant) => variant.fields.some((field) => staticObject(field.type)));
  if (own.length === 0 && args.every(isNone) && !declared) return NONE;
  return { kind: 'adt', def, own, args, ...(elided.length > 0 ? { elided } : {}) };
}

/** Whether a field's type holds what must live for `'static`: a `&'static` reference or a `dyn Trait + 'static`. */
function staticObject(type: Type): boolean {
  const t = shallow(type);
  if (t.kind === 'ref' && t.lifetime === "'static") return true;
  return (t.kind === 'dyn' && t.objectLifetime === 'static') || childTypes(t).some(staticObject);
}

export function isNone(layout: Layout): boolean {
  return layout.kind === 'none';
}

/**
 * The parts of a value whose drop uses what they borrow: an `impl Trait`, a `dyn` in a `Box`, and what runs a `Drop`
 * impl of the program (`dropImpls`), itself or in a field.
 */
export function dropSlots(type: Type, dropImpls: ReadonlySet<AdtDef>, proj: string[] = []): string[][] {
  const t = normalize(shallow(type));
  const slots = (part: Type, at: string[] = []): string[][] => dropSlots(part, dropImpls, at);
  if (t.kind === 'tuple') return t.elems.flatMap((elem, index) => slots(elem, [...proj, String(index)]));
  if (t.kind === 'array' && t.len > 0 && slots(t.elem).length > 0) return [proj];
  // An `impl Trait` value may have drop glue, so rustc counts its drop as a use of what it borrows.
  if (t.kind === 'opaque') return [proj];
  if (t.kind === 'closure') return valueCaptures(t.closure).some((part) => slots(part).length > 0) ? [proj] : [];
  if (t.kind !== 'adt') return [];
  if (t.def.builtin === 'Box') {
    const target = normalize(shallow(t.args[0]));
    return target.kind === 'dyn' ? [proj] : slots(target, [...proj, '#']);
  }
  const runsDrop = t.def.builtin ? GUARDS.has(t.def.builtin) : runsDropImpl(t, dropImpls, new Set());
  return runsDrop || t.args.some((arg) => slots(arg).length > 0) ? [proj] : [];
}

/** The types of what a closure owns: the variables (or their parts) it captures by value. */
function valueCaptures(closure: ClosureType): Type[] {
  return (closure.captures ?? []).filter(({ mode }) => mode === 'value').map(({ type }) => type);
}

/** Whether dropping a program's ADT runs a `Drop` impl of the program: its own or one its fields hold, however deep. */
function runsDropImpl(t: Type & { kind: 'adt' }, dropImpls: ReadonlySet<AdtDef>, visited: Set<AdtDef>): boolean {
  if (dropImpls.has(t.def)) return true;
  if (visited.has(t.def)) return false;
  visited.add(t.def);
  return t.def.variants.some((variant) => variant.fields.some(({ type }) => holdsDropImpl(type, dropImpls, visited)));
}

/** Whether a field's type holds a value that runs a `Drop` impl of the program, through std's types (`Vec<D>`). */
function holdsDropImpl(type: Type, dropImpls: ReadonlySet<AdtDef>, visited: Set<AdtDef>): boolean {
  const t = normalize(shallow(type));
  if (t.kind === 'ref') return false;
  if (t.kind === 'adt' && !t.def.builtin) return runsDropImpl(t, dropImpls, visited);
  if (t.kind === 'adt' && GUARDS.has(t.def.builtin!)) return true;
  return childTypes(t).some((child) => holdsDropImpl(child, dropImpls, visited));
}

/** The types a program's `Drop` impls are for. */
export function dropImplTypes(impls: readonly ImplDef[]): Set<AdtDef> {
  const types = new Set<AdtDef>();
  for (const impl of impls) {
    const self = shallow(impl.selfType);
    if (impl.trait?.trait.builtin === 'Drop' && self.kind === 'adt') types.add(self.def);
  }
  return types;
}

/**
 * Whether a value of a type owns something its drop frees or has a `Drop` impl (`dropImpls`), so that rustc drops it
 * with a `Drop` terminator.
 */
export function hasDropGlue(type: Type, dropImpls: ReadonlySet<AdtDef>, visited = new Set<AdtDef>()): boolean {
  const t = normalize(shallow(type));
  if (t.kind === 'dyn' || t.kind === 'opaque') return true;
  const inner = (part: Type): boolean => hasDropGlue(part, dropImpls, visited);
  if (t.kind === 'tuple' || t.kind === 'array') return childTypes(t).some(inner);
  if (t.kind === 'closure') return valueCaptures(t.closure).some(inner);
  if (t.kind !== 'adt') return false;
  if (OWNING.has(t.def.builtin ?? '') || dropImpls.has(t.def)) return true;
  if (t.args.some(inner)) return true;
  // Only a program's type can hold itself through its fields; std's (`Option<Option<String>>`) are walked each time.
  if (t.def.builtin || visited.has(t.def)) return false;
  visited.add(t.def);
  return t.def.variants.some((variant) => variant.fields.some((field) => inner(field.type)));
}

/**
 * std's types whose `Drop` uses what they hold: the guards, which give back the borrow of their cell or lock, a
 * channel's ends, which free the values still in the channel, and a `BufWriter`, which flushes into its writer.
 */
const GUARDS = new Set([
  'Ref',
  'RefMut',
  'MutexGuard',
  'RwLockReadGuard',
  'RwLockWriteGuard',
  'Sender',
  'SyncSender',
  'Receiver',
  'BufWriter',
]);

const OWNING = new Set([
  ...GUARDS,
  'String',
  'Vec',
  'HashMap',
  'HashSet',
  'BTreeMap',
  'BTreeSet',
  'VecDeque',
  'BinaryHeap',
  'Box',
  'Rc',
  'Arc',
  'Weak',
]);

/**
 * The regions of a layout. `borrowed` leaves out a trait object's lifetime that is neither written nor a reference's
 * (`Arc<dyn Job>` inside a closure's `&Arc<dyn Job>`), which may be `'static` itself, so a parameter does not borrow
 * it; a written one (`dyn Fn() + 'a`) is borrowed. `structured` leaves out those of closures, type parameters and
 * trait objects, each of which stands for every lifetime of what it captures or holds, so that it has no one lifetime
 * to choose. `elided` keeps only the references' and the ADTs' own regions that `layoutOf` marked elided.
 */
export function regionsOf(layout: Layout, selection: 'all' | 'borrowed' | 'structured' | 'elided' = 'all'): RVar[] {
  const inner = (part: Layout): RVar[] => regionsOf(part, selection);
  const elided = selection === 'elided';
  switch (layout.kind) {
    case 'ref': {
      return [...(elided && !layout.elided ? [] : [layout.region]), ...inner(layout.target)];
    }
    case 'adt': {
      return [...(elided ? (layout.elided ?? []) : layout.own), ...layout.args.flatMap(inner)];
    }
    case 'tuple': {
      return layout.elems.flatMap(inner);
    }
    case 'seq': {
      return inner(layout.elem);
    }
    case 'opaque': {
      if (selection === 'structured' || elided || (selection === 'borrowed' && layout.unwrittenObject)) return [];
      return [layout.region];
    }
    case 'none': {
      return [];
    }
  }
}

function isObject(layout: Layout): layout is Extract<Layout, { kind: 'opaque' }> {
  return layout.kind === 'opaque' && layout.object === true;
}

/** Records that `sup` outlives `sub`: the borrows of region `sup` stay valid wherever those of `sub` must. */
export type Outlives = (sup: RVar, sub: RVar) => void;

/**
 * Relates the regions of a value flowing from a place of layout `sup` to one of layout `sub`: each region of `sup`
 * outlives the matching one of `sub`, and they are equal where the type is invariant (behind `&mut`).
 */
// code-gauge-allow functionCognitiveComplexity -- One case per kind of layout.
export function relate(outlives: Outlives, sup: Layout, sub: Layout, invariant = false): void {
  if (sup.kind === 'none' || sub.kind === 'none') return;
  const both = (a: RVar, b: RVar): void => {
    outlives(a, b);
    if (invariant) outlives(b, a);
  };
  if (sup.kind === 'ref' && sub.kind === 'ref') {
    both(sup.region, sub.region);
    if (!invariant && sub.mutable && isObject(sup.target) && isObject(sub.target)) {
      // `&mut (dyn T + 'a)` coerces to `&mut (dyn T + 'b)` where `'a: 'b`, an unsizing that may shorten the object's
      // lifetime even behind `&mut`; nested deeper, the object stays invariant.
      outlives(sup.target.region, sub.target.region);
      return;
    }
    relate(outlives, sup.target, sub.target, invariant || sub.mutable);
    return;
  }
  if (
    sup.kind === 'adt' &&
    sub.kind === 'adt' &&
    sup.def === sub.def &&
    sup.own.length === sub.own.length &&
    sup.args.length === sub.args.length
  ) {
    relateAdt(outlives, sup, sub, invariant);
    return;
  }
  if (sup.kind === 'tuple' && sub.kind === 'tuple' && sup.elems.length === sub.elems.length) {
    for (const [index, elem] of sup.elems.entries()) relate(outlives, elem, sub.elems[index], invariant);
    return;
  }
  if (sup.kind === 'seq' && sub.kind === 'seq') {
    relate(outlives, sup.elem, sub.elem, invariant);
    return;
  }
  if (sup.kind === 'opaque' && sub.kind === 'opaque') {
    both(sup.region, sub.region);
    return;
  }
  // The shapes differ (a coercion, or a type the layouts do not follow): any borrow may flow anywhere.
  for (const a of regionsOf(sup)) for (const b of regionsOf(sub)) both(a, b);
}

function relateAdt(outlives: Outlives, sup: AdtLayout, sub: AdtLayout, invariant: boolean): void {
  const fixed = invariantParams(sup.def);
  for (const [index, region] of sup.own.entries()) {
    outlives(region, sub.own[index]);
    if (invariant || fixed.lifetimes.has(index)) outlives(sub.own[index], region);
  }
  for (const [index, arg] of sup.args.entries()) {
    relate(outlives, arg, sub.args[index], invariant || fixed.params.has(index));
  }
}

export interface InvariantParams {
  lifetimes: Set<number>;
  params: Set<number>;
}

const invariantParamsOf = new WeakMap<AdtDef, InvariantParams>();

const INTERIOR_MUTABLE = new Set([
  'Cell',
  'RefCell',
  'RefMut',
  'Mutex',
  'MutexGuard',
  'RwLock',
  'RwLockWriteGuard',
  'Sender',
  'Receiver',
]);

/**
 * The parameters a type is invariant in: those its fields name behind a `&mut`, or as an argument that another type
 * is invariant in. A value of the type lets its holder write through that `&mut`, so the regions of such a parameter
 * must stay equal, not only outlive, when the value flows from one place to another.
 */
export function invariantParams(def: AdtDef): InvariantParams {
  const known = invariantParamsOf.get(def);
  if (known) return known;
  // std declares these without fields: what they hold can be written through a shared reference, a guard, or the
  // other end of a channel.
  if (INTERIOR_MUTABLE.has(def.builtin ?? '')) {
    const result = { lifetimes: new Set<number>(), params: new Set([0]) };
    invariantParamsOf.set(def, result);
    return result;
  }
  // Types that refer to each other are invariant in what any of them is, so they are settled together.
  const group: InvarianceGroup = new Map([[def, { lifetimes: new Set(), params: new Set() }]]);
  for (let before = -1, after = groupSize(group); before !== after; before = after, after = groupSize(group)) {
    for (const [member, result] of group) {
      for (const variant of member.variants) {
        for (const field of variant.fields) markInvariant(field.type, false, member, result, group);
      }
    }
  }
  for (const [member, result] of group) invariantParamsOf.set(member, result);
  return group.get(def)!;
}

/** The types whose invariance is being settled, with what is known so far. */
type InvarianceGroup = Map<AdtDef, InvariantParams>;

function groupSize(group: InvarianceGroup): number {
  let size = group.size;
  for (const { lifetimes, params } of group.values()) size += lifetimes.size + params.size;
  return size;
}

/** What is known of a type's invariance, adding it to the group being settled unless it is settled already. */
function invarianceIn(group: InvarianceGroup, def: AdtDef): InvariantParams {
  const settled = invariantParamsOf.get(def);
  if (settled) return settled;
  let pending = group.get(def);
  if (!pending) {
    pending = { lifetimes: new Set(), params: new Set() };
    group.set(def, pending);
  }
  return pending;
}

/** Marks the parameters of `member` that a part of one of its fields' types names where it is invariant. */
// code-gauge-allow functionCognitiveComplexity -- One rule per kind of type that can name a parameter.
function markInvariant(
  type: Type,
  invariant: boolean,
  member: AdtDef,
  result: InvariantParams,
  group: InvarianceGroup
): void {
  const t = shallow(type);
  if (t.kind === 'param') {
    const index = invariant ? member.params.indexOf(t.param) : -1;
    if (index !== -1) result.params.add(index);
    return;
  }
  const inner = t.kind === 'adt' ? invarianceIn(group, t.def) : undefined;
  const lifetimes = t.kind === 'ref' ? [t.lifetime] : t.kind === 'adt' ? (t.lifetimes ?? []) : [];
  for (const [index, name] of lifetimes.entries()) {
    const own = (member.lifetimeParams ?? []).indexOf(name ?? '');
    if (own !== -1 && (invariant || inner?.lifetimes.has(index))) result.lifetimes.add(own);
  }
  for (const [index, child] of childTypes(t).entries()) {
    const fixed = (t.kind === 'ref' && t.mutable) || inner?.params.has(index);
    markInvariant(child, invariant || !!fixed, member, result, group);
  }
}

/**
 * Relates the regions of an item a `for` loop takes from an iterator of layout `iterator`. A part of the item shaped
 * like an element of the iterator (the item itself, or what a reference in it points to) takes the regions of the
 * elements of that shape position by position, as `&'a str` from `&[&'a str]` does; every other region of the item
 * is outlived by all of the iterator's, as the reference `&'1` to an element of `&'1 [T]` is.
 */
export function relateLoopItem(outlives: Outlives, iterator: Layout, item: Layout): void {
  if (regionsOf(item).length === 0) return;
  const elements = sameShapeParts(iterator, item);
  if (elements.length > 0) {
    for (const element of elements) relate(outlives, element, item);
  } else if (item.kind === 'ref') {
    outlivesAll(outlives, iterator, item.region);
    relateLoopItem(outlives, iterator, item.target);
  } else if (item.kind === 'tuple') {
    for (const elem of item.elems) relateLoopItem(outlives, iterator, elem);
  } else {
    for (const region of regionsOf(item)) outlivesAll(outlives, iterator, region);
  }
}

function sameShapeParts(layout: Layout, shape: Layout): Layout[] {
  const children =
    layout.kind === 'ref'
      ? [layout.target]
      : layout.kind === 'adt'
        ? layout.args
        : layout.kind === 'tuple'
          ? layout.elems
          : layout.kind === 'seq'
            ? [layout.elem]
            : [];
  return [...(sameShape(layout, shape) ? [layout] : []), ...children.flatMap((child) => sameShapeParts(child, shape))];
}

function sameShape(a: Layout, b: Layout): boolean {
  if (a.kind === 'ref' && b.kind === 'ref') return a.mutable === b.mutable && sameShape(a.target, b.target);
  if (a.kind === 'adt' && b.kind === 'adt') {
    return (
      a.def === b.def &&
      a.own.length === b.own.length &&
      a.args.length === b.args.length &&
      a.args.every((arg, index) => sameShape(arg, b.args[index]))
    );
  }
  if (a.kind === 'tuple' && b.kind === 'tuple') {
    return a.elems.length === b.elems.length && a.elems.every((elem, index) => sameShape(elem, b.elems[index]));
  }
  if (a.kind === 'seq' && b.kind === 'seq') return sameShape(a.elem, b.elem);
  return a.kind === b.kind;
}

/** Every region of a layout outlives `region`, as a reference to a value of the layout requires. */
export function outlivesAll(outlives: Outlives, layout: Layout, region: RVar): void {
  for (const r of regionsOf(layout)) outlives(r, region);
}

/**
 * Keeps what a borrow of a place goes through valid for the borrow's `region`: the references it reborrows, up to the
 * first shared one, as rustc's reborrows do, and every wrapper whose `Deref::deref(&self) -> &Target` it calls, which
 * borrows the whole wrapper.
 */
export function relateBorrowedPath(outlives: Outlives, proj: readonly string[], layouts: Layout[], region: RVar): void {
  for (const [index, elem] of proj.entries()) if (elem === '&') outlivesAll(outlives, layouts[index], region);
  for (let index = proj.length - 1; index >= 0; index--) {
    if (proj[index] !== '*') continue;
    const base = layouts[index];
    // A `Box` owns what it points to, so a borrow through it reborrows the references above it.
    if (base.kind === 'adt' && base.def.builtin === 'Box') continue;
    if (base.kind !== 'ref' && base.kind !== 'opaque') break;
    outlives(base.region, region);
    if (base.kind === 'opaque' || !base.mutable) break;
  }
}

export interface Subst {
  lifetime(name: string | undefined): RVar;
  param(param: TypeParam): Layout | undefined;
}

export function instantiate(declared: Type, subst: Subst, fresh: () => RVar): Layout {
  const t = shallow(declared);
  switch (t.kind) {
    case 'ref': {
      const region = subst.lifetime(t.lifetime);
      const target = referencedObject(t.target, region) ?? instantiate(t.target, subst, fresh);
      return { kind: 'ref', region, mutable: t.mutable, target };
    }
    case 'dyn': {
      const lifetime = t.objectLifetime === 'static' ? "'static" : t.lifetime;
      return { kind: 'opaque', region: lifetime ? subst.lifetime(lifetime) : fresh() };
    }
    case 'param': {
      return subst.param(t.param) ?? NONE;
    }
    case 'adt': {
      // An associated type is a type of its own, which borrows nothing from the value of the type it belongs to.
      if (t.def.projection) return { kind: 'opaque', region: fresh() };
      const written = t.lifetimes ?? [];
      const own = Array.from({ length: lifetimeCount(t) }, (_, index) => subst.lifetime(written[index]));
      const args = t.args.map((arg) => instantiate(arg, subst, fresh));
      return adtLayout(t.def, own, args);
    }
    case 'tuple': {
      const elems = t.elems.map((elem) => instantiate(elem, subst, fresh));
      return elems.every(isNone) ? NONE : { kind: 'tuple', elems };
    }
    case 'array':
    case 'slice': {
      const elem = instantiate(t.elem, subst, fresh);
      return isNone(elem) ? NONE : { kind: 'seq', elem };
    }
    default: {
      return layoutOf(t, fresh);
    }
  }
}

export function fieldLayout(layout: Layout, variant: number, field: number, fresh: () => RVar): Layout {
  if (layout.kind === 'opaque') return layout;
  if (layout.kind !== 'adt') return NONE;
  const declared = layout.def.variants[variant]?.fields[field]?.type;
  if (!declared) return NONE;
  const lifetimes = layout.def.lifetimeParams ?? [];
  return instantiate(
    declared,
    {
      lifetime: (name) => {
        const index = name === undefined ? -1 : lifetimes.indexOf(name);
        return index >= 0 ? layout.own[index] : fresh();
      },
      param: (param) => {
        const index = layout.def.params.indexOf(param);
        return index !== -1 ? layout.args[index] : undefined;
      },
    },
    fresh
  );
}

/** The layout of an element at an index: of a `Vec`, a slice, an array, or a value of a map. */
export function elementLayout(layout: Layout): Layout {
  if (layout.kind === 'seq') return layout.elem;
  if (layout.kind === 'opaque') return layout;
  if (layout.kind !== 'adt') return NONE;
  const builtin = layout.def.builtin;
  if (builtin === 'HashMap' || builtin === 'BTreeMap') return layout.args[1] ?? NONE;
  return layout.args[0] ?? NONE;
}

/** What `*` reaches: a reference's target, or what a smart pointer or a guard points to (`*rc`, `*guard`). */
export function derefLayout(layout: Layout): Layout {
  if (layout.kind === 'ref') return layout.target;
  if (layout.kind === 'opaque') return layout;
  return layout.kind === 'adt' && POINTERS.has(layout.def.builtin ?? '') ? (layout.args[0] ?? NONE) : NONE;
}

const POINTERS = new Set(['Rc', 'Arc', 'Ref', 'RefMut', 'MutexGuard', 'RwLockReadGuard', 'RwLockWriteGuard']);

/** What the `Deref::Target` of a reference, a smart pointer, or a `Vec` holds, or undefined for any other type. */
export function derefTargetLayout(owner: Layout): Layout | undefined {
  if (owner.kind === 'ref') return owner.target;
  const builtin = owner.kind === 'adt' ? (owner.def.builtin ?? '') : '';
  return builtin === 'Box' || builtin === 'Vec' || POINTERS.has(builtin) ? ownedDerefLayout(owner) : undefined;
}

/** The layout after a deref that an owner does: a `Box`'s content, or a collection's slice. */
export function ownedDerefLayout(layout: Layout): Layout {
  if (layout.kind !== 'adt') return layout;
  if (layout.def.builtin === 'Box' || POINTERS.has(layout.def.builtin ?? '')) return layout.args[0] ?? NONE;
  if (layout.def.builtin === 'Vec' || layout.def.builtin === 'VecDeque') {
    const elem = layout.args[0] ?? NONE;
    return isNone(elem) ? NONE : { kind: 'seq', elem };
  }
  return NONE;
}

/**
 * The projections of derefs: `*` through a reference, `#` through an owner (a `Box`, a collection's slice), and `&`
 * through a `Deref` impl, which borrows the whole owner.
 */
export function derefSteps(derefs: readonly DerefKind[] | undefined): string[] {
  return (derefs ?? []).map((step) => (step === 'ref' || step === 'mutRef' ? '*' : step === 'user' ? '&' : '#'));
}

export function typeAfter(type: Type | undefined, derefs: readonly DerefKind[]): Type | undefined {
  let t = type && normalize(shallow(type));
  for (let index = 0; index < derefs.length && t; index++) {
    if (t.kind === 'ref') t = normalize(shallow(t.target));
    else if (t.kind === 'adt' && (t.def.builtin === 'Box' || POINTERS.has(t.def.builtin ?? ''))) {
      t = normalize(shallow(t.args[0]));
    } else if (t.kind === 'adt' && (t.def.builtin === 'Vec' || t.def.builtin === 'VecDeque')) {
      t = { kind: 'slice', elem: t.args[0] };
    } else if (t.kind === 'adt' && t.def.builtin === 'String') t = { kind: 'str' };
    else if (t.kind === 'array') t = { kind: 'slice', elem: t.elem };
  }
  return t;
}

/** The variant and the field a projection names in a value of a struct or an enum. */
export function fieldIndex(layout: Layout & { kind: 'adt' }, elem: string): [number, number] {
  const [variantText, name] = elem.includes(':') ? elem.split(':') : ['0', elem];
  const variant = Number(variantText);
  const fields = layout.def.variants[variant]?.fields ?? [];
  const byName = fields.findIndex((field) => field.name === name);
  return [variant, byName !== -1 ? byName : Number(name)];
}
