import {
  bufferCapacity,
  changeString,
  keepVecCapacity,
  reservedCapacity,
  reserveVec,
  reserveVecExact,
  setStringCapacity,
  setVecCapacity,
  shrinkVec,
  stringByteLength,
  stringCapacity,
  vecCapacity,
} from '../capacity';
import { UnsupportedAtRun } from '../runtime';
import type { Type } from '../types';
import { utf8Bytes } from '../utf8';
import { type IterValue, sliceLength, textOf, UNIT_VALUE, type Value } from '../values';
import { isTrustedLen, iteratorLowerBound } from './iterators';
import { layoutOf, sizeOf } from './layout';
import { deref, libraryPanic, type NativeContext, placeOf } from './support';

const USIZE_MAX = 2n ** 64n - 1n;
const ISIZE_MAX = 2n ** 63n - 1n;

const vecIteratorBuffers = new WeakMap<IterValue, { capacity: number; element: Type }>();

export function recordVecIteratorBuffer(iter: IterValue, items: Value[], element: Type): void {
  vecIteratorBuffers.set(iter, { capacity: bufferCapacity(items, items.length), element });
}

/** The capacity of a Vec collected into the source's buffer, when its alignment and element sizes permit reuse. */
export function inPlaceCapacity(ctx: NativeContext, source: IterValue, element: Type): number | undefined {
  const buffer = vecIteratorBuffers.get(source);
  if (!buffer) return;
  try {
    const from = layoutOf(buffer.element, undefined, ctx);
    const to = layoutOf(element, undefined, ctx);
    if (from.size > 0 && to.size > 0 && from.align === to.align && to.size <= from.size) {
      return Math.floor((buffer.capacity * from.size) / to.size);
    }
  } catch (error) {
    if (!(error instanceof UnsupportedAtRun)) throw error;
  }
}

export function intoStringBytes(value: Value, ctx: NativeContext): bigint[] {
  const bytes = utf8Bytes(textOf(value), ctx.runtime);
  setVecCapacity(bytes, stringCapacity(value));
  return bytes;
}

/**
 * `RawVec`'s check of a length and the room asked beyond it (`with_capacity`, `reserve`), which panics when they
 * overflow a `usize` or their elements' bytes overflow an `isize`.
 */
export function checkVecCapacity(
  ctx: Pick<NativeContext, 'span'>,
  len: number,
  additional: Value,
  elemSize: number
): void {
  const capacity = BigInt(len) + (additional as bigint);
  if (capacity > USIZE_MAX || capacity * BigInt(elemSize) > ISIZE_MAX) {
    libraryPanic(ctx, 'capacity overflow', 'alloc/src/raw_vec/mod.rs:28:5');
  }
}

export function allocVecElements(
  ctx: Pick<NativeContext, 'runtime' | 'span'>,
  len: number,
  additional: bigint,
  elemSize: number
): number {
  checkVecCapacity(ctx, len, additional, elemSize);
  const count = Number(additional);
  ctx.runtime.allocate(count, (BigInt(len) + additional) * BigInt(elemSize));
  return count;
}

export function repeatedLength(ctx: Pick<NativeContext, 'span'>, length: number, count: bigint): bigint {
  const result = BigInt(length) * count;
  if (result > USIZE_MAX) libraryPanic(ctx, 'capacity overflow', 'alloc/src/slice.rs:524:50');
  return result;
}

/**
 * hashbrown's check of the elements a table must hold (`with_capacity`, `reserve`): it panics when their buckets
 * (eight for every seven elements, rounded up to a power of two) or the table's bytes overflow.
 */
export function checkTableCapacity(ctx: NativeContext, len: number, additional: Value, entrySize: number): void {
  const capacity = BigInt(len) + (additional as bigint);
  let overflows = capacity > USIZE_MAX || capacity * 8n > USIZE_MAX;
  if (!overflows && capacity >= 15n) {
    let buckets = 1n;
    while (buckets < (capacity * 8n) / 7n) buckets *= 2n;
    // The entries, then a control byte for each bucket and a group's more.
    overflows = buckets > 2n ** 63n || buckets * BigInt(entrySize + 1) + 8n > ISIZE_MAX;
  }
  if (overflows) libraryPanic(ctx, 'Hash table capacity overflow', '/rust/deps/hashbrown-0.17.1/src/raw.rs:36:40');
}

function vec(self: Value): Value[] {
  return deref(self) as Value[];
}

function elemType(ctx: NativeContext): Type {
  return ctx.typeArgs[0];
}

/** The natives that add this many elements, which make room first as `RawVec::reserve` does. */
const VEC_GROWING: Record<string, (args: Value[]) => number | bigint> = {
  push: () => 1,
  insert: () => 1,
  push_back: () => 1,
  push_front: () => 1,
  extend_from_slice: ([, other]) => sliceLength(deref(other)),
  append: ([, other]) => vec(other).length,
  resize: resizeAdditional,
  resize_with: resizeAdditional,
};

/** The argument these natives take by value to store, which a panic before storing it must drop. */
const VEC_GROWING_ELEMENT: Record<string, number> = { push: 1, insert: 2, push_back: 1, push_front: 1, resize: 2 };

function resizeAdditional([self, newLen]: Value[]): bigint {
  const additional = (newLen as bigint) - BigInt(vec(self).length);
  return additional > 0n ? additional : 0n;
}

/** The natives that may remove elements, after which the collection keeps its capacity. */
const VEC_SHRINKING = new Set([
  'pop',
  'pop_back',
  'pop_front',
  'remove',
  'swap_remove',
  'truncate',
  'clear',
  'drain',
  'retain',
  'retain_mut',
  'dedup',
  'dedup_by',
  'dedup_by_key',
  'split_off',
  'resize',
  'resize_with',
]);

const vecCapacityNatives: Record<string, (args: Value[], ctx: NativeContext) => Value> = {
  with_capacity: ([capacity], ctx) => {
    checkVecCapacity(ctx, 0, capacity, sizeOf(elemType(ctx), ctx));
    const items: Value[] = [];
    setVecCapacity(items, Number(capacity as bigint));
    return items;
  },
  capacity: ([self], ctx) => {
    const size = sizeOf(elemType(ctx), ctx);
    return size === 0 ? 2n ** 64n - 1n : BigInt(vecCapacity(vec(self), vec(self).length, size));
  },
  reserve: ([self, additional], ctx) => {
    const items = vec(self);
    const size = sizeOf(elemType(ctx), ctx);
    checkVecCapacity(ctx, items.length, additional, size);
    reserveVec(items, items.length, Number(additional as bigint), size);
    return UNIT_VALUE;
  },
  reserve_exact: ([self, additional], ctx) => {
    checkVecCapacity(ctx, vec(self).length, additional, sizeOf(elemType(ctx), ctx));
    reserveVecExact(vec(self), vec(self).length, Number(additional as bigint));
    return UNIT_VALUE;
  },
  shrink_to_fit: ([self]) => {
    shrinkVec(vec(self), vec(self).length, 0);
    return UNIT_VALUE;
  },
  shrink_to: ([self, min]) => {
    shrinkVec(vec(self), vec(self).length, Number(min as bigint));
    return UNIT_VALUE;
  },
};

/** Adds the capacity natives, and makes the natives that add or remove elements keep the capacity as std does. */
export function withCapacity(
  natives: Record<string, (args: Value[], ctx: NativeContext) => Value>
): Record<string, (args: Value[], ctx: NativeContext) => Value> {
  const tracked = { ...natives, ...vecCapacityNatives };
  for (const [name, native] of Object.entries(natives)) {
    const additional = VEC_GROWING[name];
    if (additional) {
      tracked[name] = (args, ctx) => {
        const items = vec(args[0]);
        const length = items.length;
        const count = BigInt(additional(args));
        if (count === 0n) {
          keepVecCapacity(items, length);
          return native(args, ctx);
        }
        const size = sizeOf(elemType(ctx), ctx);
        const element = VEC_GROWING_ELEMENT[name];
        if (element !== undefined) ctx.discardedArgs = [element];
        checkVecCapacity(ctx, length, count, size);
        ctx.discardedArgs = undefined;
        reserveVec(items, length, Number(count), size);
        return native(args, ctx);
      };
    } else if (VEC_SHRINKING.has(name)) {
      tracked[name] = (args, ctx) => {
        const items = vec(args[0]);
        keepVecCapacity(items, items.length);
        return native(args, ctx);
      };
    }
  }
  return tracked;
}

/**
 * How `extend` makes room: all at once for a `TrustedLen` iterator, and otherwise whenever full, by the size hint's
 * lower bound plus one.
 */
export function extendRoom(ctx: NativeContext, items: Value[], iterator: IterValue, shape: Type): () => void {
  const size = sizeOf(elemType(ctx), ctx);
  const reserve = (additional: bigint): void => {
    checkVecCapacity(ctx, items.length, additional, size);
    reserveVec(items, items.length, Number(additional), size);
  };
  if (isTrustedLen(shape)) {
    reserve(iteratorLowerBound(iterator, shape));
    return () => {};
  }
  return () => {
    if (vecCapacity(items, items.length, size) === items.length) reserve(iteratorLowerBound(iterator, shape) + 1n);
  };
}

/** The natives that change a `String`'s length, which make room first as `RawVec::reserve` does. */
const STRING_RESIZING = new Set([
  'insert',
  'insert_str',
  'replace_range',
  'remove',
  'truncate',
  'clear',
  'retain',
  'drain',
  'split_off',
]);

const stringCapacityNatives: Record<string, (args: Value[], ctx: NativeContext) => Value> = {
  capacity: ([self]) => BigInt(stringCapacity(self)),
  reserve: ([self, additional], ctx) => {
    const place = placeOf(self);
    const len = stringByteLength(place);
    checkVecCapacity(ctx, len, additional, 1);
    setStringCapacity(place, reservedCapacity(stringCapacity(place), len, Number(additional as bigint), 1));
    return UNIT_VALUE;
  },
  reserve_exact: ([self, additional], ctx) => {
    const place = placeOf(self);
    const len = stringByteLength(place);
    checkVecCapacity(ctx, len, additional, 1);
    const needed = len + Number(additional as bigint);
    setStringCapacity(place, Math.max(stringCapacity(place), needed));
    return UNIT_VALUE;
  },
  shrink_to_fit: ([self]) => {
    const place = placeOf(self);
    setStringCapacity(place, stringByteLength(place));
    return UNIT_VALUE;
  },
  shrink_to: ([self, min]) => {
    const place = placeOf(self);
    const target = Math.max(stringByteLength(place), Number(min as bigint));
    setStringCapacity(place, Math.min(stringCapacity(place), target));
    return UNIT_VALUE;
  },
};

/** Adds the capacity natives, and makes the natives that change the length keep the capacity as std does. */
export function withStringCapacity(
  natives: Record<string, (args: Value[], ctx: NativeContext) => Value>
): Record<string, (args: Value[], ctx: NativeContext) => Value> {
  const tracked = { ...natives, ...stringCapacityNatives };
  for (const name of STRING_RESIZING) {
    const native = natives[name];
    tracked[name] = (args, ctx) => {
      let result: Value = UNIT_VALUE;
      changeString(placeOf(args[0]), () => {
        result = native(args, ctx);
      });
      return result;
    };
  }
  return tracked;
}
