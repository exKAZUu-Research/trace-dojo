import { defineNatives, type NativeCall, UnavailableHere } from '../natives';
import type { NamedType, Type } from '../types';
import { CsObject, CsStruct, type Value } from '../values';
import { collectionModifiedAfterStart, type EnumerableState, iterate } from './iteration';
import { unshownCapacity } from './nativesCapacity';
import {
  type Comparison,
  comparisonOf,
  defaultComparer,
  enumeratorNatives,
  enumeratorStruct,
  equalityOf,
} from './nativesCollections';
import { collectionCount } from './nativesLinq';
import { evaluatorOf, fail, failNegative, failNull, libraryType, refOf, setNative, typeArgument } from './support';

interface HeapNode {
  element: Value;
  priority: Value;
}

/** .NET's `PriorityQueue`: a quaternary min-heap, transcribed so that equal priorities leave in .NET's order. */
class HeapState implements EnumerableState {
  nodes: HeapNode[] = [];
  version = 0;
  /** The length of .NET's node array, which an addition to a full array grows; a read of `Capacity` is unavailable. */
  capacity = 0;

  constructor(
    private readonly order: Comparison,
    /** The comparer object the program passed, which `Comparer` returns. */
    readonly comparer: Value,
    readonly elementType: Type,
    readonly priorityType: Type,
    /** The `(TElement, TPriority)` tuple of a node, as `UnorderedItems` and `EnqueueRange` see it. */
    readonly tupleOf: (node: HeapNode) => Value
  ) {}

  private callbackDepth = 0;

  compare(priority: Value, other: Value): number {
    return this.inCallback(() => this.order(priority, other));
  }

  inCallback<T>(callback: () => T): T {
    this.callbackDepth++;
    try {
      return callback();
    } finally {
      this.callbackDepth--;
    }
  }

  checkMutable(): void {
    if (this.callbackDepth > 0) throw new UnavailableHere('比較の途中で自身を変更する PriorityQueue');
  }

  /** Grows the capacity to at least a size as .NET's does: by doubling, by at least 4. */
  grow(size: number): void {
    this.capacity = Math.max(this.capacity * 2, this.capacity + 4, size);
  }

  enqueue(node: HeapNode): void {
    if (this.nodes.length === this.capacity) this.grow(this.nodes.length + 1);
    const index = this.nodes.length;
    this.nodes.push(node);
    this.moveUp(node, index);
    this.version++;
  }

  dequeue(): HeapNode {
    if (this.nodes.length === 0) fail('System.InvalidOperationException', 'Queue empty.');
    const root = this.nodes[0];
    const last = this.nodes.pop() as HeapNode;
    if (this.nodes.length > 0) this.moveDown(last, 0);
    this.version++;
    return root;
  }

  /** Removes the node at an index, moving the last node into its place as .NET's `Remove` does. */
  removeAt(index: number): HeapNode {
    const removed = this.nodes[index];
    const last = this.nodes.pop() as HeapNode;
    if (index < this.nodes.length) {
      if (this.compare(last.priority, removed.priority) < 0) this.moveUp(last, index);
      else this.moveDown(last, index);
    }
    this.version++;
    return removed;
  }

  /** Orders nodes added in bulk, as .NET's `Heapify` does. */
  heapify(): void {
    for (let index = (this.nodes.length - 2) >> 2; index >= 0; index--) this.moveDown(this.nodes[index], index);
  }

  moveUp(node: HeapNode, start: number): void {
    let index = start;
    while (index > 0) {
      const parentIndex = (index - 1) >> 2;
      const parent = this.nodes[parentIndex];
      if (this.compare(node.priority, parent.priority) < 0) {
        this.nodes[index] = parent;
        index = parentIndex;
      } else break;
    }
    this.nodes[index] = node;
  }

  moveDown(node: HeapNode, start: number): void {
    let index = start;
    const size = this.nodes.length;
    for (let child = (index << 2) + 1; child < size; child = (index << 2) + 1) {
      let minChild = this.nodes[child];
      let minIndex = child;
      const upper = Math.min(child + 4, size);
      for (let next = child + 1; next < upper; next++) {
        if (this.compare(this.nodes[next].priority, minChild.priority) < 0) {
          minChild = this.nodes[next];
          minIndex = next;
        }
      }
      if (this.compare(node.priority, minChild.priority) <= 0) break;
      this.nodes[index] = minChild;
      index = minIndex;
    }
    this.nodes[index] = node;
  }

  /**
   * The nodes in the order of the heap's array, as `UnorderedItems` enumerates them, failing for a change made since
   * this call, before the first MoveNext too.
   */
  enumerate(): Generator<Value> {
    return this.nodesSince(this.version);
  }

  private *nodesSince(version: number): Generator<Value> {
    for (const node of this.nodes) {
      if (this.version !== version) throw collectionModifiedAfterStart();
      yield this.tupleOf(node);
    }
    if (this.version !== version) throw collectionModifiedAfterStart();
  }

  references(): Value[] {
    return this.nodes.flatMap((node) => [node.element, node.priority]);
  }
}

/** A queue's state, which a call that changes the queue must not take while the queue's comparer runs. */
function heapOf(value: Value, isChanging = false): HeapState {
  if (value === undefined)
    fail('System.NullReferenceException', 'Object reference not set to an instance of an object.');
  const heap = (value as CsObject).native as HeapState;
  if (isChanging) heap.checkMutable();
  return heap;
}

/** The `(TElement, TPriority)` tuple type of a queue's nodes. */
function tupleType(call: NativeCall): NamedType {
  return libraryType(call, 'System.ValueTuple', [typeArgument(call, 0), typeArgument(call, 1)]);
}

function newHeap(call: NativeCall, comparer: Value): HeapState {
  const type = tupleType(call);
  return new HeapState(
    comparisonOf(call, comparer),
    comparer,
    typeArgument(call, 0),
    typeArgument(call, 1),
    (node) => new CsStruct(type, [node.element, node.priority])
  );
}

/**
 * Adds nodes from a sequence as .NET's `EnqueueRange` does: an empty heap takes them all and orders them at once,
 * after growing to the count of a collection or as they come, and another enqueues them one by one.
 */
function enqueueRange(
  call: NativeCall,
  heap: HeapState,
  source: Value,
  itemType: Type,
  nodeOf: (item: Value) => HeapNode
): void {
  const count = collectionCount(call, source, itemType);
  if (count !== undefined && count > heap.capacity - heap.nodes.length) heap.grow(heap.nodes.length + count);
  if (heap.nodes.length > 0) {
    for (const item of iterate(call, source, 'items')) {
      const node = nodeOf(item);
      call.frame.runtime.retainSlots(2, [node.element, node.priority]);
      heap.enqueue(node);
    }
    return;
  }
  for (const item of iterate(call, source, 'items')) {
    const node = nodeOf(item);
    call.frame.runtime.retainSlots(2, [node.element, node.priority]);
    if (heap.nodes.length === heap.capacity) heap.grow(heap.nodes.length + 1);
    heap.nodes.push(node);
  }
  heap.version++;
  if (heap.nodes.length > 1) heap.heapify();
}

function setEmpty(call: NativeCall, heap: HeapState, element: Value, priority: Value): void {
  refOf(element).set(evaluatorOf(call).defaultOf(heap.elementType));
  refOf(priority).set(evaluatorOf(call).defaultOf(heap.priorityType));
}

const PRIORITY_QUEUE = 'System.Collections.Generic.PriorityQueue`2';
const UNORDERED = `${PRIORITY_QUEUE}+UnorderedItemsCollection`;

defineNatives({
  [`${PRIORITY_QUEUE}..ctor()`]: (call, receiver) => setNative(receiver, newHeap(call, undefined)),
  [`${PRIORITY_QUEUE}..ctor(int)`]: (call, receiver, [capacity]) => {
    if ((capacity as number) < 0) failNegative(call, 'initialCapacity', capacity as number);
    const heap = newHeap(call, undefined);
    heap.capacity = capacity as number;
    return setNative(receiver, heap);
  },
  [`${PRIORITY_QUEUE}..ctor(IComparer<TPriority>?)`]: (call, receiver, [comparer]) =>
    setNative(receiver, newHeap(call, comparer as Value)),
  // .NET copies the items into an array of their count and orders them at once, as `EnqueueRange` does on an empty
  // queue.
  [`${PRIORITY_QUEUE}..ctor(IEnumerable<(TElement Element, TPriority Priority)>)`]: (call, receiver, [items]) => {
    if (items === undefined) failNull('items');
    const heap = newHeap(call, undefined);
    setNative(receiver, heap);
    enqueueRange(call, heap, items as Value, tupleType(call), (item) => ({
      element: (item as CsStruct).fields[0],
      priority: (item as CsStruct).fields[1],
    }));
    heap.capacity = heap.nodes.length;
  },
  [`${PRIORITY_QUEUE}.get_Count`]: (_call, receiver) => heapOf(receiver).nodes.length,
  [`${PRIORITY_QUEUE}.get_Comparer`]: (call, receiver) => {
    const heap = heapOf(receiver);
    return heap.comparer ?? defaultComparer(call, heap.priorityType);
  },
  [`${PRIORITY_QUEUE}.get_UnorderedItems`]: (call, receiver) => {
    const heap = heapOf(receiver);
    const items = new CsObject(libraryType(call, UNORDERED, [heap.elementType, heap.priorityType]), []);
    items.native = heap;
    return items;
  },
  [`${PRIORITY_QUEUE}.Clear`]: (_call, receiver) => {
    const heap = heapOf(receiver, true);
    heap.nodes = [];
    heap.version++;
    return;
  },
  [`${PRIORITY_QUEUE}.Enqueue`]: (call, receiver, [element, priority]) => {
    call.frame.runtime.retainSlots(2, [element as Value, priority as Value]);
    heapOf(receiver, true).enqueue({ element: element as Value, priority: priority as Value });
    return;
  },
  [`${PRIORITY_QUEUE}.EnqueueRange(IEnumerable<(TElement Element, TPriority Priority)>)`]: (
    call,
    receiver,
    [items]
  ) => {
    if (items === undefined) failNull('items');
    enqueueRange(call, heapOf(receiver, true), items as Value, tupleType(call), (item) => ({
      element: (item as CsStruct).fields[0],
      priority: (item as CsStruct).fields[1],
    }));
    return;
  },
  [`${PRIORITY_QUEUE}.EnqueueRange(IEnumerable<TElement>, TPriority)`]: (call, receiver, [elements, priority]) => {
    if (elements === undefined) failNull('elements');
    enqueueRange(call, heapOf(receiver, true), elements as Value, heapOf(receiver).elementType, (element) => ({
      element,
      priority: priority as Value,
    }));
    return;
  },
  [`${PRIORITY_QUEUE}.Dequeue`]: (_call, receiver) => heapOf(receiver, true).dequeue().element,
  [`${PRIORITY_QUEUE}.DequeueEnqueue`]: (_call, receiver, [element, priority]) => {
    const heap = heapOf(receiver, true);
    if (heap.nodes.length === 0) fail('System.InvalidOperationException', 'Queue empty.');
    const root = heap.nodes[0];
    const node = { element: element as Value, priority: priority as Value };
    if (heap.compare(node.priority, root.priority) > 0) heap.moveDown(node, 0);
    else heap.nodes[0] = node;
    heap.version++;
    return root.element;
  },
  [`${PRIORITY_QUEUE}.EnqueueDequeue`]: (_call, receiver, [element, priority]) => {
    const heap = heapOf(receiver, true);
    if (heap.nodes.length === 0 || heap.compare(priority as Value, heap.nodes[0].priority) <= 0)
      return element as Value;
    const root = heap.nodes[0];
    heap.moveDown({ element: element as Value, priority: priority as Value }, 0);
    heap.version++;
    return root.element;
  },
  [`${PRIORITY_QUEUE}.EnsureCapacity`]: (call, receiver, [capacity]) => {
    const heap = heapOf(receiver, true);
    if ((capacity as number) < 0) failNegative(call, 'capacity', capacity as number);
    if (heap.capacity < (capacity as number)) {
      heap.grow(capacity as number);
      heap.version++;
    }
    return unshownCapacity(call, heap.capacity);
  },
  [`${PRIORITY_QUEUE}.Peek`]: (_call, receiver) => {
    const heap = heapOf(receiver);
    if (heap.nodes.length === 0) fail('System.InvalidOperationException', 'Queue empty.');
    return heap.nodes[0].element;
  },
  [`${PRIORITY_QUEUE}.Remove`]: (call, receiver, [element, removedElement, priority, comparer]) => {
    const heap = heapOf(receiver, true);
    const equality = equalityOf(call, comparer as Value, heap.elementType);
    const index = heap.inCallback(() =>
      heap.nodes.findIndex((node) =>
        node.element === undefined
          ? element === undefined
          : element !== undefined && equality.equals(node.element, element as Value)
      )
    );
    if (index === -1) {
      setEmpty(call, heap, removedElement as Value, priority as Value);
      return false;
    }
    const removed = heap.removeAt(index);
    refOf(removedElement).set(removed.element);
    refOf(priority).set(removed.priority);
    return true;
  },
  [`${PRIORITY_QUEUE}.TrimExcess`]: (_call, receiver) => {
    const heap = heapOf(receiver, true);
    if (heap.nodes.length < Math.trunc(heap.capacity * 0.9)) {
      heap.capacity = heap.nodes.length;
      heap.version++;
    }
    return;
  },
  [`${PRIORITY_QUEUE}.TryDequeue`]: (call, receiver, [element, priority]) => {
    const heap = heapOf(receiver, true);
    if (heap.nodes.length === 0) {
      setEmpty(call, heap, element as Value, priority as Value);
      return false;
    }
    const node = heap.dequeue();
    refOf(element).set(node.element);
    refOf(priority).set(node.priority);
    return true;
  },
  [`${PRIORITY_QUEUE}.TryPeek`]: (call, receiver, [element, priority]) => {
    const heap = heapOf(receiver);
    if (heap.nodes.length === 0) {
      setEmpty(call, heap, element as Value, priority as Value);
      return false;
    }
    refOf(element).set(heap.nodes[0].element);
    refOf(priority).set(heap.nodes[0].priority);
    return true;
  },
  [`${UNORDERED}.get_Count`]: (_call, receiver) => heapOf(receiver).nodes.length,
  [`${UNORDERED}.GetEnumerator`]: (call, receiver) => {
    const heap = heapOf(receiver);
    return enumeratorStruct(
      call,
      `${UNORDERED}+Enumerator`,
      [heap.elementType, heap.priorityType],
      () => heap.enumerate(),
      [receiver]
    );
  },
  ...enumeratorNatives(`${UNORDERED}+Enumerator`),
});
