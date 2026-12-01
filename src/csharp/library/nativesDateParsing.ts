import { type Culture, JA_JP, providerCulture, requireGregorian } from '../cultures';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { CsArray, type CsStruct, plainString, type Value } from '../values';
import { cultureDateText, dateParseArguments, dateTimeParseError, isUnreadDateForm } from './cultureDates';
import {
  type ExactDateFields,
  exactFailureMessage,
  isUniversalStandardFormat,
  parseExactDate,
  type WhiteSpaceStyles,
} from './exactDateParsing';
import {
  dateTime,
  daysInMonth,
  LOCAL,
  LOCAL_OFFSET_TICKS,
  localOffsetAt,
  nowTicks,
  partsOf,
  TICKS_PER_HOUR,
  TICKS_PER_MINUTE,
  ticksFromParts,
  WHITE_SPACE_STYLES,
} from './nativesTime';
import { fail, failNull, refOf, unsupportedCall } from './support';

/** The parsing of DateTime and DateTimeOffset, which read strings alike and differ in what they make of them. */

/** The ticks of a date as a string writes it, with the UTC offset that it has, if any. */
export interface ZonedTicks {
  ticks: bigint;
  offset?: bigint;
}

/** The largest UTC offset that .NET accepts, in either direction. */
export const MAX_OFFSET_TICKS = 14n * TICKS_PER_HOUR;

function localTicks(date: ZonedTicks): bigint {
  if (date.offset === undefined) return date.ticks;
  const universal = date.ticks - date.offset;
  return universal + localOffsetAt(universal + LOCAL_OFFSET_TICKS);
}

/**
 * `Parse`, `TryParse`, `ParseExact`, and `TryParseExact` of DateTime and DateTimeOffset, which read strings alike and
 * make their own values of what they read, or of nothing for a failed `Try` call.
 */
export function dateParsing(
  make: (call: NativeCall, date: ZonedTicks | undefined) => CsStruct,
  type: string
): Record<string, NativeMethod> {
  const strict =
    (parse: typeof parsedDate): NativeMethod =>
    (call, _receiver, args) => {
      const result = parse(call, args as Value[]);
      if (typeof result === 'string') fail('System.FormatException', result);
      return make(call, result);
    };
  const lenient =
    (parse: typeof parsedDate): NativeMethod =>
    (call, _receiver, args) => {
      const [text, format] = args as Value[];
      const isExact = call.method.name === 'TryParseExact';
      const result = text === undefined || (isExact && format === undefined) ? '' : parse(call, args as Value[]);
      const date = typeof result === 'string' ? undefined : result;
      refOf(args.at(-1) as Value).set(make(call, date));
      return date !== undefined;
    };
  return {
    [`${type}.Parse`]: strict(parsedDate),
    [`${type}.TryParse`]: lenient(parsedDate),
    [`${type}.ParseExact`]: strict(parsedExactDate),
    [`${type}.TryParseExact`]: lenient(parsedExactDate),
  };
}

/** The date of a `Parse` or `TryParse` call's string, or the message of the FormatException for it. */
function parsedDate(call: NativeCall, args: Value[]): ZonedTicks | string {
  const { text, culture } = dateParseArguments(call, args);
  if (text === undefined) failNull(call.method.parameters[0].name);
  const date = parseZonedDate(text, culture);
  if (date === undefined && isUnreadDateForm(text, culture))
    unsupportedCall(call, `日付の文字列 '${text}' の書き方の読み取り`);
  return date === undefined ? dateTimeParseError(text) : zoneChecked(text, date);
}

/** The date of a `ParseExact` or `TryParseExact` call's string, or the message of the FormatException for it. */
function parsedExactDate(call: NativeCall, args: Value[]): ZonedTicks | string {
  const { text, formats, culture, styles } = exactParseArguments(call, args);
  if (text === undefined) failNull(call.method.parameters[0].name);
  if (formats === undefined) {
    const name = call.method.parameters[1].name;
    if (name === 'format') failNull(name);
    fail('System.ArgumentNullException', 'String reference not set to an instance of a String.', name);
  }
  return parseExact(call, text, formats, culture, styles);
}

/** A date whose offset .NET accepts, or the message of the FormatException for one beyond 14 hours. */
function zoneChecked(text: string, date: ZonedTicks): ZonedTicks | string {
  if (date.offset !== undefined && (date.offset > MAX_OFFSET_TICKS || date.offset < -MAX_OFFSET_TICKS))
    return `The time zone offset of string '${text}' must be within plus or minus 14 hours.`;
  return date;
}

/** The string, the formats, the culture, and the white space styles of a `ParseExact` or `TryParseExact` call. */
function exactParseArguments(
  call: NativeCall,
  args: Value[]
): {
  text: string | undefined;
  formats: (string | undefined)[] | undefined;
  culture: Culture;
  styles: WhiteSpaceStyles;
} {
  const [text, formats, provider, style] = args as [string | undefined, Value, Value, number | undefined];
  const styles = style ?? 0;
  if ((styles & ~WHITE_SPACE_STYLES) !== 0) unsupportedCall(call, 'DateTimeStyles の AllowWhiteSpaces 以外の指定');
  return {
    text,
    formats:
      formats instanceof CsArray
        ? formats.values.map((format) => plainString(format) as string | undefined)
        : formats === undefined
          ? undefined
          : [formats as string],
    culture: providerCulture(call.frame.runtime, provider, 'dateTime'),
    styles: { leading: (styles & 1) !== 0, trailing: (styles & 2) !== 0, inner: (styles & 4) !== 0 },
  };
}

/**
 * The date of a string that one of the formats reads, or the message of .NET's FormatException for it: that of the
 * one format's failure, or a general one when several formats were given.
 */
function parseExact(
  call: NativeCall,
  text: string,
  formats: (string | undefined)[],
  culture: Culture,
  styles: WhiteSpaceStyles
): ZonedTicks | string {
  if (formats.length === 0) return 'No format specifiers were provided.';
  for (const format of formats) {
    if (format !== undefined && isUniversalStandardFormat(format))
      unsupportedCall(call, `${call.method.owner.name}.ParseExact の標準書式 "${format}"`);
    const result =
      format === undefined ? ({ kind: 'badFormatSpecifier' } as const) : parseExactDate(text, format, culture, styles);
    const date = 'kind' in result ? exactFailureMessage(text, result) : exactDate(call, text, result);
    if (typeof date !== 'string' || formats.length === 1 || ('kind' in result && result.kind === 'badFormatSpecifier'))
      return date;
  }
  return `String '${text}' was not recognized as a valid DateTime.`;
}

/**
 * The date of the fields that a format read, defaulting a date without a year, month, or day to today and the others
 * to the current year and January 1, as .NET's `CheckDefaultDateTime` does; or the message of the FormatException for
 * a date that does not exist, a weekday that is not the date's, or an offset beyond 14 hours.
 */
function exactDate(call: NativeCall, text: string, fields: ExactDateFields): ZonedTicks | string {
  const today = partsOf(nowTicks(call));
  let { year, month, day } = fields;
  if (year === undefined && month === undefined && day === undefined) ({ year, month, day } = today);
  else year ??= today.year;
  month ??= 1;
  day ??= 1;
  const { hour = 0, minute = 0, second = 0 } = fields;
  if (
    year < 1 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth(year, month) ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  )
    return `The DateTime represented by the string '${text}' is not supported in calendar 'System.Globalization.GregorianCalendar'.`;
  const ticks = ticksFromParts(year, month, day, hour, minute, second) + BigInt(fields.fraction);
  if (fields.dayOfWeek !== undefined && partsOf(ticks).dayOfWeek !== fields.dayOfWeek)
    return `String '${text}' was not recognized as a valid DateTime because the day of week was incorrect.`;
  if (fields.offsetMinutes === undefined) return { ticks };
  return zoneChecked(text, { ticks, offset: BigInt(fields.offsetMinutes) * TICKS_PER_MINUTE });
}

/**
 * The one grammar of `DateTime.Parse` and `TryParse`: a date `2024/3/5`, `2024-03-05`, ja-JP's `2024年3月5日`, or the
 * invariant culture's `3/5/2024`; then optionally a time `H:m[:s[.fffffff]]` (or `10時20分[30秒]`) after a space or
 * `T`; then optionally `Z` or a UTC offset (`+09`, `+0900`, `+09:00`), with or without a space before it, converted to
 * local time. A string outside it throws the FormatException .NET throws for a string it cannot read, though .NET
 * reads some such strings, such as ja-JP's `5/6/2024`, a time alone, and English month names.
 */
export function parseDate(text: string, culture: Culture): bigint | undefined {
  const date = parseZonedDate(text, culture);
  return date === undefined ? undefined : localTicks(date);
}

/** Reads a string as `parseDate` does, keeping the time it shows and its offset apart. */
function parseZonedDate(text: string, culture: Culture): ZonedTicks | undefined {
  if (culture !== JA_JP) {
    if (!culture.isInvariant) requireGregorian(culture);
    // Every culture reads the year-first ISO forms, with `T`, fractions, and zones; the invariant culture also its own
    // `MM/dd/yyyy` with them.
    const isoText = culture.isInvariant ? text.replace(/^(\s*)(\d{1,2})\/(\d{1,2})\/(\d{4})/, '$1$4/$2/$3') : text;
    const iso = parseDateParts(isoText);
    if (iso) return iso;
    return parseCultureDate(text, culture);
  }
  // ja-JP also reads the long date, as `2024年3月5日 10時20分`, with the weekday that the D and F formats write, which
  // must be the date's.
  let weekday: number | undefined;
  const normalized = text
    .replace(
      /^(\s*\d{4})年(\d{1,2})月(\d{1,2})日(?:\s*([日月火水木金土])曜日)?/,
      (_match, year: string, month: string, day: string, name?: string) => {
        if (name !== undefined) weekday = '日月火水木金土'.indexOf(name);
        return `${year}/${month}/${day}`;
      }
    )
    .replace(
      /(\d{1,2})時(\d{1,2})分(?:(\d{1,2})秒)?(\s*)$/,
      (_match, hour: string, minute: string, second: string | undefined, rest: string) =>
        `${hour}:${minute.padStart(2, '0')}${second === undefined ? '' : `:${second.padStart(2, '0')}`}${rest}`
    );
  return parseDateParts(normalized, weekday) ?? parseCultureDate(text, culture);
}

/** A date in the culture's numeric form, as `cultureDateText` reads it. */
function parseCultureDate(text: string, culture: Culture): ZonedTicks | undefined {
  const normalized = cultureDateText(text, culture);
  return normalized === undefined ? undefined : parseDateParts(normalized);
}

/** Reads `yyyy/M/d` or `yyyy-M-d` with an optional time and zone, with a weekday that must be the date's. */
function parseDateParts(normalized: string, weekday?: number): ZonedTicks | undefined {
  const match =
    /^\s*(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[ Tt](\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d{1,7}))?)?(?:\s*([Zz]|[+-]\d{2}(?::?\d{2})?))?)?\s*$/.exec(
      normalized
    );
  if (!match) return undefined;
  const [, year, month, day, hour = '0', minute = '0', second = '0', fraction = '', zone] = match;
  const offset = zone === undefined ? undefined : zone.toUpperCase() === 'Z' ? 0n : offsetTicks(zone);
  try {
    const whole = ticksFromParts(
      Number(year),
      Number(month),
      Number(day),
      Number(hour),
      Number(minute),
      Number(second)
    );
    // A fraction of a second has up to seven digits, one per tick (100 ns).
    const ticks = whole + BigInt(fraction.padEnd(7, '0') || '0');
    if (weekday !== undefined && partsOf(ticks).dayOfWeek !== weekday) return undefined;
    return { ticks, offset };
  } catch {
    return undefined;
  }
}

/** The ticks of a `+09:00`, `-0530`, `+09`, or similar UTC offset, whose minutes may be left out. */
function offsetTicks(zone: string): bigint {
  const sign = zone.startsWith('-') ? -1n : 1n;
  const digits = zone.slice(1).replace(':', '');
  return sign * (BigInt(digits.slice(0, 2)) * TICKS_PER_HOUR + BigInt(digits.slice(2) || '0') * TICKS_PER_MINUTE);
}

defineNatives({
  ...dateParsing((call, date) => {
    // A string with a zone gives its local time, and the others the time they show of an unspecified kind.
    if (date === undefined) return dateTime(call, 0n);
    return date.offset === undefined ? dateTime(call, date.ticks) : dateTime(call, localTicks(date), LOCAL);
  }, 'System.DateTime'),
});
