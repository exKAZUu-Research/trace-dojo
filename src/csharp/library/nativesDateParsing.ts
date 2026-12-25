import { type Culture, JA_JP } from '../cultures';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { type CsStruct, stringText, type Value } from '../values';
import { cultureDateText, dateParseArguments, dateTimeParseError } from './cultureDates';
import { exactDate } from './exactDates';
import {
  dateTime,
  LOCAL,
  LOCAL_OFFSET_TICKS,
  localOffsetAt,
  MAX_DATE_TICKS,
  partsOf,
  TICKS_PER_HOUR,
  TICKS_PER_MINUTE,
  ticksFromParts,
} from './nativesTime';
import { fail, failNull, refOf, unsupportedCall } from './support';

/** The ticks of a date as a string writes it, with the UTC offset that it has, if any. */
export interface ZonedTicks {
  ticks: bigint;
  offset?: bigint;
}

/** A date the grammar read, `invalid` for one it read whose date or time does not exist, or undefined. */
type ParsedDate = ZonedTicks | 'invalid' | undefined;

/** The largest UTC offset that .NET accepts, in either direction. */
const MAX_OFFSET_TICKS = 14n * TICKS_PER_HOUR;

function localTicks(date: ZonedTicks): bigint {
  if (date.offset === undefined) return date.ticks;
  const universal = date.ticks - date.offset;
  return universal + localOffsetAt(universal + LOCAL_OFFSET_TICKS);
}

/** A DateTime of a parsed date: a string with a zone gives its local time, and the others the time they show. */
function parsedDateTime(call: NativeCall, date: ZonedTicks | undefined): CsStruct {
  if (date === undefined) return dateTime(call, 0n);
  return date.offset === undefined ? dateTime(call, date.ticks) : dateTime(call, localTicks(date), LOCAL);
}

/**
 * A parsed date, or the message of the FormatException for one whose local time, as its zone converts it, leaves
 * DateTime's range.
 */
function inRange(result: ZonedTicks | string, text: Value): ZonedTicks | string {
  if (typeof result === 'string' || result.offset === undefined) return result;
  const ticks = localTicks(result);
  return ticks < 0n || ticks > MAX_DATE_TICKS
    ? `The DateTime represented by the string '${stringText(text as string)}' is out of range.`
    : result;
}

/** `Parse` and `TryParse` of DateTime, a default DateTime for a failed `TryParse`. */
function dateParsing(): Record<string, NativeMethod> {
  const make = parsedDateTime;
  const type = 'System.DateTime';
  const strict =
    (parse: typeof parsedDate): NativeMethod =>
    (call, _receiver, args) => {
      const result = inRange(parse(call, args as Value[]), args[0] as Value);
      if (typeof result === 'string') fail('System.FormatException', result);
      return make(call, result);
    };
  const lenient =
    (parse: typeof parsedDate): NativeMethod =>
    (call, _receiver, args) => {
      const [text] = args as Value[];
      const result = text === undefined ? '' : inRange(parse(call, args as Value[]), text);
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

/** ja-JP's long date's weekday, as `2024年3月5日 火曜日`, which the date before it must fall on. */
const LONG_DATE_WEEKDAY = /^(\s*\d{4}年\d{1,2}月\d{1,2}日)\s+[日月火水木金土]曜日/;

/** The date of a `Parse` or `TryParse` call's string, or the message of the FormatException for it. */
export function parsedDate(call: NativeCall, args: Value[]): ZonedTicks | string {
  const { text, culture } = dateParseArguments(call, args);
  if (text === undefined) failNull(call.method.parameters[0].name);
  const date = parseZonedDate(text, culture);
  if (typeof date === 'object') return zoneChecked(text, date);
  if (date === undefined) {
    // The long date's weekday, as the D and F formats write it, must be the date's own.
    if (culture === JA_JP && typeof parseZonedDate(text.replace(LONG_DATE_WEEKDAY, '$1'), culture) === 'object')
      return `String '${text}' was not recognized as a valid DateTime because the day of week was incorrect.`;
    // .NET reads no date without a digit, and reads some with one that the grammar does not.
    if (/\d/.test(text)) unsupportedCall(call, `日付の文字列 '${text}' の書き方の読み取り`);
  }
  return dateTimeParseError(text, culture);
}

/** The date of a `ParseExact` or `TryParseExact` call's string, or the message of the FormatException for it. */
function parsedExactDate(call: NativeCall, args: Value[]): ZonedTicks | string {
  const date = exactDate(call, args);
  return typeof date === 'string' ? date : zoneChecked(args[0] as string, date);
}

/** A date whose offset .NET accepts, or the message of the FormatException for one beyond 14 hours. */
function zoneChecked(text: string, date: ZonedTicks): ZonedTicks | string {
  if (date.offset !== undefined && (date.offset > MAX_OFFSET_TICKS || date.offset < -MAX_OFFSET_TICKS))
    return `The time zone offset of string '${text}' must be within plus or minus 14 hours.`;
  return date;
}

/**
 * The one grammar of `DateTime.Parse` and `TryParse`: a date `2024/3/5`, `2024-03-05`, ja-JP's `2024年3月5日`, or the
 * invariant culture's `3/5/2024`; then optionally a time `H:m[:s[.fffffff]]` (or `10時20分[30秒]`) after a space or
 * `T`; then optionally `Z` or a UTC offset (`+09`, `+0900`, `+09:00`), with or without a space before it, the time it
 * shows and its offset kept apart. `invalid` for a string it reads whose date or time does not exist, which throws a
 * FormatException; a string outside it is unavailable when it has a digit, and otherwise throws a FormatException.
 */
function parseZonedDate(text: string, culture: Culture): ParsedDate {
  if (culture !== JA_JP) {
    // The invariant culture reads the year-first ISO forms, with `T`, fractions, and zones, and its own `MM/dd/yyyy`
    // with them.
    const isoText = text.replace(/^(\s*)(\d{1,2})\/(\d{1,2})\/(\d{4})/, '$1$4/$2/$3');
    const iso = parseDateParts(isoText);
    if (iso) return iso;
    return parseCultureDate(text, culture);
  }
  // ja-JP also reads the long date, as `2024年3月5日 10時20分`, with the weekday that the D and F formats write, which
  // must be the date's.
  let weekday: number | undefined;
  // .NET reads no `T` after the long date, which only an ISO 8601 date takes before its time.
  if (/^\s*\d{4}年\d{1,2}月\d{1,2}日(?:\s+[日月火水木金土]曜日)?T/i.test(text)) return undefined;
  const normalized = text
    .replace(
      /^(\s*\d{4})年(\d{1,2})月(\d{1,2})日(?:\s+([日月火水木金土])曜日)?/,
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
function parseCultureDate(text: string, culture: Culture): ParsedDate {
  const normalized = cultureDateText(text, culture);
  return normalized === undefined ? undefined : parseDateParts(normalized);
}

/** Reads `yyyy/M/d` or `yyyy-M-d` with an optional time and zone, with a weekday that must be the date's. */
function parseDateParts(normalized: string, weekday?: number): ParsedDate {
  const match =
    /^\s*(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:(?:[Tt](?=\d{2})| )(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d+))?)?(?:\s*([Zz]|[+-]\d{1,2}(?::[0-5]?\d|[0-5]\d)?))?)?\s*$/.exec(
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
    const ticks = whole + fractionTicks(fraction);
    if (weekday !== undefined && partsOf(ticks).dayOfWeek !== weekday) return undefined;
    return { ticks, offset };
  } catch {
    return 'invalid';
  }
}

/**
 * The ticks (100 ns) of a second's fraction: its first seven digits exactly, and a longer one rounded to the nearest
 * tick, half to even, from the double that .NET sums digit by digit, which may make a whole second.
 */
function fractionTicks(digits: string): bigint {
  if (digits.length <= 7) return BigInt(digits.padEnd(7, '0') || '0');
  let fraction = 0;
  let base = 0.1;
  for (const digit of digits) {
    fraction += Number(digit) * base;
    base *= 0.1;
  }
  const scaled = fraction * 10_000_000;
  const floor = Math.floor(scaled);
  const rest = scaled - floor;
  return BigInt(rest > 0.5 || (rest === 0.5 && floor % 2 === 1) ? floor + 1 : floor);
}

/** The ticks of a `+09:00`, `-0530`, `+09`, or similar UTC offset, whose minutes may be left out. */
function offsetTicks(zone: string): bigint {
  const sign = zone.startsWith('-') ? -1n : 1n;
  const digits = zone.slice(1);
  // An offset's hours are one or two digits, and its minutes, when it has them, follow a colon, as one or two digits,
  // or are the last two.
  const [hours, minutes = '0'] = digits.includes(':')
    ? digits.split(':')
    : digits.length <= 2
      ? [digits]
      : [digits.slice(0, -2), digits.slice(-2)];
  return sign * (BigInt(hours) * TICKS_PER_HOUR + BigInt(minutes) * TICKS_PER_MINUTE);
}

defineNatives(dateParsing());
