// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { type DateArithmetic, standardDateArithmetic } from '../dates';
import { SqlRuntimeError, unsupported } from '../errors';
import type { SqlFunctions } from '../functions';
import type { SqlType } from '../types';
import { SqlDecimal, type SqlValue } from '../values';
import { integerOf, postgresqlText, strict } from './values';

// Dates and timestamps are text in ISO form (`2024-01-31`, `2024-01-31 09:00:00`).

interface DateTime {
  year: number;
  month: number;
  day: number;
  /** Seconds since midnight, with a fraction. */
  seconds: number;
  /** A `timestamp with time zone` in the session's zone, UTC, which shows as `+00`. */
  utc?: boolean;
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

/** `DATE` input: ISO dates with `-`, `/` or `.`, `YYYYMMDD`, `MM/DD/YYYY` and month names, with a time that is dropped. */
export function parseDate(text: string): string | undefined {
  const parsed = parseDateTime(text);
  return parsed && dateText(parsed);
}

/** `TIMESTAMP` input, in the forms {@link parseDate} reads, with an optional time, dropping a `+00` zone. */
export function parseTimestamp(text: string): string | undefined {
  const parsed = parseDateTime(text);
  return parsed && timestampText({ ...rollMidnight(parsed), utc: false });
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

/** A timestamp at `24:00:00` as the midnight that starts the next day; a date keeps its written day. */
function rollMidnight(value: DateTime): DateTime {
  if (value.seconds < 86_400) return value;
  const next = new Date(Date.UTC(value.year, value.month - 1, value.day + 1));
  return { ...value, year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate(), seconds: 0 };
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

/**
 * Refuses years before 1000: `Date.UTC` reads years 0 to 99 as 19xx, and the margin keeps every computation near a
 * date (an ISO week, the next day) away from them.
 */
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

/** PostgreSQL's arithmetic on dates: the standard's day counts for a date and an integer or two dates. */
export const postgresqlDateArithmetic: DateArithmetic = (operator, left, right) => {
  if (left.kind === 'timestamp' || right.kind === 'timestamp') throw unsupported('日時（timestamp）の計算');
  return standardDateArithmetic(operator, left, right);
};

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

function fieldName(value: Exclude<SqlValue, null>): string {
  return postgresqlText(value).trim().toLowerCase();
}

/**
 * The kind of the source of `EXTRACT` or `DATE_PART`, which PostgreSQL resolves by its type: a source of no date type,
 * such as an untyped `'2024-05-01'`, matches no single function there.
 */
function dateKindOf(kind: SqlType['kind'] | undefined, name: string): 'date' | 'timestamp' {
  if (kind === 'date' || kind === 'timestamp') return kind;
  throw new SqlRuntimeError(`${name} には DATE か TIMESTAMP の値を渡してください。`);
}

/** `NOW()` and `CURRENT_TIMESTAMP`: a `timestamp with time zone` in the session's zone, UTC, which shows as `+00`. */
const currentTimestamp = strict(0, 0, (_args, context) => `${context.now}+00`, 'timestamp');

/** PostgreSQL's functions of dates and timestamps. */
export const postgresqlDateFunctions: SqlFunctions = {
  EXTRACT: strict(2, 2, ([field, value], _context, kinds) => {
    const isDate = dateKindOf(kinds[1], 'EXTRACT') === 'date';
    return new SqlDecimal(fieldOf(fieldName(field), readDateTime(value), isDate));
  }),
  DATE_PART: strict(2, 2, ([field, value], _context, kinds) => {
    dateKindOf(kinds[1], 'DATE_PART');
    return fieldOf(fieldName(field), readDateTime(value), false);
  }),
  NOW: currentTimestamp,
  CURRENT_TIMESTAMP: currentTimestamp,
  CURRENT_TIME: strict(0, 0, () => {
    throw unsupported('CURRENT_TIME（time with time zone 型）');
  }),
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
