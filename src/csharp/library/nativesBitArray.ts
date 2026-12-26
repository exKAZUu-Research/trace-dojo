import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { specialOf, type Type } from '../types';
import { type CsArray, CsObject, type Value } from '../values';
import { collectionModified, type EnumerableState } from './iteration';
import { objectEnumerator } from './nativesNonGeneric';
import {
  chargeElements,
  evaluatorOf,
  fail,
  failNegative,
  failNull,
  failOutOfRange,
  libraryType,
  setNative,
  stateOf,
} from './support';

const BIT_ARRAY = 'System.Collections.BitArray';

class BitArrayState implements EnumerableState {
  version = 0;

  constructor(
    public bits: boolean[],
    readonly elementType: Type
  ) {}

  *enumerate(): Generator<Value> {
    const version = this.version;
    for (let index = 0; index < this.bits.length; index++) {
      if (this.version !== version) throw collectionModified();
      yield this.bits[index];
    }
    if (this.version !== version) throw collectionModified();
  }

  references(): Value[] {
    return [];
  }

  display(): { kind: 'array'; items: [string, Value, Type][] } {
    return { kind: 'array', items: this.bits.map((bit, index) => [String(index), bit, this.elementType]) };
  }
}

const construct: NativeMethod = (call, receiver, [source, value = false]) => {
  if (source === undefined) failNull(call.method.parameters[0].name);
  if (typeof source !== 'number') return initialize(call, receiver, source as Value);
  if (source < 0) failNegative(call, 'length', source);
  call.frame.runtime.allocateSlots(source);
  return setNative(
    receiver,
    new BitArrayState(
      Array.from({ length: source }, () => value as boolean),
      bool(call)
    )
  );
};

/** Takes the bits of a BitArray, a `bool[]`, or the integers of an `int[]` or a `byte[]`, whose lowest bits come first. */
function initialize(call: NativeCall, receiver: Value, source: Value): Value {
  const isBitArray = source instanceof CsObject;
  const values = isBitArray ? bitArrayOf(source).bits : (source as CsArray).values;
  const width = isBitArray ? 1 : bitsPerElement((source as CsArray).type.element);
  // The bits are charged before they are made, since an integer holds up to 32 of them.
  call.frame.runtime.allocateSlots(values.length * width);
  const bits =
    width === 1
      ? [...(values as boolean[])]
      : values.flatMap((value) => Array.from({ length: width }, (_, bit) => (((value as number) >> bit) & 1) === 1));
  return setNative(receiver, new BitArrayState(bits, bool(call)));
}

function bool(call: NativeCall): Type {
  return libraryType(call, 'System.Boolean');
}

function bitsPerElement(element: Type): number {
  const special = specialOf(element);
  if (special === 'bool') return 1;
  if (special === 'byte') return 8;
  if (special === 'int') return 32;
  return fail(
    'System.ArgumentException',
    'Only supported array types for CopyTo on BitArrays are Boolean[], Int32[] and Byte[].',
    'array'
  );
}

const copyTo: NativeMethod = (call, receiver, [array, index]) => {
  if (array === undefined) failNull('array');
  if ((index as number) < 0) failNegative(call, 'index', index as number);
  const { bits } = bitArrayOf(receiver);
  const { type, values } = array as CsArray;
  const width = bitsPerElement(type.element);
  const count = Math.ceil(bits.length / width);
  if (values.length - (index as number) < count)
    fail(
      'System.ArgumentException',
      'Offset and length were out of bounds for the array or count is greater than the number of elements from index to the end of the source collection.'
    );
  chargeElements(call, bits.length);
  for (let element = 0; element < count; element++) {
    let packed = 0;
    for (let bit = 0; bit < width; bit++) if (bits[element * width + bit]) packed |= 1 << bit;
    values[(index as number) + element] = width === 1 ? packed === 1 : packed;
  }
  return;
};

const combined =
  (combine: (left: boolean, right: boolean) => boolean): NativeMethod =>
  (call, receiver, [value]) => {
    if (value === undefined) failNull('value');
    const other = bitArrayOf(value as Value).bits;
    if (other.length !== bitArrayOf(receiver).bits.length)
      fail('System.ArgumentException', 'Array lengths must be the same.');
    return changed(call, receiver, (bits) => bits.map((bit, index) => combine(bit, other[index])));
  };

const shifted =
  (direction: 1 | -1): NativeMethod =>
  (call, receiver, [count]) => {
    if ((count as number) < 0) failNegative(call, 'count', count as number);
    return changed(call, receiver, (bits) =>
      bits.map((_, index) => bits[index - direction * (count as number)] ?? false)
    );
  };

/** Replaces the bits, and returns the BitArray itself, as its operators do. */
function changed(call: NativeCall, receiver: Value, change: (bits: boolean[]) => boolean[]): Value {
  const state = bitArrayOf(receiver);
  chargeElements(call, state.bits.length);
  state.bits = change(state.bits);
  state.version++;
  return receiver;
}

function checkIndex(call: NativeCall, receiver: Value, index: number): void {
  if (index >= 0 && index < bitArrayOf(receiver).bits.length) return;
  failOutOfRange(
    call,
    'index',
    'Index was out of range. Must be non-negative and less than the size of the collection.',
    String(index)
  );
}

function bitArrayOf(receiver: Value): BitArrayState {
  return stateOf<BitArrayState>(receiver);
}

const getBit: NativeMethod = (call, receiver, [index]) => {
  checkIndex(call, receiver, index as number);
  return bitArrayOf(receiver).bits[index as number];
};

const setBit: NativeMethod = (call, receiver, [index, value]) => {
  checkIndex(call, receiver, index as number);
  const state = bitArrayOf(receiver);
  state.bits[index as number] = value as boolean;
  state.version++;
  return;
};

const countBits: NativeMethod = (_call, receiver) => bitArrayOf(receiver).bits.length;

defineNatives({
  [`${BIT_ARRAY}..ctor`]: construct,
  [`${BIT_ARRAY}.get_Count`]: countBits,
  [`${BIT_ARRAY}.get_Length`]: countBits,
  [`${BIT_ARRAY}.set_Length`]: (call, receiver, [value]) => {
    const length = value as number;
    if (length < 0) failNegative(call, 'value', length);
    call.frame.runtime.allocateSlots(Math.max(0, length - bitArrayOf(receiver).bits.length));
    changed(call, receiver, (bits) => Array.from({ length }, (_, index) => bits[index] ?? false));
    return;
  },
  [`${BIT_ARRAY}.get_IsReadOnly`]: () => false,
  [`${BIT_ARRAY}.get_Item`]: getBit,
  [`${BIT_ARRAY}.Get`]: getBit,
  [`${BIT_ARRAY}.set_Item`]: setBit,
  [`${BIT_ARRAY}.Set`]: setBit,
  [`${BIT_ARRAY}.SetAll`]: (call, receiver, [value]) => {
    changed(call, receiver, (bits) => bits.map(() => value as boolean));
    return;
  },
  [`${BIT_ARRAY}.And`]: combined((left, right) => left && right),
  [`${BIT_ARRAY}.Or`]: combined((left, right) => left || right),
  [`${BIT_ARRAY}.Xor`]: combined((left, right) => left !== right),
  [`${BIT_ARRAY}.Not`]: (call, receiver) => changed(call, receiver, (bits) => bits.map((bit) => !bit)),
  [`${BIT_ARRAY}.LeftShift`]: shifted(1),
  [`${BIT_ARRAY}.RightShift`]: shifted(-1),
  [`${BIT_ARRAY}.HasAllSet`]: (_call, receiver) => bitArrayOf(receiver).bits.every(Boolean),
  [`${BIT_ARRAY}.HasAnySet`]: (_call, receiver) => bitArrayOf(receiver).bits.some(Boolean),
  [`${BIT_ARRAY}.CopyTo`]: copyTo,
  [`${BIT_ARRAY}.Clone`]: (call, receiver) => {
    const clone = new CsObject((receiver as CsObject).type, []);
    initialize(call, clone, receiver);
    return clone;
  },
  [`${BIT_ARRAY}.GetEnumerator`]: (call, receiver) =>
    objectEnumerator(call, receiver, function* () {
      const { elementType } = bitArrayOf(receiver);
      for (const bit of bitArrayOf(receiver).enumerate()) yield evaluatorOf(call).box(bit, elementType);
    }),
});
