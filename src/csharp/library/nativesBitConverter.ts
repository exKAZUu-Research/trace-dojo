import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { specialOf } from '../types';
import { CsArray, type Value } from '../values';
import { fail, failNegative, failNull, libraryType, newArray } from './support';

/**
 * BitConverter, which reads and writes the bytes of numbers in the little-endian order of the machines .NET runs on, as
 * a DataView does when told to.
 */

const BIT_CONVERTER = 'System.BitConverter';
const INDEX_OUT_OF_RANGE = 'Index was out of range. Must be non-negative and less than the size of the collection.';
const TOO_SHORT =
  'The array starting from the specified index is not long enough to read a value of the specified type.';

/** How a type's value goes into and comes out of a DataView, and its size in bytes. */
interface Layout {
  size: number;
  write: (view: DataView, value: Value) => void;
  read: (view: DataView) => Value;
}

const LAYOUTS: Readonly<Record<string, Layout>> = {
  bool: { size: 1, write: (view, value) => view.setUint8(0, value ? 1 : 0), read: (view) => view.getUint8(0) !== 0 },
  char: {
    size: 2,
    write: (view, value) => view.setUint16(0, value as number, true),
    read: (view) => view.getUint16(0, true),
  },
  short: {
    size: 2,
    write: (view, value) => view.setInt16(0, value as number, true),
    read: (view) => view.getInt16(0, true),
  },
  ushort: {
    size: 2,
    write: (view, value) => view.setUint16(0, value as number, true),
    read: (view) => view.getUint16(0, true),
  },
  int: {
    size: 4,
    write: (view, value) => view.setInt32(0, value as number, true),
    read: (view) => view.getInt32(0, true),
  },
  uint: {
    size: 4,
    write: (view, value) => view.setUint32(0, value as number, true),
    read: (view) => view.getUint32(0, true),
  },
  long: {
    size: 8,
    write: (view, value) => view.setBigInt64(0, value as bigint, true),
    read: (view) => view.getBigInt64(0, true),
  },
  ulong: {
    size: 8,
    write: (view, value) => view.setBigUint64(0, value as bigint, true),
    read: (view) => view.getBigUint64(0, true),
  },
  float: {
    size: 4,
    write: (view, value) => view.setFloat32(0, value as number, true),
    read: (view) => view.getFloat32(0, true),
  },
  double: {
    size: 8,
    write: (view, value) => view.setFloat64(0, value as number, true),
    read: (view) => view.getFloat64(0, true),
  },
};

/**
 * The bits of .NET's `double.NaN` and `float.NaN`, which keep their sign bit set; JavaScript has one NaN, which writes
 * without it.
 */
const NAN_BITS: Readonly<Record<number, bigint | number>> = { 8: 0xff_f8_00_00_00_00_00_00n, 4: 0xff_c0_00_00 };

function bytesOf(layout: Layout, value: Value): number[] {
  const view = new DataView(new ArrayBuffer(layout.size));
  if (typeof value === 'number' && Number.isNaN(value) && layout.size >= 4) {
    if (layout.size === 8) view.setBigUint64(0, NAN_BITS[8] as bigint, true);
    else view.setUint32(0, NAN_BITS[4] as number, true);
  } else layout.write(view, value);
  return [...new Uint8Array(view.buffer)];
}

function valueOf(layout: Layout, bytes: readonly number[]): Value {
  return layout.read(new DataView(Uint8Array.from(bytes).buffer));
}

function byteArray(call: NativeCall, bytes: number[]): Value {
  return newArray(call, libraryType(call, 'System.Byte'), bytes);
}

/** The bytes of an array that a `ToX(value, startIndex)` reads, with .NET's checks in its order. */
function readBytes(array: Value, startIndex: number, size: number): number[] {
  if (!(array instanceof CsArray)) failNull('value');
  const values = array.values as number[];
  if (startIndex < 0 || startIndex >= values.length)
    fail('System.ArgumentOutOfRangeException', INDEX_OUT_OF_RANGE, 'startIndex');
  if (startIndex > values.length - size) fail('System.ArgumentException', TOO_SHORT, 'value');
  return values.slice(startIndex, startIndex + size);
}

/** `ToString(value, startIndex, length)`: the bytes in hexadecimal between dashes, with .NET's checks in its order. */
function hexText(call: NativeCall, array: Value, startIndex: number | undefined, length: number | undefined): string {
  if (!(array instanceof CsArray)) failNull('value');
  const values = array.values as number[];
  const start = startIndex ?? 0;
  const count = length ?? values.length - start;
  if (start < 0 || (start >= values.length && start > 0))
    fail('System.ArgumentOutOfRangeException', INDEX_OUT_OF_RANGE, 'startIndex');
  if (count < 0) failNegative(call, 'length', count);
  if (start > values.length - count) fail('System.ArgumentException', TOO_SHORT, 'value');
  return values
    .slice(start, start + count)
    .map((byte) => byte.toString(16).toUpperCase().padStart(2, '0'))
    .join('-');
}

/** A conversion between two types' bits, as `DoubleToInt64Bits` and the like reinterpret them. */
const reinterpret =
  (from: string, to: string): NativeMethod =>
  (_call, _receiver, [value]) =>
    valueOf(LAYOUTS[to], bytesOf(LAYOUTS[from], value as Value));

const READERS: Readonly<Record<string, string>> = {
  ToBoolean: 'bool',
  ToChar: 'char',
  ToDouble: 'double',
  ToInt16: 'short',
  ToInt32: 'int',
  ToInt64: 'long',
  ToSingle: 'float',
  ToUInt16: 'ushort',
  ToUInt32: 'uint',
  ToUInt64: 'ulong',
};

defineNatives({
  [`${BIT_CONVERTER}.GetBytes`]: (call, _receiver, [value]) => {
    const special = specialOf(call.method.parameters[0].type) as string;
    return byteArray(call, bytesOf(LAYOUTS[special], value as Value));
  },
  ...Object.fromEntries(
    Object.entries(READERS).map(([name, type]) => [
      `${BIT_CONVERTER}.${name}`,
      ((_call, _receiver, [array, startIndex]) => {
        const layout = LAYOUTS[type];
        return valueOf(layout, readBytes(array as Value, startIndex as number, layout.size));
      }) as NativeMethod,
    ])
  ),
  [`${BIT_CONVERTER}.ToString`]: (call, _receiver, [array, startIndex, length]) =>
    hexText(call, array as Value, startIndex as number | undefined, length as number | undefined),
  [`${BIT_CONVERTER}.DoubleToInt64Bits`]: reinterpret('double', 'long'),
  [`${BIT_CONVERTER}.Int64BitsToDouble`]: reinterpret('long', 'double'),
  [`${BIT_CONVERTER}.DoubleToUInt64Bits`]: reinterpret('double', 'ulong'),
  [`${BIT_CONVERTER}.UInt64BitsToDouble`]: reinterpret('ulong', 'double'),
  [`${BIT_CONVERTER}.SingleToInt32Bits`]: reinterpret('float', 'int'),
  [`${BIT_CONVERTER}.Int32BitsToSingle`]: reinterpret('int', 'float'),
  [`${BIT_CONVERTER}.SingleToUInt32Bits`]: reinterpret('float', 'uint'),
  [`${BIT_CONVERTER}.UInt32BitsToSingle`]: reinterpret('uint', 'float'),
});
