import { LIMITS } from '../../interpreter/limits';
import type { Runtime } from '../runtime';
import type { Value } from '../values';
import { intArg, listElement, listLength } from './nativeSupport';

export function readByteList(
  runtime: Runtime,
  list: Value,
  parameter: string,
  convert: (value: bigint) => number,
  range?: readonly [Value, Value]
): Uint8Array {
  const length = listLength(runtime, list);
  if (length < 0n) runtime.throwError('RangeError', 'range', [length, 0n, undefined, 'length']);
  const [start, end] = range ? conversionRange(runtime, length, ...range) : [0, Number(length)];
  runtime.spend(1 + end - start);
  const bytes = new Uint8Array(end - start);
  for (let position = 0; position < bytes.length; position++) {
    bytes[position] = convert(intArg(runtime, listElement(runtime, list, BigInt(start + position)), parameter));
  }
  return bytes;
}

export function conversionRange(runtime: Runtime, length: bigint, start: Value, end: Value): [number, number] {
  const from = intArg(runtime, start, 'start');
  const to = end === undefined ? length : intArg(runtime, end, 'end');
  if (from < 0n || from > length) runtime.throwError('RangeError', 'range', [from, 0n, length, 'start']);
  if (to < from || to > length) runtime.throwError('RangeError', 'range', [to, from, length, 'end']);
  return [Number(from), Number(to)];
}

export function chargeCodecString(runtime: Runtime, length: number): void {
  if (length > LIMITS.maxStringLength) runtime.throwError('OutOfMemoryError', '', []);
  runtime.spendString(length);
}
