import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { valuesEqual } from '../objects';
import type { Type } from '../types';
import { CsBox, CsObject, CsStruct, type Value } from '../values';
import { HashtableState, type HashtableView } from './hashtable';
import { collectionModifiedAfterStart, type EnumerableState, iterate, LibraryEnumerator } from './iteration';
import { guardedComparison, indexOfValue, sequenceNatives, sequenceOf, SequenceState } from './nativesCollections';
import { SortedState } from './nativesSorted';
import {
  collectionElements,
  copyElements,
  DICTIONARY_OUTSIDE_MESSAGES,
  objectComparison,
  objectEnumerator,
  objectEquality,
  objectType,
  setNative,
} from './objectCollections';
import {
  dictionaryKeyText,
  evaluatorOf,
  fail,
  failGreater,
  failIndex,
  failNegative,
  failNull,
  failOutOfRange,
  libraryType,
  refOf,
  stateOf,
  stepMeter,
  textOf,
} from './support';

// ---- DictionaryEntry ----

const ENTRY = 'System.Collections.DictionaryEntry';

/** A `DictionaryEntry` boxed, as the non-generic dictionaries' enumerators give it through `object Current`. */
function boxedEntry(call: NativeCall, key: Value, value: Value): CsBox {
  const type = libraryType(call, ENTRY);
  return new CsBox(type, new CsStruct(type, [key, value]));
}

function entryOf(boxed: Value): CsStruct {
  return (boxed as CsBox).value as CsStruct;
}

defineNatives({
  [`${ENTRY}..ctor`]: (_call, receiver, [key, value]) => {
    (receiver as CsStruct).fields[0] = key as Value;
    (receiver as CsStruct).fields[1] = value as Value;
    return;
  },
  [`${ENTRY}.get_Key`]: (_call, receiver) => (receiver as CsStruct).fields[0],
  [`${ENTRY}.set_Key`]: (_call, receiver, [key]) => {
    (receiver as CsStruct).fields[0] = key as Value;
    return;
  },
  [`${ENTRY}.get_Value`]: (_call, receiver) => (receiver as CsStruct).fields[1],
  [`${ENTRY}.set_Value`]: (_call, receiver, [value]) => {
    (receiver as CsStruct).fields[1] = value as Value;
    return;
  },
  [`${ENTRY}.Deconstruct`]: (_call, receiver, [key, value]) => {
    refOf(key).set((receiver as CsStruct).fields[0]);
    refOf(value).set((receiver as CsStruct).fields[1]);
    return;
  },
  [`${ENTRY}.ToString`]: (call, receiver) => {
    const [key, value] = (receiver as CsStruct).fields;
    return `[${textOf(call, key, objectType(call))}, ${textOf(call, value, objectType(call))}]`;
  },
});

/** The `IDictionaryEnumerator` types of Hashtable and SortedList, whose elements are boxed DictionaryEntry values. */
const DICTIONARY_ENUMERATORS = {
  Hashtable: 'System.Collections.Hashtable+HashtableEnumerator',
  SortedList: 'System.Collections.SortedList+SortedListEnumerator',
} as const;

function dictionaryEnumerator(
  call: NativeCall,
  owner: keyof typeof DICTIONARY_ENUMERATORS,
  enumerate: () => Iterator<Value>,
  holds: Value[]
): CsObject {
  const enumerator = new CsObject(libraryType(call, DICTIONARY_ENUMERATORS[owner]), []);
  enumerator.native = new LibraryEnumerator(enumerate(), holds, enumerate);
  return enumerator;
}

const ENUMERATION_OUTSIDE = 'Enumeration has either not started or has already finished.';

/** The current entry of a dictionary's enumerator, which .NET's throws for before the first and after the last. */
function currentEntry(receiver: Value, message = ENUMERATION_OUTSIDE): CsStruct {
  const enumerator = (receiver as CsObject).native as LibraryEnumerator;
  if (enumerator.position !== 'running') fail('System.InvalidOperationException', message);
  return entryOf(enumerator.current);
}

for (const [owner, prefix] of Object.entries(DICTIONARY_ENUMERATORS)) {
  // Hashtable's enumerator words a Key read outside the elements as one before them.
  const keyMessage = owner === 'Hashtable' ? 'Enumeration has not started. Call MoveNext.' : ENUMERATION_OUTSIDE;
  defineNatives({
    [`${prefix}.MoveNext`]: (_call, receiver) => ((receiver as CsObject).native as LibraryEnumerator).next(),
    [`${prefix}.Reset`]: (_call, receiver) => {
      ((receiver as CsObject).native as LibraryEnumerator).reset();
      return;
    },
    [`${prefix}.get_Current`]: (call, receiver) => {
      const [key, value] = currentEntry(receiver).fields;
      return boxedEntry(call, key, value);
    },
    [`${prefix}.get_Entry`]: (_call, receiver) => currentEntry(receiver),
    [`${prefix}.get_Key`]: (_call, receiver) => currentEntry(receiver, keyMessage).fields[0],
    [`${prefix}.get_Value`]: (_call, receiver) => currentEntry(receiver).fields[1],
  });
}

/** The DictionaryEntry values of any `IDictionary`, as the non-generic dictionaries' constructors read them. */
function dictionaryEntries(call: NativeCall, dictionary: Value, name: string): [Value, Value][] {
  if (dictionary === undefined) failNull(name);
  return [...iterate(call, dictionary)].map((entry) => {
    const [key, value] = entryOf(entry).fields;
    return [key, value];
  });
}

// ---- Hashtable ----

const HASHTABLE = 'System.Collections.Hashtable';

function hashtableOf(value: Value): HashtableState {
  return stateOf<HashtableState>(value);
}

function newHashtable(call: NativeCall, capacity: number, loadFactor: number, comparer: Value): HashtableState {
  if (capacity < 0) failNegative(call, 'capacity', capacity);
  if (!(loadFactor >= 0.1 && loadFactor <= 1))
    failOutOfRange(call, 'loadFactor', 'Load factor needs to be between 0.1 and 1.0.');
  const state = new HashtableState(objectEquality(call, comparer), capacity, loadFactor, comparer);
  state.retain = (values) => call.frame.runtime.retainSlots(1, values);
  state.store = (previous, next) => call.frame.runtime.chargeStore(previous, next);
  state.entryOf = (key, value) => boxedEntry(call, key, value);
  state.keyText = (key) => dictionaryKeyText(call, key, objectType(call));
  state.objectType = objectType(call);
  return state;
}

function fillHashtable(call: NativeCall, receiver: Value, dictionary: Value, comparer: Value): Value {
  if (dictionary === undefined) failNull('d');
  const entries = dictionaryEntries(call, dictionary, 'd');
  const state = newHashtable(call, entries.length, 1, comparer);
  for (const [key, value] of entries) addToHashtable(call, state, key, value);
  return setNative(receiver, state);
}

function addToHashtable(call: NativeCall, state: HashtableState, key: Value, value: Value): void {
  if (key === undefined) failNull('key');
  const existing = state.insert(key, value, true);
  if (existing === undefined) return;
  const object = objectType(call);
  fail(
    'System.ArgumentException',
    `Item has already been added. Key in dictionary: '${textOf(call, existing, object)}'  Key being added: '${textOf(call, key, object)}'`
  );
}

function checkedKey(key: Value): Value {
  if (key === undefined) failNull('key');
  return key;
}

/** A Hashtable's live view of its keys or values. */
const HASHTABLE_VIEWS = { KeyCollection: 0, ValueCollection: 1 } as const;

defineNatives({
  [`${HASHTABLE}..ctor()`]: (call, receiver) => setNative(receiver, newHashtable(call, 0, 1, undefined)),
  [`${HASHTABLE}..ctor(int)`]: (call, receiver, [capacity]) =>
    setNative(receiver, newHashtable(call, capacity as number, 1, undefined)),
  [`${HASHTABLE}..ctor(int, float)`]: (call, receiver, [capacity, loadFactor]) =>
    setNative(receiver, newHashtable(call, capacity as number, loadFactor as number, undefined)),
  [`${HASHTABLE}..ctor(IEqualityComparer?)`]: (call, receiver, [comparer]) =>
    setNative(receiver, newHashtable(call, 0, 1, comparer as Value)),
  [`${HASHTABLE}..ctor(int, IEqualityComparer?)`]: (call, receiver, [capacity, comparer]) =>
    setNative(receiver, newHashtable(call, capacity as number, 1, comparer as Value)),
  [`${HASHTABLE}..ctor(IDictionary)`]: (call, receiver, [dictionary]) =>
    fillHashtable(call, receiver, dictionary as Value, undefined),
  [`${HASHTABLE}..ctor(IDictionary, IEqualityComparer?)`]: (call, receiver, [dictionary, comparer]) =>
    fillHashtable(call, receiver, dictionary as Value, comparer as Value),
  [`${HASHTABLE}.get_Count`]: (_call, receiver) => hashtableOf(receiver).count,
  [`${HASHTABLE}.get_IsFixedSize`]: () => false,
  [`${HASHTABLE}.get_IsReadOnly`]: () => false,
  [`${HASHTABLE}.get_Item`]: (_call, receiver, [key]) => hashtableOf(receiver).get(checkedKey(key as Value)),
  [`${HASHTABLE}.set_Item`]: (_call, receiver, [key, value]) => {
    hashtableOf(receiver).insert(checkedKey(key as Value), value as Value, false);
    return;
  },
  [`${HASHTABLE}.get_Keys`]: (call, receiver) => hashtableView(call, receiver, 'KeyCollection'),
  [`${HASHTABLE}.get_Values`]: (call, receiver) => hashtableView(call, receiver, 'ValueCollection'),
  [`${HASHTABLE}.Add`]: (call, receiver, [key, value]) => {
    addToHashtable(call, hashtableOf(receiver), key as Value, value as Value);
    return;
  },
  [`${HASHTABLE}.Clear`]: (_call, receiver) => {
    hashtableOf(receiver).clear();
    return;
  },
  // .NET's clone adds the entries anew to a table sized for their count, in its enumeration order.
  [`${HASHTABLE}.Clone`]: (call, receiver) => {
    const source = hashtableOf(receiver);
    const clone = new CsObject(libraryType(call, HASHTABLE), []);
    const state = newHashtable(call, source.count, 1, source.comparer);
    state.loadFactor = source.loadFactor;
    for (const entry of source.enumerate()) {
      const [key, value] = entryOf(entry).fields;
      state.insert(key, value, false);
    }
    clone.native = state;
    return clone;
  },
  [`${HASHTABLE}.Contains`]: (_call, receiver, [key]) => hashtableOf(receiver).find(checkedKey(key as Value)) >= 0,
  [`${HASHTABLE}.ContainsKey`]: (_call, receiver, [key]) => hashtableOf(receiver).find(checkedKey(key as Value)) >= 0,
  [`${HASHTABLE}.ContainsValue`]: (call, receiver, [value]) => {
    const evaluator = evaluatorOf(call);
    const step = stepMeter(call);
    for (const [, item] of hashtableOf(receiver).liveEntries()) {
      step();
      if (
        value === undefined
          ? item === undefined
          : item !== undefined && valuesEqual(evaluator, item, value as Value, call.frame)
      )
        return true;
    }
    return false;
  },
  [`${HASHTABLE}.GetEnumerator`]: (call, receiver) =>
    dictionaryEnumerator(call, 'Hashtable', () => hashtableOf(receiver).enumerate(), [receiver]),
  [`${HASHTABLE}.Remove`]: (_call, receiver, [key]) => {
    hashtableOf(receiver).remove(checkedKey(key as Value));
    return;
  },
});

function hashtableView(call: NativeCall, receiver: Value, name: keyof typeof HASHTABLE_VIEWS): CsObject {
  const view = new CsObject(libraryType(call, `${HASHTABLE}+${name}`), []);
  view.native = hashtableOf(receiver).view(HASHTABLE_VIEWS[name]);
  return view;
}

for (const name of Object.keys(HASHTABLE_VIEWS)) {
  const prefix = `${HASHTABLE}+${name}`;
  defineNatives({
    [`${prefix}.get_Count`]: (_call, receiver) => stateOf<HashtableView>(receiver).count,
    [`${prefix}.GetEnumerator`]: (call, receiver) =>
      objectEnumerator(
        call,
        () => stateOf<HashtableView>(receiver).enumerate(),
        [receiver],
        DICTIONARY_OUTSIDE_MESSAGES
      ),
  });
}

// ---- SortedList ----

const SORTED_LIST = 'System.Collections.SortedList';
const NESTED_TYPE_MESSAGE =
  'This operation is not supported on SortedList nested types because they require modifying the original SortedList.';

/** A non-generic SortedList, whose capacity .NET grows to 16 and then doubles. */
class SortedListState extends SortedState {
  capacity = 0;

  ensureCapacity(size: number): void {
    if (size <= this.capacity) return;
    this.capacity = Math.max(this.capacity === 0 ? 16 : this.capacity * 2, size);
  }
}

function sortedListOf(value: Value): SortedListState {
  return stateOf<SortedListState>(value);
}

function newSortedList(call: NativeCall, comparer: Value, capacity = 0): SortedListState {
  const object = objectType(call);
  const state = new SortedListState(
    guardedComparison(call, objectComparison(call, comparer)),
    object,
    object,
    (key, value) => boxedEntry(call, key, value),
    (key) => dictionaryKeyText(call, key, object)
  );
  state.capacity = capacity;
  state.retain = (baseSlots, values) => call.frame.runtime.retainSlots(baseSlots, values);
  state.store = (previous, next) => call.frame.runtime.chargeStore(previous, next);
  return state;
}

function fillSortedList(call: NativeCall, receiver: Value, dictionary: Value, comparer: Value): Value {
  const entries = dictionaryEntries(call, dictionary, 'd');
  const state = newSortedList(call, comparer, entries.length);
  for (const [key, value] of entries) addToSortedList(call, state, key, value);
  return setNative(receiver, state);
}

function addToSortedList(call: NativeCall, state: SortedListState, key: Value, value: Value): void {
  if (key === undefined) failNull('key');
  const { index, isFound } = state.position(key);
  if (isFound) {
    const object = objectType(call);
    fail(
      'System.ArgumentException',
      `Item has already been added. Key in dictionary: '${textOf(call, state.keys[index], object)}'  Key being added: '${textOf(call, key, object)}'`
    );
  }
  state.ensureCapacity(state.keys.length + 1);
  state.insert(key, value, false);
}

function indexOfKey(state: SortedListState, key: Value): number {
  if (key === undefined) failNull('key');
  const { index, isFound } = state.position(key);
  return isFound ? index : -1;
}

function sortedIndex(call: NativeCall, state: SortedListState, index: number): number {
  if (index < 0 || index >= state.keys.length) failIndex(call);
  return index;
}

/** A SortedList's live list of its keys or its values, enumerated as its own enumeration checks for changes. */
class SortedListColumn implements EnumerableState {
  constructor(
    readonly list: SortedListState,
    readonly column: 'keys' | 'values'
  ) {}

  *enumerate(): Generator<Value> {
    const version = this.list.version;
    for (let index = 0; index < this.list.keys.length; index++) {
      if (this.list.version !== version) throw collectionModifiedAfterStart();
      yield this.list[this.column][index];
    }
    if (this.list.version !== version) throw collectionModifiedAfterStart();
  }

  references(): Value[] {
    return this.list.references();
  }

  display(): { kind: 'array'; items: [string, Value, Type][] } {
    return {
      kind: 'array',
      items: [...this.enumerate()].map((item, index) => [String(index), item, this.list.keyType]),
    };
  }
}

function columnOf(value: Value): SortedListColumn {
  return stateOf<SortedListColumn>(value);
}

defineNatives({
  [`${SORTED_LIST}..ctor()`]: (call, receiver) => setNative(receiver, newSortedList(call, undefined)),
  [`${SORTED_LIST}..ctor(int)`]: (call, receiver, [capacity]) => {
    if ((capacity as number) < 0) failNegative(call, 'initialCapacity', capacity as number);
    return setNative(receiver, newSortedList(call, undefined, capacity as number));
  },
  [`${SORTED_LIST}..ctor(IComparer?)`]: (call, receiver, [comparer]) =>
    setNative(receiver, newSortedList(call, comparer as Value)),
  [`${SORTED_LIST}..ctor(IComparer?, int)`]: (call, receiver, [comparer, capacity]) => {
    if ((capacity as number) < 0) failNegative(call, 'initialCapacity', capacity as number);
    return setNative(receiver, newSortedList(call, comparer as Value, capacity as number));
  },
  [`${SORTED_LIST}..ctor(IDictionary)`]: (call, receiver, [dictionary]) =>
    fillSortedList(call, receiver, dictionary as Value, undefined),
  [`${SORTED_LIST}..ctor(IDictionary, IComparer?)`]: (call, receiver, [dictionary, comparer]) =>
    fillSortedList(call, receiver, dictionary as Value, comparer as Value),
  [`${SORTED_LIST}.get_Capacity`]: (_call, receiver) => sortedListOf(receiver).capacity,
  [`${SORTED_LIST}.set_Capacity`]: (call, receiver, [capacity]) => {
    const state = sortedListOf(receiver);
    if ((capacity as number) < state.keys.length)
      failOutOfRange(call, 'value', 'capacity was less than the current size.');
    state.capacity = capacity as number;
    return;
  },
  [`${SORTED_LIST}.get_Count`]: (_call, receiver) => sortedListOf(receiver).keys.length,
  [`${SORTED_LIST}.get_IsFixedSize`]: () => false,
  [`${SORTED_LIST}.get_IsReadOnly`]: () => false,
  [`${SORTED_LIST}.get_Item`]: (_call, receiver, [key]) => {
    const state = sortedListOf(receiver);
    const index = indexOfKey(state, key as Value);
    return index >= 0 ? state.values[index] : undefined;
  },
  [`${SORTED_LIST}.set_Item`]: (_call, receiver, [key, value]) => {
    const state = sortedListOf(receiver);
    if (key === undefined) failNull('key');
    state.ensureCapacity(state.keys.length + (state.position(key as Value).isFound ? 0 : 1));
    state.insert(key as Value, value as Value, true);
    return;
  },
  [`${SORTED_LIST}.get_Keys`]: (call, receiver) => sortedListView(call, receiver, 'KeyList'),
  [`${SORTED_LIST}.get_Values`]: (call, receiver) => sortedListView(call, receiver, 'ValueList'),
  [`${SORTED_LIST}.GetKeyList`]: (call, receiver) => sortedListView(call, receiver, 'KeyList'),
  [`${SORTED_LIST}.GetValueList`]: (call, receiver) => sortedListView(call, receiver, 'ValueList'),
  [`${SORTED_LIST}.Add`]: (call, receiver, [key, value]) => {
    addToSortedList(call, sortedListOf(receiver), key as Value, value as Value);
    return;
  },
  [`${SORTED_LIST}.Clear`]: (_call, receiver) => {
    const state = sortedListOf(receiver);
    state.keys.length = 0;
    state.values.length = 0;
    state.version++;
    return;
  },
  [`${SORTED_LIST}.Clone`]: (call, receiver) => {
    const source = sortedListOf(receiver);
    const clone = new CsObject(libraryType(call, SORTED_LIST), []);
    const state = new SortedListState(source.compare, source.keyType, source.valueType, source.pairOf, source.keyText);
    call.frame.runtime.allocateSlots(source.keys.length * 2);
    state.keys = [...source.keys];
    state.values = [...source.values];
    state.capacity = source.keys.length;
    state.retain = source.retain;
    state.store = source.store;
    clone.native = state;
    return clone;
  },
  [`${SORTED_LIST}.Contains`]: (_call, receiver, [key]) => indexOfKey(sortedListOf(receiver), key as Value) >= 0,
  [`${SORTED_LIST}.ContainsKey`]: (_call, receiver, [key]) => indexOfKey(sortedListOf(receiver), key as Value) >= 0,
  [`${SORTED_LIST}.ContainsValue`]: (call, receiver, [value]) =>
    indexOfValue(call, sortedListOf(receiver).values, value as Value) >= 0,
  [`${SORTED_LIST}.GetByIndex`]: (call, receiver, [index]) => {
    const state = sortedListOf(receiver);
    return state.values[sortedIndex(call, state, index as number)];
  },
  [`${SORTED_LIST}.GetEnumerator`]: (call, receiver) =>
    dictionaryEnumerator(call, 'SortedList', () => sortedListOf(receiver).enumerate(), [receiver]),
  [`${SORTED_LIST}.GetKey`]: (call, receiver, [index]) => {
    const state = sortedListOf(receiver);
    return state.keys[sortedIndex(call, state, index as number)];
  },
  [`${SORTED_LIST}.IndexOfKey`]: (_call, receiver, [key]) => indexOfKey(sortedListOf(receiver), key as Value),
  [`${SORTED_LIST}.IndexOfValue`]: (call, receiver, [value]) =>
    indexOfValue(call, sortedListOf(receiver).values, value as Value),
  [`${SORTED_LIST}.Remove`]: (_call, receiver, [key]) => {
    const state = sortedListOf(receiver);
    if (indexOfKey(state, key as Value) >= 0) state.remove(key as Value);
    return;
  },
  [`${SORTED_LIST}.RemoveAt`]: (call, receiver, [index]) => {
    const state = sortedListOf(receiver);
    sortedIndex(call, state, index as number);
    state.keys.splice(index as number, 1);
    state.values.splice(index as number, 1);
    state.version++;
    return;
  },
  [`${SORTED_LIST}.SetByIndex`]: (call, receiver, [index, value]) => {
    const state = sortedListOf(receiver);
    sortedIndex(call, state, index as number);
    state.store(state.values[index as number], value as Value);
    state.values[index as number] = value as Value;
    state.version++;
    return;
  },
  [`${SORTED_LIST}.TrimToSize`]: (_call, receiver) => {
    const state = sortedListOf(receiver);
    state.capacity = state.keys.length;
    return;
  },
});

function sortedListView(call: NativeCall, receiver: Value, name: 'KeyList' | 'ValueList'): CsObject {
  const view = new CsObject(libraryType(call, `${SORTED_LIST}+${name}`), []);
  view.native = new SortedListColumn(sortedListOf(receiver), name === 'KeyList' ? 'keys' : 'values');
  return view;
}

// A key's replacement is the one change whose message, as in .NET, names a dictionary's key collection.
const replaceKey: NativeMethod = () =>
  fail('System.NotSupportedException', 'Mutating a key collection derived from a dictionary is not allowed.');

for (const name of ['KeyList', 'ValueList'] as const) {
  const prefix = `${SORTED_LIST}+${name}`;
  const column = name === 'KeyList' ? 'keys' : 'values';
  const unsupported: NativeMethod = () => fail('System.NotSupportedException', NESTED_TYPE_MESSAGE);
  const indexOf = (call: NativeCall, receiver: Value, value: Value): number =>
    name === 'KeyList'
      ? indexOfKey(columnOf(receiver).list, value)
      : indexOfValue(call, columnOf(receiver).list.values, value);
  defineNatives({
    [`${prefix}.get_Count`]: (_call, receiver) => columnOf(receiver).list.keys.length,
    [`${prefix}.get_IsFixedSize`]: () => true,
    [`${prefix}.get_IsReadOnly`]: () => true,
    [`${prefix}.get_Item`]: (call, receiver, [index]) => {
      const state = columnOf(receiver).list;
      return state[column][sortedIndex(call, state, index as number)];
    },
    ...Object.fromEntries(
      ['set_Item', 'Add', 'Clear', 'Insert', 'Remove', 'RemoveAt'].map((member) => [`${prefix}.${member}`, unsupported])
    ),
    ...(name === 'KeyList' ? { [`${prefix}.set_Item`]: replaceKey } : {}),
    [`${prefix}.Contains`]: (call, receiver, [value]) => indexOf(call, receiver, value as Value) >= 0,
    [`${prefix}.IndexOf`]: (call, receiver, [value]) => indexOf(call, receiver, value as Value),
    [`${prefix}.GetEnumerator`]: (call, receiver) =>
      objectEnumerator(call, () => columnOf(receiver).enumerate(), [receiver], DICTIONARY_OUTSIDE_MESSAGES),
  });
}

// ---- Queue and Stack ----

// Only Queue has a growth factor.
defineNatives({
  'System.Collections.Queue..ctor(int, float)': (call, receiver, [capacity, growFactor]) => {
    if ((capacity as number) < 0) failNegative(call, 'capacity', capacity as number);
    const factor = textOf(call, growFactor as Value, libraryType(call, 'System.Single'));
    if ((growFactor as number) < 1)
      failOutOfRange(call, 'growFactor', `growFactor ('${factor}') must be greater than or equal to '1'.`, factor);
    if ((growFactor as number) > 10) failGreater(call, 'growFactor', growFactor as number, 10);
    return setNative(receiver, new SequenceState([], false, objectType(call), collectionModifiedAfterStart));
  },
});

for (const name of ['Queue', 'Stack'] as const) {
  const prefix = `System.Collections.${name}`;
  const isStack = name === 'Stack';
  const newSequence = (call: NativeCall, items: Value[]): SequenceState =>
    new SequenceState(items, isStack, objectType(call), collectionModifiedAfterStart);
  const capacityName = isStack ? 'initialCapacity' : 'capacity';
  defineNatives({
    [`${prefix}..ctor()`]: (call, receiver) => setNative(receiver, newSequence(call, [])),
    [`${prefix}..ctor(int)`]: (call, receiver, [capacity]) => {
      if ((capacity as number) < 0) failNegative(call, capacityName, capacity as number);
      return setNative(receiver, newSequence(call, []));
    },
    [`${prefix}..ctor(ICollection)`]: (call, receiver, [collection]) =>
      setNative(receiver, newSequence(call, collectionElements(call, collection as Value, 'col'))),
    ...sequenceNatives(prefix, name),
    [`${prefix}.Clone`]: (call, receiver) => {
      const items = [...sequenceOf(receiver).enumerate()];
      call.frame.runtime.allocateSlots(items.length);
      const clone = new CsObject(libraryType(call, prefix), []);
      clone.native = newSequence(call, isStack ? items.toReversed() : items);
      return clone;
    },
    [`${prefix}.CopyTo`]: (call, receiver, [array, index]) => {
      copyElements(call, [...sequenceOf(receiver).enumerate()], array as Value, index as number);
      return;
    },
    [`${prefix}.TrimToSize`]: () => {},
    [`${prefix}.GetEnumerator`]: (call, receiver) =>
      objectEnumerator(call, () => sequenceOf(receiver).enumerate(), [receiver]),
  });
}
