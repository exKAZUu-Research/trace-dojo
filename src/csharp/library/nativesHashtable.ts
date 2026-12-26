// oxlint-disable unicorn/prefer-math-trunc -- `>>> 0` makes .NET's unsigned hash codes of signed ones.
import { CsDecimal } from '../decimal';
import { defineNatives, type NativeCall } from '../natives';
import { specialOf, type Type } from '../types';
import { CsBox, CsObject, CsStruct, type Value } from '../values';
import { expandedPrime, primeAtLeast } from './hashtable';
import { collectionModified, type EnumerableState, iterate } from './iteration';
import { checkKey, equalityOf } from './nativesCollections';
import { type ObjectEnumerator, objectEnumerator, objectEnumeratorNatives, objectType } from './nativesNonGeneric';
import {
  copyToArray,
  dictionaryKeyText,
  evaluatorOf,
  fail,
  failNegative,
  failNull,
  libraryType,
  refOf,
  setNative,
  stateOf,
  textOf,
} from './support';

const HASHTABLE = 'System.Collections.Hashtable';
const ENTRY = 'System.Collections.DictionaryEntry';
const ENTRY_ENUMERATOR = 'System.Linq.Internal.EntryEnumerator';
const LOAD_FACTOR = 0.72;

interface Bucket {
  /** The key's hash code without its sign. */
  hash: number;
  /** Whether a longer probe passed this bucket, which keeps it in the probe once its entry is removed. */
  hasCollision: boolean;
  entry?: { key: Value; value: Value };
}

/**
 * The buckets of .NET's Hashtable, probed by double hashing, since programs see their order: an enumeration goes from
 * the last bucket to the first. It is .NET's order for keys whose hash codes .NET fixes, such as numbers, characters,
 * and enums. .NET seeds the hash codes of strings differently in each process, so that a program with string keys
 * prints them in a different order each time; here they take one of those orders.
 */
class HashtableState implements EnumerableState {
  version = 0;
  count = 0;
  private buckets: Bucket[];
  private collisions = 0;
  private readonly equality;

  constructor(
    private readonly call: NativeCall,
    capacity: number
  ) {
    const size = capacity / LOAD_FACTOR;
    this.buckets = emptyBuckets(size > 3 ? primeAtLeast(Math.trunc(size)) : 3);
    this.equality = equalityOf(call, undefined, objectType(call));
  }

  bucketOf(key: Value): Bucket | undefined {
    const hash = this.hash(key);
    for (const bucket of this.probe(hash)) {
      if (bucket.entry && bucket.hash === hash && this.equality.equals(bucket.entry.key, key)) return bucket;
      if (!bucket.hasCollision) return undefined;
    }
    return undefined;
  }

  /** Adds an entry, or with `replace` sets the value of an existing one; returns the existing entry's key otherwise. */
  // code-gauge-allow functionCognitiveComplexity -- One probe finds the key, the first vacated bucket, and the collisions to mark.
  insert(key: Value, value: Value, replace: boolean): { existing: Value } | undefined {
    const { runtime } = this.call.frame;
    const loadSize = this.loadSize;
    if (this.count >= loadSize) this.rehash(expandedPrime(this.buckets.length));
    else if (this.collisions > loadSize && this.count > 100) this.rehash(this.buckets.length);
    const hash = this.hash(key);
    let vacated: Bucket | undefined;
    for (const bucket of this.probe(hash)) {
      if (!bucket.entry && bucket.hasCollision) {
        vacated ??= bucket;
        continue;
      }
      if (!bucket.entry) {
        this.fill(vacated ?? bucket, hash, key, value);
        return undefined;
      }
      if (bucket.hash === hash && this.equality.equals(bucket.entry.key, key)) {
        if (!replace) return { existing: bucket.entry.key };
        runtime.chargeStore(bucket.entry.value, value);
        bucket.entry.value = value;
        this.version++;
        return undefined;
      }
      if (!vacated && !bucket.hasCollision) {
        bucket.hasCollision = true;
        this.collisions++;
      }
    }
    if (vacated) this.fill(vacated, hash, key, value);
    return undefined;
  }

  remove(key: Value): void {
    const bucket = this.bucketOf(key);
    if (!bucket) return;
    bucket.entry = undefined;
    bucket.hash = 0;
    this.count--;
    this.version++;
  }

  clear(): void {
    if (this.count === 0 && this.collisions === 0) return;
    this.buckets = emptyBuckets(this.buckets.length);
    this.count = 0;
    this.collisions = 0;
    this.version++;
  }

  /** A new table with the entries added in enumeration order, as .NET clones one, so its order may differ. */
  clone(call: NativeCall): HashtableState {
    const clone = new HashtableState(call, this.count);
    for (const { key, value } of this.entries()) clone.insert(key, value, true);
    return clone;
  }

  *entries(): Generator<{ key: Value; value: Value }> {
    const { version } = this;
    for (const { entry } of this.buckets.toReversed()) {
      if (!entry) continue;
      if (this.version !== version) throw collectionModified();
      yield entry;
    }
    if (this.version !== version) throw collectionModified();
  }

  *enumerate(): Generator<Value> {
    const type = libraryType(this.call, ENTRY);
    for (const { key, value } of this.entries()) yield new CsBox(type, new CsStruct(type, [key, value]));
  }

  references(): Value[] {
    return this.buckets.flatMap(({ entry }) => (entry ? [entry.key, entry.value] : []));
  }

  display(): { kind: 'object'; items: [string, Value, Type][] } {
    const type = objectType(this.call);
    return {
      kind: 'object',
      items: [...this.entries()].map(({ key, value }) => [dictionaryKeyText(this.call, key, type), value, type]),
    };
  }

  private get loadSize(): number {
    return Math.trunc(LOAD_FACTOR * this.buckets.length);
  }

  private hash(key: Value): number {
    return (fixedHashOf(key) ?? this.equality.hash(key)) & 0x7f_ff_ff_ff;
  }

  /** The buckets that a hash code visits, each once: a prime number of them, with a step below it. */
  private *probe(hash: number): Generator<Bucket> {
    const { length } = this.buckets;
    const step = 1 + ((Math.imul(hash, 101) >>> 0) % (length - 1));
    let index = hash % length;
    for (let visited = 0; visited < length; visited++) {
      if (visited % 16 === 15) this.call.frame.runtime.spend();
      yield this.buckets[index];
      index = (index + step) % length;
    }
  }

  private fill(bucket: Bucket, hash: number, key: Value, value: Value): void {
    this.call.frame.runtime.retainSlots(1, [key, value]);
    bucket.hash = hash;
    bucket.entry = { key, value };
    this.count++;
    this.version++;
  }

  /** Moves the entries to a new table of a size, which forgets the collisions with removed ones. */
  private rehash(size: number): void {
    this.call.frame.runtime.spend(Math.ceil(size / 16));
    const moved = this.buckets;
    this.buckets = emptyBuckets(size);
    this.collisions = 0;
    for (const { hash, entry } of moved) {
      if (!entry) continue;
      for (const bucket of this.probe(hash)) {
        if (!bucket.entry) {
          bucket.hash = hash;
          bucket.entry = entry;
          break;
        }
        if (bucket.hasCollision) continue;
        bucket.hasCollision = true;
        this.collisions++;
      }
    }
    this.version++;
  }
}

function emptyBuckets(size: number): Bucket[] {
  return Array.from({ length: size }, () => ({ hash: 0, hasCollision: false }));
}

/** .NET's hash code of a boxed char or decimal, which the interpreter's own hash codes differ from. */
function fixedHashOf(key: Value): number | undefined {
  if (!(key instanceof CsBox)) return undefined;
  if (specialOf(key.type) === 'char') return (key.value as number) | ((key.value as number) << 16);
  if (!(key.value instanceof CsDecimal)) return undefined;
  let { coefficient, scale } = key.value;
  while (scale > 0 && coefficient % 10n === 0n) {
    coefficient /= 10n;
    scale--;
  }
  const words = [0n, 32n, 64n].map((shift) => Number(BigInt.asIntN(32, coefficient >> shift)));
  return words[0] ^ words[1] ^ words[2] ^ (scale << 16) ^ (key.value.isNegative ? -0x80_00_00_00 : 0);
}

/** The keys or the values of a Hashtable, which follow its changes. */
class HashtableView implements EnumerableState {
  constructor(
    readonly table: HashtableState,
    private readonly owner: Value,
    private readonly part: 'key' | 'value',
    private readonly type: Type
  ) {}

  *enumerate(): Generator<Value> {
    for (const entry of this.table.entries()) yield entry[this.part];
  }

  references(): Value[] {
    return [this.owner];
  }

  display(): { kind: 'array'; items: [string, Value, Type][] } {
    return { kind: 'array', items: [...this.enumerate()].map((item, index) => [String(index), item, this.type]) };
  }
}

function tableOf(value: Value): HashtableState {
  return stateOf<HashtableState>(value);
}

function add(call: NativeCall, receiver: Value, key: Value, value: Value, replace: boolean): undefined {
  checkKey(key);
  const failed = tableOf(receiver).insert(key, value, replace);
  if (!failed) return undefined;
  const [existing, added] = [failed.existing, key].map((shown) => textOf(call, shown, objectType(call)));
  return fail(
    'System.ArgumentException',
    `Item has already been added. Key in dictionary: '${existing}'  Key being added: '${added}'`
  );
}

/** Copies the entries of a dictionary of any kind, whose keys and values a generic one keeps unboxed. */
function addAll(call: NativeCall, receiver: Value, source: Value): void {
  const evaluator = evaluatorOf(call);
  for (const element of iterate(call, source, 'd')) {
    const { fields, type } = (element instanceof CsBox ? element.value : element) as CsStruct;
    const [key, value] = fields.map((field, index) =>
      type.args[index] ? evaluator.box(field, type.args[index]) : field
    );
    add(call, receiver, key, value, false);
  }
}

const contains = (_call: NativeCall, receiver: Value, [key]: unknown[]): boolean => {
  checkKey(key as Value);
  return tableOf(receiver).bucketOf(key as Value) !== undefined;
};

function viewNatives(name: 'KeyCollection' | 'ValueCollection'): Parameters<typeof defineNatives>[0] {
  const type = `${HASHTABLE}+${name}`;
  const isKeys = name === 'KeyCollection';
  return {
    [`${HASHTABLE}.get_${isKeys ? 'Keys' : 'Values'}`]: (call, receiver) => {
      const view = new CsObject(libraryType(call, type), []);
      view.native = new HashtableView(tableOf(receiver), receiver, isKeys ? 'key' : 'value', objectType(call));
      return view;
    },
    [`${type}.get_Count`]: (_call, receiver) => stateOf<HashtableView>(receiver).table.count,
    [`${type}.GetEnumerator`]: (call, receiver) =>
      objectEnumerator(call, receiver, () => stateOf<HashtableView>(receiver).enumerate()),
  };
}

/** The entry that a Hashtable's enumerator is at, whose `Current` has another message than its other members. */
function currentEntry(receiver: Value, member: 'Current' | 'Key' = 'Key'): CsBox {
  const enumerator = stateOf<ObjectEnumerator>(receiver);
  const message = 'Enumeration has either not started or has already finished.';
  return enumerator.element(member === 'Current' ? { before: message, after: message } : undefined) as CsBox;
}

defineNatives({
  [`${HASHTABLE}..ctor()`]: (call, receiver) => setNative(receiver, new HashtableState(call, 0)),
  [`${HASHTABLE}..ctor(int)`]: (call, receiver, [capacity]) => {
    if ((capacity as number) < 0) failNegative(call, 'capacity', capacity as number);
    call.frame.runtime.allocateSlots(capacity as number);
    return setNative(receiver, new HashtableState(call, capacity as number));
  },
  [`${HASHTABLE}..ctor(IDictionary)`]: (call, receiver, [source]) => {
    if (source === undefined) failNull('d');
    const count = [...iterate(call, source as Value)].length;
    setNative(receiver, new HashtableState(call, count));
    addAll(call, receiver, source as Value);
    return;
  },
  [`${HASHTABLE}.get_Count`]: (_call, receiver) => tableOf(receiver).count,
  [`${HASHTABLE}.get_IsFixedSize`]: () => false,
  [`${HASHTABLE}.get_IsReadOnly`]: () => false,
  [`${HASHTABLE}.get_Item`]: (_call, receiver, [key]) => {
    checkKey(key as Value);
    return tableOf(receiver).bucketOf(key as Value)?.entry?.value;
  },
  [`${HASHTABLE}.set_Item`]: (call, receiver, [key, value]) => add(call, receiver, key as Value, value as Value, true),
  [`${HASHTABLE}.Add`]: (call, receiver, [key, value]) => add(call, receiver, key as Value, value as Value, false),
  [`${HASHTABLE}.Remove`]: (_call, receiver, [key]) => {
    checkKey(key as Value);
    tableOf(receiver).remove(key as Value);
    return;
  },
  [`${HASHTABLE}.Clear`]: (_call, receiver) => {
    tableOf(receiver).clear();
    return;
  },
  [`${HASHTABLE}.Clone`]: (call, receiver) => {
    const clone = new CsObject((receiver as CsObject).type, []);
    clone.native = tableOf(receiver).clone(call);
    return clone;
  },
  [`${HASHTABLE}.Contains`]: contains,
  [`${HASHTABLE}.ContainsKey`]: contains,
  [`${HASHTABLE}.ContainsValue`]: (call, receiver, [value]) => {
    const equality = equalityOf(call, undefined, objectType(call));
    return [...tableOf(receiver).entries()].some((entry) => equality.equals(entry.value, value as Value));
  },
  [`${HASHTABLE}.CopyTo`]: (call, receiver, [array, index]) => {
    copyToArray(call, [...tableOf(receiver).enumerate()], array as Value, index as number);
    return;
  },
  [`${HASHTABLE}.GetEnumerator`]: (call, receiver) =>
    objectEnumerator(call, receiver, () => tableOf(receiver).enumerate(), ENTRY_ENUMERATOR),
  ...viewNatives('KeyCollection'),
  ...viewNatives('ValueCollection'),
  ...objectEnumeratorNatives(ENTRY_ENUMERATOR),
  [`${ENTRY_ENUMERATOR}.get_Current`]: (_call, receiver) => currentEntry(receiver, 'Current'),
  [`${ENTRY_ENUMERATOR}.get_Entry`]: (_call, receiver) => currentEntry(receiver).value,
  [`${ENTRY_ENUMERATOR}.get_Key`]: (_call, receiver) => (currentEntry(receiver).value as CsStruct).fields[0],
  [`${ENTRY_ENUMERATOR}.get_Value`]: (_call, receiver) => (currentEntry(receiver).value as CsStruct).fields[1],
});

const setField =
  (index: number) =>
  (call: NativeCall, receiver: Value, [value]: unknown[]): undefined => {
    const { fields } = receiver as CsStruct;
    call.frame.runtime.chargeStore(fields[index], value as Value);
    fields[index] = value as Value;
    return undefined;
  };

defineNatives({
  [`${ENTRY}..ctor`]: (_call, receiver, [key, value]) => {
    (receiver as CsStruct).fields[0] = key as Value;
    (receiver as CsStruct).fields[1] = value as Value;
    return;
  },
  [`${ENTRY}.get_Key`]: (_call, receiver) => (receiver as CsStruct).fields[0],
  [`${ENTRY}.get_Value`]: (_call, receiver) => (receiver as CsStruct).fields[1],
  [`${ENTRY}.set_Key`]: setField(0),
  [`${ENTRY}.set_Value`]: setField(1),
  [`${ENTRY}.Deconstruct`]: (_call, receiver, [key, value]) => {
    refOf(key).set((receiver as CsStruct).fields[0]);
    refOf(value).set((receiver as CsStruct).fields[1]);
    return;
  },
  [`${ENTRY}.ToString`]: (call, receiver) => {
    const [key, value] = (receiver as CsStruct).fields.map((field) => textOf(call, field, objectType(call)));
    return `[${key}, ${value}]`;
  },
});
