// code-gauge-allow-file fileNcss -- One native per method of the standard library.
import { reserveVec, setVecCapacity, sizeTable, type TableMap, vecCapacity } from '../capacity';
import type { DebugPart } from '../debugText';
import type { Dropper } from '../drops';
import { normalize } from '../infer';
import { type DebugValue, described, fieldsPart, iteratorDebug, numberPart, optionPart } from '../iterDebug';
import { forwardedIterator, innerUserIterator, intoIterItem, intoIterShape, isUserIterator } from '../iterTypes';
import {
  allocateCollectionSnapshot,
  castValue,
  cloneIterator,
  cloneValue,
  compareValues,
  copyRepresentation,
  needsCopy,
  withPartialClone,
} from '../ops';
import { dropEach, isProgramPanic, MOVED } from '../runtime';
import { iteratorCapability } from '../traits';
import { canHoldGuard, canReachTurtle } from '../turtleTypes';
import { intMax, ref, sameType, shallow, type Type } from '../types';
import {
  CellPlace,
  DONE,
  DynValue,
  ElementPlace,
  EnumValue,
  isPlace,
  IterValue,
  MapValue,
  type Next,
  type Place,
  type RangeValue,
  SetValue,
  sliceBase,
  sliceItems,
  sliceLength,
  SliceView,
  textOf,
  type Value,
} from '../values';
import { heapify } from './binaryHeap';
import { checkTableCapacity, checkVecCapacity, inPlaceCapacity, recordVecIteratorBuffer } from './capacityNatives';
import { insertEntry, insertSetMember } from './collectionInsertion';
import { defaultValue } from './core';
import { dequeIterator } from './dequeHead';
import { extreme, extremeByKey } from './extremes';
import { compareIterators, itemsSorted } from './iteratorComparisons';
import { type LayoutContext, sizeOf } from './layout';
import { outcomeIter, ownedOutcomeIter } from './options';
import { rangeIterator } from './rangeIterator';
import { collectString } from './stringBuilder';
import { sumOrProduct } from './sums';
import {
  call,
  define,
  deref,
  libraryPanic,
  type NativeContext,
  NATIVES,
  none,
  onPanic,
  option,
  ordering,
  placeOf,
  some,
  unsupportedAtRun,
} from './support';
import { collectTree } from './treeCollection';

export function arrayIter(
  array: Value[],
  start = 0,
  end = array.length,
  map: (index: number) => Value = (i) => array[i],
  storageType?: Type
): IterValue {
  let front = start;
  let back = end;
  const iter = new IterValue(
    () => (front < back ? map(front++) : DONE),
    () => (front < back ? map(--back) : DONE),
    () => back - front
  );
  if (!storageType || canReachTurtle(storageType)) iter.borrowedRoots.push(array);
  iter.rest = () => Array.from({ length: Math.max(back - front, 0) }, (_, offset) => map(front + offset));
  iter.frontIndex = () => front;
  iter.fork = () => {
    const copy = arrayIter(array, front, back, map, storageType);
    // A copy keeps alive what the original does, such as the collection a lazy range reads.
    for (const root of iter.borrowedRoots) if (!copy.borrowedRoots.includes(root)) copy.borrowedRoots.push(root);
    return copy;
  };
  return iter;
}

/**
 * An iterator that owns its elements (`into_iter`, `drain`, `for x in v`): it holds only those it has not yielded,
 * so each one it hands out belongs to its receiver alone and disappears when that receiver drops it.
 */
export function ownedIter(
  items: Value[],
  storageType: Type,
  projection?: { view: (item: Value) => Value; take: (item: Value) => Value }
): IterValue {
  let front = 0;
  let back = items.length;
  const take = (index: number): Value => {
    const value = items[index];
    items[index] = MOVED;
    return projection ? projection.take(value) : value;
  };
  const iter = new IterValue(
    () => (front < back ? take(front++) : DONE),
    () => (front < back ? take(--back) : DONE),
    () => back - front,
    canReachTurtle(storageType) || canHoldGuard(storageType) ? [items] : []
  );
  const remaining = (): Value[] => items.slice(front, back);
  iter.rest = projection ? () => remaining().map(projection.view) : remaining;
  iter.takeOwnedRest = (needsDrop) => {
    iter.roots.length = 0;
    return needsDrop ? remaining() : [];
  };
  iter.ownedItemType = storageType;
  iter.fork = () => {
    allocateCollectionSnapshot(back - front);
    return withPartialClone(
      () => storageType,
      false,
      (cloned) => {
        for (let index = front; index < back; index++) cloned.push(cloneValue(storageType, items[index]));
        return ownedIter(cloned, storageType, projection);
      }
    );
  };
  return iter;
}

export function ownedVecIter(items: Value[], element: Type): IterValue {
  const iter = ownedIter(items, element);
  recordVecIteratorBuffer(iter, items, element);
  return iter;
}

export function sliceIter(slice: Value, places: boolean): IterValue {
  const { base, start } = sliceBase(slice);
  const length = sliceLength(slice);
  return arrayIter(base, start, start + length, places ? (i) => new ElementPlace(base, i) : (i) => base[i]);
}

type IteratorContext = LayoutContext & { dropper: Dropper };

// code-gauge-allow functionCognitiveComplexity -- One case per kind of iterable type.
export function toIterator(value: Value, from: Type, ctx: IteratorContext): Value {
  const t = normalize(shallow(from));
  const dynamic = deref(value);
  if (t.kind === 'ref' && t.mutable && dynamic instanceof IterValue) return borrowedView(dynamic);
  if (value instanceof IterValue) return value;
  if (dynamic instanceof DynValue) {
    const iter = toIterator(deref(dynamic.value), dynamic.type, ctx);
    return t.kind === 'ref' && iter instanceof IterValue ? borrowedView(iter) : iter;
  }
  if (t.kind === 'opaque' && t.opaque.hidden) return toIterator(value, t.opaque.hidden, ctx);
  if (t.kind === 'array') return ownedIter(sliceItems(value), t.elem);
  if (t.kind === 'ref') {
    const target = normalize(shallow(t.target));
    const v = t.mutable ? (deref(value) as Value) : value;
    if (target.kind === 'array' || target.kind === 'slice') return sliceIter(v, t.mutable);
    if (target.kind === 'adt') {
      const iter = collectionIter(target, v, t.mutable ? 'mut' : 'ref', ctx);
      if (iter) return iter;
    }
  }
  if (t.kind === 'adt') {
    const iter = collectionIter(t, value, 'value', ctx);
    if (iter) return iter;
  }
  throw new Error(`Cannot iterate ${t.kind}`);
}

function collectionIter(
  type: Type & { kind: 'adt' },
  value: Value,
  mode: 'value' | 'ref' | 'mut',
  ctx: IteratorContext
): Value | undefined {
  switch (type.def.builtin) {
    case 'Box': {
      return boxedIterator(normalize(shallow(type.args[0])), value, mode, ctx);
    }
    case 'Vec':
    case 'BinaryHeap': {
      return mode === 'value' ? ownedIter(value as Value[], type.args[0]) : sliceIter(value, mode === 'mut');
    }
    case 'VecDeque': {
      return dequeIterator(ctx, value as Value[], type.args[0], mode);
    }
    case 'HashMap':
    case 'BTreeMap': {
      return mapIter(value as MapValue, mode, type.args);
    }
    case 'HashSet':
    case 'BTreeSet': {
      return setIter(value as SetValue, type.args[0], mode === 'value');
    }
    case 'Range':
    case 'RangeInclusive':
    case 'RangeFrom': {
      // A range iterates by advancing itself, which a `&mut` of it does in place.
      return mode === 'ref' ? undefined : rangeIterator(value as RangeValue, type.args[0]);
    }
    case 'Option':
    case 'Result': {
      return mode === 'value'
        ? ownedOutcomeIter(value as EnumValue, type.args, ctx.dropper)
        : outcomeIter(value as EnumValue, mode);
    }
    case 'Iter': {
      return mode === 'value' ? undefined : value;
    }
    default: {
      return undefined;
    }
  }
}

function boxedIterator(
  content: Type,
  value: Value,
  mode: 'value' | 'ref' | 'mut',
  ctx: IteratorContext
): Value | undefined {
  if (content.kind === 'slice' || (content.kind === 'array' && mode !== 'value')) {
    return mode === 'value' ? ownedIter(sliceItems(value), content.elem) : sliceIter(value, mode === 'mut');
  }
  return content.kind === 'adt' ? collectionIter(content, value, mode, ctx) : undefined;
}

/** A map's entries as tuples, in key order for a `BTreeMap`; `mut` yields places for the values. */
export function mapIter(map: MapValue, mode: 'value' | 'ref' | 'mut', types: Type[]): IterValue {
  const entries = map.entries.snapshot();
  const item: Type = { kind: 'tuple', elems: types };
  if (mode === 'value') return ownedIter(entries, item);
  return snapshotIter(entries, item, (entry) => [entry[0], mode === 'mut' ? new ElementPlace(entry, 1) : entry[1]]);
}

export function snapshotIter<T extends Value>(
  items: T[],
  storageType: Type,
  read: (item: T) => Value = (item) => item
): IterValue {
  return arrayIter(items, 0, items.length, (index) => read(items[index]), storageType);
}

export function setIter(set: SetValue, item: Type, owned = false): IterValue {
  const values = set.entries.snapshot();
  return owned ? ownedIter(values, item) : snapshotIter(values, item);
}

/**
 * The iterator a method of std's iterators is called on: one a `&mut` reaches (`(&mut it).take(2)`, `it.next()`) is
 * borrowed, so what the method leaves stays its owner's.
 */
function iterOf(value: Value): IterValue {
  const iter = deref(value) as IterValue;
  return isPlace(value) ? borrowedView(iter) : iter;
}

export function nextOf(iter: IterValue): Next {
  if (iter.peeked && iter.peeked.length > 0) return iter.peeked.shift() as Next;
  return iter.next();
}

export function nextForFold(iter: IterValue): Next {
  if (iter.peeked?.length) return iter.peeked.shift() as Next;
  return (iter.foldNext ?? iter.next)();
}

export function extendedValue(target: Type, item: Type): (value: Value) => Value {
  const source = normalize(shallow(item));
  return source.kind === 'ref' && sameType(source.target, target) && needsCopy(target)
    ? (value) => copyRepresentation(value, target)
    : (value) => value;
}

function nthBack(ctx: NativeContext, iter: IterValue, n: bigint): Next {
  return iter.nthBack ? iter.nthBack(n) : nthItem(ctx, n, () => iter.nextBack!(), ctx.typeArgs[0]);
}

/** The `n`th element of an iterator, of the item type `ctx.typeArgs[0]`; those it passes go at once, as std's do. */
function nth(ctx: NativeContext, iter: IterValue, n: bigint): Next {
  if (iter.nth && !iter.peeked?.length) return iter.nth(n);
  return nthItem(ctx, n, () => nextOf(iter), ctx.typeArgs[0]);
}

function nthItem(ctx: NativeContext, n: bigint, next: () => Next, itemType?: Type): Next {
  for (let index = 0n; index < n; index++) {
    ctx.runtime.spend();
    const item = next();
    if (item === DONE) return DONE;
    if (itemType) ctx.interp.dropper.drop(item, itemType);
  }
  return next();
}

export function lengthOf(iter: IterValue): bigint {
  return BigInt(iter.remaining?.() ?? 0) + BigInt(iter.peeked?.filter((item) => item !== DONE).length ?? 0);
}

export function iteratorLowerBound(iter: IterValue, shape?: Type): bigint {
  if (iter.sizeHintLower) return shorterLength(iter.sizeHintLower(), intMax('usize'));
  if (!shape || iteratorCapability(shape, 'exact') === 'yes') return lengthOf(iter);
  const t = normalize(shallow(shape));
  if (t.kind !== 'adt') return 0n;
  return shorterLength(lowerBoundOfShape(iter, t), intMax('usize'));
}

function lowerBoundOfShape(iter: IterValue, shape: Extract<Type, { kind: 'adt' }>): bigint {
  const { name } = shape.def;
  if (name === 'RangeShape' || name === 'RangeInclusiveShape') return lengthOf(iter);
  if (name === 'RangeFromShape' || name === 'RepeatShape' || name === 'RepeatWithShape') return intMax('usize');
  if (name === 'CharsShape' || name === 'CharIndicesShape') {
    const bytes = iter.remainingTextBytes?.() ?? 0;
    return BigInt(Math.ceil(bytes / 4)) + BigInt(iter.peeked?.filter((item) => item !== DONE).length ?? 0);
  }
  const source = iter.roots[0];
  if (!(source instanceof IterValue) || (!PRESERVES_LOWER_BOUND.has(name) && !SIZED_ADAPTERS.has(name))) return 0n;
  const first = iteratorLowerBound(source, shape.args[0]);
  return adapterLowerBound(iter, name, first, shape.args[1]);
}

const PRESERVES_LOWER_BOUND = new Set([
  'MapShape',
  'InspectShape',
  'RevShape',
  'EnumerateShape',
  'CopiedShape',
  'ClonedShape',
  'ByRefShape',
  'PeekableShape',
]);

const SIZED_ADAPTERS = new Set(['FuseShape', 'TakeShape', 'SkipShape', 'StepByShape', 'ZipShape']);

function adapterLowerBound(iter: IterValue, name: string, first: bigint, otherShape?: Type): bigint {
  if (PRESERVES_LOWER_BOUND.has(name)) return first;
  const state = iter.roots[1] as
    | {
        second?: IterValue;
        left?: bigint;
        toSkip?: bigint;
        done?: boolean;
        step?: bigint;
        first?: boolean;
      }
    | undefined;
  if (name === 'FuseShape') return state?.done ? 0n : first;
  if (name === 'TakeShape' && state?.left !== undefined) return shorterLength(first, state.left);
  if (name === 'SkipShape' && state?.toSkip !== undefined) return positiveLength(first - state.toSkip);
  if (name === 'StepByShape' && state?.step) return (first + (state.first ? state.step - 1n : 0n)) / state.step;
  if (name === 'ZipShape' && state?.second) {
    const second = iteratorLowerBound(state.second, otherShape);
    return shorterLength(first, second);
  }
  return 0n;
}

function positiveLength(length: bigint): bigint {
  return length > 0n ? length : 0n;
}

function shorterLength(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

function dropCollected(ctx: NativeContext, items: Value[], elem: Type): void {
  dropEach(
    items.entries(),
    ([index, item]) => {
      items[index] = MOVED;
      ctx.interp.dropper.drop(item, elem);
    },
    ctx.frame
  );
}

function withCollected(ctx: NativeContext, elem: Type, fill: (items: Value[]) => void): Value[] {
  const items: Value[] = [];
  return ctx.runtime.withRoots(items, () => {
    onPanic(
      ctx,
      () => fill(items),
      () => dropCollected(ctx, items, elem)
    );
    return items;
  });
}

function collectAll(ctx: NativeContext, iter: IterValue, elem: Type, fold: boolean): Value[] {
  const source = fold ? foldingView(iter) : iter;
  return withCollected(ctx, elem, (items) => {
    for (;;) {
      ctx.runtime.spend();
      const item = nextOf(source);
      if (item === DONE) return;
      items.push(item);
      if (items.length > 1_000_000) ctx.runtime.allocate(items.length);
    }
  });
}

/** The operations of an adapter over its source, which `fork` builds again over a copy of the source. */
interface AdapterParts {
  next: () => Next;
  nextBack?: () => Next;
  remaining?: () => number | bigint;
  sizeHintLower?: () => bigint;
  trustedSizeHint?: boolean;
}

class IteratorCallback {
  constructor(
    private readonly ctx: NativeContext,
    readonly value: Value,
    readonly type: Type,
    private readonly ownsValue = false
  ) {}

  clone(): IteratorCallback {
    return new IteratorCallback(this.ctx, cloneValue(this.type, this.value), this.type, true);
  }

  attach(iter: IterValue): void {
    if (this.ownsValue) (iter.releases ??= []).push(() => this.ctx.interp.dropper.drop(this.value, this.type));
  }
}

class ScanState extends CellPlace {
  constructor(
    private readonly ctx: NativeContext,
    value: Value
  ) {
    super(value);
  }

  get type(): Type {
    return this.ctx.typeArgs[2];
  }

  clone(): ScanState {
    return new ScanState(this.ctx, cloneValue(this.type, this.value));
  }

  attach(iter: IterValue): void {
    (iter.releases ??= []).push(() => {
      const owned = this.value;
      this.value = MOVED;
      this.ctx.interp.dropper.drop(owned, this.type);
    });
  }
}

/**
 * An adapter of a source iterator whose own state (`state`, copied for clones) and the source decide its elements;
 * each clone advances its own copy of those fields.
 */
function adapter<S extends object>(
  source: IterValue,
  state: S,
  parts: (source: IterValue, state: S) => AdapterParts,
  folds = false
): IterValue {
  const { next, nextBack, remaining, sizeHintLower, trustedSizeHint } = parts(source, state);
  const iter = new IterValue(next, nextBack, remaining, [source, state]);
  iter.sizeHintLower = sizeHintLower;
  iter.trustedSizeHint = trustedSizeHint;
  iter.stateRoots = () =>
    Object.values(state).map((value: unknown) => (value instanceof IteratorCallback ? value.value : value));
  // An adapter whose `fold` folds its source (`Map`, `Filter`, ...) takes its source's elements as it folds.
  if (folds && source.foldNext) iter.foldNext = parts(foldingView(source), state).next;
  iter.fork = () => forkAdapter(source, state, (src, copied) => adapter(src, copied, parts, folds));
  // Its source and the iterators its state holds go with the adapter (`into_iter().map(..)` dropped early).
  iter.adapterSource = source;
  iter.adapterState = state;
  for (const part of Object.values(state)) {
    if (part instanceof IteratorCallback || part instanceof ScanState) part.attach(iter);
  }
  return iter;
}

/** Clones an adapter's fields in declaration order. Until the adapter exists, the initialized fields own their copies. */
function forkAdapter<I extends IterValue | undefined, S extends object>(
  source: I,
  state: S,
  build: (source: I, state: S) => IterValue
): IterValue {
  const types: (Type | 'iterator')[] = [];
  return withPartialClone(
    (index) => types[index],
    true,
    (initialized) => {
      const copyIter = (iter: IterValue): IterValue => {
        const copied = cloneIterator(iter);
        if (copied !== iter) {
          initialized.push(copied);
          types.push('iterator');
        }
        return copied;
      };
      const src = (source && copyIter(source)) as I;
      const fields = Object.entries(state).map(([name, part]: [string, unknown]) => {
        if (part instanceof IterValue) return [name, copyIter(part)];
        if (part instanceof IteratorCallback || part instanceof ScanState) {
          const copied = part.clone();
          initialized.push(copied.value);
          types.push(copied.type);
          return [name, copied];
        }
        return [name, part];
      });
      return build(src, Object.fromEntries(fields) as S);
    }
  );
}

/** The iterator as a fold takes it: its pushed-back elements, then its `foldNext`. */
export function foldingView(iter: IterValue): IterValue {
  return new IterValue(
    () => nextForFold(iter),
    iter.nextBack,
    () => lengthOf(iter)
  );
}

function mapped(
  source: IterValue,
  map: (item: Value, callback: Value) => Next,
  callback?: IteratorCallback
): IterValue {
  return adapter(
    source,
    { callback },
    (src, state) => {
      const take = (item: Next): Next => (item === DONE ? DONE : map(item, state.callback?.value));
      return {
        next: () => take(nextOf(src)),
        nextBack: src.nextBack && (() => take(src.nextBack!())),
        remaining: src.remaining,
      };
    },
    true
  );
}

function picked(
  ctx: NativeContext,
  source: IterValue,
  callback: IteratorCallback,
  pick: (item: Value, callback: Value) => Next
): IterValue {
  const find = (take: () => Next, f: Value): Next => {
    for (;;) {
      ctx.runtime.spend();
      const item = take();
      if (item === DONE) return DONE;
      const result = pick(item, f);
      if (result !== DONE) return result;
    }
  };
  return adapter(
    source,
    { callback },
    (src, state) => ({
      next: () => find(() => nextOf(src), state.callback.value),
      nextBack: src.nextBack && (() => find(src.nextBack!, state.callback.value)),
    }),
    true
  );
}

function takeWhile(ctx: NativeContext, source: IterValue, callback: IteratorCallback): IterValue {
  return adapter(source, { callback, done: false }, (src, state) => ({
    next: () => {
      if (state.done) return DONE;
      const item = nextOf(src);
      if (item === DONE) return DONE;
      if (truthy(callBorrowingItem(ctx, state.callback.value, item))) return item;
      state.done = true;
      dropItem(ctx, item);
      return DONE;
    },
  }));
}

export function dropItem(ctx: NativeContext, item: Value): void {
  ctx.interp.dropper.drop(item, ctx.typeArgs[0]);
}

function callBorrowingItem(ctx: NativeContext, callback: Value, item: Value): Value {
  return onPanic(
    ctx,
    () => call(ctx, callback, [item]),
    () => dropItem(ctx, item)
  );
}

function truthy(value: Value): boolean {
  return deref(value) as boolean;
}

function optionValue(value: Value): Next {
  const result = deref(value) as EnumValue;
  return result.variant === 1 ? result.fields[0] : DONE;
}

/**
 * Flattens an iterator of iterables as `flat_map` and `flatten` do: an inner iterator for the front and one for the
 * back, which each end falls back on once the outer iterator runs out.
 */
function flattened(
  ctx: NativeContext,
  source: IterValue,
  inner: (item: Value, callback: Value) => IterValue,
  innerType: Type,
  callback?: IteratorCallback
): IterValue {
  const outerShape = ctx.typeArgs[1];
  const innerShape = intoIterShape(ctx.interp.program, innerType);
  const type = normalize(shallow(innerType));
  const array = type.kind === 'ref' ? normalize(shallow(type.target)) : type;
  const fixed = array.kind === 'array' ? BigInt(array.len) : undefined;
  const lower = (active: IterValue | undefined): bigint => (active ? iteratorLowerBound(active, innerShape) : 0n);
  return adapter<FlattenState>(
    source,
    { front: undefined, back: undefined, outerDone: false, callback },
    (src, state) => ({
      next: () => takeFlattened(ctx, src, state, 'front', inner),
      nextBack: src.nextBack && (() => takeFlattened(ctx, src, state, 'back', inner)),
      sizeHintLower: () =>
        lower(state.front) +
        lower(state.back) +
        (state.outerDone || fixed === undefined ? 0n : fixed * iteratorLowerBound(src, outerShape)),
      trustedSizeHint: fixed !== undefined && (source.trustedSizeHint || isTrustedLen(outerShape)),
    })
  );
}

type End = 'front' | 'back';

interface FlattenState {
  front: IterValue | undefined;
  back: IterValue | undefined;
  outerDone: boolean;
  callback: IteratorCallback | undefined;
}

function takeFlattened(
  ctx: NativeContext,
  source: IterValue,
  state: FlattenState,
  end: End,
  inner: (item: Value, callback: Value) => IterValue
): Next {
  for (;;) {
    ctx.runtime.spend();
    const item = takeInner(ctx, state, end);
    if (item !== DONE) return item;
    const next = state.outerDone ? DONE : fromEnd(source, end);
    if (next === DONE) {
      state.outerDone = true;
      return takeInner(ctx, state, end === 'front' ? 'back' : 'front', end);
    }
    state[end] = inner(next, state.callback?.value);
  }
}

function fromEnd(iter: IterValue, end: End): Next {
  return end === 'front' ? nextOf(iter) : iter.nextBack!();
}

function takeInner(ctx: NativeContext, state: Pick<FlattenState, End>, slot: End, direction = slot): Next {
  const current = state[slot];
  if (!current) return DONE;
  const item = fromEnd(current, direction);
  if (item === DONE) {
    state[slot] = undefined;
    ctx.runtime.withRoots([current], () => ctx.interp.dropper.dropRest(current));
  }
  return item;
}

function chained(ctx: NativeContext, state: Pick<FlattenState, End>): IterValue {
  const next = (end: End, other: End): Next => {
    const item = takeInner(ctx, state, end);
    const rest = state[other];
    return item === DONE && rest ? fromEnd(rest, end) : item;
  };
  const iter = new IterValue(
    () => next('front', 'back'),
    () => next('back', 'front')
  );
  iter.adapterState = state;
  iter.stateRoots = () => Object.values(state);
  iter.fork = () => forkAdapter(undefined, state, (_, copy) => chained(ctx, copy));
  const [item, frontShape, backShape] = ctx.typeArgs;
  iter.sizeHintLower = () =>
    (state.front ? iteratorLowerBound(state.front, frontShape) : 0n) +
    (state.back ? iteratorLowerBound(state.back, backShape) : 0n);
  return described(iter, (show) => {
    const part = (from: IterValue | undefined, shape: Type): DebugPart =>
      optionPart(from && ((indent, sink) => iteratorDebug(from, item, shape, show, indent, sink)));
    return fieldsPart('Chain', [
      ['a', part(state.front, frontShape)],
      ['b', part(state.back, backShape)],
    ]);
  });
}

function innerIter(ctx: NativeContext, value: Value, type: Type): IterValue {
  return ctx.interp.toIter(value, type) as IterValue;
}

define({
  // The provided `size_hint`: std's `(0, None)` for the program's iterator that does not override it. Those of std's
  // iterators and adapters are not reproduced. `&mut I` and `Box<I>` forward to `I`'s, as std's impls for them do.
  'Iterator::size_hint': ([self], ctx) => {
    const forwarded = forwardedIterator(ctx.typeArgs[0]);
    if (forwarded) {
      const method = ctx.interp.program.traitDef('Iterator').methods.get('size_hint');
      return ctx.interp.callFn(method!, [forwarded], [deref(self)], undefined, ctx.span, ctx.frame);
    }
    if (isUserIterator(ctx.typeArgs[0])) return [0n, none(ctx)];
    return unsupportedAtRun(ctx, '標準ライブラリの反復子の size_hint');
  },
  // `Iterator::next` of an iterator of std, which a type parameter or an opaque type bounded by `Iterator` reaches.
  'Iterator::next': ([self], ctx) => {
    // The program's iterator in a `Box` advances where it is, so a `next` that replaces `*self` keeps its state.
    const lent = innerUserIterator(ctx.typeArgs[0]) ? ctx.interp.toIter(self, ref(ctx.typeArgs[0], true)) : undefined;
    const item = nextOf(iterOf(lent ?? ctx.interp.toIter(deref(self), ctx.typeArgs[0])));
    return option(ctx, item === DONE ? undefined : item, item !== DONE);
  },
  'IterImpl<_, _>::next': ([self], ctx) => {
    const item = nextOf(iterOf(self));
    return option(ctx, item === DONE ? undefined : item, item !== DONE);
  },
  'IterImpl<_, _>::next_back': ([self], ctx) => {
    const item = iterOf(self).nextBack!();
    return option(ctx, item === DONE ? undefined : item, item !== DONE);
  },
  'IterImpl<_, _>::map': ([self, f], ctx) =>
    mapped(
      iterOf(self),
      (item, callback) => call(ctx, callback, [item]),
      new IteratorCallback(ctx, f, ctx.typeArgs[3])
    ),
  'IterImpl<_, _>::filter': ([self, f], ctx) =>
    picked(ctx, iterOf(self), new IteratorCallback(ctx, f, ctx.typeArgs[2]), (item, callback) => {
      if (truthy(callBorrowingItem(ctx, callback, item))) return item;
      // The element `filter` rejects goes at once.
      ctx.interp.dropper.drop(item, ctx.typeArgs[0]);
      return DONE;
    }),
  'IterImpl<_, _>::filter_map': ([self, f], ctx) =>
    adapterDebug(
      ctx,
      'FilterMap',
      picked(ctx, iterOf(self), new IteratorCallback(ctx, f, ctx.typeArgs[3]), (item, callback) =>
        optionValue(call(ctx, callback, [item]))
      )
    ),
  'IterImpl<_, _>::map_while': ([self, f], ctx) =>
    adapterDebug(
      ctx,
      'MapWhile',
      mapped(
        iterOf(self),
        (item, callback) => optionValue(call(ctx, callback, [item])),
        new IteratorCallback(ctx, f, ctx.typeArgs[3])
      )
    ),
  'IterImpl<_, _>::take_while': ([self, f], ctx) => {
    const iter = takeWhile(ctx, iterOf(self), new IteratorCallback(ctx, f, ctx.typeArgs[2]));
    return adapterDebug(ctx, 'TakeWhile', iter, (_show, target) => [
      ['flag', numberPart((target.roots[1] as { done: boolean }).done)],
    ]);
  },
  'IterImpl<_, _>::flat_map': ([self, f], ctx) => {
    const iter = flattened(
      ctx,
      iterOf(self),
      (item, callback) => innerIter(ctx, call(ctx, callback, [item]), ctx.typeArgs[2]),
      ctx.typeArgs[2],
      new IteratorCallback(ctx, f, ctx.typeArgs[3])
    );
    return flattenDebug(ctx, 'FlatMap', iter, ctx.typeArgs[2]);
  },
  'IterImpl<_, _>::flatten': ([self], ctx) => {
    const iter = flattened(ctx, iterOf(self), (item) => innerIter(ctx, item, ctx.typeArgs[0]), ctx.typeArgs[0]);
    return flattenDebug(ctx, 'Flatten', iter, ctx.typeArgs[0]);
  },
  'IterImpl<_, _>::enumerate': ([self]) =>
    adapter(
      iterOf(self),
      { index: 0n },
      (src, state) => ({
        next: () => {
          const item = nextOf(src);
          return item === DONE ? DONE : [state.index++, item];
        },
        nextBack: () => {
          const total = state.index + lengthOf(src);
          const item = src.nextBack!();
          return item === DONE ? DONE : [total - 1n, item];
        },
        remaining: () => lengthOf(src),
      }),
      true
    ),
  'IterImpl<_, _>::zip': ([self, other], ctx) =>
    zipped(ctx, iterOf(self), iterOf(other), [ctx.typeArgs[1], ctx.typeArgs[3]], [ctx.typeArgs[0], ctx.typeArgs[2]]),
  'std::iter::zip': ([a, b], ctx) =>
    zipped(ctx, iterOf(a), iterOf(b), [ctx.typeArgs[2], ctx.typeArgs[3]], [ctx.typeArgs[0], ctx.typeArgs[1]]),
  'IterImpl<_, _>::chain': ([self, other], ctx) => chained(ctx, { front: iterOf(self), back: iterOf(other) }),
  'IterImpl<_, _>::rev': ([self]) =>
    adapter(iterOf(self), {}, (src) => ({
      next: () => src.nextBack!(),
      nextBack: () => nextOf(src),
      remaining: src.remaining,
    })),
  'IterImpl<_, _>::take': ([self, n], ctx) =>
    adapter(iterOf(self), { left: n as bigint }, (src, state) => ({
      next: () => {
        if (state.left <= 0n) return DONE;
        state.left--;
        return nextOf(src);
      },
      // `Take::next_back` drops the elements past its count from the back first.
      nextBack: () => {
        if (state.left <= 0n) return DONE;
        const left = state.left--;
        return nthBack(ctx, src, positiveLength(lengthOf(src) - left));
      },
      remaining: () => shorterLength(state.left, lengthOf(src)),
    })),
  'IterImpl<_, _>::skip': ([self, n], ctx) =>
    adapter(iterOf(self), { toSkip: n as bigint }, (src, state) => ({
      next: () => {
        if (state.toSkip > 0n) {
          const skip = state.toSkip;
          state.toSkip = 0n;
          return nth(ctx, src, skip);
        }
        return nextOf(src);
      },
      nextBack: () => (lengthOf(src) > state.toSkip ? src.nextBack!() : DONE),
      remaining: () => positiveLength(lengthOf(src) - state.toSkip),
    })),
  'IterImpl<_, _>::skip_while': ([self, f], ctx) => {
    const state = { skipping: true, callback: new IteratorCallback(ctx, f, ctx.typeArgs[2]) };
    const iter = adapter(iterOf(self), state, (src, st) => ({
      next: () => {
        for (;;) {
          ctx.runtime.spend();
          const item = nextOf(src);
          if (item === DONE) return DONE;
          if (st.skipping && truthy(callBorrowingItem(ctx, st.callback.value, item))) {
            dropItem(ctx, item);
            continue;
          }
          st.skipping = false;
          return item;
        }
      },
    }));
    return adapterDebug(ctx, 'SkipWhile', iter, (_show, target) => [
      ['flag', numberPart(!(target.roots[1] as typeof state).skipping)],
    ]);
  },
  'IterImpl<_, _>::step_by': ([self, n], ctx) => {
    const step = n as bigint;
    if (step === 0n) libraryPanic(ctx, 'assertion failed: step != 0', 'core/src/iter/adapters/step_by.rs:36:9');
    return adapter(iterOf(self), { first: true, step }, (src, state) => ({
      next: () => {
        const skip = state.first ? 0n : step - 1n;
        state.first = false;
        return nth(ctx, src, skip);
      },
      // `StepBy::next_back_index`: the elements after the last one the steps reach are dropped from the back.
      nextBack: () => {
        const rem = lengthOf(src) % step;
        const index = state.first ? (rem === 0n ? step - 1n : rem - 1n) : rem;
        return nthBack(ctx, src, index);
      },
      remaining: () => {
        const length = lengthOf(src);
        return (length + (state.first ? step - 1n : 0n)) / step;
      },
    }));
  },
  'IterImpl<_, _>::peekable': ([self]) =>
    adapter(iterOf(self), {}, (src) => ({
      next: () => nextOf(src),
      nextBack: () => {
        // `Peekable::next_back` takes from the back of what it has not peeked, then the peeked element.
        const peeked = src.peeked;
        if (peeked && peeked.length > 0 && peeked[0] === DONE) return DONE;
        const item = src.nextBack!();
        if (item !== DONE || !peeked || peeked.length === 0) return item;
        return peeked.shift() as Next;
      },
      remaining: () => lengthOf(src),
    })),
  'IterImpl<_, _>::fuse': ([self]) =>
    adapter(iterOf(self), { done: false }, (src, state) => ({
      next: () => {
        if (state.done) return DONE;
        const item = nextOf(src);
        if (item === DONE) state.done = true;
        return item;
      },
      nextBack: () => {
        if (state.done) return DONE;
        const item = src.nextBack!();
        if (item === DONE) state.done = true;
        return item;
      },
      remaining: () => (state.done ? 0 : lengthOf(src)),
    })),
  // `by_ref` lends the iterator as `&mut`, through which the adapters after it advance the same iterator.
  'IterImpl<_, _>::by_ref': ([self]) => self,
  'Range<_>::by_ref': ([self]) => self,
  'RangeInclusive<_>::by_ref': ([self]) => self,
  'RangeFrom<_>::by_ref': ([self]) => self,
  'IterImpl<_, _>::into_iter': ([self]) => iterOf(self),
  'IterImpl<_, PeekableShape<_, _>>::peek': ([self], ctx) => {
    const iter = peekSource(self);
    iter.peekedType = ctx.typeArgs[0];
    iter.peeked ??= [];
    if (iter.peeked.length === 0) iter.peeked.push(iter.next());
    const item = iter.peeked[0];
    return option(ctx, item === DONE ? undefined : item, item !== DONE);
  },
  'IterImpl<_, PeekableShape<_, _>>::next_if': ([self, f], ctx) => {
    const iter = peekSource(self);
    const item = nextOf(iter);
    if (item !== DONE && truthy(callBorrowingItem(ctx, f, item))) return some(ctx, item);
    // What is not taken, the end included, is what the next call sees.
    iter.peekedType = ctx.typeArgs[0];
    iter.peeked ??= [];
    iter.peeked.unshift(item);
    return none(ctx);
  },
  'IterImpl<_, _>::inspect': ([self, f], ctx) =>
    adapterDebug(
      ctx,
      'Inspect',
      mapped(
        iterOf(self),
        (item, callback) => {
          callBorrowingItem(ctx, callback, item);
          return item;
        },
        new IteratorCallback(ctx, f, ctx.typeArgs[2])
      )
    ),
  'IterImpl<_, _>::cycle': ([self], ctx) => {
    // `Cycle` keeps a clone of the iterator as it was, which it clones again to go round once more.
    const current = iterOf(self);
    const iter = adapter(cloneIterator(current), { current }, (original, state) => ({
      sizeHintLower: () => (iteratorLowerBound(original, ctx.typeArgs[1]) > 0n ? intMax('usize') : 0n),
      next: () => {
        ctx.runtime.spend();
        const item = nextOf(state.current);
        if (item !== DONE) return item;
        const previous = state.current;
        state.current = cloneIterator(original);
        ctx.interp.dropper.dropRest(previous);
        return nextOf(state.current);
      },
    }));
    // `Cycle` shows the iterator as it was and the one it takes from now.
    const [item, shape] = ctx.typeArgs;
    return described(iter, (show, _item, target) => {
      const original = target.roots[0] as IterValue;
      const state = target.roots[1] as { current: IterValue };
      const part =
        (from: IterValue): DebugPart =>
        (indent, sink) =>
          iteratorDebug(from, item, shape, show, indent, sink);
      return fieldsPart('Cycle', [
        ['orig', part(original)],
        ['iter', part(state.current)],
      ]);
    });
  },
  'IterImpl<_, _>::scan': ([self, initial, f], ctx) => {
    const state = { callback: new IteratorCallback(ctx, f, ctx.typeArgs[4], true), place: new ScanState(ctx, initial) };
    const iter = adapter(iterOf(self), state, (src, current) => ({
      next: () => {
        const item = nextOf(src);
        return item === DONE ? DONE : optionValue(call(ctx, current.callback.value, [current.place, item]));
      },
    }));
    return adapterDebug(ctx, 'Scan', iter, (show, target) => [
      ['state', (indent, sink) => show((target.roots[1] as typeof state).place.value, ctx.typeArgs[2], indent, sink)],
    ]);
  },
});

/**
 * Sets how `{:?}` writes an adapter of the iterator its method was called on (`T` and `S` of `IterImpl<T, S>`): its
 * name, the iterator it adapts as `iter`, then its own fields.
 */
function adapterDebug(
  ctx: NativeContext,
  name: string,
  iter: IterValue,
  fields: (show: DebugValue, target: IterValue) => [string, DebugPart][] = () => []
): IterValue {
  const [item, shape] = ctx.typeArgs;
  return described(iter, (show, _item, target) => {
    const source = target.roots[0] as IterValue;
    return fieldsPart(name, [
      ['iter', (indent, sink) => iteratorDebug(source, item, shape, show, indent, sink)],
      ...fields(show, target),
    ]);
  });
}

/**
 * `{:?}` of `Flatten` and `FlatMap`: their `FlattenCompat` of the fused outer iterator (in a `Map` for `FlatMap`) and
 * the inner iterators at the front and the back, of the iterables of type `inner`.
 */
function flattenDebug(ctx: NativeContext, name: string, iter: IterValue, inner: Type): IterValue {
  const [outerItem, outerShape] = ctx.typeArgs;
  const innerShape = intoIterShape(ctx.interp.program, inner) as Type;
  return described(iter, (show, item, target) => {
    const source = target.roots[0] as IterValue;
    const state = target.roots[1] as FlattenState;
    const outer: DebugPart = (indent, sink) => iteratorDebug(source, outerItem, outerShape, show, indent, sink);
    const fused = name === 'FlatMap' ? fieldsPart('Map', [['iter', outer]]) : outer;
    const innerPart = (from: IterValue | undefined): DebugPart =>
      optionPart(from && ((indent, sink) => iteratorDebug(from, item, innerShape, show, indent, sink)));
    const compat = fieldsPart('FlattenCompat', [
      ['iter', fieldsPart('Fuse', [['iter', optionPart(state.outerDone ? undefined : fused)]])],
      ['frontiter', innerPart(state.front)],
      ['backiter', innerPart(state.back)],
    ]);
    return fieldsPart(name, [['inner', compat]]);
  });
}

function peekSource(self: Value): IterValue {
  return (deref(self) as IterValue).roots[0] as IterValue;
}

/**
 * Zips two iterators. From the back, it first drops the longer one's extra elements from its back, as `Zip`'s
 * `next_back` does. When both are `TrustedRandomAccess`, `next` stops at the shorter one's end without taking from the
 * longer one, as `Zip`'s specialization for them reads by index.
 */
// code-gauge-allow functionCognitiveComplexity -- Follows `Zip`'s `next` and `next_back`.
function zipped(
  ctx: NativeContext,
  first: IterValue,
  second: IterValue,
  shapes: [Type, Type],
  items: [Type, Type]
): IterValue {
  const trusted = isTrustedRandomAccess(...shapes);
  const iter = adapter(first, { second }, (src, state) => ({
    next: () => {
      if (trusted && (lengthOf(src) === 0n || lengthOf(state.second) === 0n)) return DONE;
      const a = nextOf(src);
      return a === DONE ? DONE : zipPair(ctx, a, () => nextOf(state.second), items);
    },
    nextBack: () => {
      const lengthA = lengthOf(src);
      const lengthB = lengthOf(state.second);
      if (lengthA > lengthB) skipBack(ctx, src, lengthA - lengthB, items[0]);
      else skipBack(ctx, state.second, lengthB - lengthA, items[1]);
      return zipPair(ctx, src.nextBack!(), state.second.nextBack!, items);
    },
    remaining: () => shorterLength(lengthOf(src), lengthOf(state.second)),
  }));
  iter.fork = () => forkAdapter(first, { second }, (src, state) => zipped(ctx, src, state.second, shapes, items));
  if (isTrustedLen(...shapes)) iter.foldNext = zipFoldNext(ctx, first, second, items);
  // `Zip` of two `TrustedRandomAccessNoCoerce` iterators shows nothing of them.
  const isCopy = (type: Type): boolean => ctx.interp.checker.solver.isCopy(type);
  const indexedFormat = trustedRandomAccess(shapes[0], first, isCopy) && trustedRandomAccess(shapes[1], second, isCopy);
  return described(iter, (show) => {
    if (indexedFormat) return () => 'Zip';
    const part =
      (from: IterValue, index: 0 | 1): DebugPart =>
      (indent, sink) =>
        iteratorDebug(from, items[index], shapes[index], show, indent, sink);
    return fieldsPart('Zip', [
      ['a', part(first, 0)],
      ['b', part(second, 1)],
    ]);
  });
}

function skipBack(ctx: NativeContext, iter: IterValue, count: bigint, type: Type): void {
  for (let skipped = 0n; skipped < count; skipped++) {
    ctx.runtime.spend();
    const item = iter.nextBack!();
    if (item !== DONE) ctx.runtime.withRoots([item], () => ctx.interp.dropper.drop(item, type));
  }
}

/** `Zip`'s `fold` of two `TrustedLen` iterators: as many pairs as its size hint, and no more from the longer. */
function zipFoldNext(ctx: NativeContext, first: IterValue, second: IterValue, items: [Type, Type]): () => Next {
  return () => {
    if (lengthOf(first) === 0n || lengthOf(second) === 0n) return DONE;
    return zipPair(ctx, nextOf(first), () => nextOf(second), items);
  };
}

function zipPair(ctx: NativeContext, first: Next, pull: () => Next, items: [Type, Type]): Next {
  if (first === DONE) {
    const second = pull();
    if (second !== DONE) ctx.runtime.withRoots([second], () => ctx.interp.dropper.drop(second, items[1]));
    return DONE;
  }
  return ctx.runtime.withRoots([first], () => {
    let second: Next;
    try {
      second = pull();
    } catch (error) {
      if (isProgramPanic(error)) {
        ctx.runtime.noteLeaving(error);
        ctx.interp.dropper.drop(first, items[0]);
      }
      throw error;
    }
    if (second !== DONE) return [first, second];
    ctx.interp.dropper.drop(first, items[0]);
    return DONE;
  });
}

const RANDOM_ACCESS_SHAPES = new Set([
  'SliceIterShape',
  'SliceIterMutShape',
  'WindowsShape',
  'ChunksShape',
  'RChunksShape',
  'ChunksExactShape',
  'BytesShape',
  'VecDequeIterShape',
  'VecDequeIterMutShape',
  'CaseMappingShape',
]);

/** The adapters that are `TrustedRandomAccess` when what they adapt is. */
const RANDOM_ACCESS_ADAPTERS = new Set([
  'MapShape',
  'EnumerateShape',
  'CopiedShape',
  'ClonedShape',
  'SkipShape',
  'FuseShape',
  'ZipShape',
]);

const TRUSTED_LEN_SHAPES = new Set([
  ...RANDOM_ACCESS_SHAPES,
  'RangeInclusiveShape',
  'VecIntoIterShape',
  'ArrayIntoIterShape',
  'VecDrainShape',
  'OptionIterShape',
  'VecDequeIntoIterShape',
  'BTreeMapIterShape',
  'BTreeMapIterMutShape',
  'BTreeMapKeysShape',
  'BTreeMapValuesShape',
  'BTreeMapValuesMutShape',
  'BTreeMapIntoIterShape',
  'BTreeMapIntoKeysShape',
  'BTreeMapIntoValuesShape',
  'BTreeSetIterShape',
  'BTreeSetIntoIterShape',
  'RepeatNShape',
  'OnceShape',
  'EmptyShape',
]);

/** The adapters that are `TrustedLen` when what they adapt is; `Skip` and `StepBy` when it is `TrustedRandomAccess`. */
const TRUSTED_LEN_ADAPTERS = new Set([
  'MapShape',
  'EnumerateShape',
  'CopiedShape',
  'ClonedShape',
  'FuseShape',
  'PeekableShape',
  'RevShape',
  'TakeShape',
  'ByRefShape',
  'ZipShape',
  'ChainShape',
]);

/** Whether iterators of these shapes are all `TrustedLen`, which `collect` and `extend` size exactly. */
export function isTrustedLen(...shapes: Type[]): boolean {
  return shapes.every(hasTrustedLen);
}

function hasTrustedLen(shape: Type): boolean {
  const t = normalize(shallow(shape));
  if (t.kind !== 'adt') return false;
  const { name } = t.def;
  if (name === 'RangeShape' || name === 'RangeInclusiveShape') {
    const idx = normalize(shallow(t.args[0]));
    return idx.kind === 'int' || idx.kind === 'char';
  }
  if (TRUSTED_LEN_SHAPES.has(name)) return true;
  if (name === 'SkipShape' || name === 'StepByShape') return isTrustedRandomAccess(t.args[0]);
  if (!TRUSTED_LEN_ADAPTERS.has(name)) return false;
  return isTrustedLen(...(name === 'ZipShape' || name === 'ChainShape' ? t.args : [t.args[0]]));
}

function isTrustedRandomAccess(...shapes: Type[]): boolean {
  return shapes.every((shape) => trustedRandomAccess(shape));
}

function trustedRandomAccess(shape: Type, source?: IterValue, isCopy?: (type: Type) => boolean): boolean {
  const t = normalize(shallow(shape));
  if (t.kind !== 'adt') return false;
  const { name } = t.def;
  if (RANDOM_ACCESS_SHAPES.has(name)) return true;
  if (name === 'RangeShape') {
    const idx = normalize(shallow(t.args[0]));
    return idx.kind === 'int' && !idx.name.endsWith('128');
  }
  // Zip uses TrustedRandomAccessNoCoerce. The owned iterators implement it only for Copy items.
  if (name === 'VecIntoIterShape' || name === 'ArrayIntoIterShape') {
    return Boolean(source?.ownedItemType && isCopy?.(source.ownedItemType));
  }
  if (!RANDOM_ACCESS_ADAPTERS.has(name)) return false;
  const inner = source?.roots[0] as IterValue | undefined;
  if (!trustedRandomAccess(t.args[0], inner, isCopy)) return false;
  if (name !== 'ZipShape') return true;
  const other = (source?.roots[1] as { second: IterValue } | undefined)?.second;
  return trustedRandomAccess(t.args[1], other, isCopy);
}

function each<T>(
  ctx: NativeContext,
  iter: IterValue,
  f: (item: Value, index: number) => T | undefined,
  direction: 'next' | 'fold' | 'back' = 'next'
): T | undefined {
  const source = direction === 'fold' ? foldingView(iter) : iter;
  for (let index = 0; ; index++) {
    ctx.runtime.spend();
    const item = direction === 'back' ? source.nextBack!() : nextOf(source);
    if (item === DONE) return undefined;
    const result = f(item, index);
    if (result !== undefined) return result;
  }
}

function withAccumulator(ctx: NativeContext, init: Value, type: Type, run: (acc: CellPlace) => Value): Value {
  const acc = new CellPlace(init);
  return ctx.runtime.withRoots([acc], () =>
    onPanic(
      ctx,
      () => run(acc),
      () => ctx.interp.dropper.drop(acc.value, type)
    )
  );
}

function callFold(ctx: NativeContext, fn: Value, acc: CellPlace, item: Value): Value {
  const previous = acc.value;
  acc.value = MOVED;
  return call(ctx, fn, [previous, item]);
}

function foldItems(
  ctx: NativeContext,
  iter: IterValue,
  init: Value,
  fn: Value,
  direction: 'fold' | 'back',
  type: Type
): Value {
  return withAccumulator(ctx, init, type, (acc) => {
    each(
      ctx,
      iter,
      (item) => {
        acc.value = callFold(ctx, fn, acc, item);
      },
      direction
    );
    return acc.value;
  });
}

function tryFoldItems(ctx: NativeContext, iter: IterValue, init: Value, callback: Value): Value {
  const type = normalize(shallow(ctx.typeArgs[3])) as Type & { kind: 'adt' };
  const success = type.def.builtin === 'Option' ? 1 : 0;
  return withAccumulator(ctx, init, ctx.typeArgs[2], (acc) => {
    const residual = each(ctx, iter, (item) => {
      const result = deref(callFold(ctx, callback, acc, item)) as EnumValue;
      if (result.variant === success) acc.value = result.fields[0];
      else return result;
    });
    return residual ?? new EnumValue(type.def, success, [acc.value]);
  });
}

function iteratorsEqual(ctx: NativeContext, self: Value, other: Value): boolean {
  const type = ctx.typeArgs[2];
  const right = iterOf(ctx.interp.toIter(other, type));
  return compareIterators(ctx, iterOf(self), right, intoIterItem(type)!, 'eq') === 0;
}

function iteratorOrder(ctx: NativeContext, first: IterValue, second: IterValue, total = false): number | undefined {
  return compareIterators(ctx, first, second, ctx.typeArgs[total ? 0 : 2], total ? 'cmp' : 'partial');
}

define({
  'FromIterator::from_iter': ([source], ctx) => {
    const [target, item, from] = ctx.typeArgs;
    const iter = ctx.interp.toIter(source, from) as IterValue;
    return collectOwnedIterator(ctx, iter, target, item, intoIterShape(ctx.interp.program, from));
  },
  'IterImpl<_, _>::collect': ([self], ctx) =>
    collectIterator(ctx, iterOf(self), ctx.typeArgs[2], ctx.typeArgs[0], ctx.typeArgs[1]),
  'IterImpl<_, _>::sum': ([self], ctx) => sumOrProduct(ctx, iterOf(self), ctx.typeArgs[2], '+'),
  'IterImpl<_, _>::product': ([self], ctx) => sumOrProduct(ctx, iterOf(self), ctx.typeArgs[2], '*'),
  'IterImpl<_, _>::count': ([self], ctx) => {
    let count = 0n;
    const iter = iterOf(self);
    each(
      ctx,
      iter,
      (item) => {
        count++;
        dropItem(ctx, item);
      },
      'fold'
    );
    return count;
  },
  'IterImpl<_, _>::len': ([self]) => lengthOf(iterOf(self)),
  'IterImpl<_, _>::last': ([self], ctx) => {
    return withAccumulator(ctx, MOVED, ctx.typeArgs[0], (last) => {
      let present = false;
      each(
        ctx,
        iterOf(self),
        (item) => {
          const previous = last.value;
          last.value = item;
          present = true;
          dropItem(ctx, previous);
        },
        'fold'
      );
      return option(ctx, last.value, present);
    });
  },
  'IterImpl<_, _>::nth': ([self, n], ctx) => {
    const item = nth(ctx, iterOf(self), n as bigint);
    return option(ctx, item === DONE ? undefined : item, item !== DONE);
  },
  'IterImpl<_, _>::nth_back': ([self, n], ctx) => {
    const item = nthBack(ctx, iterOf(self), n as bigint);
    return option(ctx, item === DONE ? undefined : item, item !== DONE);
  },
  'IterImpl<_, _>::fold': ([self, init, f], ctx) => foldItems(ctx, iterOf(self), init, f, 'fold', ctx.typeArgs[2]),
  'IterImpl<_, _>::try_fold': ([self, init, f], ctx) => tryFoldItems(ctx, iterOf(self), init, f),
  'IterImpl<_, _>::rfold': ([self, init, f], ctx) => foldItems(ctx, iterOf(self), init, f, 'back', ctx.typeArgs[2]),
  'IterImpl<_, _>::reduce': ([self, f], ctx) => {
    const iter = iterOf(self);
    const first = nextOf(iter);
    if (first === DONE) return none(ctx);
    return some(ctx, foldItems(ctx, iter, first, f, 'fold', ctx.typeArgs[0]));
  },
  'IterImpl<_, _>::for_each': ([self, f], ctx) => {
    each(ctx, iterOf(self), (item) => void call(ctx, f, [item]), 'fold');
    return [];
  },
  'IterImpl<_, _>::any': ([self, f], ctx) =>
    each(ctx, iterOf(self), (item) => (truthy(call(ctx, f, [item])) ? true : undefined)) ?? false,
  'IterImpl<_, _>::all': ([self, f], ctx) =>
    each(ctx, iterOf(self), (item) => (truthy(call(ctx, f, [item])) ? undefined : false)) ?? true,
  'IterImpl<_, _>::find': ([self, f], ctx) => each(ctx, iterOf(self), (item) => found(ctx, f, item)) ?? none(ctx),
  'IterImpl<_, _>::rfind': ([self, f], ctx) =>
    each(ctx, iterOf(self), (item) => found(ctx, f, item), 'back') ?? none(ctx),
  'IterImpl<_, _>::find_map': ([self, f], ctx) =>
    each(ctx, iterOf(self), (item) => {
      const result = deref(call(ctx, f, [item])) as EnumValue;
      return result.variant === 1 ? result : undefined;
    }) ?? none(ctx),
  'IterImpl<_, _>::position': ([self, f], ctx) =>
    each(ctx, iterOf(self), (item, index) => (truthy(call(ctx, f, [item])) ? some(ctx, BigInt(index)) : undefined)) ??
    none(ctx),
  'IterImpl<_, _>::rposition': ([self, f], ctx) => {
    // `rposition` counts down from the length, taking the elements from the back.
    const iter = iterOf(self);
    let index = lengthOf(iter);
    for (;;) {
      ctx.runtime.spend();
      const item = iter.nextBack!();
      if (item === DONE) return none(ctx);
      index--;
      if (truthy(call(ctx, f, [item]))) return some(ctx, index);
    }
  },
  'IterImpl<_, _>::max': ([self], ctx) =>
    extreme(ctx, iterOf(self), (a, b) => compareValues(ctx.typeArgs[0], a, b) ?? 0, 1),
  'IterImpl<_, _>::min': ([self], ctx) =>
    extreme(ctx, iterOf(self), (a, b) => compareValues(ctx.typeArgs[0], a, b) ?? 0, -1),
  'IterImpl<_, _>::max_by_key': ([self, f], ctx) => extremeByKey(ctx, iterOf(self), f, ctx.typeArgs[2], 1),
  'IterImpl<_, _>::min_by_key': ([self, f], ctx) => extremeByKey(ctx, iterOf(self), f, ctx.typeArgs[2], -1),
  'IterImpl<_, _>::max_by': ([self, f], ctx) =>
    extreme(ctx, iterOf(self), (a, b) => (deref(call(ctx, f, [a, b])) as EnumValue).variant - 1, 1),
  'IterImpl<_, _>::min_by': ([self, f], ctx) =>
    extreme(ctx, iterOf(self), (a, b) => (deref(call(ctx, f, [a, b])) as EnumValue).variant - 1, -1),
  'IterImpl<_, _>::partition': ([self, f], ctx) => partition(ctx, iterOf(self), f),
  'IterImpl<_, _>::eq': ([self, other], ctx) => iteratorsEqual(ctx, self, other),
  'IterImpl<_, _>::ne': ([self, other], ctx) => !iteratorsEqual(ctx, self, other),
  'IterImpl<_, _>::cmp': ([self, other], ctx) =>
    ordering(ctx, iteratorOrder(ctx, iterOf(self), iterOf(other), true) ?? 0),
  'IterImpl<_, _>::partial_cmp': ([self, other], ctx) => {
    const order = iteratorOrder(ctx, iterOf(self), iterOf(other));
    return order === undefined ? none(ctx) : some(ctx, ordering(ctx, order));
  },
  'IterImpl<_, _>::lt': ([self, other], ctx) => iteratorOrder(ctx, iterOf(self), iterOf(other)) === -1,
  'IterImpl<_, _>::le': ([self, other], ctx) => (iteratorOrder(ctx, iterOf(self), iterOf(other)) ?? 1) <= 0,
  'IterImpl<_, _>::gt': ([self, other], ctx) => iteratorOrder(ctx, iterOf(self), iterOf(other)) === 1,
  'IterImpl<_, _>::ge': ([self, other], ctx) => (iteratorOrder(ctx, iterOf(self), iterOf(other)) ?? -1) >= 0,
  'IterImpl<_, _>::is_sorted': ([self], ctx) => itemsSorted(ctx, iterOf(self)),
  'IterImpl<char, CharsShape>::as_str': ([self]) => {
    const iter = iterOf(self);
    const peeked = (iter.peeked ?? []).filter((next) => next !== DONE) as Value[];
    return [...peeked, ...(iter.rest?.() ?? [])].join('');
  },
  'IterImpl<&_, _>::copied': ([self], ctx) =>
    mapped(iterOf(self), (item) => copyRepresentation(deref(item), ctx.typeArgs[0])),
  'IterImpl<&_, _>::cloned': ([self], ctx) => mapped(iterOf(self), (item) => cloneValue(ctx.typeArgs[0], deref(item))),
  'IterImpl<&mut _, _>::copied': ([self], ctx) =>
    mapped(iterOf(self), (item) => copyRepresentation(deref(item), ctx.typeArgs[0])),
  'IterImpl<&mut _, _>::cloned': ([self], ctx) =>
    mapped(iterOf(self), (item) => cloneValue(ctx.typeArgs[0], deref(item))),
  'IterImpl<_, _>::unzip': ([self], ctx) => unzip(ctx, iterOf(self)),
  'std::iter::repeat': ([value], ctx) => repeated(ctx, value),
  'std::iter::repeat_with': ([f], ctx) => fromFunction(ctx, new IteratorCallback(ctx, f, ctx.typeArgs[1]), true),
  'std::iter::repeat_n': ([value, n], ctx) => {
    if (n === 0n) ctx.discardedArgs = [0];
    return repeatN(ctx, value, n as bigint);
  },
  'std::iter::once': ([value], ctx) => {
    const iter = ownedIter([value], ctx.typeArgs[0]);
    return described(iter, (show, item, target) => {
      const [left] = target.rest?.() ?? [];
      const opt = optionPart(left === undefined ? undefined : (indent, sink) => show(left, item, indent, sink));
      const intoIter = fieldsPart('IntoIter', [['inner', fieldsPart('Item', [['opt', opt]])]]);
      return fieldsPart('Once', [['inner', intoIter]]);
    });
  },
  'std::iter::empty': (_args, ctx) => described(ownedIter([], ctx.typeArgs[0]), () => () => 'Empty'),
  'std::iter::from_fn': ([f], ctx) => fromFunction(ctx, new IteratorCallback(ctx, f, ctx.typeArgs[1])),
  'std::iter::successors': ([first, f], ctx) =>
    successors(ctx, deref(first) as EnumValue, new IteratorCallback(ctx, f, ctx.typeArgs[1])),
});

function repeated(ctx: NativeContext, value: Value): IterValue {
  const type = ctx.typeArgs[0];
  const take = (): Next => cloneValue(type, value);
  const iter = new IterValue(take, take, undefined, [value]);
  iter.takeOwnedRest = () => {
    iter.roots.length = 0;
    return [value];
  };
  iter.ownedItemType = type;
  iter.fork = () => repeated(ctx, cloneValue(type, value));
  return described(iter, (show, item) =>
    fieldsPart('Repeat', [['element', (indent, sink) => show(value, item, indent, sink)]])
  );
}

function repeatN(ctx: NativeContext, value: Value, count: bigint): IterValue {
  const type = ctx.typeArgs[0];
  let left = count;
  let original = count > 0n ? value : undefined;
  const take = (): Next => {
    if (left === 0n) return DONE;
    if (--left > 0n) return cloneValue(type, original);
    const result = original;
    original = undefined;
    return result;
  };
  const iter = new IterValue(take, take, () => left);
  iter.takeOwnedRest = () => {
    if (left === 0n) return [];
    left = 0n;
    const pending = original;
    original = undefined;
    return [pending];
  };
  iter.ownedItemType = type;
  iter.stateRoots = () => [original];
  iter.fork = () => repeatN(ctx, left > 0n ? cloneValue(type, original) : undefined, left);
  return described(iter, (show, item) => {
    const element: DebugPart = (indent, sink) => show(original, item, indent, sink);
    return fieldsPart('RepeatN', [
      ['count', numberPart(left)],
      ['element', optionPart(left > 0n ? element : undefined)],
    ]);
  });
}

function fromFunction(ctx: NativeContext, callback: IteratorCallback, repeat = false): IterValue {
  const iter = new IterValue(
    () => {
      const value = call(ctx, callback.value, []);
      return repeat ? value : optionValue(value);
    },
    undefined,
    undefined,
    [callback.value]
  );
  callback.attach(iter);
  iter.fork = () => fromFunction(ctx, callback.clone(), repeat);
  return described(iter, () => () => (repeat ? 'RepeatWith { .. }' : 'FromFn'));
}

function successors(ctx: NativeContext, start: EnumValue, callback: IteratorCallback): IterValue {
  const next = new CellPlace(start);
  const iter = new IterValue(() => nextSuccessor(ctx, next, callback), undefined, undefined, [callback.value, next]);
  callback.attach(iter);
  iter.takeOwnedRest = () => {
    const pending = next.value as EnumValue;
    next.value = none(ctx);
    return pending.fields;
  };
  iter.ownedItemType = ctx.typeArgs[0];
  iter.fork = () => {
    const current = next.value as EnumValue;
    if (current.variant === 0) return successors(ctx, current, callback.clone());
    return withPartialClone(
      () => ctx.typeArgs[0],
      false,
      (fields) => {
        fields.push(cloneValue(ctx.typeArgs[0], current.fields[0]));
        return successors(ctx, new EnumValue(current.def, current.variant, fields), callback.clone());
      }
    );
  };
  return described(iter, (show, item) => {
    const current = next.value as EnumValue;
    const value = current.variant === 0 ? undefined : current.fields[0];
    return fieldsPart('Successors', [
      ['next', optionPart(value === undefined ? undefined : (indent, sink) => show(value, item, indent, sink))],
    ]);
  });
}

function nextSuccessor(ctx: NativeContext, next: CellPlace, callback: IteratorCallback): Next {
  const current = next.value as EnumValue;
  if (current.variant === 0) return DONE;
  const value = current.fields[0];
  try {
    next.value = deref(call(ctx, callback.value, [value])) as EnumValue;
  } catch (error) {
    next.value = none(ctx);
    if (isProgramPanic(error)) {
      ctx.runtime.noteLeaving(error);
      ctx.runtime.withRoots([value], () => ctx.interp.dropper.drop(value, ctx.typeArgs[0]));
    }
    throw error;
  }
  return value;
}

/** An iterator reached through `&mut` (`by_ref`): it advances the iterator, which its owner drops. */
export function borrowedView(iter: IterValue): IterValue {
  const view = new IterValue(
    () => nextOf(iter),
    iter.nextBack && (() => iter.nextBack!()),
    iter.remaining && (() => lengthOf(iter)),
    // The source's own roots come first, which `{:?}` reads (a range's bounds).
    [...iter.roots, iter]
  );
  view.sizeHintLower = iter.sizeHintLower && (() => iter.sizeHintLower!());
  view.nth = iter.nth && ((n) => iter.nth!(n));
  view.nthBack = iter.nthBack && ((n) => iter.nthBack!(n));
  // What `{:?}` and `as_str` read of the iterator, which the view shows as its own.
  view.rest = iter.rest && (() => iter.rest!());
  view.debug = iter.debug && ((show, item) => iter.debug!(show, item));
  view.frontIndex = iter.frontIndex && (() => iter.frontIndex!());
  view.remainingTextBytes = iter.remainingTextBytes && (() => iter.remainingTextBytes!());
  return view;
}

function found(ctx: NativeContext, f: Value, item: Value): Value | undefined {
  if (truthy(callBorrowingItem(ctx, f, item))) return some(ctx, item);
  dropItem(ctx, item);
  return undefined;
}

/**
 * The sum or product of `Result`s or `Option`s: of the values in `Ok` or `Some`, or the first `Err` or `None`, after
 * which it takes no more elements.
 */
export function sumOfOutcomes(ctx: NativeContext, iter: IterValue, t: Type & { kind: 'adt' }, op: '+' | '*'): Value {
  return consumeOutcomes(ctx, iter, t, (values) => sumOrProduct(ctx, values, t.args[0], op));
}

function consumeOutcomes(
  ctx: NativeContext,
  iter: IterValue,
  target: Type & { kind: 'adt' },
  consume: (values: IterValue) => Value
): Value {
  const success = target.def.builtin === 'Result' ? 0 : 1;
  let failure: EnumValue | undefined;
  const next = (): Next => {
    if (failure) return DONE;
    const item = nextForFold(iter);
    if (item === DONE) return DONE;
    const outcome = deref(item) as EnumValue;
    if (outcome.variant === success) return outcome.fields[0];
    failure = outcome;
    return DONE;
  };
  const values = new IterValue(next, undefined, undefined, [iter]);
  values.stateRoots = () => [failure];
  return ctx.runtime.withRoots([values], () =>
    onPanic(
      ctx,
      () => {
        const value = consume(values);
        if (!failure) return new EnumValue(target.def, success, [value]);
        ctx.runtime.withRoots([value], () => {
          dropEach(
            [() => ctx.interp.dropper.dropRest(iter), () => ctx.interp.dropper.drop(value, target.args[0])],
            (dispose) => dispose(),
            ctx.frame
          );
        });
        return failure;
      },
      () => {
        if (failure) ctx.interp.dropper.drop(failure, target);
      }
    )
  );
}

/**
 * `Vec::from_iter`: the elements, with the exact capacity a `TrustedLen` iterator's size hint gives, and otherwise
 * what growth by the size hint's lower bound gives, which is exact for an `ExactSizeIterator` and 0 for others.
 */
export function collectVec(ctx: NativeContext, iter: IterValue, shape: Type | undefined, elem: Type): Value[] {
  const source = shape && inPlaceSource(iter, shape);
  const inPlace = source && inPlaceCapacity(ctx, source, elem);
  const trusted = iter.trustedSizeHint || (shape && isTrustedLen(shape));
  if (trusted || inPlace !== undefined) {
    const items = collectAll(ctx, iter, elem, !!trusted);
    ctx.runtime.allocate(items.length);
    if (inPlace !== undefined) setVecCapacity(items, inPlace);
    return items;
  }
  return withCollected(ctx, elem, (items) => {
    let capacity = 0;
    let elementSize: number | undefined;
    each(ctx, iter, (item) => {
      const length = items.length;
      items.push(item);
      const size = (elementSize ??= sizeOf(elem, ctx));
      if (length === 0) capacity = vecCapacity(items, 0, size);
      if (length === capacity) {
        const additional = iteratorLowerBound(iter, shape) + 1n;
        checkVecCapacity(ctx, length, additional, size);
        reserveVec(items, length, Number(additional), size);
        capacity = vecCapacity(items, length, size);
      }
      ctx.runtime.allocate(1);
    });
  });
}

/** The adapters through which `collect` reuses the buffer of a `Vec`'s `into_iter` (`InPlaceIterable`). */
const IN_PLACE_ADAPTERS = new Set([
  'GenericShuntShape',
  'MapShape',
  'FilterShape',
  'FilterMapShape',
  'EnumerateShape',
  'CopiedShape',
  'ClonedShape',
  'TakeShape',
  'SkipShape',
  'TakeWhileShape',
  'SkipWhileShape',
  'MapWhileShape',
  'InspectShape',
  'ScanShape',
  'ZipShape',
]);

function inPlaceSource(iter: IterValue, shape: Type): IterValue | undefined {
  let t = normalize(shallow(shape));
  let source: IterValue | undefined = iter;
  while (t.kind === 'adt' && IN_PLACE_ADAPTERS.has(t.def.name)) {
    t = normalize(shallow(t.args[0]));
    source = source?.roots[0] instanceof IterValue ? source.roots[0] : undefined;
  }
  return t.kind === 'adt' && t.def.name === 'VecIntoIterShape' ? source : undefined;
}

function partition(ctx: NativeContext, iter: IterValue, predicate: Value): Value {
  const [item, , target] = ctx.typeArgs;
  return withAccumulator(ctx, defaultValue(ctx, target), target, (left) =>
    withAccumulator(ctx, defaultValue(ctx, target), target, (right) => {
      const yes = collectionColumn(ctx, left, target, item, 0n);
      const no = collectionColumn(ctx, right, target, item, 0n);
      const append = (value: Value): void => {
        ctx.runtime.withRoots([value], () => {
          const extend = truthy(callBorrowingItem(ctx, predicate, value)) ? yes : no;
          extend(value);
        });
      };
      onPanic(
        ctx,
        () => each(ctx, iter, append, 'fold'),
        () => ctx.interp.dropper.dropRest(iter)
      );
      ctx.interp.dropper.dropRest(iter);
      return [left.value, right.value];
    })
  );
}

function unzip(ctx: NativeContext, iter: IterValue): Value {
  const [, shape, typeA, typeB, fromA, fromB] = ctx.typeArgs;
  const outputs: Value[] = [MOVED, MOVED];
  const type: Type = { kind: 'tuple', elems: [fromA, fromB] };
  return withAccumulator(ctx, outputs, type, () => {
    outputs[0] = defaultValue(ctx, fromA);
    outputs[1] = defaultValue(ctx, fromB);
    const bound = iteratorLowerBound(iter, shape);
    const first = collectionColumn(ctx, new ElementPlace(outputs, 0), fromA, typeA, bound);
    const second = collectionColumn(ctx, new ElementPlace(outputs, 1), fromB, typeB, bound);
    each(
      ctx,
      iter,
      (item) => {
        const [a, b] = item as Value[];
        ctx.runtime.withRoots([a, b], () => {
          onPanic(
            ctx,
            () => first(a),
            () => ctx.interp.dropper.drop(b, typeB)
          );
          second(b);
        });
      },
      'fold'
    );
    return outputs;
  });
}

function collectionColumn(
  ctx: NativeContext,
  output: Place,
  target: Type,
  item: Type,
  bound: bigint
): (value: Value) => void {
  const t = normalize(shallow(target));
  if (t.kind !== 'adt') throw new Error('extend into a non-collection');
  const name = t.def.builtin!;
  const prefix = t.args.length === 0 ? name : `${name}<${t.args.map(() => '_').join(', ')}>`;
  const nativeCtx = { ...ctx, typeArgs: t.args };
  const source = normalize(shallow(item));
  const char = source.kind === 'ref' ? normalize(shallow(source.target)).kind === 'char' : source.kind === 'char';
  if (bound > 0n && (!['BTreeMap', 'BTreeSet', 'String'].includes(name) || (name === 'String' && char))) {
    NATIVES[`${prefix}::reserve`]([output, bound], nativeCtx);
  }
  if (name.endsWith('Set')) {
    const convert = extendedValue(t.args[0], item);
    return (value) => {
      NATIVES[`${prefix}::insert`]([output, convert(value)], nativeCtx);
    };
  }
  const shape = ctx.interp.program.shapeType('ArrayIntoIterShape');
  const input = { ...ctx, typeArgs: [...t.args, item, shape] };
  return (value) => {
    NATIVES[`${prefix}::extend`]([output, arrayIter([value])], input);
  };
}

export function collectInto(ctx: NativeContext, items: Value[], target: Type, item: Type): Value {
  return collectOwnedIterator(ctx, ownedIter(items, item), target, item);
}

function collectOwnedIterator(ctx: NativeContext, iter: IterValue, target: Type, item: Type, shape?: Type): Value {
  return ctx.runtime.withRoots([iter], () => {
    const result = onPanic(
      ctx,
      () => collectIterator(ctx, iter, target, item, shape),
      () => ctx.interp.dropper.dropRest(iter)
    );
    ctx.runtime.withRoots([result], () =>
      onPanic(
        ctx,
        () => ctx.interp.dropper.dropRest(iter),
        () => ctx.interp.dropper.drop(result, target)
      )
    );
    return result;
  });
}

function collectIterator(ctx: NativeContext, iter: IterValue, target: Type, item: Type, shape?: Type): Value {
  const t = normalize(shallow(target));
  if (t.kind !== 'adt') throw new Error('collect into a non-collection');
  switch (t.def.builtin) {
    case 'Vec': {
      return collectVec(ctx, iter, shape, item);
    }
    case 'String': {
      return collectString(ctx, iter, item, shape);
    }
    case 'HashSet': {
      return collectHashSet(ctx, iter, t, shape);
    }
    case 'HashMap': {
      return collectHashMap(ctx, iter, t, shape);
    }
    case 'Option':
    case 'Result': {
      return collectOutcome(ctx, iter, t, item, shape);
    }
    case 'Box': {
      if (shallow(t.args[0]).kind === 'str') return textOf(collectString(ctx, iter, item, shape));
      return collectBulk(ctx, iter, t, item);
    }
    default: {
      return collectBulk(ctx, iter, t, item);
    }
  }
}

function collectOutcome(
  ctx: NativeContext,
  iter: IterValue,
  target: Type & { kind: 'adt' },
  item: Type,
  shape?: Type
): Value {
  const input = normalize(shallow(item)) as Type & { kind: 'adt' };
  const shunt = shape && ctx.interp.program.shapeType('GenericShuntShape', [shape]);
  return consumeOutcomes(ctx, iter, target, (values) =>
    collectIterator(ctx, values, target.args[0], input.args[0], shunt)
  );
}

function collectHashMap(ctx: NativeContext, iter: IterValue, type: Type & { kind: 'adt' }, shape?: Type): MapValue {
  const map = new MapValue(false);
  sizeTable(map.entries.table, sizeOf({ kind: 'tuple', elems: type.args }, ctx));
  reserveHashInput(ctx, map.entries.table!, iter, shape);
  return collectHash(ctx, iter, map, type, (item) => {
    const [key, value] = item as Value[];
    const previous = insertEntry(ctx, map, key, value, type.args);
    if (previous) ctx.interp.dropper.drop(previous.value, type.args[1]);
  });
}

function collectHashSet(ctx: NativeContext, iter: IterValue, type: Type & { kind: 'adt' }, shape?: Type): SetValue {
  const set = new SetValue(false);
  const [itemType] = type.args;
  sizeTable(set.entries.table, sizeOf(itemType, ctx));
  reserveHashInput(ctx, set.entries.table!, iter, shape);
  return collectHash(ctx, iter, set, type, (item) => {
    insertSetMember(ctx, set, item, itemType);
  });
}

function collectHash<T extends MapValue | SetValue>(
  ctx: NativeContext,
  iter: IterValue,
  collection: T,
  type: Type,
  insert: (item: Value) => void
): T {
  return ctx.runtime.withRoots([collection], () => {
    onPanic(
      ctx,
      () => each(ctx, iter, (item) => ctx.runtime.withRoots([item], () => insert(item)), 'fold'),
      () => {
        ctx.interp.dropper.dropRest(iter);
        ctx.interp.dropper.drop(collection, type);
      }
    );
    return collection;
  });
}

export function reserveHashInput(
  ctx: NativeContext,
  table: TableMap<unknown, unknown>,
  iter: IterValue,
  shape?: Type
): void {
  const bound = iteratorLowerBound(iter, shape);
  const additional = table.size === 0 ? bound : (bound + 1n) / 2n;
  checkTableCapacity(ctx, table.size, additional, table.entrySize);
  table.reserve(Number(additional));
}

function collectBulk(ctx: NativeContext, iter: IterValue, target: Type & { kind: 'adt' }, item: Type): Value {
  if (target.def.builtin === 'BTreeMap' || target.def.builtin === 'BTreeSet') {
    return collectTree(ctx, () => nextForFold(iter), target, item);
  }
  const items = collectAll(ctx, iter, item, true);
  ctx.runtime.allocate(items.length);
  return ctx.runtime.withRoots(items, () => {
    switch (target.def.builtin) {
      case 'VecDeque':
      case 'Box': {
        return items;
      }
      case 'BinaryHeap': {
        const elem = target.args[0];
        return onPanic(
          ctx,
          () => heapify(ctx, items, elem),
          () => dropCollected(ctx, items, elem)
        );
      }
      default: {
        throw new Error(`collect into ${target.def.name}`);
      }
    }
  });
}

export { castValue, needsCopy, placeOf, SliceView };
