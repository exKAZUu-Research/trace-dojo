import type { Annotations, MethodRes, OperatorRes } from './annotations';
import type { Expr, Pattern } from './ast';
import { normalize } from './infer';
import type { Module } from './items';
import { userIteratorImpl } from './iterTypes';
import type { Place, Var } from './loanGraph';
import {
  derefLayout,
  isNone,
  type Layout,
  NONE,
  type Outlives,
  ownedDerefLayout,
  relate,
  relateLoopItem,
} from './regions';
import { type Regions, SignatureInstance } from './signatureInstance';
import { arrayTryFrom } from './traitConversions';
import type { TraitSolver } from './traits';
import { type ConstDef, type FnDef, resolve, sameType, shallow, type Type } from './types';

export function staticPlace(roots: Map<ConstDef, Var>, def: ConstDef, allocate: () => Var): Place {
  let root = roots.get(def);
  if (root === undefined) {
    root = allocate();
    roots.set(def, root);
  }
  return { root, proj: [] };
}

export function relateIteratorItem(regions: Regions, from: Type, iterator: Layout, item: Layout): void {
  if (isNone(item)) return;
  let type = normalize(shallow(from));
  let source = iterator;
  while ((type.kind === 'ref' && type.mutable) || (type.kind === 'adt' && type.def.builtin === 'Box')) {
    source = source.kind === 'ref' ? source.target : ownedDerefLayout(source);
    type = normalize(shallow(type.kind === 'ref' ? type.target : type.args[0]));
  }
  const found = userIteratorImpl(type);
  const ret = found?.impl.assocTypes.get('Item');
  if (!found || !ret) return relateLoopItem(regions.outlives, iterator, item);
  const { impl, subst } = found;
  const signature = new SignatureInstance(
    {
      params: impl.params,
      paramTypes: [impl.selfType],
      selfMode: undefined,
      module: impl.module,
      trait: undefined,
      ast: undefined,
      impl,
      ret,
    },
    impl.params.map((param) => subst.get(param) ?? { kind: 'param', param }),
    regions.fresh,
    regions.outlives,
    regions.staticRegion
  );
  signature.bindInputs([source]);
  signature.bindOutput(item, [source]);
}

/** How a pattern binds variables: by value, or by a shared or a mutable reference (match ergonomics). */
export type BindingMode = 'shared' | 'mut' | undefined;

export function borrowsComparisonOperands(expr: Extract<Expr, { kind: 'binary' }>): boolean {
  if (!['==', '!=', '<', '<=', '>', '>='].includes(expr.op)) return false;
  const left = normalize(shallow(expr.left.ty!));
  const right = normalize(shallow(expr.right.ty!));
  return left.kind !== right.kind || !['int', 'float', 'bool', 'char'].includes(left.kind);
}

export function relateOperatorOperands(
  regions: Regions,
  solver: TraitSolver,
  operator: OperatorRes | undefined,
  inputs: Layout[],
  result: Layout
): void {
  if (isNone(result)) return;
  const chosen = operator && (boundOperatorSignature(operator) ?? userOperatorSignature(solver, operator));
  const { outlives, fresh, staticRegion } = regions;
  if (chosen) {
    const signature = new SignatureInstance(chosen.fn, chosen.typeArgs, fresh, outlives, staticRegion);
    signature.bindInputs(inputs);
    signature.bindOutput(result, inputs);
    return;
  }
  const staticOutput = operator ? staticRegion() : undefined;
  const relateOperand: Outlives = (source, output) => {
    if (output !== staticOutput) outlives(source, output);
  };
  for (const input of inputs) relate(relateOperand, input, result);
}

function boundOperatorSignature(operator: OperatorRes): { fn: FnDef; typeArgs: Type[] } | undefined {
  const bound = operator.boundSignature;
  if (!bound) return undefined;
  const { params, inputs, output } = bound;
  return {
    fn: { ...operator.fn, params, paramTypes: inputs, ret: output, trait: undefined, selfMode: undefined },
    typeArgs: params.map((param) => ({ kind: 'param', param })),
  };
}

function userOperatorSignature(
  solver: TraitSolver,
  operator: OperatorRes
): { fn: FnDef; typeArgs: Type[] } | undefined {
  const { fn: declaration, typeArgs } = operator;
  const [self, ...args] = typeArgs;
  const trait = declaration.trait;
  if (!trait) return undefined;
  let selected: { fn: FnDef; typeArgs: Type[] } | undefined;
  for (const impl of solver.program.impls) {
    solver.program.budget.spend();
    if (impl.trait?.trait !== trait || (impl.module as Module).isStd) continue;
    const fn = impl.methods.get(declaration.name);
    if (!fn) continue;
    const snapshot = solver.unifier.snapshot();
    const subst = solver.matchImpl(impl, self, args);
    const matched = subst && fn.params.map((param) => resolve(subst.get(param) ?? { kind: 'param', param }));
    solver.unifier.rollback(snapshot);
    if (!matched) continue;
    if (selected) return undefined;
    selected = { fn: { ...fn, ret: impl.assocTypes.get('Output') ?? fn.ret }, typeArgs: matched };
  }
  return selected;
}

/**
 * A pattern that is no binding matches through the references in its type, which make its bindings bind by reference.
 * The type checker gives the parts of a value matched by reference reference types, which no place has.
 */
export function matchDeref(p: Pattern, place: Place, byRef: BindingMode): [Place, BindingMode] {
  let sub = place;
  let mode = byRef;
  let wrapped = byRef !== undefined;
  let t = p.ty && normalize(shallow(p.ty));
  while (t?.kind === 'ref') {
    if (wrapped) wrapped = false;
    else {
      sub = project(sub, '*');
      mode = t.mutable && mode !== 'shared' ? 'mut' : 'shared';
    }
    t = normalize(shallow(t.target));
  }
  return [sub, mode];
}

export function project(place: Place, elem: string): Place {
  return { root: place.root, proj: [...place.proj, elem] };
}

/**
 * For a reference coerced by derefs through shared references (`&&'a str` to `&str`), the place of the inner
 * reference it copies: what it points to lives as long as that reference says, not the outer one.
 */
export function derefCoercedPlace(
  annotations: Annotations,
  expr: Expr,
  placeOf: (expr: Expr) => Place | undefined
): { place: Place; type: Type } | undefined {
  const derefs = copiedReferenceDerefs(annotations, expr);
  if (derefs === undefined) return undefined;
  let place = placeOf(expr);
  let type = expr.ty && normalize(shallow(expr.ty));
  for (let step = 0; step < derefs; step++) {
    if (!place || type?.kind !== 'ref') return undefined;
    place = project(place, '*');
    type = normalize(shallow(type.target));
  }
  return place && type?.kind === 'ref' && !type.mutable ? { place, type } : undefined;
}

export function tupleElem(layout: Layout, index: number): Layout {
  return layout.kind === 'tuple' ? (layout.elems[index] ?? NONE) : NONE;
}

export function refTarget(type: Type | undefined): Type | undefined {
  const t = type && normalize(shallow(type));
  return t?.kind === 'ref' ? t.target : undefined;
}

/**
 * Whether `*` of a value of the type goes through a pointer the value does not own: a reference or a raw pointer. What
 * an owner or a `Deref` impl (`Vec`, `Rc`, a guard) derefs to is borrowed from the owner itself.
 */
export function isReference(type: Type | undefined): boolean {
  const t = type && normalize(shallow(type));
  return t?.kind === 'ref' || (t?.kind === 'adt' && (t.def.builtin === 'ConstPtr' || t.def.builtin === 'MutPtr'));
}

/**
 * The projection of `*` of a value of the type: `*` through a pointer, `#` into what an owner holds (`Box`, `String`,
 * `Vec`), and `&` through a `Deref` impl (the program's, `Rc`, a guard), which borrows the whole owner, so that it
 * overlaps every field of it.
 */
export function derefProjection(type: Type | undefined): '*' | '#' | '&' {
  if (isReference(type)) return '*';
  const t = type && normalize(shallow(type));
  return t?.kind === 'adt' && ['Box', 'String', 'Vec'].includes(t.def.builtin ?? '') ? '#' : '&';
}

export function variantOf(annotations: Annotations, pattern: Pattern): number {
  const res = annotations.paths.get(pattern);
  return res?.kind === 'ctor' ? res.variant : 0;
}

/** The argument a collection's method stores in it (`push`, `insert`), whose drop goes with the collection. */
export function storedElement(method: MethodRes, args: (Var | undefined)[]): Place | undefined {
  const key = method.fn.nativeKey;
  if (!key || !/^(Vec|VecDeque|BinaryHeap)<_>::(push|push_back|push_front|insert|extend)$/.test(key)) return undefined;
  const root = args[key.endsWith('::insert') ? 1 : 0];
  if (root === undefined) return undefined;
  if (!key.endsWith('::extend')) return { root, proj: [] };
  const [element, yielded] = method.typeArgs;
  const item = normalize(shallow(yielded));
  const copied = item.kind === 'ref' && sameType(item.target, element);
  return { root, proj: copied ? ['[]', '*'] : ['[]'] };
}

/** For a reference coerced through shared references (`&&'a str` to `&str`), the inner reference's layout. */
export function derefCoercedLayout(annotations: Annotations, expr: Expr, layout: Layout): Layout | undefined {
  const derefs = copiedReferenceDerefs(annotations, expr);
  if (derefs === undefined) return undefined;
  let inner = layout;
  for (let step = 0; step < derefs; step++) {
    if (inner.kind !== 'ref' || inner.target.kind !== 'ref') return undefined;
    inner = inner.target;
  }
  return inner.kind === 'ref' && !inner.mutable ? inner : undefined;
}

/**
 * For a reference coerced through an owner, a smart pointer or a guard (`&Rc<RefCell<T>>` to `&RefCell<T>`, `&&'a
 * String` to `&'a str`), a reborrow of what it points to: the region of the last shared reference it goes through,
 * which bounds the reborrow alone, as rustc's reborrow constraints stop at a shared reference, and the pointee's
 * layout, which holds the regions the pointer holds.
 */
export function reborrowedPointeeLayout(annotations: Annotations, expr: Expr, layout: Layout): Layout | undefined {
  const coercion = annotations.coercions.get(expr);
  if (coercion?.kind !== 'deref' || layout.kind !== 'ref') return undefined;
  if (coercion.derefs.every((step) => step === 'ref' || step === 'mutRef')) return undefined;
  let { region } = layout;
  // The steps go from what the reference points to.
  let target: Layout = layout.target;
  for (const step of coercion.derefs) {
    if (step === 'ref' && target.kind === 'ref') region = target.region;
    target = step === 'own' ? ownedDerefLayout(target) : derefLayout(target);
  }
  return isNone(target) && region === layout.region ? undefined : { kind: 'ref', region, mutable: false, target };
}

/**
 * How many references a deref coercion goes through to reach a shared reference it copies (`&&'a str` or
 * `&mut &'a str` to `&'a str`), or undefined for one that goes through an owner or a `Deref` impl.
 */
function copiedReferenceDerefs(annotations: Annotations, expr: Expr): number | undefined {
  const coercion = annotations.coercions.get(expr);
  if (coercion?.kind !== 'deref' || coercion.derefs.length === 0) return undefined;
  return coercion.derefs.every((step) => step === 'ref' || step === 'mutRef') ? coercion.derefs.length : undefined;
}

/** `TryFrom<&[T]>` for `&[T; N]` borrows the array from the slice: the input outlives what the result holds. */
export function relateArrayBorrow(
  outlives: Outlives,
  fn: FnDef,
  typeArgs: readonly Type[],
  input: Layout,
  held: Layout
): void {
  const name = fn.trait?.builtin;
  if (name !== 'TryInto' && name !== 'TryFrom') return;
  const [from, to] = name === 'TryInto' ? typeArgs : [typeArgs[1], typeArgs[0]];
  if (arrayTryFrom(from, to)?.mode === 'borrow') relate(outlives, input, held);
}
