import { type Culture, INVARIANT, providerCulture } from '../cultures';
import type { TextBudget } from '../meteredText';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import { defaultCompare, valuesEqual } from '../objects';
import { nullableUnderlying } from '../types';
import { CsStruct, stringText, type Value } from '../values';
import { exactDate } from './exactDates';
import { typeObject, typeOf } from './nativesCore';
import { parsedDate, type ZonedTicks } from './nativesDateParsing';
import {
  addedMonths,
  badFormat,
  comparisons,
  formatDate,
  MAX_DATE_TICKS,
  partsOf,
  TICKS_PER_DAY,
  ticksFromParts,
  ticksOf,
  timeCompare,
  timeEquals,
  UNSPECIFIED,
} from './nativesTime';
import { evaluatorOf, fail, failNull, failOutOfRange, libraryType, refOf } from './support';

const DATE_ONLY = 'System.DateOnly';
const MAX_DAY_NUMBER = MAX_DATE_TICKS / TICKS_PER_DAY;

/** The formats that write only a date, as custom formats; every other standard format fails. */
const ROUND_TRIP_FORMAT = "yyyy'-'MM'-'dd";
const DATE_STANDARD_FORMATS = 'dDmMyY';
const RFC_FORMAT = 'ddd, dd MMM yyyy';
const FIXED_PATTERNS = { o: ROUND_TRIP_FORMAT, O: ROUND_TRIP_FORMAT, r: RFC_FORMAT, R: RFC_FORMAT };

/** Formats a DateOnly, which keeps the ticks of its midnight, by a standard or custom format without a time. */
export function formatDateOnly(
  budget: TextBudget,
  value: CsStruct,
  format: string | undefined,
  culture: Culture
): string {
  const pattern = format || 'd';
  const ticks = ticksOf(value);
  const fixed = (FIXED_PATTERNS as Record<string, string | undefined>)[pattern];
  if (fixed) return formatDate(budget, ticks, UNSPECIFIED, fixed, INVARIANT);
  const specifiers = pattern.replaceAll(/'[^']*'|"[^"]*"|\\[^]/g, '');
  if (pattern.length === 1 ? !DATE_STANDARD_FORMATS.includes(pattern) : /[:tfFhHmszK]/.test(specifiers))
    throw badFormat();
  return formatDate(budget, ticks, UNSPECIFIED, pattern, culture);
}

function dateOnly(call: NativeCall, ticks: bigint): CsStruct {
  return new CsStruct(libraryType(call, DATE_ONLY), [ticks - (ticks % TICKS_PER_DAY)]);
}

/** A time that follows the date after a space, which a DateOnly rejects; .NET ignores one after a `T`. */
const SPACED_TIME = /\d\s+\d{1,2}(?::|時)/;

function parsedDateOnly(call: NativeCall, args: Value[]): ZonedTicks | string {
  const text = args[0] as string;
  const date = parsedDate(call, args);
  if (typeof date === 'string') return notRecognized(text);
  return date.offset !== undefined || SPACED_TIME.test(stringText(text)) ? notDateOnly(text) : date;
}

function parsedExactDateOnly(call: NativeCall, args: Value[]): ZonedTicks | string {
  const date = exactDate(call, args, FIXED_PATTERNS);
  if (typeof date === 'string') return notRecognized(args[0] as string);
  return date.offset === undefined ? date : notDateOnly(args[0] as string);
}

function notRecognized(text: Value): string {
  return `String '${stringText(text as string)}' was not recognized as a valid DateOnly.`;
}

function notDateOnly(text: Value): string {
  return `String '${stringText(text as string)}' contains parts which are not specific to the DateOnly.`;
}

const strict =
  (parse: typeof parsedDateOnly): NativeMethod =>
  (call, _receiver, args) => {
    if (args[0] === undefined) failNull('s');
    const date = parse(call, args as Value[]);
    return typeof date === 'string' ? fail('System.FormatException', date) : dateOnly(call, date.ticks);
  };

const lenient =
  (parse: typeof parsedDateOnly): NativeMethod =>
  (call, _receiver, args) => {
    const date = args[0] === undefined ? '' : parse(call, args as Value[]);
    refOf(args.at(-1) as Value).set(dateOnly(call, typeof date === 'string' ? 0n : date.ticks));
    return typeof date !== 'string';
  };

const part =
  (read: (parts: ReturnType<typeof partsOf>) => Value): NativeMethod =>
  (_call, receiver) =>
    read(partsOf(ticksOf(receiver)));

/** `AddMonths` or `AddYears`, whose count has the bound and the names that DateTime's method of the name gives. */
const addMonths =
  (unit: string, monthsPerUnit: number, bound: number, paramName: string): NativeMethod =>
  (call, receiver, [count]) => {
    if (Math.abs(count as number) > bound)
      fail('System.ArgumentOutOfRangeException', `${unit} value must be between +/-${bound}.`, paramName);
    return dateOnly(call, addedMonths(ticksOf(receiver), (count as number) * monthsPerUnit, paramName));
  };

const dayNumberOf = (receiver: Value): bigint => ticksOf(receiver) / TICKS_PER_DAY;

const toText: NativeMethod = (call, receiver, args) => {
  const argument = (name: string): Value =>
    args[call.method.parameters.findIndex((parameter) => parameter.name === name)] as Value;
  return formatDateOnly(
    call.frame.runtime,
    receiver as CsStruct,
    argument('format') as string | undefined,
    providerCulture(call.frame.runtime, argument('provider'), 'dateTime')
  );
};

const inFormat =
  (format: string): NativeMethod =>
  (call, receiver) =>
    formatDateOnly(
      call.frame.runtime,
      receiver as CsStruct,
      format,
      providerCulture(call.frame.runtime, undefined, 'dateTime')
    );

defineNatives({
  [`${DATE_ONLY}..ctor`]: (_call, receiver, [year, month, day]) => {
    (receiver as CsStruct).fields[0] = ticksFromParts(year as number, month as number, day as number);
    return;
  },
  [`${DATE_ONLY}.get_MinValue`]: (call) => dateOnly(call, 0n),
  [`${DATE_ONLY}.get_MaxValue`]: (call) => dateOnly(call, MAX_DATE_TICKS),
  [`${DATE_ONLY}.get_Year`]: part((parts) => parts.year),
  [`${DATE_ONLY}.get_Month`]: part((parts) => parts.month),
  [`${DATE_ONLY}.get_Day`]: part((parts) => parts.day),
  [`${DATE_ONLY}.get_DayOfWeek`]: part((parts) => parts.dayOfWeek),
  [`${DATE_ONLY}.get_DayOfYear`]: part((parts) => parts.dayOfYear),
  [`${DATE_ONLY}.get_DayNumber`]: (_call, receiver) => Number(dayNumberOf(receiver)),
  [`${DATE_ONLY}.GetHashCode`]: (_call, receiver) => Number(dayNumberOf(receiver)),
  [`${DATE_ONLY}.AddDays`]: (call, receiver, [days]) => {
    const number = dayNumberOf(receiver) + BigInt(days as number);
    if (number < 0n || number > MAX_DAY_NUMBER)
      fail('System.ArgumentOutOfRangeException', 'Value to add was out of range.', 'value');
    return dateOnly(call, number * TICKS_PER_DAY);
  },
  [`${DATE_ONLY}.AddMonths`]: addMonths('Months', 1, 120_000, 'months'),
  [`${DATE_ONLY}.AddYears`]: addMonths('Years', 12, 10_000, 'value'),
  [`${DATE_ONLY}.CompareTo`]: (_call, receiver, [other]) => timeCompare(receiver, other as Value),
  [`${DATE_ONLY}.Equals`]: (_call, receiver, [other]) => timeEquals(receiver, other as Value),
  [`${DATE_ONLY}.Deconstruct`]: (_call, receiver, [year, month, day]) => {
    const parts = partsOf(ticksOf(receiver));
    refOf(year).set(parts.year);
    refOf(month).set(parts.month);
    refOf(day).set(parts.day);
    return;
  },
  [`${DATE_ONLY}.FromDateTime`]: (call, _receiver, [date]) => dateOnly(call, ticksOf(date as Value)),
  [`${DATE_ONLY}.FromDayNumber`]: (call, _receiver, [number]) => {
    if ((number as number) < 0 || (number as number) > Number(MAX_DAY_NUMBER))
      failOutOfRange(
        call,
        'dayNumber',
        'Day number must be between 0 and DateOnly.MaxValue.DayNumber.',
        String(number as number)
      );
    return dateOnly(call, BigInt(number as number) * TICKS_PER_DAY);
  },
  [`${DATE_ONLY}.Parse`]: strict(parsedDateOnly),
  [`${DATE_ONLY}.TryParse`]: lenient(parsedDateOnly),
  [`${DATE_ONLY}.ParseExact`]: strict(parsedExactDateOnly),
  [`${DATE_ONLY}.TryParseExact`]: lenient(parsedExactDateOnly),
  [`${DATE_ONLY}.ToString`]: toText,
  [`${DATE_ONLY}.ToLongDateString`]: inFormat('D'),
  [`${DATE_ONLY}.ToShortDateString`]: inFormat('d'),
  ...comparisons(DATE_ONLY),
});

defineNatives({
  'System.Nullable.Compare': (call, _receiver, [a, b]) =>
    defaultCompare(evaluatorOf(call), a as Value, b as Value, call.frame),
  'System.Nullable.Equals': (call, _receiver, [a, b]) =>
    valuesEqual(evaluatorOf(call), a as Value, b as Value, call.frame),
  'System.Nullable.GetUnderlyingType': (call, _receiver, [type]) => {
    if (type === undefined) failNull('nullableType');
    const given = typeOf(type as Value);
    const underlying = typeof given === 'string' ? undefined : nullableUnderlying(given);
    return underlying && underlying.kind !== 'typeParameter' ? typeObject(call, underlying) : undefined;
  },
});
