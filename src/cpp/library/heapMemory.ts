import { CppRuntimeError } from '../errors';
import { HeapBlock } from '../heapBlock';
import { bindPlacedValue, rawStorage } from '../objectCompiler';
import { erasePointee } from '../pointerCasts';
import type { Runtime } from '../runtime';
import { type FunctionInfo, pointerTo, SIZE_T, VOID } from '../types';
import { endLifetime, Liveness, NULL_PTR, Ptr, type Value } from '../values';
import { asNumber, native } from './support';

const VOID_POINTER = pointerTo(VOID);

/** The size above which macOS's `malloc` gives a null pointer. */
const MAX_ALLOCATION = 2 ** 47;

/** The functions of `<cstdlib>` that allocate and free storage without making or destroying objects. */
export function heapFunctions(): FunctionInfo[] {
  return [
    native('malloc', [SIZE_T], VOID_POINTER, ([size], { frame }) => allocate(frame.runtime, asNumber(size), 0)),
    native('calloc', [SIZE_T, SIZE_T], VOID_POINTER, ([count, size], { frame }) => {
      const bytes = asNumber(count) * asNumber(size);
      return allocate(frame.runtime, bytes, bytes);
    }),
    native('realloc', [VOID_POINTER, SIZE_T], VOID_POINTER, ([pointer, size], { frame }) =>
      reallocate(frame.runtime, pointer as Ptr, asNumber(size))
    ),
    native('free', [VOID_POINTER], VOID, ([pointer]) => {
      if (!(pointer as Ptr).isNull) endLifetime(blockOf(pointer as Ptr), Liveness.Deleted);
    }),
  ];
}

function allocate(runtime: Runtime, byteLength: number, zeroBytes: number): Ptr {
  if (byteLength > MAX_ALLOCATION) return NULL_PTR;
  runtime.reserve(1);
  const block = new HeapBlock(byteLength, zeroBytes, (type, location, isZero) => {
    runtime.reserve(1);
    return rawStorage(runtime, type, location, isZero);
  });
  return erasePointee(new Ptr(block, 0), VOID);
}

function reallocate(runtime: Runtime, pointer: Ptr, byteLength: number): Ptr {
  if (pointer.isNull) return allocate(runtime, byteLength, 0);
  const block = blockOf(pointer);
  const result = allocate(runtime, byteLength, Math.min(block.zeroBytes, byteLength));
  if (result.isNull) return result;
  if (block.element) {
    const moved = result.store as HeapBlock;
    const type = moved.typeAs(block.element);
    const kept = Math.min(block.length, moved.length);
    for (let index = 0; index < kept; index++) {
      const value: Value = block.values[index];
      moved.values[index] = value;
      bindPlacedValue(type, value, moved.location(index));
    }
  }
  // The elements live on in the new block, so only the old block ends.
  block.liveness = Liveness.Deleted;
  return result;
}

function blockOf(pointer: Ptr): HeapBlock {
  const { store, index } = pointer.allocationLocation();
  if (!(store instanceof HeapBlock) || index !== 0)
    throw new CppRuntimeError(
      'custom',
      'malloc などで確保した領域の先頭ではないアドレスを free（または realloc）しました。'
    );
  if (store.liveness === Liveness.Deleted)
    throw new CppRuntimeError('custom', '同じ領域を2回 free（または realloc）しました。');
  return store;
}
