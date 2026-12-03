import { testPartialOrder } from '../ops';
import type { Type } from '../types';
import { swapOwnedElements, type Value } from '../values';
import { type NativeContext, onPanic } from './support';

export function heapify(ctx: NativeContext, heap: Value[], type: Type): Value[] {
  const end = heap.length;
  for (let index = Math.floor(end / 2) - 1; index >= 0; index--) siftDownRange(ctx, heap, index, end, type);
  return heap;
}

export function heapIntoSortedVec(ctx: NativeContext, heap: Value[], type: Type): Value[] {
  for (let end = heap.length - 1; end > 0; end--) {
    swapOwnedElements(heap, 0, end);
    siftDownRange(ctx, heap, 0, end, type);
  }
  return heap;
}

export function rebuildHeapTail(ctx: NativeContext, heap: Value[], start: number, type: Type): void {
  const tail = heap.length - start;
  if (tail === 0) return;
  const levels = heap.length <= 2048 ? Math.floor(Math.log2(start)) : 11;
  if (start < tail || 2 * heap.length < tail * levels) {
    heapify(ctx, heap, type);
  } else {
    for (let index = start; index < heap.length; index++) siftUp(ctx, heap, index, type);
  }
}

function siftDownRange(ctx: NativeContext, heap: Value[], start: number, end: number, type: Type): void {
  ctx.runtime.spend();
  let hole = start;
  let child = 2 * hole + 1;
  while (child + 1 < end) {
    ctx.runtime.spend();
    if (testPartialOrder('le', type, heap[child], heap[child + 1])) child++;
    if (testPartialOrder('ge', type, heap[hole], heap[child])) return;
    swapOwnedElements(heap, hole, child);
    hole = child;
    child = 2 * hole + 1;
  }
  if (child === end - 1 && testPartialOrder('lt', type, heap[hole], heap[child])) swapOwnedElements(heap, hole, child);
}

export function heapPush(ctx: NativeContext, heap: Value[], value: Value, type: Type): void {
  heap.push(value);
  siftUp(ctx, heap, heap.length - 1, type);
}

export function heapPop(ctx: NativeContext, heap: Value[], type: Type): Value | undefined {
  if (heap.length === 0) return undefined;
  swapOwnedElements(heap, 0, heap.length - 1);
  const top = heap.pop();
  return ctx.runtime.withRoots([top], () =>
    onPanic(
      ctx,
      () => {
        repairHeapRoot(ctx, heap, type);
        return top;
      },
      () => ctx.interp.dropper.drop(top, type)
    )
  );
}

function repairHeapRoot(ctx: NativeContext, heap: Value[], type: Type): void {
  let hole = 0;
  let child = 1;
  while (child < heap.length) {
    ctx.runtime.spend();
    if (child + 1 < heap.length && testPartialOrder('le', type, heap[child], heap[child + 1])) child++;
    swapOwnedElements(heap, hole, child);
    hole = child;
    child = 2 * hole + 1;
  }
  siftUp(ctx, heap, hole, type);
}

function siftUp(ctx: NativeContext, heap: Value[], start: number, type: Type): void {
  let index = start;
  while (index > 0) {
    ctx.runtime.spend();
    const parent = (index - 1) >> 1;
    if (testPartialOrder('le', type, heap[index], heap[parent])) break;
    swapOwnedElements(heap, index, parent);
    index = parent;
  }
}
