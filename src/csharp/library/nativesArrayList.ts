import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { runtimeTypeName, valuesEqual } from '../objects';
import type { MethodSymbol, Type } from '../types';
import { type CsArray, CsObject, isString, type Value } from '../values';
import {
  binarySearch,
  comparerNameOf,
  guardedComparison,
  indexOfValue,
  ListState,
  reverseRange,
  sortChecked,
} from './nativesCollections';
import { typeOf } from './nativesCore';
import {
  collectionElements,
  objectArray,
  objectComparison,
  objectEnumerator,
  objectEquality,
  objectType,
  setNative,
} from './objectCollections';
import { introSort } from './sort';
import {
  callImplementation,
  evaluatorOf,
  fail,
  failIndex,
  failNegative,
  failNull,
  failOutOfRange,
  libraryType,
  newArrayOf,
  stateOf,
  storeInArray,
  unsupportedCall,
} from './support';

// ---- ArrayList ----

const ARRAY_LIST = 'System.Collections.ArrayList';
const READ_ONLY_MESSAGE = 'Collection is read-only.';
const FIXED_SIZE_MESSAGE = 'Collection was of a fixed size.';

/**
 * The list a `GetRange` came from and that list's version then. .NET's range is a view, which any change of the list
 * makes invalid; here it is a copy, which reads alike until then, so a change through the range is unavailable.
 */
const rangeOrigins = new WeakMap<ListState, { list: ListState; version: number }>();

function arrayListOf(value: Value): ListState {
  const state = stateOf<ListState>(value);
  const origin = rangeOrigins.get(state);
  if (origin && origin.list.version !== origin.version)
    fail(
      'System.InvalidOperationException',
      'This range in the underlying list is invalid. A possible cause is that elements were removed.'
    );
  return state;
}

/** Which of `ArrayList.ReadOnly` and `ArrayList.FixedSize` made a wrapper, which shares the list it wraps. */
function wrapperOf(receiver: Value): 'ReadOnlyArrayList' | 'FixedSizeArrayList' | undefined {
  const name = (receiver as CsObject).type.symbol.name;
  return name === 'ReadOnlyArrayList' || name === 'FixedSizeArrayList' ? name : undefined;
}

/** Rejects a change to the elements of a read-only list, or with `resizes` to the count of a fixed-size one. */
function checkWritable(call: NativeCall, receiver: Value, resizes: boolean): void {
  if (rangeOrigins.has(stateOf<ListState>(receiver))) unsupportedCall(call, 'ArrayList.GetRange の範囲の変更');
  const wrapper = wrapperOf(receiver);
  if (wrapper === 'ReadOnlyArrayList') fail('System.NotSupportedException', READ_ONLY_MESSAGE);
  if (wrapper === 'FixedSizeArrayList' && resizes) fail('System.NotSupportedException', FIXED_SIZE_MESSAGE);
}

/** A list that can change, whose version changes with it so that an enumeration in progress fails. */
function writableList(call: NativeCall, receiver: Value, resizes: boolean): ListState {
  checkWritable(call, receiver, resizes);
  const list = arrayListOf(receiver);
  list.version++;
  return list;
}

function newArrayList(call: NativeCall, items: Value[], typeName = ARRAY_LIST): CsObject {
  const list = new CsObject(libraryType(call, typeName), []);
  const state = new ListState(items, objectType(call));
  state.capacity = items.length;
  list.native = state;
  return list;
}

/** A read-only ArrayList of elements, which `NotifyCollectionChangedEventArgs` gives as its changed items. */
export function readOnlyArrayList(call: NativeCall, items: Value[]): CsObject {
  return newArrayList(call, items, `${ARRAY_LIST}+ReadOnlyArrayList`);
}

/** A read-only ArrayList of the elements of a collection, boxed as objects. */
export function readOnlyCopy(call: NativeCall, collection: Value): CsObject {
  return readOnlyArrayList(call, collectionElements(call, collection, 'collection'));
}

/** Checks a range of `count` elements from `index` in a list of `size`, as ArrayList's range methods do. */
function checkRange(call: NativeCall, index: number, count: number, size: number): void {
  if (index < 0) failNegative(call, 'index', index);
  if (count < 0) failNegative(call, 'count', count);
  if (size - index < count)
    fail(
      'System.ArgumentException',
      'Offset and length were out of bounds for the array or count is greater than the number of elements from index to the end of the source collection.'
    );
}

function checkItemIndex(call: NativeCall, index: number, size: number): void {
  if (index < 0 || index >= size) failIndex(call);
}

function checkInsertIndex(call: NativeCall, index: number, size: number): void {
  if (index < 0 || index > size)
    failOutOfRange(
      call,
      'index',
      'Index was out of range. Must be non-negative and less than or equal to the size of the collection.'
    );
}

function sortList(call: NativeCall, receiver: Value, index: number, count: number, comparer: Value): void {
  checkWritable(call, receiver, false);
  checkRange(call, index, count, arrayListOf(receiver).items.length);
  const list = writableList(call, receiver, false);
  const compare = guardedComparison(call, objectComparison(call, comparer));
  sortChecked(call, comparerNameOf(call, comparer), () => introSort(list.items, index, count, compare));
}

function insertElements(call: NativeCall, receiver: Value, index: number, collection: Value): void {
  if (collection === undefined) failNull('c');
  checkWritable(call, receiver, true);
  const list = arrayListOf(receiver);
  checkInsertIndex(call, index, list.items.length);
  const added = collectionElements(call, collection, 'c');
  list.ensureCapacity(list.items.length + added.length);
  list.items.splice(index, 0, ...added);
  list.version++;
}

/** `LastIndexOf` over the `count` elements that end at `start`, checked as ArrayList's is. */
function lastIndexOf(call: NativeCall, items: Value[], value: Value, start: number, count: number): number {
  if (items.length > 0 && start < 0) failNegative(call, 'startIndex', start);
  if (items.length > 0 && count < 0) failNegative(call, 'count', count);
  if (items.length === 0) return -1;
  if (start >= items.length || count > start + 1)
    failOutOfRange(call, start >= items.length ? 'startIndex' : 'count', 'Larger than collection size.');
  const found = indexOfValue(call, items.slice(start - count + 1, start + 1), value, 0, true);
  return found < 0 ? -1 : found + start - count + 1;
}

const arrayListNatives: Record<string, NativeMethod> = {
  [`${ARRAY_LIST}..ctor()`]: (call, receiver) => setNative(receiver, new ListState([], objectType(call))),
  [`${ARRAY_LIST}..ctor(int)`]: (call, receiver, [capacity]) => {
    if ((capacity as number) < 0) failOutOfRange(call, 'capacity', "'capacity' must be non-negative.");
    const list = new ListState([], objectType(call));
    list.capacity = capacity as number;
    return setNative(receiver, list);
  },
  [`${ARRAY_LIST}..ctor(ICollection)`]: (call, receiver, [collection]) => {
    const list = new ListState(collectionElements(call, collection as Value, 'c'), objectType(call));
    list.capacity = list.items.length;
    return setNative(receiver, list);
  },
  [`${ARRAY_LIST}.get_Capacity`]: (_call, receiver) => arrayListOf(receiver).capacity,
  [`${ARRAY_LIST}.set_Capacity`]: (call, receiver, [capacity]) => {
    checkWritable(call, receiver, true);
    const list = arrayListOf(receiver);
    if ((capacity as number) < list.items.length)
      failOutOfRange(call, 'value', 'capacity was less than the current size.');
    list.capacity = capacity as number;
    return;
  },
  [`${ARRAY_LIST}.get_Count`]: (_call, receiver) => arrayListOf(receiver).items.length,
  [`${ARRAY_LIST}.get_IsFixedSize`]: (_call, receiver) => wrapperOf(receiver) !== undefined,
  [`${ARRAY_LIST}.get_IsReadOnly`]: (_call, receiver) => wrapperOf(receiver) === 'ReadOnlyArrayList',
  [`${ARRAY_LIST}.get_Item`]: (call, receiver, [index]) => {
    const list = arrayListOf(receiver);
    checkItemIndex(call, index as number, list.items.length);
    return list.items[index as number];
  },
  [`${ARRAY_LIST}.set_Item`]: (call, receiver, [index, value]) => {
    checkWritable(call, receiver, false);
    const list = arrayListOf(receiver);
    checkItemIndex(call, index as number, list.items.length);
    call.frame.runtime.chargeStore(list.items[index as number], value as Value);
    list.items[index as number] = value as Value;
    list.version++;
    return;
  },
  [`${ARRAY_LIST}.FixedSize`]: (call, _receiver, [list]) => wrap(call, list as Value, 'FixedSizeArrayList'),
  [`${ARRAY_LIST}.ReadOnly`]: (call, _receiver, [list]) => wrap(call, list as Value, 'ReadOnlyArrayList'),
  [`${ARRAY_LIST}.Repeat`]: (call, _receiver, [value, count]) => {
    if ((count as number) < 0) failNegative(call, 'count', count as number);
    call.frame.runtime.allocateSlots(count as number);
    return newArrayList(
      call,
      Array.from({ length: count as number }, () => value as Value)
    );
  },
  [`${ARRAY_LIST}.Add`]: (call, receiver, [value]) => {
    checkWritable(call, receiver, true);
    const list = arrayListOf(receiver);
    call.frame.runtime.retainSlots(1, [value as Value]);
    list.ensureCapacity(list.items.length + 1);
    list.items.push(value as Value);
    list.version++;
    return list.items.length - 1;
  },
  [`${ARRAY_LIST}.AddRange`]: (call, receiver, [collection]) => {
    insertElements(call, receiver, arrayListOf(receiver).items.length, collection as Value);
    return;
  },
  [`${ARRAY_LIST}.BinarySearch(object?)`]: (call, receiver, [value]) =>
    binarySearch(
      arrayListOf(receiver).items,
      value as Value,
      guardedComparison(call, objectComparison(call, undefined))
    ),
  [`${ARRAY_LIST}.BinarySearch(object?, IComparer?)`]: (call, receiver, [value, comparer]) =>
    binarySearch(
      arrayListOf(receiver).items,
      value as Value,
      guardedComparison(call, objectComparison(call, comparer as Value))
    ),
  [`${ARRAY_LIST}.BinarySearch(int, int, object?, IComparer?)`]: (call, receiver, [index, count, value, comparer]) => {
    const items = arrayListOf(receiver).items;
    checkRange(call, index as number, count as number, items.length);
    const slice = items.slice(index as number, (index as number) + (count as number));
    const found = binarySearch(
      slice,
      value as Value,
      guardedComparison(call, objectComparison(call, comparer as Value))
    );
    return found >= 0 ? found + (index as number) : ~(~found + (index as number));
  },
  [`${ARRAY_LIST}.Clear`]: (call, receiver) => {
    writableList(call, receiver, true).items = [];
    return;
  },
  [`${ARRAY_LIST}.Clone`]: (call, receiver) => {
    const items = [...arrayListOf(receiver).items];
    call.frame.runtime.allocateSlots(items.length);
    return newArrayList(call, items);
  },
  [`${ARRAY_LIST}.Contains`]: (call, receiver, [value]) =>
    indexOfValue(call, arrayListOf(receiver).items, value as Value) >= 0,
  [`${ARRAY_LIST}.CopyTo`]: (call, receiver, [array, index = 0]) => {
    const items = arrayListOf(receiver).items;
    if (array === undefined) failNull('dest');
    if ((index as number) < 0 || (index as number) + items.length > (array as CsArray).values.length)
      fail(
        'System.ArgumentException',
        "Destination array was not long enough. Check the destination index, length, and the array's lower bounds.",
        'destinationArray'
      );
    storeInArray(call, array as CsArray, index as number, items);
    return;
  },
  [`${ARRAY_LIST}.GetEnumerator`]: (call, receiver) =>
    objectEnumerator(call, () => arrayListOf(receiver).enumerate(), [receiver]),
  [`${ARRAY_LIST}.GetRange`]: (call, receiver, [index, count]) => {
    const items = arrayListOf(receiver).items;
    checkRange(call, index as number, count as number, items.length);
    const range = items.slice(index as number, (index as number) + (count as number));
    call.frame.runtime.allocateSlots(range.length);
    const list = newArrayList(call, range);
    const origin = arrayListOf(receiver);
    rangeOrigins.set(arrayListOf(list), { list: origin, version: origin.version });
    return list;
  },
  [`${ARRAY_LIST}.IndexOf(object?)`]: (call, receiver, [value]) =>
    indexOfValue(call, arrayListOf(receiver).items, value as Value),
  [`${ARRAY_LIST}.IndexOf(object?, int)`]: (call, receiver, [value, start]) => {
    const items = arrayListOf(receiver).items;
    checkSearchStart(call, start as number, items.length);
    return indexOfValue(call, items, value as Value, start as number);
  },
  [`${ARRAY_LIST}.IndexOf(object?, int, int)`]: (call, receiver, [value, start, count]) => {
    const items = arrayListOf(receiver).items;
    checkSearchStart(call, start as number, items.length);
    if ((count as number) < 0 || (start as number) > items.length - (count as number))
      failOutOfRange(
        call,
        'count',
        'Count must be positive and count must refer to a location within the string/array/collection.'
      );
    return indexOfValue(call, items, value as Value, start as number, false, (start as number) + (count as number));
  },
  [`${ARRAY_LIST}.Insert`]: (call, receiver, [index, value]) => {
    checkWritable(call, receiver, true);
    const list = arrayListOf(receiver);
    checkInsertIndex(call, index as number, list.items.length);
    call.frame.runtime.retainSlots(1, [value as Value]);
    list.ensureCapacity(list.items.length + 1);
    list.items.splice(index as number, 0, value as Value);
    list.version++;
    return;
  },
  [`${ARRAY_LIST}.InsertRange`]: (call, receiver, [index, collection]) => {
    insertElements(call, receiver, index as number, collection as Value);
    return;
  },
  [`${ARRAY_LIST}.LastIndexOf(object?)`]: (call, receiver, [value]) => {
    const items = arrayListOf(receiver).items;
    return lastIndexOf(call, items, value as Value, items.length - 1, items.length);
  },
  [`${ARRAY_LIST}.LastIndexOf(object?, int)`]: (call, receiver, [value, start]) => {
    const items = arrayListOf(receiver).items;
    if ((start as number) >= items.length)
      failOutOfRange(
        call,
        'startIndex',
        'Index was out of range. Must be non-negative and less than the size of the collection.'
      );
    return lastIndexOf(call, items, value as Value, start as number, (start as number) + 1);
  },
  [`${ARRAY_LIST}.LastIndexOf(object?, int, int)`]: (call, receiver, [value, start, count]) =>
    lastIndexOf(call, arrayListOf(receiver).items, value as Value, start as number, count as number),
  [`${ARRAY_LIST}.Remove`]: (call, receiver, [value]) => {
    checkWritable(call, receiver, true);
    const index = indexOfValue(call, arrayListOf(receiver).items, value as Value);
    if (index >= 0) writableList(call, receiver, true).items.splice(index, 1);
    return;
  },
  [`${ARRAY_LIST}.RemoveAt`]: (call, receiver, [index]) => {
    checkWritable(call, receiver, true);
    checkItemIndex(call, index as number, arrayListOf(receiver).items.length);
    writableList(call, receiver, true).items.splice(index as number, 1);
    return;
  },
  [`${ARRAY_LIST}.RemoveRange`]: (call, receiver, [index, count]) => {
    checkWritable(call, receiver, true);
    checkRange(call, index as number, count as number, arrayListOf(receiver).items.length);
    writableList(call, receiver, true).items.splice(index as number, count as number);
    return;
  },
  [`${ARRAY_LIST}.Reverse()`]: (call, receiver) => {
    writableList(call, receiver, false).items.reverse();
    return;
  },
  [`${ARRAY_LIST}.Reverse(int, int)`]: (call, receiver, [index, count]) => {
    checkWritable(call, receiver, false);
    checkRange(call, index as number, count as number, arrayListOf(receiver).items.length);
    reverseRange(writableList(call, receiver, false).items, index as number, count as number);
    return;
  },
  [`${ARRAY_LIST}.SetRange`]: (call, receiver, [index, collection]) => {
    checkWritable(call, receiver, false);
    const items = collectionElements(call, collection as Value, 'c');
    const list = arrayListOf(receiver);
    if ((index as number) < 0 || (index as number) > list.items.length - items.length)
      failOutOfRange(
        call,
        'index',
        'Index was out of range. Must be non-negative and less than or equal to the size of the collection.'
      );
    list.items.splice(index as number, items.length, ...items);
    list.version++;
    return;
  },
  [`${ARRAY_LIST}.Sort()`]: (call, receiver) => {
    sortList(call, receiver, 0, arrayListOf(receiver).items.length, undefined);
    return;
  },
  [`${ARRAY_LIST}.Sort(IComparer?)`]: (call, receiver, [comparer]) => {
    sortList(call, receiver, 0, arrayListOf(receiver).items.length, comparer as Value);
    return;
  },
  [`${ARRAY_LIST}.Sort(int, int, IComparer?)`]: (call, receiver, [index, count, comparer]) => {
    sortList(call, receiver, index as number, count as number, comparer as Value);
    return;
  },
  [`${ARRAY_LIST}.ToArray()`]: (call, receiver) => objectArray(call, [...arrayListOf(receiver).items]),
  [`${ARRAY_LIST}.ToArray(Type)`]: (call, receiver, [type]) => {
    if (type === undefined) failNull('type');
    const element = typeOf(type as Value);
    if (typeof element === 'string') return fail('System.NotSupportedException', 'Specified method is not supported.');
    const items = arrayListOf(receiver).items;
    const evaluator = evaluatorOf(call);
    for (const item of items) {
      if (item !== undefined && !evaluator.isInstanceOf(item, element))
        fail(
          'System.InvalidCastException',
          `Unable to cast object of type '${runtimeTypeName(call.frame.runtime.runtimeTypeOf(item) as Type)}' to type '${runtimeTypeName(element)}'.`
        );
    }
    const array = newArrayOf(call, element, items.length, () => evaluator.defaultOf(element));
    storeInArray(call, array, 0, items);
    return array;
  },
  [`${ARRAY_LIST}.TrimToSize`]: (call, receiver) => {
    checkWritable(call, receiver, true);
    const list = arrayListOf(receiver);
    list.capacity = list.items.length;
    return;
  },
};
defineNatives(arrayListNatives);

function wrap(call: NativeCall, list: Value, typeName: 'FixedSizeArrayList' | 'ReadOnlyArrayList'): CsObject {
  if (list === undefined) failNull('list');
  const wrapper = new CsObject(libraryType(call, `${ARRAY_LIST}+${typeName}`), []);
  wrapper.native = arrayListOf(list);
  return wrapper;
}

function checkSearchStart(call: NativeCall, start: number, size: number): void {
  if (start < 0 || start > size)
    failOutOfRange(
      call,
      'startIndex',
      'Index was out of range. Must be non-negative and less than or equal to the size of the collection.'
    );
}

// ---- StringComparer as a non-generic comparer ----

/** A StringComparer's own member for strings, called as it is implemented for the comparer's class. */
function stringMember(call: NativeCall, name: string, arity: number): MethodSymbol {
  return call.frame.runtime.library
    .typeNamed('System.StringComparer')
    .methods.find(
      (method) =>
        method.name === name &&
        method.parameters.length === arity &&
        method.parameters.every(
          (parameter) => parameter.type.kind === 'named' && parameter.type.symbol.special === 'string'
        )
    ) as MethodSymbol;
}

defineNatives({
  'System.StringComparer.Compare(object?, object?)': (call, receiver, [a, b]) => {
    if (a === b) return 0;
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    if (isString(a) && isString(b)) return callImplementation(call, stringMember(call, 'Compare', 2), receiver, [a, b]);
    // A pair of other objects compares as Comparer.Default compares it, which throws for one not IComparable.
    return objectComparison(call, undefined)(a as Value, b as Value);
  },
  'System.StringComparer.Equals(object?, object?)': (call, receiver, [a, b]) => {
    if (a === b) return true;
    if (a === undefined || b === undefined) return false;
    if (isString(a) && isString(b)) return callImplementation(call, stringMember(call, 'Equals', 2), receiver, [a, b]);
    return valuesEqual(evaluatorOf(call), a as Value, b as Value, call.frame);
  },
  'System.StringComparer.GetHashCode(object)': (call, receiver, [value]) => {
    if (value === undefined) failNull('obj');
    if (isString(value)) return callImplementation(call, stringMember(call, 'GetHashCode', 1), receiver, [value]);
    return objectEquality(call, undefined).hash(value as Value);
  },
});
