// code-gauge-allow-file fileNcss -- The nativesString module keeps one stage of the C# interpreter together.
// oxlint-disable unicorn/prefer-code-point -- C# characters are UTF-16 code units, which code points would merge.
import {
  compareCulture,
  type CultureComparison,
  cultureEndsWith,
  cultureHashKey,
  cultureIndexOf,
  cultureLastIndexOf,
  cultureMatches,
  cultureStartsWith,
  equalsCulture,
  ordinalDifference,
  ROOT,
} from '../culture';
import {
  collationLocale,
  type Culture,
  cultureSettingsOf,
  currentCulture,
  isCultureInfo,
  providerCulture,
} from '../cultures';
import { MeteredText } from '../meteredText';
import { defineNatives, defineNativesKeepingStrings, type NativeCall, type NativeMethod } from '../natives';
import { defaultCompare, hashOf, primitiveHash, toStringValue, unboxed, valuesEqual } from '../objects';
import type { NativeState } from '../runtime';
import { specialOf, type Type } from '../types';
import {
  type CsArray,
  CsBox,
  CsObject,
  type CsString,
  freshString,
  isString,
  plainString,
  stringText,
  type Value,
  type VariableReference,
} from '../values';
import { BuilderChunks } from './builderChunks';
import { iterate } from './iteration';
import { compositeFormat } from './nativesCore';
import {
  arrayValues,
  chargeElements,
  checkComparedType,
  evaluatorOf,
  fail,
  failGreater,
  failNegative,
  failNull,
  failOutOfRange,
  libraryType,
  newArray,
  parameterType,
  stepMeter,
  storeInArray,
  textOf,
} from './support';

const STRING = 'System.String';

/**
 * `StringComparison`'s values: 0 and 1 the current culture, 2 and 3 the invariant one, 4 and 5 ordinal, of which the
 * odd ones ignore case.
 */
function compareWith(call: NativeCall, a: string, b: string, requested: number, culture?: Culture): number {
  const comparison = comparisonIn(call, requested);
  const ignoreCase = comparison % 2 === 1;
  // An ordinal comparison gives the difference of the first differing characters, as .NET's does.
  if (comparison >= 4) return ordinalDifference(ignoreCase ? ordinalUpper(a) : a, ignoreCase ? ordinalUpper(b) : b);
  return compareCulture(a, b, cultureOf(call, comparison, culture));
}

function equalsWith(call: NativeCall, a: string, b: string, requested: number, culture?: Culture): boolean {
  const comparison = comparisonIn(call, requested);
  if (comparison === 4) return a === b;
  if (comparison === 5) return ordinalUpper(a) === ordinalUpper(b);
  return equalsCulture(a, b, cultureOf(call, comparison, culture));
}

/**
 * The `StringComparison` that a run compares by: the requested one, but in globalization-invariant mode, where no
 * culture has collation data, the ordinal one for each culture one, as .NET does.
 */
function comparisonIn(call: NativeCall, comparison: number): number {
  return comparison < 4 && cultureSettingsOf(call.frame.runtime).isGlobalizationInvariant
    ? 4 + (comparison % 2)
    : comparison;
}

/**
 * A culture comparison of a `StringComparison`, or of a culture's own collation for a comparer of
 * `StringComparer.Create`, whose work counts against the run's budget.
 */
function cultureOf(call: NativeCall, comparison: number, culture?: Culture): CultureComparison {
  return {
    locale: culture
      ? collationLocale(culture)
      : comparison >= 2
        ? ROOT
        : collationLocale(currentCulture(call.frame.runtime)),
    ignoreCase: comparison % 2 === 1,
    spend: (cost) => call.frame.runtime.spend(cost),
  };
}

/** Whether a string contains, starts with, or ends with another under a `StringComparison`. */
function searchWith(
  call: NativeCall,
  text: string,
  value: string,
  requested: number,
  how: 'contains' | 'starts' | 'ends'
): boolean {
  const comparison = comparisonIn(call, requested);
  if (comparison >= 4) {
    const [haystack, needle] = comparison === 5 ? [ordinalUpper(text), ordinalUpper(value)] : [text, value];
    if (how === 'starts') return haystack.startsWith(needle);
    return how === 'ends' ? haystack.endsWith(needle) : haystack.includes(needle);
  }
  const culture = cultureOf(call, comparison);
  if (how === 'starts') return cultureStartsWith(text, value, culture);
  if (how === 'ends') return cultureEndsWith(text, value, culture);
  return cultureIndexOf(text, value, 0, text.length, culture) !== -1;
}

function receiverText(receiver: Value): string {
  if (receiver === undefined)
    fail('System.NullReferenceException', 'Object reference not set to an instance of an object.');
  return receiver as string;
}

/** The characters `Trim` removes by default: Unicode whitespace. */
// .NET's `char.IsWhiteSpace`: the space separators, the line and paragraph separators, and the controls from tab to
// carriage return and U+0085, but not U+FEFF, which JavaScript's `\s` includes.
export const WHITESPACE = /[\t-\r\u0085\p{Zs}\u2028\u2029]/u;

export function trimWith(text: string, chars: string[] | undefined, start: boolean, end: boolean): string {
  // A set keeps a long text trimmed of many characters linear.
  const set = chars && chars.length > 0 ? new Set(chars) : undefined;
  const isTrimmed = (char: string): boolean => (set ? set.has(char) : WHITESPACE.test(char));
  let first = 0;
  let last = text.length;
  if (start) while (first < last && isTrimmed(text[first])) first++;
  if (end) while (last > first && isTrimmed(text[last - 1])) last--;
  return text.slice(first, last);
}

function charsOf(value: Value): string[] {
  if (value === undefined) return [];
  if (typeof value === 'number') return [String.fromCodePoint(value)];
  return (value as CsArray).values.map((code) => String.fromCodePoint(code as number));
}

function split(call: NativeCall, text: string, args: Value[]): CsArray {
  const { separators, count, options } = splitArguments(call, args);
  if (count < 0) failNegative(call, 'count', count);
  const isWhitespaceSplit =
    separators.length === 0 &&
    // A single string separator, null or empty, splits nothing; whitespace splitting is for empty separator arrays.
    !(call.method.parameters.some((parameter) => specialOf(parameter.type) === 'string') && !args[0]);
  if (count === 0) return newArray(call, libraryType(call, STRING), []);
  // With nothing to split on, the text is the one part, which the options still trim or remove.
  if (separators.length === 0 && !isWhitespaceSplit)
    return newArray(
      call,
      libraryType(call, STRING),
      splitParts(text, count, options, () => 0)
    );
  const separatorLengthAt = isWhitespaceSplit
    ? (index: number): number => (WHITESPACE.test(text[index] ?? '') ? 1 : 0)
    : separatorMatcher(call, text, separators);
  return newArray(call, libraryType(call, STRING), splitParts(text, count, options, separatorLengthAt));
}

/** The length of the separator that starts at each index of a text, or 0 where none does. */
function separatorMatcher(call: NativeCall, text: string, separators: string[]): (index: number) => number {
  // Separators grouped by their first character, in their order, so each position tries only those that may match;
  // the comparisons left are charged, since many separators sharing a first character multiply the work.
  const byFirst = new Map<string, string[]>();
  for (const separator of separators) {
    // A null or empty separator never matches, as .NET skips it.
    if (!separator) continue;
    const group = byFirst.get(separator[0]) ?? [];
    group.push(separator);
    byFirst.set(separator[0], group);
  }
  const step = stepMeter(call);
  return (index) => {
    for (const separator of byFirst.get(text[index]) ?? []) {
      step();
      if (text.startsWith(separator, index)) return separator.length;
    }
    return 0;
  };
}

function splitArguments(call: NativeCall, args: Value[]): { separators: string[]; count: number; options: number } {
  let separators: string[] = [];
  let count = Number.MAX_SAFE_INTEGER;
  let options = 0;
  for (const [index, parameter] of call.method.parameters.entries()) {
    const value = args[index];
    if (parameter.name === 'count') count = value as number;
    else if (parameter.name === 'options') options = value as number;
    else separators = separatorsOf(value, parameter.type) ?? separators;
  }
  return { separators, count, options };
}

function separatorsOf(value: Value, type: Type): string[] | undefined {
  if (type.kind === 'array') {
    if (value === undefined) return [];
    return (value as CsArray).values.map((item) =>
      typeof item === 'number' ? String.fromCodePoint(item) : (plainString(item) as string)
    );
  }
  const special = specialOf(type);
  if (special === 'char') return [String.fromCodePoint(value as number)];
  if (special === 'string') return value === undefined || value === '' ? [] : [value as string];
  return undefined;
}

/** Splits a text at its separators into at most `count` parts, as `StringSplitOptions` filter and trim them. */
// code-gauge-allow functionCognitiveComplexity -- The scan and .NET's skipping of removed entries share the parts and the position.
// code-gauge-allow functionNcss -- The scan and .NET's skipping of removed entries share the parts and the position.
function splitParts(
  text: string,
  count: number,
  options: number,
  separatorLengthAt: (index: number) => number
): string[] {
  const removeEmpty = (options & 1) !== 0;
  const trimEntries = (options & 2) !== 0;
  const parts: string[] = [];
  const push = (part: string): void => {
    const piece = trimEntries ? trimWith(part, undefined, true, true) : part;
    if (removeEmpty && piece === '') return;
    parts.push(piece);
  };
  let start = 0;
  let index = 0;
  while (index <= text.length && parts.length !== count - 1) {
    const length = separatorLengthAt(index);
    if (length === 0) {
      index++;
      continue;
    }
    push(text.slice(start, index));
    index += length;
    start = index;
  }
  // .NET skips the entries the options remove before it takes the rest as the last part.
  while (removeEmpty && count > 1 && parts.length === count - 1) {
    let next = start;
    while (next < text.length && separatorLengthAt(next) === 0) next++;
    if (next >= text.length) break;
    const piece = text.slice(start, next);
    if ((trimEntries ? trimWith(piece, undefined, true, true) : piece) !== '') break;
    start = next + separatorLengthAt(next);
  }
  push(text.slice(start));
  return parts;
}

/**
 * A text with every occurrence replaced literally, which a callback keeps from JavaScript's `$&` substitutions; the
 * growth is checked against the string limit as each occurrence is replaced, before the result can grow past it.
 */
function replacedText(call: NativeCall, text: string, from: string, to: string, ignoreCase: boolean): string {
  let length = text.length;
  const replace = (): string => {
    length += to.length - from.length;
    call.frame.runtime.allocateString(length, 0);
    return to;
  };
  if (!ignoreCase) return text.replaceAll(from, replace);
  return text.replaceAll(new RegExp(from.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`), 'gi'), replace);
}

/** Replaces each match that the culture comparison finds from the left, each by its own span. */
function culturallyReplacedText(call: NativeCall, text: string, from: string, to: string, comparison: number): string {
  let result = '';
  let position = 0;
  for (const [start, end] of cultureMatches(text, from, cultureOf(call, comparison))) {
    result += text.slice(position, start) + to;
    position = end;
    call.frame.runtime.allocateString(result.length, 0);
  }
  return result + text.slice(position);
}

function joinValues(call: NativeCall, separator: string, args: Value[], startIndex = 1): string {
  return joinedText(
    call,
    elementStrings(call, args, startIndex).map((item) => stringText(item)),
    separator
  );
}

/**
 * The strings that `Concat`, `Join`, and `AppendJoin` combine from their arguments from an index on, as the objects
 * that the elements' `ToString()` return: an array or a sequence of elements, or the separate arguments.
 */
function elementStrings(call: NativeCall, args: Value[], startIndex: number): (string | CsString)[] {
  const parameter = call.method.parameters[startIndex];
  const evaluator = evaluatorOf(call);
  const toText = (item: Value, type: Type): string | CsString => toStringValue(evaluator, item, type, call.frame);
  const last = args[startIndex];
  const isSequence =
    parameter.type.kind === 'named' && specialOf(parameter.type) !== 'object' && specialOf(parameter.type) !== 'string';
  if (last === undefined && (parameter.type.kind === 'array' || isSequence)) failNull(parameter.name);
  if (parameter.type.kind === 'array') {
    const elementType = parameter.type.element;
    const values = arrayValues(last);
    const items =
      args.length > startIndex + 1
        ? values.slice(
            args[startIndex + 1] as number,
            (args[startIndex + 1] as number) + (args[startIndex + 2] as number)
          )
        : values;
    return items.map((item) => toText(item, elementType));
  }
  if (isSequence) {
    const elementType = call.typeArgs[0] ?? libraryType(call, STRING);
    // The texts are built as the sequence is read, under the slot limit, since a lazy source may yield without end.
    const texts: (string | CsString)[] = [];
    for (const item of iterate(call, last, parameter.name)) {
      texts.push(toText(item, elementType));
      if (texts.length % 64 === 0) call.frame.runtime.allocateSlots(64);
    }
    call.frame.runtime.allocateSlots(texts.length % 64);
    return texts;
  }
  return args.slice(startIndex).map((arg, index) => toText(arg, parameterType(call, startIndex + index)));
}

/**
 * The string `Concat` or `Join` returns: an only element itself, the one non-empty string of `Concat`'s overloads
 * for two to four strings or objects, or a new string.
 */
function combinedString(call: NativeCall, strings: (string | CsString)[], separator: string): string | CsString {
  if (strings.length === 1) return strings[0];
  const nonEmpty = strings.filter((item) => stringText(item) !== '');
  const isSeparateArguments = call.method.parameters.every(
    (parameter) => !parameter.isParams && ['object', 'string'].includes(specialOf(parameter.type) ?? '')
  );
  if (call.method.name === 'Concat' && isSeparateArguments && nonEmpty.length === 1) return nonEmpty[0];
  return freshString(
    joinedText(
      call,
      strings.map((item) => stringText(item)),
      separator
    )
  );
}

/** Joins texts after checking the length of the result, which repeated references to one string can make huge. */
function joinedText(call: NativeCall, texts: string[], separator: string): string {
  let length = Math.max(0, texts.length - 1) * separator.length;
  for (const text of texts) length += text.length;
  call.frame.runtime.allocateString(length);
  return texts.join(separator);
}

const stringNatives: Record<string, NativeMethod> = {
  [`${STRING}..ctor(char, int)`]: (call, _receiver, [char, count]) => {
    if ((count as number) < 0) failNegative(call, 'count', count as number);
    call.frame.runtime.allocateString(count as number);
    return String.fromCodePoint(char as number).repeat(count as number);
  },
  [`${STRING}..ctor(char[]?)`]: (_call, _receiver, [chars]) => charsOf(chars as Value).join(''),
  [`${STRING}..ctor(char[], int, int)`]: (call, _receiver, [chars, start, length]) => {
    if (chars === undefined) failNull('value');
    if ((start as number) < 0) failNegative(call, 'startIndex', start as number);
    if ((length as number) < 0) failNegative(call, 'length', length as number);
    const all = charsOf(chars as Value);
    if ((start as number) > all.length - (length as number))
      failOutOfRange(
        call,
        'startIndex',
        'Index was out of range. Must be non-negative and less than or equal to the size of the collection.'
      );
    call.frame.runtime.allocateString(length as number);
    return all.slice(start as number, (start as number) + (length as number)).join('');
  },
  [`${STRING}.get_Length`]: (_call, receiver) => receiverText(receiver).length,
  [`${STRING}.get_Item`]: (_call, receiver, [index]) => {
    const text = receiverText(receiver);
    const position = index as number;
    if (position < 0 || position >= text.length)
      fail('System.IndexOutOfRangeException', 'Index was outside the bounds of the array.');
    return text.charCodeAt(position);
  },
  [`${STRING}.Clone`]: (_call, receiver) => receiver,
  [`${STRING}.CompareTo`]: (call, receiver, [other]) => {
    if (other === undefined) return 1;
    const text = unboxed(other as Value);
    if (typeof text !== 'string') fail('System.ArgumentException', 'Object must be of type String.');
    return compareWith(call, receiverText(receiver), text, 0);
  },
  [`${STRING}.Contains(string)`]: (_call, receiver, [value]) => {
    if (value === undefined) failNull('value');
    return receiverText(receiver).includes(value as string);
  },
  [`${STRING}.Contains(char)`]: (_call, receiver, [value]) =>
    receiverText(receiver).includes(String.fromCodePoint(value as number)),
  [`${STRING}.Contains(string, StringComparison)`]: (call, receiver, [value, comparison]) => {
    if (value === undefined) failNull('value');
    return searchWith(call, receiverText(receiver), value as string, comparison as number, 'contains');
  },
  [`${STRING}.Contains(char, StringComparison)`]: (call, receiver, [value, comparison]) =>
    searchWith(call, receiverText(receiver), String.fromCodePoint(value as number), comparison as number, 'contains'),
  [`${STRING}.StartsWith(string)`]: (call, receiver, [value]) => {
    if (value === undefined) failNull('value');
    return searchWith(call, receiverText(receiver), value as string, 0, 'starts');
  },
  [`${STRING}.StartsWith(char)`]: (_call, receiver, [value]) =>
    receiverText(receiver).startsWith(String.fromCodePoint(value as number)),
  [`${STRING}.StartsWith(string, StringComparison)`]: (call, receiver, [value, comparison]) => {
    if (value === undefined) failNull('value');
    return searchWith(call, receiverText(receiver), value as string, comparison as number, 'starts');
  },
  [`${STRING}.EndsWith(string)`]: (call, receiver, [value]) => {
    if (value === undefined) failNull('value');
    return searchWith(call, receiverText(receiver), value as string, 0, 'ends');
  },
  [`${STRING}.EndsWith(char)`]: (_call, receiver, [value]) =>
    receiverText(receiver).endsWith(String.fromCodePoint(value as number)),
  [`${STRING}.EndsWith(string, StringComparison)`]: (call, receiver, [value, comparison]) => {
    if (value === undefined) failNull('value');
    return searchWith(call, receiverText(receiver), value as string, comparison as number, 'ends');
  },
  [`${STRING}.Equals(object?)`]: (_call, receiver, [other]) => receiver === plainString(other as Value),
  [`${STRING}.Equals(string?)`]: (_call, receiver, [other]) => receiver === other,
  [`${STRING}.Equals(string?, StringComparison)`]: (call, receiver, [other, comparison]) =>
    other !== undefined && equalsWith(call, receiverText(receiver), other as string, comparison as number),
  [`${STRING}.Equals(string?, string?)`]: (_call, _receiver, [a, b]) => a === b,
  [`${STRING}.Equals(string?, string?, StringComparison)`]: (call, _receiver, [a, b, comparison]) =>
    a === undefined || b === undefined ? a === b : equalsWith(call, a as string, b as string, comparison as number),
  [`${STRING}.GetHashCode`]: (_call, receiver) => primitiveHash(receiver as string) ?? 0,
  [`${STRING}.GetEnumerator`]: (call, receiver) => {
    const enumerator = new CsObject(libraryType(call, 'System.CharEnumerator'), []);
    enumerator.native = new CharEnumeratorState(receiverText(receiver));
    return enumerator;
  },
  [`${STRING}.IndexOf`]: (call, receiver, args) => indexOf(call, receiverText(receiver), args as Value[]),
  [`${STRING}.LastIndexOf`]: (call, receiver, args) => lastIndexOf(call, receiverText(receiver), args as Value[]),
  [`${STRING}.IndexOfAny`]: (call, receiver, [chars, start = 0]) => {
    const text = receiverText(receiver);
    if (chars === undefined) failNull('anyOf');
    if ((start as number) < 0 || (start as number) > text.length)
      failOutOfRange(
        call,
        'startIndex',
        'Index was out of range. Must be non-negative and less than or equal to the size of the collection.'
      );
    const set = new Set(charsOf(chars as Value));
    for (let index = start as number; index < text.length; index++) if (set.has(text[index])) return index;
    return -1;
  },
  [`${STRING}.LastIndexOfAny`]: (_call, receiver, [chars]) => {
    const text = receiverText(receiver);
    if (chars === undefined) failNull('anyOf');
    const set = new Set(charsOf(chars as Value));
    for (let index = text.length - 1; index >= 0; index--) if (set.has(text[index])) return index;
    return -1;
  },
  [`${STRING}.Insert`]: (call, receiver, [index, value]) => {
    const text = receiverText(receiver);
    if (value === undefined) failNull('value');
    // .NET compares the index as an unsigned number, so a negative one shows as a large one.
    if ((index as number) < 0 || (index as number) > text.length)
      failGreater(call, 'startIndex', (index as number) >>> 0, text.length);
    call.frame.runtime.allocateString(text.length + (value as string).length);
    return text.slice(0, index as number) + (value as string) + text.slice(index as number);
  },
  [`${STRING}.PadLeft`]: (call, receiver, [width, char = 32]) => {
    if ((width as number) < 0) failNegative(call, 'totalWidth', width as number);
    call.frame.runtime.allocateString(width as number);
    return receiverText(receiver).padStart(width as number, String.fromCodePoint(char as number));
  },
  [`${STRING}.PadRight`]: (call, receiver, [width, char = 32]) => {
    if ((width as number) < 0) failNegative(call, 'totalWidth', width as number);
    call.frame.runtime.allocateString(width as number);
    return receiverText(receiver).padEnd(width as number, String.fromCodePoint(char as number));
  },
  [`${STRING}.Remove(int)`]: (call, receiver, [start]) => {
    const text = receiverText(receiver);
    if ((start as number) < 0) failOutOfRange(call, 'startIndex', 'StartIndex cannot be less than zero.');
    if ((start as number) > text.length)
      failOutOfRange(call, 'startIndex', 'startIndex cannot be larger than length of string.');
    return text.slice(0, start as number);
  },
  [`${STRING}.Remove(int, int)`]: (call, receiver, [start, count]) => {
    const text = receiverText(receiver);
    if ((start as number) < 0) failNegative(call, 'startIndex', start as number);
    if ((count as number) < 0) failNegative(call, 'count', count as number);
    if ((start as number) + (count as number) > text.length)
      failGreater(call, 'count', count as number, text.length - (start as number));
    return text.slice(0, start as number) + text.slice((start as number) + (count as number));
  },
  [`${STRING}.Replace(char, char)`]: (_call, receiver, [from, to]) =>
    receiverText(receiver).replaceAll(String.fromCodePoint(from as number), String.fromCodePoint(to as number)),
  [`${STRING}.Replace(string, string?)`]: (call, receiver, [from, to]) => {
    if (from === undefined) failNull('oldValue');
    if (from === '') fail('System.ArgumentException', 'The value cannot be an empty string.', 'oldValue');
    return replacedText(call, receiverText(receiver), from as string, (to as string | undefined) ?? '', false);
  },
  [`${STRING}.Replace(string, string?, StringComparison)`]: (call, receiver, [from, to, comparison]) => {
    if (from === undefined) failNull('oldValue');
    if (from === '') fail('System.ArgumentException', 'The value cannot be an empty string.', 'oldValue');
    // The culture modes find each match as IndexOf does, so the ja-JP culture matches か in カ as .NET's does.
    comparison = comparisonIn(call, comparison as number);
    if (comparison < 4)
      return culturallyReplacedText(
        call,
        receiverText(receiver),
        from as string,
        (to as string | undefined) ?? '',
        comparison as number
      );
    return replacedText(
      call,
      receiverText(receiver),
      from as string,
      (to as string | undefined) ?? '',
      (comparison as number) % 2 !== 0
    );
  },
  [`${STRING}.ReplaceLineEndings()`]: (call, receiver) => replacedLineEndings(call, receiverText(receiver), '\n'),
  [`${STRING}.ReplaceLineEndings(string)`]: (call, receiver, [replacement]) => {
    if (replacement === undefined) failNull('replacementText');
    return replacedLineEndings(call, receiverText(receiver), replacement as string);
  },
  [`${STRING}.CopyTo`]: (call, receiver, args) => {
    const text = receiverText(receiver);
    copyTextTo(call, text, args as Value[], (target, from, to, length) => {
      if (from < 0) failNegative(call, 'sourceIndex', from);
      // .NET checks the count against the room after the source index, naming the source index.
      if (length > text.length - from) failGreater(call, 'sourceIndex', length, text.length - from);
      if (to > target.values.length - length) failGreater(call, 'destinationIndex', to, target.values.length - length);
      if (to < 0) failNegative(call, 'destinationIndex', to);
    });
    return;
  },
  [`${STRING}.Split`]: (call, receiver, args) => split(call, receiverText(receiver), args as Value[]),
  [`${STRING}.Substring(int)`]: (call, receiver, [start]) => {
    const text = receiverText(receiver);
    if ((start as number) < 0) failNegative(call, 'startIndex', start as number);
    if ((start as number) > text.length)
      failOutOfRange(call, 'startIndex', 'startIndex cannot be larger than length of string.');
    return text.slice(start as number);
  },
  [`${STRING}.Substring(int, int)`]: (call, receiver, [start, length]) => {
    const text = receiverText(receiver);
    if ((start as number) < 0) failNegative(call, 'startIndex', start as number);
    if ((start as number) > text.length)
      failOutOfRange(call, 'startIndex', 'startIndex cannot be larger than length of string.');
    if ((length as number) < 0) failNegative(call, 'length', length as number);
    if ((start as number) + (length as number) > text.length)
      failOutOfRange(call, 'length', 'Index and length must refer to a location within the string.');
    return text.slice(start as number, (start as number) + (length as number));
  },
  [`${STRING}.ToCharArray()`]: (call, receiver) =>
    newArray(
      call,
      libraryType(call, 'System.Char'),
      Array.from({ length: receiverText(receiver).length }, (_unused, index) =>
        receiverText(receiver).charCodeAt(index)
      )
    ),
  [`${STRING}.ToCharArray(int, int)`]: (call, receiver, [start, length]) => {
    const text = receiverText(receiver);
    if ((start as number) < 0) failNegative(call, 'startIndex', start as number);
    if ((length as number) < 0) failNegative(call, 'length', length as number);
    if ((start as number) > text.length - (length as number))
      failGreater(call, 'startIndex', start as number, text.length - (length as number));
    return newArray(
      call,
      libraryType(call, 'System.Char'),
      text
        .slice(start as number, (start as number) + (length as number))
        .split('')
        .map((unit) => unit.charCodeAt(0))
    );
  },
  [`${STRING}.ToLower`]: (call, receiver, [culture]) =>
    caseMappedText(receiverText(receiver), false, casingArgument(call, culture as Value)),
  [`${STRING}.ToLowerInvariant`]: (_call, receiver) => caseMappedText(receiverText(receiver), false, 'invariant'),
  [`${STRING}.Normalize`]: (call, receiver, [form]) => normalizedText(call, receiverText(receiver), form, 'strInput'),
  [`${STRING}.IsNormalized`]: (call, receiver, [form]) => {
    const text = receiverText(receiver);
    return normalizedText(call, text, form, 'source') === text;
  },
  [`${STRING}.ToUpper`]: (call, receiver, [culture]) =>
    caseMappedText(receiverText(receiver), true, casingArgument(call, culture as Value)),
  [`${STRING}.ToUpperInvariant`]: (_call, receiver) => caseMappedText(receiverText(receiver), true, 'invariant'),
  [`${STRING}.ToString`]: (_call, receiver) => receiverText(receiver),
  [`${STRING}.Trim()`]: (_call, receiver) => trimWith(receiverText(receiver), undefined, true, true),
  [`${STRING}.Trim(char)`]: (_call, receiver, [char]) =>
    trimWith(receiverText(receiver), charsOf(char as Value), true, true),
  [`${STRING}.Trim(char[]?)`]: (_call, receiver, [chars]) =>
    trimWith(receiverText(receiver), charsOf(chars as Value), true, true),
  [`${STRING}.TrimStart()`]: (_call, receiver) => trimWith(receiverText(receiver), undefined, true, false),
  [`${STRING}.TrimStart(char)`]: (_call, receiver, [char]) =>
    trimWith(receiverText(receiver), charsOf(char as Value), true, false),
  [`${STRING}.TrimStart(char[]?)`]: (_call, receiver, [chars]) =>
    trimWith(receiverText(receiver), charsOf(chars as Value), true, false),
  [`${STRING}.TrimEnd()`]: (_call, receiver) => trimWith(receiverText(receiver), undefined, false, true),
  [`${STRING}.TrimEnd(char)`]: (_call, receiver, [char]) =>
    trimWith(receiverText(receiver), charsOf(char as Value), false, true),
  [`${STRING}.TrimEnd(char[]?)`]: (call, receiver, [chars]) =>
    trimWith(receiverText(receiver), charsOf(chars as Value), false, true),
  [`${STRING}.Compare`]: (call, _receiver, args) => {
    if (args.length === 5) return compareRanges(call, args);
    const [a, b] = args as (string | undefined)[];
    if (a === undefined) return b === undefined ? 0 : -1;
    if (b === undefined) return 1;
    if (typeof args[2] === 'boolean') return compareWith(call, a, b, args[2] ? 1 : 0);
    if (typeof args[2] === 'number') return compareWith(call, a, b, args[2]);
    return compareWith(call, a, b, 0);
  },
  [`${STRING}.CompareOrdinal(string?, string?)`]: (_call, _receiver, [a, b]) => {
    if (a === undefined) return b === undefined ? 0 : -1;
    if (b === undefined) return 1;
    return ordinalDifference(a as string, b as string);
  },
  [`${STRING}.CompareOrdinal(string?, int, string?, int, int)`]: (call, _receiver, args) => {
    const [a, indexA, b, indexB, length] = args as [string | undefined, number, string | undefined, number, number];
    if (a === undefined) return b === undefined ? 0 : -1;
    if (b === undefined) return 1;
    const message =
      'Index was out of range. Must be non-negative and less than or equal to the size of the collection.';
    if (length < 0) failOutOfRange(call, 'length', 'Count cannot be less than zero.');
    if (indexA < 0 || indexB < 0) failOutOfRange(call, indexA < 0 ? 'indexA' : 'indexB', message);
    const lengthA = Math.min(length, a.length - indexA);
    const lengthB = Math.min(length, b.length - indexB);
    if (lengthA < 0 || lengthB < 0) failOutOfRange(call, lengthA < 0 ? 'indexA' : 'indexB', message);
    return ordinalDifference(a.slice(indexA, indexA + lengthA), b.slice(indexB, indexB + lengthB));
  },
  [`${STRING}.Copy`]: (_call, _receiver, [text]) => text as string,
  [`${STRING}.Format`]: (call, _receiver, args) => formatCall(call, args as Value[]),
  [`${STRING}.IsNullOrEmpty`]: (_call, _receiver, [value]) => value === undefined || value === '',
  [`${STRING}.IsNullOrWhiteSpace`]: (_call, _receiver, [value]) =>
    value === undefined || trimWith(value as string, undefined, true, true) === '',
  [`${STRING}.op_Equality`]: (_call, _receiver, [a, b]) => a === b,
  [`${STRING}.op_Inequality`]: (_call, _receiver, [a, b]) => a !== b,
};
defineNatives(stringNatives);

/** The line endings that `ReplaceLineEndings` replaces: CR, LF, CRLF, NEL, LS, FF, and PS. */
const LINE_ENDING = /\r\n|[\n\r\f\u0085\u2028\u2029]/gu;

function replacedLineEndings(call: NativeCall, text: string, replacement: string): string {
  const result = text.replaceAll(LINE_ENDING, () => replacement);
  call.frame.runtime.allocateString(result.length);
  return result;
}

/**
 * `CopyTo(int sourceIndex, char[] destination, int destinationIndex, int count)` of a string or a builder's text, after
 * the checks of its arguments that each makes in its own order and wording.
 */
function copyTextTo(
  call: NativeCall,
  text: string,
  [sourceIndex, destination, destinationIndex, count]: Value[],
  check: (target: CsArray, from: number, to: number, length: number) => void
): void {
  if (destination === undefined) failNull('destination');
  const target = destination as CsArray;
  const [from, to, length] = [sourceIndex as number, destinationIndex as number, count as number];
  if (length < 0) failNegative(call, 'count', length);
  check(target, from, to, length);
  const codes = Array.from({ length }, (_unused, offset) => text.charCodeAt(from + offset));
  chargeElements(call, codes.length);
  storeInArray(call, target, to, codes, target.type.element);
}

/** Whether a string has only ASCII characters, whose case mapping .NET returns the string itself from when unchanged. */
const isAscii = (text: string): boolean => /^[\0-\u007F]*$/u.test(text);

/**
 * The methods that return the string itself when they leave its text as it is, with what else .NET requires of the
 * call; `Replace` makes a new string whenever it finds what it replaces, except for one character by another.
 */
const RETURNING_RECEIVER: [string, (text: string, args: Value[]) => boolean][] = [
  ...['Clone', 'ToString', 'PadLeft', 'PadRight', 'Remove(int)', 'Remove(int, int)', 'Replace(char, char)'].map(
    (name): [string, () => boolean] => [name, () => true]
  ),
  ...['Substring(int)', 'Substring(int, int)'].map((name): [string, () => boolean] => [name, () => true]),
  // .NET returns the string itself when it has no line ending to replace.
  ...['ReplaceLineEndings()', 'ReplaceLineEndings(string)'].map((name): [string, (text: string) => boolean] => [
    name,
    (text) => !new RegExp(LINE_ENDING.source, 'u').test(text),
  ]),
  ...['Trim', 'TrimStart', 'TrimEnd'].flatMap((name) =>
    ['()', '(char)', '(char[]?)'].map((parameters): [string, () => boolean] => [`${name}${parameters}`, () => true])
  ),
  ...['ToLower', 'ToLowerInvariant', 'ToUpper', 'ToUpperInvariant'].map((name): [string, (text: string) => boolean] => [
    name,
    isAscii,
  ]),
  [
    'Replace(string, string?)',
    (text, [from, to]) =>
      ((from as string).length === 1 && ((to as string | undefined) ?? '').length === 1) ||
      !text.includes(from as string),
  ],
  [
    'Replace(string, string?, StringComparison)',
    (text, [from, _to, comparison]) =>
      (comparison as number) % 2 === 0
        ? !text.includes(from as string)
        : !text.toLowerCase().includes((from as string).toLowerCase()),
  ],
];

defineNativesKeepingStrings({
  ...Object.fromEntries(
    RETURNING_RECEIVER.map(([name, isReceiverKept]) => {
      const native = stringNatives[`${STRING}.${name}`];
      const kept: NativeMethod = (call, receiver, args) => {
        const plainArgs = args.map((arg) => plainString(arg as Value));
        const text = plainString(receiver);
        const result = native(call, text, plainArgs) as string;
        return result === text && isReceiverKept(result, plainArgs) ? receiver : freshString(result);
      };
      return [`${STRING}.${name}`, kept];
    })
  ),
  [`${STRING}.Insert`]: (call, receiver, args) => {
    const [index, value] = args as Value[];
    const result = stringNatives[`${STRING}.Insert`](call, plainString(receiver), [
      index,
      plainString(value),
    ]) as string;
    // .NET returns the inserted string itself into an empty one, and the string itself for an empty insertion.
    if (plainString(receiver) === '') return value;
    return plainString(value) === '' ? receiver : freshString(result);
  },
  [`${STRING}.Split`]: (call, receiver, args) => {
    const text = plainString(receiver);
    const parts = stringNatives[`${STRING}.Split`](
      call,
      text,
      args.map((arg) => plainString(arg as Value))
    ) as CsArray;
    // A string that the separators do not split is its own only part.
    for (const [index, part] of parts.values.entries())
      parts.values[index] = part === text ? receiver : freshString(part as string);
    return parts;
  },
  [`${STRING}.Concat`]: (call, _receiver, args) => combinedString(call, elementStrings(call, args as Value[], 0), ''),
  [`${STRING}.Join`]: (call, _receiver, args) => {
    const separator = plainString(args[0] as Value);
    const separatorText =
      separator === undefined
        ? ''
        : typeof separator === 'number'
          ? String.fromCodePoint(separator)
          : (separator as string);
    return combinedString(call, elementStrings(call, args as Value[], 1), separatorText);
  },
});

/** `string.Format`, whose first argument may be a format provider, which formats the arguments. */
export function formatCall(call: NativeCall, args: Value[]): string {
  const parameters = call.method.parameters;
  const offset = parameters[0].name === 'provider' ? 1 : 0;
  const format = args[offset] as string | undefined;
  const rest = parameters.slice(offset + 1);
  const values = rest.at(-1)?.isParams
    ? [...args.slice(offset + 1, -1), ...arrayValues(args.at(-1) as Value)]
    : args.slice(offset + 1);
  const object = libraryType(call, 'System.Object');
  const items = values.map((value, index) => ({
    value,
    type: rest[index] && !rest[index].isParams ? parameterType(call, offset + 1 + index) : object,
  }));
  const text = compositeFormat(call, format, items, offset === 1 ? args[0] : undefined);
  call.frame.runtime.allocateString(text.length);
  return text;
}

function lastIndexOf(call: NativeCall, text: string, args: Value[]): number {
  const { needle, isChar, start, count = start + 1, comparison } = searchOf(call, args, text.length - 1);
  return isChar
    ? lastCharIndex(call, text, needle, start, count)
    : lastStringIndex(call, text, needle, { start, count }, comparison);
}

function indexOf(call: NativeCall, text: string, args: Value[]): number {
  const { needle, start, count, comparison } = searchOf(call, args, 0);
  if (start < 0 || start > text.length)
    failOutOfRange(
      call,
      'startIndex',
      'Index was out of range. Must be non-negative and less than or equal to the size of the collection.'
    );
  if (count !== undefined && (count < 0 || start + count > text.length))
    failOutOfRange(
      call,
      'count',
      'Count must be positive and count must refer to a location within the string/array/collection.'
    );
  const end = count === undefined ? text.length : start + count;
  if (comparison < 4 && needle !== '') return cultureIndexOf(text, needle, start, end, cultureOf(call, comparison));
  const [haystack, target] = ordinalForms(text, needle, comparison);
  const found = haystack.indexOf(target, start);
  if (found === -1 || found + target.length > end) return -1;
  return found;
}

/**
 * The value that `IndexOf` and `LastIndexOf` search for, and how: a char ordinally and a string with the current
 * culture, unless a `StringComparison` says otherwise.
 */
function searchOf(
  call: NativeCall,
  args: Value[],
  defaultStart: number
): { needle: string; isChar: boolean; start: number; count: number | undefined; comparison: number } {
  const value = args[0];
  if (value === undefined) failNull('value');
  const isChar = typeof value === 'number';
  const needle = isChar ? String.fromCodePoint(value) : (value as string);
  return { needle, isChar, ...searchArguments(call, args, defaultStart, isChar ? 4 : 0) };
}

/** The texts an ordinal search compares: as they are, or case-mapped for `OrdinalIgnoreCase`. */
function ordinalForms(text: string, needle: string, comparison: number): [string, string] {
  return comparison % 2 === 1 ? [ordinalUpper(text), ordinalUpper(needle)] : [text, needle];
}

function searchArguments(
  call: NativeCall,
  args: Value[],
  defaultStart: number,
  defaultComparison: number
): { start: number; count: number | undefined; comparison: number } {
  let start = defaultStart;
  let count: number | undefined;
  let comparison = defaultComparison;
  for (const [index, parameter] of call.method.parameters.entries()) {
    if (index === 0) continue;
    if (parameter.name === 'startIndex') start = args[index] as number;
    else if (parameter.name === 'count') count = args[index] as number;
    else if (parameter.name === 'comparisonType') comparison = comparisonIn(call, args[index] as number);
  }
  return { start, count, comparison };
}

/** `string.LastIndexOf(char, int, int)`: the last occurrence in the `count` characters that end at `start`. */
function lastCharIndex(call: NativeCall, text: string, char: string, start: number, count: number): number {
  if (text.length === 0) return -1;
  if (start < 0 || start >= text.length) failLastStart(call);
  if (count < 0 || count > start + 1) failLastCount(call);
  const found = text.slice(start + 1 - count, start + 1).lastIndexOf(char);
  return found === -1 ? -1 : start + 1 - count + found;
}

/**
 * `CompareInfo.LastIndexOf`, which `string.LastIndexOf(string, ...)` calls: the last occurrence in the `count`
 * characters that end at `start`, which may be the length to search the whole string.
 */
function lastStringIndex(
  call: NativeCall,
  text: string,
  needle: string,
  range: { start: number; count: number },
  comparison: number
): number {
  let { start, count } = range;
  if (start === text.length) {
    start--;
    if (count > 0) count--;
  }
  if (start === -1 && text.length === 0) count = 0;
  else if (start < 0 || start >= text.length) failLastStart(call);
  const first = start - count + 1;
  if (first < 0 || count < 0 || first + count > text.length) failLastCount(call);
  // An empty value occurs at the end of the part searched.
  if (needle === '') return first + count;
  if (comparison < 4) return cultureLastIndexOf(text, needle, first, first + count, cultureOf(call, comparison));
  const [haystack, target] = ordinalForms(text.slice(first, first + count), needle, comparison);
  const found = haystack.lastIndexOf(target);
  return found === -1 ? -1 : first + found;
}

const NORMALIZATION_FORMS = new Map<number, 'NFC' | 'NFD' | 'NFKC' | 'NFKD'>([
  [1, 'NFC'],
  [2, 'NFD'],
  [5, 'NFKC'],
  [6, 'NFKD'],
]);

/**
 * The text in a normalization form (FormC when none is given), by the host's Unicode data. .NET rejects a lone
 * surrogate, which the host would keep, and with `InvariantGlobalization` it has no Unicode data and returns the text.
 */
function normalizedText(call: NativeCall, text: string, form: unknown, parameter: string): string {
  const hostForm = NORMALIZATION_FORMS.get((form as number | undefined) ?? 1);
  if (!hostForm) fail('System.ArgumentException', 'Invalid or unsupported normalization form.', 'normalizationForm');
  if (cultureSettingsOf(call.frame.runtime).isGlobalizationInvariant) return text;
  if (!text.isWellFormed()) fail('System.ArgumentException', 'String contains invalid Unicode code points.', parameter);
  return text.normalize(hostForm);
}

function failLastStart(call: NativeCall): never {
  return failOutOfRange(
    call,
    'startIndex',
    'Index was out of range. Must be non-negative and less than the size of the collection.'
  );
}

function failLastCount(call: NativeCall): never {
  return failOutOfRange(
    call,
    'count',
    'Count must be positive and count must refer to a location within the string/array/collection.'
  );
}

/** `CharEnumerator`'s state: the text and the position before the current character. */
class CharEnumeratorState implements NativeState {
  position = -1;

  constructor(readonly text: string) {}

  references(): Value[] {
    return [];
  }
}

defineNatives({
  'System.CharEnumerator.MoveNext': (_call, receiver) => {
    const state = (receiver as CsObject).native as CharEnumeratorState;
    if (state.position < state.text.length) state.position++;
    return state.position < state.text.length;
  },
  'System.CharEnumerator.get_Current': (_call, receiver) => {
    const state = (receiver as CsObject).native as CharEnumeratorState;
    if (state.position < 0) fail('System.InvalidOperationException', 'Enumeration has not started. Call MoveNext.');
    if (state.position >= state.text.length) fail('System.InvalidOperationException', 'Enumeration already finished.');
    return state.text.charCodeAt(state.position);
  },
  'System.CharEnumerator.Reset': (_call, receiver) => {
    ((receiver as CsObject).native as CharEnumeratorState).position = -1;
    return;
  },
  'System.CharEnumerator.Dispose': () => {},
  'System.CharEnumerator.Clone': (_call, receiver) => receiver,
});

// ---- Char ----

const CHAR = 'System.Char';
const charTest =
  (test: (char: string) => boolean, unit: 'scalar' | 'codeUnit' = 'scalar'): NativeMethod =>
  (_call, _receiver, args) => {
    if (args.length === 1) return test(String.fromCodePoint(args[0] as number));
    return test(charOfString(args[0] as Value, args[1] as number, unit));
  };

/**
 * The character at an index of a string that `char.IsDigit(s, index)` and its kin test: for a Unicode category, a
 * surrogate pair there is one character, as .NET classifies it; the surrogate and ASCII tests read one code unit.
 */
export function charOfString(text: Value, index: number, unit: 'scalar' | 'codeUnit'): string {
  if (text === undefined) failNull('s');
  if (index < 0 || index >= (text as string).length)
    fail('System.ArgumentOutOfRangeException', 'Specified argument was out of the range of valid values.', 'index');
  return unit === 'scalar'
    ? String.fromCodePoint((text as string).codePointAt(index) as number)
    : (text as string).charAt(index);
}

function isSurrogatePair(high: number, low: number): boolean {
  return high >= 0xd8_00 && high <= 0xdb_ff && low >= 0xdc_00 && low <= 0xdf_ff;
}

defineNatives({
  [`${CHAR}.ToString()`]: (_call, receiver) => String.fromCodePoint(unboxed(receiver) as number),
  [`${CHAR}.ToString(char)`]: (_call, _receiver, [value]) => String.fromCodePoint(value as number),
  // `Equals(object)` receives a box, which must hold a char.
  [`${CHAR}.Equals`]: (_call, receiver, [other]) =>
    other instanceof CsBox
      ? specialOf(other.type) === 'char' && unboxed(receiver) === other.value
      : unboxed(receiver) === other,
  [`${CHAR}.GetHashCode`]: (_call, receiver) => {
    const code = unboxed(receiver) as number;
    return code | (code << 16);
  },
  [`${CHAR}.CompareTo`]: (_call, receiver, [other]) => {
    if (other === undefined) return 1;
    checkComparedType(other as Value, 'char', 'Char');
    return (unboxed(receiver) as number) - (unboxed(other as Value) as number);
  },
  [`${CHAR}.IsDigit`]: charTest((char) => /\p{Nd}/u.test(char)),
  [`${CHAR}.IsLetter`]: charTest((char) => /\p{L}/u.test(char)),
  [`${CHAR}.IsLetterOrDigit`]: charTest((char) => /[\p{L}\p{Nd}]/u.test(char)),
  [`${CHAR}.IsLower`]: charTest((char) => /\p{Ll}/u.test(char)),
  [`${CHAR}.IsUpper`]: charTest((char) => /\p{Lu}/u.test(char)),
  [`${CHAR}.IsNumber`]: charTest((char) => /\p{N}/u.test(char)),
  [`${CHAR}.IsPunctuation`]: charTest((char) => /\p{P}/u.test(char)),
  [`${CHAR}.IsSymbol`]: charTest((char) => /\p{S}/u.test(char)),
  [`${CHAR}.IsSeparator`]: charTest((char) => /\p{Z}/u.test(char)),
  [`${CHAR}.IsControl`]: charTest((char) => /\p{Cc}/u.test(char)),
  [`${CHAR}.IsWhiteSpace`]: charTest((char) => WHITESPACE.test(char)),
  [`${CHAR}.IsSurrogate`]: charTest((char) => /[\uD800-\uDFFF]/.test(char), 'codeUnit'),
  [`${CHAR}.IsHighSurrogate`]: charTest((char) => /[\uD800-\uDBFF]/.test(char), 'codeUnit'),
  [`${CHAR}.IsLowSurrogate`]: charTest((char) => /[\uDC00-\uDFFF]/.test(char), 'codeUnit'),
  [`${CHAR}.IsAscii`]: charTest((char) => char.charCodeAt(0) < 128, 'codeUnit'),
  [`${CHAR}.IsAsciiDigit`]: charTest((char) => /[0-9]/.test(char), 'codeUnit'),
  [`${CHAR}.IsAsciiLetter`]: charTest((char) => /[A-Za-z]/.test(char), 'codeUnit'),
  [`${CHAR}.IsAsciiLetterOrDigit`]: charTest((char) => /[A-Za-z0-9]/.test(char), 'codeUnit'),
  [`${CHAR}.IsAsciiLetterLower`]: charTest((char) => /[a-z]/.test(char), 'codeUnit'),
  [`${CHAR}.IsAsciiLetterUpper`]: charTest((char) => /[A-Z]/.test(char), 'codeUnit'),
  [`${CHAR}.IsAsciiHexDigit`]: charTest((char) => /[0-9A-Fa-f]/.test(char)),
  [`${CHAR}.IsAsciiHexDigitLower`]: charTest((char) => /[0-9a-f]/.test(char), 'codeUnit'),
  [`${CHAR}.IsAsciiHexDigitUpper`]: charTest((char) => /[0-9A-F]/.test(char), 'codeUnit'),
  [`${CHAR}.IsSurrogatePair(char, char)`]: (_call, _receiver, [high, low]) =>
    isSurrogatePair(high as number, low as number),
  [`${CHAR}.IsSurrogatePair(string, int)`]: (_call, _receiver, [text, index]) => {
    charOfString(text as Value, index as number, 'codeUnit');
    const units = text as string;
    return (
      (index as number) + 1 < units.length &&
      isSurrogatePair(units.charCodeAt(index as number), units.charCodeAt((index as number) + 1))
    );
  },
  [`${CHAR}.IsBetween`]: (_call, _receiver, [value, low, high]) =>
    (value as number) >= (low as number) && (value as number) <= (high as number),
  [`${CHAR}.ToUpper`]: (call, _receiver, [value, culture]) =>
    caseMapped(value as number, true, casingArgument(call, culture as Value)),
  [`${CHAR}.ToUpperInvariant`]: (_call, _receiver, [value]) => caseMapped(value as number, true, 'invariant'),
  [`${CHAR}.ToLower`]: (call, _receiver, [value, culture]) =>
    caseMapped(value as number, false, casingArgument(call, culture as Value)),
  [`${CHAR}.ToLowerInvariant`]: (_call, _receiver, [value]) => caseMapped(value as number, false, 'invariant'),
  [`${CHAR}.GetNumericValue`]: (_call, _receiver, args) => {
    const [value, index] = args as Value[];
    const char = typeof value === 'string' ? value.charAt(index as number) : String.fromCharCode(value as number);
    return numericValueOf(char.charCodeAt(0));
  },
  [`${CHAR}.Parse`]: (_call, _receiver, [text]) => {
    if (text === undefined) failNull('s');
    if ((text as string).length !== 1) fail('System.FormatException', 'String must be exactly one character long.');
    return (text as string).charCodeAt(0);
  },
  [`${CHAR}.TryParse`]: (_call, _receiver, [text, result]) => {
    const ok = typeof text === 'string' && text.length === 1;
    (result as VariableReference).set(ok ? (text as string).charCodeAt(0) : 0);
    return ok;
  },
  [`${CHAR}.ConvertFromUtf32`]: (call, _receiver, [code]) => {
    const value = code as number;
    // A surrogate or a value past U+10FFFF is no Unicode scalar, which .NET rejects.
    if (value < 0 || value > 0x10_ff_ff || (value >= 0xd8_00 && value <= 0xdf_ff))
      failOutOfRange(
        call,
        'utf32',
        'A valid UTF32 value is between 0x000000 and 0x10ffff, inclusive, and should not include surrogate codepoint values (0x00d800 ~ 0x00dfff).'
      );
    return String.fromCodePoint(value);
  },
  [`${CHAR}.ConvertToUtf32(char, char)`]: (_call, _receiver, [high, low]) =>
    ((high as number) - 0xd8_00) * 0x4_00 + ((low as number) - 0xdc_00) + 0x1_00_00,
  [`${CHAR}.ConvertToUtf32(string, int)`]: (call, _receiver, [text, index]) => {
    if (text === undefined) failNull('s');
    const value = text as string;
    const position = index as number;
    if (position < 0 || position >= value.length)
      failOutOfRange(
        call,
        'index',
        'Index was out of range. Must be non-negative and less than the size of the collection.'
      );
    const code = value.charCodeAt(position);
    const invalid = (what: string): never =>
      fail(
        'System.ArgumentException',
        `Found a ${what} at index: ${position}. The input may not be in this encoding, or may not contain valid Unicode (UTF-16) characters.`,
        's'
      );
    if (code >= 0xdc_00 && code <= 0xdf_ff) invalid('low surrogate char without a preceding high surrogate');
    if (code < 0xd8_00 || code > 0xdb_ff) return code;
    const next = value.charCodeAt(position + 1);
    if (!(next >= 0xdc_00 && next <= 0xdf_ff)) invalid('high surrogate char without a following low surrogate');
    return (code - 0xd8_00) * 0x4_00 + (next - 0xdc_00) + 0x1_00_00;
  },
});

/**
 * .NET's simple case mapping of a character, which keeps one character: `ß` stays as JavaScript's `SS` would expand
 * it, and `İ` lowers to `i` without JavaScript's combining dot.
 */
export function caseMapped(code: number, upper: boolean, casing: Casing = 'cultural'): number {
  // The invariant culture keeps the dotless i and the dotted capital I, whose case pairs belong to Turkish.
  if (casing === 'invariant' && code === (upper ? DOTLESS_I : DOTTED_CAPITAL_I)) return code;
  const char = String.fromCharCode(code);
  const mapped = upper ? char.toUpperCase() : char.toLowerCase();
  if (mapped.length === 1) return mapped.charCodeAt(0);
  return !upper && /^.\p{M}+$/u.test(mapped) ? mapped.charCodeAt(0) : code;
}

/** Maps each character of a text as `ToUpper` and `ToLower` do, without JavaScript's context-sensitive rules. */
export function caseMappedText(text: string, upper: boolean, casing: Casing = 'cultural'): string {
  let result = '';
  for (let index = 0; index < text.length; index++)
    result += String.fromCharCode(caseMapped(text.charCodeAt(index), upper, casing));
  return result;
}

/** The case rules of a culture: the invariant culture's, or ja-JP's, which follow Unicode's. */
export type Casing = 'invariant' | 'cultural';

/**
 * The casing of a `ToUpper` or `ToLower` call: its CultureInfo's, or the current culture's when it takes none or, for
 * string's, null; char's rejects a null culture.
 */
function casingArgument(call: NativeCall, culture: Value): Casing {
  const takesCulture = call.method.parameters.some((parameter) => parameter.name === 'culture');
  if (takesCulture && culture === undefined && call.method.owner.name === 'Char') failNull('culture');
  return casingOf(providerCulture(call.frame.runtime, culture, 'number'));
}

export function casingOf(culture: Culture): Casing {
  return culture.isInvariant ? 'invariant' : 'cultural';
}

const DOTLESS_I = 0x1_31;
const DOTTED_CAPITAL_I = 0x1_30;
const LONG_S = 0x1_7f;

/** A text as `OrdinalIgnoreCase` compares it: uppercased, except that no other letter becomes an ASCII one. */
function ordinalUpper(text: string): string {
  let result = '';
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    result += String.fromCharCode(code === DOTLESS_I || code === LONG_S ? code : caseMapped(code, true));
  }
  return result;
}

/**
 * The Unicode numeric value of a character that `char.GetNumericValue` gives: a decimal digit of any script, and the
 * common fractions, Roman numerals, circled numbers, superscripts, and subscripts; -1 for others.
 */
export function numericValueOf(code: number): number {
  const char = String.fromCharCode(code);
  if (/\p{Nd}/u.test(char)) {
    // Each script's digits run from 0 to 9 in consecutive code units.
    let zero = code;
    while (zero > code - 9 && /\p{Nd}/u.test(String.fromCharCode(zero - 1))) zero--;
    return (code - zero) % 10;
  }
  const special = NUMERIC_VALUES.get(code);
  if (special !== undefined) return special;
  for (const [start, end, first] of NUMERIC_RANGES) if (code >= start && code <= end) return first + code - start;
  return -1;
}

const NUMERIC_VALUES = new Map<number, number>([
  [0xbc, 0.25],
  [0xbd, 0.5],
  [0xbe, 0.75],
  [0xb9, 1],
  [0xb2, 2],
  [0xb3, 3],
  [0x20_70, 0],
  [0x30_07, 0],
  [0x21_50, 1 / 7],
  [0x21_51, 1 / 9],
  [0x21_52, 0.1],
  [0x21_53, 1 / 3],
  [0x21_54, 2 / 3],
  [0x21_55, 0.2],
  [0x21_56, 0.4],
  [0x21_57, 0.6],
  [0x21_58, 0.8],
  [0x21_59, 1 / 6],
  [0x21_5a, 5 / 6],
  [0x21_5b, 0.125],
  [0x21_5c, 0.375],
  [0x21_5d, 0.625],
  [0x21_5e, 0.875],
  [0x21_6c, 50],
  [0x21_6d, 100],
  [0x21_6e, 500],
  [0x21_6f, 1000],
  [0x21_7c, 50],
  [0x21_7d, 100],
  [0x21_7e, 500],
  [0x21_7f, 1000],
]);

/** Runs of characters whose values count up from a first value: [first code, last code, first value]. */
const NUMERIC_RANGES: [number, number, number][] = [
  [0x20_74, 0x20_79, 4],
  [0x20_80, 0x20_89, 0],
  [0x21_60, 0x21_6b, 1],
  [0x21_70, 0x21_7b, 1],
  [0x24_60, 0x24_73, 1],
  [0x24_74, 0x24_87, 1],
  [0x24_88, 0x24_9b, 1],
  [0x27_76, 0x27_7f, 1],
];

// ---- StringComparer ----

const STRING_COMPARER = 'System.StringComparer';

/** The StringComparer of each StringComparison, one object per kind as .NET's properties return. */
const stringComparers = new WeakMap<object, Map<number, CsObject>>();

function stringComparer(call: NativeCall, comparison: number): CsObject {
  let byKind = stringComparers.get(call.frame.runtime);
  if (!byKind) {
    byKind = new Map();
    stringComparers.set(call.frame.runtime, byKind);
  }
  let comparer = byKind.get(comparison);
  if (!comparer) {
    comparer = new CsObject(libraryType(call, STRING_COMPARER), []);
    comparer.native = comparison;
    byKind.set(comparison, comparer);
  }
  return comparer;
}

/** A comparer of `StringComparer.Create`, which compares by a culture's collation, ignoring case or not. */
interface CultureComparer {
  /** `StringComparison.CurrentCulture` or `CurrentCultureIgnoreCase`, standing for a culture comparison. */
  comparison: number;
  culture: Culture;
}

/** A comparer's `StringComparison`, and the culture of one made for a culture. */
function comparerOf(receiver: Value): { comparison: number; culture?: Culture } {
  const native = (receiver as CsObject).native as number | CultureComparer;
  return typeof native === 'number' ? { comparison: native } : native;
}

/**
 * A comparer of a culture's collation, ignoring case or not: `StringComparer.Create`'s, and `CurrentCulture`'s, which
 * .NET makes anew at each read for the current culture then, so a later change of the culture leaves it as it was.
 */
function cultureComparer(call: NativeCall, culture: Culture, ignoreCase: boolean): CsObject {
  const comparer = new CsObject(libraryType(call, STRING_COMPARER), []);
  comparer.native = { comparison: ignoreCase ? 1 : 0, culture } satisfies CultureComparer;
  return comparer;
}

/** Whether two comparers compare alike: the same comparison, and for a culture's, the same culture. */
function sameComparer(a: Value, b: Value): boolean {
  if (!(b instanceof CsObject) || b.type.symbol.fullName !== STRING_COMPARER) return false;
  const [x, y] = [comparisonOf(a), comparisonOf(b)];
  return x.comparison === y.comparison && x.culture?.name === y.culture?.name;
}

/** A comparer's comparison, where one made for the invariant culture is `InvariantCulture`'s, as .NET compares them. */
function comparisonOf(receiver: Value): { comparison: number; culture?: Culture } {
  const comparer = comparerOf(receiver);
  if (comparer.culture?.isInvariant) return { comparison: comparer.comparison + 2 };
  return comparer;
}

defineNatives({
  [`${STRING_COMPARER}.get_CurrentCulture`]: (call) => cultureComparer(call, currentCulture(call.frame.runtime), false),
  [`${STRING_COMPARER}.get_CurrentCultureIgnoreCase`]: (call) =>
    cultureComparer(call, currentCulture(call.frame.runtime), true),
  [`${STRING_COMPARER}.get_InvariantCulture`]: (call) => stringComparer(call, 2),
  [`${STRING_COMPARER}.get_InvariantCultureIgnoreCase`]: (call) => stringComparer(call, 3),
  [`${STRING_COMPARER}.get_Ordinal`]: (call) => stringComparer(call, 4),
  [`${STRING_COMPARER}.get_OrdinalIgnoreCase`]: (call) => stringComparer(call, 5),
  [`${STRING_COMPARER}.FromComparison`]: (call, _receiver, [comparison]) => {
    const kind = comparison as number;
    if (kind < 0 || kind > 5)
      fail(
        'System.ArgumentException',
        'The string comparison type passed in is currently not supported.',
        'comparisonType'
      );
    if (kind < 2) return cultureComparer(call, currentCulture(call.frame.runtime), kind === 1);
    return stringComparer(call, kind);
  },
  [`${STRING_COMPARER}.Create`]: (call, _receiver, [culture, ignoreCase]) => {
    const cultureInfo = culture as Value;
    if (!isCultureInfo(cultureInfo)) return failNull('culture');
    return cultureComparer(call, cultureInfo.native.culture, ignoreCase as boolean);
  },
  // The overloads of `object` compare two strings as the string ones do, and other objects as they compare themselves.
  [`${STRING_COMPARER}.Compare`]: (call, receiver, [a, b]) => {
    if (a === undefined) return b === undefined ? 0 : -1;
    if (b === undefined) return 1;
    // A string made as the program runs is a wrapper, which is a string as much as a literal is.
    if (!isString(a) || !isString(b)) return defaultCompare(evaluatorOf(call), a as Value, b as Value, call.frame);
    const { comparison, culture } = comparerOf(receiver);
    return compareWith(call, stringText(a), stringText(b), comparison, culture);
  },
  [`${STRING_COMPARER}.Equals(object?)`]: (_call, receiver, [other]) => sameComparer(receiver, other as Value),
  // A comparer's own hash code: .NET's mixes the comparison with the culture's name, both of which equal comparers share.
  [`${STRING_COMPARER}.GetHashCode()`]: (_call, receiver) => {
    const { comparison, culture } = comparisonOf(receiver);
    return (primitiveHash(culture?.name ?? '') ?? 0) ^ comparison;
  },
  [`${STRING_COMPARER}.Equals`]: (call, receiver, args) => {
    const [a, b] = args as Value[];
    if (a === undefined || b === undefined) return a === b;
    if (!isString(a) || !isString(b)) return valuesEqual(evaluatorOf(call), a, b, call.frame);
    const { comparison, culture } = comparerOf(receiver);
    return equalsWith(call, stringText(a), stringText(b), comparison, culture);
  },
  [`${STRING_COMPARER}.GetHashCode`]: (call, receiver, [text]) => {
    if (text === undefined) failNull('obj');
    if (!isString(text)) return hashOf(evaluatorOf(call), text as Value, call.frame);
    const plain = stringText(text);
    const comparison = comparisonIn(call, comparerOf(receiver).comparison);
    if (comparison === 4) return primitiveHash(plain) ?? 0;
    if (comparison === 5) return primitiveHash(ordinalUpper(plain)) ?? 0;
    return primitiveHash(cultureHashKey(plain)) ?? 0;
  },
});

// ---- StringBuilder ----

const BUILDER = 'System.Text.StringBuilder';

/** A StringBuilder's text, which `Append` and the other methods change in place, and the chunks that hold it in .NET. */
class BuilderState implements NativeState {
  readonly chunks: BuilderChunks;

  constructor(
    public text: string,
    capacity: number
  ) {
    this.chunks = new BuilderChunks(capacity, text.length);
  }

  references(): Value[] {
    return [];
  }

  /** The trace shows a builder as its text, as the Java trace shows a StringBuilder. */
  displayText(): string {
    return this.text;
  }

  append(text: string): void {
    this.text += text;
    this.chunks.append(text.length);
  }

  insert(index: number, text: string): void {
    this.text = this.text.slice(0, index) + text + this.text.slice(index);
    this.chunks.insert(index, text.length);
  }

  remove(start: number, length: number): void {
    this.text = this.text.slice(0, start) + this.text.slice(start + length);
    this.chunks.remove(start, length);
  }

  setLength(length: number): void {
    this.text = this.text.slice(0, length).padEnd(length, '\0');
    this.chunks.setLength(length);
  }

  replace(oldValue: string, newValue: string, start: number, count: number, charge: (work: number) => void): void {
    this.text = this.chunks.replace(this.text, oldValue, newValue, start, count, charge);
  }
}

function builder(receiver: Value): BuilderState {
  return (receiver as CsObject).native as BuilderState;
}

function append(call: NativeCall, receiver: Value, text: string): Value {
  const state = builder(receiver);
  reserve(call, state, text.length);
  state.append(text);
  return receiver;
}

/** Checks the length a builder grows to and charges its work before the new text is built, as .NET checks first. */
function reserve(call: NativeCall, state: BuilderState, added: number, work = added): void {
  call.frame.runtime.allocateString(state.text.length + added, work);
}

/** The non-overlapping occurrences of a text in a range of a builder's text. */
function occurrencesIn(text: string, value: string, start: number, count: number): number {
  const range = text.slice(start, start + count);
  let occurrences = 0;
  for (let index = range.indexOf(value); index !== -1; index = range.indexOf(value, index + value.length))
    occurrences++;
  return occurrences;
}

defineNatives({
  [`${BUILDER}..ctor()`]: (_call, receiver) => setBuilder(receiver, '', 0),
  [`${BUILDER}..ctor(int)`]: (call, receiver, [capacity]) => {
    if ((capacity as number) < 0) failNegative(call, 'capacity', capacity as number);
    return setBuilder(receiver, '', capacity as number);
  },
  [`${BUILDER}..ctor(string?)`]: (_call, receiver, [text]) =>
    setBuilder(receiver, (text as string | undefined) ?? '', 0),
  [`${BUILDER}..ctor(string?, int)`]: (call, receiver, [text, capacity]) => {
    if ((capacity as number) < 0) failNegative(call, 'capacity', capacity as number);
    return setBuilder(receiver, (text as string | undefined) ?? '', capacity as number);
  },
  [`${BUILDER}.get_Length`]: (_call, receiver) => builder(receiver).text.length,
  [`${BUILDER}.set_Length`]: (call, receiver, [length]) => {
    if ((length as number) < 0) failNegative(call, 'value', length as number);
    const state = builder(receiver);
    reserve(call, state, Math.max(0, (length as number) - state.text.length));
    state.setLength(length as number);
    return;
  },
  [`${BUILDER}.get_Capacity`]: (_call, receiver) => builder(receiver).chunks.capacity,
  // A builder made here has no maximum below int.MaxValue, since no constructor that sets one is offered.
  [`${BUILDER}.get_MaxCapacity`]: () => 2_147_483_647,
  [`${BUILDER}.EnsureCapacity`]: (call, receiver, [capacity]) => {
    const state = builder(receiver);
    if ((capacity as number) < 0) failNegative(call, 'capacity', capacity as number);
    if (state.chunks.capacity < (capacity as number)) state.chunks.setCapacity(capacity as number);
    return state.chunks.capacity;
  },
  [`${BUILDER}.CopyTo`]: (call, receiver, args) => {
    const { text } = builder(receiver);
    copyTextTo(call, text, args as Value[], (target, from, to, length) => {
      if (to < 0) failNegative(call, 'destinationIndex', to);
      if (to > target.values.length - length)
        fail(
          'System.ArgumentException',
          'Either offset did not refer to a position in the string, or there is an insufficient length of destination character array.'
        );
      if (from < 0 || from > text.length)
        failOutOfRange(
          call,
          'sourceIndex',
          'Index was out of range. Must be non-negative and less than or equal to the size of the collection.'
        );
      if (from > text.length - length)
        fail('System.ArgumentException', 'Source string was not long enough. Check sourceIndex and count.');
    });
    return;
  },
  [`${BUILDER}.set_Capacity`]: (call, receiver, [capacity]) => {
    const state = builder(receiver);
    if ((capacity as number) < 0) failNegative(call, 'value', capacity as number);
    if ((capacity as number) < state.text.length)
      failOutOfRange(call, 'value', 'capacity was less than the current size.');
    state.chunks.setCapacity(capacity as number);
    return;
  },
  [`${BUILDER}.get_Item`]: (_call, receiver, [index]) => {
    const { text } = builder(receiver);
    if ((index as number) < 0 || (index as number) >= text.length)
      fail('System.IndexOutOfRangeException', 'Index was outside the bounds of the array.');
    return text.charCodeAt(index as number);
  },
  [`${BUILDER}.set_Item`]: (call, receiver, [index, char]) => {
    const state = builder(receiver);
    if ((index as number) < 0 || (index as number) >= state.text.length)
      failOutOfRange(
        call,
        'index',
        'Index was out of range. Must be non-negative and less than the size of the collection.'
      );
    state.text =
      state.text.slice(0, index as number) +
      String.fromCodePoint(char as number) +
      state.text.slice((index as number) + 1);
    return;
  },
  [`${BUILDER}.Append`]: (call, receiver, args) => {
    const parameters = call.method.parameters;
    if (parameters.length === 2 && specialOf(parameters[0].type) === 'char') {
      const count = args[1] as number;
      if (count < 0) failNegative(call, 'repeatCount', count);
      reserve(call, builder(receiver), count, 0);
      return append(call, receiver, String.fromCodePoint(args[0] as number).repeat(count));
    }
    if (parameters.length === 3) return appendRange(call, receiver, args as Value[]);
    const value = args[0] as Value;
    if (parameters[0].type.kind === 'array') return append(call, receiver, charsOf(value).join(''));
    if (value instanceof CsObject && value.native instanceof BuilderState)
      return append(call, receiver, value.native.text);
    return append(call, receiver, textOf(call, value, parameterType(call, 0)));
  },
  // `AppendLine` appends its text and the new line separately, which the chunks can tell apart.
  [`${BUILDER}.AppendLine`]: (call, receiver, args) =>
    append(call, append(call, receiver, (args[0] as string | undefined) ?? ''), '\n'),
  [`${BUILDER}.AppendFormat`]: (call, receiver, args) => append(call, receiver, formatCall(call, args as Value[])),
  [`${BUILDER}.AppendJoin`]: (call, receiver, args) => {
    const separator =
      typeof args[0] === 'number' ? String.fromCodePoint(args[0]) : ((args[0] as string | undefined) ?? '');
    return append(call, receiver, joinValues(call, separator, args as Value[]));
  },
  [`${BUILDER}.Clear`]: (_call, receiver) => {
    builder(receiver).setLength(0);
    return receiver;
  },
  [`${BUILDER}.Equals`]: (_call, receiver, [other]) =>
    other instanceof CsObject && other.native instanceof BuilderState && other.native.text === builder(receiver).text,
  [`${BUILDER}.Insert`]: (call, receiver, args) => {
    const state = builder(receiver);
    const index = args[0] as number;
    const isRepeated = call.method.parameters.length === 3;
    if (isRepeated && (args[2] as number) < 0) failNegative(call, 'count', args[2] as number);
    if (index < 0 || index > state.text.length)
      failOutOfRange(
        call,
        'index',
        'Index was out of range. Must be non-negative and less than or equal to the size of the collection.'
      );
    const text = insertedText(call, state, args as Value[], isRepeated);
    reserve(call, state, text.length);
    state.insert(index, text);
    return receiver;
  },
  [`${BUILDER}.Remove`]: (call, receiver, [start, length]) => {
    const state = builder(receiver);
    if ((start as number) < 0) failNegative(call, 'startIndex', start as number);
    if ((length as number) < 0) failNegative(call, 'length', length as number);
    if ((start as number) + (length as number) > state.text.length)
      failOutOfRange(
        call,
        'length',
        'Index was out of range. Must be non-negative and less than or equal to the size of the collection.'
      );
    state.remove(start as number, length as number);
    return receiver;
  },
  [`${BUILDER}.Replace(char, char)`]: (call, receiver, [from, to]) => {
    const state = builder(receiver);
    reserve(call, state, 0, state.text.length);
    state.text = state.text.replaceAll(String.fromCodePoint(from as number), String.fromCodePoint(to as number));
    return receiver;
  },
  [`${BUILDER}.Replace(string, string?)`]: (call, receiver, [from, to]) => {
    if (from === undefined) failNull('oldValue');
    if (from === '') fail('System.ArgumentException', 'The value cannot be an empty string.', 'oldValue');
    const state = builder(receiver);
    replaceIn(call, state, from as string, (to as string | undefined) ?? '', 0, state.text.length);
    return receiver;
  },
  [`${BUILDER}.Replace(char, char, int, int)`]: (call, receiver, [from, to, start, count]) => {
    const state = builder(receiver);
    const [before, middle, after] = builderRange(call, state.text, start as number, count as number);
    reserve(call, state, 0, middle.length);
    state.text = `${before}${middle.replaceAll(String.fromCodePoint(from as number), String.fromCodePoint(to as number))}${after}`;
    return receiver;
  },
  [`${BUILDER}.Replace(string, string?, int, int)`]: (call, receiver, [from, to, start, count]) => {
    const state = builder(receiver);
    builderRange(call, state.text, start as number, count as number);
    if (from === undefined) failNull('oldValue');
    if (from === '') fail('System.ArgumentException', 'The value cannot be an empty string.', 'oldValue');
    replaceIn(call, state, from as string, (to as string | undefined) ?? '', start as number, count as number);
    return receiver;
  },
  [`${BUILDER}.ToString()`]: (_call, receiver) => builder(receiver).text,
  [`${BUILDER}.ToString(int, int)`]: (call, receiver, [start, length]) => {
    const { text } = builder(receiver);
    if ((start as number) < 0) failOutOfRange(call, 'startIndex', 'StartIndex cannot be less than zero.');
    if ((length as number) < 0) failOutOfRange(call, 'length', 'Length cannot be less than zero.');
    if ((start as number) + (length as number) > text.length)
      failOutOfRange(call, 'length', 'Index and length must refer to a location within the string.');
    return text.slice(start as number, (start as number) + (length as number));
  },
});

function replaceIn(
  call: NativeCall,
  state: BuilderState,
  from: string,
  to: string,
  start: number,
  count: number
): void {
  // The scan of the range is charged before it runs, and the growth it finds before the text is built.
  reserve(call, state, 0, count);
  const growth = occurrencesIn(state.text, from, start, count) * (to.length - from.length);
  reserve(call, state, Math.max(0, growth));
  const meter = new MeteredText(call.frame.runtime);
  state.replace(from, to, start, count, (work) => meter.read(work));
  meter.settle();
}

function setBuilder(receiver: Value, text: string, capacity: number): Value {
  (receiver as CsObject).native = new BuilderState(text, capacity);
  return undefined;
}

/** A new StringBuilder holding a text, as a StringWriter gives the one it writes into. */
export function newStringBuilder(call: NativeCall, text: string): CsObject {
  const object = new CsObject(libraryType(call, BUILDER), []);
  setBuilder(object, text, 0);
  return object;
}

/** Appends to a StringBuilder as its `Append` does. */
export function appendToBuilder(call: NativeCall, target: CsObject, text: string): void {
  append(call, target, text);
}

export function builderText(target: CsObject): string {
  return builder(target).text;
}

export { evaluatorOf };

/** The text before, inside, and after the range of `StringBuilder.Replace`, whose occurrences must lie inside it. */
function builderRange(call: NativeCall, text: string, start: number, count: number): [string, string, string] {
  const message = 'Index was out of range. Must be non-negative and less than or equal to the size of the collection.';
  if (start < 0 || start > text.length) failOutOfRange(call, 'startIndex', message);
  if (count < 0 || start + count > text.length) failOutOfRange(call, 'count', message);
  return [text.slice(0, start), text.slice(start, start + count), text.slice(start + count)];
}

/** `String.Compare(strA, indexA, strB, indexB, length)`, which compares a range of each string. */
function compareRanges(call: NativeCall, args: Parameters<NativeMethod>[2]): number {
  const [strA, indexA, strB, indexB, length] = args as [string | undefined, number, string | undefined, number, number];
  const message = 'Index was out of range. Must be non-negative and less than the size of the collection.';
  if (length < 0) failOutOfRange(call, 'length', 'Length cannot be less than zero.');
  if (indexA < 0) failOutOfRange(call, 'indexA', message);
  if (indexB < 0) failOutOfRange(call, 'indexB', message);
  // CompareInfo.Compare accepts a null string only with an empty range at 0, and orders it before any other.
  if (strA === undefined ? indexA !== 0 || length !== 0 : indexA > strA.length) failOutOfRange(call, 'indexA', message);
  if (strB === undefined ? indexB !== 0 || length !== 0 : indexB > strB.length) failOutOfRange(call, 'indexB', message);
  if (strA === undefined) return strB === undefined ? 0 : -1;
  if (strB === undefined) return 1;
  return compareWith(call, strA.slice(indexA, indexA + length), strB.slice(indexB, indexB + length), 0);
}

/** `StringBuilder.Append(string value, int startIndex, int count)`. */
function appendRange(call: NativeCall, receiver: Value, args: Value[]): Value {
  const [start, count] = [args[1] as number, args[2] as number];
  if (start < 0) failNegative(call, 'startIndex', start);
  if (count < 0) failNegative(call, 'count', count);
  if (args[0] === undefined) {
    if (start === 0 && count === 0) return receiver;
    failNull('value');
  }
  const value = args[0] as string;
  if (count === 0) return receiver;
  if (start > value.length - count)
    failOutOfRange(call, 'startIndex', 'Index and length must refer to a location within the string.');
  return append(call, receiver, value.slice(start, start + count));
}

/** The text that `StringBuilder.Insert` inserts, reserving room for a repeated one before building it. */
function insertedText(call: NativeCall, state: BuilderState, args: Value[], isRepeated: boolean): string {
  if (isRepeated) {
    const value = (args[1] as string | undefined) ?? '';
    reserve(call, state, value.length * (args[2] as number), 0);
    return value.repeat(args[2] as number);
  }
  const type = call.method.parameters[1].type;
  if (type.kind === 'named' && specialOf(type) === 'char') return String.fromCodePoint(args[1] as number);
  if (type.kind === 'array') return charsOf(args[1] as Value).join('');
  return textOf(call, args[1] as Value, parameterType(call, 1));
}
