import type { DateArithmetic } from '../dates';
import { SqlRuntimeError, unsupported } from '../errors';
import type { TypedOperand } from '../types';
import { SqlDecimal, type SqlNumber, type SqlValue, toDecimal } from '../values';
import { oracleDecimal, oracleNumber, oracleQuotient } from './values';

// Oracle's DATE holds a time of day, so a DATE value here is text in the session's `YYYY-MM-DD HH24:MI:SS` form, and a
// TIMESTAMP value adds the fraction of a second when it has one.

export interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** The digits of the fraction of a second, without the point. */
  fraction: string;
}

const SECONDS_PER_DAY = 86_400;

/**
 * Reads text as Oracle reads it with the format `YYYY-MM-DD HH24:MI:SS`, which accepts any punctuation between the
 * fields and lets the time be left out. Returns `undefined` for text that is not a date of that form.
 */
export function parseDateText(text: string): DateParts | undefined {
  const match =
    /^\s*(\d{1,4})[^\w\s]?(\d{1,2})[^\w\s]?(\d{1,2})(?:[\sT]+(\d{1,2})[^\w\s]?(\d{1,2})(?:[^\w\s]?(\d{1,2})(?:\.(\d{1,9}))?)?)?\s*$/.exec(
      text
    );
  if (!match) return undefined;
  const [, year, month, day, hour = '0', minute = '0', second = '0', fraction = ''] = match;
  return {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: Number(hour),
    minute: Number(minute),
    second: Number(second),
    fraction,
  };
}

/** Checks that the parts name a real moment, as Oracle does when it makes a date. */
export function validDateParts(parts: DateParts, source: string): DateParts {
  const { year, month, day, hour, minute, second } = parts;
  if (year < 1 || month < 1 || month > 12) throw invalidDate(source);
  if (day < 1 || day > daysInMonth(year, month)) throw invalidDate(source);
  if (hour > 23 || minute > 59 || second > 59) throw invalidDate(source);
  return parts;
}

function invalidDate(source: string): SqlRuntimeError {
  return new SqlRuntimeError(`「${source}」は日付として正しくありません。`);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The text of a DATE value. */
export function formatDate(parts: DateParts): string {
  const date = `${String(parts.year).padStart(4, '0')}-${pad2(parts.month)}-${pad2(parts.day)}`;
  return `${date} ${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}`;
}

/** The text of a TIMESTAMP value, which keeps the fraction of a second. */
export function formatTimestamp(parts: DateParts): string {
  const fraction = parts.fraction.replace(/0+$/, '');
  return fraction ? `${formatDate(parts)}.${fraction}` : formatDate(parts);
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * The parts of a date or timestamp value, or of text that reads as one, as every implicit conversion to a date reads
 * them; throws for anything else.
 */
export function datePartsOf(value: Exclude<SqlValue, null>): DateParts {
  if (typeof value !== 'string') throw new SqlRuntimeError('日付でない値を日付として使っています。');
  const parts = parseDateText(value);
  if (!parts) throw invalidDate(value);
  return validDateParts(parts, value);
}

export function secondsOf(parts: DateParts): number {
  return (
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) / 1000 -
    // `Date.UTC` reads years 0 to 99 as 1900 to 1999.
    (parts.year < 100 ? yearShift(parts.year) : 0)
  );
}

function yearShift(year: number): number {
  return (Date.UTC(year + 1900, 0, 1) - dateUtc(year)) / 1000;
}

function dateUtc(year: number): number {
  const date = new Date(Date.UTC(2000, 0, 1));
  date.setUTCFullYear(year);
  return date.getTime();
}

export function partsOfSeconds(seconds: number): DateParts {
  const date = new Date(seconds * 1000);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
    fraction: '',
  };
}

/** The date `days` days (possibly a fraction) after `parts`, to the second. */
export function addDays(parts: DateParts, days: SqlNumber): string {
  const seconds = toDecimal(days).times(SECONDS_PER_DAY).toDecimalPlaces(0, SqlDecimal.ROUND_HALF_UP).toNumber();
  const result = partsOfSeconds(secondsOf(parts) + seconds);
  if (result.year < 1 || result.year > 9999) throw new SqlRuntimeError('日付が範囲の外になりました。');
  return formatDate(result);
}

/**
 * Oracle's date arithmetic: a date plus or minus a number of days (a fraction moves the time), and a date minus a date
 * is the number of days between them, with a fraction for the difference in time.
 */
export const oracleDateArithmetic: DateArithmetic = (operator, left, right) => {
  const leftDate = isDateOperand(left);
  const rightDate = isDateOperand(right);
  if (leftDate && rightDate) {
    if (operator === '+') throw new SqlRuntimeError('日付どうしは足せません。');
    if (left.kind === 'timestamp' || right.kind === 'timestamp') throw unsupported('TIMESTAMP どうしの引き算');
    const seconds = secondsOf(datePartsOf(left.value)) - secondsOf(datePartsOf(right.value));
    return seconds % SECONDS_PER_DAY === 0
      ? BigInt(seconds / SECONDS_PER_DAY)
      : oracleQuotient(new SqlDecimal(seconds), new SqlDecimal(SECONDS_PER_DAY));
  }
  if (leftDate) {
    const days = oracleNumber(right.value);
    return addDays(datePartsOf(left.value), operator === '-' ? toDecimal(days).negated() : days);
  }
  if (operator === '-') throw new SqlRuntimeError('数から日付は引けません。');
  return addDays(datePartsOf(right.value), oracleNumber(left.value));
};

function isDateOperand(operand: TypedOperand): boolean {
  return operand.kind === 'date' || operand.kind === 'timestamp';
}

const MONTH_NAMES = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
];
export const DAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

/** The elements of a datetime format model, longest first so that `MONTH` wins over `MON` and `MM`. */
const DATE_ELEMENTS = [
  'A.M.',
  'P.M.',
  'MONTH',
  'YYYY',
  'RRRR',
  'HH24',
  'HH12',
  'YYY',
  'MON',
  'DDD',
  'DAY',
  'YY',
  'RR',
  'MM',
  'DD',
  'DY',
  'HH',
  'MI',
  'SS',
  'AM',
  'PM',
  'FM',
  'WW',
  'Y',
  'D',
  'Q',
  'W',
];

type FormatItem =
  | { kind: 'element'; element: string; text: string }
  | { kind: 'literal'; text: string; quoted: boolean };

/** Splits a datetime format model such as `YYYY/MM/DD` into its elements and literal text. */
function dateFormatItems(format: string): FormatItem[] {
  const items: FormatItem[] = [];
  let index = 0;
  while (index < format.length) {
    const rest = format.slice(index);
    if (rest[0] === '"') {
      const close = format.indexOf('"', index + 1);
      if (close === -1) throw badFormat(format);
      items.push({ kind: 'literal', text: format.slice(index + 1, close), quoted: true });
      index = close + 1;
      continue;
    }
    // Oracle's Y,YYY, the year with a group separator, would read as Y, a comma and YYY.
    if (rest.toUpperCase().startsWith('Y,YYY')) throw badFormat(format);
    const element = DATE_ELEMENTS.find((candidate) => rest.toUpperCase().startsWith(candidate));
    if (element) {
      items.push({ kind: 'element', element, text: rest.slice(0, element.length) });
      index += element.length;
      continue;
    }
    if (/[\p{L}\d]/u.test(rest[0])) throw badFormat(format);
    items.push({ kind: 'literal', text: rest[0], quoted: false });
    index++;
  }
  return items;
}

function badFormat(format: string): SqlRuntimeError {
  return new SqlRuntimeError(`日付の書式「${format}」は、この採点環境では使えません。`);
}

/** How `TO_CHAR` writes a date element: `pad` pads a number unless `FM` is on, and `name` writes a word in its case. */
interface DateWriter {
  parts: DateParts;
  weekday: number;
  text: string;
  pad: (value: number, width: number) => string;
  name: (full: string, short: boolean) => string;
}

const DATE_WRITERS: Readonly<Record<string, (writer: DateWriter) => string>> = {
  YYYY: ({ parts, pad }) => pad(parts.year, 4),
  RRRR: ({ parts, pad }) => pad(parts.year, 4),
  YYY: ({ parts }) => String(parts.year % 1000).padStart(3, '0'),
  YY: ({ parts }) => String(parts.year % 100).padStart(2, '0'),
  RR: ({ parts }) => String(parts.year % 100).padStart(2, '0'),
  Y: ({ parts }) => String(parts.year % 10),
  MM: ({ parts, pad }) => pad(parts.month, 2),
  MON: ({ parts, name }) => name(MONTH_NAMES[parts.month - 1], true),
  MONTH: ({ parts, name }) => name(MONTH_NAMES[parts.month - 1], false),
  DD: ({ parts, pad }) => pad(parts.day, 2),
  DDD: ({ parts, pad }) => pad(dayOfYear(parts), 3),
  D: ({ weekday }) => String(weekday + 1),
  DY: ({ weekday, name }) => name(DAY_NAMES[weekday], true),
  DAY: ({ weekday, name }) => name(DAY_NAMES[weekday], false),
  HH24: ({ parts, pad }) => pad(parts.hour, 2),
  HH: ({ parts, pad }) => pad(parts.hour % 12 === 0 ? 12 : parts.hour % 12, 2),
  HH12: ({ parts, pad }) => pad(parts.hour % 12 === 0 ? 12 : parts.hour % 12, 2),
  MI: ({ parts, pad }) => pad(parts.minute, 2),
  SS: ({ parts, pad }) => pad(parts.second, 2),
  AM: meridiem,
  PM: meridiem,
  'A.M.': meridiem,
  'P.M.': meridiem,
  Q: ({ parts }) => String(Math.ceil(parts.month / 3)),
  WW: ({ parts, pad }) => pad(Math.floor((dayOfYear(parts) - 1) / 7) + 1, 2),
  W: ({ parts }) => String(Math.floor((parts.day - 1) / 7) + 1),
};

function meridiem({ parts, text }: DateWriter): string {
  const word = parts.hour < 12 ? 'AM' : 'PM';
  return matchCase(text.includes('.') ? `${word[0]}.M.` : word, text);
}

/** `TO_CHAR(date, format)`. */
export function formatDateWith(parts: DateParts, format: string): string {
  let fillMode = false;
  const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  let text = '';
  for (const item of dateFormatItems(format)) {
    if (item.kind === 'literal') text += item.text;
    else if (item.element === 'FM') fillMode = !fillMode;
    else {
      const write = DATE_WRITERS[item.element];
      if (!write) throw badFormat(format);
      text += write(dateWriter(parts, weekday, item.text, fillMode));
    }
  }
  return text;
}

function dateWriter(parts: DateParts, weekday: number, text: string, fillMode: boolean): DateWriter {
  return {
    parts,
    weekday,
    text,
    pad: (value, width) => (fillMode ? String(value) : String(value).padStart(width, '0')),
    name: (full, short) => {
      // Names are padded to the longest one, nine letters, unless `FM` is on.
      const word = short ? full.slice(0, 3) : full.padEnd(fillMode ? 0 : 9);
      return matchCase(word, text);
    },
  };
}

/** Writes a word in the case of the format element: `MON` gives `JAN`, `Mon` gives `Jan`, and `mon` gives `jan`. */
function matchCase(word: string, element: string): string {
  if (element === element.toUpperCase()) return word.toUpperCase();
  if (element[0] === element[0].toUpperCase()) return word[0].toUpperCase() + word.slice(1).toLowerCase();
  return word.toLowerCase();
}

function dayOfYear(parts: DateParts): number {
  return (Date.UTC(parts.year, parts.month - 1, parts.day) - Date.UTC(parts.year, 0, 1)) / 86_400_000 + 1;
}

/** What `TO_DATE` has read of its text so far. */
interface DateReader {
  parts: DateParts;
  afternoon: boolean | undefined;
  now: DateParts;
  /** Reads up to `max` digits. */
  digits: (max: number) => number;
  /** Reads one of `names`, or its first three letters when `short`, returning its index. */
  word: (names: readonly string[], short: boolean) => number;
  /** Reads `AM`, `PM`, `A.M.` or `P.M.`, returning whether it is the afternoon. */
  meridiem: () => boolean;
}

const DATE_READERS: Readonly<Record<string, (reader: DateReader) => void>> = {
  YYYY: (reader) => {
    reader.parts.year = reader.digits(4);
  },
  RRRR: (reader) => {
    reader.parts.year = reader.digits(4);
  },
  YY: (reader) => {
    reader.parts.year = reader.now.year - (reader.now.year % 100) + reader.digits(2);
  },
  RR: (reader) => {
    const year = reader.digits(2);
    reader.parts.year = (year < 50 ? 2000 : 1900) + year;
  },
  MM: (reader) => {
    reader.parts.month = reader.digits(2);
  },
  MON: (reader) => {
    reader.parts.month = reader.word(MONTH_NAMES, true) + 1;
  },
  MONTH: (reader) => {
    reader.parts.month = reader.word(MONTH_NAMES, false) + 1;
  },
  DD: (reader) => {
    reader.parts.day = reader.digits(2);
  },
  DY: (reader) => reader.word(DAY_NAMES, true),
  DAY: (reader) => reader.word(DAY_NAMES, false),
  HH24: (reader) => {
    reader.parts.hour = reader.digits(2);
  },
  HH: (reader) => {
    reader.parts.hour = reader.digits(2) % 12;
  },
  HH12: (reader) => {
    reader.parts.hour = reader.digits(2) % 12;
  },
  MI: (reader) => {
    reader.parts.minute = reader.digits(2);
  },
  SS: (reader) => {
    reader.parts.second = reader.digits(2);
  },
  AM: readMeridiem,
  PM: readMeridiem,
  'A.M.': readMeridiem,
  'P.M.': readMeridiem,
  FM: () => {},
};

function readMeridiem(reader: DateReader): void {
  reader.afternoon = reader.meridiem();
}

/**
 * `TO_DATE(text, format)`. Like Oracle, punctuation in the format matches any punctuation in the text, and fields the
 * format leaves out take the current year and month, the first day, and midnight.
 */
// code-gauge-allow functionNcss -- The reader's functions share the position in the text, which they move.
export function parseDateWith(text: string, format: string, now: DateParts): string {
  let position = 0;
  const fail = (): SqlRuntimeError => new SqlRuntimeError(`「${text}」は書式「${format}」に合いません。`);
  const take = (pattern: RegExp): string => {
    const match = pattern.exec(text.slice(position));
    if (!match) throw fail();
    position += match[0].length;
    return match[0];
  };
  const reader: DateReader = {
    parts: { ...now, day: 1, hour: 0, minute: 0, second: 0, fraction: '' },
    afternoon: undefined,
    now,
    digits: (max) => Number(take(new RegExp(`^\\d{1,${max}}`))),
    word: (names, short) => {
      const words = short ? names.map((full) => full.slice(0, 3)) : names;
      const rest = text.slice(position).toUpperCase();
      const index = words.findIndex((word) => rest.startsWith(word));
      if (index === -1) throw fail();
      position += words[index].length;
      return index;
    },
    meridiem: () =>
      take(/^[ap]\.?m\.?/i)
        .toUpperCase()
        .startsWith('P'),
  };
  for (const item of dateFormatItems(format)) {
    if (item.kind === 'literal') {
      take(literalPattern(item));
      continue;
    }
    const read = DATE_READERS[item.element];
    if (!read) throw badFormat(format);
    read(reader);
  }
  if (text.slice(position).trim() !== '') throw fail();
  const { parts } = reader;
  if (reader.afternoon) parts.hour += 12;
  return formatDate(validDateParts(parts, text));
}

/** What a literal of a format matches: a quoted one as written, and punctuation any run of punctuation, as in Oracle. */
function literalPattern(item: Extract<FormatItem, { kind: 'literal' }>): RegExp {
  return item.quoted
    ? new RegExp(`^${item.text.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`)}`, 'u')
    : /^[^\p{L}\d]*/u;
}

/** `TRUNC(date, unit)` and `ROUND(date, unit)`: the start of the unit that holds the date, or the nearest one. */
export function truncateDate(parts: DateParts, unitText: string, round: boolean): string {
  const unit = unitText.trim().toUpperCase();
  const start = unitStart(parts, unit);
  if (!round) return formatDate(start);
  const next = unitStart(partsOfSeconds(secondsOf(nextUnit(start, unit))), unit);
  return formatDate(secondsOf(parts) >= roundingPoint(start, next, unit) ? next : start);
}

/** Where `ROUND` moves to the next unit: from July for a year, from the 16th for a month, else from the midpoint. */
function roundingPoint(start: DateParts, next: DateParts, unit: string): number {
  if (['YYYY', 'YEAR', 'YY', 'Y'].includes(unit)) return secondsOf({ ...start, month: 7 });
  if (unit === 'Q') return secondsOf({ ...start, month: start.month + 1, day: 16 });
  if (['MM', 'MON', 'MONTH'].includes(unit)) return secondsOf({ ...start, day: 16 });
  return (secondsOf(start) + secondsOf(next)) / 2;
}

function unitStart(parts: DateParts, unit: string): DateParts {
  const midnight = { ...parts, hour: 0, minute: 0, second: 0, fraction: '' };
  switch (unit) {
    case 'YYYY':
    case 'YEAR':
    case 'YY':
    case 'Y': {
      return { ...midnight, month: 1, day: 1 };
    }
    case 'Q': {
      return { ...midnight, month: Math.floor((parts.month - 1) / 3) * 3 + 1, day: 1 };
    }
    case 'MM':
    case 'MON':
    case 'MONTH': {
      return { ...midnight, day: 1 };
    }
    case 'DD':
    case 'DDD':
    case 'J': {
      return midnight;
    }
    case 'HH':
    case 'HH24': {
      return { ...parts, minute: 0, second: 0, fraction: '' };
    }
    case 'MI': {
      return { ...parts, second: 0, fraction: '' };
    }
    default: {
      throw new SqlRuntimeError(`日付の単位「${unit}」は、この採点環境では使えません。`);
    }
  }
}

function nextUnit(start: DateParts, unit: string): DateParts {
  switch (unit) {
    case 'YYYY':
    case 'YEAR':
    case 'YY':
    case 'Y': {
      return { ...start, year: start.year + 1 };
    }
    case 'Q': {
      return addMonthsTo(start, 3);
    }
    case 'MM':
    case 'MON':
    case 'MONTH': {
      return addMonthsTo(start, 1);
    }
    case 'HH':
    case 'HH24': {
      return partsOfSeconds(secondsOf(start) + 3600);
    }
    case 'MI': {
      return partsOfSeconds(secondsOf(start) + 60);
    }
    default: {
      return partsOfSeconds(secondsOf(start) + SECONDS_PER_DAY);
    }
  }
}

function addMonthsTo(parts: DateParts, months: number): DateParts {
  const total = parts.year * 12 + parts.month - 1 + months;
  return { ...parts, year: Math.floor(total / 12), month: (total % 12) + 1 };
}

/** `ADD_MONTHS`: the last day of a month stays the last day of the result's month. */
export function addMonths(parts: DateParts, months: number): string {
  const moved = addMonthsTo(parts, months);
  const lastDay = daysInMonth(moved.year, moved.month);
  const day = parts.day === daysInMonth(parts.year, parts.month) ? lastDay : Math.min(parts.day, lastDay);
  return formatDate({ ...moved, day });
}

/** `LAST_DAY`: the last day of the date's month, keeping its time. */
export function lastDayOf(parts: DateParts): string {
  return formatDate({ ...parts, day: daysInMonth(parts.year, parts.month) });
}

/** `MONTHS_BETWEEN`: whole months when the days match or both are last days, else a fraction over 31-day months. */
export function monthsBetween(left: DateParts, right: DateParts): SqlNumber {
  const months = (left.year - right.year) * 12 + left.month - right.month;
  const bothLast =
    left.day === daysInMonth(left.year, left.month) && right.day === daysInMonth(right.year, right.month);
  if (left.day === right.day || bothLast) return BigInt(months);
  const seconds = (left.day - right.day) * SECONDS_PER_DAY + timeOfDay(left) - timeOfDay(right);
  return oracleDecimal(
    new SqlDecimal(months).plus(oracleQuotient(new SqlDecimal(seconds), new SqlDecimal(31 * SECONDS_PER_DAY)))
  );
}

function timeOfDay(parts: DateParts): number {
  return parts.hour * 3600 + parts.minute * 60 + parts.second;
}
