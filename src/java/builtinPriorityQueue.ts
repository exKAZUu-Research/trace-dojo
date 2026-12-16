import { classCastMessage } from './builtinClass';
import {
  batchRemovalClasses,
  bulkRemovalRepairs,
  classType,
  compareNatural,
  type Context,
  defineReadMethods,
  elementsOf,
  indexOf,
  itemsOf,
  linkOverrides,
  mapViewSources,
  touch,
  unmodifiableWrappers,
} from './builtinCollectionSupport';
import { callFunction } from './builtinFunctions';
import { lazyComparator } from './builtinMaps';
import { backingOf, backingStoreOf, comparatorOf } from './builtinNavigable';
import { addConstructor, addInterface, addMethod, addTypeParameters } from './builtinSupport';
import { type Frame, throwBuiltin } from './runtime';
import { BOOLEAN, type ClassInfo, createClass, INT, type JavaType, type MethodInfo, VOID } from './types';
import { type HashStore, JavaObject, type Value } from './values';

const comparators = new WeakMap<JavaObject, Value>();

/**
 * The store of a `SortedSet` source, decided by its type as the JDK decides `instanceof SortedSet`: a `TreeSet` (or
 * view), or a `TreeMap`'s key set, but not an unmodifiable wrapper of either, which only shares the store.
 */
function sortedSetStore(source: Value): HashStore | undefined {
  if (!(source instanceof JavaObject) || unmodifiableWrappers.has(source)) return undefined;
  const view = mapViewSources.get(source);
  const store = view ? (view.isKeySet ? view.store() : undefined) : backingStoreOf(source);
  // EnumSet and EnumMap keep their constants sorted too, but are no SortedSet.
  const owner = backingOf(view ? view.map : source);
  const isEnum = owner.cls.name === 'EnumSet' || owner.cls.name === 'EnumMap';
  return store?.order === 'sorted' && !isEnum ? store : undefined;
}

/**
 * `PriorityQueue(Collection)`: a priority queue, a subclass's included, or a sorted set passes on its ordering; the
 * elements of a `PriorityQueue` itself or a sorted set already form a heap in that order, and others are heapified.
 */
function fillFrom(frame: Frame, receiver: Value, source: Value, queueClass: ClassInfo): void {
  const sorted = sortedSetStore(source);
  const isQueue = source instanceof JavaObject && frame.runtime.isInstance(source, queueClass);
  create(receiver, isQueue ? comparators.get(source as JavaObject) : sorted ? comparatorOf(frame, source) : undefined);
  const heap = elementsOf(receiver);
  for (const item of itemsOf(frame, source)) {
    if (item === undefined) throwBuiltin(frame, 'NullPointerException');
    heap.push(item);
  }
  frame.runtime.allocateArray(frame, heap.length);
  if ((isQueue && (source as JavaObject).cls === queueClass) || sorted) return;
  heapify(frame, receiver);
}

function heapify(frame: Frame, receiver: Value): void {
  const heap = elementsOf(receiver);
  for (let index = (heap.length >>> 1) - 1; index >= 0; index--) siftDown(frame, receiver, index, heap[index]);
}

/**
 * `PriorityQueue`, a binary heap in `elements` that sifts as the JDK's does, so that its iteration order and
 * `toString` match.
 */
export function definePriorityQueue(
  context: Context,
  lists: { collectionClass: ClassInfo; itrClass: ClassInfo },
  queueClass: ClassInfo
): ClassInfo {
  const cls = context.registry.define('PriorityQueue', context.objectClass, 'java.util');
  const [element] = addTypeParameters(cls, ['E'], context.objectType);
  addInterface(cls, classType(queueClass, element));
  const comparatorType: JavaType = classType(lazyComparator, { kind: 'wildcard', bound: element, isSuper: true });
  addConstructor(cls, [], (_, receiver) => create(receiver));
  addConstructor(cls, [INT], (frame, receiver, [capacity]) => {
    if ((capacity as number) < 1) throwBuiltin(frame, 'IllegalArgumentException');
    return create(receiver);
  });
  addConstructor(cls, [comparatorType], (_, receiver, [comparator]) => create(receiver, comparator));
  addConstructor(cls, [INT, comparatorType], (frame, receiver, [capacity, comparator]) => {
    if ((capacity as number) < 1) throwBuiltin(frame, 'IllegalArgumentException');
    return create(receiver, comparator);
  });
  addConstructor(
    cls,
    [classType(lists.collectionClass, { kind: 'wildcard', bound: element, isSuper: false })],
    (frame, receiver, [source]) => {
      fillFrom(frame, receiver, source, cls);
    }
  );
  defineReadMethods(cls, element, context, lists.itrClass, (frame, receiver, index) => {
    removeAt(frame, receiver, index);
  });
  defineHeapIterator(context, cls, element);
  defineQueueOperations(cls, element, context, lists.collectionClass);
  linkOverrides(cls);
  batchRemovalClasses.add(cls);
  // removeIf, removeAll, and retainAll compact the array and then heapify it, as the JDK's bulkRemove does.
  bulkRemovalRepairs.set(cls, heapify);
  return cls;
}

function create(receiver: Value, comparator?: Value): undefined {
  const queue = receiver as JavaObject;
  queue.elements = [];
  queue.modCount = 0;
  if (comparator !== undefined) comparators.set(queue, comparator);
  return undefined;
}

function defineQueueOperations(cls: ClassInfo, element: JavaType, context: Context, collectionClass: ClassInfo): void {
  for (const name of ['add', 'offer']) {
    addMethod(cls, name, [element], BOOLEAN, false, (frame, receiver, [value]) => offer(frame, receiver, value));
  }
  addMethod(cls, 'peek', [], element, false, (_, receiver) => elementsOf(receiver)[0]);
  addMethod(cls, 'element', [], element, false, (frame, receiver) => {
    if (elementsOf(receiver).length === 0) throwBuiltin(frame, 'NoSuchElementException');
    return elementsOf(receiver)[0];
  });
  addMethod(cls, 'poll', [], element, false, (frame, receiver) => poll(frame, receiver));
  addMethod(cls, 'remove', [], element, false, (frame, receiver) => {
    if (elementsOf(receiver).length === 0) throwBuiltin(frame, 'NoSuchElementException');
    return poll(frame, receiver);
  });
  addMethod(cls, 'remove', [context.objectType], BOOLEAN, false, (frame, receiver, [value]) => {
    const index = indexOf(frame, elementsOf(receiver), value);
    if (index === -1) return false;
    removeAt(frame, receiver, index);
    return true;
  });
  addMethod(cls, 'clear', [], VOID, false, (_, receiver) => {
    elementsOf(receiver).length = 0;
    touch(receiver);
  });
  addMethod(
    cls,
    'addAll',
    [classType(collectionClass, { kind: 'wildcard', bound: element, isSuper: false })],
    BOOLEAN,
    false,
    (frame, receiver, [source]) => {
      const items = [...itemsOf(frame, source)];
      for (const item of items) offer(frame, receiver, item);
      return items.length > 0;
    }
  );
}

/**
 * Adds an element as the JDK's `offer` does: natural ordering casts it to Comparable even when it is the first, and a
 * comparison that throws leaves the element out, with the parents the sift had moved down already moved.
 */
function offer(frame: Frame, receiver: Value, value: Value): boolean {
  if (value === undefined) throwBuiltin(frame, 'NullPointerException');
  touch(receiver);
  if (!comparators.has(receiver as JavaObject)) requireComparable(frame, value);
  const heap = elementsOf(receiver);
  frame.runtime.allocateArray(frame, 1);
  const size = heap.length;
  heap.push(value);
  try {
    siftUp(frame, receiver, size, value);
  } catch (error) {
    heap.length = size;
    throw error;
  }
  return true;
}

function requireComparable(frame: Frame, value: Value): void {
  const comparable = frame.runtime.builtins.classes.get('Comparable') as ClassInfo;
  if (value instanceof JavaObject && !frame.runtime.isInstance(value, comparable)) {
    throwBuiltin(frame, 'ClassCastException', classCastMessage(frame, value, 'java.lang.Comparable'));
  }
}

function poll(frame: Frame, receiver: Value): Value {
  const heap = elementsOf(receiver);
  if (heap.length === 0) return undefined;
  touch(receiver);
  const [result] = heap;
  const last = heap.pop();
  if (heap.length > 0) siftDown(frame, receiver, 0, last);
  return result;
}

/**
 * Removes the element at `index`, moving the last element into its place, and returns that element when it then
 * rises to an index before `index`, which an iterator past `index` would otherwise not visit, as `PriorityQueue`'s
 * `removeAt` does.
 */
function removeAt(frame: Frame, receiver: Value, index: number): { moved: Value } | undefined {
  touch(receiver);
  const heap = elementsOf(receiver);
  const moved = heap.pop();
  if (index === heap.length) return undefined;
  siftDown(frame, receiver, index, moved);
  if (heap[index] !== moved) return undefined;
  siftUp(frame, receiver, index, moved);
  return heap[index] === moved ? undefined : { moved };
}

/** The state of a heap iterator: its cursor, and the elements removal moved before it, which it visits last. */
interface HeapIteratorState {
  queue: JavaObject;
  cursor: number;
  lastReturned: number;
  lastElement: { value: Value } | undefined;
  forgetMeNot: Value[];
  expectedModCount: number | undefined;
}

const heapIterators = new WeakMap<JavaObject, HeapIteratorState>();

/**
 * `PriorityQueue.iterator()`, which walks the heap array and then the elements that a removal through it moved
 * behind its cursor, as OpenJDK's `forgetMeNot` queue keeps them, so that removal visits every element once.
 */
function defineHeapIterator(context: Context, cls: ClassInfo, element: JavaType): void {
  const iteratorClass = context.registry.classes.get('Iterator') as ClassInfo;
  const itrClass = createClass('Itr', context.objectClass, true);
  itrClass.binaryName = 'PriorityQueue$Itr';
  const [itrElement] = addTypeParameters(itrClass, ['E'], context.objectType);
  addInterface(itrClass, classType(iteratorClass, itrElement));
  addMethod(itrClass, 'hasNext', [], BOOLEAN, false, (_, receiver) => {
    const state = heapIteratorState(receiver);
    return state.cursor < elementsOf(state.queue).length || state.forgetMeNot.length > 0;
  });
  addMethod(itrClass, 'next', [], itrElement, false, (frame, receiver) => {
    const state = heapIteratorState(receiver);
    try {
      return nextOfHeap(frame, state);
    } finally {
      retainPending(receiver, state);
    }
  });
  addMethod(itrClass, 'remove', [], VOID, false, (frame, receiver) => {
    const state = heapIteratorState(receiver);
    try {
      removeThroughHeapIterator(frame, state);
    } finally {
      retainPending(receiver, state);
    }
  });
  linkOverrides(itrClass);
  const iterator = cls.methods.find(
    (method) => method.name === 'iterator' && method.parameterTypes.length === 0
  ) as MethodInfo;
  iterator.returnType = classType(itrClass, element);
  iterator.native = (frame, receiver) => {
    const object = frame.runtime.allocateObject(frame, itrClass);
    const queue = receiver as JavaObject;
    heapIterators.set(object, {
      queue,
      cursor: 0,
      lastReturned: -1,
      lastElement: undefined,
      forgetMeNot: [],
      expectedModCount: queue.modCount,
    });
    object.retained = [queue];
    return object;
  };
}

/** Keeps the iterator's queue alive, with the elements it still has to visit and the one it may remove, as the JDK's. */
function retainPending(receiver: Value, { queue, forgetMeNot, lastElement }: HeapIteratorState): void {
  (receiver as JavaObject).retained = [queue, ...forgetMeNot, ...(lastElement ? [lastElement.value] : [])];
}

function heapIteratorState(receiver: Value): HeapIteratorState {
  return heapIterators.get(receiver as JavaObject) as HeapIteratorState;
}

function nextOfHeap(frame: Frame, state: HeapIteratorState): Value {
  if (state.expectedModCount !== state.queue.modCount) throwBuiltin(frame, 'ConcurrentModificationException');
  const heap = elementsOf(state.queue);
  if (state.cursor < heap.length) return heap[(state.lastReturned = state.cursor++)];
  state.lastReturned = -1;
  // Polling the empty forgetMeNot clears the element a later remove() would remove, as in the JDK.
  state.lastElement = state.forgetMeNot.length > 0 ? { value: state.forgetMeNot.shift() } : undefined;
  if (!state.lastElement) return throwBuiltin(frame, 'NoSuchElementException');
  return state.lastElement.value;
}

function removeThroughHeapIterator(frame: Frame, state: HeapIteratorState): void {
  if (state.expectedModCount !== state.queue.modCount) throwBuiltin(frame, 'ConcurrentModificationException');
  if (state.lastReturned !== -1) {
    const displaced = removeAt(frame, state.queue, state.lastReturned);
    state.lastReturned = -1;
    if (displaced) state.forgetMeNot.push(displaced.moved);
    else state.cursor--;
  } else if (state.lastElement) {
    // The element taken from forgetMeNot is removed by identity, as removeEq does.
    const index = elementsOf(state.queue).indexOf(state.lastElement.value);
    if (index !== -1) removeAt(frame, state.queue, index);
    state.lastElement = undefined;
  } else throwBuiltin(frame, 'IllegalStateException');
  state.expectedModCount = state.queue.modCount;
}

function siftUp(frame: Frame, receiver: Value, start: number, value: Value): void {
  const heap = elementsOf(receiver);
  let index = start;
  while (index > 0) {
    frame.runtime.spend(1);
    const parent = (index - 1) >>> 1;
    if (compare(frame, receiver, value, heap[parent]) >= 0) break;
    heap[index] = heap[parent];
    index = parent;
  }
  heap[index] = value;
}

function siftDown(frame: Frame, receiver: Value, start: number, value: Value): void {
  const heap = elementsOf(receiver);
  const half = heap.length >>> 1;
  let index = start;
  while (index < half) {
    frame.runtime.spend(1);
    let child = 2 * index + 1;
    const right = child + 1;
    if (right < heap.length && compare(frame, receiver, heap[child], heap[right]) > 0) child = right;
    if (compare(frame, receiver, value, heap[child]) <= 0) break;
    heap[index] = heap[child];
    index = child;
  }
  heap[index] = value;
}

function compare(frame: Frame, receiver: Value, a: Value, b: Value): number {
  const comparator = comparators.get(receiver as JavaObject);
  if (comparator === undefined) return compareNatural(frame, a, b);
  return callFunction(frame, frame.runtime.builtins.functions.comparatorClass, comparator, [a, b]) as number;
}
