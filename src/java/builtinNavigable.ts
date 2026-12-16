import {
  classType,
  compareNatural,
  type Context,
  createIterator,
  linkOverrides,
  touch,
} from './builtinCollectionSupport';
import { callFunction, functionObject } from './builtinFunctions';
import { addAbstractMethod, addInterface, addMethod, addTypeParameters, defineInterface } from './builtinSupport';
import { type Frame, throwBuiltin } from './runtime';
import { BOOLEAN, type ClassInfo, createClass, type JavaType, type MethodInfo } from './types';
import { type HashEntry, type HashStore, JavaObject, JavaString, type Value } from './values';

/** A placeholder for `Comparator`, which `linkComparator` replaces once the functional interfaces exist. */
export const lazyComparator = createClass('Comparator', undefined, true);

/**
 * A live range/direction view over a root `TreeMap` or `TreeSet`.
 * Bounds are always stored in the backing collection's ascending order so nested views collapse to one flat view.
 */
export interface NavigableView {
  backing: JavaObject;
  descending: boolean;
  hasLow: boolean;
  low: Value;
  lowInclusive: boolean;
  hasHigh: boolean;
  high: Value;
  highInclusive: boolean;
  comparator?: Value;
  cachedModCount?: number;
  cachedStart?: number;
  cachedEnd?: number;
}

export interface SortedInterfaces {
  sortedSetClass: ClassInfo;
  navigableSetClass: ClassInfo;
  sortedMapClass: ClassInfo;
  navigableMapClass: ClassInfo;
}

export interface SubMapClasses {
  ascendingSubMap: ClassInfo;
  descendingSubMap: ClassInfo;
  treeMapKeySet: ClassInfo;
}

/** The live navigable views (`TreeMap$AscendingSubMap`, `TreeMap$DescendingSubMap`, `TreeMap$KeySet`, and `TreeSet` views). */
export const navigableViews = new WeakMap<JavaObject, NavigableView>();

/** Side-effect-free JS comparators for builtin Java comparators, used to bound traced views without running Java bytecode. */
export const pureComparators = new WeakMap<JavaObject, (a: Value, b: Value) => number | undefined>();

export function registerPureComparator(
  comparator: JavaObject,
  compare: (a: Value, b: Value) => number | undefined
): JavaObject {
  pureComparators.set(comparator, compare);
  return comparator;
}

export function registerReversedPure(reversed: JavaObject, base: Value): JavaObject {
  const pure = base === undefined ? pureCompare : base instanceof JavaObject ? pureComparators.get(base) : undefined;
  if (pure) pureComparators.set(reversed, (a, b) => pure(b, a));
  return reversed;
}

/** The `SortedSet` and `NavigableSet` interfaces of `java.util`. */
export function defineSortedSetInterfaces(
  context: Context,
  { setClass, iteratorClass }: { setClass: ClassInfo; iteratorClass: ClassInfo }
): Pick<SortedInterfaces, 'sortedSetClass' | 'navigableSetClass'> {
  const { registry, objectType } = context;
  const sortedSetClass = defineInterface(registry, 'SortedSet', 'java.util');
  const [ssElement] = addTypeParameters(sortedSetClass, ['E'], objectType);
  addInterface(sortedSetClass, classType(setClass, ssElement));
  addAbstractMethod(sortedSetClass, 'comparator', [], comparatorSuperType(ssElement));
  addAbstractMethod(sortedSetClass, 'subSet', [ssElement, ssElement], classType(sortedSetClass, ssElement));
  addAbstractMethod(sortedSetClass, 'headSet', [ssElement], classType(sortedSetClass, ssElement));
  addAbstractMethod(sortedSetClass, 'tailSet', [ssElement], classType(sortedSetClass, ssElement));
  addAbstractMethod(sortedSetClass, 'first', [], ssElement);
  addAbstractMethod(sortedSetClass, 'last', [], ssElement);

  const navigableSetClass = defineInterface(registry, 'NavigableSet', 'java.util');
  const [nsElement] = addTypeParameters(navigableSetClass, ['E'], objectType);
  addInterface(navigableSetClass, classType(sortedSetClass, nsElement));
  for (const name of ['lower', 'floor', 'ceiling', 'higher'] as const) {
    addAbstractMethod(navigableSetClass, name, [nsElement], nsElement);
  }
  addAbstractMethod(navigableSetClass, 'pollFirst', [], nsElement);
  addAbstractMethod(navigableSetClass, 'pollLast', [], nsElement);
  addAbstractMethod(navigableSetClass, 'descendingSet', [], classType(navigableSetClass, nsElement));
  addAbstractMethod(navigableSetClass, 'descendingIterator', [], classType(iteratorClass, nsElement));
  addAbstractMethod(
    navigableSetClass,
    'subSet',
    [nsElement, BOOLEAN, nsElement, BOOLEAN],
    classType(navigableSetClass, nsElement)
  );
  addAbstractMethod(navigableSetClass, 'headSet', [nsElement, BOOLEAN], classType(navigableSetClass, nsElement));
  addAbstractMethod(navigableSetClass, 'tailSet', [nsElement, BOOLEAN], classType(navigableSetClass, nsElement));
  return { sortedSetClass, navigableSetClass };
}

/** The `SortedMap` and `NavigableMap` interfaces of `java.util`. */
export function defineSortedMapInterfaces(
  context: Context,
  {
    mapClass,
    entryClass,
    navigableSetClass,
  }: { mapClass: ClassInfo; entryClass: ClassInfo; navigableSetClass: ClassInfo }
): Pick<SortedInterfaces, 'sortedMapClass' | 'navigableMapClass'> {
  const { registry, objectType } = context;
  const sortedMapClass = defineInterface(registry, 'SortedMap', 'java.util');
  const [smKey, smValue] = addTypeParameters(sortedMapClass, ['K', 'V'], objectType);
  addInterface(sortedMapClass, classType(mapClass, smKey, smValue));
  addAbstractMethod(sortedMapClass, 'comparator', [], comparatorSuperType(smKey));
  addAbstractMethod(sortedMapClass, 'subMap', [smKey, smKey], classType(sortedMapClass, smKey, smValue));
  addAbstractMethod(sortedMapClass, 'headMap', [smKey], classType(sortedMapClass, smKey, smValue));
  addAbstractMethod(sortedMapClass, 'tailMap', [smKey], classType(sortedMapClass, smKey, smValue));
  addAbstractMethod(sortedMapClass, 'firstKey', [], smKey);
  addAbstractMethod(sortedMapClass, 'lastKey', [], smKey);

  const navigableMapClass = defineInterface(registry, 'NavigableMap', 'java.util');
  const [nmKey, nmValue] = addTypeParameters(navigableMapClass, ['K', 'V'], objectType);
  const nmEntry = classType(entryClass, nmKey, nmValue);
  addInterface(navigableMapClass, classType(sortedMapClass, nmKey, nmValue));
  for (const name of ['lower', 'floor', 'ceiling', 'higher'] as const) {
    addAbstractMethod(navigableMapClass, `${name}Entry`, [nmKey], nmEntry);
    addAbstractMethod(navigableMapClass, `${name}Key`, [nmKey], nmKey);
  }
  for (const name of ['firstEntry', 'lastEntry', 'pollFirstEntry', 'pollLastEntry'] as const) {
    addAbstractMethod(navigableMapClass, name, [], nmEntry);
  }
  addAbstractMethod(navigableMapClass, 'descendingMap', [], classType(navigableMapClass, nmKey, nmValue));
  addAbstractMethod(navigableMapClass, 'navigableKeySet', [], classType(navigableSetClass, nmKey));
  addAbstractMethod(navigableMapClass, 'descendingKeySet', [], classType(navigableSetClass, nmKey));
  addAbstractMethod(
    navigableMapClass,
    'subMap',
    [nmKey, BOOLEAN, nmKey, BOOLEAN],
    classType(navigableMapClass, nmKey, nmValue)
  );
  addAbstractMethod(navigableMapClass, 'headMap', [nmKey, BOOLEAN], classType(navigableMapClass, nmKey, nmValue));
  addAbstractMethod(navigableMapClass, 'tailMap', [nmKey, BOOLEAN], classType(navigableMapClass, nmKey, nmValue));

  return { sortedMapClass, navigableMapClass };
}

/** Points all sorted collections' constructors and `comparator()` signatures at the real `Comparator` interface. */
export function linkSortedComparators(classes: Iterable<ClassInfo>, comparatorClass: ClassInfo): void {
  const replace = (type: JavaType): JavaType =>
    type.kind === 'class' && type.cls === lazyComparator ? { ...type, cls: comparatorClass } : type;
  for (const cls of classes) {
    for (const constructor of cls.constructors) {
      constructor.parameterTypes = constructor.parameterTypes.map(replace);
    }
    for (const method of cls.methods) {
      method.returnType = replace(method.returnType);
      method.parameterTypes = method.parameterTypes.map(replace);
    }
  }
}

export function comparatorSuperType(key: JavaType): JavaType {
  return classType(lazyComparator, { kind: 'wildcard', bound: key, isSuper: true });
}

export function backingOf(object: JavaObject): JavaObject {
  return navigableViews.get(object)?.backing ?? object;
}

export function backingStoreOf(receiver: Value): HashStore {
  return backingOf(receiver as JavaObject).store as HashStore;
}

export function hasEntries(object: JavaObject): boolean {
  return object.store !== undefined || navigableViews.has(object);
}

export function isSortedObject(object: JavaObject): boolean {
  return backingOf(object).store?.compare !== undefined;
}

/** The entries visible through `receiver` in its iteration order (ascending or descending, filtered by bounds). */
export function orderedEntriesOf(frame: Frame, receiver: Value): HashEntry[] {
  const object = receiver as JavaObject;
  const view = navigableViews.get(object);
  if (!view) return (object.store as HashStore).ordered();
  const store = view.backing.store as HashStore;
  const [start, end] = rangeIndices(frame, view, store);
  view.cachedModCount = view.backing.modCount;
  view.cachedStart = start;
  view.cachedEnd = end;
  const slice = start < end ? store.entries.slice(start, end) : [];
  return view.descending ? slice.toReversed() : slice;
}

/**
 * Entries snapshot for `trace.ts`: uses pure JS comparisons for natural-order built-in keys and pure builtin
 * comparators, falls back to the cached slice when fresh, and otherwise evaluates `orderedEntriesOf` with step
 * recording paused (never displaying unbounded backing entries for a bounded view).
 */
export function traceEntriesOf(object: JavaObject, frame?: Frame): HashEntry[] | undefined {
  const view = navigableViews.get(object);
  if (!view) return object.store?.ordered();
  const store = view.backing.store;
  if (!store) return undefined;
  if (!view.hasLow && !view.hasHigh) return sliceView(store.entries, 0, store.entries.length, view.descending);
  const pure = pureRangeIndices(view, store);
  if (pure) return sliceView(store.entries, pure[0], pure[1], view.descending);
  const cached = cachedRangeOf(view);
  if (cached) return sliceView(store.entries, cached[0], cached[1], view.descending);
  return frame ? traceWithFrame(frame, object) : undefined;
}

function sliceView(entries: readonly HashEntry[], start: number, end: number, descending: boolean): HashEntry[] {
  const slice = start < end ? entries.slice(start, end) : [];
  return descending ? slice.toReversed() : slice;
}

function cachedRangeOf(view: NavigableView): [number, number] | undefined {
  if (view.cachedModCount !== view.backing.modCount || view.cachedStart === undefined || view.cachedEnd === undefined) {
    return undefined;
  }
  return [view.cachedStart, view.cachedEnd];
}

function traceWithFrame(frame: Frame, object: JavaObject): HashEntry[] | undefined {
  const savedRecorder = frame.runtime.steps.recorder;
  frame.runtime.steps.recorder = undefined;
  try {
    return orderedEntriesOf(frame, object);
  } catch {
    return undefined;
  } finally {
    frame.runtime.steps.recorder = savedRecorder;
  }
}

/** Checks whether `key` falls inside `view`'s range; throws `IllegalArgumentException("key out of range")` if not. */
export function checkInRange(frame: Frame, receiver: Value, key: Value): void {
  const view = navigableViews.get(receiver as JavaObject);
  if (view && !inRange(frame, view, key, true)) {
    throwBuiltin(frame, 'IllegalArgumentException', 'key out of range');
  }
}

/** Whether `key` is within `view`'s bounds (`inclusive = false` allows matching an exclusive boundary for nested views). */
export function inRange(frame: Frame, view: NavigableView, key: Value, inclusive = true): boolean {
  return inclusive ? !tooLow(frame, view, key) && !tooHigh(frame, view, key) : inClosedRange(frame, view, key);
}

/** The first (`!fromEnd`) or last (`fromEnd`) entry within `receiver`'s view order, in O(log n). */
export function firstEntryOf(frame: Frame, receiver: Value, fromEnd: boolean): HashEntry | undefined {
  const object = receiver as JavaObject;
  const view = navigableViews.get(object);
  if (!view) {
    const { entries } = object.store as HashStore;
    return fromEnd ? entries.at(-1) : entries[0];
  }
  const wantHigh = view.descending !== fromEnd;
  return wantHigh ? ascendingLast(frame, view) : ascendingFirst(frame, view);
}

/** The entry nearest to `target` in `receiver`'s view order, respecting both bounds and direction, in O(log n). */
export function nearestEntryOf(
  frame: Frame,
  receiver: Value,
  target: Value,
  kind: 'lower' | 'floor' | 'ceiling' | 'higher'
): HashEntry | undefined {
  const object = receiver as JavaObject;
  const view = navigableViews.get(object);
  const store = backingStoreOf(object);
  const effectiveKind = view?.descending ? FLIPPED_NAVIGATION[kind] : kind;
  if (!view) return storeNearest(frame, store, target, effectiveKind);
  if (effectiveKind === 'lower' || effectiveKind === 'floor') {
    if (tooHigh(frame, view, target)) return ascendingLast(frame, view);
    const entry = storeNearest(frame, store, target, effectiveKind);
    return entry && !tooLow(frame, view, entry.key) ? entry : undefined;
  }
  if (tooLow(frame, view, target)) return ascendingFirst(frame, view);
  const entry = storeNearest(frame, store, target, effectiveKind);
  return entry && !tooHigh(frame, view, entry.key) ? entry : undefined;
}

/** Clears only the entries within `receiver`'s range; touches `modCount` only when entries are actually removed. */
export function clearNavigableView(frame: Frame, receiver: Value): void {
  const object = receiver as JavaObject;
  const view = navigableViews.get(object);
  if (!view) {
    (object.store as HashStore).entries = [];
    touch(object);
    return;
  }
  const entries = orderedEntriesOf(frame, object);
  if (entries.length === 0) return;
  const store = view.backing.store as HashStore;
  for (const entry of entries) store.remove(entry);
  touch(view.backing);
}

/** The `Comparator` of `receiver`: `backing`'s comparator when ascending, or its reversed comparator when descending. */
export function comparatorOf(frame: Frame, receiver: Value): Value {
  const object = receiver as JavaObject;
  const view = navigableViews.get(object);
  const base = backingStoreOf(object).comparator;
  if (!view?.descending) return base;
  if (view.comparator === undefined) {
    const comparatorClass = frame.runtime.builtins.functions.comparatorClass;
    const reversed = functionObject(frame, comparatorClass, (callFrame, [a, b]) =>
      base === undefined ? compareNatural(callFrame, b, a) : callFunction(callFrame, comparatorClass, base, [b, a])
    );
    view.comparator = registerReversedPure(reversed, base);
    object.retained = [...(object.retained ?? []), view.comparator];
  }
  return view.comparator;
}

/** Allocates a view object of `cls` backed by `view`, forwarding `modCount` to `view.backing` and retaining bounds. */
export function createNavigableView(frame: Frame, cls: ClassInfo, view: NavigableView): JavaObject {
  const object = frame.runtime.allocateObject(frame, cls);
  Object.defineProperty(object, 'modCount', {
    get: () => view.backing.modCount,
    set: (count: number) => {
      view.backing.modCount = count;
    },
  });
  const retained: Value[] = [view.backing];
  if (view.hasLow) retained.push(view.low);
  if (view.hasHigh) retained.push(view.high);
  object.retained = retained;
  navigableViews.set(object, view);
  return object;
}

/** The `NavigableView` state representing `receiver` itself (unbounded ascending if `receiver` is a root collection). */
export function viewStateOf(receiver: Value): NavigableView {
  const object = receiver as JavaObject;
  const existing = navigableViews.get(object);
  if (existing) return { ...existing, comparator: undefined };
  return {
    backing: object,
    descending: false,
    hasLow: false,
    low: undefined,
    lowInclusive: false,
    hasHigh: false,
    high: undefined,
    highInclusive: false,
  };
}

interface SubRangeBounds {
  hasFrom: boolean;
  from?: Value;
  fromInclusive?: boolean;
  hasTo: boolean;
  to?: Value;
  toInclusive?: boolean;
}

/** Derives a sub-range `NavigableView` from `receiver`, validating bounds against `receiver`'s range and order. */
export function deriveSubView(frame: Frame, receiver: Value, bounds: SubRangeBounds): NavigableView {
  const parent = viewStateOf(receiver);
  const fromInc = bounds.fromInclusive ?? true;
  const toInc = bounds.toInclusive ?? false;
  validateSubBounds(frame, parent, bounds, fromInc, toInc);
  return mergeSubBounds(parent, bounds, fromInc, toInc);
}

/** Derives a reversed-direction `NavigableView` keeping the same normalized ascending bounds. */
export function deriveDescendingView(receiver: Value): NavigableView {
  const parent = viewStateOf(receiver);
  return { ...parent, descending: !parent.descending, comparator: undefined };
}

/** Adds `comparator`, `headSet`/`tailSet`/`subSet`, `descendingSet`, and `descendingIterator` to a `NavigableSet` class. */
export function defineNavigableSetViews(
  cls: ClassInfo,
  element: JavaType,
  interfaces: { sortedSetClass: ClassInfo; navigableSetClass: ClassInfo; itrClass: ClassInfo },
  createView: (frame: Frame, receiver: Value, view: NavigableView) => JavaObject,
  removeKey: (frame: Frame, receiver: Value, key: Value) => void
): void {
  const sortedType = classType(interfaces.sortedSetClass, element);
  const navigableType = classType(interfaces.navigableSetClass, element);
  defineRangeViewMethods(cls, element, 'Set', sortedType, navigableType, createView);
  addMethod(cls, 'descendingSet', [], navigableType, false, (frame, receiver) =>
    createView(frame, receiver, deriveDescendingView(receiver))
  );
  addMethod(cls, 'descendingIterator', [], classType(interfaces.itrClass, element), false, (frame, receiver) => {
    const items = orderedEntriesOf(frame, receiver)
      .toReversed()
      .map((entry) => entry.key);
    return createIterator(
      frame,
      interfaces.itrClass,
      receiver as JavaObject,
      () => items,
      (removeFrame, index) => removeKey(removeFrame, receiver, items[index]),
      true
    );
  });
  linkOverrides(cls);
}

/**
 * Adds `comparator`, `headMap`/`tailMap`/`subMap`, `descendingMap`, `navigableKeySet`, and `descendingKeySet` to
 * `TreeMap` and its sub-map view classes.
 */
export function defineNavigableMapViews(
  cls: ClassInfo,
  key: JavaType,
  value: JavaType,
  interfaces: { sortedMapClass: ClassInfo; navigableMapClass: ClassInfo; navigableSetClass: ClassInfo },
  factories: {
    subMap: (frame: Frame, view: NavigableView) => JavaObject;
    descendingMap: (frame: Frame, receiver: Value) => JavaObject;
    keySet: (frame: Frame, receiver: Value) => JavaObject;
    descendingKeySet: (frame: Frame, receiver: Value) => JavaObject;
  }
): void {
  const sortedType = classType(interfaces.sortedMapClass, key, value);
  const navigableType = classType(interfaces.navigableMapClass, key, value);
  const navigableSetType = classType(interfaces.navigableSetClass, key);
  defineRangeViewMethods(cls, key, 'Map', sortedType, navigableType, (frame, _, view) => factories.subMap(frame, view));
  addMethod(cls, 'descendingMap', [], navigableType, false, (frame, receiver) =>
    factories.descendingMap(frame, receiver)
  );
  addMethod(cls, 'navigableKeySet', [], navigableSetType, false, (frame, receiver) =>
    factories.keySet(frame, receiver)
  );
  addMethod(cls, 'descendingKeySet', [], navigableSetType, false, (frame, receiver) =>
    factories.descendingKeySet(frame, receiver)
  );
  linkOverrides(cls);
}

/** Replaces a previously registered method of the same name and parameter count on `cls`. */
export function replaceMethod(cls: ClassInfo, method: MethodInfo): void {
  cls.methods = cls.methods.filter(
    (other) =>
      other === method || other.name !== method.name || other.parameterTypes.length !== method.parameterTypes.length
  );
}

function defineRangeViewMethods(
  cls: ClassInfo,
  key: JavaType,
  suffix: 'Set' | 'Map',
  sortedType: JavaType,
  navigableType: JavaType,
  createView: (frame: Frame, receiver: Value, view: NavigableView) => JavaObject
): void {
  addMethod(cls, 'comparator', [], comparatorSuperType(key), false, (frame, receiver) => comparatorOf(frame, receiver));
  const sub = (frame: Frame, receiver: Value, bounds: SubRangeBounds): JavaObject =>
    createView(frame, receiver, deriveSubView(frame, receiver, bounds));
  addMethod(cls, `head${suffix}`, [key], sortedType, false, (frame, receiver, [to]) =>
    sub(frame, receiver, { hasFrom: false, hasTo: true, to, toInclusive: false })
  );
  addMethod(cls, `head${suffix}`, [key, BOOLEAN], navigableType, false, (frame, receiver, [to, inclusive]) =>
    sub(frame, receiver, { hasFrom: false, hasTo: true, to, toInclusive: inclusive === true })
  );
  addMethod(cls, `tail${suffix}`, [key], sortedType, false, (frame, receiver, [from]) =>
    sub(frame, receiver, { hasFrom: true, from, fromInclusive: true, hasTo: false })
  );
  addMethod(cls, `tail${suffix}`, [key, BOOLEAN], navigableType, false, (frame, receiver, [from, inclusive]) =>
    sub(frame, receiver, { hasFrom: true, from, fromInclusive: inclusive === true, hasTo: false })
  );
  const range = (
    frame: Frame,
    receiver: Value,
    from: Value,
    fromInclusive: boolean,
    to: Value,
    toInclusive: boolean
  ): JavaObject => sub(frame, receiver, { hasFrom: true, from, fromInclusive, hasTo: true, to, toInclusive });
  addMethod(cls, `sub${suffix}`, [key, key], sortedType, false, (frame, receiver, [from, to]) =>
    range(frame, receiver, from, true, to, false)
  );
  addMethod(
    cls,
    `sub${suffix}`,
    [key, BOOLEAN, key, BOOLEAN],
    navigableType,
    false,
    (frame, receiver, [from, fromInc, to, toInc]) => range(frame, receiver, from, fromInc === true, to, toInc === true)
  );
}

function validateSubBounds(
  frame: Frame,
  parent: NavigableView,
  bounds: SubRangeBounds,
  fromInc: boolean,
  toInc: boolean
): void {
  if (bounds.hasFrom && !inRange(frame, parent, bounds.from, fromInc)) {
    throwBuiltin(frame, 'IllegalArgumentException', 'fromKey out of range');
  }
  if (bounds.hasTo && !inRange(frame, parent, bounds.to, toInc)) {
    throwBuiltin(frame, 'IllegalArgumentException', 'toKey out of range');
  }
  const compare = (parent.backing.store as HashStore).compare as NonNullable<HashStore['compare']>;
  if (bounds.hasFrom && bounds.hasTo) {
    const order = parent.descending ? compare(frame, bounds.to, bounds.from) : compare(frame, bounds.from, bounds.to);
    if (order > 0) throwBuiltin(frame, 'IllegalArgumentException', 'fromKey > toKey');
    return;
  }
  if (parent.hasLow || parent.hasHigh) return;
  if (bounds.hasFrom) compare(frame, bounds.from, bounds.from);
  else if (bounds.hasTo) compare(frame, bounds.to, bounds.to);
}

function mergeSubBounds(
  parent: NavigableView,
  bounds: SubRangeBounds,
  fromInc: boolean,
  toInc: boolean
): NavigableView {
  const lowUpdate = parent.descending
    ? { has: bounds.hasTo, key: bounds.to, inclusive: toInc }
    : { has: bounds.hasFrom, key: bounds.from, inclusive: fromInc };
  const highUpdate = parent.descending
    ? { has: bounds.hasFrom, key: bounds.from, inclusive: fromInc }
    : { has: bounds.hasTo, key: bounds.to, inclusive: toInc };
  return {
    backing: parent.backing,
    descending: parent.descending,
    hasLow: lowUpdate.has || parent.hasLow,
    low: lowUpdate.has ? lowUpdate.key : parent.low,
    lowInclusive: lowUpdate.has ? lowUpdate.inclusive : parent.lowInclusive,
    hasHigh: highUpdate.has || parent.hasHigh,
    high: highUpdate.has ? highUpdate.key : parent.high,
    highInclusive: highUpdate.has ? highUpdate.inclusive : parent.highInclusive,
  };
}

const FLIPPED_NAVIGATION: Record<'lower' | 'floor' | 'ceiling' | 'higher', 'lower' | 'floor' | 'ceiling' | 'higher'> = {
  lower: 'higher',
  floor: 'ceiling',
  ceiling: 'floor',
  higher: 'lower',
};

function storeNearest(
  frame: Frame,
  store: HashStore,
  target: Value,
  kind: 'lower' | 'floor' | 'ceiling' | 'higher'
): HashEntry | undefined {
  switch (kind) {
    case 'lower': {
      return store.nearest(frame, target, (order) => order < 0, true);
    }
    case 'floor': {
      return store.nearest(frame, target, (order) => order <= 0, true);
    }
    case 'ceiling': {
      return store.nearest(frame, target, (order) => order >= 0, false);
    }
    case 'higher': {
      return store.nearest(frame, target, (order) => order > 0, false);
    }
  }
}

function ascendingFirst(frame: Frame, view: NavigableView): HashEntry | undefined {
  const store = view.backing.store as HashStore;
  const entry = view.hasLow
    ? store.nearest(frame, view.low, (order) => (view.lowInclusive ? order >= 0 : order > 0), false)
    : store.entries[0];
  return entry && !tooHigh(frame, view, entry.key) ? entry : undefined;
}

function ascendingLast(frame: Frame, view: NavigableView): HashEntry | undefined {
  const store = view.backing.store as HashStore;
  const entry = view.hasHigh
    ? store.nearest(frame, view.high, (order) => (view.highInclusive ? order <= 0 : order < 0), true)
    : store.entries.at(-1);
  return entry && !tooLow(frame, view, entry.key) ? entry : undefined;
}

function rangeIndices(frame: Frame, view: NavigableView, store: HashStore): [number, number] {
  const compare = store.compare as NonNullable<HashStore['compare']>;
  const { entries } = store;
  const start = view.hasLow
    ? firstIndexWhere(entries, (key) => {
        const order = compare(frame, key, view.low);
        return view.lowInclusive ? order >= 0 : order > 0;
      })
    : 0;
  const end = view.hasHigh
    ? firstIndexWhere(entries, (key) => {
        const order = compare(frame, key, view.high);
        return view.highInclusive ? order > 0 : order >= 0;
      })
    : entries.length;
  return [start, end];
}

function firstIndexWhere(entries: readonly HashEntry[], holds: (key: Value) => boolean): number {
  let [low, high] = [0, entries.length];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (holds((entries[middle] as HashEntry).key)) high = middle;
    else low = middle + 1;
  }
  return low;
}

function tooLow(frame: Frame, view: NavigableView, key: Value): boolean {
  if (!view.hasLow) return false;
  const compare = (view.backing.store as HashStore).compare as NonNullable<HashStore['compare']>;
  const order = compare(frame, key, view.low);
  return order < 0 || (order === 0 && !view.lowInclusive);
}

function tooHigh(frame: Frame, view: NavigableView, key: Value): boolean {
  if (!view.hasHigh) return false;
  const compare = (view.backing.store as HashStore).compare as NonNullable<HashStore['compare']>;
  const order = compare(frame, key, view.high);
  return order > 0 || (order === 0 && !view.highInclusive);
}

function inClosedRange(frame: Frame, view: NavigableView, key: Value): boolean {
  const compare = (view.backing.store as HashStore).compare as NonNullable<HashStore['compare']>;
  return (!view.hasLow || compare(frame, key, view.low) >= 0) && (!view.hasHigh || compare(frame, key, view.high) <= 0);
}

function pureRangeIndices(view: NavigableView, store: HashStore): [number, number] | undefined {
  const compare =
    store.comparator === undefined
      ? pureCompare
      : store.comparator instanceof JavaObject
        ? pureComparators.get(store.comparator)
        : undefined;
  if (!compare) return undefined;
  const start = view.hasLow ? pureBoundIndex(store.entries, view.low, !view.lowInclusive, compare) : 0;
  if (start === undefined) return undefined;
  const end = view.hasHigh
    ? pureBoundIndex(store.entries, view.high, view.highInclusive, compare)
    : store.entries.length;
  return end === undefined ? undefined : [start, end];
}

function pureBoundIndex(
  entries: readonly HashEntry[],
  bound: Value,
  strictlyGreater: boolean,
  compare: (a: Value, b: Value) => number | undefined
): number | undefined {
  let [lo, hi] = [0, entries.length];
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const cmp = compare((entries[mid] as HashEntry).key, bound);
    if (cmp === undefined) return undefined;
    if (strictlyGreater ? cmp > 0 : cmp >= 0) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

export function pureCompare(a: Value, b: Value): number | undefined {
  if (a instanceof JavaString && b instanceof JavaString) return compareOrdered(a.value, b.value);
  if (!(a instanceof JavaObject && b instanceof JavaObject && a.cls === b.cls)) return undefined;
  if (a.enumConstant && b.enumConstant) return a.enumConstant.ordinal - b.enumConstant.ordinal;
  if (a.boxed === undefined || b.boxed === undefined) return undefined;
  if (typeof a.boxed === 'number' && typeof b.boxed === 'number') return compareNumbers(a.boxed, b.boxed);
  return compareOrdered(a.boxed, b.boxed);
}

function compareNumbers(a: number, b: number): number | undefined {
  if (Number.isNaN(a) || Number.isNaN(b)) return undefined;
  if (a === 0 && b === 0 && Object.is(a, -0) !== Object.is(b, -0)) return Object.is(a, -0) ? -1 : 1;
  return compareOrdered(a, b);
}

function compareOrdered(a: string | number | bigint | boolean, b: string | number | bigint | boolean): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
