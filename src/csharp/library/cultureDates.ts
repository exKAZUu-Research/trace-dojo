import { type Culture, INVARIANT, providerCulture } from '../cultures';
import type { NativeCall } from '../natives';
import type { Value } from '../values';
import { WHITE_SPACE_STYLES } from './nativesTime';
import { escapeRegExp, unsupportedCall } from './support';

/**
 * What reading and writing a culture's dates needs beyond the patterns that `nativesTime.ts` formats and parses by:
 * the arguments of `DateTime.Parse`, its numeric dates, its error, and the names of months.
 */

/** The name of a month for `MMM` or `MMMM`, which neither culture this grader has inflects. */
export function monthName(month: number, count: number, culture: Culture): string {
  return (count === 3 ? culture.abbreviatedMonthNames : culture.monthNames)[month - 1];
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

function isMonth(month: number): boolean {
  return month >= 1 && month <= 12;
}

/** Whether a year-first numeric date names a day that exists. */
function isExistingDay(year: number, month: number, day: number): boolean {
  return isMonth(month) && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** A culture's time of day after a date, as `parseDateParts` reads it: ` H:mm:ss`, or empty for none. */
function timeOfDay(text: string, culture: Culture): string | undefined {
  if (text.trim() === '') return '';
  const { text: rest, isPm } = withoutDesignator(text.trim(), culture);
  const separator = `(?::|${escapeRegExp(culture.timeSeparator)})`;
  const match = new RegExp(`^(\\d{1,2})${separator}(\\d{1,2})(?:${separator}(\\d{1,2}))?$`).exec(rest);
  if (!match) return undefined;
  let hour = Number(match[1]);
  // .NET reads an hour past 12 with PM as it is, and none with AM.
  if (isPm === false && hour > 12) return undefined;
  if (isPm === true && hour < 12) hour += 12;
  if (isPm === false && hour === 12) hour = 0;
  return ` ${hour}:${match[2]}${match[3] === undefined ? '' : `:${match[3]}`}`;
}

/** A time without the culture's AM or PM designator before or after it, and which one it had. */
function withoutDesignator(text: string, culture: Culture): { text: string; isPm: boolean | undefined } {
  for (const [designator, isPm] of [
    [culture.amDesignator, false],
    [culture.pmDesignator, true],
  ] as const) {
    if (designator === '') continue;
    // .NET reads a designator in any case, as `pm` for `PM`.
    const [lower, wanted] = [text.toLowerCase(), designator.toLowerCase()];
    if (lower.startsWith(wanted)) return { text: text.slice(designator.length).trim(), isPm };
    if (lower.endsWith(wanted)) return { text: text.slice(0, -designator.length).trim(), isPm };
  }
  return { text, isPm: undefined };
}

/** The string and the culture of a `Parse` or `TryParse` call of DateTime, whose string comes first. */
export function dateParseArguments(call: NativeCall, args: Value[]): { text: string | undefined; culture: Culture } {
  const argument = (...names: string[]): Value =>
    args[call.method.parameters.findIndex((parameter) => names.includes(parameter.name))];
  const styles = (argument('styles', 'style') as number | undefined) ?? 0;
  if ((styles & ~WHITE_SPACE_STYLES) !== 0) unsupportedCall(call, 'DateTimeStyles の AllowWhiteSpaces 以外の指定');
  return {
    text: args[0] as string | undefined,
    culture: providerCulture(call.frame.runtime, argument('provider', 'formatProvider'), 'dateTime'),
  };
}

/** .NET's message for a string that DateTime.Parse rejects, which points at the first word it does not know. */
export function dateTimeParseError(text: string, culture: Culture): string {
  if (isOutOfCalendar(text))
    return `The DateTime represented by the string '${text}' is not supported in calendar 'System.Globalization.GregorianCalendar'.`;
  // A word starts the text or follows a space; a letter right after a number, as the ISO `T`, starts none.
  // A day name is a word .NET knows, as `Monday` alone, though it reads no date from it.
  const dayNames = new Set(
    [culture, INVARIANT].flatMap((each) =>
      [...each.dayNames, ...each.abbreviatedDayNames].map((name) => name.toLowerCase())
    )
  );
  const word = [...text.matchAll(/(?<!\S)\p{L}\S*/gu)].find((match) => !dayNames.has(match[0].toLowerCase()));
  if (!word) return `String '${text}' was not recognized as a valid DateTime.`;
  return `The string '${text}' was not recognized as a valid DateTime. There is an unknown word starting at index '${word.index}'.`;
}

/**
 * Whether a text is a year-first date and a time that .NET reads but finds outside the calendar: a day the month
 * lacks, or an hour, minute, or second out of range. A date alone with such a day is merely not recognized.
 */
function isOutOfCalendar(text: string): boolean {
  const match = /^\s*(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:T|\s+)(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?\s*$/u.exec(text);
  if (!match) return false;
  const [year, month, day, hour, minute, second = 0] = match.slice(1).map((part) => Number(part ?? 0));
  if (!isMonth(month)) return false;
  return !isExistingDay(year, month, day) || hour > 23 || minute > 59 || second > 59;
}
