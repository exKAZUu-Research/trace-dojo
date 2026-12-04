import { type Culture, parsingCulture } from '../cultures';
import { defineNatives, type NativeCall, type NativeMethod } from '../natives';
import type { CsStruct, Value } from '../values';
import { WHITESPACE } from './nativesString';
import {
  checkedKind,
  fromUnit,
  scaledTicks,
  setDate,
  shifted,
  TICKS_PER_DAY,
  TICKS_PER_HOUR,
  TICKS_PER_MILLISECOND,
  TICKS_PER_MINUTE,
  TICKS_PER_SECOND,
  ticksFromDouble,
  ticksOf,
  ticksOfParts,
  timeSpan,
} from './nativesTime';
import { fail, failNull, refOf } from './support';

/**
 * TimeSpan's parsing (`Parse`, `ParseExact`, and their `Try` forms) and the members that .NET 7 to 9 added: the
 * microsecond and nanosecond parts of TimeSpan and DateTime, the integer `From*` factories, `Multiply`, `Divide`, and
 * `Compare`.
 */

const TIME_SPAN = 'System.TimeSpan';
const MAX_TICKS = 9_223_372_036_854_775_807n;
const MIN_TICKS = -9_223_372_036_854_775_808n;
const TICKS_PER_MICROSECOND = 10n;
/** The days of `TimeSpan.MaxValue`, which the days of a string may not pass. */
const MAX_DAYS = 10_675_199;

/** Why a string is no TimeSpan: a FormatException's message, or the OverflowException of a component out of range. */
type Failure = { kind: 'format'; message: string } | { kind: 'overflow' };

function overflowMessage(text: string): string {
  return `The TimeSpan string '${text}' could not be parsed because at least one of the numeric components is out of range or contains too many digits.`;
}

function unrecognized(text: string): Failure {
  return { kind: 'format', message: `String '${text}' was not recognized as a valid TimeSpan.` };
}

/** The ticks of days, hours, minutes, seconds, and a fraction's digits, or an overflow when one is out of range. */
function ticksOfComponents(
  isNegative: boolean,
  days: string,
  hours: string,
  minutes: string,
  seconds: string,
  fraction: string
): bigint | Failure {
  const [d, h, m, s] = [days, hours, minutes, seconds].map((part) => (part === '' ? 0 : Number(part)));
  if (d > MAX_DAYS || h > 23 || m > 59 || s > 59 || fraction.length > 7) return { kind: 'overflow' };
  const ticks =
    BigInt(d) * TICKS_PER_DAY +
    BigInt(h) * TICKS_PER_HOUR +
    BigInt(m) * TICKS_PER_MINUTE +
    BigInt(s) * TICKS_PER_SECOND +
    BigInt(fraction.padEnd(7, '0') || '0');
  const signed = isNegative ? -ticks : ticks;
  return signed > MAX_TICKS || signed < MIN_TICKS ? { kind: 'overflow' } : signed;
}

/** The kind of a separator in `Parse`'s string: `:`, `D` for a dot before days, `F` before a fraction, or none. */
function separatorAt(rest: string, decimal: string, shape: string): { kind: string; length: number } | undefined {
  if (rest.startsWith(':')) return { kind: ':', length: 1 };
  if (rest.startsWith('.')) return { kind: shape.includes(':') ? 'F' : 'D', length: 1 };
  return rest.startsWith(decimal) ? { kind: 'F', length: decimal.length } : undefined;
}

/** A string's numbers and the shape of the separators between them, or undefined for another character. */
function tokens(body: string, decimal: string): { numbers: string[]; shape: string } | undefined {
  const numbers: string[] = [];
  let shape = '';
  let index = 0;
  for (;;) {
    const digits = /^[0-9]*/.exec(body.slice(index))?.[0] ?? '';
    if (digits === '') return undefined;
    numbers.push(digits);
    index += digits.length;
    if (index === body.length) return { numbers, shape };
    const separator = separatorAt(body.slice(index), decimal, shape);
    if (!separator) return undefined;
    shape += separator.kind;
    index += separator.length;
  }
}

/** The days, hours, minutes, seconds, and fraction that each shape of `Parse`'s numbers stands for, by their indexes. */
const SHAPES: Readonly<Record<string, readonly (number | undefined)[]>> = {
  '': [0, undefined, undefined, undefined, undefined],
  ':': [undefined, 0, 1, undefined, undefined],
  '::': [undefined, 0, 1, 2, undefined],
  'D:': [0, 1, 2, undefined, undefined],
  'D::': [0, 1, 2, 3, undefined],
  ':::': [0, 1, 2, 3, undefined],
  '::F': [undefined, 0, 1, 2, 3],
  'D::F': [0, 1, 2, 3, 4],
  ':::F': [0, 1, 2, 3, 4],
};

/**
 * `TimeSpan.Parse`: `[-]d`, `[-][d.]h:m[:s[.f]]`, or `[-]d:h:m:s[.f]` with whitespace around, the fraction after a dot
 * or the culture's decimal separator, as .NET's lenient parse reads it.
 */
function parseTimeSpan(input: string, culture: Culture): bigint | Failure {
  const text = trimmed(input);
  const isNegative = text.startsWith('-');
  const found = tokens(isNegative ? text.slice(1) : text, culture.symbols.decimalSeparator);
  const shape = found && SHAPES[found.shape];
  if (!found || !shape) return unrecognized(input);
  if (found.numbers.some((number) => number.length > 10)) return { kind: 'overflow' };
  const [days, hours, minutes, seconds, fraction] = shape.map((index) =>
    index === undefined ? '' : found.numbers[index]
  );
  const ticks = ticksOfComponents(isNegative, days, hours, minutes, seconds, fraction);
  // .NET reads `a:b:c` as days, hours, and minutes when it is out of range as hours, minutes, and seconds.
  if (found.shape === '::' && typeof ticks !== 'bigint')
    return ticksOfComponents(isNegative, hours, minutes, seconds, '', '');
  return ticks;
}

function trimmed(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && WHITESPACE.test(text[start])) start++;
  while (end > start && WHITESPACE.test(text[end - 1])) end--;
  return text.slice(start, end);
}

// ---- Natives ----

/** A `Parse` or `TryParse` overload's string and the ticks it reads, by the parameters' names. */
function parsed(call: NativeCall, args: readonly unknown[]): { text: Value; result: bigint | Failure | undefined } {
  const argument = (name: string): Value =>
    args[call.method.parameters.findIndex((parameter) => parameter.name === name)] as Value;
  const text = argument('input') ?? argument('s');
  const culture = parsingCulture(call.frame.runtime, argument('formatProvider'), 'dateTime', call.row);
  return { text, result: text === undefined ? undefined : parseTimeSpan(text as string, culture) };
}

const strictParse: NativeMethod = (call, _receiver, args) => {
  const { text, result } = parsed(call, args);
  if (result === undefined) return failNull('input');
  if (typeof result === 'bigint') return timeSpan(call, result);
  if (result.kind === 'overflow') fail('System.OverflowException', overflowMessage(text as string));
  return fail('System.FormatException', result.message);
};

const tryParse: NativeMethod = (call, _receiver, args) => {
  const { result } = parsed(call, args);
  const isParsed = typeof result === 'bigint';
  refOf(args.at(-1) as Value).set(timeSpan(call, isParsed ? result : 0n));
  return isParsed;
};

/** An integer `From*` factory: the units it names and the smaller ones after them, which .NET adds without overflow. */
function unitTicks(units: readonly bigint[], args: readonly unknown[]): bigint {
  let ticks = 0n;
  for (const [index, value] of args.entries()) ticks += BigInt(value as number | bigint) * units[index];
  if (ticks > MAX_TICKS || ticks < MIN_TICKS)
    fail('System.ArgumentOutOfRangeException', 'TimeSpan overflowed because the duration is too long.');
  return ticks;
}

const fromUnits =
  (units: readonly bigint[]): NativeMethod =>
  (call, _receiver, args) =>
    timeSpan(call, unitTicks(units, args));

const UNITS = [
  TICKS_PER_DAY,
  TICKS_PER_HOUR,
  TICKS_PER_MINUTE,
  TICKS_PER_SECOND,
  TICKS_PER_MILLISECOND,
  TICKS_PER_MICROSECOND,
];

defineNatives({
  [`${TIME_SPAN}.Parse`]: strictParse,
  [`${TIME_SPAN}.TryParse`]: tryParse,
  [`${TIME_SPAN}..ctor(int, int, int, int, int, int)`]: (_call, receiver, args) => {
    (receiver as CsStruct).fields[0] = unitTicks(UNITS, args);
    return;
  },
  [`${TIME_SPAN}.FromDays(int)`]: fromUnits(UNITS),
  [`${TIME_SPAN}.FromDays(int, int, long, long, long, long)`]: fromUnits(UNITS),
  [`${TIME_SPAN}.FromHours(int)`]: fromUnits(UNITS.slice(1)),
  [`${TIME_SPAN}.FromHours(int, long, long, long, long)`]: fromUnits(UNITS.slice(1)),
  [`${TIME_SPAN}.FromMinutes(long)`]: fromUnits(UNITS.slice(2)),
  [`${TIME_SPAN}.FromMinutes(long, long, long, long)`]: fromUnits(UNITS.slice(2)),
  [`${TIME_SPAN}.FromSeconds(long)`]: fromUnits(UNITS.slice(3)),
  [`${TIME_SPAN}.FromSeconds(long, long, long)`]: fromUnits(UNITS.slice(3)),
  [`${TIME_SPAN}.FromMilliseconds(long, long)`]: fromUnits(UNITS.slice(4)),
  [`${TIME_SPAN}.FromMicroseconds(long)`]: fromUnits(UNITS.slice(5)),
  [`${TIME_SPAN}.FromMicroseconds(double)`]: fromUnit(TICKS_PER_MICROSECOND),
  [`${TIME_SPAN}.Multiply`]: (call, receiver, [factor]) =>
    timeSpan(
      call,
      scaledTicks(Number(ticksOf(receiver)), factor as number, (ticks, by) => ticks * by, 'factor')
    ),
  [`${TIME_SPAN}.Divide(double)`]: (call, receiver, [divisor]) =>
    timeSpan(
      call,
      scaledTicks(Number(ticksOf(receiver)), divisor as number, (ticks, by) => ticks / by, 'divisor')
    ),
  [`${TIME_SPAN}.Divide(TimeSpan)`]: (_call, receiver, [other]) =>
    Number(ticksOf(receiver)) / Number(ticksOf(other as Value)),
  [`${TIME_SPAN}.get_Microseconds`]: (_call, receiver) => Number((ticksOf(receiver) / TICKS_PER_MICROSECOND) % 1000n),
  [`${TIME_SPAN}.get_Nanoseconds`]: (_call, receiver) => Number(ticksOf(receiver) % TICKS_PER_MICROSECOND) * 100,
  [`${TIME_SPAN}.get_TotalMicroseconds`]: (_call, receiver) => Number(ticksOf(receiver)) / 10,
  [`${TIME_SPAN}.get_TotalNanoseconds`]: (_call, receiver) => Number(ticksOf(receiver)) * 100,
  [`${TIME_SPAN}.Compare`]: (_call, _receiver, [a, b]) => {
    const [x, y] = [ticksOf(a as Value), ticksOf(b as Value)];
    return x < y ? -1 : x > y ? 1 : 0;
  },
});

/** The ticks of a date's parts, with a microsecond after the millisecond as the newer constructors take it. */
function ticksOfMicrosecondParts(parts: Value[]): bigint {
  const ticks = ticksOfParts(parts.slice(0, 7));
  if (parts.length < 8) return ticks;
  const microsecond = parts[7] as number;
  if (microsecond < 0 || microsecond > 999)
    fail('System.ArgumentOutOfRangeException', 'Valid values are between 0 and 999, inclusive.', 'microsecond');
  return ticks + BigInt(microsecond) * TICKS_PER_MICROSECOND;
}

defineNatives({
  'System.DateTime..ctor(int, int, int, int, int, int, int, int)': (_call, receiver, parts) =>
    setDate(receiver, ticksOfMicrosecondParts(parts as Value[])),
  'System.DateTime..ctor(int, int, int, int, int, int, int, int, DateTimeKind)': (_call, receiver, args) => {
    const kind = checkedKind(args[8] as Value);
    return setDate(receiver, ticksOfMicrosecondParts(args.slice(0, 8) as Value[]), kind);
  },
  'System.DateTime.get_Microsecond': (_call, receiver) => Number((ticksOf(receiver) / TICKS_PER_MICROSECOND) % 1000n),
  'System.DateTime.get_Nanosecond': (_call, receiver) => Number(ticksOf(receiver) % TICKS_PER_MICROSECOND) * 100,
  'System.DateTime.AddMicroseconds': (call, receiver, [value]) =>
    shifted(call, receiver, ticksFromDouble(value as number, TICKS_PER_MICROSECOND, 'parts')),
});
