/**
 * The capacity members of the generic collections, and the constructors that size a collection by its source: .NET
 * shows the length of each one's backing array, which grows and shrinks by its own rules. A collection made from a
 * source has a capacity that depends on the source's kind and history, which this grader does not follow, so reading it
 * is unavailable (sourceSized).
 */
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { sameType } from '../types';
import { CsObject, type Value } from '../values';
import { expandedPrime, primeAtLeast } from './hashtable';
import { iterate } from './iteration';
import {
  chargedElements,
  defaultEqualityComparer,
  fillDictionary,
  hashOfState,
  HashState,
  listOf,
  newHashState,
  sequenceOf,
  SequenceState,
} from './nativesCollections';
import { collectionCount } from './nativesLinq';
import { fail, failNegative, failNull, failOutOfRange, setNative, typeArgument, unsupportedCall } from './support';

/** The states of collections made from a source, whose capacity reads are unavailable. */
const sourceSized = new WeakSet<object>();

export function markSourceSized(state: object): void {
  sourceSized.add(state);
}

/**
 * A collection's capacity as a read shows it, unavailable for one made from a source, unless a statement drops it, as
 * a call of `EnsureCapacity` for its effect does.
 */
export function knownCapacity(call: NativeCall, state: object, capacity: number): number {
  if (sourceSized.has(state) && !call.isDiscarded) unsupportedCall(call, 'コピーで作ったコレクションの Capacity');
  return capacity;
}

const LIST = 'System.Collections.Generic.List`1';
const HASH_SET = 'System.Collections.Generic.HashSet`1';
/** .NET trims a set made from a sequence whose capacity is over this many times its count. */
const SHRINK_THRESHOLD = 3;

/** `ArgumentOutOfRangeException.ThrowIfLessThan` of a capacity below the count. */
function checkTrimCapacity(call: NativeCall, capacity: number, count: number): void {
  if (capacity < count)
    failOutOfRange(
      call,
      'capacity',
      `capacity ('${capacity}') must be greater than or equal to '${count}'.`,
      String(capacity)
    );
}

function trimSet(call: NativeCall, state: HashState, capacity: number): void {
  checkTrimCapacity(call, capacity, state.count);
  const size = primeAtLeast(capacity);
  if (size < state.capacity) state.compact(size);
}

/**
 * A set made from a sequence, as .NET makes it: a copy of a set of the same element type and comparer, which keeps its capacity and its
 * free slots while it is not too large, or else the elements added to a set sized by the source's count, trimmed when
 * duplicates left it mostly empty.
 */
const setFromCollection: NativeMethod = (call, receiver, [source, comparer]) => {
  if (source === undefined) failNull('collection');
  const state = newHashState(call, comparer as Value, typeArgument(call), undefined);
  setNative(receiver, state);
  markSourceSized(state);
  const other = source instanceof CsObject && source.native instanceof HashState ? source.native : undefined;
  if (other && !other.valueType && other.comparer === state.comparer && sameType(other.keyType, state.keyType)) {
    if (other.count === 0) return;
    if (expandedPrime(other.count + 1) >= other.capacity) {
      state.cloneFrom(other);
      return;
    }
    state.capacity = primeAtLeast(other.count);
  } else {
    const count = collectionCount(call, source as Value, state.keyType) ?? 0;
    if (count > 0) state.capacity = primeAtLeast(count);
  }
  for (const item of iterate(call, source as Value, 'collection')) state.insert(item, undefined, false);
  const used = state.entries.length;
  if (used > 0 && Math.trunc(state.capacity / used) > SHRINK_THRESHOLD) trimSet(call, state, state.count);
  return;
};

defineNatives({
  [`${LIST}.EnsureCapacity`]: (call, receiver, [capacity]) => {
    const list = listOf(receiver);
    if ((capacity as number) < 0) failOutOfRange(call, 'capacity', 'Non-negative number required.');
    list.ensureCapacity(capacity as number);
    return list.capacity;
  },
  [`${HASH_SET}..ctor(IEnumerable<T>)`]: setFromCollection,
  [`${HASH_SET}..ctor(IEnumerable<T>, IEqualityComparer<T>?)`]: setFromCollection,
  [`${HASH_SET}.get_Capacity`]: (call, receiver) =>
    knownCapacity(call, hashOfState(receiver), hashOfState(receiver).capacity),
  [`${HASH_SET}.get_Comparer`]: (call, receiver) => {
    const state = hashOfState(receiver);
    return state.comparer ?? defaultEqualityComparer(call, state.keyType);
  },
  [`${HASH_SET}.EnsureCapacity`]: (call, receiver, [capacity]) => {
    const state = hashOfState(receiver);
    if ((capacity as number) < 0)
      failOutOfRange(call, 'capacity', 'Specified argument was out of the range of valid values.');
    if (state.capacity < (capacity as number)) state.capacity = primeAtLeast(capacity as number);
    return knownCapacity(call, state, state.capacity);
  },
  [`${HASH_SET}.TrimExcess()`]: (call, receiver) => {
    const state = hashOfState(receiver);
    trimSet(call, state, state.count);
    return;
  },
  [`${HASH_SET}.TrimExcess(int)`]: (call, receiver, [capacity]) => {
    trimSet(call, hashOfState(receiver), capacity as number);
    return;
  },
});

/** The capacity of the array that .NET's `EnumerableHelpers.ToArray` reads a sequence of unknown length into. */
function bufferCapacity(length: number): number {
  if (length === 0) return 0;
  let capacity = 4;
  while (capacity < length) capacity *= 2;
  return capacity;
}

for (const name of ['Queue', 'Stack'] as const) {
  const prefix = `System.Collections.Generic.${name}\`1`;
  defineNatives({
    [`${prefix}..ctor(IEnumerable<T>)`]: (call, receiver, [source]) => {
      const isSized = source !== undefined && collectionCount(call, source as Value, typeArgument(call)) !== undefined;
      const state = new SequenceState(chargedElements(call, source as Value), name === 'Stack', typeArgument(call));
      state.capacity = isSized ? state.items.length : bufferCapacity(state.items.length);
      markSourceSized(state);
      return setNative(receiver, state);
    },
    [`${prefix}.get_Capacity`]: (call, receiver) =>
      knownCapacity(call, sequenceOf(receiver), sequenceOf(receiver).capacity),
    [`${prefix}.EnsureCapacity`]: (call, receiver, [capacity]) => {
      const state = sequenceOf(receiver);
      if ((capacity as number) < 0) failNegative(call, 'capacity', capacity as number);
      if (state.capacity < (capacity as number)) state.grow(capacity as number);
      return knownCapacity(call, state, state.capacity);
    },
    [`${prefix}.TrimExcess()`]: (_call, receiver) => {
      const state = sequenceOf(receiver);
      if (state.count < Math.trunc(state.capacity * 0.9)) {
        state.capacity = state.count;
        state.version++;
      }
      return;
    },
    [`${prefix}.TrimExcess(int)`]: (call, receiver, [capacity]) => {
      const state = sequenceOf(receiver);
      if ((capacity as number) < 0) failNegative(call, 'capacity', capacity as number);
      checkTrimCapacity(call, capacity as number, state.count);
      if (state.capacity !== capacity) {
        state.capacity = capacity as number;
        state.version++;
      }
      return;
    },
  });
}

const DICTIONARY = 'System.Collections.Generic.Dictionary`2';

defineNatives({
  [`${DICTIONARY}..ctor(IDictionary<TKey, TValue>)`]: (call, receiver, [source]) => {
    fillDictionary(call, receiver, source as Value);
    markSourceSized(hashOfState(receiver));
  },
  [`${DICTIONARY}..ctor(IDictionary<TKey, TValue>, IEqualityComparer<TKey>?)`]: (
    call,
    receiver,
    [source, comparer]
  ) => {
    fillDictionary(call, receiver, source as Value, comparer as Value);
    markSourceSized(hashOfState(receiver));
  },
  [`${DICTIONARY}..ctor(IEnumerable<KeyValuePair<TKey, TValue>>)`]: (call, receiver, [source]) => {
    fillDictionary(call, receiver, source as Value);
    markSourceSized(hashOfState(receiver));
  },
  [`${DICTIONARY}.TrimExcess()`]: (call, receiver) => {
    const state = hashOfState(receiver);
    trimSet(call, state, state.count);
    return;
  },
  [`${DICTIONARY}.TrimExcess(int)`]: (call, receiver, [capacity]) => {
    const state = hashOfState(receiver);
    // Dictionary's own check reports no values, where HashSet's does.
    if ((capacity as number) < state.count)
      fail(
        'System.ArgumentOutOfRangeException',
        'Specified argument was out of the range of valid values.',
        'capacity'
      );
    trimSet(call, state, capacity as number);
    return;
  },
  [`${DICTIONARY}.EnsureCapacity`]: (call, receiver, [capacity]) => {
    const state = hashOfState(receiver);
    if ((capacity as number) < 0)
      fail(
        'System.ArgumentOutOfRangeException',
        'Specified argument was out of the range of valid values.',
        'capacity'
      );
    if (state.capacity < (capacity as number)) state.capacity = primeAtLeast(capacity as number);
    return knownCapacity(call, state, state.capacity);
  },
});
