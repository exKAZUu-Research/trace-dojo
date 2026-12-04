import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import type { NativeState } from '../runtime';
import type { MethodSymbol, Type, TypeSymbol } from '../types';
import { CsArray, CsDelegate, CsObject, CsStruct, type Value } from '../values';
import { type EnumerableState, LibraryEnumerator } from './iteration';
import { readOnlyArrayList, readOnlyCopy } from './nativesArrayList';
import type { HashState } from './nativesCollections';
import {
  chargedElements,
  defaultEqualityComparer,
  equalityOf,
  failDuplicateKey,
  indexOfValue,
  listNatives,
  ListState,
  newHashState,
  newList,
} from './nativesCollections';
import { setNative } from './objectCollections';
import {
  callImplementation,
  copyToArray,
  evaluatorOf,
  fail,
  failIndex,
  failNegative,
  failNull,
  failOutOfRange,
  libraryType,
  refOf,
  stateOf,
  textOf,
  typeArgument,
  unsupportedCall,
} from './support';

const COLLECTION = 'System.Collections.ObjectModel.Collection`1';
const OBSERVABLE = 'System.Collections.ObjectModel.ObservableCollection`1';
const KEYED = 'System.Collections.ObjectModel.KeyedCollection`2';
const READ_ONLY_MESSAGE = 'Collection is read-only.';

/**
 * The elements of a `Collection<T>`: the list it wraps, which a `List<T>` passed to its constructor shares, and the
 * `Items` that derived classes see, the `List<T>` or array itself.
 */
class CollectionState implements EnumerableState {
  /** For an ObservableCollection, how many `CollectionChanged` notifications are running. */
  notifying = 0;

  constructor(
    readonly list: ListState,
    readonly items: Value,
    readonly isReadOnly: boolean
  ) {}

  get elementType(): Type {
    return this.list.elementType;
  }

  enumerate(): Iterable<Value> {
    return this.list.enumerate();
  }

  references(): Value[] {
    return [this.items, keyStates.get(this)?.dictionary];
  }

  display(): { kind: 'array'; items: [string, Value, Type][] } {
    return this.list.display();
  }
}

function collectionOf(value: Value): CollectionState {
  return stateOf<CollectionState>(value);
}

function newCollection(call: NativeCall, elementType: Type, items: Value[] = []): CollectionState {
  const list = newList(call, elementType, items, true);
  return new CollectionState(list.native as ListState, list, false);
}

/**
 * The state of a collection that wraps a list: a `List<T>` stays its storage, and an array or a read-only collection
 * makes it read-only, as .NET's does. .NET also wraps the program's own `IList<T>` implementations, which this one
 * rejects as unavailable rather than calling them back for each change.
 */
function wrappingCollection(call: NativeCall, list: Value, elementType: Type): CollectionState {
  if (list === undefined) failNull('list');
  if (list instanceof CsArray) return new CollectionState(new ListState(list.values, elementType), list, true);
  if (list instanceof CsObject && list.native instanceof ListState) {
    return new CollectionState(list.native, list, !isListOrDerived(list.type.symbol));
  }
  return unsupportedCall(call, 'List<T> と配列以外を包む Collection<T>');
}

/** Whether a type is `List<T>` or a program's class derived from it, whose list a collection changes in place. */
function isListOrDerived(type: TypeSymbol): boolean {
  for (let current: TypeSymbol | undefined = type; current; current = current.baseType?.symbol)
    if (current.fullName === 'System.Collections.Generic.List`1') return true;
  return false;
}

/** A protected virtual method of a library collection, called as its override in the program's class. */
function callVirtual(call: NativeCall, owner: string, name: string, receiver: Value, args: Value[]): Value {
  const [fullName, arity] = owner.split('`');
  const symbol = call.frame.runtime.library.typeNamed(fullName, Number(arity));
  const method = symbol.methods.find(
    (candidate) => candidate.name === name && candidate.parameters.length === args.length
  ) as MethodSymbol;
  return callImplementation(call, method, receiver, args);
}

/** A `List<T>` native run on the list a collection wraps, which reports its errors as `List<T>` does. */
function onList(call: NativeCall, state: CollectionState, name: string, args: Value[]): Value {
  if (state.items instanceof CsArray) {
    if (name === 'set_Item') {
      const [index, value] = args as [number, Value];
      if (index < 0 || index >= state.items.values.length) failIndex(call);
      state.items.values[index] = value;
      return undefined;
    }
    return fail('System.NotSupportedException', 'Collection was of a fixed size.');
  }
  return (listNatives[`System.Collections.Generic.List\`1.${name}`] as NativeMethod)(call, state.items, args);
}

function writable(receiver: Value): CollectionState {
  const state = collectionOf(receiver);
  if (state.isReadOnly) fail('System.NotSupportedException', READ_ONLY_MESSAGE);
  return state;
}

function checkItemIndex(call: NativeCall, state: CollectionState, index: number): void {
  if (index < 0 || index >= state.list.items.length) failIndex(call);
}

// The base implementations of the protected virtual methods, which the overrides of derived classes call as `base.`.
const baseInsert = (call: NativeCall, receiver: Value, index: Value, item: Value): Value =>
  onList(call, collectionOf(receiver), 'Insert', [index, item]);
const baseRemove = (call: NativeCall, receiver: Value, index: Value): Value =>
  onList(call, collectionOf(receiver), 'RemoveAt', [index]);
const baseSet = (call: NativeCall, receiver: Value, index: Value, item: Value): Value =>
  onList(call, collectionOf(receiver), 'set_Item', [index, item]);
const baseClear = (call: NativeCall, receiver: Value): Value => onList(call, collectionOf(receiver), 'Clear', []);

function enumeratorOf(call: NativeCall, state: CollectionState, receiver: Value): CsObject {
  const enumerator = new CsObject(libraryType(call, 'System.Linq.Internal.Enumerator', [state.elementType]), []);
  const enumerate = (): Iterator<Value> => state.list.enumerate();
  enumerator.native = new LibraryEnumerator(enumerate(), [receiver], enumerate);
  return enumerator;
}

defineNatives({
  [`${COLLECTION}..ctor()`]: (call, receiver) => setNative(receiver, newCollection(call, typeArgument(call))),
  [`${COLLECTION}..ctor(IList<T>)`]: (call, receiver, [list]) =>
    setNative(receiver, wrappingCollection(call, list as Value, typeArgument(call))),
  [`${COLLECTION}.get_Count`]: (_call, receiver) => collectionOf(receiver).list.items.length,
  [`${COLLECTION}.get_IsReadOnly`]: (_call, receiver) => collectionOf(receiver).isReadOnly,
  [`${COLLECTION}.get_Item`]: (call, receiver, [index]) => {
    const state = collectionOf(receiver);
    checkItemIndex(call, state, index as number);
    return state.list.items[index as number];
  },
  [`${COLLECTION}.set_Item`]: (call, receiver, [index, item]) => {
    const state = writable(receiver);
    checkItemIndex(call, state, index as number);
    return callVirtual(call, COLLECTION, 'SetItem', receiver, [index as Value, item as Value]);
  },
  [`${COLLECTION}.get_Items`]: (_call, receiver) => collectionOf(receiver).items,
  [`${COLLECTION}.Add`]: (call, receiver, [item]) =>
    callVirtual(call, COLLECTION, 'InsertItem', receiver, [writable(receiver).list.items.length, item as Value]),
  [`${COLLECTION}.Clear`]: (call, receiver) => {
    writable(receiver);
    return callVirtual(call, COLLECTION, 'ClearItems', receiver, []);
  },
  [`${COLLECTION}.Contains`]: (call, receiver, [item]) =>
    indexOfValue(call, collectionOf(receiver).list.items, item as Value) >= 0,
  [`${COLLECTION}.CopyTo`]: (call, receiver, [array, index]) => {
    copyToArray(call, collectionOf(receiver).list.items, array as Value, index as number);
    return;
  },
  [`${COLLECTION}.GetEnumerator`]: (call, receiver) => enumeratorOf(call, collectionOf(receiver), receiver),
  [`${COLLECTION}.IndexOf`]: (call, receiver, [item]) =>
    indexOfValue(call, collectionOf(receiver).list.items, item as Value),
  [`${COLLECTION}.Insert`]: (call, receiver, [index, item]) => {
    const state = writable(receiver);
    if ((index as number) < 0 || (index as number) > state.list.items.length)
      failOutOfRange(
        call,
        'index',
        'Index was out of range. Must be non-negative and less than or equal to the size of the collection.'
      );
    return callVirtual(call, COLLECTION, 'InsertItem', receiver, [index as Value, item as Value]);
  },
  [`${COLLECTION}.Remove`]: (call, receiver, [item]) => {
    const state = writable(receiver);
    const index = indexOfValue(call, state.list.items, item as Value);
    if (index < 0) return false;
    callVirtual(call, COLLECTION, 'RemoveItem', receiver, [index]);
    return true;
  },
  [`${COLLECTION}.RemoveAt`]: (call, receiver, [index]) => {
    const state = writable(receiver);
    checkItemIndex(call, state, index as number);
    return callVirtual(call, COLLECTION, 'RemoveItem', receiver, [index as Value]);
  },
  [`${COLLECTION}.ClearItems`]: (call, receiver) => baseClear(call, receiver),
  [`${COLLECTION}.InsertItem`]: (call, receiver, [index, item]) =>
    baseInsert(call, receiver, index as Value, item as Value),
  [`${COLLECTION}.RemoveItem`]: (call, receiver, [index]) => baseRemove(call, receiver, index as Value),
  [`${COLLECTION}.SetItem`]: (call, receiver, [index, item]) => baseSet(call, receiver, index as Value, item as Value),
});

// ---- ObservableCollection ----

/** The delegate an event of a library class holds in its object, for a receiver of the class or a derived one. */
function eventField(call: NativeCall, owner: string, name: string, receiver: Value): Value {
  const [fullName, arity] = owner.split('`');
  const symbol = call.frame.runtime.library.typeNamed(fullName, Number(arity));
  const field = symbol.fields.find((candidate) => candidate.name === name);
  return field ? (receiver as CsObject).fields[field.slot] : undefined;
}

/** .NET's `CheckReentrancy`: a change from a `CollectionChanged` handler fails when more than one handler listens. */
function checkReentrancy(call: NativeCall, receiver: Value): void {
  if (collectionOf(receiver).notifying === 0) return;
  const handler = eventField(call, OBSERVABLE, 'CollectionChanged', receiver);
  if (handler instanceof CsDelegate && handler.entries.length > 1)
    fail('System.InvalidOperationException', 'Cannot change ObservableCollection during a CollectionChanged event.');
}

function propertyChanged(call: NativeCall, receiver: Value, name: string): void {
  const args = new CsObject(libraryType(call, 'System.ComponentModel.PropertyChangedEventArgs'), []);
  args.native = name;
  callVirtual(call, OBSERVABLE, 'OnPropertyChanged', receiver, [args]);
}

interface ChangeState extends NativeState {
  action: number;
  newItems: Value;
  oldItems: Value;
  newIndex: number;
  oldIndex: number;
}

const ACTIONS = { add: 0, remove: 1, replace: 2, move: 3, reset: 4 } as const;
const ACTION_NAMES = ['Add', 'Remove', 'Replace', 'Move', 'Reset'];

function newChange(change: Partial<ChangeState> & { action: number }): ChangeState {
  const state: ChangeState = {
    newItems: undefined,
    oldItems: undefined,
    newIndex: -1,
    oldIndex: -1,
    ...change,
    references: () => [state.newItems, state.oldItems],
  };
  return state;
}

function itemList(call: NativeCall, item: Value): CsObject {
  return readOnlyArrayList(call, [item]);
}

function collectionChanged(call: NativeCall, receiver: Value, change: Partial<ChangeState> & { action: number }): void {
  const args = new CsObject(libraryType(call, 'System.Collections.Specialized.NotifyCollectionChangedEventArgs'), []);
  args.native = newChange(change);
  callVirtual(call, OBSERVABLE, 'OnCollectionChanged', receiver, [args]);
}

/** An element as the object that change notifications carry. */
function boxed(call: NativeCall, receiver: Value, item: Value): Value {
  return evaluatorOf(call).box(item, collectionOf(receiver).elementType);
}

defineNatives({
  [`${OBSERVABLE}..ctor()`]: (call, receiver) => setNative(receiver, newCollection(call, typeArgument(call))),
  [`${OBSERVABLE}..ctor(IEnumerable<T>)`]: (call, receiver, [collection]) => {
    if (collection === undefined) failNull('collection');
    return setNative(receiver, newCollection(call, typeArgument(call), chargedElements(call, collection as Value)));
  },
  [`${OBSERVABLE}..ctor(List<T>)`]: (call, receiver, [list]) => {
    if (list === undefined) failNull('list');
    return setNative(receiver, newCollection(call, typeArgument(call), chargedElements(call, list as Value)));
  },
  [`${OBSERVABLE}.Move`]: (call, receiver, [oldIndex, newIndex]) =>
    callVirtual(call, OBSERVABLE, 'MoveItem', receiver, [oldIndex as Value, newIndex as Value]),
  [`${OBSERVABLE}.BlockReentrancy`]: (call, receiver) => {
    const state = collectionOf(receiver);
    state.notifying++;
    const monitor = new CsObject(libraryType(call, `${OBSERVABLE}+SimpleMonitor`, [state.elementType]), []);
    monitor.native = state;
    return monitor;
  },
  [`${OBSERVABLE}+SimpleMonitor.Dispose`]: (_call, receiver) => {
    collectionOf(receiver).notifying--;
    return;
  },
  [`${OBSERVABLE}.CheckReentrancy`]: (call, receiver) => {
    checkReentrancy(call, receiver);
    return;
  },
  [`${OBSERVABLE}.ClearItems`]: (call, receiver) => {
    checkReentrancy(call, receiver);
    baseClear(call, receiver);
    propertyChanged(call, receiver, 'Count');
    propertyChanged(call, receiver, 'Item[]');
    collectionChanged(call, receiver, { action: ACTIONS.reset });
    return;
  },
  [`${OBSERVABLE}.InsertItem`]: (call, receiver, [index, item]) => {
    checkReentrancy(call, receiver);
    baseInsert(call, receiver, index as Value, item as Value);
    propertyChanged(call, receiver, 'Count');
    propertyChanged(call, receiver, 'Item[]');
    const newItems = itemList(call, boxed(call, receiver, item as Value));
    collectionChanged(call, receiver, { action: ACTIONS.add, newItems, newIndex: index as number });
    return;
  },
  [`${OBSERVABLE}.RemoveItem`]: (call, receiver, [index]) => {
    checkReentrancy(call, receiver);
    const removed = collectionOf(receiver).list.items[index as number];
    baseRemove(call, receiver, index as Value);
    propertyChanged(call, receiver, 'Count');
    propertyChanged(call, receiver, 'Item[]');
    const oldItems = itemList(call, boxed(call, receiver, removed));
    collectionChanged(call, receiver, { action: ACTIONS.remove, oldItems, oldIndex: index as number });
    return;
  },
  [`${OBSERVABLE}.SetItem`]: (call, receiver, [index, item]) => {
    checkReentrancy(call, receiver);
    const original = collectionOf(receiver).list.items[index as number];
    baseSet(call, receiver, index as Value, item as Value);
    propertyChanged(call, receiver, 'Item[]');
    collectionChanged(call, receiver, {
      action: ACTIONS.replace,
      newItems: itemList(call, boxed(call, receiver, item as Value)),
      oldItems: itemList(call, boxed(call, receiver, original)),
      newIndex: index as number,
      oldIndex: index as number,
    });
    return;
  },
  [`${OBSERVABLE}.MoveItem`]: (call, receiver, [oldIndex, newIndex]) => {
    checkReentrancy(call, receiver);
    const moved = collectionOf(receiver).list.items[oldIndex as number];
    baseRemove(call, receiver, oldIndex as Value);
    baseInsert(call, receiver, newIndex as Value, moved);
    propertyChanged(call, receiver, 'Item[]');
    const items = itemList(call, boxed(call, receiver, moved));
    collectionChanged(call, receiver, {
      action: ACTIONS.move,
      newItems: items,
      oldItems: items,
      newIndex: newIndex as number,
      oldIndex: oldIndex as number,
    });
    return;
  },
  [`${OBSERVABLE}.OnCollectionChanged`]: (call, receiver, [args]) => {
    const handler = eventField(call, OBSERVABLE, 'CollectionChanged', receiver);
    if (handler === undefined) return;
    const state = collectionOf(receiver);
    state.notifying++;
    try {
      evaluatorOf(call).invokeDelegate(call.frame, handler, [receiver, args as Value], call.row);
    } finally {
      state.notifying--;
    }
    return;
  },
  [`${OBSERVABLE}.OnPropertyChanged`]: (call, receiver, [args]) => {
    const handler = eventField(call, OBSERVABLE, 'PropertyChanged', receiver);
    if (handler !== undefined)
      evaluatorOf(call).invokeDelegate(call.frame, handler, [receiver, args as Value], call.row);
    return;
  },
});

// ---- Change notifications ----

const CHANGE_ARGS = 'System.Collections.Specialized.NotifyCollectionChangedEventArgs';
const ACTION = 'NotifyCollectionChangedAction';

function changeOf(value: Value): ChangeState {
  return stateOf<ChangeState>(value);
}

function failWrongAction(action: number): never {
  return fail('System.ArgumentException', `Constructor supports only the '${ACTION_NAMES[action]}' action.`, 'action');
}

/**
 * The changed items of a constructor's argument, which is one item or an `IList` of them: an item makes a read-only
 * list of itself, and a list a read-only copy, which .NET wraps instead, so a later change to the list does not show.
 */
type ItemsOf = (call: NativeCall, items: Value) => CsObject;
const ofItem: ItemsOf = (call, item) => itemList(call, item);
const ofList: ItemsOf = (call, list) => readOnlyCopy(call, list);

/** The constructors of a Reset, an Add, or a Remove notification; a list of items must be given for the last two. */
function addOrRemove(items: ItemsOf): NativeMethod {
  return (call, receiver, [action, changed, index = -1]) => {
    if (action === ACTIONS.reset) {
      checkReset(changed as Value, index as number);
      return setNative(receiver, newChange({ action: ACTIONS.reset }));
    }
    if (action !== ACTIONS.add && action !== ACTIONS.remove)
      fail('System.ArgumentException', 'Constructor only supports either a Reset, Add, or Remove action.', 'action');
    if (items === ofList) checkChangedList(call, changed as Value, index as number);
    const list = items(call, changed as Value);
    const change =
      action === ACTIONS.add
        ? { action: ACTIONS.add, newItems: list, newIndex: index as number }
        : { action: ACTIONS.remove, oldItems: list, oldIndex: index as number };
    return setNative(receiver, newChange(change));
  };
}

function checkReset(changed: Value, index: number): void {
  if (changed !== undefined)
    fail('System.ArgumentException', 'Reset action must be initialized with no changed items.', 'action');
  if (index !== -1) fail('System.ArgumentException', 'Reset action must be initialized with index -1.', 'action');
}

function checkChangedList(call: NativeCall, changed: Value, index: number): void {
  if (changed === undefined) failNull('changedItems');
  if (index < -1)
    failOutOfRange(
      call,
      'startingIndex',
      `startingIndex ('${index}') must be greater than or equal to '-1'.`,
      String(index)
    );
}

function replace(items: ItemsOf): NativeMethod {
  return (call, receiver, [action, newItems, oldItems, index = -1]) => {
    if (action !== ACTIONS.replace) failWrongAction(ACTIONS.replace);
    if (items === ofList && newItems === undefined) failNull('newItems');
    if (items === ofList && oldItems === undefined) failNull('oldItems');
    const change = {
      action: ACTIONS.replace,
      newItems: items(call, newItems as Value),
      oldItems: items(call, oldItems as Value),
      newIndex: index as number,
      oldIndex: index as number,
    };
    return setNative(receiver, newChange(change));
  };
}

function move(items: ItemsOf): NativeMethod {
  return (call, receiver, [action, changed, index, oldIndex]) => {
    if (action !== ACTIONS.move) failWrongAction(ACTIONS.move);
    if ((index as number) < 0) failNegative(call, 'index', index as number);
    const list = changed === undefined && items === ofList ? undefined : items(call, changed as Value);
    const change = {
      action: ACTIONS.move,
      newItems: list,
      oldItems: list,
      newIndex: index as number,
      oldIndex: oldIndex as number,
    };
    return setNative(receiver, newChange(change));
  };
}

defineNatives({
  [`${CHANGE_ARGS}..ctor(${ACTION})`]: (call, receiver, [action]) => {
    if (action !== ACTIONS.reset) failWrongAction(ACTIONS.reset);
    return setNative(receiver, newChange({ action: ACTIONS.reset }));
  },
  [`${CHANGE_ARGS}..ctor(${ACTION}, object?)`]: addOrRemove(ofItem),
  [`${CHANGE_ARGS}..ctor(${ACTION}, object?, int)`]: addOrRemove(ofItem),
  [`${CHANGE_ARGS}..ctor(${ACTION}, IList?)`]: addOrRemove(ofList),
  [`${CHANGE_ARGS}..ctor(${ACTION}, IList?, int)`]: addOrRemove(ofList),
  [`${CHANGE_ARGS}..ctor(${ACTION}, object?, object?)`]: replace(ofItem),
  [`${CHANGE_ARGS}..ctor(${ACTION}, object?, object?, int)`]: replace(ofItem),
  [`${CHANGE_ARGS}..ctor(${ACTION}, IList, IList)`]: replace(ofList),
  [`${CHANGE_ARGS}..ctor(${ACTION}, IList, IList, int)`]: replace(ofList),
  [`${CHANGE_ARGS}..ctor(${ACTION}, object?, int, int)`]: move(ofItem),
  [`${CHANGE_ARGS}..ctor(${ACTION}, IList?, int, int)`]: move(ofList),
  [`${CHANGE_ARGS}.get_Action`]: (_call, receiver) => changeOf(receiver).action,
  [`${CHANGE_ARGS}.get_NewItems`]: (_call, receiver) => changeOf(receiver).newItems,
  [`${CHANGE_ARGS}.get_OldItems`]: (_call, receiver) => changeOf(receiver).oldItems,
  [`${CHANGE_ARGS}.get_NewStartingIndex`]: (_call, receiver) => changeOf(receiver).newIndex,
  [`${CHANGE_ARGS}.get_OldStartingIndex`]: (_call, receiver) => changeOf(receiver).oldIndex,
  'System.ComponentModel.PropertyChangedEventArgs..ctor': (_call, receiver, [name]) => setNative(receiver, name),
  'System.ComponentModel.PropertyChangedEventArgs.get_PropertyName': (_call, receiver) =>
    (receiver as CsObject).native as Value,
});

// ---- KeyedCollection ----

/**
 * The keys of a KeyedCollection, which it finds by a dictionary of its items. .NET makes the dictionary when the
 * count of keys passes the collection's threshold and searches the items before that, which finds the same items;
 * the threshold decides only when the protected `Dictionary` property stops being null and how a duplicate is reported.
 */
class KeyState {
  /** The dictionary of the items by key, which `Dictionary` shows once .NET would have made it. */
  dictionary?: CsObject;
  isDictionaryMade = false;
  /** The keys added before .NET would make the dictionary. */
  keyCount = 0;

  constructor(
    readonly comparer: Value,
    readonly threshold: number
  ) {}
}

const keyStates = new WeakMap<CollectionState, KeyState>();

function keysOf(receiver: Value): KeyState {
  return keyStates.get(collectionOf(receiver)) as KeyState;
}

/** The key of an item, by the program's override of the abstract `GetKeyForItem`. */
function keyFor(call: NativeCall, receiver: Value, item: Value): Value {
  return callVirtual(call, KEYED, 'GetKeyForItem', receiver, [item]);
}

function keyDictionary(call: NativeCall, receiver: Value): HashState {
  const keys = keysOf(receiver);
  if (!keys.dictionary) {
    const types = [typeArgument(call, 0), typeArgument(call, 1)];
    keys.dictionary = new CsObject(libraryType(call, 'System.Collections.Generic.Dictionary', types), []);
    keys.dictionary.native = newHashState(call, keys.comparer, types[0], types[1]);
  }
  return keys.dictionary.native as HashState;
}

function addKey(call: NativeCall, receiver: Value, key: Value, item: Value): void {
  const keys = keysOf(receiver);
  const dictionary = keyDictionary(call, receiver);
  if (!keys.isDictionaryMade && keys.keyCount === keys.threshold) keys.isDictionaryMade = true;
  if (dictionary.find(key) >= 0) {
    if (keys.isDictionaryMade) failDuplicateKey(call, key, typeArgument(call, 0));
    fail(
      'System.ArgumentException',
      `An item with the same key has already been added. Key: ${textOf(call, key, typeArgument(call, 0))}`,
      'key'
    );
  }
  dictionary.insert(key, item, false);
  if (!keys.isDictionaryMade) keys.keyCount++;
}

function removeKey(call: NativeCall, receiver: Value, key: Value): void {
  const keys = keysOf(receiver);
  keyDictionary(call, receiver).remove(key);
  if (!keys.isDictionaryMade) keys.keyCount--;
}

function lookup(call: NativeCall, receiver: Value, key: Value): { isFound: boolean; item: Value } {
  if (key === undefined) failNull('key');
  const dictionary = keysOf(receiver).dictionary?.native as HashState | undefined;
  const index = dictionary ? dictionary.find(key) : -1;
  if (!dictionary || index < 0) return { isFound: false, item: evaluatorOf(call).defaultOf(typeArgument(call, 1)) };
  return { isFound: true, item: dictionary.entries[index].value };
}

const keyedConstructor: NativeMethod = (call, receiver, [comparer, threshold = 0]) => {
  if ((threshold as number) < -1)
    failOutOfRange(
      call,
      'dictionaryCreationThreshold',
      'The specified threshold for creating dictionary is out of range.'
    );
  const state = newCollection(call, typeArgument(call, 1));
  keyStates.set(state, new KeyState(comparer as Value, threshold === -1 ? Infinity : (threshold as number)));
  return setNative(receiver, state);
};

defineNatives({
  [`${KEYED}..ctor`]: keyedConstructor,
  [`${KEYED}.get_Comparer`]: (call, receiver) =>
    keysOf(receiver).comparer ?? defaultEqualityComparer(call, typeArgument(call, 0)),
  [`${KEYED}.get_Dictionary`]: (_call, receiver) =>
    keysOf(receiver).isDictionaryMade ? keysOf(receiver).dictionary : undefined,
  [`${KEYED}.get_Item`]: (call, receiver, [key]) => {
    const { isFound, item } = lookup(call, receiver, key as Value);
    if (!isFound)
      fail(
        'System.Collections.Generic.KeyNotFoundException',
        `The given key '${textOf(call, key as Value, typeArgument(call, 0))}' was not present in the dictionary.`
      );
    return item;
  },
  [`${KEYED}.Contains`]: (call, receiver, [key]) => lookup(call, receiver, key as Value).isFound,
  [`${KEYED}.TryGetValue`]: (call, receiver, [key, item]) => {
    const found = lookup(call, receiver, key as Value);
    refOf(item).set(found.item);
    return found.isFound;
  },
  [`${KEYED}.Remove`]: (call, receiver, [key]) => {
    const found = lookup(call, receiver, key as Value);
    if (!found.isFound) return false;
    const index = indexOfValue(call, collectionOf(receiver).list.items, found.item);
    if (index < 0) return false;
    callVirtual(call, COLLECTION, 'RemoveItem', receiver, [index]);
    return true;
  },
  [`${KEYED}.ChangeItemKey`]: (call, receiver, [item, newKey]) => {
    const oldKey = keyFor(call, receiver, item as Value);
    const found = oldKey === undefined ? undefined : lookup(call, receiver, oldKey);
    const contains = found
      ? found.isFound && equalityOf(call, undefined, typeArgument(call, 1)).equals(found.item, item as Value)
      : indexOfValue(call, collectionOf(receiver).list.items, item as Value) >= 0;
    if (!contains)
      fail('System.ArgumentException', 'The specified item does not exist in this KeyedCollection.', 'item');
    if (
      oldKey !== undefined &&
      newKey !== undefined &&
      keyDictionary(call, receiver).equality.equals(oldKey, newKey as Value)
    )
      return;
    if (newKey !== undefined) addKey(call, receiver, newKey as Value, item as Value);
    if (oldKey !== undefined) removeKey(call, receiver, oldKey);
    return;
  },
  [`${KEYED}.InsertItem`]: (call, receiver, [index, item]) => {
    const key = keyFor(call, receiver, item as Value);
    if (key !== undefined) addKey(call, receiver, key, item as Value);
    return baseInsert(call, receiver, index as Value, item as Value);
  },
  [`${KEYED}.RemoveItem`]: (call, receiver, [index]) => {
    const key = keyFor(call, receiver, collectionOf(receiver).list.items[index as number]);
    if (key !== undefined) removeKey(call, receiver, key);
    return baseRemove(call, receiver, index as Value);
  },
  [`${KEYED}.SetItem`]: (call, receiver, [index, item]) => {
    const newKey = keyFor(call, receiver, item as Value);
    const oldKey = keyFor(call, receiver, collectionOf(receiver).list.items[index as number]);
    const dictionary = keyDictionary(call, receiver);
    if (newKey !== undefined && oldKey !== undefined && dictionary.equality.equals(oldKey, newKey)) {
      dictionary.insert(newKey, item as Value, true);
    } else {
      if (newKey !== undefined) addKey(call, receiver, newKey, item as Value);
      if (oldKey !== undefined) removeKey(call, receiver, oldKey);
    }
    return baseSet(call, receiver, index as Value, item as Value);
  },
  [`${KEYED}.ClearItems`]: (call, receiver) => {
    baseClear(call, receiver);
    const keys = keysOf(receiver);
    (keys.dictionary?.native as HashState | undefined)?.clear();
    keys.keyCount = 0;
    return;
  },
});

// ---- ReadOnlyDictionary ----

const READ_ONLY_DICTIONARY = 'System.Collections.ObjectModel.ReadOnlyDictionary`2';

/** A wrapper's view of the dictionary or the keys or values it wraps, which it reads through their interfaces. */
interface Wrapped extends NativeState {
  inner: Value;
}

function innerOf(receiver: Value): Value {
  return stateOf<Wrapped>(receiver).inner;
}

function wrapped(inner: Value): Wrapped {
  return { inner, references: () => [inner] };
}

/** Calls a member of a generic collection interface on the collection a wrapper wraps. */
function callThrough(
  call: NativeCall,
  face: string,
  arity: number,
  name: string,
  receiver: Value,
  args: Value[]
): Value {
  const symbol = call.frame.runtime.library.typeNamed(`System.Collections.Generic.${face}`, arity);
  const accessors = symbol.properties.flatMap((property) => [property.getter, property.setter]);
  const method = [...symbol.methods, ...accessors].find(
    (candidate) => candidate?.name === name && candidate.parameters.length === args.length
  ) as MethodSymbol;
  const result = callImplementation(call, method, innerOf(receiver), args);
  // An enumerator struct, such as a Dictionary's, reaches the program through an interface, so in a box.
  return result instanceof CsStruct ? evaluatorOf(call).box(result, result.type) : result;
}

function readOnlyDictionary(call: NativeCall, types: [Type, Type], inner: Value): CsObject {
  const result = new CsObject(libraryType(call, 'System.Collections.ObjectModel.ReadOnlyDictionary', types), []);
  result.native = wrapped(inner);
  return result;
}

const readOnly: NativeMethod = () => fail('System.NotSupportedException', READ_ONLY_MESSAGE);

function viewOf(call: NativeCall, receiver: Value, name: 'KeyCollection' | 'ValueCollection'): CsObject {
  const view = new CsObject(
    libraryType(call, `${READ_ONLY_DICTIONARY}+${name}`, [typeArgument(call, 0), typeArgument(call, 1)]),
    []
  );
  const member = name === 'KeyCollection' ? 'get_Keys' : 'get_Values';
  view.native = wrapped(callThrough(call, 'IDictionary', 2, member, receiver, []));
  return view;
}

defineNatives({
  [`${READ_ONLY_DICTIONARY}..ctor`]: (_call, receiver, [dictionary]) => {
    if (dictionary === undefined) failNull('dictionary');
    return setNative(receiver, wrapped(dictionary as Value));
  },
  'System.Collections.Generic.CollectionExtensions.AsReadOnly': (call, _receiver, [dictionary]) => {
    if (dictionary === undefined) failNull('dictionary');
    return readOnlyDictionary(call, call.typeArgs as [Type, Type], dictionary as Value);
  },
  [`${READ_ONLY_DICTIONARY}.get_Empty`]: (call) => {
    const types: [Type, Type] = [typeArgument(call, 0), typeArgument(call, 1)];
    const empty = new CsObject(libraryType(call, 'System.Collections.Generic.Dictionary', types), []);
    empty.native = newHashState(call, undefined, ...types);
    return readOnlyDictionary(call, types, empty);
  },
  [`${READ_ONLY_DICTIONARY}.get_Count`]: (call, receiver) =>
    callThrough(call, 'ICollection', 1, 'get_Count', receiver, []),
  [`${READ_ONLY_DICTIONARY}.get_IsReadOnly`]: () => true,
  [`${READ_ONLY_DICTIONARY}.get_Item`]: (call, receiver, [key]) =>
    callThrough(call, 'IDictionary', 2, 'get_Item', receiver, [key as Value]),
  [`${READ_ONLY_DICTIONARY}.get_Keys`]: (call, receiver) => viewOf(call, receiver, 'KeyCollection'),
  [`${READ_ONLY_DICTIONARY}.get_Values`]: (call, receiver) => viewOf(call, receiver, 'ValueCollection'),
  [`${READ_ONLY_DICTIONARY}.get_Dictionary`]: (_call, receiver) => innerOf(receiver),
  [`${READ_ONLY_DICTIONARY}.ContainsKey`]: (call, receiver, [key]) =>
    callThrough(call, 'IDictionary', 2, 'ContainsKey', receiver, [key as Value]),
  [`${READ_ONLY_DICTIONARY}.TryGetValue`]: (call, receiver, [key, value]) =>
    callThrough(call, 'IDictionary', 2, 'TryGetValue', receiver, [key as Value, value as Value]),
  [`${READ_ONLY_DICTIONARY}.GetEnumerator`]: (call, receiver) =>
    callThrough(call, 'IEnumerable', 1, 'GetEnumerator', receiver, []),
  [`${READ_ONLY_DICTIONARY}.Contains`]: (call, receiver, [pair]) =>
    callThrough(call, 'ICollection', 1, 'Contains', receiver, [pair as Value]),
  [`${READ_ONLY_DICTIONARY}.CopyTo`]: (call, receiver, [array, index]) =>
    callThrough(call, 'ICollection', 1, 'CopyTo', receiver, [array as Value, index as Value]),
  ...Object.fromEntries(
    ['set_Item', 'Add', 'Remove', 'Clear'].map((name) => [`${READ_ONLY_DICTIONARY}.${name}`, readOnly])
  ),
});

for (const name of ['KeyCollection', 'ValueCollection']) {
  const prefix = `${READ_ONLY_DICTIONARY}+${name}`;
  defineNatives({
    [`${prefix}.get_Count`]: (call, receiver) => callThrough(call, 'ICollection', 1, 'get_Count', receiver, []),
    [`${prefix}.get_IsReadOnly`]: () => true,
    [`${prefix}.Contains`]: (call, receiver, [item]) =>
      callThrough(call, 'ICollection', 1, 'Contains', receiver, [item as Value]),
    [`${prefix}.CopyTo`]: (call, receiver, [array, index]) =>
      callThrough(call, 'ICollection', 1, 'CopyTo', receiver, [array as Value, index as Value]),
    [`${prefix}.GetEnumerator`]: (call, receiver) => callThrough(call, 'IEnumerable', 1, 'GetEnumerator', receiver, []),
    ...Object.fromEntries(['Add', 'Remove', 'Clear'].map((member) => [`${prefix}.${member}`, readOnly])),
  });
}
