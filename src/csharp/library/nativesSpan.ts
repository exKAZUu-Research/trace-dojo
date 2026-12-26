// oxlint-disable unicorn/prefer-code-point -- C# characters are UTF-16 code units, which code points would merge.
import { Reference } from '../evaluatorBase';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { PendingException } from '../numeric';
import { runtimeSimpleName } from '../objects';
import { isSpecial, type NamedType, type Type } from '../types';
import { copyValue, type CsArray, type CsString, CsStruct, freshString, stringText, type Value } from '../values';
import type { EnumerableState } from './iteration';
import { indexOfValue, listOf } from './nativesCollections';
import { trimWith } from './nativesString';
import {
  chargeElements,
  evaluatorOf,
  fail,
  libraryType,
  newArray,
  stringOfUnits,
  typeArgument,
  unsupportedCall,
} from './support';

const SPAN = 'System.Span`1';
const READ_ONLY_SPAN = 'System.ReadOnlySpan`1';
const EXTENSIONS = 'System.MemoryExtensions';

/** The elements a span views: a stretch of an array's live storage, of a string's characters, or of UTF-8 bytes. */
export interface SpanView {
  values: Value[];
  start: number;
  length: number;
  /** The array or list whose storage the values are, which the span keeps alive. */
  source?: Value;
}

const EMPTY: SpanView = { values: [], start: 0, length: 0 };

/** A span over elements, which a `default` span, holding no view, leaves empty. */
export function newSpan(type: NamedType, view: SpanView): CsStruct {
  const span = new CsStruct(type, []);
  setView(span, view);
  return span;
}

function setView(span: CsStruct, { values, start, length, source }: SpanView): void {
  span.native = {
    values,
    start,
    length,
    source,
    references: () => [source],
    enumerate: () => values.slice(start, start + length),
    display: () => ({
      kind: 'array',
      items: values
        .slice(start, start + length)
        .map((value, index): [string, Value, Type] => [String(index), value, span.type.args[0]]),
    }),
  } satisfies SpanView & EnumerableState;
}

export function viewOf(value: Value): SpanView {
  return ((value as CsStruct).native as SpanView | undefined) ?? EMPTY;
}

function arrayView(array: Value): SpanView {
  const values = (array as CsArray | undefined)?.values ?? [];
  return { values, start: 0, length: values.length, source: array };
}

function elements(view: SpanView): Value[] {
  return view.values.slice(view.start, view.start + view.length);
}

function slice(view: SpanView, start: number, length = view.length - start, paramName?: string): SpanView {
  if (start < 0 || length < 0 || start + length > view.length)
    fail('System.ArgumentOutOfRangeException', 'Specified argument was out of the range of valid values.', paramName);
  return { ...view, start: view.start + start, length };
}

/** A span's enumerator, whose index starts before the first element. */
interface SpanCursor {
  view: SpanView;
  index: number;
}

/** The members that `Span<T>` and `ReadOnlySpan<T>` share. */
function spanMembers(name: string): Record<string, NativeMethod> {
  const shown = name.slice('System.'.length, name.indexOf('`'));
  const spanOf = (call: NativeCall, view: SpanView): CsStruct =>
    newSpan(libraryType(call, name, [typeArgument(call)]), view);
  return {
    [`${name}..ctor(T[]?)`]: (_call, receiver, [array]) => {
      setView(receiver as CsStruct, arrayView(array as Value));
      return;
    },
    [`${name}..ctor(T[]?, int, int)`]: (_call, receiver, [array, start, length]) => {
      setView(receiver as CsStruct, slice(arrayView(array as Value), start as number, length as number));
      return;
    },
    [`${name}.get_Length`]: (_call, receiver) => viewOf(receiver).length,
    [`${name}.get_IsEmpty`]: (_call, receiver) => viewOf(receiver).length === 0,
    [`${name}.get_Item`]: (call, receiver, [index]) => elementReference(call, viewOf(receiver), index as number),
    [`${name}.get_Empty`]: (call) => spanOf(call, EMPTY),
    [`${name}.ToArray`]: (call, receiver) =>
      newArray(
        call,
        typeArgument(call),
        elements(viewOf(receiver)).map((value) => copyValue(value))
      ),
    [`${name}.Slice(int)`]: (call, receiver, [start]) => spanOf(call, slice(viewOf(receiver), start as number)),
    [`${name}.Slice(int, int)`]: (call, receiver, [start, length]) =>
      spanOf(call, slice(viewOf(receiver), start as number, length as number)),
    [`${name}.ToString`]: (call, receiver) => {
      const view = viewOf(receiver);
      const element = typeArgument(call);
      if (isSpecial(element, 'char')) return freshString(spanText(receiver));
      return freshString(`System.${shown}<${runtimeSimpleName(element)}>[${view.length}]`);
    },
    // Whether two spans view the same memory is a detail of .NET's memory this grader does not model.
    [`${name}.op_Equality`]: (call) => unsupportedCall(call, `${shown} の == と !=`),
    [`${name}.op_Inequality`]: (call) => unsupportedCall(call, `${shown} の == と !=`),
    [`${name}.op_Implicit(T[]?)`]: (call, _receiver, [array]) => spanOf(call, arrayView(array as Value)),
    [`${name}.GetEnumerator`]: (call, receiver) => {
      const enumerator = new CsStruct(libraryType(call, `${name}+Enumerator`, [typeArgument(call)]), []);
      enumerator.native = { view: viewOf(receiver), index: -1 } satisfies SpanCursor;
      return enumerator;
    },
    [`${name}+Enumerator.MoveNext`]: (_call, receiver) => {
      const cursor = (receiver as CsStruct).native as SpanCursor | undefined;
      if (!cursor || cursor.index + 1 >= cursor.view.length) return false;
      cursor.index++;
      return true;
    },
    [`${name}+Enumerator.get_Current`]: (call, receiver) => {
      const { view, index } = ((receiver as CsStruct).native as SpanCursor | undefined) ?? { view: EMPTY, index: 0 };
      return elementReference(call, view, index);
    },
  };
}

/** The variable that a span's indexer or its enumerator's `Current` returns by reference. */
function elementReference(call: NativeCall, view: SpanView, index: number): Value {
  if (index < 0 || index >= view.length)
    throw new PendingException('System.IndexOutOfRangeException', 'Index was outside the bounds of the array.');
  const { values } = view;
  const offset = view.start + index;
  const reference = new Reference(
    () => values[offset],
    (value) => storeElement(call, values, offset, value)
  );
  return reference as unknown as Value;
}

function storeElement(call: NativeCall, values: Value[], index: number, value: Value): void {
  call.frame.runtime.chargeStore(values[index], value);
  values[index] = value;
}

/** The text of a span of characters. */
export function spanText(span: Value): string {
  return stringOfUnits(elements(viewOf(span)) as number[]);
}

function charactersOf(call: NativeCall, text: Value): SpanView {
  const characters = text === undefined ? '' : stringText(text as CsString | string);
  chargeElements(call, characters.length);
  const units = Array.from({ length: characters.length }, (_unused, index) => characters.charCodeAt(index));
  return arrayView(newArray(call, libraryType(call, 'System.Char'), units));
}

function checkRoom(source: SpanView, target: SpanView): void {
  if (source.length > target.length) fail('System.ArgumentException', 'Destination is too short.', 'destination');
}

defineNatives({
  ...spanMembers(READ_ONLY_SPAN),
  ...spanMembers(SPAN),
  [`${SPAN}.op_Implicit(Span<T>)`]: (call, _receiver, [span]) =>
    newSpan(call.method.returnType as NamedType, viewOf(span as Value)),
  [`${SPAN}.Fill`]: (call, receiver, [value]) => {
    const { values, start, length } = viewOf(receiver);
    chargeElements(call, length);
    for (let index = start; index < start + length; index++)
      storeElement(call, values, index, copyValue(value as Value));
    return;
  },
  [`${SPAN}.Clear`]: (call, receiver) => {
    const { values, start, length } = viewOf(receiver);
    chargeElements(call, length);
    const element = typeArgument(call);
    for (let index = start; index < start + length; index++)
      storeElement(call, values, index, evaluatorOf(call).defaultOf(element));
    return;
  },
  [`${SPAN}.CopyTo`]: (call, receiver, [destination]) => {
    const target = viewOf(destination as Value);
    checkRoom(viewOf(receiver), target);
    chargeElements(call, viewOf(receiver).length);
    for (const [index, value] of elements(viewOf(receiver)).entries())
      storeElement(call, target.values, target.start + index, copyValue(value));
    return;
  },
  'System.String.op_Implicit': (call, _receiver, [text]) =>
    newSpan(call.method.returnType as NamedType, charactersOf(call, text as Value)),
  [`${EXTENSIONS}.AsSpan`]: (call, _receiver, [source, start, length]) => {
    const isText = call.method.typeParameters.length === 0;
    const view = isText ? charactersOf(call, source as Value) : arrayView(source as Value);
    const type = isText ? (call.method.returnType as NamedType) : libraryType(call, SPAN, [typeArgument(call)]);
    return newSpan(
      type,
      slice(view, (start as number | undefined) ?? 0, length as number | undefined, isText ? 'start' : undefined)
    );
  },
  [`${EXTENSIONS}.Trim`]: (call, _receiver, [span]) => {
    const text = spanText(span as Value);
    chargeElements(call, text.length);
    const start = text.length - trimWith(text, undefined, true, false).length;
    return newSpan(
      call.method.returnType as NamedType,
      slice(viewOf(span as Value), start, trimWith(text, undefined, true, true).length)
    );
  },
  [`${EXTENSIONS}.IsWhiteSpace`]: (_call, _receiver, [span]) =>
    trimWith(spanText(span as Value), undefined, true, true) === '',
  [`${EXTENSIONS}.IndexOf`]: (call, _receiver, [span, value]) =>
    indexOfValue(call, elements(viewOf(span as Value)), value as Value, 0),
  [`${EXTENSIONS}.Count`]: (call, _receiver, [span, value]) => {
    const values = elements(viewOf(span as Value));
    let count = 0;
    for (let index = 0; ; index++) {
      index = indexOfValue(call, values, value as Value, index);
      if (index < 0) return count;
      count++;
    }
  },
  'System.Runtime.InteropServices.CollectionsMarshal.AsSpan': (call, _receiver, [list]) => {
    const values = list === undefined ? [] : listOf(list as Value).items;
    return newSpan(libraryType(call, SPAN, [typeArgument(call)]), {
      values,
      start: 0,
      length: values.length,
      source: list as Value,
    });
  },
});
