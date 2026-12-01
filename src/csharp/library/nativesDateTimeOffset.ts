import { type Culture, providerCulture, requireGregorian } from '../cultures';
import type { TextBudget } from '../meteredText';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { CsStruct, type Value } from '../values';
import { dateParsing, MAX_OFFSET_TICKS, type ZonedTicks } from './nativesDateParsing';
import {
  addedMonths,
  checkedDateTicks,
  clampedDateTicks,
  comparisons,
  dateTime,
  formatDate,
  kindOf,
  LOCAL,
  LOCAL_OFFSET_TICKS,
  localOffsetAt,
  MAX_DATE_TICKS,
  partsOf,
  TICKS_PER_DAY,
  TICKS_PER_HOUR,
  TICKS_PER_MILLISECOND,
  TICKS_PER_MINUTE,
  TICKS_PER_SECOND,
  ticksFromDouble,
  ticksOf,
  timeCompare,
  timeEquals,
  timeSpan,
  UNIX_EPOCH_TICKS,
  UTC,
  utcNowTicks,
} from './nativesTime';
import { ticksOfMicrosecondParts } from './nativesTimeSpan';
import { fail, failOutOfRange, libraryType, refOf } from './support';

/**
 * DateTimeOffset, which keeps the UTC ticks in its first field, as DateTime keeps its ticks, so that it compares and
 * hashes as DateTime does, and the offset's minutes in its second. Only offsets are known: there is no time zone data.
 */

const DATE_TIME_OFFSET = 'System.DateTimeOffset';
/** The seconds from 0001-01-01 to 1970-01-01. */
const UNIX_EPOCH_SECONDS = UNIX_EPOCH_TICKS / TICKS_PER_SECOND;

function offsetOf(value: Value): bigint {
  return BigInt((value as CsStruct).fields[1] as number) * TICKS_PER_MINUTE;
}

/** The ticks of the date and time that the value shows at its offset. */
function clockTicks(value: Value): bigint {
  return ticksOf(value) + offsetOf(value);
}

function checkedOffsetMinutes(offset: bigint): number {
  if (offset % TICKS_PER_MINUTE !== 0n)
    fail('System.ArgumentException', 'Offset must be specified in whole minutes.', 'offset');
  if (offset > MAX_OFFSET_TICKS || offset < -MAX_OFFSET_TICKS)
    fail('System.ArgumentOutOfRangeException', 'Offset must be within plus or minus 14 hours.', 'offset');
  return Number(offset / TICKS_PER_MINUTE);
}

/** The fields of the time that a clock at an offset shows, with .NET's checks of the offset and the UTC time. */
function offsetFields(clock: bigint, offset: bigint): [bigint, number] {
  const minutes = checkedOffsetMinutes(offset);
  const utc = clock - offset;
  if (utc < 0n || utc > MAX_DATE_TICKS)
    fail(
      'System.ArgumentOutOfRangeException',
      'The UTC time represented when the offset is applied must be between year 0 and 10,000.',
      'offset'
    );
  return [utc, minutes];
}

function dateTimeOffset(call: NativeCall, clock: bigint, offset: bigint): CsStruct {
  return new CsStruct(libraryType(call, DATE_TIME_OFFSET), offsetFields(clock, offset));
}

function setOffset(receiver: Value, clock: bigint, offset: bigint): Value {
  const fields = (receiver as CsStruct).fields;
  [fields[0], fields[1]] = offsetFields(clock, offset);
  return undefined;
}

/** The local offset at a DateTimeOffset's instant, which its UTC ticks give. */
function localUtcOffset(receiver: Value): bigint {
  return localOffsetAt(clampedDateTicks(ticksOf(receiver) + LOCAL_OFFSET_TICKS));
}

/** The offset that a DateTime has as a DateTimeOffset: UTC's for UTC, and the local one for the other kinds. */
function offsetOfKind(value: Value): bigint {
  if (kindOf(value) === UTC) return 0n;
  // A time less than the offset after DateTime.MinValue is out of range in UTC at any offset of Japan's history.
  const ticks = ticksOf(value);
  return ticks < LOCAL_OFFSET_TICKS ? LOCAL_OFFSET_TICKS : localOffsetAt(ticks);
}

/** The DateTimeOffset of a DateTime and an offset, which must be that of its kind unless it is unspecified. */
function setDateTimeAndOffset(receiver: Value, value: Value, offset: bigint): Value {
  const kind = kindOf(value);
  if (kind === LOCAL && offset !== localOffsetAt(ticksOf(value)))
    fail(
      'System.ArgumentException',
      'The UTC Offset of the local dateTime parameter does not match the offset argument.',
      'offset'
    );
  if (kind === UTC && offset !== 0n)
    fail('System.ArgumentException', 'The UTC Offset for Utc DateTime instances must be 0.', 'offset');
  return setOffset(receiver, ticksOf(value), offset);
}

/** The DateTimeOffset of a date, a time, and an offset, which .NET checks first. */
function setPartsAndOffset(receiver: Value, args: Value[]): Value {
  const offset = ticksOf(args.at(-1));
  checkedOffsetMinutes(offset);
  return setOffset(receiver, ticksOfMicrosecondParts(args.slice(0, -1)), offset);
}

/** A DateTimeOffset at the same offset, its clock moved by a span, which .NET rejects past either end. */
function shifted(call: NativeCall, receiver: Value, delta: bigint, paramName?: string): CsStruct {
  return dateTimeOffset(call, checkedDateTicks(clockTicks(receiver) + delta, paramName), offsetOf(receiver));
}

const addUnit =
  (unit: bigint): NativeMethod =>
  (call, receiver, [value]) =>
    shifted(call, receiver, ticksFromDouble(value as number, unit, 'parts'));

const addMonths =
  (monthsPerUnit: number, paramName: string): NativeMethod =>
  (call, receiver, [count]) =>
    dateTimeOffset(
      call,
      addedMonths(clockTicks(receiver), (count as number) * monthsPerUnit, paramName),
      offsetOf(receiver)
    );

/** A UTC DateTimeOffset of Unix time in a unit, which .NET limits to the years 1 to 9999. */
function fromUnixTime(call: NativeCall, value: bigint, unit: bigint, paramName: string): CsStruct {
  const min = -UNIX_EPOCH_TICKS / unit;
  const max = (MAX_DATE_TICKS - UNIX_EPOCH_TICKS) / unit;
  if (value < min || value > max)
    failOutOfRange(call, paramName, `Valid values are between ${min} and ${max}, inclusive.`, String(value));
  return dateTimeOffset(call, value * unit + UNIX_EPOCH_TICKS, 0n);
}

// ---- Formatting ----

/**
 * The text of a DateTimeOffset in a format, as its `ToString(format, provider)` and an interpolation hole or composite
 * format item write it: the time it shows, and without a format, the culture's short date and long time patterns
 * followed by the offset, as .NET's `DateTimeOffsetPattern`.
 */
export function formatDateTimeOffset(
  budget: TextBudget,
  value: CsStruct,
  format: string | undefined,
  culture: Culture
): string {
  const pattern = format || offsetPattern(culture);
  return formatDate(budget, clockTicks(value), { offset: offsetOf(value) }, pattern, culture);
}

function offsetText(call: NativeCall, receiver: Value, format: Value, provider?: Value): string {
  const culture = providerCulture(call.frame.runtime, provider, 'dateTime');
  requireGregorian(culture, call.row);
  return formatDateTimeOffset(
    call.frame.runtime,
    receiver as CsStruct,
    (format as string | undefined) ?? undefined,
    culture
  );
}

/**
 * .NET's `DateTimeOffsetPattern`: the short date and long time patterns, with the offset after them unless the long
 * time pattern already writes one with an unquoted `z`.
 */
function offsetPattern(culture: Culture): string {
  const pattern = `${culture.datePatterns.d} ${culture.datePatterns.T}`;
  let quote: string | undefined;
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index];
    if (char === "'" || char === '"') quote = quote === char ? undefined : (quote ?? char);
    else if (char === '\\' && quote === undefined) index++;
    else if (char === 'z' && quote === undefined) return pattern;
  }
  return `${pattern} zzz`;
}

/** A DateTimeOffset of what Parse read: at the offset that the string has, or at the local one. */
function parsedOffset(call: NativeCall, date: ZonedTicks | undefined): CsStruct {
  if (date === undefined) return dateTimeOffset(call, 0n, 0n);
  return dateTimeOffset(call, date.ticks, date.offset ?? localOffsetAt(date.ticks));
}

// ---- Natives ----

defineNatives({
  [`${DATE_TIME_OFFSET}..ctor(DateTime)`]: (_call, receiver, [value]) =>
    setOffset(receiver, ticksOf(value as Value), offsetOfKind(value as Value)),
  [`${DATE_TIME_OFFSET}..ctor(DateTime, TimeSpan)`]: (_call, receiver, [value, offset]) =>
    setDateTimeAndOffset(receiver, value as Value, ticksOf(offset as Value)),
  [`${DATE_TIME_OFFSET}..ctor(DateOnly, TimeOnly, TimeSpan)`]: (_call, receiver, [date, time, offset]) =>
    setOffset(
      receiver,
      BigInt(ticksOf(date as Value)) * TICKS_PER_DAY + ticksOf(time as Value),
      ticksOf(offset as Value)
    ),
  // .NET checks the offset before the date and time.
  [`${DATE_TIME_OFFSET}..ctor(long, TimeSpan)`]: (call, receiver, [ticks, offset]) => {
    checkedOffsetMinutes(ticksOf(offset as Value));
    if ((ticks as bigint) < 0n || (ticks as bigint) > MAX_DATE_TICKS)
      failOutOfRange(call, 'ticks', 'Ticks must be between DateTime.MinValue.Ticks and DateTime.MaxValue.Ticks.');
    return setOffset(receiver, ticks as bigint, ticksOf(offset as Value));
  },
  [`${DATE_TIME_OFFSET}..ctor(int, int, int, int, int, int, TimeSpan)`]: (_call, receiver, args) =>
    setPartsAndOffset(receiver, args as Value[]),
  [`${DATE_TIME_OFFSET}..ctor(int, int, int, int, int, int, int, TimeSpan)`]: (_call, receiver, args) =>
    setPartsAndOffset(receiver, args as Value[]),
  [`${DATE_TIME_OFFSET}..ctor(int, int, int, int, int, int, int, int, TimeSpan)`]: (_call, receiver, args) =>
    setPartsAndOffset(receiver, args as Value[]),
  [`${DATE_TIME_OFFSET}.get_Microsecond`]: (_call, receiver) => Number((clockTicks(receiver) / 10n) % 1000n),
  [`${DATE_TIME_OFFSET}.get_Nanosecond`]: (_call, receiver) => Number(clockTicks(receiver) % 10n) * 100,
  [`${DATE_TIME_OFFSET}.get_TotalOffsetMinutes`]: (_call, receiver) => Number(offsetOf(receiver) / 600_000_000n),
  [`${DATE_TIME_OFFSET}.AddMicroseconds`]: addUnit(10n),
  [`${DATE_TIME_OFFSET}.get_Now`]: (call) =>
    dateTimeOffset(call, utcNowTicks(call) + LOCAL_OFFSET_TICKS, LOCAL_OFFSET_TICKS),
  [`${DATE_TIME_OFFSET}.get_UtcNow`]: (call) => dateTimeOffset(call, utcNowTicks(call), 0n),
  [`${DATE_TIME_OFFSET}.get_Offset`]: (call, receiver) => timeSpan(call, offsetOf(receiver)),
  [`${DATE_TIME_OFFSET}.get_DateTime`]: (call, receiver) => dateTime(call, clockTicks(receiver)),
  [`${DATE_TIME_OFFSET}.get_UtcDateTime`]: (call, receiver) => dateTime(call, ticksOf(receiver), UTC),
  [`${DATE_TIME_OFFSET}.get_LocalDateTime`]: (call, receiver) =>
    dateTime(call, clampedDateTicks(ticksOf(receiver) + localUtcOffset(receiver)), LOCAL),
  [`${DATE_TIME_OFFSET}.get_Date`]: (call, receiver) =>
    dateTime(call, (clockTicks(receiver) / TICKS_PER_DAY) * TICKS_PER_DAY),
  [`${DATE_TIME_OFFSET}.get_Year`]: (_call, receiver) => partsOf(clockTicks(receiver)).year,
  [`${DATE_TIME_OFFSET}.get_Month`]: (_call, receiver) => partsOf(clockTicks(receiver)).month,
  [`${DATE_TIME_OFFSET}.get_Day`]: (_call, receiver) => partsOf(clockTicks(receiver)).day,
  [`${DATE_TIME_OFFSET}.get_Hour`]: (_call, receiver) => partsOf(clockTicks(receiver)).hour,
  [`${DATE_TIME_OFFSET}.get_Minute`]: (_call, receiver) => partsOf(clockTicks(receiver)).minute,
  [`${DATE_TIME_OFFSET}.get_Second`]: (_call, receiver) => partsOf(clockTicks(receiver)).second,
  [`${DATE_TIME_OFFSET}.get_Millisecond`]: (_call, receiver) => partsOf(clockTicks(receiver)).millisecond,
  [`${DATE_TIME_OFFSET}.get_DayOfWeek`]: (_call, receiver) => partsOf(clockTicks(receiver)).dayOfWeek,
  [`${DATE_TIME_OFFSET}.get_DayOfYear`]: (_call, receiver) => partsOf(clockTicks(receiver)).dayOfYear,
  [`${DATE_TIME_OFFSET}.get_Ticks`]: (_call, receiver) => clockTicks(receiver),
  [`${DATE_TIME_OFFSET}.get_UtcTicks`]: (_call, receiver) => ticksOf(receiver),
  [`${DATE_TIME_OFFSET}.get_TimeOfDay`]: (call, receiver) => timeSpan(call, clockTicks(receiver) % TICKS_PER_DAY),
  [`${DATE_TIME_OFFSET}.Add`]: (call, receiver, [span]) => shifted(call, receiver, ticksOf(span as Value)),
  [`${DATE_TIME_OFFSET}.AddDays`]: addUnit(TICKS_PER_DAY),
  [`${DATE_TIME_OFFSET}.AddHours`]: addUnit(TICKS_PER_HOUR),
  [`${DATE_TIME_OFFSET}.AddMinutes`]: addUnit(TICKS_PER_MINUTE),
  [`${DATE_TIME_OFFSET}.AddSeconds`]: addUnit(TICKS_PER_SECOND),
  [`${DATE_TIME_OFFSET}.AddMilliseconds`]: addUnit(TICKS_PER_MILLISECOND),
  [`${DATE_TIME_OFFSET}.AddTicks`]: (call, receiver, [ticks]) => shifted(call, receiver, ticks as bigint),
  [`${DATE_TIME_OFFSET}.AddMonths`]: addMonths(1, 'months'),
  [`${DATE_TIME_OFFSET}.AddYears`]: addMonths(12, 'value'),
  [`${DATE_TIME_OFFSET}.Subtract(DateTimeOffset)`]: (call, receiver, [other]) =>
    timeSpan(call, ticksOf(receiver) - ticksOf(other as Value)),
  [`${DATE_TIME_OFFSET}.Subtract(TimeSpan)`]: (call, receiver, [span]) =>
    shifted(call, receiver, -ticksOf(span as Value)),
  [`${DATE_TIME_OFFSET}.ToOffset`]: (call, receiver, [offset]) => {
    const ticks = ticksOf(offset as Value);
    return dateTimeOffset(call, checkedDateTicks(ticksOf(receiver) + ticks, 't'), ticks);
  },
  [`${DATE_TIME_OFFSET}.ToUniversalTime`]: (call, receiver) => dateTimeOffset(call, ticksOf(receiver), 0n),
  [`${DATE_TIME_OFFSET}.ToLocalTime`]: (call, receiver) =>
    dateTimeOffset(call, clampedDateTicks(ticksOf(receiver) + localUtcOffset(receiver)), localUtcOffset(receiver)),
  // Unix time counts whole units down from the UTC time, so a time just before 1970 is -1 second.
  [`${DATE_TIME_OFFSET}.ToUnixTimeSeconds`]: (_call, receiver) =>
    ticksOf(receiver) / TICKS_PER_SECOND - UNIX_EPOCH_SECONDS,
  [`${DATE_TIME_OFFSET}.ToUnixTimeMilliseconds`]: (_call, receiver) =>
    ticksOf(receiver) / TICKS_PER_MILLISECOND - UNIX_EPOCH_SECONDS * 1000n,
  [`${DATE_TIME_OFFSET}.FromUnixTimeSeconds`]: (call, _receiver, [seconds]) =>
    fromUnixTime(call, seconds as bigint, TICKS_PER_SECOND, 'seconds'),
  [`${DATE_TIME_OFFSET}.FromUnixTimeMilliseconds`]: (call, _receiver, [milliseconds]) =>
    fromUnixTime(call, milliseconds as bigint, TICKS_PER_MILLISECOND, 'milliseconds'),
  [`${DATE_TIME_OFFSET}.Deconstruct`]: (call, receiver, [date, time, offset]) => {
    const clock = clockTicks(receiver);
    refOf(date).set(new CsStruct(libraryType(call, 'System.DateOnly'), [Number(clock / TICKS_PER_DAY)]));
    refOf(time).set(new CsStruct(libraryType(call, 'System.TimeOnly'), [clock % TICKS_PER_DAY]));
    refOf(offset).set(timeSpan(call, offsetOf(receiver)));
    return;
  },
  [`${DATE_TIME_OFFSET}.CompareTo`]: (_call, receiver, [other]) => timeCompare(receiver, other as Value),
  [`${DATE_TIME_OFFSET}.Compare`]: (_call, _receiver, [first, second]) => timeCompare(first as Value, second as Value),
  [`${DATE_TIME_OFFSET}.Equals(DateTimeOffset)`]: (_call, receiver, [other]) => timeEquals(receiver, other as Value),
  [`${DATE_TIME_OFFSET}.Equals(object?)`]: (_call, receiver, [other]) => timeEquals(receiver, other as Value),
  [`${DATE_TIME_OFFSET}.Equals(DateTimeOffset, DateTimeOffset)`]: (_call, _receiver, [first, second]) =>
    timeEquals(first as Value, second as Value),
  [`${DATE_TIME_OFFSET}.EqualsExact`]: (_call, receiver, [other]) =>
    timeEquals(receiver, other as Value) && offsetOf(receiver) === offsetOf(other as Value),
  [`${DATE_TIME_OFFSET}.GetHashCode`]: (_call, receiver) =>
    Number(BigInt.asIntN(32, ticksOf(receiver) ^ (ticksOf(receiver) >> 32n))),
  [`${DATE_TIME_OFFSET}.ToString()`]: (call, receiver) => offsetText(call, receiver, undefined),
  [`${DATE_TIME_OFFSET}.ToString(string?)`]: (call, receiver, [format]) => offsetText(call, receiver, format as Value),
  [`${DATE_TIME_OFFSET}.ToString(IFormatProvider?)`]: (call, receiver, [provider]) =>
    offsetText(call, receiver, undefined, provider as Value),
  [`${DATE_TIME_OFFSET}.ToString(string?, IFormatProvider?)`]: (call, receiver, [format, provider]) =>
    offsetText(call, receiver, format as Value, provider as Value),
  ...dateParsing(parsedOffset, DATE_TIME_OFFSET),
  [`${DATE_TIME_OFFSET}.op_Implicit`]: (call, _receiver, [value]) =>
    dateTimeOffset(call, ticksOf(value as Value), offsetOfKind(value as Value)),
  [`${DATE_TIME_OFFSET}.op_Addition`]: (call, _receiver, [value, span]) =>
    shifted(call, value as Value, ticksOf(span as Value), 't'),
  [`${DATE_TIME_OFFSET}.op_Subtraction(DateTimeOffset, TimeSpan)`]: (call, _receiver, [value, span]) =>
    shifted(call, value as Value, -ticksOf(span as Value), 't'),
  [`${DATE_TIME_OFFSET}.op_Subtraction(DateTimeOffset, DateTimeOffset)`]: (call, _receiver, [left, right]) =>
    timeSpan(call, ticksOf(left as Value) - ticksOf(right as Value)),
  ...comparisons(DATE_TIME_OFFSET),
});
