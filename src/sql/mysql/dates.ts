// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { SqlRuntimeError, unsupported } from '../errors';
import type { SqlValue } from '../values';

/** A date and time read from a value, in UTC so that no time zone shifts it. */
interface DateTime {
  date: Date;
  /** Whether the value had a time part, which keeps results as date and time. */
  hasTime: boolean;
}

const MILLISECONDS_PER_DAY = 86_400_000;

/**
 * The years of the dates supported: MySQL's dates before year 1000 (year 0 as a common year, and the zero date
 * `0000-00-00`) are niche, so they are refused instead of modelled.
 */
const MIN_YEAR = 1000;
const MAX_YEAR = 9999;
const BEFORE_MIN_YEAR = '西暦 1000 年より前の日付';

const INTERVAL_UNITS = new Set(['SECOND', 'MINUTE', 'HOUR', 'DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR']);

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

/** The day of the year, from 1. */
export function dayOfYear(date: Date): number {
  return Math.floor((date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / MILLISECONDS_PER_DAY) + 1;
}

/** MySQL's `WEEK(date)` in its default mode 0: weeks start on Sunday, and days before the year's first Sunday are week 0. */
export function weekOfYear(date: Date): number {
  const daysBeforeFirstSunday = (7 - new Date(Date.UTC(date.getUTCFullYear(), 0, 1)).getUTCDay()) % 7;
  const dayIndex = dayOfYear(date) - 1;
  return dayIndex < daysBeforeFirstSunday ? 0 : Math.floor((dayIndex - daysBeforeFirstSunday) / 7) + 1;
}

export function monthName(date: Date): string {
  return MONTH_NAMES[date.getUTCMonth()];
}

export function dayName(date: Date): string {
  return DAY_NAMES[date.getUTCDay()];
}

/** The days between two dates' days, ignoring their times. */
export function dayDifference(left: Date, right: Date): bigint {
  return BigInt(dayNumber(left) - dayNumber(right));
}

function dayNumber(date: Date): number {
  return Math.floor(date.getTime() / MILLISECONDS_PER_DAY);
}

const SECONDS_PER_UNIT: Readonly<Record<string, number>> = {
  SECOND: 1,
  MINUTE: 60,
  HOUR: 3600,
  DAY: 86_400,
  WEEK: 604_800,
};

const MONTHS_PER_UNIT: Readonly<Record<string, number>> = { MONTH: 1, QUARTER: 3, YEAR: 12 };

/** `TIMESTAMPDIFF`: the whole units from `from` to `to`, counting a month only once its day and time are reached. */
export function timestampDifference(unit: string, from: Date, to: Date): bigint {
  const seconds = SECONDS_PER_UNIT[unit];
  if (seconds !== undefined) return BigInt(Math.trunc((to.getTime() - from.getTime()) / 1000 / seconds));
  const months = MONTHS_PER_UNIT[unit];
  if (months === undefined) throw unsupported(`TIMESTAMPDIFF の単位「${unit}」`);
  const whole = to < from ? -wholeMonths(to, from) : wholeMonths(from, to);
  return BigInt(Math.trunc(whole / months));
}

function wholeMonths(from: Date, to: Date): number {
  const months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth();
  return restOfMonth(to) < restOfMonth(from) ? months - 1 : months;
}

/** The time since the start of a date's month. */
function restOfMonth(date: Date): number {
  return date.getTime() - Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

/**
 * `date + INTERVAL amount unit`, which keeps the day within the month when adding months or years, and gives NULL past
 * year 9999, as MySQL does. A result before year 1000 is not supported.
 */
export function addInterval(value: DateTime, amount: number, unit: string): string | null {
  if (!INTERVAL_UNITS.has(unit)) throw unsupported(`INTERVAL の単位「${unit}」`);
  const date = new Date(value.date);
  let hasTime = value.hasTime;
  switch (unit) {
    case 'SECOND':
    case 'MINUTE':
    case 'HOUR': {
      const seconds = { SECOND: 1, MINUTE: 60, HOUR: 3600 }[unit];
      date.setTime(date.getTime() + amount * seconds * 1000);
      hasTime = true;
      break;
    }
    case 'DAY':
    case 'WEEK': {
      date.setUTCDate(date.getUTCDate() + amount * (unit === 'WEEK' ? 7 : 1));
      break;
    }
    default: {
      const months = amount * (unit === 'YEAR' ? 12 : unit === 'QUARTER' ? 3 : 1);
      const day = date.getUTCDate();
      date.setUTCDate(1);
      date.setUTCMonth(date.getUTCMonth() + months);
      date.setUTCDate(Math.min(day, daysInMonth(date)));
    }
  }
  // A year beyond what `Date` holds is NaN, which no range check of its own catches.
  const year = date.getUTCFullYear();
  if (year < MIN_YEAR) throw unsupported(BEFORE_MIN_YEAR);
  if (!(year <= MAX_YEAR)) return null;
  return hasTime ? formatDateTime(date) : formatDate(date);
}

export function daysInMonth(date: Date): number {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
}

/** `DATE_FORMAT`'s specifiers that learners use; any other is rejected. */
// code-gauge-allow functionNcss -- One case per format specifier.
export function formatWithSpecifiers(date: Date, format: string): string {
  return format.replaceAll(/%(.)/gs, (_whole, specifier: string) => {
    const hour = date.getUTCHours();
    switch (specifier) {
      case 'Y': {
        return String(date.getUTCFullYear()).padStart(4, '0');
      }
      case 'y': {
        return two(date.getUTCFullYear() % 100);
      }
      case 'm': {
        return two(date.getUTCMonth() + 1);
      }
      case 'c': {
        return String(date.getUTCMonth() + 1);
      }
      case 'd': {
        return two(date.getUTCDate());
      }
      case 'e': {
        return String(date.getUTCDate());
      }
      case 'H': {
        return two(hour);
      }
      case 'h':
      case 'I': {
        return two(((hour + 11) % 12) + 1);
      }
      case 'i': {
        return two(date.getUTCMinutes());
      }
      case 's':
      case 'S': {
        return two(date.getUTCSeconds());
      }
      case 'p': {
        return hour < 12 ? 'AM' : 'PM';
      }
      case 'T': {
        return date.toISOString().slice(11, 19);
      }
      case 'M': {
        return monthName(date);
      }
      case 'b': {
        return MONTH_NAMES[date.getUTCMonth()].slice(0, 3);
      }
      case 'W': {
        return dayName(date);
      }
      case 'a': {
        return DAY_NAMES[date.getUTCDay()].slice(0, 3);
      }
      case 'j': {
        return String(dayOfYear(date)).padStart(3, '0');
      }
      case '%': {
        return '%';
      }
      default: {
        throw unsupported(`日付の書式「%${specifier}」`);
      }
    }
  });
}

function two(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * `STR_TO_DATE`: reads text by a format of `%Y`, `%m`, `%d`, `%H`, `%i` and `%s`, or gives NULL when it does not fit.
 * The format must give a year, a month and a day: MySQL gives a time of a time-only format, which has no type here.
 */
export function parseWithSpecifiers(text: string, format: string): string | null {
  if (!/%Y/.test(format) || !/%[mc]/.test(format) || !/%[de]/.test(format)) {
    throw unsupported(`STR_TO_DATE の日付のそろわない書式「${format}」`);
  }
  const fields = fieldsOf(text, format);
  if (!fields) return null;
  const date = readDateTime(`${String(fields.Y).padStart(4, '0')}-${fields.m ?? fields.c}-${fields.d ?? fields.e}`);
  if (!date) return null;
  if (!['H', 'i', 's', 'S'].some((specifier) => specifier in fields)) return formatDate(date.date);
  const [hour = 0, minute = 0, second = fields.S ?? 0] = [fields.H, fields.i, fields.s];
  if (hour > 23 || minute > 59 || second > 59) return null;
  date.date.setUTCHours(hour, minute, second);
  return formatDateTime(date.date);
}

/** The numbers that the specifiers of `format` read from the start of `text`, by specifier letter. */
function fieldsOf(text: string, format: string): Record<string, number> | undefined {
  let pattern = '';
  const order: string[] = [];
  for (const [index, part] of format.split(/(%.)/s).entries()) {
    if (index % 2 === 0) {
      pattern += part.replaceAll(/[$()*+.?[\\\]^{|}-]/g, String.raw`\$&`);
      continue;
    }
    const specifier = part[1];
    if (!'YmcdeHisS'.includes(specifier)) throw unsupported(`日付の書式「${part}」`);
    pattern += specifier === 'Y' ? String.raw`(\d{4})` : String.raw`(\d{1,2})`;
    order.push(specifier);
  }
  const match = new RegExp(`^${pattern}`).exec(text);
  if (!match) return undefined;
  return Object.fromEntries(order.map((specifier, index) => [specifier, Number(match[index + 1])]));
}

/**
 * Reads a date or a date and time to whole seconds as MySQL does, or `undefined` for a value that is no valid date. A
 * fraction of a second, which MySQL keeps through arithmetic and rounds when storing, and a year before 1000 are not
 * supported.
 */
export function readDateTime(value: Exclude<SqlValue, null>): DateTime | undefined {
  const text = typeof value === 'string' ? value.trim() : String(value);
  // MySQL separates a date's parts by any punctuation, as in `2024/03/01`.
  const match =
    /^(\d{4})[^\d\s](\d{1,2})[^\d\s](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d+))?)?)?$/.exec(text) ??
    // MySQL also reads a date without separators, as text or a number: `20240131` or `20240131103000`.
    /^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2})(?:\.(\d+))?)?$/.exec(text);
  if (!match) return undefined;
  const [year, month, day, hour = 0, minute = 0, second = 0] = match.slice(1, 7).map((part) => Number(part ?? 0));
  if (match[7] !== undefined) throw unsupported(`秒の小数部がある日時「${text}」`);
  if (year < MIN_YEAR) throw unsupported(BEFORE_MIN_YEAR);
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  if (hour > 23 || minute > 59 || second > 59) return undefined;
  return { date, hasTime: match[4] !== undefined };
}

/**
 * The hour, minute or second of a value as `HOUR`, `MINUTE`, `SECOND` and `EXTRACT` read it: of a date and time, or of
 * a time such as `12:30:45.5` or `1 12:30:45` (a day and a time), whose hours may pass 23. Other units of a time give
 * `undefined`.
 */
export function timePart(value: Exclude<SqlValue, null>, unit: string): bigint | undefined {
  const dateTime = readDateTime(value);
  if (dateTime) return datePart(dateTime.date, unit);
  const index = ['HOUR', 'MINUTE', 'SECOND'].indexOf(unit);
  const time = /^-?(?:(\d+) )?(\d+):(\d{1,2})(?::(\d{1,2}))?(?:\.\d+)?$/.exec(
    typeof value === 'string' ? value.trim() : ''
  );
  if (index === -1 || !time || Number(time[3]) > 59 || Number(time[4] ?? 0) > 59) return undefined;
  const [days = 0, hours, minutes, seconds = 0] = time.slice(1).map((part) => Number(part ?? 0));
  return BigInt([days * 24 + hours, minutes, seconds][index]);
}

export function formatDateTime(date: Date): string {
  return `${formatDate(date)} ${date.toISOString().slice(11, 19)}`;
}

export function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The part of a date that `EXTRACT` and the functions named after the parts give. */
export function datePart(date: Date, unit: string): bigint {
  switch (unit) {
    case 'YEAR': {
      return BigInt(date.getUTCFullYear());
    }
    case 'MONTH': {
      return BigInt(date.getUTCMonth() + 1);
    }
    case 'QUARTER': {
      return BigInt(Math.floor(date.getUTCMonth() / 3) + 1);
    }
    case 'DAY': {
      return BigInt(date.getUTCDate());
    }
    case 'HOUR': {
      return BigInt(date.getUTCHours());
    }
    case 'MINUTE': {
      return BigInt(date.getUTCMinutes());
    }
    case 'SECOND': {
      return BigInt(date.getUTCSeconds());
    }
    default: {
      throw new SqlRuntimeError(`EXTRACT の単位「${unit}」は、この採点環境では使えません。`);
    }
  }
}
