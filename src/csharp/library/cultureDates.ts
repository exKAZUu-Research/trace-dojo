import { type Culture, INVARIANT, parsingCulture } from '../cultures';
import type { NativeCall } from '../natives';
import type { Value } from '../values';
import { WHITE_SPACE_STYLES } from './nativesTime';
import { unsupportedCall } from './support';

/**
 * What reading and writing a culture's dates needs beyond the patterns that `nativesTime.ts` formats and parses by:
 * the arguments of `DateTime.Parse`, its numeric dates, its error, and the inflected names of months.
 */

/**
 * The name of a month for `MMM` or `MMMM`: the form that goes with a day's number when the pattern has `d` or `dd`
 * before or after the month, in a culture that inflects it (ru-RU's `5 марта` but `март 2024`), as .NET's
 * `IsUseGenitiveForm` looks for it.
 */
export function monthName(month: number, pattern: string, index: number, count: number, culture: Culture): string {
  const isAbbreviated = count === 3;
  const names = isAbbreviated ? culture.abbreviatedMonthNames : culture.monthNames;
  const genitive = isAbbreviated ? culture.abbreviatedMonthGenitiveNames : culture.monthGenitiveNames;
  const inflects =
    culture.monthGenitiveNames.some((name, at) => name !== culture.monthNames[at]) ||
    culture.abbreviatedMonthGenitiveNames.some((name, at) => name !== culture.abbreviatedMonthNames[at]);
  return (inflects && hasDayNumberNear(pattern, index, count) ? genitive : names)[month - 1];
}

/** Whether the nearest run of `d` before a month, or else after it, is `d` or `dd`, a day's number. */
function hasDayNumberNear(pattern: string, index: number, count: number): boolean {
  let before = index - 1;
  while (before >= 0 && pattern[before] !== 'd') before--;
  if (before >= 0 && runBackward(pattern, before) <= 2) return true;
  let after = index + count;
  while (after < pattern.length && pattern[after] !== 'd') after++;
  return after < pattern.length && runForward(pattern, after) <= 2;
}

function runBackward(pattern: string, end: number): number {
  let start = end;
  while (start > 0 && pattern[start - 1] === pattern[end]) start--;
  return end - start + 1;
}

function runForward(pattern: string, start: number): number {
  let end = start;
  while (end + 1 < pattern.length && pattern[end + 1] === pattern[start]) end++;
  return end - start + 1;
}

/**
 * A culture's numeric date as the `yyyy/M/d H:m:s` that `DateTime.Parse` reads: a date in the order of the culture's
 * short date pattern, with `/`, `-`, `.`, or its own separator between the numbers, and a time with `:` or its own
 * separator, with its AM or PM designator before or after.
 */
export function cultureDateText(text: string, culture: Culture): string | undefined {
  const date = numericDate(text, culture);
  const order = date && dateOrder(date, culture);
  if (!date || order?.length !== 3) return undefined;
  const field = (letter: string): string => date[order.indexOf(letter) + 1];
  const rest = text.slice(date[0].length);
  const time = timeOfDay(rest, culture);
  if (time === undefined) return undefined;
  return `${fullYear(field('y'))}/${field('M')}/${field('d')}${time}`;
}

/**
 * A date's year as four digits: one of one or two digits within the Gregorian calendar's century ending at its
 * `TwoDigitYearMax` of 2049, as .NET reads `5/3/24` as 2024 and `5/3/50` as 1950, and a longer one as it is.
 */
function fullYear(year: string): string {
  if (year.length > 2) return year.padStart(4, '0');
  const short = Number(year);
  return String(short <= TWO_DIGIT_YEAR_MAX % 100 ? 2000 + short : 1900 + short);
}

const TWO_DIGIT_YEAR_MAX = 2049;

/** The three numbers of a numeric date at the start of a text, with `/`, `-`, `.`, or the culture's separator. */
function numericDate(text: string, culture: Culture): RegExpExecArray | null {
  const separator = `(?:[/.-]|${escapeRegExp(culture.dateSeparator.trim() || '/')})\\s*`;
  return new RegExp(`^\\s*(\\d{1,4})${separator}(\\d{1,2})${separator}(\\d{1,4})\\.?`).exec(text);
}

/** The order of a numeric date's fields: year first when it leads with four digits, else the culture's short date's. */
function dateOrder(date: RegExpExecArray, culture: Culture): string {
  if (date[1].length === 4) return 'yMd';
  return culture.datePatterns.d.replaceAll(/[^dMy]/g, '').replaceAll(/(.)\1+/g, '$1');
}

/**
 * Whether a string that `DateTime.Parse` did not read is a date in a form that .NET reads but this parser does not:
 * a month or day name or an AM/PM designator of the culture or the invariant culture, a numeric date whose four-digit
 * year is not where the culture's order puts it, or another text of numbers and date or time marks, such as a month
 * and day, a year and month, or a time alone. Forms whose numbers .NET checks, such as `2024/13` and `25:00`, are left
 * unread when a number is out of range, as .NET leaves them.
 */
export function isUnreadDateForm(text: string, culture: Culture): boolean {
  const trimmed = text.trim();
  const checked = checkedPartialDate(trimmed) ?? checkedTime(trimmed);
  if (checked !== undefined) return checked;
  const date = numericDate(text, culture);
  if (date) {
    const order = dateOrder(date, culture);
    const yearAt = [1, 2, 3].find((group) => date[group].length === 4);
    return yearAt !== undefined && order[yearAt - 1] !== 'y';
  }
  if (isNumbersAndMarks(trimmed)) return true;
  const lower = text.toLowerCase();
  return [culture, INVARIANT]
    .flatMap((each) => [
      ...each.monthNames,
      ...each.abbreviatedMonthNames,
      ...each.dayNames,
      ...each.abbreviatedDayNames,
      each.amDesignator,
      each.pmDesignator,
    ])
    .some((name) => name !== '' && containsName(lower, name.toLowerCase()));
}

/**
 * Whether .NET reads a year and a month (in either order, or with `年` and `月`) or a year, month, and day separated
 * by spaces, which it does only with each number in range; undefined for a text of another form.
 */
function checkedPartialDate(text: string): boolean | undefined {
  const yearFirst = /^(\d{4})\s*[/.\s-]\s*(\d{1,2})$/.exec(text) ?? /^(\d{4})\s*年\s*(\d{1,2})\s*月$/.exec(text);
  if (yearFirst) return isMonth(Number(yearFirst[2]));
  const monthFirst = /^(\d{1,2})\s*[/.\s-]\s*\d{4}$/.exec(text);
  if (monthFirst) return isMonth(Number(monthFirst[1]));
  const spaced = /^(\d{4})\s+(\d{1,2})\s+(\d{1,2})$/.exec(text);
  if (!spaced) return undefined;
  const [year, month, day] = spaced.slice(1).map(Number);
  return isMonth(month) && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isMonth(month: number): boolean {
  return month >= 1 && month <= 12;
}

/**
 * Whether .NET reads a time of day alone written with colons or with `時`, `分`, and `秒`, which it does only with each
 * number in range; undefined for a text of another form.
 */
function checkedTime(text: string): boolean | undefined {
  const time =
    /^(\d{1,2})\s*:\s*(\d{1,2})(?:\s*:\s*(\d{1,2})(?:\.\d+)?)?$/.exec(text) ??
    /^(\d{1,2})\s*時\s*(\d{1,2})\s*分(?:\s*(\d{1,2})\s*秒)?$/.exec(text);
  if (!time) return undefined;
  const [hour, minute, second = 0] = time
    .slice(1)
    .filter((part) => part !== undefined)
    .map(Number);
  return hour < 24 && minute < 60 && second < 60;
}

/** Whether a text is numbers with date or time marks between them, other than a single number, which .NET rejects. */
function isNumbersAndMarks(text: string): boolean {
  if (!/^[\d\s/.:年月日時分秒-]+$/.test(text) || !/\d/.test(text)) return false;
  return /[年月日時分秒]/.test(text) || (text.match(/\d+/g) ?? []).length >= 2;
}

/** Whether a text has a name, as a whole word when the name is written in Latin letters. */
function containsName(text: string, name: string): boolean {
  // A name that starts with a digit, as ja-JP's `3月`, is not the end of a longer number, as in `13月`.
  if (/^\d/.test(name)) return new RegExp(`(?<!\\d)${escapeRegExp(name)}`).test(text);
  if (!/^[a-z]+\.?$/.test(name)) return text.includes(name);
  return new RegExp(`(?<![a-z])${escapeRegExp(name)}(?![a-z])`).test(text);
}

/** A culture's time of day after a date, as `parseDateParts` reads it: ` H:mm:ss`, or empty for none. */
function timeOfDay(text: string, culture: Culture): string | undefined {
  if (text.trim() === '') return '';
  const { text: rest, isPm } = withoutDesignator(text.trim(), culture);
  const separator = `(?:[:.]|${escapeRegExp(culture.timeSeparator)})`;
  const match = new RegExp(`^(\\d{1,2})${separator}(\\d{1,2})(?:${separator}(\\d{1,2}))?$`).exec(rest);
  if (!match) return undefined;
  let hour = Number(match[1]);
  if (isPm !== undefined && hour > 12) return undefined;
  if (isPm === true && hour < 12) hour += 12;
  if (isPm === false && hour === 12) hour = 0;
  return ` ${hour}:${match[2]}${match[3] === undefined ? '' : `:${match[3]}`}`;
}

function escapeRegExp(text: string): string {
  return text.replaceAll(/[\\^$.*+?()[\]{}|/-]/g, String.raw`\$&`);
}

/** A time without the culture's AM or PM designator before or after it, and which one it had. */
function withoutDesignator(text: string, culture: Culture): { text: string; isPm: boolean | undefined } {
  for (const [designator, isPm] of [
    [culture.amDesignator, false],
    [culture.pmDesignator, true],
  ] as const) {
    if (designator === '') continue;
    if (text.startsWith(designator)) return { text: text.slice(designator.length).trim(), isPm };
    if (text.endsWith(designator)) return { text: text.slice(0, -designator.length).trim(), isPm };
  }
  return { text, isPm: undefined };
}

/** The string and the culture of a `Parse` or `TryParse` call of DateTime, whose string comes first. */
export function dateParseArguments(call: NativeCall, args: Value[]): { text: string | undefined; culture: Culture } {
  const argument = (...names: string[]): Value =>
    args[call.method.parameters.findIndex((parameter) => names.includes(parameter.name))];
  const styles = (argument('styles') as number | undefined) ?? 0;
  if ((styles & ~WHITE_SPACE_STYLES) !== 0) unsupportedCall(call, 'DateTimeStyles の AllowWhiteSpaces 以外の指定');
  return {
    text: args[0] as string | undefined,
    culture: parsingCulture(call.frame.runtime, argument('provider', 'formatProvider'), 'dateTime', call.row),
  };
}

/** .NET's message for a string that DateTime.Parse rejects, which points at the first word it does not know. */
export function dateTimeParseError(text: string): string {
  const word = /\p{L}/u.exec(text);
  if (!word) return `String '${text}' was not recognized as a valid DateTime.`;
  return `The string '${text}' was not recognized as a valid DateTime. There is an unknown word starting at index '${word.index}'.`;
}
