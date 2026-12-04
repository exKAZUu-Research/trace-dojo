import { type Culture, INVARIANT, parsingCulture } from '../cultures';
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
import { arrayValues, fail, failNull, refOf } from './support';

/**
 * TimeSpan's parsing (`Parse`, `ParseExact`, and their `Try` forms) and the members that .NET 7 to 9 added: the
 * microsecond and nanosecond parts of TimeSpan and DateTime, the integer `From*` factories, `Multiply`, `Divide`, and
 * `Compare`.
 */

const TIME_SPAN = 'System.TimeSpan';
const MAX_TICKS = 9_223_372_036_854_775_807n;
const MIN_TICKS = -9_223_372_036_854_775_808n;
const TICKS_PER_MICROSECOND = 10n;
const INVALID_FORMAT = 'Input string was not in a correct format.';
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

const FORMAT_ERROR: Failure = { kind: 'format', message: INVALID_FORMAT };

/**
 * The shapes each standard format reads: `c` is `[-][d.]hh:mm[:ss[.fffffff]]` or days alone, `g` is
 * `[-][d:]h:mm[:ss[.FFFFFFF]]` or days alone, and `G` is `[-]d:hh:mm:ss.fffffff` with every part.
 */
const STANDARD_SHAPES: Readonly<Record<'c' | 'g' | 'G', readonly string[]>> = {
  c: ['', ':', '::', 'D:', 'D::', '::F', 'D::F'],
  g: ['', ':', '::', ':::', '::F', ':::F'],
  G: [':::F'],
};

/**
 * `TimeSpan.Parse`: `[-]d`, `[-][d.]h:m[:s[.f]]`, or `[-]d:h:m:s[.f]` with whitespace around, the fraction after a dot
 * or the culture's decimal separator, as .NET's lenient parse reads it.
 */
function parseTimeSpan(input: string, culture: Culture, standard?: 'c' | 'g' | 'G'): bigint | Failure {
  const text = trimmed(input);
  const isNegative = text.startsWith('-');
  const found = tokens(isNegative ? text.slice(1) : text, culture.symbols.decimalSeparator);
  const shape = found && SHAPES[found.shape];
  if (!found || !shape) return standard ? FORMAT_ERROR : unrecognized(input);
  if (standard && !STANDARD_SHAPES[standard].includes(found.shape)) return FORMAT_ERROR;
  // The constant and long general formats read at most seven fraction digits, where the lenient parse overflows.
  if (standard && standard !== 'g' && found.shape.endsWith('F') && found.numbers.at(-1)!.length > 7)
    return FORMAT_ERROR;
  if (found.numbers.some((number) => number.length > 10)) return { kind: 'overflow' };
  const [days, hours, minutes, seconds, fraction] = shape.map((index) =>
    index === undefined ? '' : found.numbers[index]
  );
  const ticks = ticksOfComponents(isNegative, days, hours, minutes, seconds, fraction);
  // .NET reads `a:b:c` as days, hours, and minutes when it is out of range as hours, minutes, and seconds.
  if (found.shape === '::' && standard !== 'c' && typeof ticks !== 'bigint')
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

// ---- Exact formats ----

/** The fewest and most digits that a custom specifier reads, by its letter and how many times it is repeated. */
function digitLimits(char: string, count: number): [number, number] | undefined {
  if (char === 'd') return count > 8 ? undefined : [count, 8];
  if (char === 'h' || char === 'm' || char === 's') return count > 2 ? undefined : [count, 2];
  if (char === 'f') return count > 7 ? undefined : [count, count];
  if (char === 'F') return count > 7 ? undefined : [0, count];
  return undefined;
}

/** The literal text at a format's index, quoted, escaped, or `%`'s nothing, and the index after it. */
function formatLiteral(format: string, index: number): { text: string; next: number } | 'none' | Failure {
  const char = format[index];
  if (char === "'" || char === '"') {
    const close = format.indexOf(char, index + 1);
    return close === -1 ? FORMAT_ERROR : { text: format.slice(index + 1, close), next: close + 1 };
  }
  if (char === '\\') return index + 1 >= format.length ? FORMAT_ERROR : { text: format[index + 1], next: index + 2 };
  if (char === '%') return { text: '', next: index + 1 };
  return 'none';
}

/** The digits that the specifier at a format's index reads from the rest of a string, kept in its part's value. */
function readSpecifier(
  format: string,
  index: number,
  rest: string,
  values: Record<string, string>
): { digits: string; next: number } | Failure {
  const char = format[index];
  let count = 1;
  while (format[index + count] === char) count++;
  const limits = digitLimits(char, count);
  const key = char === 'F' ? 'f' : char;
  if (!limits || values[key] !== '') return FORMAT_ERROR;
  const digits = new RegExp(`^[0-9]{${limits[0]},${limits[1]}}`).exec(rest)?.[0];
  if (digits === undefined) return FORMAT_ERROR;
  values[key] = digits;
  return { digits, next: index + count };
}

/**
 * A custom TimeSpan format read against a string: `d` to `dddddddd`, `h`/`hh`, `m`/`mm`, `s`/`ss`, `f`… and `F`…
 * with quoted and escaped literals, which must match the whole string; each part may appear once.
 */
function parseCustom(text: string, format: string): bigint | Failure {
  const values: Record<string, string> = { d: '', h: '', m: '', s: '', f: '' };
  let position = 0;
  let index = 0;
  while (index < format.length) {
    const literal = formatLiteral(format, index);
    if (literal !== 'none') {
      if ('kind' in literal || !text.startsWith(literal.text, position)) return FORMAT_ERROR;
      position += literal.text.length;
      index = literal.next;
      continue;
    }
    const part = readSpecifier(format, index, text.slice(position), values);
    if ('kind' in part) return part;
    position += part.digits.length;
    index = part.next;
  }
  if (position !== text.length) return FORMAT_ERROR;
  return ticksOfComponents(false, values.d, values.h, values.m, values.s, values.f);
}

/** `ParseExact` of one format: a standard one (`c`, `g`, `G`) in its own shapes, or a custom one, negated by the style. */
function parseExact(text: string, format: string, culture: Culture, assumeNegative: boolean): bigint | Failure {
  if (format.length === 1) {
    if (format === 'c' || format === 't' || format === 'T') return parseTimeSpan(text, INVARIANT, 'c');
    if (format === 'g' || format === 'G') return parseTimeSpan(text, culture, format);
    return { kind: 'format', message: `Format specifier '${format}' was invalid.` };
  }
  const result = parseCustom(text, format);
  return typeof result === 'bigint' && assumeNegative ? -result : result;
}

/** The first of the formats that reads the string, or the failure of the last one, as .NET tries them in order. */
function parseExactAny(text: string, formats: string[], culture: Culture, assumeNegative: boolean): bigint | Failure {
  let result: bigint | Failure = FORMAT_ERROR;
  for (const format of formats) {
    result = parseExact(text, format, culture, assumeNegative);
    if (typeof result === 'bigint') return result;
  }
  return result;
}

// ---- Natives ----

/** The arguments of a `Parse`, `ParseExact`, or `Try` overload, by the parameters' names. */
function parseArguments(
  call: NativeCall,
  args: readonly unknown[]
): { text: Value; formats: string[] | undefined; culture: Culture; assumeNegative: boolean } {
  const argument = (name: string): Value =>
    args[call.method.parameters.findIndex((parameter) => parameter.name === name)] as Value;
  const format = argument('format');
  const formats = argument('formats');
  return {
    text: argument('input') ?? argument('s'),
    formats:
      formats === undefined
        ? format === undefined
          ? undefined
          : [format as string]
        : (arrayValues(formats) as string[]),
    culture: parsingCulture(call.frame.runtime, argument('formatProvider'), 'dateTime', call.row),
    assumeNegative: ((argument('styles') as number | undefined) ?? 0) === 1,
  };
}

function parsed(call: NativeCall, args: readonly unknown[], isExact: boolean): bigint | Failure {
  const { text, formats, culture, assumeNegative } = parseArguments(call, args);
  const input = text as string;
  return isExact ? parseExactAny(input, formats ?? [], culture, assumeNegative) : parseTimeSpan(input, culture);
}

const strictParse =
  (isExact: boolean): NativeMethod =>
  (call, _receiver, args) => {
    const { text, formats } = parseArguments(call, args);
    if (text === undefined) failNull('input');
    if (isExact && formats === undefined) failNull('format');
    const result = parsed(call, args, isExact);
    if (typeof result === 'bigint') return timeSpan(call, result);
    if (result.kind === 'overflow') fail('System.OverflowException', overflowMessage(text as string));
    return fail('System.FormatException', result.message);
  };

const tryParse =
  (isExact: boolean): NativeMethod =>
  (call, _receiver, args) => {
    const { text, formats } = parseArguments(call, args);
    const result = text === undefined || (isExact && formats === undefined) ? undefined : parsed(call, args, isExact);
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
  [`${TIME_SPAN}.Parse`]: strictParse(false),
  [`${TIME_SPAN}.ParseExact`]: strictParse(true),
  [`${TIME_SPAN}.TryParse`]: tryParse(false),
  [`${TIME_SPAN}.TryParseExact`]: tryParse(true),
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
export function ticksOfMicrosecondParts(parts: Value[]): bigint {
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
