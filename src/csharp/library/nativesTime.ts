// code-gauge-allow-file fileNcss -- The DateTime and TimeSpan natives share the tick arithmetic and formatting.
import { type Culture, INVARIANT, providerCulture } from '../cultures';
import { MeteredText, type TextBudget } from '../meteredText';
import { defineNatives, type NativeCall, type NativeMethod, UnavailableHere } from '../natives';
import { PendingException } from '../numeric';
import { CsBox, CsStruct, type Value } from '../values';
import { monthName } from './cultureDates';
import { fail, failOutOfRange, libraryType } from './support';

/**
 * DateTime and TimeSpan keep their ticks (100 ns) in their first field, and DateTime its `DateTimeKind` in its second,
 * which .NET keeps in the two top bits of its ticks.
 */
export const TICKS_PER_MILLISECOND = 10_000n;
export const TICKS_PER_MICROSECOND = 10n;
export const TICKS_PER_SECOND = 10_000_000n;
export const TICKS_PER_MINUTE = 600_000_000n;
export const TICKS_PER_HOUR = 36_000_000_000n;
export const TICKS_PER_DAY = 864_000_000_000n;
export const MAX_DATE_TICKS = 3_155_378_975_999_999_999n;
/**
 * The offset of the reference machine's time zone (Japan), where `DateTime.Now` is local time. .NET reads the zone's
 * history, which differs only before 1888 (local mean time) and in the summer times of 1948 to 1951.
 */
export const LOCAL_OFFSET_TICKS = 9n * TICKS_PER_HOUR;

/** 1888-01-01, from which Japan's standard time has been 9 hours ahead of UTC. */
const STANDARD_TIME_START_TICKS = 595_479_168_000_000_000n;

/**
 * The local offset at a local or UTC time: Japan's, 9 hours. Before 1888 Japan kept local mean time (+09:18:59) and in
 * the summers of 1948 to 1951 it kept summer time, which only the time zone database knows, so those times are
 * rejected rather than converted at a different offset.
 */
export function localOffsetAt(ticks: bigint): bigint {
  const { year, month } = partsOf(ticks);
  if (ticks < STANDARD_TIME_START_TICKS || (year >= 1948 && year <= 1951 && month >= 4 && month <= 9))
    throw new UnavailableHere('1888 年より前と 1948〜1951 年の夏の日本時間と UTC の変換');
  return LOCAL_OFFSET_TICKS;
}
/** The ticks of 1970-01-01, where JavaScript's clock starts. */
const UNIX_EPOCH_TICKS = 621_355_968_000_000_000n;

/** The values of `DateTimeKind`. */
export const UNSPECIFIED = 0;
export const UTC = 1;
export const LOCAL = 2;

export function ticksOf(value: Value): bigint {
  return (unboxedTime(value) as CsStruct).fields[0] as bigint;
}

export function kindOf(value: Value): number {
  return (unboxedTime(value) as CsStruct).fields[1] as number;
}

/** A DateTime or TimeSpan, unboxed when an `object` overload receives it. */
function unboxedTime(value: Value): Value {
  return value instanceof CsBox ? value.value : value;
}

/** `Equals(object)` of DateTime and TimeSpan, true for the same type's value with the same ticks, boxed or not. */
export function timeEquals(receiver: Value, other: Value): boolean {
  const value = unboxedTime(other);
  return (
    value instanceof CsStruct &&
    value.type.symbol === (receiver as CsStruct).type.symbol &&
    ticksOf(receiver) === ticksOf(value)
  );
}

/** `CompareTo(object)` of DateTime and TimeSpan, which puts null first and rejects other types. */
export function timeCompare(receiver: Value, other: Value): number {
  if (other === undefined) return 1;
  const value = unboxedTime(other);
  const symbol = (receiver as CsStruct).type.symbol;
  if (!(value instanceof CsStruct) || value.type.symbol !== symbol)
    fail('System.ArgumentException', `Object must be of type ${symbol.name}.`);
  return compareTicks(ticksOf(receiver), ticksOf(value));
}

/** A DateTime of ticks that arithmetic gave, which .NET rejects past either end, naming the operand's parameter. */
export function dateTime(call: NativeCall, ticks: bigint, kind = UNSPECIFIED, paramName = 'value'): CsStruct {
  return new CsStruct(libraryType(call, 'System.DateTime'), [checkedDateTicks(ticks, paramName), kind]);
}

function checkedDateTicks(ticks: bigint, paramName = 'value'): bigint {
  if (ticks < 0n || ticks > MAX_DATE_TICKS)
    fail(
      'System.ArgumentOutOfRangeException',
      'The added or subtracted value results in an un-representable DateTime.',
      paramName
    );
  return ticks;
}

/** Ticks moved by a time zone's offset, which .NET's conversions stop at either end instead of rejecting. */
function clampedDateTicks(ticks: bigint): bigint {
  return ticks < 0n ? 0n : ticks > MAX_DATE_TICKS ? MAX_DATE_TICKS : ticks;
}

export function timeSpan(call: NativeCall, ticks: bigint): CsStruct {
  if (ticks > 9_223_372_036_854_775_807n || ticks < -9_223_372_036_854_775_808n)
    fail('System.OverflowException', 'TimeSpan overflowed because the duration is too long.');
  return new CsStruct(libraryType(call, 'System.TimeSpan'), [ticks]);
}

/** The days from 0001-01-01 to a date of the proleptic Gregorian calendar. */
function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  // 719162 days separate 0001-01-01 from 1970-01-01, and 719468 separate 0000-03-01 from 1970-01-01.
  return era * 146_097 + dayOfEra - 719_468 + 719_162;
}

function civilFromDays(days: number): { year: number; month: number; day: number } {
  const z = days + 719_468 - 719_162;
  const era = Math.floor(z / 146_097);
  const dayOfEra = z - era * 146_097;
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36_524) - Math.floor(dayOfEra / 146_096)) / 365
  );
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const mp = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp + (mp < 10 ? 3 : -9);
  return { year: yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
  fraction: bigint;
  dayOfWeek: number;
  dayOfYear: number;
}

export function partsOf(ticks: bigint): DateParts {
  const days = Number(ticks / TICKS_PER_DAY);
  const rest = ticks % TICKS_PER_DAY;
  const { year, month, day } = civilFromDays(days);
  return {
    year,
    month,
    day,
    hour: Number(rest / TICKS_PER_HOUR),
    minute: Number((rest % TICKS_PER_HOUR) / TICKS_PER_MINUTE),
    second: Number((rest % TICKS_PER_MINUTE) / TICKS_PER_SECOND),
    millisecond: Number((rest % TICKS_PER_SECOND) / TICKS_PER_MILLISECOND),
    fraction: rest % TICKS_PER_SECOND,
    dayOfWeek: (days + 1) % 7,
    dayOfYear: days - daysFromCivil(year, 1, 1) + 1,
  };
}

// code-gauge-allow functionParameterCount -- The values that the operation needs, which share no object.
export function ticksFromParts(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0
): bigint {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    fail(
      'System.ArgumentOutOfRangeException',
      'Year, Month, and Day parameters describe an un-representable DateTime.'
    );
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59)
    fail(
      'System.ArgumentOutOfRangeException',
      'Hour, Minute, and Second parameters describe an un-representable DateTime.'
    );
  if (millisecond < 0 || millisecond > 999)
    fail('System.ArgumentOutOfRangeException', 'Valid values are between 0 and 999, inclusive.', 'millisecond');
  return (
    BigInt(daysFromCivil(year, month, day)) * TICKS_PER_DAY +
    BigInt(hour) * TICKS_PER_HOUR +
    BigInt(minute) * TICKS_PER_MINUTE +
    BigInt(second) * TICKS_PER_SECOND +
    BigInt(millisecond) * TICKS_PER_MILLISECOND
  );
}

/** The milliseconds since 1970-01-01 UTC now, which the virtual time that timers skipped moves forward. */
function unixMillisecondsNow(call: NativeCall): number {
  return Date.now() + Math.round(call.frame.runtime.scheduler.now);
}

/** The UTC time now, which the virtual time that timers skipped moves forward as they would. */
function utcNowTicks(call: NativeCall): bigint {
  return BigInt(unixMillisecondsNow(call)) * TICKS_PER_MILLISECOND + UNIX_EPOCH_TICKS;
}

export function nowTicks(call: NativeCall): bigint {
  return utcNowTicks(call) + LOCAL_OFFSET_TICKS;
}

/** Truncates a double number of a unit to ticks as .NET's `TimeSpan.From*` and `DateTime.Add*` do. */
export function ticksFromDouble(
  value: number,
  unit: bigint,
  /** How .NET truncates: TimeSpan's factories the whole product, DateTime's Add* the whole units and fraction apart. */
  truncation: 'product' | 'parts'
): bigint {
  if (Number.isNaN(value))
    fail('System.ArgumentException', 'TimeSpan does not accept floating point Not-a-Number values.');
  const ticks = value * Number(unit);
  if (!Number.isFinite(ticks) || Math.abs(ticks) > 9.223372036854776e18)
    fail('System.OverflowException', 'TimeSpan overflowed because the duration is too long.');
  if (truncation === 'product') return BigInt(Math.trunc(ticks));
  const whole = Math.trunc(value);
  return BigInt(whole) * unit + BigInt(Math.trunc((value - whole) * Number(unit)));
}

/** TimeSpan's `*` and `/` by a double: .NET rejects a NaN operand, and a NaN or infinite result as an overflow. */
export function scaledTicks(
  ticks: number,
  operand: number,
  scale: (ticks: number, by: number) => number,
  paramName?: string
): bigint {
  if (Number.isNaN(operand))
    fail('System.ArgumentException', 'TimeSpan does not accept floating point Not-a-Number values.', paramName);
  const result = scale(ticks, operand);
  if (!Number.isFinite(result) || Math.abs(result) > 9.223372036854776e18)
    fail('System.OverflowException', 'TimeSpan overflowed because the duration is too long.');
  // .NET rounds the scaled ticks to the nearest, a tie to the even one, where Math.round would round a tie up.
  const floor = Math.floor(result);
  const difference = result - floor;
  const rounded = difference > 0.5 || (difference === 0.5 && floor % 2 !== 0) ? floor + 1 : floor;
  return BigInt(rounded);
}

// ---- Formatting ----

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

/** The standard formats that every culture writes alike. */
export const INVARIANT_DATE_FORMATS: Record<string, string> = {
  s: "yyyy'-'MM'-'dd'T'HH':'mm':'ss",
  u: "yyyy'-'MM'-'dd HH':'mm':'ss'Z'",
  o: "yyyy'-'MM'-'dd'T'HH':'mm':'ss'.'fffffffK",
  O: "yyyy'-'MM'-'dd'T'HH':'mm':'ss'.'fffffffK",
};

/** A date's parts with the texts of its zone. */
interface FormattedParts extends DateParts {
  /** The UTC offset that `z`, `zz`, and `zzz` write. */
  offset: bigint;
  /** What `K` writes: nothing for an unspecified kind, `Z` for UTC, and the offset otherwise. */
  roundTripZone: string;
}

/** Formats a DateTime with a standard or custom format string, with a culture's patterns and names. */
export function formatDateTime(
  budget: TextBudget,
  value: CsStruct,
  format: string | undefined,
  culture: Culture
): string {
  return formatDate(budget, ticksOf(value), kindOf(value), format, culture);
}

/**
 * Formats the ticks of a DateTime of a kind with a standard or custom format string. The standard format `U` writes the
 * UTC time of a DateTime of local time, and `o` its kind's zone.
 */
export function formatDate(
  budget: TextBudget,
  ticks: bigint,
  kind: number,
  format: string | undefined,
  culture: Culture
): string {
  const patterns: Record<string, string | undefined> = { ...INVARIANT_DATE_FORMATS, ...culture.datePatterns };
  if (format === 'U') {
    // "U" writes the full date and time pattern of the value converted from local time to UTC.
    const universal = kind === UTC ? ticks : universalTicks(ticks);
    return customDate(zonedParts(universal, kind), culture.datePatterns.F, culture, new MeteredText(budget));
  }
  const parts = zonedParts(ticks, kind);
  const pattern =
    format === undefined || format === '' ? culture.datePatterns.G : format.length === 1 ? patterns[format] : format;
  if (format === 'r' || format === 'R') {
    const day = INVARIANT.abbreviatedDayNames[parts.dayOfWeek];
    const month = INVARIANT.abbreviatedMonthNames[parts.month - 1];
    return `${day}, ${pad(parts.day, 2)} ${month} ${pad(parts.year, 4)} ${pad(parts.hour, 2)}:${pad(parts.minute, 2)}:${pad(parts.second, 2)} GMT`;
  }
  if (pattern === undefined) throw badFormat();
  return customDate(parts, pattern, culture, new MeteredText(budget));
}

function zonedParts(ticks: bigint, kind: number): FormattedParts {
  // A DateTime of an unspecified kind writes the local offset, as one of local time does. The offset is read only by
  // the specifiers that write it, so that a time whose offset is unknown formats without them.
  return {
    ...partsOf(ticks),
    get offset() {
      return kind === UTC ? 0n : localOffsetAt(ticks);
    },
    get roundTripZone() {
      return kind === UTC ? 'Z' : kind === LOCAL ? offsetText(localOffsetAt(ticks), 3) : '';
    },
  };
}

/** A UTC offset as `z` writes it (`+9`), as `zz` does (`+09`), or as `zzz` does (`+09:00`). */
function offsetText(offset: bigint, count: number): string {
  const totalMinutes = Number((offset < 0n ? -offset : offset) / TICKS_PER_MINUTE);
  const sign = offset < 0n ? '-' : '+';
  const hours = Math.floor(totalMinutes / 60);
  if (count === 1) return `${sign}${hours}`;
  return count === 2 ? `${sign}${pad(hours, 2)}` : `${sign}${pad(hours, 2)}:${pad(totalMinutes % 60, 2)}`;
}

// code-gauge-allow functionCognitiveComplexity -- Reads a custom date format's runs of specifiers, `%` escapes, and literals in one pass, as .NET does.
function customDate(parts: FormattedParts, pattern: string, culture: Culture, result: MeteredText): string {
  let index = 0;
  // Where the run of equal characters at the index ends, kept while a literal consumes the run in parts.
  let runEnd = 0;
  // A `%` makes the one character after it a specifier alone, as `%dd` is `d` and then `d`.
  let isAlone = false;
  while (index < pattern.length) {
    const char = pattern[index];
    if (isAlone || index >= runEnd || pattern[runEnd - 1] !== char) {
      runEnd = index + 1;
      if (!isAlone) while (pattern[runEnd] === char) runEnd++;
      result.read(runEnd - index);
    }
    isAlone = char === '%';
    const count = runEnd - index;
    const field = fieldAt(parts, pattern, index, count, culture);
    if (field === undefined) {
      const literal = dateLiteral(pattern, index, count, culture);
      result.read(literal.length);
      // .NET drops a `.` before `F` digits that all come out as zeros, so a whole second shows no point.
      if (!(literal.text === '.' && isEmptyOptionalFraction(parts, pattern, index + literal.length)))
        result.append(literal.text);
      index += literal.length;
    } else {
      result.append(field);
      index += count;
    }
  }
  return result.toString();
}

/** The text of the run of a specifier at an index of a pattern, where a month's name may depend on the pattern. */
function fieldAt(
  parts: FormattedParts,
  pattern: string,
  index: number,
  count: number,
  culture: Culture
): string | undefined {
  const char = pattern[index];
  if (char === 'M' && count >= 3) return monthName(parts.month, count, culture);
  return dateField(parts, char, count, culture);
}

/** Whether the pattern has a run of `F` at the index whose digits are all zeros for the date. */
function isEmptyOptionalFraction(parts: FormattedParts, pattern: string, index: number): boolean {
  let end = index;
  while (pattern[end] === 'F') end++;
  return end > index && dateField(parts, 'F', end - index, INVARIANT) === '';
}

/** The text of a run of `count` copies of a custom date format specifier, or undefined for a literal character. */
// code-gauge-allow functionNcss -- One case per custom date format specifier.
function dateField(parts: FormattedParts, char: string, count: number, culture: Culture): string | undefined {
  switch (char) {
    case 'y': {
      return count <= 2 ? pad(parts.year % 100, count) : pad(parts.year, count);
    }
    case 'M': {
      // `MMM` and `MMMM` take their names from `monthName`, which reads the pattern around them.
      return pad(parts.month, count);
    }
    case 'd': {
      if (count <= 2) return pad(parts.day, count);
      return (count === 3 ? culture.abbreviatedDayNames : culture.dayNames)[parts.dayOfWeek];
    }
    case 'H': {
      return pad(parts.hour, Math.min(count, 2));
    }
    case 'h': {
      return pad(parts.hour % 12 === 0 ? 12 : parts.hour % 12, Math.min(count, 2));
    }
    case 'm': {
      return pad(parts.minute, Math.min(count, 2));
    }
    case 's': {
      return pad(parts.second, Math.min(count, 2));
    }
    case 'f':
    case 'F': {
      const digits = parts.fraction.toString().padStart(7, '0').slice(0, count);
      return char === 'F' ? digits.replace(/0+$/, '') : digits;
    }
    case 't': {
      const designator = parts.hour < 12 ? culture.amDesignator : culture.pmDesignator;
      return count === 1 ? designator.charAt(0) : designator;
    }
    case 'K': {
      return parts.roundTripZone;
    }
    case 'g': {
      return culture.era;
    }
    case 'z': {
      return offsetText(parts.offset, Math.min(count, 3));
    }
    default: {
      return undefined;
    }
  }
}

/** The text of the literal at an index of a custom date format and the length of the pattern it takes. */
function dateLiteral(
  pattern: string,
  index: number,
  count: number,
  culture: Culture
): { text: string; length: number } {
  const char = pattern[index];
  if (char === '/') return { text: culture.dateSeparator, length: 1 };
  if (char === ':') return { text: culture.timeSeparator, length: 1 };
  if (char === "'" || char === '"') {
    const end = pattern.indexOf(char, index + 1);
    if (end === -1) throw unmatchedQuote(char);
    return { text: pattern.slice(index + 1, end), length: end - index + 1 };
  }
  if (char === '\\') {
    if (index + 1 >= pattern.length) throw badFormat();
    return { text: pattern[index + 1], length: 2 };
  }
  // `%` marks the next character as a custom specifier, as in `%d`, which would otherwise be a standard format; .NET
  // formats that character alone, so a `%` with none, or with a `%` or `\` that cannot stand alone, is malformed.
  if (char === '%') {
    if (index + 1 >= pattern.length || pattern[index + 1] === '%' || pattern[index + 1] === '\\') throw badFormat();
    return { text: '', length: 1 };
  }
  return { text: char.repeat(count), length: count };
}

/**
 * Formats a TimeSpan: `[-][d.]hh:mm:ss[.fffffff]`, or with a custom format; `g` and `G` take the culture's decimal
 * separator, `c` and custom formats none of their own.
 */
export function formatTimeSpan(
  budget: TextBudget,
  value: CsStruct,
  format: string | undefined,
  culture: Culture
): string {
  const ticks = ticksOf(value);
  const negative = ticks < 0n;
  const magnitude = negative ? -ticks : ticks;
  const span: TimeSpanParts = {
    sign: negative ? '-' : '',
    days: magnitude / TICKS_PER_DAY,
    hours: Number((magnitude % TICKS_PER_DAY) / TICKS_PER_HOUR),
    minutes: Number((magnitude % TICKS_PER_HOUR) / TICKS_PER_MINUTE),
    seconds: Number((magnitude % TICKS_PER_MINUTE) / TICKS_PER_SECOND),
    fraction: magnitude % TICKS_PER_SECOND,
  };
  if (format === undefined || format === '' || format === 'c' || format === 't' || format === 'T') {
    const { sign, days, hours, minutes, seconds, fraction } = span;
    return `${sign}${days > 0n ? `${days}.` : ''}${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}${fraction > 0n ? `.${fraction.toString().padStart(7, '0')}` : ''}`;
  }
  if (format === 'g') {
    const { sign, days, hours, minutes, seconds, fraction } = span;
    const decimal = culture.symbols.decimalSeparator;
    return `${sign}${days > 0n ? `${days}:` : ''}${hours}:${pad(minutes, 2)}:${pad(seconds, 2)}${fraction > 0n ? `${decimal}${fraction.toString().padStart(7, '0').replace(/0+$/, '')}` : ''}`;
  }
  if (format === 'G') {
    const { sign, days, hours, minutes, seconds, fraction } = span;
    return `${sign}${days}:${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}${culture.symbols.decimalSeparator}${fraction.toString().padStart(7, '0')}`;
  }
  return customTimeSpan(span, format, new MeteredText(budget));
}

interface TimeSpanParts {
  sign: string;
  days: bigint;
  hours: number;
  minutes: number;
  seconds: number;
  fraction: bigint;
}

// code-gauge-allow functionCognitiveComplexity -- One case per kind of custom format character, sharing the scan position.
// code-gauge-allow functionNcss -- One case per kind of custom format character, sharing the scan position.
function customTimeSpan(span: TimeSpanParts, format: string, result: MeteredText): string {
  // Where the run of equal characters at the index ends, kept while a literal consumes the run in parts.
  let runEnd = 0;
  for (let index = 0; index < format.length; index++) {
    const char = format[index];
    if (index >= runEnd || format[runEnd - 1] !== char) {
      runEnd = index + 1;
      while (format[runEnd] === char) runEnd++;
      result.read(runEnd - index);
    }
    const count = runEnd - index;
    const field = timeSpanField(span, char, count);
    if (field !== undefined) {
      result.append(field);
      index += count - 1;
    } else if (char === '\\') {
      if (index + 1 >= format.length) throw badFormat();
      result.append(format[index + 1]);
      index++;
    } else if (char === '%' && index + 1 < format.length && format[index + 1] !== '\\') {
      // `%` marks the next character as a custom specifier, as in `%d`.
    } else if (char === "'") {
      const end = format.indexOf("'", index + 1);
      if (end === -1) throw unmatchedQuote("'");
      result.read(end - index);
      result.append(format.slice(index + 1, end));
      index = end;
    } else throw badFormat();
  }
  return result.toString();
}

function timeSpanField(span: TimeSpanParts, char: string, count: number): string | undefined {
  if (char === 'd') return span.days.toString().padStart(count, '0');
  if (char === 'h') return pad(span.hours, count);
  if (char === 'm') return pad(span.minutes, count);
  if (char === 's') return pad(span.seconds, count);
  if (char === 'f') return span.fraction.toString().padStart(7, '0').slice(0, count);
  // `F` shows the same digits without their trailing zeros.
  if (char === 'F') return span.fraction.toString().padStart(7, '0').slice(0, count).replace(/0+$/, '');
  return undefined;
}

// ---- Natives ----

export const fromUnit =
  (unit: bigint): NativeMethod =>
  (call, _receiver, [value]) =>
    timeSpan(call, ticksFromDouble(value as number, unit, 'product'));

defineNatives({
  'System.TimeSpan..ctor(long)': (_call, receiver, [ticks]) => setTicks(receiver, ticks as bigint),
  'System.TimeSpan..ctor(int, int, int)': (_call, receiver, [h, m, s]) =>
    setTicks(
      receiver,
      BigInt(h as number) * TICKS_PER_HOUR +
        BigInt(m as number) * TICKS_PER_MINUTE +
        BigInt(s as number) * TICKS_PER_SECOND
    ),
  'System.TimeSpan..ctor(int, int, int, int)': (_call, receiver, [d, h, m, s]) =>
    setTicks(
      receiver,
      BigInt(d as number) * TICKS_PER_DAY +
        BigInt(h as number) * TICKS_PER_HOUR +
        BigInt(m as number) * TICKS_PER_MINUTE +
        BigInt(s as number) * TICKS_PER_SECOND
    ),
  'System.TimeSpan..ctor(int, int, int, int, int)': (_call, receiver, [d, h, m, s, ms]) =>
    setTicks(
      receiver,
      BigInt(d as number) * TICKS_PER_DAY +
        BigInt(h as number) * TICKS_PER_HOUR +
        BigInt(m as number) * TICKS_PER_MINUTE +
        BigInt(s as number) * TICKS_PER_SECOND +
        BigInt(ms as number) * TICKS_PER_MILLISECOND
    ),
  'System.TimeSpan.get_Ticks': (_call, receiver) => ticksOf(receiver),
  'System.TimeSpan.get_Days': (_call, receiver) => Number(ticksOf(receiver) / TICKS_PER_DAY),
  'System.TimeSpan.get_Hours': (_call, receiver) => Number((ticksOf(receiver) % TICKS_PER_DAY) / TICKS_PER_HOUR),
  'System.TimeSpan.get_Minutes': (_call, receiver) => Number((ticksOf(receiver) % TICKS_PER_HOUR) / TICKS_PER_MINUTE),
  'System.TimeSpan.get_Seconds': (_call, receiver) => Number((ticksOf(receiver) % TICKS_PER_MINUTE) / TICKS_PER_SECOND),
  'System.TimeSpan.get_Milliseconds': (_call, receiver) =>
    Number((ticksOf(receiver) % TICKS_PER_SECOND) / TICKS_PER_MILLISECOND),
  'System.TimeSpan.get_TotalDays': (_call, receiver) => Number(ticksOf(receiver)) / Number(TICKS_PER_DAY),
  'System.TimeSpan.get_TotalHours': (_call, receiver) => Number(ticksOf(receiver)) / Number(TICKS_PER_HOUR),
  'System.TimeSpan.get_TotalMinutes': (_call, receiver) => Number(ticksOf(receiver)) / Number(TICKS_PER_MINUTE),
  'System.TimeSpan.get_TotalSeconds': (_call, receiver) => Number(ticksOf(receiver)) / Number(TICKS_PER_SECOND),
  'System.TimeSpan.get_TotalMilliseconds': (_call, receiver) =>
    Number(ticksOf(receiver)) / Number(TICKS_PER_MILLISECOND),
  'System.TimeSpan.Add': (call, receiver, [other]) => timeSpan(call, ticksOf(receiver) + ticksOf(other as Value)),
  'System.TimeSpan.Subtract': (call, receiver, [other]) => timeSpan(call, ticksOf(receiver) - ticksOf(other as Value)),
  'System.TimeSpan.Negate': (call, receiver) => timeSpan(call, -ticksOf(receiver)),
  'System.TimeSpan.Duration': (call, receiver) =>
    timeSpan(call, ticksOf(receiver) < 0n ? -ticksOf(receiver) : ticksOf(receiver)),
  'System.TimeSpan.CompareTo': (_call, receiver, [other]) => timeCompare(receiver, other as Value),
  'System.TimeSpan.Equals': (_call, receiver, [other]) => timeEquals(receiver, other as Value),
  'System.TimeSpan.GetHashCode': (_call, receiver) =>
    Number(BigInt.asIntN(32, ticksOf(receiver) ^ (ticksOf(receiver) >> 32n))),
  'System.TimeSpan.ToString': (call, receiver, [format, provider]) =>
    formatTimeSpan(
      call.frame.runtime,
      receiver as CsStruct,
      (format as string | undefined) ?? undefined,
      providerCulture(call.frame.runtime, provider as Value, 'dateTime')
    ),
  'System.TimeSpan.FromDays': fromUnit(TICKS_PER_DAY),
  'System.TimeSpan.FromHours': fromUnit(TICKS_PER_HOUR),
  'System.TimeSpan.FromMinutes': fromUnit(TICKS_PER_MINUTE),
  'System.TimeSpan.FromSeconds': fromUnit(TICKS_PER_SECOND),
  'System.TimeSpan.FromMilliseconds': fromUnit(TICKS_PER_MILLISECOND),
  'System.TimeSpan.FromTicks': (call, _receiver, [ticks]) => timeSpan(call, ticks as bigint),
  'System.TimeSpan.op_Addition': (call, _receiver, [a, b]) => timeSpan(call, ticksOf(a as Value) + ticksOf(b as Value)),
  'System.TimeSpan.op_Subtraction': (call, _receiver, [a, b]) =>
    timeSpan(call, ticksOf(a as Value) - ticksOf(b as Value)),
  'System.TimeSpan.op_UnaryNegation': (call, _receiver, [a]) => timeSpan(call, -ticksOf(a as Value)),
  'System.TimeSpan.op_UnaryPlus': (_call, _receiver, [a]) => a as Value,
  'System.TimeSpan.op_Multiply(TimeSpan, double)': (call, _receiver, [a, factor]) =>
    timeSpan(
      call,
      scaledTicks(Number(ticksOf(a as Value)), factor as number, (ticks, by) => ticks * by, 'factor')
    ),
  'System.TimeSpan.op_Multiply(double, TimeSpan)': (call, _receiver, [factor, a]) =>
    timeSpan(
      call,
      scaledTicks(Number(ticksOf(a as Value)), factor as number, (ticks, by) => ticks * by, 'factor')
    ),
  'System.TimeSpan.op_Division(TimeSpan, double)': (call, _receiver, [a, divisor]) =>
    timeSpan(
      call,
      scaledTicks(Number(ticksOf(a as Value)), divisor as number, (ticks, by) => ticks / by, 'divisor')
    ),
  'System.TimeSpan.op_Division(TimeSpan, TimeSpan)': (_call, _receiver, [a, b]) =>
    Number(ticksOf(a as Value)) / Number(ticksOf(b as Value)),
  ...comparisons('System.TimeSpan'),
});

function setTicks(receiver: Value, ticks: bigint): Value {
  (receiver as CsStruct).fields[0] = ticks;
  return undefined;
}

function compareTicks(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function comparisons(type: string): Record<string, NativeMethod> {
  const operators: [string, (order: number) => boolean][] = [
    ['op_Equality', (order) => order === 0],
    ['op_Inequality', (order) => order !== 0],
    ['op_LessThan', (order) => order < 0],
    ['op_LessThanOrEqual', (order) => order <= 0],
    ['op_GreaterThan', (order) => order > 0],
    ['op_GreaterThanOrEqual', (order) => order >= 0],
  ];
  return Object.fromEntries(
    operators.map(([name, test]) => [
      `${type}.${name}`,
      ((_call, _receiver, [a, b]) => test(compareTicks(ticksOf(a as Value), ticksOf(b as Value)))) as NativeMethod,
    ])
  );
}

/** A DateTime of its kind, its ticks moved by a span, as the methods and operators that add to it give it. */
export function shifted(call: NativeCall, receiver: Value, delta: bigint, paramName?: string): CsStruct {
  return dateTime(call, ticksOf(receiver) + delta, kindOf(receiver), paramName);
}

/**
 * `DateTime.Add*` of a double number of a unit: .NET adds nothing for NaN, which it does not compare as too large, and
 * rejects a count beyond the whole range of dates in the unit, an infinity included, as out of range.
 */
const addUnit =
  (unit: bigint): NativeMethod =>
  (call, receiver, [value]) => {
    if (Number.isNaN(value)) return shifted(call, receiver, 0n);
    if (Math.abs(value as number) > Number(MAX_DATE_TICKS / unit))
      failOutOfRange(call, 'value', 'Value to add was out of range.');
    return shifted(call, receiver, ticksFromDouble(value as number, unit, 'parts'));
  };

export function setDate(receiver: Value, ticks: bigint, kind = UNSPECIFIED): Value {
  const fields = (receiver as CsStruct).fields;
  fields[0] = ticks;
  fields[1] = kind;
  return undefined;
}

function checkedTicks(call: NativeCall, ticks: bigint): bigint {
  if (ticks < 0n || ticks > MAX_DATE_TICKS)
    failOutOfRange(call, 'ticks', 'Ticks must be between DateTime.MinValue.Ticks and DateTime.MaxValue.Ticks.');
  return ticks;
}

export function checkedKind(kind: Value): number {
  const value = kind as number;
  if (value !== UNSPECIFIED && value !== UTC && value !== LOCAL)
    fail('System.ArgumentException', 'Invalid DateTimeKind value.', 'kind');
  return value;
}

/** The ticks of a constructor's year, month, day, and optionally hour, minute, second, and millisecond. */
export function ticksOfParts(parts: Value[]): bigint {
  return ticksFromParts(...(parts as [number, number, number, number?, number?, number?, number?]));
}

/** A local time's ticks in UTC, which stop at DateTime.MinValue. */
function universalTicks(ticks: bigint): bigint {
  // A time less than the offset after DateTime.MinValue stops there at any offset of Japan's history.
  return ticks < LOCAL_OFFSET_TICKS ? 0n : clampedDateTicks(ticks - localOffsetAt(ticks));
}

/** A DateTime converted between local time and UTC, which a DateTime of the target kind already is. */
function converted(call: NativeCall, receiver: Value, kind: number): CsStruct {
  if (kindOf(receiver) === kind) return dateTime(call, ticksOf(receiver), kind);
  const ticks = ticksOf(receiver);
  if (kind === UTC) return dateTime(call, universalTicks(ticks), kind);
  const local = clampedDateTicks(ticks + LOCAL_OFFSET_TICKS);
  return dateTime(call, clampedDateTicks(ticks + localOffsetAt(local)), kind);
}

/** `ToBinary`'s bit for local time, whose ticks it stores as UTC, which .NET keeps apart from the kind's bits. */
const LOCAL_BINARY = 1n << 63n;
const TICKS_MASK = (1n << 62n) - 1n;
const TICKS_CEILING = 1n << 62n;

function toBinary(receiver: Value): bigint {
  const ticks = ticksOf(receiver);
  const kind = kindOf(receiver);
  if (kind !== LOCAL) return BigInt.asIntN(64, ticks | (BigInt(kind) << 62n));
  const stored = ticks - localOffsetAt(ticks);
  return BigInt.asIntN(64, (stored < 0n ? TICKS_CEILING + stored : stored) | LOCAL_BINARY);
}

function fromBinary(call: NativeCall, data: bigint): CsStruct {
  const bits = BigInt.asUintN(64, data);
  let ticks = bits & TICKS_MASK;
  if ((bits & LOCAL_BINARY) !== 0n) {
    if (ticks > TICKS_CEILING - TICKS_PER_DAY) ticks -= TICKS_CEILING;
    ticks += localOffsetAt(ticks + LOCAL_OFFSET_TICKS);
    if (ticks < 0n) ticks += TICKS_PER_DAY;
  }
  if (ticks < 0n || ticks > MAX_DATE_TICKS)
    fail(
      'System.ArgumentException',
      'The binary data must result in a DateTime with ticks between DateTime.MinValue.Ticks and DateTime.MaxValue.Ticks.',
      'dateData'
    );
  return dateTime(call, ticks, (bits & LOCAL_BINARY) === 0n ? Number(bits >> 62n) : LOCAL);
}

defineNatives({
  'System.DateTime..ctor(long)': (call, receiver, [ticks]) => setDate(receiver, checkedTicks(call, ticks as bigint)),
  'System.DateTime..ctor(long, DateTimeKind)': (call, receiver, [ticks, kind]) => {
    const checked = checkedTicks(call, ticks as bigint);
    return setDate(receiver, checked, checkedKind(kind as Value));
  },
  'System.DateTime..ctor(int, int, int)': (_call, receiver, parts) => setDate(receiver, ticksOfParts(parts as Value[])),
  'System.DateTime..ctor(int, int, int, int, int, int)': (_call, receiver, parts) =>
    setDate(receiver, ticksOfParts(parts as Value[])),
  'System.DateTime..ctor(int, int, int, int, int, int, int)': (_call, receiver, parts) =>
    setDate(receiver, ticksOfParts(parts as Value[])),
  // .NET checks the kind before the date and time.
  'System.DateTime..ctor(int, int, int, int, int, int, DateTimeKind)': (_call, receiver, args) => {
    const kind = checkedKind(args[6] as Value);
    return setDate(receiver, ticksOfParts(args.slice(0, 6) as Value[]), kind);
  },
  'System.DateTime..ctor(int, int, int, int, int, int, int, DateTimeKind)': (_call, receiver, args) => {
    const kind = checkedKind(args[7] as Value);
    return setDate(receiver, ticksOfParts(args.slice(0, 7) as Value[]), kind);
  },
  'System.DateTime.get_Now': (call) => dateTime(call, nowTicks(call), LOCAL),
  'System.DateTime.get_UtcNow': (call) => dateTime(call, utcNowTicks(call), UTC),
  'System.DateTime.get_Today': (call) => dateTime(call, (nowTicks(call) / TICKS_PER_DAY) * TICKS_PER_DAY, LOCAL),
  'System.DateTime.get_Kind': (_call, receiver) => kindOf(receiver),
  'System.DateTime.SpecifyKind': (call, _receiver, [value, kind]) =>
    dateTime(call, ticksOf(value as Value), checkedKind(kind as Value)),
  'System.DateTime.ToUniversalTime': (call, receiver) => converted(call, receiver, UTC),
  'System.DateTime.ToLocalTime': (call, receiver) => converted(call, receiver, LOCAL),
  'System.DateTime.ToBinary': (_call, receiver) => toBinary(receiver),
  'System.DateTime.FromBinary': (call, _receiver, [data]) => fromBinary(call, data as bigint),
  'System.DateTime.get_Date': (call, receiver) =>
    dateTime(call, (ticksOf(receiver) / TICKS_PER_DAY) * TICKS_PER_DAY, kindOf(receiver)),
  'System.DateTime.get_Year': (_call, receiver) => partsOf(ticksOf(receiver)).year,
  'System.DateTime.get_Month': (_call, receiver) => partsOf(ticksOf(receiver)).month,
  'System.DateTime.get_Day': (_call, receiver) => partsOf(ticksOf(receiver)).day,
  'System.DateTime.get_Hour': (_call, receiver) => partsOf(ticksOf(receiver)).hour,
  'System.DateTime.get_Minute': (_call, receiver) => partsOf(ticksOf(receiver)).minute,
  'System.DateTime.get_Second': (_call, receiver) => partsOf(ticksOf(receiver)).second,
  'System.DateTime.get_Millisecond': (_call, receiver) => partsOf(ticksOf(receiver)).millisecond,
  'System.DateTime.get_Ticks': (_call, receiver) => ticksOf(receiver),
  'System.DateTime.get_DayOfWeek': (_call, receiver) => partsOf(ticksOf(receiver)).dayOfWeek,
  'System.DateTime.get_DayOfYear': (_call, receiver) => partsOf(ticksOf(receiver)).dayOfYear,
  'System.DateTime.get_TimeOfDay': (call, receiver) => timeSpan(call, ticksOf(receiver) % TICKS_PER_DAY),
  'System.DateTime.Add': (call, receiver, [span]) => shifted(call, receiver, ticksOf(span as Value)),
  'System.DateTime.AddDays': addUnit(TICKS_PER_DAY),
  'System.DateTime.AddHours': addUnit(TICKS_PER_HOUR),
  'System.DateTime.AddMinutes': addUnit(TICKS_PER_MINUTE),
  'System.DateTime.AddSeconds': addUnit(TICKS_PER_SECOND),
  'System.DateTime.AddMilliseconds': addUnit(TICKS_PER_MILLISECOND),
  'System.DateTime.AddMicroseconds': addUnit(TICKS_PER_MICROSECOND),
  'System.DateTime.AddTicks': (call, receiver, [ticks]) => shifted(call, receiver, ticks as bigint),
  // .NET checks the count before the date it makes, each method with its own message.
  'System.DateTime.AddMonths': (call, receiver, [months]) => {
    if (Math.abs(months as number) > 120_000)
      fail('System.ArgumentOutOfRangeException', 'Months value must be between +/-120000.', 'months');
    return dateTime(call, addedMonths(ticksOf(receiver), months as number, 'months'), kindOf(receiver));
  },
  'System.DateTime.AddYears': (call, receiver, [years]) => {
    if (Math.abs(years as number) > 10_000)
      fail('System.ArgumentOutOfRangeException', 'Years value must be between +/-10000.', 'value');
    return dateTime(call, addedMonths(ticksOf(receiver), (years as number) * 12, 'value'), kindOf(receiver));
  },
  'System.DateTime.Subtract(DateTime)': (call, receiver, [other]) =>
    timeSpan(call, ticksOf(receiver) - ticksOf(other as Value)),
  'System.DateTime.Subtract(TimeSpan)': (call, receiver, [span]) => shifted(call, receiver, -ticksOf(span as Value)),
  'System.DateTime.CompareTo': (_call, receiver, [other]) => timeCompare(receiver, other as Value),
  'System.DateTime.Compare': (_call, _receiver, [a, b]) => compareTicks(ticksOf(a as Value), ticksOf(b as Value)),
  'System.DateTime.Equals': (_call, receiver, [other]) => timeEquals(receiver, other as Value),
  'System.DateTime.GetHashCode': (_call, receiver) =>
    Number(BigInt.asIntN(32, ticksOf(receiver) ^ (ticksOf(receiver) >> 32n))),
  'System.DateTime.ToString()': (call, receiver) => dateText(call, receiver, undefined),
  'System.DateTime.ToString(string?)': (call, receiver, [format]) => dateText(call, receiver, format as Value),
  'System.DateTime.ToString(IFormatProvider?)': (call, receiver, [provider]) =>
    dateText(call, receiver, undefined, provider as Value),
  'System.DateTime.ToString(string?, IFormatProvider?)': (call, receiver, [format, provider]) =>
    dateText(call, receiver, format as Value, provider as Value),
  'System.DateTime.ToShortDateString': (call, receiver) => dateText(call, receiver, 'd'),
  'System.DateTime.ToLongDateString': (call, receiver) => dateText(call, receiver, 'D'),
  'System.DateTime.ToShortTimeString': (call, receiver) => dateText(call, receiver, 't'),
  'System.DateTime.ToLongTimeString': (call, receiver) => dateText(call, receiver, 'T'),
  'System.DateTime.DaysInMonth': (_call, _receiver, [year, month]) => {
    if ((month as number) < 1 || (month as number) > 12)
      fail('System.ArgumentOutOfRangeException', 'Month must be between one and twelve.', 'month');
    return daysInMonth(year as number, month as number);
  },
  'System.DateTime.IsLeapYear': (_call, _receiver, [year]) => isLeapYear(year as number),
  'System.DateTime.op_Addition': (call, _receiver, [d, t]) => shifted(call, d as Value, ticksOf(t as Value), 't'),
  'System.DateTime.op_Subtraction(DateTime, TimeSpan)': (call, _receiver, [d, t]) =>
    shifted(call, d as Value, -ticksOf(t as Value), 't'),
  'System.DateTime.op_Subtraction(DateTime, DateTime)': (call, _receiver, [a, b]) =>
    timeSpan(call, ticksOf(a as Value) - ticksOf(b as Value)),
  ...comparisons('System.DateTime'),
});

/** A DateTime's text in a format, with the culture of a format provider, the current culture's for null. */
function dateText(call: NativeCall, receiver: Value, format: Value, provider?: Value): string {
  const culture = providerCulture(call.frame.runtime, provider, 'dateTime');
  return formatDateTime(call.frame.runtime, receiver as CsStruct, (format as string | undefined) ?? undefined, culture);
}

/** The white space that `DateTimeStyles` may allow, which `Parse` skips anyway. */
export const WHITE_SPACE_STYLES = 7;

/** The ticks of a date some months later, on the same day or the month's last, which .NET rejects past either end. */
export function addedMonths(ticks: bigint, months: number, paramName: string): bigint {
  const parts = partsOf(ticks);
  const total = parts.year * 12 + (parts.month - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  if (year < 1 || year > 9999)
    fail(
      'System.ArgumentOutOfRangeException',
      'The added or subtracted value results in an un-representable DateTime.',
      paramName
    );
  const day = Math.min(parts.day, daysInMonth(year, month));
  return BigInt(daysFromCivil(year, month, day)) * TICKS_PER_DAY + (ticks % TICKS_PER_DAY);
}

function unmatchedQuote(quote: string): PendingException {
  return new PendingException('System.FormatException', unmatchedQuoteMessage(quote));
}

export function unmatchedQuoteMessage(quote: string): string {
  return `Cannot find a matching quote character for the character '${quote}'.`;
}

export function badFormat(): PendingException {
  return new PendingException('System.FormatException', 'Input string was not in a correct format.');
}
