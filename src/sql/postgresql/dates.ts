// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { type DateArithmetic, standardDateArithmetic } from '../dates';
import { SqlRuntimeError, unsupported } from '../errors';
import type { FunctionContext, ScalarFunction, SqlFunctions } from '../functions';
import type { SqlType, TypedOperand } from '../types';
import { SqlDecimal, type SqlValue } from '../values';
import { integerOf, postgresqlText } from './values';

/**
 * Dates and timestamps are text in ISO form (`2024-01-31`, `2024-01-31 09:00:00`). An interval is text in PostgreSQL's
 * output form (`1 year 2 mons 3 days 04:05:06`), whose type has the kind `any`, which no other PostgreSQL type has.
 */
export const INTERVAL_KIND: SqlType['kind'] = 'any';

interface DateTime {
  year: number;
  month: number;
  day: number;
  /** Seconds since midnight, with a fraction. */
  seconds: number;
  /** A `timestamp with time zone` in the session's zone, UTC, which shows as `+00`. */
  utc?: boolean;
}

interface Interval {
  months: number;
  days: number;
  seconds: number;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** `DATE` input: ISO dates with `-`, `/` or `.`, `YYYYMMDD`, `MM/DD/YYYY` and month names, with a time that is dropped. */
export function parseDate(text: string): string | undefined {
  const parsed = parseDateTime(text);
  return parsed && dateText(parsed);
}

/** `TIMESTAMP` input, in the forms {@link parseDate} reads, with an optional time, dropping a `+00` zone. */
export function parseTimestamp(text: string): string | undefined {
  const parsed = parseDateTime(text);
  return parsed && timestampText({ ...parsed, utc: false });
}

function parseDateTime(text: string): DateTime | undefined {
  const zone = /\s*\+00(?::00)?$/.exec(text.trim());
  const trimmed = zone ? text.trim().slice(0, zone.index) : text.trim();
  const timeMatch = /(?:^|[\sT])(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?$/.exec(trimmed);
  const datePart = timeMatch ? trimmed.slice(0, timeMatch.index).trim() : trimmed;
  let year: number;
  let month: number;
  let day: number;
  let match: RegExpExecArray | null;
  if ((match = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(datePart))) {
    [year, month, day] = [Number(match[1]), Number(match[3]), Number(match[4])];
  } else if ((match = /^(\d{4})(\d{2})(\d{2})$/.exec(datePart))) {
    [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/.exec(datePart))) {
    // PostgreSQL's default DateStyle reads month before day.
    [month, day, year] = [Number(match[1]), Number(match[3]), Number(match[4])];
  } else if ((match = /^([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(datePart))) {
    const index = monthIndex(match[1]);
    if (index === undefined) return undefined;
    [year, month, day] = [Number(match[3]), index + 1, Number(match[2])];
  } else {
    return undefined;
  }
  if (!isValidDate(year, month, day)) return undefined;
  const seconds = timeMatch ? secondsOfTime(timeMatch) : 0;
  return seconds === undefined ? undefined : { year, month, day, seconds, utc: zone !== null };
}

/** The seconds since midnight of a matched `hh:mm[:ss]`, up to `24:00:00`. */
function secondsOfTime(match: RegExpExecArray): number | undefined {
  if (/\.\d{7}/.test(match[3] ?? '')) throw unsupported('マイクロ秒より細かい秒');
  const [hour, minute, second] = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
  if (hour > 24 || minute > 59 || second >= 60 || (hour === 24 && (minute > 0 || second > 0))) return undefined;
  return hour * 3600 + minute * 60 + second;
}

function monthIndex(name: string): number | undefined {
  const lower = name.toLowerCase();
  if (lower.length < 3) return undefined;
  const index = MONTH_NAMES.findIndex((month) => month.toLowerCase().startsWith(lower));
  return index === -1 ? undefined : index;
}

/** Refuses years near 0 to 99, which `Date` reads as 19xx, so that no computation (an ISO week too) reaches them. */
function checkYear(year: number): void {
  if (year < 1000) throw unsupported('紀元 1000 年より前の日付');
}

function isValidDate(year: number, month: number, day: number): boolean {
  checkYear(year);
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function dateText({ year, month, day }: DateTime): string {
  return `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
}

function timestampText(value: DateTime): string {
  return `${dateText(value)} ${clockText(value.seconds)}${value.utc ? '+00' : ''}`;
}

/** Seconds rounded to the microseconds PostgreSQL stores, before any decision their printed text depends on. */
function roundToMicroseconds(seconds: number): number {
  return Math.round(seconds * 1_000_000) / 1_000_000;
}

/** `hh:mm:ss[.ffffff]` of non-negative seconds, rounded to the microseconds PostgreSQL stores. */
function clockText(seconds: number): string {
  const microseconds = Math.round(seconds * 1_000_000);
  const whole = Math.floor(microseconds / 1_000_000);
  const fraction = String(microseconds % 1_000_000)
    .padStart(6, '0')
    .replace(/0+$/, '');
  return `${pad(Math.floor(whole / 3600))}:${pad(Math.floor(whole / 60) % 60)}:${pad(whole % 60)}${fraction && `.${fraction}`}`;
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

/** A date or timestamp value, which is already in ISO form. */
function readDateTime(value: Exclude<SqlValue, null>): DateTime {
  const parsed = typeof value === 'string' ? parseDateTime(value) : undefined;
  if (!parsed) throw new SqlRuntimeError(`「${postgresqlText(value)}」を日付として読めません。`);
  return parsed;
}

const INTERVAL_UNITS: Readonly<Record<string, Interval>> = {
  year: { months: 12, days: 0, seconds: 0 },
  month: { months: 1, days: 0, seconds: 0 },
  mon: { months: 1, days: 0, seconds: 0 },
  week: { months: 0, days: 7, seconds: 0 },
  day: { months: 0, days: 1, seconds: 0 },
  hour: { months: 0, days: 0, seconds: 3600 },
  minute: { months: 0, days: 0, seconds: 60 },
  min: { months: 0, days: 0, seconds: 60 },
  second: { months: 0, days: 0, seconds: 1 },
  sec: { months: 0, days: 0, seconds: 1 },
};

/** Reads interval input such as `1 day`, `2 years 3 months`, `-1 week` or `01:30:00`. */
export function parseInterval(text: string): Interval | undefined {
  const interval: Interval = { months: 0, days: 0, seconds: 0 };
  const tokens = text.trim().toLowerCase().replace(/^@\s*/, '').split(/\s+/);
  if (tokens.length === 0 || tokens[0] === '') return undefined;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const time = clockSeconds(token);
    if (time !== undefined) {
      interval.seconds += time;
      continue;
    }
    const amount = Number(token);
    const unitName = tokens[index + 1]?.replace(/s$/, '');
    const unit =
      unitName !== undefined && Object.hasOwn(INTERVAL_UNITS, unitName) ? INTERVAL_UNITS[unitName] : undefined;
    if (!/^[+-]?\d+(\.\d+)?$/.test(token) || !unit) return undefined;
    if (!Number.isInteger(amount) && unit.seconds === 0) throw unsupported('日以上の単位の小数を含む期間');
    index++;
    interval.months += amount * unit.months;
    interval.days += amount * unit.days;
    interval.seconds += amount * unit.seconds;
  }
  return interval;
}

/** The signed seconds of an interval's `[-]hh:mm[:ss]` token. */
function clockSeconds(token: string): number | undefined {
  const time = /^([+-]?)(\d+):(\d{2})(?::(\d{2}(?:\.\d+)?))?$/.exec(token);
  if (!time) return undefined;
  return (time[1] === '-' ? -1 : 1) * (Number(time[2]) * 3600 + Number(time[3]) * 60 + Number(time[4] ?? 0));
}

/** `1 day` and `2 days`, where PostgreSQL writes `-1 days` in the plural. */
function plural(count: number, unit: string, many: string): string {
  return `${count} ${count === 1 ? unit : many}`;
}

/** An interval in PostgreSQL's default output style. */
export function intervalText({ months, days, seconds: rawSeconds }: Interval): string {
  const seconds = roundToMicroseconds(rawSeconds);
  const parts: string[] = [];
  // A positive field right after a negative one shows its sign, as PostgreSQL writes `-1 days +01:00:00`.
  const signOf = (value: number): string => (value < 0 ? '-' : value > 0 && parts.at(-1)?.startsWith('-') ? '+' : '');
  const years = Math.trunc(months / 12);
  const restMonths = months % 12;
  if (years !== 0) parts.push(plural(years, 'year', 'years'));
  if (restMonths !== 0) parts.push(plural(restMonths, 'mon', 'mons'));
  if (days !== 0) parts.push(`${signOf(days) === '+' ? '+' : ''}${plural(days, 'day', 'days')}`);
  if (seconds !== 0 || parts.length === 0) {
    parts.push(`${signOf(seconds)}${clockText(Math.abs(seconds))}`);
  }
  return parts.join(' ');
}

/** An interval's length in seconds, counting a month as 30 days and a day as 24 hours, by which PostgreSQL compares. */
export function intervalLength(value: Exclude<SqlValue, null>): number {
  const { months, days, seconds } = readInterval(value);
  return (months * 30 + days) * 86_400 + seconds;
}

function readInterval(value: Exclude<SqlValue, null>): Interval {
  const parsed = typeof value === 'string' ? parseInterval(value) : undefined;
  if (!parsed) throw new SqlRuntimeError(`「${postgresqlText(value)}」を期間として読めません。`);
  return parsed;
}

/** Adds an interval: months first, keeping the day within the month, then days and seconds. */
function addInterval(base: DateTime, interval: Interval, sign: 1 | -1): DateTime {
  const totalMonths = base.year * 12 + (base.month - 1) + sign * interval.months;
  const year = Math.floor(totalMonths / 12);
  checkYear(year);
  const month = totalMonths - year * 12 + 1;
  const day = Math.min(base.day, daysInMonth(year, month));
  const milliseconds =
    Date.UTC(year, month - 1, day) + (sign * interval.days * 86_400 + base.seconds + sign * interval.seconds) * 1000;
  const date = new Date(Math.round(milliseconds));
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    seconds: (milliseconds - midnight) / 1000,
    utc: base.utc,
  };
}

/**
 * PostgreSQL's arithmetic on dates: the standard's day counts for a date and an integer or two dates, and timestamps
 * from a date or timestamp and an interval.
 */
export const postgresqlDateArithmetic: DateArithmetic = (operator, left, right) => {
  if (right.kind === INTERVAL_KIND && isDateTime(left)) {
    return timestampText(addInterval(readDateTime(left.value), readInterval(right.value), operator === '+' ? 1 : -1));
  }
  if (operator === '+' && left.kind === INTERVAL_KIND && isDateTime(right)) {
    return timestampText(addInterval(readDateTime(right.value), readInterval(left.value), 1));
  }
  if (operator === '-' && left.kind === 'timestamp' && (right.kind === 'timestamp' || right.kind === 'date')) {
    const seconds = roundToMicroseconds(secondsOf(readDateTime(left.value)) - secondsOf(readDateTime(right.value)));
    const days = Math.trunc(seconds / 86_400);
    return intervalText({ months: 0, days, seconds: seconds - days * 86_400 });
  }
  if (left.kind === 'timestamp' || right.kind === 'timestamp') throw unsupported('この日付・日時の計算');
  return standardDateArithmetic(operator, left, right);
};

function isDateTime(operand: TypedOperand): boolean {
  return operand.kind === 'date' || operand.kind === 'timestamp';
}

function secondsOf(value: DateTime): number {
  return Date.UTC(value.year, value.month - 1, value.day) / 1000 + value.seconds;
}

function dayOfWeek(value: DateTime): number {
  return new Date(Date.UTC(value.year, value.month - 1, value.day)).getUTCDay();
}

function dayOfYear(value: DateTime): number {
  return (Date.UTC(value.year, value.month - 1, value.day) - Date.UTC(value.year, 0, 1)) / 86_400_000 + 1;
}

/** The ISO 8601 week and the year it belongs to. */
function isoWeek(value: DateTime): { year: number; week: number } {
  const date = new Date(Date.UTC(value.year, value.month - 1, value.day));
  const weekday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - weekday + 3);
  const year = date.getUTCFullYear();
  // The Thursday of a date's ISO week lies in the ISO year, whose first week holds its first Thursday.
  const week = Math.floor((date.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 / 7) + 1;
  return { year, week };
}

/** The value of a field of a date or timestamp, as `EXTRACT` and `DATE_PART` name it. */
// code-gauge-allow functionNcss -- One case per field that PostgreSQL extracts.
function fieldOf(field: string, value: DateTime, isDate: boolean): number {
  const timeField = ['hour', 'minute', 'second', 'milliseconds', 'microseconds'].includes(field);
  if (isDate && timeField) throw new SqlRuntimeError(`日付から「${field}」は取り出せません。`);
  switch (field) {
    case 'year':
    case 'years': {
      return value.year;
    }
    case 'month':
    case 'months': {
      return value.month;
    }
    case 'day':
    case 'days': {
      return value.day;
    }
    case 'hour':
    case 'hours': {
      return Math.floor(value.seconds / 3600);
    }
    case 'minute':
    case 'minutes': {
      return Math.floor(value.seconds / 60) % 60;
    }
    case 'second':
    case 'seconds': {
      return roundToMicroseconds(value.seconds % 60);
    }
    case 'quarter': {
      return Math.floor((value.month - 1) / 3) + 1;
    }
    case 'dow': {
      return dayOfWeek(value);
    }
    case 'isodow': {
      return dayOfWeek(value) || 7;
    }
    case 'doy': {
      return dayOfYear(value);
    }
    case 'week': {
      return isoWeek(value).week;
    }
    case 'isoyear': {
      return isoWeek(value).year;
    }
    case 'decade': {
      return Math.floor(value.year / 10);
    }
    case 'century': {
      return Math.ceil(value.year / 100);
    }
    case 'millennium': {
      return Math.ceil(value.year / 1000);
    }
    case 'epoch': {
      return roundToMicroseconds(secondsOf(value));
    }
    default: {
      throw unsupported(`日付の要素「${field}」`);
    }
  }
}

const TRUNCATE_FIELDS = new Set([
  'microseconds',
  'milliseconds',
  'second',
  'minute',
  'hour',
  'day',
  'week',
  'month',
  'quarter',
  'year',
  'decade',
  'century',
  'millennium',
]);

function truncateTo(field: string, value: DateTime): DateTime {
  const { year, month, day, seconds } = value;
  switch (field) {
    case 'second': {
      return { ...value, seconds: Math.floor(seconds) };
    }
    case 'minute': {
      return { ...value, seconds: Math.floor(seconds / 60) * 60 };
    }
    case 'hour': {
      return { ...value, seconds: Math.floor(seconds / 3600) * 3600 };
    }
    case 'day': {
      return { ...value, seconds: 0 };
    }
    case 'week': {
      return addInterval(
        { year, month, day, seconds: 0 },
        { months: 0, days: (dayOfWeek(value) + 6) % 7, seconds: 0 },
        -1
      );
    }
    case 'month': {
      return { year, month, day: 1, seconds: 0 };
    }
    case 'quarter': {
      return { year, month: Math.floor((month - 1) / 3) * 3 + 1, day: 1, seconds: 0 };
    }
    case 'year': {
      return { year, month: 1, day: 1, seconds: 0 };
    }
    case 'decade': {
      return { year: Math.floor(year / 10) * 10, month: 1, day: 1, seconds: 0 };
    }
    default: {
      throw unsupported(`DATE_TRUNC の単位「${field}」`);
    }
  }
}

/** `AGE`: the years, months and days from `from` to `to`. */
function age(to: DateTime, from: DateTime): Interval {
  let months = (to.year - from.year) * 12 + (to.month - from.month);
  let days = to.day - from.day;
  let seconds = to.seconds - from.seconds;
  const later = secondsOf(to) >= secondsOf(from);
  if (later) {
    if (seconds < 0) {
      seconds += 86_400;
      days--;
    }
    if (days < 0) {
      // PostgreSQL borrows the days of the earlier date's month.
      days += daysInMonth(from.year, from.month);
      months--;
    }
  } else {
    const reversed = age(from, to);
    return { months: -reversed.months, days: -reversed.days, seconds: -reversed.seconds };
  }
  return { months, days, seconds };
}

/** Formats a date or timestamp by a `TO_CHAR` pattern. */
function formatDate(value: DateTime, format: string): string {
  return formatParts('TO_CHAR', format)
    .map((part) => {
      if (typeof part === 'string') return part;
      const text = part.pattern.format(value, !part.fill);
      return part.fill ? text.replace(/^0+(?=\d)/, '') : text;
    })
    .join('');
}

/** Reads text by a `TO_DATE` pattern of numeric fields and separators. */
function parseByFormat(text: string, format: string, functionName: string): DateTime {
  const fields: Record<string, number> = { YYYY: 1, MM: 1, DD: 1 };
  let position = 0;
  for (const part of formatParts(functionName, format)) {
    if (typeof part === 'string') {
      position += part.length;
      continue;
    }
    const { pattern, width } = part.pattern;
    if (width === undefined) throw unsupported(`${functionName} の書式「${format}」`);
    const digits = /^\s*\d+/.exec(text.slice(position))?.[0] ?? '';
    const taken = digits.trim().slice(0, width);
    if (taken === '') throw new SqlRuntimeError(`「${text}」は書式「${format}」に合いません。`);
    fields[pattern] = Number(taken);
    position += digits.length - (digits.trim().length - taken.length);
  }
  const value: DateTime = {
    year: fields.YYYY,
    month: fields.MM,
    day: fields.DD,
    seconds: (fields.HH24 ?? 0) * 3600 + (fields.MI ?? 0) * 60 + (fields.SS ?? 0),
  };
  if (!isValidDate(value.year, value.month, value.day)) {
    throw new SqlRuntimeError(`「${text}」は日付として正しくありません。`);
  }
  return value;
}

interface FormatPattern {
  readonly pattern: string;
  /** Whether PostgreSQL reads the pattern in any case, as it does the patterns of numbers but not those of names. */
  readonly anyCase?: true;
  readonly format?: (value: DateTime, padded: boolean) => string;
  /** The digits `TO_DATE` and `TO_TIMESTAMP` read for the pattern. */
  readonly width?: number;
}

type FormatPart =
  | string
  | { readonly pattern: Required<Pick<FormatPattern, 'format'>> & FormatPattern; readonly fill: boolean };

/**
 * The literal runs and patterns of a template, whose `FM` prefix marks the pattern after it; a pattern without `format`
 * or an unknown letter is refused.
 */
function formatParts(functionName: string, format: string): FormatPart[] {
  const parts: FormatPart[] = [];
  let index = 0;
  let fill = false;
  while (index < format.length) {
    if (format.slice(index, index + 2).toUpperCase() === 'FM') {
      fill = true;
      index += 2;
      continue;
    }
    if (format[index] === '"') {
      const end = format.indexOf('"', index + 1);
      const stop = end === -1 ? format.length : end;
      parts.push(format.slice(index + 1, stop));
      index = stop + 1;
      continue;
    }
    const pattern = patternAt(format, index);
    if (pattern?.format) {
      parts.push({ pattern: { ...pattern, format: pattern.format }, fill });
      index += pattern.pattern.length;
      fill = false;
    } else if (pattern || /[A-Za-z]/.test(format[index])) {
      throw unsupported(`${functionName} の書式「${format}」`);
    } else {
      parts.push(format[index]);
      index++;
    }
  }
  return parts;
}

function patternAt(format: string, index: number): FormatPattern | undefined {
  return FORMAT_PATTERNS.find(({ pattern, anyCase }) => {
    const written = format.slice(index, index + pattern.length);
    return anyCase ? written.toUpperCase() === pattern : written === pattern;
  });
}

const hour12 = (value: DateTime): string => pad(((Math.floor(value.seconds / 3600) + 11) % 12) + 1);
const meridiem = (value: DateTime): string => (value.seconds < 43_200 ? 'AM' : 'PM');
const monthName = (value: DateTime): string => MONTH_NAMES[value.month - 1];
const dayName = (value: DateTime): string => DAY_NAMES[dayOfWeek(value)];

/**
 * The template patterns, longest first. A pattern without `format` is refused and stays listed so that a shorter
 * pattern never reads part of it, as `SS` would read `SSSS`.
 */
const FORMAT_PATTERNS: readonly FormatPattern[] = [
  { pattern: 'HH24', anyCase: true, format: (value) => pad(Math.floor(value.seconds / 3600)), width: 2 },
  { pattern: 'HH12', anyCase: true, format: hour12 },
  { pattern: 'HH', anyCase: true, format: hour12 },
  { pattern: 'MI', anyCase: true, format: (value) => pad(Math.floor(value.seconds / 60) % 60), width: 2 },
  { pattern: 'SSSSS', anyCase: true },
  { pattern: 'SSSS', anyCase: true },
  { pattern: 'SS', anyCase: true, format: (value) => pad(Math.floor(value.seconds) % 60), width: 2 },
  { pattern: 'AM', format: meridiem },
  { pattern: 'PM', format: meridiem },
  { pattern: 'am', format: (value) => meridiem(value).toLowerCase() },
  { pattern: 'pm', format: (value) => meridiem(value).toLowerCase() },
  { pattern: 'Y,YYY', anyCase: true },
  { pattern: 'YYYY', anyCase: true, format: (value) => pad(value.year, 4), width: 4 },
  { pattern: 'YYY', anyCase: true },
  { pattern: 'YY', anyCase: true, format: (value) => pad(value.year % 100) },
  { pattern: 'Y', anyCase: true },
  { pattern: 'MONTH', format: (value, padded) => name(monthName(value), padded, 9).toUpperCase() },
  { pattern: 'Month', format: (value, padded) => name(monthName(value), padded, 9) },
  { pattern: 'month', format: (value, padded) => name(monthName(value), padded, 9).toLowerCase() },
  { pattern: 'MON', format: (value) => monthName(value).slice(0, 3).toUpperCase() },
  { pattern: 'Mon', format: (value) => monthName(value).slice(0, 3) },
  { pattern: 'mon', format: (value) => monthName(value).slice(0, 3).toLowerCase() },
  { pattern: 'MM', anyCase: true, format: (value) => pad(value.month), width: 2 },
  { pattern: 'DAY', format: (value, padded) => name(dayName(value), padded, 9).toUpperCase() },
  { pattern: 'Day', format: (value, padded) => name(dayName(value), padded, 9) },
  { pattern: 'day', format: (value, padded) => name(dayName(value), padded, 9).toLowerCase() },
  { pattern: 'DY', format: (value) => dayName(value).slice(0, 3).toUpperCase() },
  { pattern: 'Dy', format: (value) => dayName(value).slice(0, 3) },
  { pattern: 'dy', format: (value) => dayName(value).slice(0, 3).toLowerCase() },
  { pattern: 'DDD', anyCase: true },
  { pattern: 'DD', anyCase: true, format: (value) => pad(value.day), width: 2 },
  { pattern: 'D', anyCase: true },
];

function name(text: string, padded: boolean, width: number): string {
  return padded ? text.padEnd(width) : text;
}

/** Refuses an interval by its value, since intervals that arithmetic yields carry no kind. */
function refuseInterval(value: Exclude<SqlValue, null>, name: string): void {
  const text = postgresqlText(value);
  if (!parseDateTime(text) && parseInterval(text)) throw unsupported(`${name} で期間（interval）から値を取り出すこと`);
}

function strict(
  minArguments: number,
  maxArguments: number,
  call: (args: Exclude<SqlValue, null>[], context: FunctionContext) => SqlValue,
  resultKind?: SqlType['kind']
): ScalarFunction {
  return {
    kind: 'scalar',
    minArguments,
    maxArguments,
    resultKind,
    call: (thunks, context) => {
      const args = thunks.map((thunk) => thunk());
      return args.every((arg) => arg !== null) ? call(args as Exclude<SqlValue, null>[], context) : null;
    },
  };
}

function fieldName(value: Exclude<SqlValue, null>): string {
  return postgresqlText(value).trim().toLowerCase();
}

/** Whether a value is a date rather than a timestamp, by the form of its text. */
function isDateValue(value: Exclude<SqlValue, null>): boolean {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
}

/** `NOW()` and `CURRENT_TIMESTAMP`: a `timestamp with time zone` in the session's zone, UTC, which shows as `+00`. */
const currentTimestamp = strict(0, 0, (_args, context) => `${context.now}+00`, 'timestamp');

/** PostgreSQL's functions of dates, timestamps and intervals. */
export const postgresqlDateFunctions: SqlFunctions = {
  EXTRACT: strict(2, 2, ([field, value]) => {
    refuseInterval(value, 'EXTRACT');
    const result = fieldOf(fieldName(field), readDateTime(value), isDateValue(value));
    return new SqlDecimal(result);
  }),
  DATE_PART: strict(2, 2, ([field, value]) => {
    refuseInterval(value, 'DATE_PART');
    return fieldOf(fieldName(field), readDateTime(value), false);
  }),
  DATE_TRUNC: strict(
    2,
    2,
    ([field, value]) => {
      const unit = fieldName(field);
      if (!TRUNCATE_FIELDS.has(unit)) throw new SqlRuntimeError(`DATE_TRUNC の単位「${unit}」は正しくありません。`);
      const dateTime = readDateTime(value);
      // A date becomes a `timestamp with time zone`, which shows the session's zone, UTC.
      return timestampText({ ...truncateTo(unit, dateTime), utc: dateTime.utc || isDateValue(value) });
    },
    'timestamp'
  ),
  AGE: strict(
    1,
    2,
    (args, context) => {
      const to = args.length === 2 ? args[0] : context.now.slice(0, 10);
      return intervalText(age(readDateTime(to), readDateTime(args.at(-1) ?? to)));
    },
    INTERVAL_KIND
  ),
  NOW: currentTimestamp,
  CURRENT_TIMESTAMP: currentTimestamp,
  CURRENT_TIME: strict(0, 0, () => {
    throw unsupported('CURRENT_TIME（time with time zone 型）');
  }),
  TO_CHAR: strict(2, 2, ([value, format]) => {
    if (typeof value !== 'string') throw unsupported('数の TO_CHAR');
    return formatDate(readDateTime(value), postgresqlText(format));
  }),
  TO_DATE: strict(
    2,
    2,
    ([text, format]) => dateText(parseByFormat(postgresqlText(text), postgresqlText(format), 'TO_DATE')),
    'date'
  ),
  TO_TIMESTAMP: strict(
    2,
    2,
    ([text, format]) =>
      timestampText({ ...parseByFormat(postgresqlText(text), postgresqlText(format), 'TO_TIMESTAMP'), utc: true }),
    'timestamp'
  ),
  MAKE_DATE: strict(
    3,
    3,
    ([year, month, day]) => {
      const [y, m, d] = [integerOf(year), integerOf(month), integerOf(day)];
      if (!isValidDate(y, m, d)) throw new SqlRuntimeError('日付として正しくありません。');
      return dateText({ year: y, month: m, day: d, seconds: 0 });
    },
    'date'
  ),
};
