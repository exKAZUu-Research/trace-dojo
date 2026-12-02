import type { FileHandle, FileSystemErrorCode, TextReader } from '../interpreter/programIo';
import type { TurtleState } from '../interpreter/turtleWorld';
import type { Span } from './ast';
import { CollectionEntries, type CollectionKey } from './collectionEntries';
import type { DebugPart } from './debugText';
import type { DebugValue } from './iterDebug';
import type { Runtime } from './runtime';
import type { AdtDef, FnDef, Type } from './types';

/**
 * A value at run time. Types decide how a value reads, so values carry no types: integers are bigints, floats
 * numbers or payload-preserving NaN values, `char`s and text JS strings, tuples, arrays, and `Vec`s JS arrays, and a shared reference is the value it
 * refers to, since nothing can change that value while the reference lives. A mutable reference is a {@link Place}.
 * `Box<T>` is the boxed value itself.
 */
export type Value =
  | bigint
  | number
  | NaNValue
  | boolean
  | string
  | StringValue
  | Value[]
  | StructValue
  | EnumValue
  | Place
  | SliceView
  | FnValue
  | IterValue
  | MapValue
  | SetValue
  | RangeValue
  | DynValue
  | TurtleValue
  | FormatterValue
  | EntryValue
  | SharedBox
  | WeakRef
  | CellBox
  | BorrowGuard
  | RawPtr
  | IoStream
  | BufferedWriter
  | ChannelEnd
  | ThreadHandle
  | DurationValue
  | FutureValue
  | undefined;

export const UNIT_VALUE: Value[] = Object.freeze([]) as unknown as Value[];

export class NaNValue {
  constructor(
    readonly bits: bigint,
    readonly width: 32 | 64
  ) {}
}

export class StringValue {
  constructor(
    readonly text: string,
    readonly capacity: number,
    readonly byteLength: number
  ) {}
}

export function textOf(value: Value): string {
  let text = value;
  while (isPlace(text)) text = text.get();
  return text instanceof StringValue ? text.text : (text as string);
}

export class StructValue {
  constructor(
    readonly def: AdtDef,
    readonly fields: Value[],
    /** Initialized bytes beyond a union's active field. Shared snapshots are never mutated. */
    public unionStorage?: Uint8Array
  ) {}
}

export interface IoErrorPayload {
  code?: FileSystemErrorCode | 'EBADF';
  kind: string;
  message?: string;
  staticMessage?: true;
  wrapped?: { value: Value; type: Type };
}

export class IoErrorValue extends StructValue {
  constructor(
    def: AdtDef,
    readonly payload: IoErrorPayload
  ) {
    super(def, payload.wrapped ? [payload.wrapped.value] : []);
  }
}

export class EnumValue {
  constructor(
    readonly def: AdtDef,
    readonly variant: number,
    readonly fields: Value[]
  ) {}
}

export interface Place {
  readonly checkWrite?: () => void;
  readonly isPlace: true;
  get(): Value;
  set(value: Value): void;
}

export class CellPlace implements Place {
  readonly isPlace = true;
  constructor(public value: Value) {}

  get(): Value {
    return this.value;
  }

  set(value: Value): void {
    this.value = value;
  }
}

/** The address one past a single value, which a pointer may hold but not read or write through. */
export class PastEndPlace implements Place {
  readonly isPlace = true;
  constructor(readonly of: Place) {}

  get(): Value {
    throw new Error('A pointer one past a value is not read through.');
  }

  set(): void {
    throw new Error('A pointer one past a value is not written through.');
  }
}

const staticWriteChecks = new WeakMap<Value[], () => void>();

export function guardStaticStorage(value: Value, check: () => void): Value {
  if (Array.isArray(value)) staticWriteChecks.set(value, check);
  else if (value instanceof StructValue || value instanceof EnumValue) staticWriteChecks.set(value.fields, check);
  else if (value instanceof SliceView) staticWriteChecks.set(value.base, check);
  return value;
}

export class ElementPlace implements Place {
  readonly isPlace = true;
  constructor(
    readonly array: Value[],
    readonly index: number,
    readonly owner?: CellPlace | ElementPlace
  ) {}

  get checkWrite(): (() => void) | undefined {
    return staticWriteChecks.get(this.array);
  }

  get(): Value {
    const value = this.array[this.index];
    const check = this.checkWrite;
    return check ? guardStaticStorage(value, check) : value;
  }

  set(value: Value): void {
    this.checkWrite?.();
    this.array[this.index] = value;
  }
}

export class AccessorPlace implements Place {
  readonly isPlace = true;
  readonly set: (value: Value) => void;
  constructor(
    readonly get: () => Value,
    write: (value: Value) => void,
    /** The place that `get` and `set` reach, which a collection follows as it follows a reference to that place. */
    readonly target?: Place,
    readonly checkWrite = target?.checkWrite
  ) {
    this.set = checkWrite
      ? (value) => {
          checkWrite();
          write(value);
        }
      : write;
  }
}

export function isPlace(value: unknown): value is Place {
  return typeof value === 'object' && value !== null && (value as Place).isPlace === true;
}

export class SliceView {
  constructor(
    readonly base: Value[],
    readonly start: number,
    readonly end: number,
    readonly owner?: Place
  ) {}

  get length(): number {
    return this.end - this.start;
  }
}

export class ArrayRestPlace extends CellPlace {
  constructor(
    private readonly view: SliceView,
    private readonly runtime: Runtime
  ) {
    super(view);
  }

  get checkWrite(): (() => void) | undefined {
    return staticWriteChecks.get(this.view.base);
  }

  override set(value: Value): void {
    this.checkWrite?.();
    const { base, start, length } = this.view;
    this.runtime.spend(Math.ceil(length / 16));
    const source = sliceBase(value);
    if (source.base === base) base.copyWithin(start, source.start, source.start + length);
    else for (let i = 0; i < length; i++) base[start + i] = source.base[source.start + i];
  }

  snapshot(): Value[] {
    this.runtime.allocate(this.view.length);
    return sliceItems(this.view);
  }
}

/** The previous value when a write replaces it. A rest binding's view changes in place with that write. */
export function valueBeforeWrite(place: Place): Value {
  return place instanceof ArrayRestPlace ? place.snapshot() : place.get();
}

/** A slice as an array of its elements, which copies a window and returns a whole array as it is. */
export function sliceItems(value: Value): Value[] {
  if (value instanceof SliceView) return value.base.slice(value.start, value.end);
  return value as Value[];
}

export function sliceLength(value: Value): number {
  if (value instanceof SliceView) return value.end - value.start;
  return (value as Value[]).length;
}

export function sliceGet(value: Value, index: number): Value {
  if (value instanceof SliceView) return value.base[value.start + index];
  return (value as Value[])[index];
}

export function sliceSet(value: Value, index: number, element: Value): void {
  if (value instanceof SliceView) value.base[value.start + index] = element;
  else (value as Value[])[index] = element;
}

export function swapOwnedElements(items: Value[], first: number, second: number): void {
  [items[first], items[second]] = [items[second], items[first]];
}

export function sliceBase(value: Value): { base: Value[]; start: number } {
  if (value instanceof SliceView) return { base: value.base, start: value.start };
  return { base: value as Value[], start: 0 };
}

export interface FunctionInstance {
  fn: FnDef;
  typeArgs: Type[];
}

export class FnValue {
  constructor(
    readonly call: (args: Value[], callRow: number | undefined) => Value,
    readonly name: string,
    readonly roots: unknown[] = [],
    readonly instance?: FunctionInstance,
    readonly constantClosure?: { captures: readonly Place[]; inlineConstSpan?: Span }
  ) {}

  /**
   * For a closure, a copy (or a clone) of it: what it captures by value goes through `copy` (with the capture's
   * concrete type), and what it captures by reference stays shared.
   */
  duplicate: ((copy: (value: Value, type: Type) => Value) => FnValue) | undefined;
  dropCaptures: (() => void) | undefined;
}

export const DONE: unique symbol = Symbol('done');
export type Next = Value | typeof DONE;

export class IterValue {
  constructor(
    public next: () => Next,
    public nextBack?: () => Next,
    public remaining?: () => number | bigint,
    readonly roots: unknown[] = []
  ) {}

  readonly borrowedRoots: Value[] = [];
  remainingTextBytes?: () => number;
  sizeHintLower?: () => bigint;
  trustedSizeHint?: boolean;
  stateRoots?: () => Iterable<unknown>;

  peeked: Next[] | undefined;

  /** What goes when the iterator does: the captured values of the closures its adaptors took (`map(move |x| ..)`). */
  releases: (() => void)[] | undefined;

  /**
   * The next element when a consumer folds the iterator (`collect`, `sum`, `for_each`), where it differs from `next`:
   * a `zip` of two `TrustedLen` iterators folds as many pairs as the shorter has, taking nothing more from the longer.
   */
  foldNext: (() => Next) | undefined;
  nth?: (n: bigint) => Next;
  nthBack?: (n: bigint) => Next;

  /**
   * `{:?}` of the iterator as std writes it, for iterators whose own state shows (`Windows { v: .., size: 2 }`):
   * `show` writes a value of a type, and `item` is the type of the iterator's elements.
   */
  debug: ((show: DebugValue, item: Type) => DebugPart) | undefined;

  /** The elements left, for iterators over an array (`Chars::as_str` reads them without taking them). */
  rest: (() => Value[]) | undefined;

  frontIndex?: () => number;

  fork: (() => IterValue) | undefined;
  ownedItemType?: Type;
  takeOwnedRest?: (needsDrop: boolean) => Value[];
  /** An adapter's source and own state, whose iterators (`chain`'s second, `zip`'s other) go when the adapter does. */
  adapterSource?: IterValue;
  adapterState?: object;
  peekedType?: Type;
}

export class MapValue {
  readonly entries: CollectionEntries<[Value, Value]>;
  constructor(readonly sorted: boolean) {
    this.entries = new CollectionEntries(sorted, ([key]) => key);
  }
}

export class SetValue {
  readonly entries: CollectionEntries<Value>;
  constructor(readonly sorted: boolean) {
    this.entries = new CollectionEntries(sorted, (value) => value);
  }
}

export class RangeValue {
  constructor(
    public start: Value,
    public end: Value,
    readonly inclusive: boolean,
    public exhausted = false
  ) {}

  sliceStart(): bigint | undefined {
    if (this.exhausted && this.inclusive) return this.sliceEnd();
    return this.start as bigint | undefined;
  }

  sliceEnd(): bigint | undefined {
    return this.end === undefined ? undefined : (this.end as bigint) + (this.inclusive ? 1n : 0n);
  }
}

export interface RangeEndpoint {
  key: Value;
  included: boolean;
}

export class DynValue {
  constructor(
    readonly type: Type,
    readonly value: Value
  ) {}
}

/** What a trait object holds under every box around it: a `Box<dyn Fn()>` boxed again calls the same closure. */
export function unboxed(value: Value): Value {
  let inner = value;
  while (inner instanceof DynValue) inner = inner.value;
  return inner;
}

export class TurtleValue {
  constructor(readonly state: TurtleState) {}
}

export class FormatterValue {
  text = '';
  constructor(
    readonly spec: {
      alternate: boolean;
      width: number | undefined;
      precision: number | undefined;
      fill: string;
      align: '<' | '>' | '^' | undefined;
      sign: '+' | '-' | undefined;
      zero: boolean;
    },
    readonly writeChunk?: (text: string) => void
  ) {}

  write(text: string): void {
    this.writeChunk?.(text);
    this.text += text;
  }
}

export class EntryValue {
  constructor(
    readonly map: MapValue,
    readonly lookup: CollectionKey<[Value, Value]>,
    readonly key: Value,
    public ownsKey = false
  ) {}

  releaseKey(drop: (key: Value) => void): void {
    if (!this.ownsKey) return;
    this.ownsKey = false;
    drop(this.key);
  }
}

export class SharedBox {
  readonly allocation = Symbol();
  strong = 1;
  weak = 0;
  constructor(public value: Value) {}
}

/** A `Weak` pointer, to an allocation that may have gone (or none, from `Weak::new`). */
export class WeakRef {
  constructor(readonly box: SharedBox | undefined) {}
}

/**
 * A value with interior mutability (`Cell`, `RefCell`, and the locks of threads), which the program changes through
 * shared references; `RefCell` counts its borrows to panic as std does on a conflicting one.
 */
export class CellBox {
  /** The shared borrows in use, or -1 while a mutable one is. */
  borrows = 0;
  /** Whether a thread panicked while it held the lock for writing, as a `Mutex` or an `RwLock` records. */
  poisoned = false;
  /** For a lock, the threads holding it, one entry per guard. */
  readonly holders: number[] = [];
  constructor(public value: Value) {}
}

export class BorrowGuard {
  private readonly acquiredWhilePanicking: boolean;
  released = false;
  constructor(
    readonly cell: CellBox,
    readonly mutable: boolean,
    /** For a lock's guard, whether a panic is unwinding the thread, which poisons a lock held for writing. */
    readonly unwinding?: () => boolean,
    readonly holder?: number
  ) {
    this.acquiredWhilePanicking = Boolean(unwinding?.());
  }

  release(): void {
    if (this.released) return;
    this.released = true;
    if (this.holder !== undefined) this.cell.holders.splice(this.cell.holders.indexOf(this.holder), 1);
    if (this.mutable && !this.acquiredWhilePanicking && this.unwinding?.()) this.cell.poisoned = true;
    if (this.mutable) this.cell.borrows = 0;
    else this.cell.borrows--;
  }

  place(): Place {
    const { cell } = this;
    return new AccessorPlace(
      () => cell.value,
      (value) => {
        cell.value = value;
      }
    );
  }
}

/** A raw pointer (`*const T`, `*mut T`): the place it points to, or none for a null pointer. */
export class RawPtr {
  constructor(readonly place: Place | undefined) {}

  /**
   * Whether two pointers hold one address: the same element of one array, the same variable, or the same place. Places with unknown allocation identity
   * can only be compared when they share a known base.
   */
  pointsWhere(other: RawPtr): boolean {
    if (this.place === other.place) return true;
    const [a, b] = [address(this.place), address(other.place)];
    if (!a || !b) return false;
    if (sameBase(a, b)) return a.offset === b.offset;
    if (a.known && b.known) return false;
    throw new UnmodeledAddress();
  }

  /**
   * The order of two addresses within one array or value (one past it included). Distinct allocations have an order
   * the program cannot rely on and this environment does not model, which `UnmodeledAddress` reports.
   */
  compareTo(other: RawPtr): number {
    const [a, b] = [address(this.place), address(other.place)];
    if (!a || !b) return a ? 1 : b ? -1 : 0;
    if (sameBase(a, b)) return Math.sign(a.offset - b.offset);
    throw new UnmodeledAddress();
  }
}

/** A comparison of raw pointers whose addresses this environment does not model. */
export class UnmodeledAddress extends Error {
  constructor() {
    super('別々の場所を指す生ポインタどうしの比較は、この採点環境では使えません。');
  }
}

/** An address as the allocation it is in (an array, a frame's slot or a place), and the offset within it. */
interface Address {
  base: object;
  slot: number;
  offset: number;
  /** Whether the base is an array or a variable's slot, which is one allocation however the pointer reached it. */
  known: boolean;
}

function address(place: Place | undefined): Address | undefined {
  if (!place) return undefined;
  if (place instanceof PastEndPlace) {
    const of = address(place.of);
    return of && { ...of, offset: of.offset + 1 };
  }
  const parts = place as Partial<SlotPlace>;
  if (parts.array !== undefined) return { base: parts.array, slot: 0, offset: parts.index!, known: true };
  if (parts.frame !== undefined) return { base: parts.frame, slot: parts.slot!, offset: 0, known: true };
  return { base: place, slot: 0, offset: 0, known: false };
}

function sameBase(a: Address, b: Address): boolean {
  return a.base === b.base && a.slot === b.slot;
}

/** The parts that tell an element's place (`ElementPlace`) or a variable's (`LocalPlace`) apart from others. */
interface SlotPlace {
  array: Value[];
  index: number;
  frame: object;
  slot: number;
}

export type InputReader = TextReader | ((count: number, delimiter?: number) => Uint8Array);

export class IoStream {
  constructor(
    readonly reader: InputReader | undefined,
    readonly writer: FileHandle | undefined,
    /** For a `File`, what its `Debug` shows. */
    readonly file?: { fd: number; path: string }
  ) {}
}

/** std's default capacity of a `BufWriter`, in bytes. */
const BUF_WRITER_CAPACITY = 8 * 1024;

export class BufferedWriter {
  private readonly pending: number[] = [];
  constructor(private readonly writeInner: (bytes: Uint8Array) => Value | undefined) {}

  write(bytes: Uint8Array): Value | undefined {
    if (this.pending.length + bytes.length > BUF_WRITER_CAPACITY) {
      const error = this.flush();
      if (error) return error;
    }
    if (bytes.length >= BUF_WRITER_CAPACITY) return this.writeInner(bytes);
    for (const byte of bytes) this.pending.push(byte);
    return undefined;
  }

  flush(): Value | undefined {
    if (this.pending.length === 0) return undefined;
    const error = this.writeInner(Uint8Array.from(this.pending));
    if (!error) this.pending.length = 0;
    return error;
  }
}

export class ChannelEnd {
  /** Whether the `Receiver` has gone, after which a send gives back its message as an error. */
  receiverDropped = false;
  /** The `Sender`s that have not gone, while one of which a receive with nothing to receive waits. */
  senders = 1;
  /** The messages received so far, by which a rendezvous send (`sync_channel(0)`) knows its message was taken. */
  received = 0;
  /** Queue positions whose rendezvous send still owns the message until a receiver takes it. */
  readonly waitingSends = new Set<number>();
  constructor(
    readonly queue: Value[],
    /** For a `sync_channel`, how many messages the channel holds before a send waits. */
    readonly bound?: number
  ) {}

  waitingReceipt?: number;

  whileReceiving<T>(wait: () => T): T {
    this.waitingReceipt = this.received + 1;
    try {
      return wait();
    } finally {
      this.waitingReceipt = undefined;
    }
  }

  /** The next message, taken. */
  take(): Value {
    this.received++;
    return this.queue.shift();
  }
}

export class ThreadHandle {
  state: 'pending' | 'running' | 'done' | 'panicked' = 'pending';
  private result: Value;
  private dropDetachedResult?: (value: Value) => void;
  /** Whether a thread joined it, which `thread::scope` leaves to report its panic. */
  joined = false;
  constructor(readonly id: number) {}
  complete(state: 'done' | 'panicked', result: Value): void {
    this.state = state;
    const drop = this.dropDetachedResult;
    this.dropDetachedResult = undefined;
    if (!drop) this.result = result;
    else if (state === 'done') drop(result);
  }

  get ownedResult(): Value {
    return this.result;
  }

  takeResult(): Value {
    const result = this.result;
    this.result = undefined;
    return result;
  }

  detach(drop: (value: Value) => void): void {
    if (this.state === 'done') drop(this.takeResult());
    else if (this.state === 'panicked') this.result = undefined;
    else this.dropDetachedResult = drop;
  }
}

export const PENDING: unique symbol = Symbol('pending');

export class FutureValue {
  constructor(
    readonly poll: (context: Value) => Value | typeof PENDING,
    readonly roots: Value[] = [],
    private dropOwned?: () => void
  ) {}

  release(): void {
    const drop = this.dropOwned;
    this.dropOwned = undefined;
    this.roots.length = 0;
    drop?.();
  }
}

export const MAX_DURATION = (2n ** 64n - 1n) * 1_000_000_000n + 999_999_999n;

export class DurationValue {
  constructor(readonly nanos: bigint) {}
}
