// code-gauge-allow-file fileNcss -- Keeps logical slots, pointer identity, and retained payload storage with their shared assignment rules.
import { ExecutionLimitError, LIMITS } from '../interpreter/limits';
import type { TurtleState } from '../interpreter/turtleWorld';
import { BigFloat, compareFloats } from './floats';
import type { FunctionInstance } from './functions';
import { reserveMemory, spendMemory } from './memoryAccounting';
import { MemoryFault, UNDEFINED_MEMORY } from './memoryFault';
import type { Type, UnionType } from './types';
import { UnavailableOperation } from './unavailable';
import { WeakValueMap } from './weakValueMap';

export interface FunctionReference {
  readonly functionName: string;
}

/**
 * A value of the running program. Integers of every type are bigints, floats are numbers or BigFloats, enums are their
 * integer tags as bigints, `void` is `undefined`, and types are their {@link Type} objects. Aggregates (arrays,
 * structs, and unions) are mutable objects that assignment copies into, so that pointers into them stay valid.
 */
export type Value =
  | bigint
  | number
  | boolean
  | undefined
  | BigFloat
  | Type
  | ZArray
  | ZStruct
  | ZUnion
  | EnumLiteral
  | ErrorValue
  | Pointer
  | Slice
  | NullValue
  | Some
  | FnValue
  | FunctionReference
  | NativeHandle;

/** Storage that pointers can refer into: a variable, an array's elements, a struct's fields, or a union's payload. */
export interface Slots {
  slots: Value[];
}

const scalarIdentities = new WeakMap<object, number>();
let nextScalarIdentity = 1;

const storageAliases = new WeakMap<object, Value[]>();

export function aliasStorage(proxy: Value[], original: Value[]): void {
  storageAliases.set(proxy, original);
}

const virtualStorage = new WeakSet<object>();
const zeroArrayValues = new WeakMap<object, { value: Value }>();
const storageLocations = new WeakMap<object, (index: number) => { storage: object; index: number }>();

export function registerStorageLocation(
  storage: object,
  locate: (index: number) => { storage: object; index: number },
  virtual = false
): void {
  storageLocations.set(storage, locate);
  if (virtual) virtualStorage.add(storage);
}

// code-gauge-allow functionParameterCount -- Compares typed storage ranges with independent starts and extents.
export function storageOverlaps(
  left: Slots,
  leftStart: number,
  right: Slots,
  rightStart: number,
  length: number,
  stride: number,
  rightLength = length
): boolean {
  if (length === 0 || rightLength === 0) return false;
  const a = storageByteLocation(left, leftStart, stride);
  const b = storageByteLocation(right, rightStart, stride);
  return a.storage === b.storage && a.index < b.index + rightLength * stride && b.index < a.index + length * stride;
}

export function storageByteLocation(target: Slots, index: number, stride: number): { storage: object; index: number } {
  const slots = storageAliases.get(target.slots) ?? target.slots;
  return (
    storageLocations.get(slots)?.(index) ?? arrayByteLocation(slots, index) ?? { storage: slots, index: index * stride }
  );
}

export function storageLocation(storage: object, index: number): { storage: object; index: number } {
  const original = storageAliases.get(storage) ?? storage;
  return storageLocations.get(original)?.(index) ?? { storage: original, index };
}

const pointerLocations = new WeakMap<object, (index: number) => { storage: object; index: number }>();
const interiorLocations = new WeakMap<object, Map<number, object>>();
const aggregateLocations = new WeakMap<object, WeakValueMap<number, object>>();
const arrayLocations = new WeakMap<
  object,
  { start: number; stride: number; origin: { storage: object; index: number } }
>();

function arrayByteLocation(slots: object, index: number): { storage: object; index: number } | undefined {
  const array = arrayLocations.get(slots);
  if (!array) return undefined;
  return { storage: array.origin.storage, index: array.origin.index + (index - array.start) * array.stride };
}

export function registerPointerLocation(
  storage: object,
  locate: (index: number) => { storage: object; index: number }
): void {
  pointerLocations.set(storage, locate);
}

function pointerLocation(location: { storage: object; index: number }): { storage: object; index: number } {
  if (Number.isInteger(location.index * 8)) return location;
  let interiors = interiorLocations.get(location.storage);
  if (!interiors) {
    interiors = new Map();
    interiorLocations.set(location.storage, interiors);
  }
  let storage = interiors.get(location.index);
  if (!storage) {
    storage = {};
    interiors.set(location.index, storage);
  }
  return { storage, index: 0 };
}

/** Storage Zig keeps in read-only memory, which a write through a mutable view (@constCast) faults on. */
const immutableStorage = new WeakSet<object>();

export function markConstantStorage(storage: Slots, type?: Type): void {
  if (immutableStorage.has(storage.slots)) return;
  spendMemory();
  immutableStorage.add(storage);
  immutableStorage.add(storage.slots);
  if (storage instanceof ZArray) {
    const child = type?.kind === 'array' ? type.child : undefined;
    if (child && !hasAggregateStorage(child)) return;
    const singleton = zeroArrayElement(storage);
    if (singleton) return markConstantValue(singleton.value, child);
    spendMemory(storage.slots.length);
    for (const value of storage.slots) markConstantValue(value, child);
    return;
  }
  const child = storage instanceof ZStruct || storage instanceof ZUnion ? undefined : type;
  spendMemory(storage.slots.length);
  for (const value of storage.slots) markConstantValue(value, child);
}

/**
 * Faults on an access outside a storage's slots, which pointer arithmetic can reach; an address there is valid until it
 * is accessed. Zero-sized storage has no slots to be outside of.
 */
export function requireAllocated(target: Slots, index: number): void {
  if (!isAllocated(target, index)) throw new MemoryFault();
}

export function isAllocated(target: Slots, index: number): boolean {
  return index >= 0 && (index < target.slots.length || zeroArrayValues.has(target.slots));
}

export function isConstantStorage(storage: Slots): boolean {
  return immutableStorage.has(storage.slots);
}

/** A view over part of other storage, which is read-only where any storage it is derived from is. */
export function derivedView(view: Slots, ...sources: readonly Slots[]): Slots {
  if (sources.some((source) => immutableStorage.has(source.slots))) immutableStorage.add(view.slots);
  return view;
}

function markConstantValue(value: Value, type: Type | undefined): void {
  if (isAggregate(value)) markConstantStorage(value, type);
  else if (value instanceof Some) {
    spendMemory();
    markConstantValue(value.value, type?.kind === 'optional' ? type.child : undefined);
  }
}

export function compileTimeReadable(value: Value): boolean {
  if (value instanceof Pointer) return immutableStorage.has(value.storageLocation().storage);
  if (value instanceof Slice) return immutableStorage.has(value.target.slots);
  if (value instanceof ZArray || value instanceof ZStruct || value instanceof ZUnion)
    return value.slots.every(compileTimeReadable);
  if (value instanceof Some) return compileTimeReadable(value.value);
  return !(value instanceof NativeHandle);
}

/** A variable's storage. */
export class Cell implements Slots {
  slots: Value[];

  constructor(value: Value) {
    this.slots = [value];
  }
}

/**
 * An array's elements: `length` slots from `offset` of storage that a view of part of another array shares, followed
 * by the sentinel of a sentinel-terminated array.
 */
export class ZArray implements Slots {
  readonly length: number;
  readonly lengthValue: bigint;
  constructor(
    public slots: Value[],
    readonly offset = 0,
    length: number | bigint = slots.length,
    readonly hasSentinel = false
  ) {
    this.lengthValue = BigInt(length);
    this.length = Number(length);
  }

  get(index: number): Value {
    return this.slots[this.offset + index];
  }

  set(index: number, value: Value): void {
    this.slots[this.offset + index] = value;
  }

  /** The elements, followed by the sentinel when `withSentinel`. */
  values(withSentinel = false, spend?: (cost: number) => void): Value[] {
    const length = this.length + (withSentinel ? 1 : 0);
    spend?.(length);
    if (virtualStorage.has(this.slots)) {
      if (length > LIMITS.maxSlots) throw new ExecutionLimitError('storage');
      return Array.from({ length }, (_, index) => this.get(index));
    }
    return this.slots.slice(this.offset, this.offset + length);
  }
}

export class ZStruct implements Slots {
  constructor(public slots: Value[]) {}
}

export class ZUnion implements Slots {
  slots: Value[];
  rawTag?: () => bigint;
  retainedPayloads?: { type: UnionType; values: ReadonlyMap<number, Value> };
  writeBacking?: (value: ZUnion) => void;
  backingKey?: () => string;
  backingReferences?: () => Iterable<NativeReference>;
  fieldView?: (index: number) => Slots;
  copyBacking?: () => ZUnion;
  copyBackingTo?: (destination: unknown, offset: number) => void;

  constructor(
    public tag: number,
    payload: Value,
    public payloadInitialized = true
  ) {
    this.slots = [payload];
  }

  retainPayload(type: UnionType): void {
    const prior = this.retainedPayloads?.values;
    const count = prior?.size ?? 0;
    reserveMemory(count + 1);
    spendMemory(count + 1);
    const payloads = new Map(prior);
    payloads.delete(this.tag);
    payloads.set(this.tag, this.slots[0]);
    this.retainedPayloads = { type, values: payloads };
  }

  withCopiedPayload(payload: Value): ZUnion {
    const copy = new ZUnion(this.tag, payload, this.payloadInitialized);
    copy.retainedPayloads = this.retainedPayloads;
    return copy;
  }
}

export class EnumLiteral {
  private static readonly cache = new WeakValueMap<string, EnumLiteral>();

  private constructor(readonly name: string) {}

  static of(name: string): EnumLiteral {
    let literal = EnumLiteral.cache.get(name);
    if (!literal) {
      literal = new EnumLiteral(name);
      EnumLiteral.cache.set(name, literal);
    }
    return literal;
  }
}

/** An error value, which every error set shares by name. */
export class ErrorValue {
  private static readonly cache = new WeakValueMap<string, ErrorValue>();

  private constructor(readonly name: string) {}

  static of(name: string): ErrorValue {
    let value = ErrorValue.cache.get(name);
    if (!value) {
      value = new ErrorValue(name);
      ErrorValue.cache.set(name, value);
    }
    return value;
  }
}

/** A single-item pointer, to a slot of some storage. */
export class Pointer {
  private static readonly projections = new WeakMap<object, Map<string, Slots>>();
  constructor(
    readonly target: Slots,
    readonly index: number,
    private readonly aggregateOrigin?: { storage: object; index: number }
  ) {}

  load(): Value {
    requireAllocated(this.target, this.index);
    return this.target.slots[this.index];
  }

  project(kind: 'length' | 'pointer' | 'optional'): Pointer {
    const location = kind === 'optional' ? storageLocation(this.target.slots, this.index) : this.storageLocation();
    const projections = Pointer.projectionMap(location.storage);
    const key = `${location.index} ${kind}`;
    let storage = projections.get(key);
    if (!storage) {
      storage = kind === 'optional' ? new OptionalSlots(this) : new SliceHeaderField(this, kind);
      projections.set(key, storage);
    }
    return this.projectedPointer(storage);
  }

  projectErrorPayload(offset: number): Pointer {
    const location = this.slotLocation();
    const projections = Pointer.projectionMap(location.storage);
    const key = `${location.index} error`;
    let storage = projections.get(key);
    if (!storage) {
      storage = new ErrorPayloadSlots(this, offset);
      projections.set(key, storage);
    }
    return this.projectedPointer(storage);
  }

  /** A pointer to a projection of this pointee, which is read-only where the pointee is. */
  private projectedPointer(storage: Slots): Pointer {
    return new Pointer(derivedView(storage, this.target), 0);
  }

  static optionalProjection(target: Slots, index: number): OptionalSlots | undefined {
    const location = storageLocation(target.slots, index);
    const projection = Pointer.projections.get(location.storage)?.get(`${location.index} optional`);
    return projection instanceof OptionalSlots ? projection : undefined;
  }

  static errorProjection(target: Slots, index: number): ErrorPayloadSlots | undefined {
    const location = storageLocation(target.slots, index);
    const projection = Pointer.projections.get(location.storage)?.get(`${location.index} error`);
    return projection instanceof ErrorPayloadSlots ? projection : undefined;
  }

  private static projectionMap(owner: object): Map<string, Slots> {
    let projections = Pointer.projections.get(owner);
    if (!projections) {
      projections = new Map();
      Pointer.projections.set(owner, projections);
    }
    return projections;
  }

  storageLocation(): { storage: object; index: number } {
    const slots = this.target.slots;
    const projected = this.projectedLocation(slots);
    if (projected) return projected;
    const location = storageLocation(slots, this.index);
    if (storageLocations.has(slots) || location.storage === UNDEFINED_MEMORY.slots) return location;
    const value = (storageAliases.get(slots) ?? slots)[this.index];
    if (value instanceof ZArray) return storageLocation(value.slots, value.offset);
    return storageLocation(
      this.target instanceof OptionalSlots || this.target instanceof SliceHeaderField ? this.target : this.target.slots,
      this.index
    );
  }

  projectedLocation(slots = this.target.slots): { storage: object; index: number } | undefined {
    const location = pointerLocations.get(slots)?.(this.index);
    return location && pointerLocation(location);
  }

  slotLocation(): { storage: object; index: number } {
    return storageLocation(this.target.slots, this.index);
  }

  fieldLocation(offset: number): { storage: object; index: number } {
    const origin = this.aggregateOrigin ?? this.aggregateLocation();
    return { storage: origin.storage, index: origin.index + offset };
  }

  withFieldLocation(parent: Pointer, offset: number): Pointer {
    return new Pointer(this.target, this.index, parent.fieldLocation(offset));
  }

  enclosingAggregateLocation(): { storage: object; index: number } | undefined {
    return this.aggregateOrigin ?? arrayByteLocation(this.target.slots, this.index);
  }

  private aggregateLocation(): { storage: object; index: number } {
    const slots = this.target.slots;
    if (storageLocations.has(slots) || pointerLocations.has(slots)) return this.storageLocation();
    const array = arrayByteLocation(slots, this.index);
    if (array) return array;
    const location = this.slotLocation();
    let fields = aggregateLocations.get(location.storage);
    if (!fields) {
      fields = new WeakValueMap();
      aggregateLocations.set(location.storage, fields);
    }
    let storage = fields.get(location.index);
    if (!storage) {
      storage = {};
      fields.set(location.index, storage);
    }
    return { storage, index: 0 };
  }

  equals(other: Pointer): boolean {
    const leftByte = this.enclosingAggregateLocation();
    const rightByte = other.enclosingAggregateLocation();
    if (leftByte && rightByte && leftByte.storage === rightByte.storage) return leftByte.index === rightByte.index;
    const left = this.storageLocation(),
      right = other.storageLocation();
    return left.storage === right.storage && left.index === right.index;
  }
}

/** A slice: a pointer to the first of `length` elements of an array, and the length. */
export class Slice {
  readonly length: number;
  readonly lengthValue: bigint;
  constructor(
    readonly target: Slots,
    readonly start: number,
    length: number | bigint,
    readonly undefinedHeader = false
  ) {
    this.length = Number(length);
    this.lengthValue = typeof length === 'bigint' ? length : BigInt(length);
  }

  get(index: number): Value {
    return this.target.slots[this.backingIndex(index)];
  }

  set(index: number, value: Value): void {
    if (immutableStorage.has(this.target.slots)) throw new MemoryFault();
    this.target.slots[this.backingIndex(index)] = value;
  }

  backingIndex(index: number): number {
    if (!this.hasBackingRange(index, 1)) throw new MemoryFault();
    return this.start + index;
  }

  hasBackingRange(index: number, length: number): boolean {
    if (length === 0) return true;
    const start = this.start + index;
    const slots = this.target.slots;
    return start >= 0 && (start + length <= slots.length || zeroArrayValues.has(slots));
  }

  readBytes(spend: (cost?: number) => void): Uint8Array {
    if (!this.hasBackingRange(0, this.length)) throw new MemoryFault();
    spend(this.length);
    const slots = this.target.slots;
    return Uint8Array.from({ length: this.length }, (_, index) => Number(slots[this.start + index]));
  }

  values(spend?: (cost: number) => void): Value[] {
    if (!this.hasBackingRange(0, this.length)) throw new MemoryFault();
    spend?.(this.length);
    if (this.lengthValue > BigInt(LIMITS.maxSlots)) throw new ExecutionLimitError('storage');
    return virtualStorage.has(this.target.slots)
      ? Array.from({ length: this.length }, (_, index) => this.get(index))
      : this.target.slots.slice(this.start, this.start + this.length);
  }
}

/** The value `null` of every optional type. */
export class NullValue {
  static readonly instance = new NullValue();

  private constructor() {}
}

export const NULL = NullValue.instance;

/** A present optional whose payload can itself be null. */
export class Some {
  constructor(readonly value: Value) {}
}

export function optionalSome(value: Value, payload: Type): Value {
  return payload.kind === 'optional' ||
    (value === NULL && payload.kind === 'pointer' && (payload.allowZero || payload.size === 'c'))
    ? new Some(value)
    : value;
}

/** A function, as a value of a function type or a function pointer. */
export class FnValue {
  constructor(
    readonly fn: FunctionInstance,
    readonly isUndefined = false
  ) {}
}

export interface NativeReference {
  value: unknown;
  type?: Type;
}

type NativeReferences = (spend: () => void, mayContainTurtles: (type: Type) => boolean) => Iterable<NativeReference>;

const nativeReferences = new WeakMap<object, NativeReferences>();

export function registerNativeReferences(state: object, references: NativeReferences): void {
  nativeReferences.set(state, references);
}

export class NativeHandle {
  constructor(
    readonly kind: string,
    readonly state: NativeState,
    private readonly logicalReferences?: (spend: () => void) => Iterable<unknown>
  ) {}

  *references(spend: () => void, mayContainTurtles: (type: Type) => boolean): Iterable<NativeReference> {
    const typed = nativeReferences.get(this.state);
    if (typed) yield* typed(spend, mayContainTurtles);
    else
      for (const value of this.logicalReferences ? this.logicalReferences(spend) : Object.values(this.state))
        yield { value };
  }
}

export function hasUndefinedHeader(value: Value): boolean {
  return value instanceof Slice ? value.undefinedHeader : isUndefinedMemory(value);
}

export function isUndefinedMemory(value: Value): boolean {
  if (value instanceof Pointer) return value.storageLocation().storage === UNDEFINED_MEMORY.slots;
  if (value instanceof Slice)
    return storageLocation(value.target.slots, value.start).storage === UNDEFINED_MEMORY.slots;
  return value instanceof FnValue && value.isUndefined;
}

export function arrayPointerView(value: Pointer, type: Extract<Type, { kind: 'array' }>, stride: number): ZArray {
  if (isUndefinedMemory(value)) return new ZArray(UNDEFINED_MEMORY.slots, 0, type.length, type.sentinel !== undefined);
  const array = value.load() as ZArray;
  if (stride !== 0 && !storageLocations.has(array.slots) && !arrayLocations.has(array.slots)) {
    const origin = hasAggregateStorage(type.child) ? value.fieldLocation(0) : value.enclosingAggregateLocation();
    if (origin) arrayLocations.set(array.slots, { start: array.offset, stride, origin });
  }
  return array;
}

export function hasAggregateStorage(type: Type): boolean {
  return (
    type.kind === 'array' ||
    type.kind === 'struct' ||
    type.kind === 'union' ||
    type.kind === 'optional' ||
    type.kind === 'error_union'
  );
}

export type NativeState = { turtle?: TurtleState } & Record<string, unknown>;

/** The marker of a local that is not in scope yet or any longer, which the trace does not show. */
export const UNASSIGNED = Symbol('unassigned') as unknown as Value;

export function isAggregate(value: Value): value is ZArray | ZStruct | ZUnion {
  return value instanceof ZArray || value instanceof ZStruct || value instanceof ZUnion;
}

export function zeroArray(length: bigint, hasSentinel: boolean, value: Value): ZArray {
  const backing: Value[] = [];
  const slots = new Proxy<Value[]>(backing, {
    get: (target, key, receiver) =>
      typeof key === 'string' && /^\d+$/.test(key) ? value : Reflect.get(target, key, receiver),
    set: () => true,
  });
  zeroArrayValues.set(slots, { value });
  registerStorageLocation(slots, () => ({ storage: backing, index: 0 }), true);
  return new ZArray(slots, 0, length, hasSentinel);
}

export function zeroArrayElement(value: ZArray): { value: Value } | undefined {
  return zeroArrayValues.get(value.slots);
}

export function copyZeroArray(value: ZArray): ZArray | undefined {
  const element = zeroArrayElement(value);
  return element ? zeroArray(value.lengthValue, value.hasSentinel, element.value) : undefined;
}

/** A copy of a value whose aggregates are fresh, since Zig copies arrays, structs, and unions by value. */
function copyValue(value: Value): Value {
  if (value instanceof ZArray) {
    const virtual = copyZeroArray(value);
    if (virtual) return virtual;
    const length = value.length + (value.hasSentinel ? 1 : 0);
    chargeSnapshot(length);
    return new ZArray(
      Array.from({ length }, (_, index) => copyValue(value.get(index))),
      0,
      value.lengthValue,
      value.hasSentinel
    );
  }
  if (value instanceof ZStruct) {
    chargeSnapshot(value.slots.length);
    return new ZStruct(value.slots.map(copyValue));
  }
  if (value instanceof ZUnion) {
    chargeSnapshot(1);
    return value.copyBacking?.() ?? value.withCopiedPayload(copyValue(value.slots[0]));
  }
  if (value instanceof Some) {
    chargeSnapshot(1);
    return new Some(copyValue(value.value));
  }
  return value;
}

function chargeSnapshot(slots: number): void {
  reserveMemory(slots);
  spendMemory(slots);
}

/**
 * Stores a value into a slot, copying an aggregate into the one the slot holds when both have the same shape, so that
 * pointers into the slot's aggregate see the new value.
 */
export function storeInto(target: Slots, index: number, value: Value): void {
  storeSnapshotInto(target, index, copyValue(value));
}

// code-gauge-allow functionCognitiveComplexity -- Preserves existing aggregate locations when storing copied values.
// code-gauge-allow functionNcss -- Handles aggregate assignment and retained payloads at the storage boundary.
function storeSnapshotInto(target: Slots, index: number, value: Value): void {
  if (immutableStorage.has(target.slots)) throw new MemoryFault();
  requireAllocated(target, index);
  value = valueWithRetainedPayload(target, index, value);
  if (storageLocations.has(target.slots)) {
    target.slots[index] = value;
    return;
  }
  const current = target.slots[index];
  if (value instanceof ZArray && current instanceof ZArray && current.length === value.length) {
    if (zeroArrayValues.has(value.slots) && zeroArrayValues.has(current.slots)) return;
    const length = value.length + (current.hasSentinel && value.hasSentinel ? 1 : 0);
    spendMemory(length);
    for (let at = 0; at < length; at++) storeSnapshotInto(current, current.offset + at, value.get(at));
    return;
  }
  if (value instanceof ZStruct && current instanceof ZStruct && current.slots.length === value.slots.length) {
    const source = value.slots;
    spendMemory(source.length);
    for (const [at, slot] of source.entries()) storeSnapshotInto(current, at, slot);
    return;
  }
  if (value instanceof ZUnion && current instanceof ZUnion && current.writeBacking) {
    current.writeBacking(value);
    return;
  }
  if (
    value instanceof ZUnion &&
    current instanceof ZUnion &&
    !value.fieldView &&
    !current.fieldView &&
    current.tag === value.tag
  ) {
    storeSnapshotInto(current, 0, value.slots[0]);
    current.retainedPayloads = value.retainedPayloads;
    current.payloadInitialized = value.payloadInitialized;
    return;
  }
  if (value instanceof Some && current instanceof Some) {
    const payload = new Cell(current.value);
    storeSnapshotInto(payload, 0, value.value);
    target.slots[index] = new Some(payload.slots[0]);
    return;
  }
  target.slots[index] = value;
}

function valueWithRetainedPayload(target: Slots, index: number, value: Value): Value {
  const error = Pointer.errorProjection(target, index);
  if (error) {
    if (value instanceof ErrorValue) error.retainCurrent();
    else return error.assign(value);
  }
  const optional = Pointer.optionalProjection(target, index);
  if (!optional || value === NULL) return value;
  optional.assign(optionalPayload(value));
  return optional.presentValue();
}

class SliceHeaderField implements Slots {
  readonly slots: Value[] = [];

  constructor(pointer: Pointer, field: 'length' | 'pointer') {
    Object.defineProperty(this.slots, 0, {
      enumerable: true,
      get: () => {
        const slice = pointer.load() as Slice;
        return field === 'length' ? slice.lengthValue : new Pointer(slice.target, slice.start);
      },
      set: (value: Value) => {
        if (value === NULL) throw new UnavailableOperation('pointer:nullSlice');
        const slice = pointer.load() as Slice;
        const next =
          field === 'length'
            ? new Slice(slice.target, slice.start, value as bigint)
            : new Slice((value as Pointer).target, (value as Pointer).index, slice.lengthValue);
        pointer.target.slots[pointer.index] = next;
      },
    });
  }
}

/** The payload storage of an optional whose tag occupies separate bytes. */
class OptionalSlots implements Slots {
  private readonly cell: Cell;
  readonly slots: Value[];
  private readonly wrapped: boolean;

  constructor(private readonly pointer: Pointer) {
    this.wrapped = pointer.load() instanceof Some;
    this.cell = new Cell(optionalPayload(pointer.load()));
    this.slots = new Proxy(this.cell.slots, {
      set: (_, key, value) => {
        if (key === '0') {
          this.cell.slots[0] = value as Value;
          if (this.pointer.load() !== NULL) this.pointer.target.slots[this.pointer.index] = this.presentValue();
        }
        return true;
      },
    });
    aliasStorage(this.slots, this.cell.slots);
    registerPointerLocation(this.slots, () => this.pointer.storageLocation());
  }

  assign(value: Value): void {
    storeSnapshotInto(this.cell, 0, value);
  }

  presentValue(): Value {
    return this.wrapped ? new Some(this.cell.slots[0]) : this.cell.slots[0];
  }
}

class ErrorPayloadSlots implements Slots {
  private readonly cell: Cell;
  readonly slots: Value[];

  constructor(
    private readonly pointer: Pointer,
    offset: number
  ) {
    this.cell = new Cell(pointer.load());
    this.slots = new Proxy(this.cell.slots, {
      get: (target, key, receiver) => {
        if (key === '0') this.retainCurrent();
        return Reflect.get(target, key, receiver);
      },
      set: (_, key, value: Value) => {
        if (key === '0') {
          this.cell.slots[0] = value;
          if (!(this.pointer.load() instanceof ErrorValue)) this.pointer.target.slots[this.pointer.index] = value;
        }
        return true;
      },
    });
    aliasStorage(this.slots, this.cell.slots);
    registerPointerLocation(this.slots, () => this.pointer.fieldLocation(offset));
  }

  retainCurrent(): void {
    const value = this.pointer.load();
    if (!(value instanceof ErrorValue)) this.cell.slots[0] = value;
  }

  assign(value: Value): Value {
    this.retainCurrent();
    storeSnapshotInto(this.cell, 0, value);
    return this.presentValue();
  }

  presentValue(): Value {
    return this.cell.slots[0];
  }
}

export function scalarValueKey(value: Value): string {
  if (value instanceof BigFloat) return `float ${value.kind} ${value.sign} ${value.mantissa} ${value.exponent}`;
  if (value instanceof ErrorValue || value instanceof EnumLiteral)
    return `${value.constructor.name} ${JSON.stringify(value.name)}`;
  if (value instanceof Some) return `some ${scalarValueKey(value.value)}`;
  if (value instanceof Pointer) {
    const location = value.storageLocation();
    return `pointer ${scalarIdentity(location.storage)} ${location.index}`;
  }
  if (value instanceof FnValue) return `fn ${scalarIdentity(value.fn)}`;
  if (typeof value === 'object') return `object ${scalarIdentity(value)}`;
  if (typeof value === 'number' && Object.is(value, -0)) return 'number -0';
  return `${typeof value} ${String(value)}`;
}

function scalarIdentity(value: object): number {
  let identity = scalarIdentities.get(value);
  if (identity === undefined) {
    identity = nextScalarIdentity++;
    scalarIdentities.set(value, identity);
  }
  return identity;
}

export function optionalPayload(value: Value): Value {
  return value instanceof Some ? value.value : value;
}

export function scanLength(
  target: Slots,
  start: number,
  stop: Value | undefined,
  spend: () => void,
  limit?: number,
  guard?: Value
): number {
  if (start < 0) throw new MemoryFault();
  // Every element of zero-sized storage is its one value, so the scan stops at once or never.
  const zero = zeroArrayValues.get(target.slots);
  if (zero && limit === undefined) {
    const stops =
      (stop !== undefined && scalarValuesEqual(zero.value, stop)) ||
      (guard !== undefined && scalarValuesEqual(zero.value, guard));
    if (!stops) throw new MemoryFault();
    return 0;
  }
  const end = limit ?? target.slots.length;
  let position = start;
  const backed = zeroArrayValues.has(target.slots) ? Infinity : target.slots.length;
  while (position < end) {
    if (position >= backed) throw new MemoryFault();
    const element = target.slots[position];
    if (
      (stop !== undefined && scalarValuesEqual(element, stop)) ||
      (guard !== undefined && scalarValuesEqual(element, guard))
    )
      break;
    spend();
    position++;
  }
  if (limit === undefined && position >= end) throw new MemoryFault();
  return position - start;
}

export function scalarValuesEqual(a: Value, b: Value): boolean {
  if (a instanceof BigFloat && b instanceof BigFloat) return compareFloats(a, b) === 0;
  if (a instanceof Pointer && b instanceof Pointer) return a.equals(b);
  if (a instanceof FnValue && b instanceof FnValue) return a.fn === b.fn;
  return a === b;
}
