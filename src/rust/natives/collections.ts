import { DEFAULT_ENTRY_SIZE, type TableMap } from '../capacity';
import type { CollectionEntries, CollectionKey } from '../collectionEntries';
import { normalize } from '../infer';
import { cloneValue, compareValues, testPartialOrder, valuesEqual } from '../ops';
import { isProgramPanic, UnsupportedTypeLayout } from '../runtime';
import { shallow, type Type } from '../types';
import { DONE, ElementPlace, EntryValue, type IterValue, MapValue, SetValue, UNIT_VALUE, type Value } from '../values';
import { checkTableCapacity } from './capacityNatives';
import { insertEntry, insertSetMember } from './collectionInsertion';
import { defaultValue } from './core';
import { extendItems } from './extendItems';
import { arrayIter, extendedValue, mapIter, ownedIter, reserveHashInput, setIter, snapshotIter } from './iterators';
import { sizeOf } from './layout';
import { boundsOf } from './ranges';
import { btreeSetOp, hashSetIter, type SetOp } from './setOps';
import {
  call,
  callOwnedCallback,
  define,
  deref,
  libraryPanic,
  type Native,
  type NativeContext,
  none,
  option,
  some,
  takeNativeArg,
} from './support';

/** A new `HashMap` or `HashSet` with its entries' size, and with room for `capacity` elements. */
function withTable<T extends MapValue | SetValue>(collection: T, size: number, capacity?: Value): T {
  const table = collection.entries.table;
  if (table) {
    table.entrySize = size;
    if (capacity !== undefined) table.allocate(Number(capacity as bigint));
  }
  return collection;
}

/** The size of a `HashMap`'s key and value together, as its table stores them. */
function entrySize(ctx: NativeContext): number {
  return sizeOf({ kind: 'tuple', elems: [ctx.typeArgs[0], ctx.typeArgs[1]] }, ctx);
}

/**
 * The entry size an empty table needs, which decides only whether entries fit in a byte: an entry of a type whose
 * layout the interpreter does not model (`fs::Metadata`) is larger, as the table's default size is.
 */
function emptyTableEntrySize(size: () => number): number {
  try {
    return size();
  } catch (error) {
    if (error instanceof UnsupportedTypeLayout) return DEFAULT_ENTRY_SIZE;
    throw error;
  }
}

/** `with_capacity` of a `HashMap` or a `HashSet`, which panics as hashbrown does when the table would overflow. */
function tableWithCapacity<T extends MapValue | SetValue>(
  ctx: NativeContext,
  collection: T,
  size: number,
  capacity: Value
): T {
  checkTableCapacity(ctx, 0, capacity, size);
  return withTable(collection, size, capacity);
}

/** `reserve` of a `HashMap` or a `HashSet`, which panics as hashbrown does when the table would overflow. */
function reserveTable(ctx: NativeContext, collection: MapValue | SetValue, additional: Value, size: number): Value {
  checkTableCapacity(ctx, collection.entries.size, additional, size);
  return resize(collection, (table) => table.reserve(Number(additional as bigint)));
}

function resize(collection: MapValue | SetValue, change: (table: TableMap<unknown, unknown>) => void): Value {
  if (collection.entries.table) change(collection.entries.table);
  return UNIT_VALUE;
}

function map(self: Value): MapValue {
  return deref(self) as MapValue;
}

function set(self: Value): SetValue {
  return deref(self) as SetValue;
}

function hashSetOp(ctx: NativeContext, op: SetOp, self: Value, other: Value): Value {
  return hashSetIter(op, set(self), set(other), keyType(ctx));
}

/** `BTreeSet`'s set operations, which take std's steps. */
const btree = (ctx: NativeContext, op: SetOp, self: Value, other: Value): IterValue => {
  const sets: [SetValue, SetValue] = [set(self), set(other)];
  const type = keyType(ctx);
  return btreeSetOp(op, sets, type, ctx.interp.program.builtinType('BTreeSet', [type]));
};

/** The type of the keys, which hashes them: `K` of `HashMap<K, V>`. */
function keyType(ctx: NativeContext): Type {
  return ctx.typeArgs[0];
}

function entryKey<V>(ctx: NativeContext, entries: CollectionEntries<V>, value: Value): CollectionKey<V> {
  return entries.key(keyType(ctx), value);
}

function mapNatives(sorted: boolean): Record<string, Native> {
  return { ...mapCapacityNatives(sorted), ...mapEntryNatives(), ...mapIterNatives(), ...mapEndNatives() };
}

function mapCapacityNatives(sorted: boolean): Record<string, Native> {
  return {
    new: sorted
      ? () => new MapValue(true)
      : (_args, ctx) =>
          withTable(
            new MapValue(false),
            emptyTableEntrySize(() => entrySize(ctx))
          ),
    with_capacity: ([capacity], ctx) => tableWithCapacity(ctx, new MapValue(sorted), entrySize(ctx), capacity),
    reserve: ([self, additional], ctx) => reserveTable(ctx, map(self), additional, entrySize(ctx)),
    shrink_to_fit: ([self]) => resize(map(self), (table) => table.shrinkTo(0)),
    shrink_to: ([self, min]) => resize(map(self), (table) => table.shrinkTo(Number(min as bigint))),
    capacity: ([self]) => BigInt(map(self).entries.table!.capacity),
  };
}

function mapEntryNatives(): Record<string, Native> {
  return {
    insert: ([self, k, v], ctx) => {
      const previous = insertEntry(ctx, map(self), k, v);
      return option(ctx, previous?.value, previous !== undefined);
    },
    get: ([self, k], ctx) => {
      const entry = mapEntry(ctx, map(self), k);
      return option(ctx, entry?.[1], entry !== undefined);
    },
    get_mut: ([self, k], ctx) => {
      const entry = mapEntry(ctx, map(self), k);
      return option(ctx, entry && new ElementPlace(entry, 1), entry !== undefined);
    },
    get_key_value: ([self, k], ctx) => {
      const entry = mapEntry(ctx, map(self), k);
      return option(ctx, entry && [entry[0], entry[1]], entry !== undefined);
    },
    contains_key: ([self, k], ctx) => mapEntry(ctx, map(self), k) !== undefined,
    remove: ([self, k], ctx) => {
      const entry = removeMapEntry(ctx, map(self), k);
      return entry ? some(ctx, takeEntryField(ctx, entry, 1)) : none(ctx);
    },
    remove_entry: ([self, k], ctx) => {
      const entry = removeMapEntry(ctx, map(self), k);
      return option(ctx, entry && [entry[0], entry[1]], entry !== undefined);
    },
    entry: ([self, k], ctx) => {
      const m = map(self);
      ctx.discardedArgs = [1];
      const lookup = entryKey(ctx, m.entries, k);
      const existing = m.entries.get(lookup);
      const entry = new EntryValue(m, lookup, existing ? existing[0] : k, !existing);
      ctx.discardedArgs = undefined;
      if (existing) discard(ctx, k, ctx.typeArgs[0]);
      return entry;
    },
    len: ([self]) => BigInt(map(self).entries.size),
    is_empty: ([self]) => map(self).entries.size === 0,
    clear: ([self], ctx) => clearEntries(ctx, map(self).entries, { kind: 'tuple', elems: ctx.typeArgs }),
  };
}

function clearEntries<V extends Value>(ctx: NativeContext, entries: CollectionEntries<V>, type: Type): Value {
  const { dropper } = ctx.interp;
  const removed = dropper.needsDrop(type) ? entries.snapshot() : undefined;
  entries.clear();
  if (removed) dropper.dropElements(removed, type);
  return UNIT_VALUE;
}

function removeMapEntry(ctx: NativeContext, m: MapValue, k: Value): [Value, Value] | undefined {
  const key = entryKey(ctx, m.entries, k);
  const entry = m.entries.get(key);
  m.entries.delete(key);
  return entry;
}

function mapEntry(ctx: NativeContext, m: MapValue, key: Value): [Value, Value] | undefined {
  return m.entries.get(entryKey(ctx, m.entries, key));
}

function mapIterNatives(): Record<string, Native> {
  return {
    into_iter: ([self], ctx) => mapIter(map(self), 'value', ctx.typeArgs),
    iter: ([self], ctx) => mapIter(map(self), 'ref', ctx.typeArgs),
    iter_mut: ([self], ctx) => mapIter(map(self), 'mut', ctx.typeArgs),
    keys: ([self], ctx) => mapProjection(map(self), ctx.typeArgs, (entry) => entry[0]),
    values: ([self], ctx) => mapProjection(map(self), ctx.typeArgs, (entry) => entry[1]),
    values_mut: ([self], ctx) => mapProjection(map(self), ctx.typeArgs, (entry) => new ElementPlace(entry, 1)),
    into_keys: ([self], ctx) => ownedProjection(ctx, map(self), 0),
    into_values: ([self], ctx) => ownedProjection(ctx, map(self), 1),
    drain: ([self], ctx) => {
      const entries = map(self).entries.snapshot();
      map(self).entries.clear();
      return ownedIter(entries, { kind: 'tuple', elems: ctx.typeArgs });
    },
    retain: ([self, f], ctx) => {
      const m = map(self);
      const entryType: Type = { kind: 'tuple', elems: ctx.typeArgs };
      m.entries.retain(
        (entry) => Boolean(deref(call(ctx, f, [entry[0], new ElementPlace(entry, 1)]))),
        (entry) => ctx.runtime.withRoots([entry], () => ctx.interp.dropper.drop(entry, entryType))
      );
      return UNIT_VALUE;
    },
    extend: ([self, iter], ctx) => extendMap(ctx, map(self), deref(iter) as IterValue),
  };
}

function mapProjection(map: MapValue, types: Type[], project: (entry: [Value, Value]) => Value): IterValue {
  const entries = map.entries.snapshot();
  const storageType: Type = { kind: 'tuple', elems: types };
  return snapshotIter(entries, storageType, project);
}

function ownedProjection(ctx: NativeContext, map: MapValue, index: 0 | 1): IterValue {
  return ownedIter(
    map.entries.snapshot(),
    { kind: 'tuple', elems: ctx.typeArgs },
    { view: (entry) => (entry as Value[])[index], take: (entry) => takeEntryField(ctx, entry as Value[], index) }
  );
}

function takeEntryField(ctx: NativeContext, entry: Value[], index: 0 | 1): Value {
  const other = 1 - index;
  return ctx.runtime.withRoots([entry], () => {
    try {
      discard(ctx, entry[other], ctx.typeArgs[other]);
    } catch (error) {
      if (isProgramPanic(error)) discard(ctx, entry[index], ctx.typeArgs[index]);
      throw error;
    }
    return entry[index];
  });
}

function extendMap(ctx: NativeContext, m: MapValue, iterator: IterValue): Value {
  const [keyType, valueType, itemType, shape] = ctx.typeArgs;
  const item = normalize(shallow(itemType));
  const parts = item.kind === 'tuple' ? item.elems : [itemType, itemType];
  const copyKey = extendedValue(keyType, parts[0]);
  const copyValue = extendedValue(valueType, parts[1]);
  return extendItems(ctx, iterator, () => {
    if (m.entries.table) reserveHashInput(ctx, m.entries.table, iterator, shape);
    return (item) => {
      const [k, v] = item as [Value, Value];
      const previous = insertEntry(ctx, m, copyKey(k), copyValue(v));
      if (previous) discard(ctx, previous.value, valueType);
    };
  });
}

function mapEndNatives(): Record<string, Native> {
  return {
    first_entry: ([self], ctx) => edgeEntry(ctx, map(self), true),
    last_entry: ([self], ctx) => edgeEntry(ctx, map(self), false),
    first_key_value: ([self], ctx) => {
      const first = map(self).entries.getEdge(true);
      return option(ctx, first && [first[0], first[1]], first !== undefined);
    },
    last_key_value: ([self], ctx) => {
      const last = map(self).entries.getEdge(false);
      return option(ctx, last && [last[0], last[1]], last !== undefined);
    },
    pop_first: ([self], ctx) => {
      const m = map(self);
      const first = m.entries.takeEdge(true);
      return option(ctx, first && [first[0], first[1]], first !== undefined);
    },
    pop_last: ([self], ctx) => {
      const m = map(self);
      const last = m.entries.takeEdge(false);
      return option(ctx, last && [last[0], last[1]], last !== undefined);
    },
  };
}

function edgeEntry(ctx: NativeContext, value: MapValue, first: boolean): Value {
  const lookup = value.entries.edgeKey(first);
  if (!lookup) return none(ctx);
  const [key] = value.entries.get(lookup)!;
  return some(ctx, new EntryValue(value, lookup, key));
}

function setNatives(sorted: boolean): Record<string, (args: Value[], ctx: NativeContext) => Value> {
  return {
    new: sorted
      ? () => new SetValue(true)
      : (_args, ctx) =>
          withTable(
            new SetValue(false),
            emptyTableEntrySize(() => sizeOf(ctx.typeArgs[0], ctx))
          ),
    with_capacity: ([capacity], ctx) =>
      tableWithCapacity(ctx, new SetValue(sorted), sizeOf(ctx.typeArgs[0], ctx), capacity),
    capacity: ([self]) => BigInt(set(self).entries.table!.capacity),
    reserve: ([self, additional], ctx) => reserveTable(ctx, set(self), additional, sizeOf(ctx.typeArgs[0], ctx)),
    shrink_to_fit: ([self]) => resize(set(self), (table) => table.shrinkTo(0)),
    shrink_to: ([self, min]) => resize(set(self), (table) => table.shrinkTo(Number(min as bigint))),
    ...setEntryNatives(),
    len: ([self]) => BigInt(set(self).entries.size),
    is_empty: ([self]) => set(self).entries.size === 0,
    clear: ([self], ctx) => clearEntries(ctx, set(self).entries, ctx.typeArgs[0]),
    iter: ([self], ctx) => setIter(set(self), keyType(ctx)),
    union: ([self, other], ctx) => setOp(ctx, sorted, 'union', self, other),
    intersection: ([self, other], ctx) => setOp(ctx, sorted, 'intersection', self, other),
    difference: ([self, other], ctx) => setOp(ctx, sorted, 'difference', self, other),
    symmetric_difference: ([self, other], ctx) => setOp(ctx, sorted, 'symmetric_difference', self, other),
    is_subset: ([self, other], ctx) => isSubset(ctx, set(self), set(other)),
    is_superset: ([self, other], ctx) => isSubset(ctx, set(other), set(self)),
    is_disjoint: ([self, other], ctx) =>
      sorted ? btree(ctx, 'intersection', self, other).next() === DONE : disjointHashSets(ctx, set(self), set(other)),
    retain: ([self, f], ctx) => {
      const s = set(self);
      s.entries.retain(
        (value) => Boolean(deref(call(ctx, f, [value]))),
        (value) => ctx.runtime.withRoots([value], () => ctx.interp.dropper.drop(value, ctx.typeArgs[0]))
      );
      return UNIT_VALUE;
    },
    extend: ([self, iter], ctx) => extendSet(ctx, set(self), deref(iter) as IterValue),
    drain: ([self], ctx) => {
      const values = set(self).entries.snapshot();
      set(self).entries.clear();
      return ownedIter(values, ctx.typeArgs[0]);
    },
    into_iter: ([self], ctx) => setIter(set(self), keyType(ctx), true),
    first: ([self], ctx) => setEdge(ctx, set(self), true, false),
    last: ([self], ctx) => setEdge(ctx, set(self), false, false),
    pop_first: ([self], ctx) => setEdge(ctx, set(self), true, true),
    pop_last: ([self], ctx) => setEdge(ctx, set(self), false, true),
  };
}

function setEdge(ctx: NativeContext, collection: SetValue, first: boolean, take: boolean): Value {
  const value = take ? collection.entries.takeEdge(first) : collection.entries.getEdge(first);
  return option(ctx, value, value !== undefined);
}

function setEntryNatives(): Record<string, Native> {
  return {
    insert: ([self, value], ctx) => insertSetMember(ctx, set(self), value, ctx.typeArgs[0]),
    replace: ([self, value], ctx) => {
      const { entries } = set(self);
      ctx.discardedArgs = [1];
      const key = entryKey(ctx, entries, value);
      const present = entries.has(key);
      const previous = entries.get(key);
      if (!present) ctx.runtime.allocate(1);
      entries.set(key, value);
      ctx.discardedArgs = undefined;
      return option(ctx, previous, present);
    },
    contains: ([self, value], ctx) => {
      const { entries } = set(self);
      return entries.has(entryKey(ctx, entries, value));
    },
    remove: ([self, value], ctx) => {
      const stored = removeSetEntry(ctx, set(self), value);
      if (stored === undefined) return false;
      discard(ctx, stored, ctx.typeArgs[0]);
      return true;
    },
    take: ([self, value], ctx) => {
      const found = removeSetEntry(ctx, set(self), value);
      return option(ctx, found, found !== undefined);
    },
    get: ([self, value], ctx) => {
      const { entries } = set(self);
      const found = entries.get(entryKey(ctx, entries, value));
      return option(ctx, found, found !== undefined);
    },
  };
}

function removeSetEntry(ctx: NativeContext, target: SetValue, item: Value): Value {
  const key = entryKey(ctx, target.entries, item);
  const stored = target.entries.get(key);
  target.entries.delete(key);
  return stored;
}

function extendSet(ctx: NativeContext, target: SetValue, iterator: IterValue): Value {
  const convert = extendedValue(ctx.typeArgs[0], ctx.typeArgs[1]);
  return extendItems(ctx, iterator, () => {
    if (target.entries.table) reserveHashInput(ctx, target.entries.table, iterator, ctx.typeArgs[2]);
    return (item) => insertSetMember(ctx, target, convert(item), ctx.typeArgs[0]);
  });
}

/**
 * `is_subset`, comparing in the order std's algorithms do: the lengths first, and for a `BTreeSet` the ends of both
 * sets before the rest, which is looked up when it is much shorter than the other set and walked beside it otherwise.
 */
function isSubset(ctx: NativeContext, a: SetValue, b: SetValue): boolean {
  if (a.entries.size > b.entries.size) return false;
  const type = keyType(ctx);
  const members = [...a.entries.values()];
  const isMember = (value: Value): boolean => {
    ctx.runtime.spend();
    return b.entries.has(b.entries.key(type, value));
  };
  if (!a.sorted) return members.every(isMember);
  if (members.length === 0) return true;
  const others = [...b.entries.values()];
  const low = compareValues(type, members[0], others[0]) as number;
  if (low < 0) return false;
  const high = compareValues(type, members.at(-1) as Value, others.at(-1) as Value) as number;
  if (high > 0) return false;
  const rest = members.slice(low === 0 ? 1 : 0, high === 0 ? -1 : undefined);
  if (rest.length <= Math.floor(others.length / 16)) return rest.every(isMember);
  return isSubsequence(ctx, type, rest, others.slice(1, -1));
}

/** Whether each of some sorted values is among other sorted values, comparing as std walks the two side by side. */
function isSubsequence(ctx: NativeContext, type: Type, values: Value[], others: Value[]): boolean {
  let next = 0;
  for (let index = 0; index < values.length;) {
    ctx.runtime.spend();
    // std compares each of the other values with the one looked for, in that order.
    const order = next < others.length ? (compareValues(type, others[next++], values[index]) as number) : 1;
    if (order > 0) return false;
    if (order === 0) index++;
  }
  return true;
}

/** `HashSet::is_disjoint`, which looks up the members of the smaller set in the other, as std does. */
function disjointHashSets(ctx: NativeContext, a: SetValue, b: SetValue): boolean {
  return a.entries.size <= b.entries.size ? everySetMember(ctx, a, b, false) : everySetMember(ctx, b, a, false);
}

function everySetMember(ctx: NativeContext, a: SetValue, b: SetValue, present: boolean): boolean {
  const type = keyType(ctx);
  for (const value of a.entries.values()) {
    ctx.runtime.spend();
    if (b.entries.has(b.entries.key(type, value)) !== present) return false;
  }
  return true;
}

function setOp(ctx: NativeContext, sorted: boolean, op: SetOp, self: Value, other: Value): Value {
  return sorted ? btree(ctx, op, self, other) : hashSetOp(ctx, op, self, other);
}

function entryValue(entry: Value): EntryValue {
  return deref(entry) as EntryValue;
}

function orInsertWith(ctx: NativeContext, entry: EntryValue, make: () => Value, ifOccupied?: () => void): Value {
  let existing = entry.map.entries.get(entry.lookup);
  if (existing) {
    ifOccupied?.();
  } else {
    ctx.runtime.allocate(2);
    try {
      existing = [entry.key, make()];
      entry.map.entries.set(entry.lookup, existing);
      entry.ownsKey = false;
    } catch (error) {
      if (isProgramPanic(error)) ctx.discardedArgs = [0];
      throw error;
    }
  }
  return new ElementPlace(existing, 1);
}

function entryWithDefault(ctx: NativeContext, args: Value[], withKey: boolean): Value {
  const entry = entryValue(args[0]);
  return orInsertWith(
    ctx,
    entry,
    () => callOwnedCallback(ctx, takeNativeArg(args, 1), ctx.typeArgs[2], withKey ? [entry.key] : [], ctx.typeArgs[1]),
    () => discard(ctx, takeNativeArg(args, 1), ctx.typeArgs[2])
  );
}

const entryNatives: Record<string, Native> = {
  or_insert: ([self, value], ctx) =>
    orInsertWith(
      ctx,
      entryValue(self),
      () => value,
      () => discard(ctx, value, ctx.typeArgs[1])
    ),
  or_insert_with: (args, ctx) => entryWithDefault(ctx, args, false),
  or_insert_with_key: (args, ctx) => entryWithDefault(ctx, args, true),
  or_default: ([self], ctx) => orInsertWith(ctx, entryValue(self), () => defaultValue(ctx, ctx.typeArgs[1])),
  and_modify: ([self, f], ctx) => {
    const entry = entryValue(self);
    const existing = entry.map.entries.get(entry.lookup);
    if (existing) call(ctx, f, [new ElementPlace(existing, 1)]);
    return entry;
  },
  key: ([self]) => entryValue(self).key,
};

const occupiedNatives: Record<string, Native> = {
  key: entryNatives.key,
  get: ([self]) => occupiedValue(self)[1],
  get_mut: ([self]) => new ElementPlace(occupiedValue(self), 1),
  into_mut: ([self]) => new ElementPlace(occupiedValue(self), 1),
  insert: ([self, value]) => {
    const pair = occupiedValue(self);
    const old = pair[1];
    pair[1] = value;
    return old;
  },
  remove: ([self], ctx) => takeEntryField(ctx, removeOccupied(self), 1),
  remove_entry: ([self]) => removeOccupied(self),
};

function occupiedValue(self: Value): [Value, Value] {
  const entry = entryValue(self);
  return entry.map.entries.get(entry.lookup)!;
}

function removeOccupied(self: Value): [Value, Value] {
  const entry = entryValue(self);
  const pair = entry.map.entries.get(entry.lookup)!;
  entry.map.entries.delete(entry.lookup);
  return pair;
}

const natives: Record<string, (args: Value[], ctx: NativeContext) => Value> = {};
function treeRange<V extends Value>(
  ctx: NativeContext,
  owner: MapValue | SetValue,
  collection: CollectionEntries<V>,
  range: Value,
  name: 'BTreeMap' | 'BTreeSet'
): IterValue {
  if (!collection.hasTreeRoot) return arrayIter([]);
  const { start, end } = boundsOf(range);
  const type = keyType(ctx);
  if (start && end) {
    if (!start.included && !end.included && valuesEqual(type, start.key, end.key)) {
      libraryPanic(
        ctx,
        `range start and end are equal and excluded in ${name}`,
        `alloc/src/collections/btree/search.rs:${name === 'BTreeMap' ? 112 : 110}:21`
      );
    }
    if (testPartialOrder('gt', type, start.key, end.key)) {
      libraryPanic(
        ctx,
        `range start is greater than range end in ${name}`,
        `alloc/src/collections/btree/search.rs:${name === 'BTreeMap' ? 121 : 119}:21`
      );
    }
  }
  const entry: Type = name === 'BTreeMap' ? { kind: 'tuple', elems: ctx.typeArgs.slice(0, 2) } : type;
  // The iterator borrows the collection, which cannot change while it runs, so it reads entries as it goes, and it
  // keeps the collection alive, which may be a temporary only the iterator holds.
  const [from, to] = collection.rangeRanks(type, start, end);
  const iter = arrayIter([], from, Math.max(from, to), (rank) => collection.entryAt(rank), entry);
  iter.borrowedRoots.push(owner);
  return iter;
}

natives['BTreeMap<_, _>::range'] = ([self, range], ctx) =>
  treeRange(ctx, map(self), map(self).entries, range, 'BTreeMap');
natives['BTreeSet<_>::range'] = ([self, range], ctx) => treeRange(ctx, set(self), set(self).entries, range, 'BTreeSet');
for (const [name, native] of Object.entries(mapNatives(false))) natives[`HashMap<_, _>::${name}`] = native;
for (const [name, native] of Object.entries(mapNatives(true))) natives[`BTreeMap<_, _>::${name}`] = native;
for (const [name, native] of Object.entries(setNatives(false))) natives[`HashSet<_>::${name}`] = native;
for (const [name, native] of Object.entries(setNatives(true))) natives[`BTreeSet<_>::${name}`] = native;
for (const [name, native] of Object.entries(entryNatives)) natives[`Entry<_, _>::${name}`] = native;
for (const [name, native] of Object.entries(occupiedNatives)) natives[`OccupiedEntry<_, _>::${name}`] = native;
natives['&HashMap<_, _>::into_iter'] = ([self], ctx) => mapIter(map(self), 'ref', ctx.typeArgs);
natives['&mut HashMap<_, _>::into_iter'] = ([self], ctx) => mapIter(map(self), 'mut', ctx.typeArgs);
natives['&BTreeMap<_, _>::into_iter'] = ([self], ctx) => mapIter(map(self), 'ref', ctx.typeArgs);
natives['&mut BTreeMap<_, _>::into_iter'] = ([self], ctx) => mapIter(map(self), 'mut', ctx.typeArgs);
natives['&HashSet<_>::into_iter'] = ([self], ctx) => setIter(set(self), keyType(ctx));
natives['&BTreeSet<_>::into_iter'] = ([self], ctx) => setIter(set(self), keyType(ctx));
void cloneValue;
define(natives);

/** Drops a value a native was given and does not keep, as std drops it. */
function discard(ctx: NativeContext, value: Value, type: Type | undefined): void {
  if (type && ctx.interp.dropper.active) ctx.interp.dropper.drop(value, type);
}
