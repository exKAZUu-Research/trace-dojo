import type { TypeAst } from './ast';
import { boundLifetimes, lifetimeNames } from './boundLifetimes';
import { wrapSelf } from './checkerCalls';
import { normalize } from './infer';
import type { Module } from './items';
import { boundsOf } from './methods';
import {
  derefTargetLayout,
  instantiate,
  invariantParams,
  isNone,
  isReferenceObject,
  type Layout,
  layoutOf,
  NONE,
  type Outlives,
  regionsOf,
  relate,
  type RVar,
  type Subst,
} from './regions';
import {
  borrowsSelf,
  childTypes,
  type FnDef,
  REF_STR,
  sameType,
  shallow,
  type TraitRef,
  type Type,
  type TypeParam,
  UNIT,
} from './types';

export interface Regions {
  readonly fresh: () => RVar;
  readonly outlives: Outlives;
  readonly staticRegion: () => RVar;
}

/**
 * Relates a call of a closure that a closure bound stands for: which of the arguments are references taken for every
 * lifetime that the result cannot name, and which regions of the result are lifetimes taken for every lifetime
 * (`for<'a> Fn(&'a str) -> &'a str`), which nothing the closure captures can outlive but `'static`.
 */
export type ClosureApplier = (
  callee: Layout,
  args: Layout[],
  result: Layout,
  higherRanked: boolean[],
  higherRankedResult: ReadonlySet<RVar>,
  higherRankedEscape?: boolean[]
) => void;

type Signature = Pick<
  FnDef,
  'params' | 'paramTypes' | 'ret' | 'selfMode' | 'selfWrapper' | 'module' | 'trait' | 'impl' | 'ast' | 'extraBounds'
>;

/** A callee's signature for one call: fresh regions for its lifetimes, and layouts for its type arguments. */
export class SignatureInstance {
  private readonly lifetimes = new Map<string, RVar>();
  private readonly params = new Map<TypeParam, Layout>();
  private readonly subst: Subst;
  private anonymous = 0;
  /** The lifetimes the inputs' types name, each anonymous one with a name of its own. */
  private readonly inputNames = new Set<string>();
  private readonly selfLifetime: string;

  constructor(
    private readonly fn: Signature,
    private readonly typeArgs: readonly Type[],
    readonly fresh: () => RVar,
    readonly outlives: Outlives,
    readonly staticRegion: () => RVar,
    private readonly itemBound: Outlives = () => {}
  ) {
    for (const [index, param] of fn.params.entries())
      this.params.set(param, layoutOf(typeArgs[index], fresh, staticRegion));
    this.subst = {
      lifetime: (name) => (name && name !== "'_" ? this.lifetime(name) : fresh()),
      param: (param) => this.params.get(param),
    };
    const selfLifetime = fn.ast?.selfParam?.lifetime;
    this.selfLifetime = selfLifetime && selfLifetime !== "'_" ? selfLifetime : "'self";
    this.relateAssocParams();
  }

  /**
   * What a bound gives as an associated type of a parameter (`I::Item` in `fn first<I: Iterator>(it: I)`, or
   * `Item = &'a T`) holds what that parameter holds, as a projection does (`bindProjection`). A `'static` it names
   * borrows nothing of it, since the parameter's own borrows need not be `'static`.
   */
  private relateAssocParams(): void {
    const subst: Subst = {
      ...this.subst,
      lifetime: (name) => (name === "'static" ? this.fresh() : this.subst.lifetime(name)),
    };
    for (const [owner, ownerLayout] of this.params) {
      const assocTypes = owner.bounds.flatMap((bound) => [bound.item, ...(bound.assoc?.values() ?? [])]);
      for (const type of assocTypes) {
        if (!type) continue;
        const layout = instantiate(type, subst, this.fresh);
        for (const a of regionsOf(ownerLayout)) for (const b of regionsOf(layout)) this.outlives(a, b);
      }
    }
  }

  private lifetime(name: string): RVar {
    if (name === "'static") return this.staticRegion();
    let region = this.lifetimes.get(name);
    if (region === undefined) {
      region = this.fresh();
      this.lifetimes.set(name, region);
    }
    return region;
  }

  private inputName(written: string | undefined): string {
    const name = written && written !== "'_" ? written : `'_${this.anonymous++}`;
    this.inputNames.add(name);
    return name;
  }

  private declaredRegions(type: Type): RVar[] {
    return regionsOf(instantiate(type, this.subst, this.fresh));
  }

  /** The inputs outlive the regions of the parameters they are passed as. */
  bindInputs(inputs: Layout[]): void {
    const { fn } = this;
    const selfType: Type | undefined = fn.trait ? { kind: 'param', param: fn.trait.self } : fn.impl?.selfType;
    const declared: Type[] = [];
    if (fn.selfMode && selfType) {
      declared.push(
        fn.selfMode === 'value'
          ? wrapSelf((fn.module as Module).program, fn.selfWrapper, selfType, this.selfLifetime)
          : { kind: 'ref', mutable: fn.selfMode === 'mutRef', target: selfType, lifetime: this.selfLifetime }
      );
    }
    declared.push(...fn.paramTypes);
    for (const [index, type] of declared.entries()) this.bindInput(type, inputs[index] ?? NONE, false);
  }

  private bindInput(declared: Type, actual: Layout, invariant: boolean): void {
    if (isNone(actual)) return;
    const t = shallow(declared);
    const edge = (a: RVar, b: RVar): void => {
      this.outlives(a, b);
      if (invariant) this.outlives(b, a);
    };
    if (t.kind === 'param') {
      const layout = this.params.get(t.param);
      if (layout) relate(this.outlives, actual, layout, invariant);
      return;
    }
    for (const [written, region, fixed] of ownRegions(t, actual)) {
      const declaredRegion = this.lifetime(this.inputName(written));
      edge(region, declaredRegion);
      if (fixed) this.outlives(declaredRegion, region);
    }
    if (forEachPart(t, actual, invariant, (type, layout, inv) => this.bindInput(type, layout, inv))) return;
    if (this.bindBorrowedIterator(t, actual)) return;
    for (const a of regionsOf(actual)) for (const b of this.declaredRegions(t)) edge(a, b);
  }

  /**
   * A borrowed collection passed where an iterator of references is expected (`v.extend(&items)`): the items borrow
   * from the collection, and what they point to holds the collection's own borrows.
   */
  private bindBorrowedIterator(t: Type, actual: Layout): boolean {
    if (actual.kind !== 'ref' || t.kind !== 'adt' || t.def.builtin !== 'Iter' || t.args.length === 0) return false;
    const item = instantiate(t.args[0], this.subst, this.fresh);
    // A map's items are pairs of references into it.
    const references = item.kind === 'tuple' ? item.elems : [item];
    if (!references.every((part) => part.kind === 'ref')) return false;
    for (const part of references) relate(this.outlives, actual, part);
    const iterator = instantiate(t, this.subst, this.fresh);
    if (iterator.kind === 'adt') for (const own of iterator.own) this.outlives(actual.region, own);
    return true;
  }

  /** The result's borrows come from the regions its type names. */
  bindOutput(result: Layout, inputs: Layout[]): void {
    const { fn } = this;
    // Lifetime elision: an omitted lifetime of the result is `self`'s, or the only one of the inputs.
    const elided = borrowsSelf(fn)
      ? this.selfLifetime
      : this.inputNames.size === 1
        ? [...this.inputNames][0]
        : undefined;
    this.bindOutputPart(
      fn.ret,
      result,
      false,
      elided,
      inputs.flatMap((input) => regionsOf(input))
    );
  }

  bindCaptured(callee: Layout, sig: { params: Type[]; ret: Type }): void {
    const inputs = new Set(sig.params.flatMap((type) => lifetimeNames(type)));
    const captured = lifetimeNames(sig.ret).filter(
      (name): name is string => !isElided(name) && name !== "'static" && !inputs.has(name)
    );
    let called = callee;
    while (called.kind === 'ref') called = called.target;
    for (const name of captured) for (const region of regionsOf(called)) this.outlives(region, this.lifetime(name));
  }

  // code-gauge-allow functionCognitiveComplexity -- Applies the lifetime elision rules.
  // code-gauge-allow functionNcss -- One case per kind of region layout.
  private bindOutputPart(
    declared: Type,
    actual: Layout,
    invariant: boolean,
    elided: string | undefined,
    inputRegions: RVar[]
  ): void {
    if (isNone(actual)) return;
    const t = this.indexedElement(shallow(declared));
    if (this.bindProjection(t, actual, invariant)) return;
    const edge = (a: RVar, b: RVar, fixed = false): void => {
      this.outlives(a, b);
      if (invariant || fixed) this.outlives(b, a);
    };
    if (t.kind === 'dyn' && t.objectLifetime === 'static' && actual.kind === 'opaque') {
      edge(this.staticRegion(), actual.region);
      this.bindDynTrait(t.trait, actual);
      return;
    }
    // An `impl Trait + 'static` result names no lifetime of the inputs, so it borrows from none of them.
    if (t.kind === 'opaque' && t.opaque.bounds.some(({ trait }) => trait.builtin === 'Static')) return;
    if (t.kind === 'opaque' && this.bindBoundedOpaque(t.opaque, actual, elided, edge)) return;
    if (t.kind === 'param' && this.params.has(t.param)) {
      relate(this.outlives, this.params.get(t.param) as Layout, actual, invariant);
      return;
    }
    this.bindOwnRegions(t, actual, elided, inputRegions, edge);
    if (this.bindReferenceObject(t, actual, invariant, elided, inputRegions)) return;
    const recurse = (type: Type, layout: Layout, inv: boolean): void =>
      this.bindOutputPart(type, layout, inv, elided, inputRegions);
    if (t.kind === 'dyn') this.bindDynTrait(t.trait, actual);
    if ((t.kind === 'dyn' && t.lifetime) || forEachPart(t, actual, invariant, recurse)) return;
    // An `impl Trait` result: it may borrow from any input.
    for (const a of inputRegions) for (const b of regionsOf(actual)) edge(a, b);
  }

  /** The lifetimes a result's own type writes or elides (`&'a str`, `Wrapper<'_>`), bound to the inputs they name. */
  private bindOwnRegions(
    t: Type,
    actual: Layout,
    elided: string | undefined,
    inputRegions: RVar[],
    edge: (a: RVar, b: RVar, fixed?: boolean) => void
  ): void {
    for (const [written, region, fixed] of ownRegions(t, actual)) {
      // A lifetime that elision cannot pick may be that of any input.
      const name = written && written !== "'_" ? written : elided;
      if (name === undefined) for (const a of inputRegions) edge(a, region);
      else edge(this.lifetime(name), region, fixed);
    }
  }

  /** A `dyn Trait` result also borrows from what its trait names (`Box<dyn Fn(&'b i32) -> i32>`). */
  private bindDynTrait(trait: TraitRef, actual: Layout): void {
    // A trait object holds its trait's arguments as part of its type, so every lifetime they name binds it, unlike an
    // `impl Trait`'s, which may shrink to the result's (`namedOutliving`).
    const named = boundLifetimes(trait).filter((name): name is string => name !== undefined && name !== "'_");
    // They outlive the object's borrows, which last while it is used, not its object lifetime, which may be `'static`.
    const regions = actual.kind === 'opaque' && actual.borrows ? [actual.borrows] : regionsOf(actual);
    for (const name of named) for (const region of regions) this.outlives(this.lifetime(name), region);
  }

  /**
   * An `impl Trait + 'a` result borrows from what its bound names and from the type parameters, which it always
   * captures, but not from an input its bound leaves out (`fn f<'a>(v: &'a [i32], label: &str) -> impl Iterator + 'a`).
   * False when it names no lifetime to bind by, which leaves it borrowing from any input.
   */
  private bindBoundedOpaque(
    opaque: Extract<Type, { kind: 'opaque' }>['opaque'],
    actual: Layout,
    elided: string | undefined,
    edge: (a: RVar, b: RVar) => void
  ): boolean {
    const written = opaque.outlives;
    this.bindItemBounds(written, actual, elided);
    // What the bounds' types name borrows too (`impl Iterator<Item = &'b i32> + 'a` holds `&'b` items).
    const named = [...written, ...this.namedOutliving(opaque.bounds, written)];
    const names = named.flatMap((each) => (each === undefined || each === "'_" ? (elided ?? []) : each));
    if (written.length === 0 || names.length < named.length) return false;
    const params = [...this.params.values()].flatMap((layout) => regionsOf(layout));
    for (const region of regionsOf(actual)) {
      for (const name of names) edge(this.lifetime(name), region);
      for (const param of params) edge(param, region);
    }
    return true;
  }

  /** An `impl Trait + 'a` result outlives `'a` by its bound, whatever it captures. */
  private bindItemBounds(written: readonly string[], actual: Layout, elided: string | undefined): void {
    for (const name of written.flatMap((each) => (each === "'_" ? (elided ?? []) : each))) {
      for (const region of regionsOf(actual)) this.itemBound(region, this.lifetime(name));
    }
  }

  /**
   * An associated type (`Self::Item`) holds what the type it belongs to holds (`impl Iterator<Item = &'a T>`'s items
   * borrow what the iterator borrows), not the borrow the call makes to reach it; the `Deref::Target` of a reference
   * or a smart pointer holds only what it points to (`<&'a mut F as Deref>::Target` is `F`, which does not borrow for
   * `'a`). Returns whether `t` is one.
   */
  private bindProjection(t: Type, actual: Layout, invariant: boolean): boolean {
    if (t.kind !== 'adt' || !t.def.projection) return false;
    const owner = instantiate(t.args[0], this.subst, this.fresh);
    const { trait, name } = t.def.projection;
    const isDerefTarget = name === 'Target' && (trait.builtin === 'Deref' || trait.builtin === 'DerefMut');
    const target = isDerefTarget ? derefTargetLayout(owner) : undefined;
    if (target) relate(this.outlives, target, actual, invariant);
    else for (const a of regionsOf(owner)) for (const b of regionsOf(actual)) this.outlives(a, b);
    return true;
  }

  /** What indexing a slice gives (`Indexed<I, T>`), as the type it stands for: `T`, or `[T]` for a range of indexes. */
  private indexedElement(t: Type): Type {
    if (t.kind !== 'adt' || t.def.builtin !== 'Indexed') return t;
    const index = shallow(t.args[0]);
    const known = index.kind === 'param' ? this.typeArgs[this.fn.params.indexOf(index.param)] : index;
    const range = known !== undefined && normalize(shallow(known)).kind === 'adt';
    return range ? { kind: 'slice', elem: t.args[1] } : shallow(t.args[1]);
  }

  /** `&'a dyn T` is `&'a (dyn T + 'a)`: the object's lifetime is the reference's. Returns whether `t` is one. */
  private bindReferenceObject(
    t: Type,
    actual: Layout,
    invariant: boolean,
    elided: string | undefined,
    inputRegions: RVar[]
  ): boolean {
    if (t.kind !== 'ref' || actual.kind !== 'ref' || !isReferenceObject(t.target) || actual.target.kind !== 'opaque') {
      return false;
    }
    const { region } = actual.target;
    const bind = (a: RVar): void => {
      this.outlives(a, region);
      if (invariant || t.mutable) this.outlives(region, a);
    };
    const name = t.lifetime && t.lifetime !== "'_" ? t.lifetime : elided;
    if (name === undefined) for (const a of inputRegions) bind(a);
    else bind(this.lifetime(name));
    return true;
  }

  /**
   * Relates a bound's type arguments to the bounded parameter: `B: FromIterator<T>` builds a `B` of `T`s, and
   * `A: ExtendInto<T>` the other way round makes `T`s of `A`s (or of what `A`s point to).
   */
  private relateBoundArgs(bound: TraitRef, layout: Layout): void {
    if (bound.trait.builtin === 'ExtendInto' || bound.trait.builtin === 'MapExtendInto') {
      const target = instantiate(bound.args[0], this.subst, this.fresh);
      relate(this.outlives, copiedOut(layout, target), target);
      return;
    }
    for (const arg of bound.args) {
      const item = instantiate(arg, this.subst, this.fresh);
      relate(this.outlives, item, collectedItem(layout, item));
    }
  }

  /** Relates what a closure parameter is called with and returns: as its own bound says when it has one. */
  private relateClosureBound(
    sig: { params: Type[]; ret: Type },
    callee: Type | undefined,
    layout: Layout,
    applyClosure: ClosureApplier
  ): void {
    const args = sig.params.map((type) => instantiate(type, this.subst, this.fresh));
    const higherRankedResult = new Set<RVar>();
    const isHigherRanked = this.higherRankedLifetimes(sig);
    const lifetime = (name: string | undefined): RVar => {
      const region = this.subst.lifetime(name);
      if (isHigherRanked(name)) higherRankedResult.add(region);
      return region;
    };
    const ret = instantiate(sig.ret, { ...this.subst, lifetime }, this.fresh);
    const own = boundSignatureOf(callee);
    if (own) relateBoundCall(own, layout, args, ret, this);
    else {
      const escape = higherRankedInputs({ params: sig.params, ret: UNIT }, isHigherRanked);
      applyClosure(layout, args, ret, higherRankedInputs(sig, isHigherRanked), higherRankedResult, escape);
    }
  }

  /**
   * Which lifetimes of a closure bound's result it takes for every lifetime: one its `for<'a>` binds, which the
   * function does not declare, and one elision ties to inputs that are all such lifetimes or left out.
   */
  private higherRankedLifetimes(sig: { params: Type[]; ret: Type }): (name: string | undefined) => boolean {
    const declared = this.declaredLifetimes();
    if (!declared) return () => false;
    const bound = (name: string | undefined): boolean => isElided(name) || (name !== "'static" && !declared.has(name));
    const elidedBound = sig.params.flatMap((type) => lifetimeNames(type)).every(bound);
    return (name) => (isElided(name) ? elidedBound : bound(name));
  }

  /** The lifetimes the function and its impl declare, or undefined when they are not known here. */
  private declaredLifetimes(): Set<string> | undefined {
    const { ast, impl, trait } = this.fn;
    if (!ast || trait) return undefined;
    const implTypes = impl ? [impl.selfType, ...(impl.trait?.args ?? [])] : [];
    const implLifetimes = implTypes.flatMap((type) => lifetimeNames(type)).filter((name) => name !== undefined);
    return new Set([...ast.generics.lifetimes, ...implLifetimes]);
  }

  /**
   * Relates the type parameters as their bounds say: `B: FromIterator<T>` builds a `B` of `T`s, and a closure
   * parameter `F: FnMut(T) -> B` makes `B`s of `T`s as its summary says.
   */
  relateBounds(applyClosure: ClosureApplier): void {
    const { fn } = this;
    for (const param of fn.params) {
      const layout = this.params.get(param) as Layout;
      const extra = (fn.extraBounds ?? []).filter((bound) => bound.param === param).map((bound) => bound.bound);
      const outlived = this.lifetimeBounds(param).map((name) => this.lifetime(name));
      const bounds = [...param.bounds, ...extra];
      const typeArg = this.typeArgs[fn.params.indexOf(param)];
      if (requiresStatic(bounds, typeArg) && !declaredStatic(typeArg)) outlived.push(this.staticRegion());
      for (const bound of bounds.filter(({ trait }) => trait.builtin !== 'Static')) {
        if (bound.fnSig) this.relateClosureBound(bound.fnSig, typeArg, layout, applyClosure);
        else this.relateBoundArgs(bound, layout);
      }
      for (const target of outlived) for (const region of regionsOf(layout)) this.outlives(region, target);
    }
  }

  /**
   * The lifetimes the types of an `impl Trait`'s bounds name (`Item = &'b i32`, `Fn(&'b i32)`) that bind
   * the result: an elided one, which is an input's, and a named one the function, its impl or its trait declares to outlive one of `shorter`
   * (`'b: 'a` for `+ 'a`), which the result living for `'a` keeps alive. Another named one may shrink to the result's
   * and so binds nothing.
   */
  private namedOutliving(bounds: readonly TraitRef[], shorter: readonly string[]): (string | undefined)[] {
    const enclosing = (this.fn.impl ?? this.fn.trait)?.lifetimeBounds ?? [];
    const declared = [...(this.fn.ast?.generics.lifetimeBounds ?? []), ...enclosing];
    const outlives = (name: string): boolean =>
      declared.some((each) => each.name === name && each.outlives.some((other) => shorter.includes(other)));
    return bounds
      .flatMap(boundLifetimes)
      .filter((name) => name === undefined || name === "'_" || shorter.includes(name) || outlives(name));
  }

  private lifetimeBounds(param: TypeParam): string[] {
    const generics = this.fn.ast?.generics;
    if (!generics) return [];
    const names = (type: TypeAst): boolean =>
      type.kind === 'path' && type.path.segments.length === 1 && type.path.segments[0].name === param.name;
    const bounds = [
      ...(generics.params.find((written) => written.name === param.name)?.bounds ?? []),
      ...generics.where.filter((predicate) => names(predicate.type)).flatMap((predicate) => predicate.bounds),
    ];
    return bounds.flatMap((bound) => (bound.kind === 'lifetime' && bound.name !== "'_" ? [bound.name] : []));
  }
}

/**
 * Which parameters of a closure bound (`Fn(&T) -> U`) are references taken for every lifetime: those without a
 * written lifetime, unless the result has a place for a lifetime, which elision then ties to them, and those of a
 * lifetime the bound's `for<'a>` binds (`for<'a> FnMut(&'a i32)`).
 */
function higherRankedInputs(
  sig: { params: Type[]; ret: Type },
  isHigherRanked: (name: string | undefined) => boolean = () => false
): boolean[] {
  return sig.params.map((type) => {
    if (type.kind !== 'ref') return false;
    if (type.lifetime === undefined) return !namesLifetime(sig.ret);
    // A result naming the same lifetime may return what the parameter borrows.
    return !isElided(type.lifetime) && isHigherRanked(type.lifetime) && !lifetimeNames(sig.ret).includes(type.lifetime);
  });
}

/**
 * A call of a closure a function returns as `impl Fn(..) -> ..`, as its callers make it: a result's left-out lifetime
 * is taken for every lifetime when the parameters leave out all of theirs (`impl Fn(&str) -> &str`).
 */
export function returnedClosureCall(
  sig: { params: Type[]; ret: Type },
  regions: Regions
): {
  args: Layout[];
  result: Layout;
  higherRanked: boolean[];
  higherRankedResult: Set<RVar>;
  higherRankedEscape: boolean[];
} {
  const subst: Subst = {
    lifetime: (name) => (name === "'static" ? regions.staticRegion() : regions.fresh()),
    param: () => NONE,
  };
  const elidedOnly = sig.params.flatMap((type) => lifetimeNames(type)).every(isElided);
  const higherRankedResult = new Set<RVar>();
  const lifetime = (name: string | undefined): RVar => {
    const region = subst.lifetime(name);
    if (elidedOnly && isElided(name)) higherRankedResult.add(region);
    return region;
  };
  return {
    args: sig.params.map((type) => instantiate(type, subst, regions.fresh)),
    result: instantiate(sig.ret, { ...subst, lifetime }, regions.fresh),
    higherRanked: higherRankedInputs(sig),
    higherRankedResult,
    // An argument's elided reference is taken for every lifetime whatever the result names, so it cannot be kept.
    higherRankedEscape: higherRankedInputs({ params: sig.params, ret: UNIT }),
  };
}

function isElided(name: string | undefined): name is undefined | "'_" {
  return name === undefined || name === "'_";
}

export function relateCallThroughBound(
  calleeType: Type | undefined,
  callee: Layout,
  args: Layout[],
  result: Layout,
  regions: Regions
): boolean {
  const sig = boundSignatureOf(calleeType);
  if (sig) relateBoundCall(sig, callee, args, result, regions);
  return sig !== undefined;
}

function boundSignatureOf(type: Type | undefined): { params: Type[]; ret: Type } | undefined {
  let t = type && normalize(shallow(type));
  while (t && (t.kind === 'ref' || (t.kind === 'adt' && t.def.builtin === 'Box'))) {
    t = normalize(shallow(t.kind === 'ref' ? t.target : t.args[0]));
  }
  return t && boundsOf(t)?.find((bound) => bound.fnSig)?.fnSig;
}

/**
 * Relates a call through a closure bound as the bound's own signature says, like a call of a function with that
 * signature: a result can borrow only through the type parameters and the lifetimes the signature names, so neither
 * from a reference the callee takes for every lifetime nor from the borrow of the callee that the call makes. A
 * lifetime that only the result names (`impl Fn() -> &'a T`) is one of what the callee holds.
 */
function relateBoundCall(
  sig: { params: Type[]; ret: Type },
  callee: Layout,
  args: Layout[],
  result: Layout,
  regions: Regions
): void {
  const params = [...typeParamsIn([...sig.params, sig.ret])];
  const signature = {
    params,
    paramTypes: sig.params,
    ret: sig.ret,
    selfMode: undefined,
    trait: undefined,
    module: undefined,
  };
  const instance = new SignatureInstance(
    { ...signature, impl: undefined, ast: undefined },
    params.map((param): Type => ({ kind: 'param', param })),
    regions.fresh,
    regions.outlives,
    regions.staticRegion
  );
  instance.bindInputs(args);
  instance.bindOutput(result, args);
  instance.bindCaptured(callee, sig);
}

function typeParamsIn(types: Type[], found = new Set<TypeParam>()): Set<TypeParam> {
  for (const type of types) {
    const t = shallow(type);
    if (t.kind === 'param') found.add(t.param);
    else typeParamsIn(childTypes(t), found);
  }
  return found;
}

/**
 * Relates a call of a callee whose body is not known here: what it captures and its arguments may flow into the
 * result, except the lifetime of a reference it takes for every lifetime, which the result cannot name, and that of
 * a reference the callee is called through (`map(&f)`).
 */
export function relateOpaqueCall(
  outlives: Outlives,
  callee: Layout,
  args: Layout[],
  result: Layout,
  higherRanked: boolean[]
): void {
  const inputs = args.flatMap((arg, index) => regionsOf(arg).slice(higherRanked[index] ? 1 : 0));
  let called = callee;
  while (called.kind === 'ref') called = called.target;
  for (const a of [...regionsOf(called), ...inputs]) {
    for (const b of regionsOf(result)) outlives(a, b);
  }
}

/**
 * Where a collection keeps the items it is built from: `Vec<T>`'s `T`, or a map's key and value for a pair. Any other
 * shape gives the whole collection, which `relate` relates to the item region by region.
 */
function collectedItem(collection: Layout, item: Layout): Layout {
  if (collection.kind === 'seq') return collection.elem;
  if (collection.kind !== 'adt') return collection;
  if (collection.args.length === 1) return collection.args[0];
  if (collection.args.length === 2 && item.kind === 'tuple' && item.elems.length === 2) {
    return { kind: 'tuple', elems: collection.args };
  }
  return collection;
}

/**
 * What flows into `target` when extending from `source`: extending from `&T` copies the `T` out, so only what the
 * reference points to flows in, not the borrow itself, and a map's pair `(&K, &V)` copies each part.
 */
function copiedOut(source: Layout, target: Layout): Layout {
  if (source.kind === 'tuple' && target.kind === 'tuple' && source.elems.length === target.elems.length) {
    return { kind: 'tuple', elems: source.elems.map((elem, index) => copiedOut(elem, target.elems[index])) };
  }
  return source.kind === 'ref' && refDepth(source) > refDepth(target) ? source.target : source;
}

function refDepth(layout: Layout): number {
  return layout.kind === 'ref' ? 1 + refDepth(layout.target) : 0;
}

/**
 * The lifetimes a declared type names at its top level (a reference's, an ADT's) with the matching regions, and
 * whether the type is invariant in each.
 */
function ownRegions(t: Type, actual: Layout): [string | undefined, RVar, boolean][] {
  if (t.kind === 'ref' && actual.kind === 'ref') return [[t.lifetime, actual.region, false]];
  if (t.kind === 'dyn' && t.lifetime && actual.kind === 'opaque') return [[t.lifetime, actual.region, false]];
  if (t.kind === 'adt' && actual.kind === 'adt' && actual.def === t.def) {
    const written = t.lifetimes ?? [];
    const fixed = invariantParams(t.def).lifetimes;
    return actual.own.map((region, index) => [written[index], region, fixed.has(index)]);
  }
  return [];
}

/**
 * Calls `visit` on the parts of a declared type with the matching parts of a layout, telling whether their shapes
 * match; the parts behind a `&mut` are invariant.
 */
function forEachPart(
  t: Type,
  actual: Layout,
  invariant: boolean,
  visit: (type: Type, layout: Layout, invariant: boolean) => void
): boolean {
  if (t.kind === 'ref' && actual.kind === 'ref') {
    visit(t.target, actual.target, invariant || t.mutable);
    return true;
  }
  if (t.kind === 'adt' && actual.kind === 'adt' && actual.def === t.def) {
    const fixed = invariantParams(t.def).params;
    for (const [index, arg] of t.args.entries()) visit(arg, actual.args[index] ?? NONE, invariant || fixed.has(index));
    return true;
  }
  if (t.kind === 'tuple' && actual.kind === 'tuple' && t.elems.length === actual.elems.length) {
    for (const [index, elem] of t.elems.entries()) visit(elem, actual.elems[index], invariant);
    return true;
  }
  if ((t.kind === 'array' || t.kind === 'slice') && actual.kind === 'seq') {
    visit(t.elem, actual.elem, invariant);
    return true;
  }
  return false;
}

/** Whether a declared type holds a reference or a type with lifetimes, which a closure's result may borrow through. */
function namesLifetime(type: Type): boolean {
  if (type.kind === 'ref') return true;
  if (type.kind === 'dyn') return type.lifetime !== undefined;
  if (type.kind === 'adt') return (type.lifetimes?.length ?? 0) > 0 || type.args.some(namesLifetime);
  if (type.kind === 'tuple') return type.elems.some(namesLifetime);
  if (type.kind === 'array' || type.kind === 'slice') return namesLifetime(type.elem);
  return false;
}

function requiresStatic(bounds: TraitRef[], type: Type): boolean {
  return bounds.some(
    ({ trait }) =>
      trait.builtin === 'Static' || (trait.builtin === 'IntoBoxedError' && !sameType(normalize(shallow(type)), REF_STR))
  );
}

/** Whether a type argument is `'static` by an associated type's declaration (`type R: 'static;`) that it projects. */
function declaredStatic(type: Type | undefined): boolean {
  const t = type && shallow(type);
  if (t?.kind === 'param') return t.param.outlivesStatic === true;
  const projection = t?.kind === 'adt' ? t.def.projection : undefined;
  return projection?.trait.assocTypes.get(projection.name)?.outlives.includes("'static") === true;
}
