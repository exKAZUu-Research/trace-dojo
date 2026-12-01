import type { Runtime } from '../runtime';
import { coreTypes } from '../types';
import { DartPackedList, DartRecord, type Value } from '../values';
import { StringParts } from './boundedStringParts';
import { chargeCodecString, conversionRange, readByteList } from './codecBytes';
import { define, intArg, listElement, stringArg } from './nativeSupport';

define('_base64Encode', (runtime, _receiver, [bytes, urlSafe]) => {
  if (runtime.getProperty(bytes, 'isEmpty', undefined) === true) return '';
  return encodeBase64Bytes(runtime, readBase64Bytes(runtime, bytes), urlSafe === true);
});

define('_base64EncodeChunk', (runtime, _receiver, [bytes, start, end, isLast, urlSafe, state]) => {
  const carry = Number(state) & 3;
  const input = readBase64Bytes(runtime, bytes, [start, end]);
  const data = new Uint8Array(carry + input.length);
  const bits = Number(state) >>> 2;
  for (let index = 0; index < carry; index++) data[index] = (bits >>> ((carry - index - 1) * 8)) & 255;
  data.set(input, carry);
  const tail = isLast === true ? 0 : data.length % 3;
  const encodedLength = data.length - tail;
  let nextBits = 0;
  for (let index = encodedLength; index < data.length; index++) nextBits = (nextBits << 8) | data[index];
  const encoded =
    encodedLength === 0 ? undefined : encodeBase64Bytes(runtime, data.subarray(0, encodedLength), urlSafe === true);
  runtime.allocate(4 + (encoded?.length ?? 0));
  return new DartRecord(
    coreTypes.record,
    [BigInt((nextBits << 2) | tail), encoded],
    [],
    runtime.recordShapes.shape(2, undefined)
  );
});

function readBase64Bytes(runtime: Runtime, bytes: Value, range?: readonly [Value, Value]): Uint8Array {
  let hasInvalid = false;
  const data = readByteList(
    runtime,
    bytes,
    'bytes',
    (value) => {
      if (value < 0n || value > 0xffn) hasInvalid = true;
      return Number(value & 0xffn);
    },
    range
  );
  const from = range === undefined ? 0n : (range[0] as bigint);
  if (hasInvalid) invalidBase64Byte(runtime, bytes, from, from + BigInt(data.length));
  return data;
}

function encodeBase64Bytes(runtime: Runtime, data: Uint8Array, urlSafe: boolean): string {
  chargeCodecString(runtime, Math.ceil(data.length / 3) * 4);
  let binary = '';
  for (let start = 0; start < data.length; start += 0x20_00) {
    // oxlint-disable-next-line unicorn/prefer-code-point -- Each byte becomes one code unit for btoa.
    binary += String.fromCharCode(...data.subarray(start, start + 0x20_00));
  }
  const text = btoa(binary);
  return urlSafe ? text.replaceAll('+', '-').replaceAll('/', '_') : text;
}

function invalidBase64Byte(runtime: Runtime, bytes: Value, start: bigint, end: bigint): never {
  let position = start;
  for (; position < end; position++) {
    const value = intArg(runtime, listElement(runtime, bytes, position), 'bytes');
    runtime.spend();
    if (value < 0n || value > 0xffn) break;
  }
  const offending = intArg(runtime, listElement(runtime, bytes, position), 'bytes');
  runtime.throwError('ArgumentError', 'value', [
    bytes,
    `Not a byte value at index ${position}: 0x${offending.toString(16)}`,
  ]);
}

define('_base64Decode', (runtime, _receiver, [source, start, end]) => {
  const input = stringArg(runtime, source, 'source');
  const [from, to] = conversionRange(runtime, BigInt(input.length), start, end);
  const fail = (message: string, offset: number): never =>
    runtime.throwError('FormatException', '', [message, input, BigInt(from + offset)]);
  runtime.spend(1 + (to - from) / 64);
  const encodedLength = validatedBase64Length(input.slice(from, to), fail);
  runtime.allocate(Math.floor((encodedLength * 3) / 4) + 1);
  const binary = atob(
    input
      .slice(from, from + encodedLength)
      .replaceAll('-', '+')
      .replaceAll('_', '/')
  );
  // oxlint-disable-next-line unicorn/prefer-code-point -- atob returns each byte as one code unit.
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new DartPackedList(runtime.links.classNamed('_Uint8List'), bytes);
});

define('_Base64Decoder.decodeChunk', (runtime, _receiver, [source, start, end, output, state]) => {
  const input = stringArg(runtime, source, 'input');
  const from = Number(start);
  const to = Number(end);
  const data = (output as DartPackedList).contents as Uint8Array;
  const fail = (message: string, offset: number): never =>
    runtime.throwError('FormatException', '', [message, input, BigInt(offset)]);
  runtime.spend(1 + Math.ceil((to - from) / 64));
  return BigInt(decodeBase64Chunk(input, from, to, data, Number(state), fail));
});

define('_Base64Decoder._checkPadding', (runtime, _receiver, [source, start, end, state]) => {
  const input = stringArg(runtime, source, 'input');
  const fail = (message: string, offset: number): never =>
    runtime.throwError('FormatException', '', [message, input, BigInt(offset)]);
  return BigInt(-1 - checkBase64Padding(input, Number(start), -1 - Number(state), fail, Number(end)));
});

// code-gauge-allow functionCognitiveComplexity -- The SDK's streaming scan shares its byte and padding state.
// code-gauge-allow functionNcss -- Byte groups and trailing padding use the same count and bits.
function decodeBase64Chunk(
  input: string,
  start: number,
  end: number,
  output: Uint8Array,
  state: number,
  fail: (message: string, offset: number) => never
): number {
  let count = state & 3;
  let bits = state >>> 2;
  let nextByte = 0;
  let firstNonAscii = -1;
  for (let position = start; position < end; position++) {
    // oxlint-disable-next-line unicorn/prefer-code-point -- The SDK reads and reports UTF-16 positions.
    const code = input.charCodeAt(position);
    if (code > 127 && firstNonAscii < 0) firstNonAscii = position;
    const value = BASE64_VALUES[code & 127] as number;
    if (value >= 0) {
      bits = (bits << 6) | value;
      count = (count + 1) & 3;
      if (count === 0) {
        output[nextByte++] = bits >>> 16;
        output[nextByte++] = bits >>> 8;
        output[nextByte++] = bits;
        bits = 0;
      }
      continue;
    }
    if (value !== -1 || count <= 1) fail('Invalid character', position);
    if (firstNonAscii >= 0) break;
    if ((bits & (count === 3 ? 3 : 15)) !== 0) fail('Invalid encoding before padding', position);
    if (count === 3) {
      output[nextByte++] = bits >>> 10;
      output[nextByte] = bits >>> 2;
    } else {
      output[nextByte] = bits >>> 4;
    }
    const expected = (3 - count) * 3 + (input[position] === '%' ? 2 : 0);
    return -1 - checkBase64Padding(input, position + 1, expected, fail, end);
  }
  if (firstNonAscii >= 0) fail('Invalid character', firstNonAscii);
  return (bits << 2) | count;
}

define('_base64Normalize', (runtime, _receiver, [source, start, end]) => {
  const input = stringArg(runtime, source, 'source');
  const [from, to] = conversionRange(runtime, BigInt(input.length), start, end);
  return normalizeBase64(runtime, input, from, to);
});

// code-gauge-allow functionCognitiveComplexity -- Preserve the SDK order of Base64 normalization and validation.
// code-gauge-allow functionNcss -- The selected range and original offsets belong to the same scan.
function normalizeBase64(runtime: Runtime, input: string, start: number, end: number): string {
  const fail = (message: string, offset: number): never =>
    runtime.throwError('FormatException', '', [message, input, BigInt(offset)]);
  runtime.spend(1 + (end - start) / 64);
  const normalized = new StringParts();
  let length = 0;
  let padOffset = end;
  let firstPad = -1;
  let padding = 0;
  for (let i = start; i < end; i++) {
    const offset = i;
    let char = input[i];
    if (char === '%') {
      const hex = input.slice(i + 1, Math.min(i + 3, end));
      if (!/^[\da-f]{2}$/i.test(hex)) fail('Invalid base64 data', offset);
      char = String.fromCodePoint(Number.parseInt(hex, 16));
      i += 2;
    }
    if (char === '=') {
      if (firstPad < 0) {
        padOffset = offset;
        firstPad = length;
      }
      padding++;
      normalized.append(char);
    } else {
      const value = BASE64_VALUES[char.codePointAt(0) ?? 128] ?? -2;
      if (value < 0) fail('Invalid base64 data', offset);
      normalized.append(BASE64_ALPHABET[value]);
    }
    length++;
  }
  if (firstPad >= 0) {
    if (length % 4 !== 0) fail(`Invalid base64 padding, padded length must be multiple of four, is ${length}`, end);
    if (firstPad + padding !== length) fail("Invalid base64 padding, '=' not at the end", padOffset);
    if (padding > 2) fail("Invalid base64 padding, more than two '=' characters", padOffset);
  } else {
    if (length % 4 === 1) fail('Invalid base64 encoding length ', end);
  }
  const addedPadding = firstPad < 0 ? (4 - (length % 4)) % 4 : 0;
  chargeCodecString(runtime, input.length - (end - start) + length + addedPadding);
  return input.slice(0, start) + normalized.text() + '='.repeat(addedPadding) + input.slice(end);
}

/** The inverse of the Base64 alphabets, both the standard and the URL-safe one: -1 for padding, -2 for others. */
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_VALUES: readonly number[] = Array.from({ length: 128 }, (_, code) => {
  const char = String.fromCodePoint(code);
  if (char === '=' || char === '%') return -1;
  if (char === '-' || char === '+') return 62;
  if (char === '_' || char === '/') return 63;
  const index = BASE64_ALPHABET.indexOf(char);
  return index === -1 ? -2 : index;
});

/** The complete valid data before padding, validating even the discarded bits in the last sextet. */
// code-gauge-allow functionCognitiveComplexity -- Validate the final quantum and source-aware padding in one scan.
function validatedBase64Length(input: string, fail: (message: string, offset: number) => never): number {
  let last = 0;
  let count = 0;
  // As the SDK's decodeChunk, a code unit is looked up by its low seven bits, and one beyond ASCII is reported
  // only when no character before the end, or before padding, is invalid by that lookup.
  let firstNonAscii = -1;
  for (let position = 0; position < input.length; position++) {
    // oxlint-disable-next-line unicorn/prefer-code-point -- Base64 reads UTF-16 code units.
    const code = input.charCodeAt(position);
    if (code > 127 && firstNonAscii < 0) firstNonAscii = position;
    const value = BASE64_VALUES[code & 0x7f] as number;
    if (value >= 0) {
      last = value;
      count = (count + 1) & 3;
      continue;
    }
    if (value !== -1 || count <= 1) fail('Invalid character', position);
    if (firstNonAscii >= 0) break;
    if ((last & (count === 3 ? 0x03 : 0x0f)) !== 0) fail('Invalid encoding before padding', position);
    const expected = (3 - count) * 3 + (input[position] === '%' ? 2 : 0);
    const remaining = checkBase64Padding(input, position + 1, expected, fail);
    if (remaining > 0) fail('Missing padding character', input.length);
    return position;
  }
  if (firstNonAscii >= 0) fail('Invalid character', firstNonAscii);
  if (count > 0) fail('Invalid length, must be multiple of four', input.length);
  return input.length;
}

/** Checks the padding after the first `=` or `%3D`, returning how many padding characters are still missing. */
// code-gauge-allow functionNcss -- A transcription of the SDK's _Base64Decoder._checkPadding, case by case.
// code-gauge-allow functionCognitiveComplexity -- A transcription of the SDK's _Base64Decoder._checkPadding, case by case.
function checkBase64Padding(
  input: string,
  start: number,
  expectedPadding: number,
  fail: (message: string, offset: number) => never,
  end = input.length
): number {
  let position = start;
  let expected = expectedPadding;
  if (position === end) return expected;
  while (expected > 0) {
    let char = input[position];
    if (expected === 3) {
      if (char === '=') {
        expected -= 3;
        position++;
        break;
      }
      if (char !== '%') break;
      expected--;
      position++;
      if (position === end) break;
      char = input[position];
    }
    const partial = expected > 3 ? expected - 3 : expected;
    if (partial === 2) {
      if (char !== '3') break;
      position++;
      expected--;
      if (position === end) break;
      char = input[position];
    }
    if (char.toLowerCase() !== 'd') break;
    position++;
    expected--;
    if (position === end) break;
  }
  if (position !== end) fail('Invalid padding character', position);
  return expected;
}
