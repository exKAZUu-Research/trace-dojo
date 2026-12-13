// oxlint-disable unicorn/prefer-code-point -- C# characters are UTF-16 code units, which code points would merge.
import { defineNatives, type NativeCall } from '../natives';
import { PendingException } from '../numeric';
import { runtimeSimpleName, valuesEqual } from '../objects';
import { isSpecial, type NamedType } from '../types';
import { type CsArray, CsObject, type CsString, CsStruct, freshString, stringText, type Value } from '../values';
import {
  evaluatorOf,
  fail,
  libraryType,
  newArray,
  stepMeter,
  stringOfUnits,
  typeArgument,
  unsupportedCall,
} from './support';

const SPAN = 'System.ReadOnlySpan`1';

/** The elements a span views: a stretch of an array's live storage, of a string's characters, or of UTF-8 bytes. */
export interface SpanView {
  values: readonly Value[];
  start: number;
  length: number;
}

const EMPTY: SpanView = { values: [], start: 0, length: 0 };

/** A `ReadOnlySpan<T>` over elements, which a `default` span, holding no view, leaves empty. */
export function newSpan(type: NamedType, view: SpanView): CsStruct {
  const span = new CsStruct(type, []);
  span.native = view;
  return span;
}

export function viewOf(value: Value): SpanView {
  return ((value as CsStruct).native as SpanView | undefined) ?? EMPTY;
}

function spanOf(call: NativeCall, view: SpanView): CsStruct {
  return newSpan(libraryType(call, SPAN, [typeArgument(call)]), view);
}

function arrayView(array: Value): SpanView {
  const values = (array as CsArray | undefined)?.values ?? [];
  return { values, start: 0, length: values.length };
}

function elements(view: SpanView): Value[] {
  return view.values.slice(view.start, view.start + view.length);
}

function outOfRange(): never {
  throw new PendingException(
    'System.ArgumentOutOfRangeException',
    'Specified argument was out of the range of valid values.'
  );
}

function slice(view: SpanView, start: number, length = view.length - start): SpanView {
  if (start < 0 || length < 0 || start + length > view.length) outOfRange();
  return { ...view, start: view.start + start, length };
}

/** A span's enumerator, whose index starts before the first element. */
interface SpanCursor {
  view: SpanView;
  index: number;
}

defineNatives({
  [`${SPAN}..ctor`]: (_call, receiver, [array]) => {
    (receiver as CsStruct).native = arrayView(array as Value);
    return;
  },
  [`${SPAN}.get_Length`]: (_call, receiver) => viewOf(receiver).length,
  [`${SPAN}.get_IsEmpty`]: (_call, receiver) => viewOf(receiver).length === 0,
  [`${SPAN}.get_Item`]: (_call, receiver, [index]) => {
    const view = viewOf(receiver);
    const offset = index as number;
    if (offset < 0 || offset >= view.length)
      throw new PendingException('System.IndexOutOfRangeException', 'Index was outside the bounds of the array.');
    return view.values[view.start + offset];
  },
  [`${SPAN}.get_Empty`]: (call) => spanOf(call, EMPTY),
  [`${SPAN}.ToArray`]: (call, receiver) => newArray(call, typeArgument(call), elements(viewOf(receiver))),
  [`${SPAN}.Slice(int)`]: (call, receiver, [start]) => spanOf(call, slice(viewOf(receiver), start as number)),
  [`${SPAN}.Slice(int, int)`]: (call, receiver, [start, length]) =>
    spanOf(call, slice(viewOf(receiver), start as number, length as number)),
  [`${SPAN}.ToString`]: (call, receiver) => {
    const view = viewOf(receiver);
    const element = typeArgument(call);
    if (isSpecial(element, 'char'))
      return freshString((elements(view) as number[]).map((code) => String.fromCharCode(code)).join(''));
    return freshString(`System.ReadOnlySpan<${runtimeSimpleName(element)}>[${view.length}]`);
  },
  // Whether two spans view the same memory is a detail of .NET's memory this grader does not model.
  [`${SPAN}.op_Equality`]: (call) => unsupportedCall(call, 'ReadOnlySpan の == と !='),
  [`${SPAN}.op_Inequality`]: (call) => unsupportedCall(call, 'ReadOnlySpan の == と !='),
  [`${SPAN}.op_Implicit`]: (call, _receiver, [array]) => spanOf(call, arrayView(array as Value)),
  'System.Span`1.op_Implicit': (call, _receiver, [array]) =>
    newSpan(libraryType(call, 'System.Span`1', [typeArgument(call)]), arrayView(array as Value)),
  [`${SPAN}.GetEnumerator`]: (call, receiver) => {
    const enumerator = new CsStruct(libraryType(call, `${SPAN}+Enumerator`, [typeArgument(call)]), []);
    enumerator.native = { view: viewOf(receiver), index: -1 } satisfies SpanCursor;
    return enumerator;
  },
  [`${SPAN}+Enumerator.MoveNext`]: (_call, receiver) => {
    const cursor = (receiver as CsStruct).native as SpanCursor | undefined;
    if (!cursor || cursor.index + 1 >= cursor.view.length) return false;
    cursor.index++;
    return true;
  },
  [`${SPAN}+Enumerator.get_Current`]: (_call, receiver) => {
    const cursor = (receiver as CsStruct).native as SpanCursor | undefined;
    return cursor ? cursor.view.values[cursor.view.start + cursor.index] : undefined;
  },
  'System.MemoryExtensions.SequenceEqual': (call, _receiver, [first, second]) => {
    const a = viewOf(first as Value);
    const b = viewOf(second as Value);
    if (a.length !== b.length) return false;
    const evaluator = evaluatorOf(call);
    const step = stepMeter(call);
    for (let index = 0; index < a.length; index++) {
      step();
      const value = a.values[a.start + index];
      if (!valuesEqual(evaluator, value, b.values[b.start + index], call.frame)) return false;
    }
    return true;
  },
  'System.String.op_Implicit': (call, _receiver, [text]) => {
    const characters = text === undefined ? '' : stringText(text as CsString | string);
    const values = Array.from({ length: characters.length }, (_unused, index) => characters.charCodeAt(index));
    return newSpan(call.method.returnType as NamedType, { values, start: 0, length: values.length });
  },
});

const ENCODING = 'System.Text.Encoding';

/** Decodes UTF-8 as .NET's `GetString` does, putting U+FFFD for each invalid sequence and keeping a byte-order mark. */
function decodeUtf8(bytes: readonly Value[]): string {
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(Uint8Array.from(bytes as number[]));
}

export function utf8Encoding(call: NativeCall): CsObject {
  let encoding = utf8Encodings.get(call.frame.runtime);
  if (!encoding) {
    encoding = new CsObject(libraryType(call, ENCODING), []);
    utf8Encodings.set(call.frame.runtime, encoding);
  }
  return encoding;
}

defineNatives({
  [`${ENCODING}.get_UTF8`]: (call) => utf8Encoding(call),
  // A lone surrogate counts as the three bytes of U+FFFD, which both .NET's replacement fallback and the host write.
  [`${ENCODING}.GetByteCount(char[])`]: (_call, _receiver, [chars]) => {
    if (chars === undefined) fail('System.ArgumentNullException', undefined, 'chars');
    const text = stringOfUnits((chars as CsArray).values as number[]);
    return new TextEncoder().encode(text).length;
  },
  [`${ENCODING}.GetByteCount(string)`]: (_call, _receiver, [text]) => {
    if (text === undefined) fail('System.ArgumentNullException', undefined, 'chars');
    return new TextEncoder().encode(stringText(text as CsString | string)).length;
  },
  [`${ENCODING}.GetBytes(string)`]: (call, _receiver, [text]) => {
    if (text === undefined) fail('System.ArgumentNullException', undefined, 's');
    const bytes = [...new TextEncoder().encode(stringText(text as CsString | string))];
    return newArray(call, libraryType(call, 'System.Byte'), bytes);
  },
  [`${ENCODING}.GetString(byte[])`]: (_call, _receiver, [bytes]) => {
    if (bytes === undefined) fail('System.ArgumentNullException', undefined, 'bytes');
    return freshString(decodeUtf8((bytes as CsArray).values));
  },
  [`${ENCODING}.GetString(ReadOnlySpan<byte>)`]: (_call, _receiver, [span]) =>
    freshString(decodeUtf8(elements(viewOf(span as Value)))),
});

/** The run's one `Encoding.UTF8`, which every read of the property gives, as .NET's is one object. */
const utf8Encodings = new WeakMap<object, CsObject>();

/**
 * The console's encoding, UTF-8 as .NET's is on Unix: an object of its own, which setting the property to an
 * encoding does not make that encoding, as .NET keeps a copy without a byte order mark.
 */
const consoleEncodings = new WeakMap<object, CsObject>();

function consoleEncoding(call: NativeCall): CsObject {
  let encoding = consoleEncodings.get(call.frame.runtime);
  if (!encoding) {
    encoding = new CsObject(libraryType(call, ENCODING), []);
    consoleEncodings.set(call.frame.runtime, encoding);
  }
  return encoding;
}

const setConsoleEncoding = (_call: NativeCall, _receiver: Value, [value]: unknown[]): undefined => {
  if (value === undefined) fail('System.ArgumentNullException', 'Value cannot be null.', 'value');
  return undefined;
};

defineNatives({
  'System.Console.get_OutputEncoding': (call) => consoleEncoding(call),
  'System.Console.set_OutputEncoding': setConsoleEncoding,
  'System.Console.get_InputEncoding': (call) => consoleEncoding(call),
  'System.Console.set_InputEncoding': setConsoleEncoding,
});
