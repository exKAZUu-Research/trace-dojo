import { defineNatives, type NativeCall, UnavailableHere } from '../natives';
import type { NativeState } from '../runtime';
import type { Type } from '../types';
import type { CsObject, Value } from '../values';
import { type Comparison, comparisonOf } from './nativesCollections';
import { evaluatorOf, fail, failNegative, refOf, setNative, typeArgument } from './support';

interface HeapNode {
  element: Value;
  priority: Value;
}

/** .NET's `PriorityQueue`: a quaternary min-heap, transcribed so that equal priorities leave in .NET's order. */
class HeapState implements NativeState {
  nodes: HeapNode[] = [];
  /** How many of the program's comparers of this queue are running. */
  callbackDepth = 0;

  constructor(
    private readonly order: Comparison,
    readonly elementType: Type,
    readonly priorityType: Type
  ) {}

  compare(priority: Value, other: Value): number {
    this.callbackDepth++;
    try {
      return this.order(priority, other);
    } finally {
      this.callbackDepth--;
    }
  }

  enqueue(node: HeapNode): void {
    const index = this.nodes.length;
    this.nodes.push(node);
    this.moveUp(node, index);
  }

  dequeue(): HeapNode {
    if (this.nodes.length === 0) fail('System.InvalidOperationException', 'Queue empty.');
    const root = this.nodes[0];
    const last = this.nodes.pop() as HeapNode;
    if (this.nodes.length > 0) this.moveDown(last, 0);
    return root;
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

  references(): Value[] {
    return this.nodes.flatMap((node) => [node.element, node.priority]);
  }
}

/** A queue's state, which no call may take while that queue's comparer runs. */
function heapOf(value: Value): HeapState {
  if (value === undefined)
    fail('System.NullReferenceException', 'Object reference not set to an instance of an object.');
  const heap = (value as CsObject).native as HeapState;
  if (heap.callbackDepth > 0) throw new UnavailableHere('比較の途中で自身を使う PriorityQueue');
  return heap;
}

function newHeap(call: NativeCall, comparer: Value): HeapState {
  return new HeapState(comparisonOf(call, comparer), typeArgument(call, 0), typeArgument(call, 1));
}

function setEmpty(call: NativeCall, heap: HeapState, element: Value, priority: Value): void {
  refOf(element).set(evaluatorOf(call).defaultOf(heap.elementType));
  refOf(priority).set(evaluatorOf(call).defaultOf(heap.priorityType));
}

const PRIORITY_QUEUE = 'System.Collections.Generic.PriorityQueue`2';

defineNatives({
  [`${PRIORITY_QUEUE}..ctor()`]: (call, receiver) => setNative(receiver, newHeap(call, undefined)),
  [`${PRIORITY_QUEUE}..ctor(int)`]: (call, receiver, [capacity]) => {
    if ((capacity as number) < 0) failNegative(call, 'initialCapacity', capacity as number);
    return setNative(receiver, newHeap(call, undefined));
  },
  [`${PRIORITY_QUEUE}..ctor(IComparer<TPriority>?)`]: (call, receiver, [comparer]) =>
    setNative(receiver, newHeap(call, comparer as Value)),
  [`${PRIORITY_QUEUE}.get_Count`]: (_call, receiver) => heapOf(receiver).nodes.length,
  [`${PRIORITY_QUEUE}.Clear`]: (_call, receiver) => {
    heapOf(receiver).nodes = [];
    return;
  },
  [`${PRIORITY_QUEUE}.Enqueue`]: (call, receiver, [element, priority]) => {
    call.frame.runtime.retainSlots(2, [element as Value, priority as Value]);
    heapOf(receiver).enqueue({ element: element as Value, priority: priority as Value });
    return;
  },
  [`${PRIORITY_QUEUE}.Dequeue`]: (_call, receiver) => heapOf(receiver).dequeue().element,
  [`${PRIORITY_QUEUE}.EnqueueDequeue`]: (_call, receiver, [element, priority]) => {
    const heap = heapOf(receiver);
    if (heap.nodes.length === 0 || heap.compare(priority as Value, heap.nodes[0].priority) <= 0)
      return element as Value;
    const root = heap.nodes[0];
    heap.moveDown({ element: element as Value, priority: priority as Value }, 0);
    return root.element;
  },
  [`${PRIORITY_QUEUE}.Peek`]: (_call, receiver) => {
    const heap = heapOf(receiver);
    if (heap.nodes.length === 0) fail('System.InvalidOperationException', 'Queue empty.');
    return heap.nodes[0].element;
  },
  [`${PRIORITY_QUEUE}.TryDequeue`]: (call, receiver, [element, priority]) => {
    const heap = heapOf(receiver);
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
});
