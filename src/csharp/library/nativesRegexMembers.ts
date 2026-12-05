import { defineNatives, type NativeCall } from '../natives';
import { type CsObject, type CsString, stringText, type Value } from '../values';
import {
  allMatches,
  type CompiledPattern,
  groupOf,
  inputOf,
  listOf,
  type MatchState,
  NAMESPACE,
  OPTION,
  patternOf,
  REGEX,
  regexOf,
} from './nativesRegex';
import { TICKS_PER_MILLISECOND, timeSpan } from './nativesTime';
import { failNull, failOutOfRange, libraryType, newArray, nullReference, refOf } from './support';

// Regex's members about its groups and settings, and GroupCollection's dictionary members.

/** .NET's default `Regex.CacheSize`, which only sizes .NET's cache of static patterns. */
const DEFAULT_CACHE_SIZE = 15;

/** Each run's `Regex.CacheSize`: patterns are kept for the whole run here, so the size only reads back. */
const cacheSizes = new WeakMap<object, number>();

/** Whether a pattern names a group, so that `GroupNumberFromName` looks names up instead of reading numbers. */
function hasNamedGroups(compiled: CompiledPattern): boolean {
  return compiled.names.some((name, number) => name !== String(number));
}

/**
 * `GroupNumberFromName`: a group's number by its name, or -1. Without named groups, .NET reads the name as a number
 * of digits, so `01` is group 1; with them, only the names `GetGroupNames` lists count.
 */
function groupNumberOf(compiled: CompiledPattern, name: Value): number {
  if (name === undefined) failNull('name');
  const text = stringText(name as string | CsString);
  if (hasNamedGroups(compiled)) return compiled.names.indexOf(text);
  if (!/^\d+$/u.test(text)) return -1;
  const number = Number(text);
  return number < compiled.names.length ? number : -1;
}

/** The pattern that a GroupCollection's match was found by, which a failed match, as Match.Empty, has none of. */
function collectionPattern(collection: Value): CompiledPattern | undefined {
  return ((listOf(collection)[0] as CsObject).native as MatchState).compiled;
}

const count = (call: NativeCall, compiled: CompiledPattern, input: Value): number =>
  allMatches(call, compiled, inputOf(input)).length;

defineNatives({
  [`${REGEX}.get_CacheSize`]: (call) => cacheSizes.get(call.frame.runtime) ?? DEFAULT_CACHE_SIZE,
  [`${REGEX}.set_CacheSize`]: (call, _receiver, [value]) => {
    if ((value as number) < 0)
      failOutOfRange(call, 'value', 'Specified argument was out of the range of valid values.');
    cacheSizes.set(call.frame.runtime, value as number);
  },
  // Always false here, since a pattern with RightToLeft is rejected as unsupported when it is compiled.
  [`${REGEX}.get_RightToLeft`]: (_call, receiver) => (regexOf(receiver).options & OPTION.rightToLeft) !== 0,
  // No constructor here takes a timeout, so every Regex has .NET's default, which is infinite.
  [`${REGEX}.get_MatchTimeout`]: (call) => timeSpan(call, -TICKS_PER_MILLISECOND),
  [`${REGEX}.Count(string)`]: (call, receiver, [input]) => count(call, regexOf(receiver), input as Value),
  [`${REGEX}.Count(string, string)`]: (call, _receiver, [input, pattern]) => {
    inputOf(input as Value);
    return count(call, patternOf(call, pattern as Value), input as Value);
  },
  [`${REGEX}.Count(string, string, RegexOptions)`]: (call, _receiver, [input, pattern, options]) => {
    inputOf(input as Value);
    return count(call, patternOf(call, pattern as Value, options as Value), input as Value);
  },
  [`${REGEX}.GetGroupNumbers`]: (call, receiver) => {
    const { names } = regexOf(receiver);
    return newArray(
      call,
      libraryType(call, 'System.Int32'),
      names.map((_name, number) => number)
    );
  },
  [`${REGEX}.GroupNameFromNumber`]: (_call, receiver, [number]) => regexOf(receiver).names[number as number] ?? '',
  [`${REGEX}.GroupNumberFromName`]: (_call, receiver, [name]) => groupNumberOf(regexOf(receiver), name as Value),

  [`${NAMESPACE}.GroupCollection.get_Keys`]: (call, receiver) =>
    newArray(
      call,
      libraryType(call, 'System.String'),
      listOf(receiver).map((group) => groupOf(group).name)
    ),
  [`${NAMESPACE}.GroupCollection.get_Values`]: (call, receiver) =>
    newArray(call, libraryType(call, `${NAMESPACE}.Group`), [...listOf(receiver)]),
  [`${NAMESPACE}.GroupCollection.ContainsKey`]: (_call, receiver, [key]) => {
    if (key === undefined) failNull('name');
    // .NET asks the match's Regex, which Match.Empty has none of.
    const compiled = collectionPattern(receiver);
    if (!compiled) return nullReference();
    return groupNumberOf(compiled, key as Value) >= 0;
  },
  [`${NAMESPACE}.GroupCollection.TryGetValue`]: (_call, receiver, [key, value]) => {
    if (key === undefined) failNull('name');
    const compiled = collectionPattern(receiver);
    const number = compiled ? groupNumberOf(compiled, key as Value) : -1;
    const group = number >= 0 ? listOf(receiver)[number] : undefined;
    refOf(value).set(group);
    return group !== undefined;
  },
});
