import { defineNatives, type NativeCall } from '../natives';
import { unboxed } from '../objects';
import type { NamedType } from '../types';
import { type CsArray, CsStruct, freshString, type Value } from '../values';
import { fail, failNull, libraryType, newArray, typeArgument } from './support';

const INDEX = 'System.Index';
const RANGE = 'System.Range';

/** The value of `System.Index` for `^0`: as .NET does, an index from the end is kept as `-n - 1`. */
const END = -1;

/** An index as an offset: a `System.Index` placed by the length of what it indexes, any other as it is. */
export function placedIndex(index: Value, length: number): Value {
  if (!(index instanceof CsStruct)) return index;
  const value = rawIndex(index);
  // `a[^n]` with a negative n, which `Index` does not allow, is past the end.
  return value < 0 || index.native === UNCHECKED ? value + 1 + length : value;
}

/** Marks an `Index` from the end that `a[^n]` made without checking n. */
const UNCHECKED = Symbol('unchecked');

function rawIndex(index: Value): number {
  return (index as CsStruct).fields[0] as number;
}

function newIndex(call: NativeCall, value: number): CsStruct {
  return new CsStruct(libraryType(call, INDEX), [value]);
}

function checkedIndex(value: Value, isFromEnd: boolean): number {
  const offset = value as number;
  if (offset < 0) fail('System.ArgumentOutOfRangeException', 'Non-negative number required.', 'value');
  return isFromEnd ? -offset - 1 : offset;
}

function newRange(call: NativeCall, start: Value, end: Value): CsStruct {
  return new CsStruct(libraryType(call, RANGE), [start, end]);
}

function offsetAndLength(range: Value, length: number): [number, number] {
  const [start, end] = (range as CsStruct).fields.map((index) => placedIndex(index, length) as number);
  if (start > end || end > length || start < 0)
    fail('System.ArgumentOutOfRangeException', 'Specified argument was out of the range of valid values.', 'length');
  return [start, end - start];
}

function indexText(index: Value): string {
  const value = rawIndex(index);
  return value < 0 ? `^${-value - 1}` : String(value);
}

function rangeText(range: CsStruct): string {
  return range.fields.map((index) => indexText(index)).join('..');
}

/** The text of an `Index` or a `Range`, which a trace shows it as, or undefined for another struct. */
export function placeText(value: CsStruct): string | undefined {
  const { fullName } = value.type.symbol;
  return fullName === INDEX ? indexText(value) : fullName === RANGE ? rangeText(value) : undefined;
}

function sameRange(a: Value, b: Value): boolean {
  const ends = (b as CsStruct).fields;
  return (a as CsStruct).fields.every((index, position) => rawIndex(index) === rawIndex(ends[position]));
}

/** The struct in an argument of `Equals`, which `Equals(object)` takes boxed, or undefined for one of another type. */
function structOf(argument: unknown, fullName: string): CsStruct | undefined {
  const value = unboxed(argument as Value);
  return value instanceof CsStruct && value.type.symbol.fullName === fullName ? value : undefined;
}

defineNatives({
  [`${INDEX}..ctor`]: (_call, receiver, [value, fromEnd]) => {
    (receiver as CsStruct).fields[0] = checkedIndex(value as Value, fromEnd as boolean);
    return;
  },
  [`${INDEX}.get_Start`]: (call) => newIndex(call, 0),
  [`${INDEX}.get_End`]: (call) => newIndex(call, END),
  [`${INDEX}.get_Value`]: (_call, receiver) => {
    const value = rawIndex(receiver);
    return value < 0 ? -value - 1 : value;
  },
  [`${INDEX}.get_IsFromEnd`]: (_call, receiver) => rawIndex(receiver) < 0,
  [`${INDEX}.GetOffset`]: (_call, receiver, [length]) => placedIndex(receiver, length as number),
  [`${INDEX}.FromStart`]: (call, _receiver, [value]) => newIndex(call, checkedIndex(value as Value, false)),
  [`${INDEX}.op_Implicit`]: (call, _receiver, [value]) => newIndex(call, checkedIndex(value as Value, false)),
  [`${INDEX}.FromEnd`]: (call, _receiver, [value]) => newIndex(call, checkedIndex(value as Value, true)),
  [`${INDEX}.FromEndUnchecked`]: (call, _receiver, [value]) => {
    const index = newIndex(call, -(value as number) - 1);
    index.native = UNCHECKED;
    return index;
  },
  [`${INDEX}.Equals`]: (_call, receiver, [other]) => {
    const index = structOf(other, INDEX);
    return index !== undefined && rawIndex(index) === rawIndex(receiver);
  },
  [`${INDEX}.GetHashCode`]: (_call, receiver) => rawIndex(receiver),
  [`${INDEX}.ToString`]: (_call, receiver) => freshString(indexText(receiver)),

  [`${RANGE}..ctor`]: (_call, receiver, [start, end]) => {
    (receiver as CsStruct).fields.splice(0, 2, start as Value, end as Value);
    return;
  },
  [`${RANGE}.get_All`]: (call) => newRange(call, newIndex(call, 0), newIndex(call, END)),
  [`${RANGE}.CreateAll`]: (call) => newRange(call, newIndex(call, 0), newIndex(call, END)),
  [`${RANGE}.Create`]: (call, _receiver, [start, end]) => newRange(call, start as Value, end as Value),
  [`${RANGE}.StartAt`]: (call, _receiver, [start]) => newRange(call, start as Value, newIndex(call, END)),
  [`${RANGE}.EndAt`]: (call, _receiver, [end]) => newRange(call, newIndex(call, 0), end as Value),
  [`${RANGE}.get_Start`]: (_call, receiver) => (receiver as CsStruct).fields[0],
  [`${RANGE}.get_End`]: (_call, receiver) => (receiver as CsStruct).fields[1],
  [`${RANGE}.GetOffsetAndLength`]: (call, receiver, [length]) =>
    new CsStruct(call.method.returnType as NamedType, offsetAndLength(receiver, length as number)),
  [`${RANGE}.Equals`]: (_call, receiver, [other]) => {
    const range = structOf(other, RANGE);
    return range !== undefined && sameRange(receiver, range);
  },
  [`${RANGE}.ToString`]: (_call, receiver) => freshString(rangeText(receiver as CsStruct)),
  [`${RANGE}.SliceArray`]: (call, _receiver, [array, range]) => {
    if (array === undefined) failNull('array');
    const { values } = array as CsArray;
    const [start, length] = offsetAndLength(range as Value, values.length);
    return newArray(call, typeArgument(call), values.slice(start, start + length));
  },
});
