// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { unsupported } from '../errors';
import type { FunctionContext, ScalarFunction } from '../functions';
import type { SqlValue } from '../values';
import { numberOfText, sqliteText } from './values';

/**
 * SQLite's date and time functions, which read text or a number (a Julian day, or by a first modifier `'unixepoch'`,
 * `'julianday'` or `'auto'`), apply modifiers such as `'+1 month'` and `'start of month'`, and give text. Times are UTC,
 * as the runtime has no time zone; an unknown time or modifier gives null, as in SQLite, and the modifiers that SQLite
 * knows but the runtime does not model are rejected.
 */
export const sqliteDateFunctions = {
  DATE: dateFunction(0, (time) => formatTime('%Y-%m-%d', time)),
  TIME: dateFunction(0, (time) => formatTime('%H:%M:%S', time)),
  DATETIME: dateFunction(0, (time) => formatTime('%Y-%m-%d %H:%M:%S', time)),
  JULIANDAY: dateFunction(0, (time) => time / MS_PER_DAY + UNIX_EPOCH_JULIAN_DAY),
  UNIXEPOCH: dateFunction(0, (time) => BigInt(Math.floor(time / 1000))),
  STRFTIME: dateFunction(1, (time, format) => (format === undefined ? null : formatTime(format, time))),
} satisfies Record<string, ScalarFunction>;

const MS_PER_DAY = 86_400_000;
const UNIX_EPOCH_JULIAN_DAY = 2_440_587.5;

/**
 * A function whose arguments are `leading` texts (such as `strftime`'s format), a time value, and modifiers, and that
 * gives `present` of the time as milliseconds since 1970-01-01 UTC.
 */
function dateFunction(
  leading: number,
  present: (time: number, ...leadingTexts: (string | undefined)[]) => SqlValue
): ScalarFunction {
  return {
    kind: 'scalar',
    minArguments: leading,
    maxArguments: Number.POSITIVE_INFINITY,
    call: (thunks, context) => {
      const args = thunks.map((thunk) => thunk());
      if (args.some((arg) => arg === null)) return null;
      const texts = args as Exclude<SqlValue, null>[];
      const leadingTexts = texts.slice(0, leading).map((arg) => sqliteText(arg));
      const [value = 'now', ...modifiers] = texts.slice(leading);
      const reading =
        NUMBER_READINGS[
          sqliteText(modifiers[0] ?? '')
            .trim()
            .toLowerCase()
        ];
      let time = representable(startTime(value, reading, context));
      for (const modifier of reading ? modifiers.slice(1) : modifiers) {
        if (time === undefined) break;
        time = representable(applyModifier(time, sqliteText(modifier)));
      }
      return time === undefined ? null : present(time, ...leadingTexts);
    },
  };
}

type NumberReading = 'unixepoch' | 'julianday' | 'auto';

const NUMBER_READINGS: Readonly<Record<string, NumberReading>> = {
  unixepoch: 'unixepoch',
  julianday: 'julianday',
  auto: 'auto',
};

/** The times of -4713-11-24 (Julian day 0) and 10000-01-01, which bound the times SQLite reads, shifts and writes. */
const MIN_TIME = -UNIX_EPOCH_JULIAN_DAY * MS_PER_DAY;
const MAX_TIME = (5_373_484.5 - UNIX_EPOCH_JULIAN_DAY) * MS_PER_DAY;

function representable(time: number | undefined): number | undefined {
  return time !== undefined && time >= MIN_TIME && time < MAX_TIME ? time : undefined;
}

/** The time a date function starts from, before its modifiers; `'auto'` reads a value that is not a number as text. */
function startTime(
  value: Exclude<SqlValue, null>,
  reading: NumberReading | undefined,
  context: FunctionContext
): number | undefined {
  if (reading === undefined || (reading === 'auto' && numberOfTimeValue(value) === undefined)) {
    return timeOf(value, context);
  }
  return numberTime(value, reading);
}

/** A time from a number read as the modifier right after it says, or none when the value is not a number. */
function numberTime(value: Exclude<SqlValue, null>, reading: NumberReading): number | undefined {
  const number = numberOfTimeValue(value);
  if (number === undefined) return undefined;
  if (reading === 'julianday') return julianDayTime(number);
  const unixTime = Math.round(number * 1000);
  return reading === 'auto' ? (representable(julianDayTime(number)) ?? unixTime) : unixTime;
}

function numberOfTimeValue(value: Exclude<SqlValue, null>): number | undefined {
  const number = typeof value === 'string' ? numberOfText(value) : value;
  return number === undefined ? undefined : Number(number);
}

function timeOf(value: Exclude<SqlValue, null>, context: FunctionContext): number | undefined {
  if (typeof value === 'string' && value.trim().toLowerCase() === 'now') return timeOf(context.now, context);
  const number = numberOfTimeValue(value);
  if (number !== undefined) return julianDayTime(number);
  const text = String(value).trim();
  const match =
    /^(?:(\d{4})-(\d{2})-(\d{2}))?(?:(?:^|[ T])(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?\s*(?:z|([+-])(\d{2}):(\d{2}))?$/i.exec(
      text
    );
  if (!match || (match[1] === undefined && match[4] === undefined)) return undefined;
  const [, year = '2000', month = '01', day = '01', hour = '0', minute = '0', second = '0', fraction = ''] = match;
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 31) return undefined;
  if (Number(hour) > 24 || Number(minute) > 59 || Number(second) > 59) return undefined;
  const milliseconds = Math.round(Number(`0.${fraction || '0'}`) * 1000);
  const offset = match[8] ? (match[8] === '-' ? -1 : 1) * (Number(match[9]) * 60 + Number(match[10])) : 0;
  return (
    Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second), milliseconds) -
    offset * 60_000
  );
}

function julianDayTime(day: number): number {
  return Math.round((day - UNIX_EPOCH_JULIAN_DAY) * MS_PER_DAY);
}

const UNIT_MILLISECONDS: Readonly<Record<string, number>> = {
  day: MS_PER_DAY,
  hour: 3_600_000,
  minute: 60_000,
  second: 1000,
};

function applyModifier(time: number, modifier: string): number | undefined {
  const text = modifier.trim().toLowerCase();
  const shifted = shiftedTime(time, text);
  if (shifted !== undefined) return shifted;
  const date = new Date(time);
  switch (text) {
    case 'start of day': {
      return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    }
    case 'start of month': {
      return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
    }
    case 'start of year': {
      return Date.UTC(date.getUTCFullYear(), 0, 1);
    }
    // A day past the month's end after adding months already runs into the next month.
    case 'ceiling':
    case 'localtime':
    case 'utc': {
      return time;
    }
    case 'floor':
    case 'subsec':
    case 'subsecond': {
      throw unsupported(`日付の修飾子「${modifier}」`);
    }
  }
  if (/^[+-]\d{4}-\d{2}-\d{2}/.test(text)) throw unsupported(`日付の修飾子「${modifier}」`);
  const weekday = /^weekday ([0-6])$/.exec(text);
  if (weekday) return time + ((Number(weekday[1]) - date.getUTCDay() + 7) % 7) * MS_PER_DAY;
  return undefined;
}

/** A time shifted by a modifier such as `'+3 days'` or `'-05:30'`, or none for another modifier. */
function shiftedTime(time: number, text: string): number | undefined {
  const shift = /^([+-]?\d+(?:\.\d*)?)\s+(day|hour|minute|second|month|year)s?$/.exec(text);
  if (shift) {
    const amount = Number(shift[1]);
    const unit = shift[2] ?? '';
    if (unit === 'month' || unit === 'year') return addMonths(time, unit === 'year' ? amount * 12 : amount);
    return time + Math.round(amount * (UNIT_MILLISECONDS[unit] ?? 0));
  }
  const clock = /^([+-])(\d{2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?$/.exec(text);
  if (!clock) return undefined;
  const milliseconds = (Number(clock[2]) * 3600 + Number(clock[3]) * 60 + Number(clock[4] ?? 0)) * 1000;
  return time + (clock[1] === '-' ? -milliseconds : milliseconds);
}

/** Adds months to the year and month, then lets a day past the month's end run into the next month, as SQLite does. */
function addMonths(time: number, months: number): number {
  const date = new Date(time);
  const whole = Math.trunc(months);
  const shifted = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth() + whole,
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds()
  );
  return shifted + Math.round((months - whole) * 30 * MS_PER_DAY);
}

/** Formats a time by `strftime`'s conversions, or gives null for a conversion that SQLite does not know. */
function formatTime(format: string, time: number): string | null {
  const date = new Date(time);
  let result = '';
  for (let index = 0; index < format.length; index++) {
    if (format[index] !== '%') {
      result += format[index];
      continue;
    }
    index++;
    const conversion = TIME_CONVERSIONS[format[index] ?? ''];
    if (!conversion) return null;
    result += conversion(date, time);
  }
  return result;
}

type TimeConversion = (date: Date, time: number) => string;

const TIME_CONVERSIONS: Readonly<Record<string, TimeConversion>> = {
  d: (date) => pad(date.getUTCDate()),
  e: (date) => String(date.getUTCDate()).padStart(2, ' '),
  f: (date) => `${pad(date.getUTCSeconds())}.${pad(date.getUTCMilliseconds(), 3)}`,
  F: (date) => `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`,
  g: (date, time) => pad(isoWeekThursday(date, time).getUTCFullYear() % 100),
  G: (date, time) => pad(isoWeekThursday(date, time).getUTCFullYear(), 4),
  H: (date) => pad(date.getUTCHours()),
  I: (date) => pad(date.getUTCHours() % 12 || 12),
  j: (date, time) => pad(dayOfYear(date, time) + 1, 3),
  J: (_date, time) => String(time / MS_PER_DAY + UNIX_EPOCH_JULIAN_DAY),
  k: (date) => String(date.getUTCHours()).padStart(2, ' '),
  l: (date) => String(date.getUTCHours() % 12 || 12).padStart(2, ' '),
  m: (date) => pad(date.getUTCMonth() + 1),
  M: (date) => pad(date.getUTCMinutes()),
  p: (date) => (date.getUTCHours() < 12 ? 'AM' : 'PM'),
  P: (date) => (date.getUTCHours() < 12 ? 'am' : 'pm'),
  R: (date) => `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`,
  s: (_date, time) => String(Math.floor(time / 1000)),
  S: (date) => pad(date.getUTCSeconds()),
  T: (date) => `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`,
  u: (date) => String(date.getUTCDay() || 7),
  U: (date, time) => pad(Math.floor((dayOfYear(date, time) + 7 - date.getUTCDay()) / 7)),
  V: (date, time) => {
    const thursday = isoWeekThursday(date, time);
    return pad(Math.floor(dayOfYear(thursday, thursday.getTime()) / 7) + 1);
  },
  w: (date) => String(date.getUTCDay()),
  W: (date, time) => pad(Math.floor((dayOfYear(date, time) + 7 - ((date.getUTCDay() + 6) % 7)) / 7)),
  Y: (date) => pad(date.getUTCFullYear(), 4),
  '%': () => '%',
};

/** The Thursday of the ISO week of a time, whose year is the ISO year of the week. */
function isoWeekThursday(date: Date, time: number): Date {
  return new Date(time + (3 - ((date.getUTCDay() + 6) % 7)) * MS_PER_DAY);
}

function dayOfYear(date: Date, time: number): number {
  return Math.floor((time - Date.UTC(date.getUTCFullYear(), 0, 1)) / MS_PER_DAY);
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}
