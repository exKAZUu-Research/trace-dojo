import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { CsArray, CsBox, CsStruct, type Value } from '../values';
import { WHITESPACE } from './nativesString';
import { unixMillisecondsNow } from './nativesTime';
import { fail, failNull, libraryType, newArray, refOf } from './support';

/**
 * Guid, which keeps .NET's fields: `_a` (int), `_b` and `_c` (short), and the bytes `_d` to `_k`. Its 16 bytes are
 * those fields in .NET's little-endian memory order, which `ToByteArray`, `GetHashCode`, and `new Guid(byte[])` use.
 */

const GUID = 'System.Guid';
const BYTE_COUNT = 16;

const FORMAT_SPECIFIERS = 'Format string can be only "D", "d", "N", "n", "P", "p", "B", "b", "X" or "x".';
const UNRECOGNIZED = 'Unrecognized Guid format.';
const INVALID_LENGTH = 'Guid should contain 32 digits with 4 dashes (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx).';
const INVALID_CHAR = 'Guid string should only contain hexadecimal characters.';
const BRACE = 'Expected {0xdddddddd, etc}.';
const HEX_PREFIX = 'Expected 0x prefix.';
const COMMA =
  "Could not find a comma, or the length between the previous token and the comma was zero (i.e., '0x,'etc.).";
const BRACE_AFTER_LAST =
  "Could not find a brace, or the length between the previous token and the brace was zero (i.e., '0x,'etc.).";
const END_BRACE = 'Could not find the ending brace.';
const EXTRA_AT_END = 'Additional non-parsable characters are at the end of the string.';
/** The message of the OverflowException that a too large number of the `X` format throws from `new Guid(string)`. */
const OVERFLOW_UINT32 = 'Value was either too large or too small for a UInt32.';

/** Why a string is not a Guid: a FormatException's message, or an overflow that only `new Guid` reports as one. */
interface Failure {
  message: string;
  isOverflow?: boolean;
}

// ---- Bytes ----

function bytesOf(value: Value): number[] {
  const fields = (value instanceof CsBox ? value.value : value) as CsStruct;
  const [a, b, c, ...rest] = fields.fields as number[];
  return [
    a & 0xff,
    (a >>> 8) & 0xff,
    (a >>> 16) & 0xff,
    (a >>> 24) & 0xff,
    b & 0xff,
    (b >>> 8) & 0xff,
    c & 0xff,
    (c >>> 8) & 0xff,
    ...rest,
  ];
}

/** The fields of 16 bytes in .NET's memory order: `_a`, `_b`, and `_c` as signed numbers, then the eight bytes. */
function fieldsOf(bytes: readonly number[]): number[] {
  const short = (low: number): number => ((bytes[low] | (bytes[low + 1] << 8)) << 16) >> 16;
  return [bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24), short(4), short(6), ...bytes.slice(8)];
}

/** The 16 bytes of the parts that the `D` and `X` formats show: `_a`, `_b`, `_c`, and the eight bytes. */
function bytesFromParts(a: number, b: number, c: number, rest: readonly number[]): number[] {
  return [a, a >>> 8, a >>> 16, a >>> 24, b, b >>> 8, c, c >>> 8, ...rest].map((byte) => byte & 0xff);
}

function guid(call: NativeCall, bytes: readonly number[]): CsStruct {
  return new CsStruct(libraryType(call, GUID), fieldsOf(bytes));
}

function setBytes(receiver: Value, bytes: readonly number[]): Value {
  const fields = (receiver as CsStruct).fields;
  for (const [index, field] of fieldsOf(bytes).entries()) fields[index] = field;
  return undefined;
}

/** The bytes of a byte array, which .NET requires to be of an exact length. */
function arrayBytes(array: Value, length: number, paramName: string): number[] {
  if (!(array instanceof CsArray)) failNull(paramName);
  if (array.values.length !== length)
    fail('System.ArgumentException', `Byte array for Guid must be exactly ${length} bytes long.`, paramName);
  return array.values as number[];
}

/** The unsigned values that .NET's `CompareTo` compares in order: `_a`, `_b`, `_c`, and then each byte. */
function orderKeys(bytes: number[]): number[] {
  return [
    (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0,
    bytes[4] | (bytes[5] << 8),
    bytes[6] | (bytes[7] << 8),
    ...bytes.slice(8),
  ];
}

function compareGuids(left: Value, right: Value): number {
  const x = orderKeys(bytesOf(left));
  const y = orderKeys(bytesOf(right));
  for (let index = 0; index < x.length; index++) if (x[index] !== y[index]) return x[index] < y[index] ? -1 : 1;
  return 0;
}

function isGuid(value: Value): boolean {
  const inner = value instanceof CsBox ? value.value : value;
  return inner instanceof CsStruct && inner.type.symbol.fullName === GUID;
}

// ---- Formatting ----

function hex(value: number, digits: number): string {
  return (value >>> 0).toString(16).padStart(digits, '0');
}

/**
 * The text of a Guid in one of .NET's formats, which an empty or missing format writes as `D`, as `ToString(format)`
 * and an interpolation hole or composite format item write it.
 */
export function formatGuid(value: Value, format: string | undefined): string {
  const bytes = bytesOf(value);
  const [a, b, c] = fieldsOf(bytes);
  const rest = bytes.slice(8);
  const dashed = `${hex(a, 8)}-${hex(b & 0xff_ff, 4)}-${hex(c & 0xff_ff, 4)}-${rest
    .slice(0, 2)
    .map((byte) => hex(byte, 2))
    .join('')}-${rest
    .slice(2)
    .map((byte) => hex(byte, 2))
    .join('')}`;
  switch (format === undefined || format === '' ? 'd' : format.length === 1 ? format.toLowerCase() : '') {
    case 'd': {
      return dashed;
    }
    case 'n': {
      return dashed.replaceAll('-', '');
    }
    case 'b': {
      return `{${dashed}}`;
    }
    case 'p': {
      return `(${dashed})`;
    }
    case 'x': {
      const bytesText = rest.map((byte) => `0x${hex(byte, 2)}`).join(',');
      return `{0x${hex(a, 8)},0x${hex(b & 0xff_ff, 4)},0x${hex(c & 0xff_ff, 4)},{${bytesText}}}`;
    }
    default: {
      return fail('System.FormatException', FORMAT_SPECIFIERS);
    }
  }
}

// ---- Parsing ----

const HEX_DIGITS = /^[\dA-Fa-f]*$/;
const ALL_WHITESPACE = new RegExp(WHITESPACE.source, 'gu');

/** .NET's `char.IsWhiteSpace` trimmed from both ends, as `Guid.Parse` trims its input. */
function trimmed(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && WHITESPACE.test(text[start])) start++;
  while (end > start && WHITESPACE.test(text[end - 1])) end--;
  return text.slice(start, end);
}

/**
 * The value of a hex number that may start with `+` and then `0x`, as .NET's `Guid.TryParseHex` reads a part of the
 * `X` format and the old forms of the `D` format; undefined for another character, and `overflow` past 8 digits.
 */
function parseHex(text: string): { value: number; isOverflow: boolean } | undefined {
  let digits = text.startsWith('+') ? text.slice(1) : text;
  if (/^0[Xx]/.test(digits)) digits = digits.slice(2);
  if (!HEX_DIGITS.test(digits)) return undefined;
  const significant = digits.replace(/^0+/, '');
  return {
    value: significant === '' ? 0 : Number.parseInt(significant.slice(-8), 16),
    isOverflow: significant.length > 8,
  };
}

function plainHex(text: string): number | undefined {
  return text.length > 0 && HEX_DIGITS.test(text) ? Number.parseInt(text, 16) : undefined;
}

/** The bytes of `dddddddd-dddd-dddd-dddd-dddddddddddd`, with .NET's old forms that start a part with `+` or `0x`. */
function parseDashed(text: string): number[] | Failure {
  if (text.length !== 36 || [8, 13, 18, 23].some((index) => text[index] !== '-')) return { message: INVALID_LENGTH };
  const parts = [text.slice(0, 8), text.slice(9, 13), text.slice(14, 18), text.slice(19, 23), text.slice(24, 28)];
  const last = plainHex(text.slice(28));
  const strict = parts.map((part) => plainHex(part));
  // The `+` and `0x` forms are .NET's compatibility with old versions, which it tries only when a part has them.
  const values = strict.every((value) => value !== undefined) ? strict : /[+Xx]/.test(text) ? parts.map(oldPart) : [];
  if (last === undefined || values.length !== 5 || values.some((value) => value === undefined))
    return { message: INVALID_CHAR };
  const [a, b, c, de, fg] = values as number[];
  return bytesFromParts(a, b, c, [de >>> 8, de, fg >>> 8, fg, last >>> 24, last >>> 16, last >>> 8, last]);
}

function oldPart(part: string): number | undefined {
  return parseHex(part)?.value;
}

function parseDigits(text: string): number[] | Failure {
  if (text.length !== 32) return { message: INVALID_LENGTH };
  if (!HEX_DIGITS.test(text)) return { message: INVALID_CHAR };
  return parseDashed(
    `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`
  );
}

function parseEnclosed(text: string, open: string, close: string): number[] | Failure {
  if (text.length !== 38 || text[0] !== open || text[37] !== close) return { message: INVALID_LENGTH };
  return parseDashed(text.slice(1, 37));
}

/** One number of the `X` format, from `start` up to the character that ends it, and the index of that character. */
function hexNumber(
  text: string,
  start: number,
  end: string,
  missing: string
): { value: number; next: number } | Failure {
  if (!(text[start] === '0' && (text[start + 1] === 'x' || text[start + 1] === 'X'))) return { message: HEX_PREFIX };
  const from = start + 2;
  const length = text.slice(from).indexOf(end);
  if (length <= 0) return { message: missing };
  const parsed = parseHex(text.slice(from, from + length));
  if (!parsed) return { message: INVALID_CHAR };
  if (parsed.isOverflow) return { message: OVERFLOW_UINT32, isOverflow: true };
  return { value: parsed.value, next: from + length };
}

/** The bytes of `{0xdddddddd,0xdddd,0xdddd,{0xdd,…}}`, in which .NET ignores all whitespace, as its `TryParseExactX` does. */
// code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the .NET rule that the function applies.
function parseHexParts(source: string): number[] | Failure {
  const text = source.replaceAll(ALL_WHITESPACE, '');
  if (text[0] !== '{') return { message: BRACE };
  const values: number[] = [];
  let index = 1;
  for (let part = 0; part < 11; part++) {
    if (part === 3) {
      if (text[index] !== '{') return { message: BRACE };
      index++;
    }
    const number = hexNumber(text, index, part === 10 ? '}' : ',', part === 10 ? BRACE_AFTER_LAST : COMMA);
    if ('message' in number) return number;
    // .NET reads each byte as a number and rejects one past a byte as an unrecognized string.
    if (part >= 3 && number.value > 0xff) return { message: UNRECOGNIZED };
    values.push(number.value);
    index = number.next + 1;
  }
  if (text[index] !== '}') return { message: END_BRACE };
  if (index !== text.length - 1) return { message: EXTRA_AT_END };
  const [a, b, c, ...rest] = values;
  return bytesFromParts(a, b, c, rest);
}

/** The bytes of a Guid in any of .NET's formats, chosen as `Guid.Parse` chooses by the first character and dashes. */
function parseAny(input: string): number[] | Failure {
  const text = trimmed(input);
  if (text.length < 32) return { message: UNRECOGNIZED };
  const hasDashes = text.includes('-');
  if (text[0] === '(') return parseEnclosed(text, '(', ')');
  if (text[0] === '{') return hasDashes ? parseEnclosed(text, '{', '}') : parseHexParts(text);
  return hasDashes ? parseDashed(text) : parseDigits(text);
}

const EXACT_PARSERS: Record<string, (text: string) => number[] | Failure> = {
  d: parseDashed,
  n: parseDigits,
  b: (text) => parseEnclosed(text, '{', '}'),
  p: (text) => parseEnclosed(text, '(', ')'),
  x: parseHexParts,
};

function exactParser(format: string): ((text: string) => number[] | Failure) | undefined {
  return format.length === 1 ? EXACT_PARSERS[format.toLowerCase()] : undefined;
}

/** A parsed Guid's bytes, or the exception .NET throws: an overflow only from `new Guid`, else a FormatException. */
function parsedOrThrow(result: number[] | Failure, reportsOverflow: boolean): number[] {
  if (Array.isArray(result)) return result;
  if (result.isOverflow && reportsOverflow) fail('System.OverflowException', result.message);
  return fail('System.FormatException', result.isOverflow ? UNRECOGNIZED : result.message);
}

function tryResult(call: NativeCall, out: Value, result: number[] | Failure | undefined): boolean {
  const isParsed = Array.isArray(result);
  refOf(out).set(guid(call, isParsed ? result : Array.from({ length: BYTE_COUNT }, () => 0)));
  return isParsed;
}

// ---- Natives ----

/** A version 4 Guid of random bytes, as .NET's `NewGuid` makes. */
function newGuidBytes(): number[] {
  const bytes = Array.from({ length: BYTE_COUNT }, () => Math.floor(Math.random() * 256));
  bytes[7] = (bytes[7] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytes;
}

/** A version 7 Guid, whose first 48 bits are the milliseconds since 1970 in big-endian order, as .NET's makes it. */
function version7Bytes(milliseconds: number): number[] {
  const bytes = newGuidBytes();
  const [c, ...rest] = fieldsOf(bytes).slice(2);
  const high = Math.floor(milliseconds / 0x1_00_00);
  return bytesFromParts(high, milliseconds & 0xff_ff, (c & 0x0f_ff) | 0x70_00, rest);
}

const byteArray = (call: NativeCall, bytes: number[]): Value => newArray(call, libraryType(call, 'System.Byte'), bytes);

const fromParts: NativeMethod = (_call, receiver, args) => {
  const [a, b, c, ...rest] = args as number[];
  return setBytes(receiver, bytesFromParts(a, b, c, rest));
};

const compareOperators: [string, (order: number) => boolean][] = [
  ['op_Equality', (order) => order === 0],
  ['op_Inequality', (order) => order !== 0],
  ['op_LessThan', (order) => order < 0],
  ['op_LessThanOrEqual', (order) => order <= 0],
  ['op_GreaterThan', (order) => order > 0],
  ['op_GreaterThanOrEqual', (order) => order >= 0],
];

defineNatives({
  [`${GUID}..ctor(byte[])`]: (_call, receiver, [array]) =>
    setBytes(receiver, arrayBytes(array as Value, BYTE_COUNT, 'b')),
  [`${GUID}..ctor(string)`]: (_call, receiver, [text]) => {
    if (text === undefined) failNull('g');
    return setBytes(receiver, parsedOrThrow(parseAny(text as string), true));
  },
  [`${GUID}..ctor(int, short, short, byte[])`]: (_call, receiver, [a, b, c, array]) =>
    setBytes(receiver, bytesFromParts(a as number, b as number, c as number, arrayBytes(array as Value, 8, 'd'))),
  [`${GUID}..ctor(int, short, short, byte, byte, byte, byte, byte, byte, byte, byte)`]: fromParts,
  [`${GUID}..ctor(uint, ushort, ushort, byte, byte, byte, byte, byte, byte, byte, byte)`]: fromParts,
  [`${GUID}.get_AllBitsSet`]: (call) =>
    guid(
      call,
      Array.from({ length: BYTE_COUNT }, () => 0xff)
    ),
  [`${GUID}.NewGuid`]: (call) => guid(call, newGuidBytes()),
  [`${GUID}.CreateVersion7`]: (call) => guid(call, version7Bytes(unixMillisecondsNow(call))),
  [`${GUID}.get_Version`]: (_call, receiver) => bytesOf(receiver)[7] >>> 4,
  [`${GUID}.get_Variant`]: (_call, receiver) => bytesOf(receiver)[8] >>> 4,
  [`${GUID}.Parse`]: (call, _receiver, [text]) => {
    if (text === undefined) failNull(call.method.parameters[0].name);
    return guid(call, parsedOrThrow(parseAny(text as string), false));
  },
  [`${GUID}.ParseExact`]: (call, _receiver, [text, format]) => {
    if (text === undefined) failNull('input');
    if (format === undefined) failNull('format');
    const parse = exactParser(format as string);
    if (!parse) fail('System.FormatException', FORMAT_SPECIFIERS);
    return guid(call, parsedOrThrow(parse(trimmed(text as string)), false));
  },
  [`${GUID}.TryParse`]: (call, _receiver, args) => {
    const text = args[0] as string | undefined;
    return tryResult(call, args.at(-1) as Value, text === undefined ? undefined : parseAny(text));
  },
  [`${GUID}.TryParseExact`]: (call, _receiver, [text, format, out]) => {
    const parse = typeof format === 'string' ? exactParser(format) : undefined;
    const result = typeof text === 'string' && parse ? parse(trimmed(text)) : undefined;
    return tryResult(call, out as Value, result);
  },
  [`${GUID}.ToByteArray()`]: (call, receiver) => byteArray(call, bytesOf(receiver)),
  [`${GUID}.ToByteArray(bool)`]: (call, receiver, [bigEndian]) => {
    const bytes = bytesOf(receiver);
    if (!bigEndian) return byteArray(call, bytes);
    return byteArray(call, [
      ...bytes.slice(0, 4).toReversed(),
      bytes[5],
      bytes[4],
      bytes[7],
      bytes[6],
      ...bytes.slice(8),
    ]);
  },
  [`${GUID}.CompareTo`]: (_call, receiver, [other]) => {
    if (other === undefined) return 1;
    if (!isGuid(other as Value)) fail('System.ArgumentException', 'Object must be of type GUID.', 'value');
    return compareGuids(receiver, other as Value);
  },
  [`${GUID}.Equals`]: (_call, receiver, [other]) =>
    isGuid(other as Value) && compareGuids(receiver, other as Value) === 0,
  [`${GUID}.GetHashCode`]: (_call, receiver) => {
    const bytes = bytesOf(receiver);
    let hash = 0;
    for (let index = 0; index < BYTE_COUNT; index += 4)
      hash ^= bytes[index] | (bytes[index + 1] << 8) | (bytes[index + 2] << 16) | (bytes[index + 3] << 24);
    return hash;
  },
  [`${GUID}.ToString`]: (_call, receiver, [format]) => formatGuid(receiver, format as string | undefined),
  ...Object.fromEntries(
    compareOperators.map(([name, test]) => [
      `${GUID}.${name}`,
      ((_call, _receiver, [a, b]) => test(compareGuids(a as Value, b as Value))) as NativeMethod,
    ])
  ),
});
