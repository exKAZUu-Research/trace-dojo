// oxlint-disable unicorn/prefer-code-point -- C# characters are UTF-16 code units, which code points would merge.
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { type CsArray, CsObject, freshString, stringText, type Value } from '../values';
import { viewOf } from './nativesSpan';
import {
  chargeElements,
  fail,
  failGreater,
  failNegative,
  failNull,
  libraryType,
  newArray,
  refOf,
  stringOfUnits,
  unsupportedCall,
} from './support';

const ENCODING = 'System.Text.Encoding';

/** What an `Encoding` does between text and bytes, replacing what either side cannot hold as .NET's fallbacks do. */
interface Codec {
  /** The .NET class of the encoding, which its `ToString()` gives. */
  className: string;
  encode: (text: string) => number[];
  decode: (bytes: Uint8Array) => string;
}

const UTF8: Codec = {
  className: 'System.Text.UTF8Encoding+UTF8EncodingSealed',
  encode: (text) => [...new TextEncoder().encode(text)],
  decode: (bytes) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes),
};

const CODECS: Record<string, Codec> = {
  UTF8,
  ASCII: {
    className: 'System.Text.ASCIIEncoding+ASCIIEncodingSealed',
    encode: (text) => unitsOf(text).map((unit) => (unit < 128 ? unit : 63)),
    decode: (bytes) => stringOfUnits(Array.from(bytes, (byte) => (byte < 128 ? byte : 63))),
  },
  Unicode: {
    className: 'System.Text.UnicodeEncoding',
    encode: (text) => unitsOf(text).flatMap((unit) => [unit & 255, unit >> 8]),
    decode: (bytes) => new TextDecoder('utf-16le', { ignoreBOM: true }).decode(bytes),
  },
  BigEndianUnicode: {
    className: 'System.Text.UnicodeEncoding',
    encode: (text) => unitsOf(text).flatMap((unit) => [unit >> 8, unit & 255]),
    decode: (bytes) => new TextDecoder('utf-16be', { ignoreBOM: true }).decode(bytes),
  },
};

function unitsOf(text: string): number[] {
  const wellFormed = text.toWellFormed();
  return Array.from({ length: wellFormed.length }, (_unused, index) => wellFormed.charCodeAt(index));
}

/** The run's one object of each encoding, which every read of its property gives. */
const encodings = new WeakMap<object, Map<string, CsObject>>();

function encodingNamed(call: NativeCall, name: string): CsObject {
  const { runtime } = call.frame;
  const made = encodings.get(runtime) ?? new Map<string, CsObject>();
  encodings.set(runtime, made);
  let encoding = made.get(name);
  if (!encoding) {
    encoding = new CsObject(libraryType(call, ENCODING), []);
    encoding.native = CODECS[name] ?? UTF8;
    made.set(name, encoding);
  }
  return encoding;
}

export function utf8Encoding(call: NativeCall): CsObject {
  // oxlint-disable-next-line unicorn/text-encoding-identifier-case -- It is the name of .NET's property.
  return encodingNamed(call, 'UTF8');
}

/** Rejects an encoding other than UTF-8 for the files and the console, whose text this grader keeps as UTF-8. */
export function requireUtf8(call: NativeCall, encoding: Value): void {
  if (encoding !== undefined && codecOf(encoding) !== UTF8)
    unsupportedCall(call, 'ファイルとコンソールの UTF-8 以外のエンコーディング');
}

function codecOf(encoding: Value): Codec {
  return (encoding as CsObject).native as Codec;
}

function encoded(call: NativeCall, encoding: Value, text: string): number[] {
  chargeElements(call, text.length);
  return codecOf(encoding).encode(text);
}

function decoded(call: NativeCall, encoding: Value, bytes: readonly Value[]): Value {
  chargeElements(call, bytes.length);
  return freshString(codecOf(encoding).decode(Uint8Array.from(bytes as number[])));
}

function textArgument(value: Value, paramName: string): string {
  if (value === undefined) failNull(paramName);
  return stringText(value as string);
}

function byteArray(call: NativeCall, bytes: number[]): CsArray {
  return newArray(call, libraryType(call, 'System.Byte'), bytes);
}

function bytesOf(array: Value, paramName: string): Value[] {
  if (array === undefined) failNull(paramName);
  return (array as CsArray).values;
}

defineNatives({
  ...Object.fromEntries(
    Object.keys(CODECS).map((name) => [
      `${ENCODING}.get_${name}`,
      ((call) => encodingNamed(call, name)) satisfies NativeMethod as NativeMethod,
    ])
  ),
  [`${ENCODING}.GetByteCount(char[])`]: (call, receiver, [chars]) =>
    encoded(call, receiver, stringOfUnits(bytesOf(chars as Value, 'chars') as number[])).length,
  [`${ENCODING}.GetByteCount(string)`]: (call, receiver, [text]) =>
    encoded(call, receiver, textArgument(text as Value, 'chars')).length,
  [`${ENCODING}.GetBytes(string)`]: (call, receiver, [text]) =>
    byteArray(call, encoded(call, receiver, textArgument(text as Value, 's'))),
  [`${ENCODING}.GetBytes(char[])`]: (call, receiver, [chars]) =>
    byteArray(call, encoded(call, receiver, stringOfUnits(bytesOf(chars as Value, 'chars') as number[]))),
  [`${ENCODING}.GetString(byte[])`]: (call, receiver, [bytes]) =>
    decoded(call, receiver, bytesOf(bytes as Value, 'bytes')),
  [`${ENCODING}.GetString(byte[], int, int)`]: (call, receiver, [bytes, index, count]) => {
    const values = bytesOf(bytes as Value, 'bytes');
    const [start, length] = [index as number, count as number];
    if (start < 0) failNegative(call, 'index', start);
    if (length < 0) failNegative(call, 'count', length);
    if (start + length > values.length)
      fail(
        'System.ArgumentOutOfRangeException',
        'Index and count must refer to a location within the buffer.',
        'bytes'
      );
    return decoded(call, receiver, values.slice(start, start + length));
  },
  [`${ENCODING}.GetString(ReadOnlySpan<byte>)`]: (call, receiver, [span]) => {
    const { values, start, length } = viewOf(span as Value);
    return decoded(call, receiver, values.slice(start, start + length));
  },
  [`${ENCODING}.ToString`]: (_call, receiver) => codecOf(receiver).className,
});

/**
 * The console's encoding, UTF-8 as .NET's is on Unix: an object of its own, which setting the property to an
 * encoding does not make that encoding, as .NET keeps a copy without a byte order mark.
 */
const consoleEncoding = (call: NativeCall): CsObject => encodingNamed(call, 'console');

const setConsoleEncoding = (call: NativeCall, _receiver: Value, [value]: unknown[]): undefined => {
  if (value === undefined) failNull('value');
  requireUtf8(call, value as Value);
  return;
};

defineNatives({
  'System.Console.get_OutputEncoding': consoleEncoding,
  'System.Console.set_OutputEncoding': setConsoleEncoding,
  'System.Console.get_InputEncoding': consoleEncoding,
  'System.Console.set_InputEncoding': setConsoleEncoding,
});

/** The bytes of a Base64 text, which may have white space anywhere, or undefined for an invalid one. */
function base64Bytes(call: NativeCall, text: Value): number[] | undefined {
  const written = textArgument(text, 's');
  chargeElements(call, written.length);
  const digits = written.replaceAll(/[ \t\r\n]/g, '');
  if (digits.length % 4 !== 0 || !/^[A-Za-z\d+/]*={0,2}$/.test(digits)) return undefined;
  return Array.from(atob(digits), (char) => char.charCodeAt(0));
}

function base64Text(call: NativeCall, bytes: readonly Value[]): Value {
  call.frame.runtime.allocateString(Math.ceil(bytes.length / 3) * 4);
  return freshString(btoa(stringOfUnits(bytes as number[])));
}

defineNatives({
  'System.Convert.ToBase64String(byte[])': (call, _receiver, [bytes]) =>
    base64Text(call, bytesOf(bytes as Value, 'inArray')),
  'System.Convert.ToBase64String(byte[], int, int)': (call, _receiver, [bytes, offset, length]) => {
    const values = bytesOf(bytes as Value, 'inArray');
    const [start, count] = [offset as number, length as number];
    if (count < 0) failNegative(call, 'length', count);
    if (start < 0) failNegative(call, 'offset', start);
    if (start > values.length - count) failGreater(call, 'offset', start, values.length - count);
    return base64Text(call, values.slice(start, start + count));
  },
  'System.Convert.FromBase64String': (call, _receiver, [text]) => {
    const bytes = base64Bytes(call, text as Value);
    if (!bytes)
      fail(
        'System.FormatException',
        'The input is not a valid Base-64 string as it contains a non-base 64 character, more than two padding characters, or an illegal character among the padding characters.'
      );
    return byteArray(call, bytes);
  },
  'System.Convert.TryFromBase64String': (call, _receiver, [text, span, written]) => {
    const bytes = base64Bytes(call, text as Value);
    const { values, start, length } = viewOf(span as Value);
    const fits = bytes !== undefined && bytes.length <= length;
    if (fits) for (const [index, byte] of bytes.entries()) values[start + index] = byte;
    refOf(written as Value).set(fits ? bytes.length : 0);
    return fits;
  },
});
