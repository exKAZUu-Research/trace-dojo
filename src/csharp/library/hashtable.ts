import type { Type } from '../types';
import type { Value } from '../values';
import { collectionModified, type EnumerableState } from './iteration';
import type { Equality } from './nativesCollections';

/** The key of a bucket whose entry was removed while another key's probe passed it, which lookups step over. */
const REMOVED = Symbol('removed');

/** The bit of a bucket's hash that marks a collision: another key's probe passed the bucket while it was in use. */
const COLLISION = 0x80_00_00_00;

const HASH_PRIME = 101;

/**
 * The primes that .NET's `HashHelpers.GetPrime` takes a table size from, each roughly 1.2 times the last, before it
 * searches for one above them.
 */
const PRIMES = [
  3, 7, 11, 17, 23, 29, 37, 47, 59, 71, 89, 107, 131, 163, 197, 239, 293, 353, 431, 521, 631, 761, 919, 1103, 1327,
  1597, 1931, 2333, 2801, 3371, 4049, 4861, 5839, 7013, 8419, 10_103, 12_143, 14_591, 17_519, 21_023, 25_229, 30_293,
  36_353, 43_627, 52_361, 62_851, 75_431, 90_523, 108_631, 130_363, 156_437, 187_751, 225_307, 270_371, 324_449,
  389_357, 467_237, 560_689, 672_827, 807_403, 968_897, 1_162_687, 1_395_263, 1_674_319, 2_009_191, 2_411_033,
  2_893_249, 3_471_899, 4_166_287, 4_999_559, 5_999_471, 7_199_369,
];

/**
 * The buckets of a `Hashtable`, transcribed from .NET's `Hashtable.cs` so that its keys enumerate in .NET's order: open
 * addressing with double hashing over a table of prime size, which grows to the next prime past twice its size when
 * the count reaches 72% of it (times the load factor), and enumeration from the last bucket to the first. The order
 * follows from the keys' hash codes, which for integers, characters, and enums are .NET's own; .NET randomizes a
 * string's hash code in each process, so its order of string keys differs from run to run, and this table orders them
 * by the interpreter's deterministic string hash instead.
 */
export class HashtableState implements EnumerableState {
  private keys: (Value | typeof REMOVED)[];
  private values: Value[];
  /** Each bucket's key hash in the low 31 bits, with the collision bit. */
  private hashes: number[];
  count = 0;
  /** How many buckets have the collision bit, which a table of many removals rehashes to clear. */
  private occupancy = 0;
  private loadSize: number;
  /** .NET's internal load factor: 0.72 times the one the program gives, as a `float`. */
  loadFactor: number;
  version = 0;

  /** Charges entries the table newly keeps, as Runtime.retainSlots does. */
  retain: (values: Value[]) => void = () => {};
  /** Charges replacing a kept value, as Runtime.chargeStore does. */
  store: (previous: Value, next: Value) => void = () => {};
  /** The boxed `DictionaryEntry` of a key and its value. */
  entryOf: (key: Value, value: Value) => Value = () => {};
  keyText: (key: Value) => string = String;
  objectType?: Type;

  constructor(
    private readonly equality: Equality,
    capacity: number,
    loadFactor: number,
    /** The comparer object the program passed, which a clone keeps. */
    readonly comparer: Value
  ) {
    this.loadFactor = Math.fround(Math.fround(0.72) * Math.fround(loadFactor));
    const rawSize = Math.fround(capacity / this.loadFactor);
    const size = rawSize > 3 ? primeAtLeast(Math.trunc(rawSize)) : 3;
    this.keys = Array.from({ length: size });
    this.values = Array.from({ length: size });
    this.hashes = Array.from({ length: size }, () => 0);
    this.loadSize = Math.trunc(Math.fround(this.loadFactor * size));
  }

  /** The bucket of a key, or -1. */
  find(key: Value): number {
    const { hash, increment } = this.hashOf(key, this.keys.length);
    let bucket = hash % this.keys.length;
    for (let tries = 0; tries < this.keys.length; tries++) {
      if (this.keys[bucket] === undefined) return -1;
      if (this.holds(bucket, key, hash)) return bucket;
      if ((this.hashes[bucket] & COLLISION) === 0) return -1;
      bucket = (bucket + increment) % this.keys.length;
    }
    return -1;
  }

  get(key: Value): Value {
    const bucket = this.find(key);
    return bucket < 0 ? undefined : this.values[bucket];
  }

  /**
   * Adds a key or, unless `add`, sets the value of an existing one, as .NET's `Insert`; returns the key the table has
   * when `add` finds it.
   */
  insert(key: Value, value: Value, add: boolean): Value | undefined {
    if (this.count >= this.loadSize) this.rehash(expandedPrime(this.keys.length));
    else if (this.occupancy > this.loadSize && this.count > 100) this.rehash(this.keys.length);
    const { hash, increment } = this.hashOf(key, this.keys.length);
    const { bucket, isFound } = this.probeForInsert(key, hash, increment);
    if (!isFound) {
      this.put(bucket, key, value, hash);
      return undefined;
    }
    return add ? (this.keys[bucket] as Value) : this.replace(bucket, value);
  }

  /**
   * The bucket of a key, or else the bucket a new key takes: the first of a removed key that other keys' probes pass,
   * or the open one that ends the probe. The buckets the probe passes before either get the collision bit.
   */
  private probeForInsert(key: Value, hash: number, increment: number): { bucket: number; isFound: boolean } {
    const size = this.keys.length;
    let reusable = -1;
    let bucket = hash % size;
    for (let tries = 0; tries < size; tries++) {
      if (reusable === -1 && this.keys[bucket] === REMOVED && (this.hashes[bucket] & COLLISION) !== 0)
        reusable = bucket;
      if (this.isOpen(bucket)) return { bucket: reusable === -1 ? bucket : reusable, isFound: false };
      if (this.holds(bucket, key, hash)) return { bucket, isFound: true };
      if (reusable === -1) this.markCollision(bucket);
      bucket = (bucket + increment) % size;
    }
    if (reusable === -1) throw new Error('Hashtable insert failed');
    return { bucket: reusable, isFound: false };
  }

  /** Whether a bucket ends a probe: empty, or of a removed key that no probe passed. */
  private isOpen(bucket: number): boolean {
    const stored = this.keys[bucket];
    return stored === undefined || (stored === REMOVED && (this.hashes[bucket] & COLLISION) === 0);
  }

  /** Whether a bucket holds a key, compared by hash first and by the table's equality only for an equal hash. */
  private holds(bucket: number, key: Value, hash: number): boolean {
    const stored = this.keys[bucket];
    return (
      stored !== undefined &&
      stored !== REMOVED &&
      (this.hashes[bucket] & 0x7f_ff_ff_ff) === hash &&
      this.equality.equals(stored, key)
    );
  }

  private replace(bucket: number, value: Value): undefined {
    this.store(this.values[bucket], value);
    this.values[bucket] = value;
    this.version++;
    return undefined;
  }

  /** Marks a bucket that a key's probe passes, counting the buckets so marked. */
  private markCollision(bucket: number): void {
    if ((this.hashes[bucket] & COLLISION) !== 0) return;
    this.hashes[bucket] |= COLLISION;
    this.occupancy++;
  }

  remove(key: Value): void {
    const bucket = this.find(key);
    if (bucket < 0) return;
    this.hashes[bucket] &= COLLISION;
    this.keys[bucket] = this.hashes[bucket] === 0 ? undefined : REMOVED;
    this.values[bucket] = undefined;
    this.count--;
    this.version++;
  }

  clear(): void {
    if (this.count === 0 && this.occupancy === 0) return;
    this.keys.fill(undefined);
    this.values.fill(undefined);
    this.hashes.fill(0);
    this.count = 0;
    this.occupancy = 0;
    this.version++;
  }

  /** The keys and values from the last bucket to the first, as .NET enumerates them, failing after a change. */
  *liveEntries(): Generator<[Value, Value]> {
    const version = this.version;
    let bucket = this.keys.length;
    for (;;) {
      if (this.version !== version) throw collectionModified();
      let found = false;
      while (bucket > 0 && !found) {
        bucket--;
        const key = this.keys[bucket];
        found = key !== undefined && key !== REMOVED;
      }
      if (!found) return;
      yield [this.keys[bucket] as Value, this.values[bucket]];
    }
  }

  *enumerate(): Generator<Value> {
    for (const [key, value] of this.liveEntries()) yield this.entryOf(key, value);
  }

  /** A live view of the keys (column 0) or the values (column 1). */
  view(column: 0 | 1): HashtableView {
    return new HashtableView(this, column);
  }

  references(): Value[] {
    return [...this.keys.filter((key): key is Value => key !== REMOVED), ...this.values];
  }

  display(): { kind: 'object'; items: [string, Value, Type][] } {
    const valueType = this.objectType as Type;
    return {
      kind: 'object',
      items: [...this.liveEntries()].map(([key, value]) => [this.keyText(key), value, valueType]),
    };
  }

  /** .NET's `InitHash`: the key's hash without its sign bit, and the probe step, from 1 to the size less one. */
  private hashOf(key: Value, size: number): { hash: number; increment: number } {
    const hash = (this.equality.hash(key) & 0x7f_ff_ff_ff) >>> 0;
    return { hash, increment: 1 + ((Math.imul(hash, HASH_PRIME) >>> 0) % (size - 1)) };
  }

  private put(bucket: number, key: Value, value: Value, hash: number): void {
    this.retain([key, value]);
    this.keys[bucket] = key;
    this.values[bucket] = value;
    this.hashes[bucket] |= hash;
    this.count++;
    this.version++;
  }

  /** Moves the entries to a table of a size, by their hashes and from the first bucket on, clearing the collisions. */
  private rehash(size: number): void {
    const [keys, values, hashes] = [this.keys, this.values, this.hashes];
    this.keys = Array.from({ length: size });
    this.values = Array.from({ length: size });
    this.hashes = Array.from({ length: size }, () => 0);
    this.occupancy = 0;
    for (const [index, key] of keys.entries()) {
      if (key === undefined || key === REMOVED) continue;
      const hash = hashes[index] & 0x7f_ff_ff_ff;
      const increment = 1 + ((Math.imul(hash, HASH_PRIME) >>> 0) % (size - 1));
      let bucket = hash % size;
      while (this.keys[bucket] !== undefined) {
        this.markCollision(bucket);
        bucket = (bucket + increment) % size;
      }
      this.keys[bucket] = key;
      this.values[bucket] = values[index];
      this.hashes[bucket] |= hash;
    }
    this.loadSize = Math.trunc(Math.fround(this.loadFactor * size));
    this.version++;
  }
}

/** A Hashtable's keys (column 0) or values (column 1), which show its later changes. */
export class HashtableView implements EnumerableState {
  constructor(
    private readonly table: HashtableState,
    private readonly column: 0 | 1
  ) {}

  get count(): number {
    return this.table.count;
  }

  *enumerate(): Generator<Value> {
    for (const entry of this.table.liveEntries()) yield entry[this.column];
  }

  references(): Value[] {
    return this.table.references();
  }

  display(): { kind: 'array'; items: [string, Value, Type][] } {
    const type = this.table.objectType as Type;
    return { kind: 'array', items: [...this.enumerate()].map((item, index) => [String(index), item, type]) };
  }
}

/** .NET's `HashHelpers.ExpandPrime`: the table size past twice the old one. */
export function expandedPrime(oldSize: number): number {
  return primeAtLeast(2 * oldSize);
}

/** .NET's `HashHelpers.GetPrime`: a listed prime, or else the first prime above whose predecessor 101 does not divide. */
export function primeAtLeast(min: number): number {
  const listed = PRIMES.find((prime) => prime >= min);
  if (listed !== undefined) return listed;
  for (let candidate = min | 1; candidate < 2_147_483_647; candidate += 2)
    if (isPrime(candidate) && (candidate - 1) % HASH_PRIME !== 0) return candidate;
  return min;
}

function isPrime(candidate: number): boolean {
  const limit = Math.sqrt(candidate);
  for (let divisor = 3; divisor <= limit; divisor += 2) if (candidate % divisor === 0) return false;
  return true;
}
