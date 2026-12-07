import { type Culture, INVARIANT, JA_JP, providerCulture } from '../cultures';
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

/**
 * Whether a string that `DateTime.Parse` did not read is a date in a form that .NET reads but this parser does not:
 * a month or day name or an AM/PM designator of the culture or the invariant culture, a numeric date whose four-digit
 * year is not where the culture's order puts it, or another text of numbers and date or time marks, such as a month
 * and day, a year and month, or a time alone. Forms whose numbers .NET checks, such as `2024/13` and `25:00`, are left
 * unread when a number is out of range, as .NET leaves them.
 */
export function isUnreadDateForm(text: string, culture: Culture): boolean {
  // .NET reads no date from a text without a digit, whatever names it has, as `明日` or `Monday`.
  if (!/\d/.test(text)) return false;
  if (culture === JA_JP && isEraDate(text)) return true;
  // .NET reads no `T` after the long date and its day name, which only an ISO 8601 date takes before its time.
  if (culture === JA_JP && /^\s*\d{4}年\d{1,2}月\d{1,2}日(?:\s+[日月火水木金土]曜日)?T/iu.test(text)) return false;
  // A day name, which this parser reads only in ja-JP's long date, as `2024年3月5日 火曜日`, unless the text is no date.
  if (namesIn(text, culture, (each) => [...each.dayNames, ...each.abbreviatedDayNames]))
    return !isInvalidNamedDate(text, culture);
  const trimmed = text.trim();
  const checked = checkedPartialDate(trimmed) ?? checkedTime(trimmed);
  if (checked !== undefined) return checked;
  // ja-JP's long date is decided as its numeric date with the same text after it, as `2024年3月5日 10:20 GMT` is.
  const longDate = /^\s*(\d{4})年(\d{1,2})月(\d{1,2})日/u.exec(text);
  if (culture === JA_JP && longDate) {
    const rest = text.slice(longDate[0].length);
    // .NET reads points after the long date that it reads after no numeric date: a point alone, an hour and minute
    // in range, as `10.20`, and a fraction of seconds before `秒`.
    const dotted = /^\s*(\d{1,2})\.(\d{1,2})\s*$/u.exec(rest);
    if (dotted) return Number(dotted[1]) < 24 && Number(dotted[2]) < 60;
    if (/^[\s.]*\.[\s.]*$/u.test(rest) || /\d\.\d+\s*秒/u.test(rest)) return true;
    return isUnreadDateForm(`${longDate[1]}/${longDate[2]}/${longDate[3]} ${rest}`, culture);
  }
  const date = numericDate(text, culture);
  if (date) {
    const order = dateOrder(date, culture);
    const yearAt = [1, 2, 3].find((group) => date[group].length === 4);
    // .NET reads a year at the end as month, day, and year, which it does only for a day that exists.
    if (yearAt === 3 && order[2] !== 'y') return isExistingDay(Number(date[3]), Number(date[1]), Number(date[2]));
    if (yearAt !== undefined && order[yearAt - 1] !== 'y') return true;
    const field = (letter: string): number => Number(date[order.indexOf(letter) + 1]);
    if (!isExistingDay(field('y'), field('M'), field('d'))) return false;
    // A valid date and then a time this parser does not read, as `2024/3/5 12時` or `2024/3/5 午後3:00`, with a zone,
    // as `1:02 PM +09:00`, or with a comma before its fraction, as `10:20:30,5`.
    const time = text.slice(date[0].length).trim();
    if (time.startsWith('T')) {
      if (isIsoZonedOrCommaTime(time)) return true;
    } else if (time !== '') {
      // .NET reads no UTC offset with 60 minutes or more, no word but a designator or a zone, and no comma after minutes.
      if (/[+-]\d{1,2}:?[6-9]\d$/u.test(time) || hasStrayWord(time, culture) || /^\d{1,2}:\d{1,2},\d/u.test(time))
        return false;
      const zoned = /^(.*?)\s*(?:[+-]\d{1,2}(?::[0-5]?\d|[0-5]\d)?|Z|GMT)$/iu.exec(time);
      const unzoned = (zoned?.[1] ?? time).replace(/(:\d{1,2}),(\d)/u, '$1.$2');
      const clock = timeParts(unzoned, culture);
      // A time of numbers and marks out of .NET's ranges is left unread, as .NET leaves it, and so are designators and
      // numbers after a time, as `1:02 PM PM`. Punctuation beside a time, as `1:02 pm.`, which .NET reads in places
      // this parser does not model, is refused with the rest.
      if (clock) return isTimeInRange(clock);
      return /[^\p{L}\p{N}\s:]/u.test(time);
    }
  }
  if (isNumbersAndMarks(trimmed)) return true;
  return (
    namesIn(text, culture, (each) => [
      ...each.monthNames,
      ...each.abbreviatedMonthNames,
      each.amDesignator,
      each.pmDesignator,
    ]) && !isInvalidNamedDate(text, culture)
  );
}

/**
 * Whether a text with a month or day name is surely no date .NET reads, so that `TryParse` gives false for it: one with
 * a word that names nothing, or whose day the month or its weekday cannot have. Any other text with a name is left to
 * the unavailable diagnostic, as .NET's reading of names has more forms than this parser.
 */
function isInvalidNamedDate(text: string, culture: Culture): boolean {
  const lower = text.toLowerCase();
  const cultures = [culture, INVARIANT];
  const monthNames = cultures.flatMap((each) => [each.monthNames, each.abbreviatedMonthNames]);
  const dayNames = cultures.flatMap((each) => [each.dayNames, each.abbreviatedDayNames]);
  const known = new Set(
    [...monthNames.flat(), ...dayNames.flat(), ...cultures.flatMap((each) => [each.amDesignator, each.pmDesignator])]
      .filter((name) => name !== '')
      .map((name) => name.toLowerCase())
  );
  for (const name of ['z', 'gmt', '年', '月', '日', '時', '分', '秒']) known.add(name);
  if ((lower.match(/\p{L}+/gu) ?? []).some((word) => !known.has(word))) return true;
  const indexOfName = (lists: (readonly string[])[]): number | undefined => {
    for (const list of lists)
      for (const [index, name] of list.entries())
        if (name !== '' && containsName(lower, name.toLowerCase())) return index;
    return undefined;
  };
  const weekday = indexOfName(dayNames);
  const month = indexOfName(monthNames);
  // The numbers apart from a time's, as `5` and `2024` in `March 5, 2024 10:00`.
  const numbers = (text.replaceAll(/\d{1,2}:\d{1,2}(?::\d{1,2}(?:\.\d+)?)?/gu, ' ').match(/\d+/gu) ?? []).map(Number);
  const date = numericDate(text.replaceAll(/\p{L}+[.,]?/gu, ' ').trim(), culture);
  let day: { year?: number; month: number; day: number } | undefined;
  if (month !== undefined && month < 12) {
    const shortNumbers = numbers.filter((value) => value < 100);
    const year = numbers.find((value) => value >= 1000);
    if (numbers.length === 1 && shortNumbers.length === 1) day = { month: month + 1, day: shortNumbers[0] };
    else if (numbers.length === 2 && year !== undefined && shortNumbers.length === 1)
      day = { year, month: month + 1, day: shortNumbers[0] };
  } else if (date) {
    const fields = cultureDateText(date[0], culture)?.split(/[/ ]/u).map(Number);
    if (fields) day = { year: fields[0], month: fields[1], day: fields[2] };
  }
  if (!day) return false;
  // Without a year, any day of the month may be the current year's, save 29 February, which only some years have.
  if (day.year === undefined) return day.day < 1 || day.day > (day.month === 2 ? 29 : DAYS_IN_MONTH[day.month - 1]);
  if (!isExistingDay(day.year, day.month, day.day)) return true;
  return weekday !== undefined && new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay() !== weekday;
}

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Whether a text has one of the names of the culture or the invariant culture, apart from the numbers it marks. */
function namesIn(text: string, culture: Culture, namesOf: (each: Culture) => string[]): boolean {
  // A number with a mark is no name, though ja-JP's abbreviated day names include `月` and `日`, and a name glued to
  // the mark, as `2024年1月2日火`, is none either: .NET reads a name only apart from the number before it.
  const lower = text
    .toLowerCase()
    .replaceAll(/(\d\s*[年月日時分秒])\p{L}+/gu, '$1')
    .replaceAll(/\d+\s*[年月日時分秒]/gu, ' ');
  return [culture, INVARIANT].flatMap(namesOf).some((name) => name !== '' && containsName(lower, name.toLowerCase()));
}

/** The year before each Japanese era's first, which its numbered years count from. */
const ERA_OFFSETS: Readonly<Record<string, number>> = { 明治: 1867, 大正: 1911, 昭和: 1925, 平成: 1988, 令和: 2018 };

/**
 * Whether ja-JP reads a text as a year of a Japanese era, as `令和8年3月5日`, which this parser does not: a numbered year,
 * with a month and a day that exist when it has them, as .NET reads no impossible date.
 */
function isEraDate(text: string): boolean {
  const era = /(明治|大正|昭和|平成|令和)\s*(\d+)\s*年(?:\s*(\d+)\s*月(?:\s*(\d+)\s*日)?)?/u.exec(text);
  if (!era) return false;
  const year = ERA_OFFSETS[era[1]] + Number(era[2]);
  if (era[4] !== undefined) return isExistingDay(year, Number(era[3]), Number(era[4]));
  return era[3] === undefined || isMonth(Number(era[3]));
}

/** Whether an ISO 8601 time after a date is one .NET reads there with an offset, `Z`, or a comma fraction. */
function isIsoZonedOrCommaTime(text: string): boolean {
  return (
    /^T(?:\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?\s*)?(?:[+-]\d{1,2}(?::[0-5]?\d|[0-5]\d)?|Z)$/iu.test(text) ||
    /^T\d{1,2}:\d{2}:\d{2},\d+$/u.test(text)
  );
}

/** Whether a text after a date has a word other than an AM/PM designator, `Z`, `GMT`, or a mark of `時`, `分`, `秒`. */
function hasStrayWord(text: string, culture: Culture): boolean {
  const known = new Set(
    [culture, INVARIANT].flatMap((each) => [each.amDesignator, each.pmDesignator]).map((name) => name.toLowerCase())
  );
  for (const name of ['z', 'gmt', '時', '分', '秒']) known.add(name);
  return (text.match(/\p{L}+/gu) ?? []).some((word) => !known.has(word.toLowerCase()));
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
  return isExistingDay(year, month, day);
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

/**
 * Whether a text is numbers with date or time marks between them that .NET reads: not a single number, and with each
 * number in the range its mark allows.
 */
function isNumbersAndMarks(text: string): boolean {
  if (!/^[\d\s/.:年月日時分秒-]+$/.test(text) || !/\d/.test(text)) return false;
  const count = (text.match(/\d+/g) ?? []).length;
  if (!/[年月日時分秒]/.test(text) && count < 2) return false;
  if (!/[:年月日時分秒]/.test(text) && count > 3) return false;
  // A time before a date, which .NET does not read.
  if (/[:時].*[/年]/.test(text)) return false;
  // A whole date written with `年`, `月`, and `日` is read only for a day that exists.
  const written = /^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/u.exec(text);
  if (written && !isExistingDay(Number(written[1]), Number(written[2]), Number(written[3]))) return false;
  const monthDay = /^(\d{1,2})\s*[/.-]\s*(\d{1,2})(?!\d|\s*[/.-]\s*\d)/.exec(text);
  // A month and day without a year, which .NET reads only alone.
  if (monthDay && (text !== monthDay[0] || !isMonth(Number(monthDay[1])) || !isDayNumber(Number(monthDay[2]))))
    return false;
  return isInMarkRanges(text);
}

/** Whether every number of a text is in the range of the date or time mark after it, as .NET checks them. */
function isInMarkRanges(text: string): boolean {
  const numbersBefore = (pattern: RegExp): number[] => [...text.matchAll(pattern)].map((match) => Number(match[1]));
  const colonTimes = text.match(/\d+(?:\s*:\s*\d+)+/g) ?? [];
  return (
    numbersBefore(/(\d+)\s*時/g).every((hour) => hour < 24) &&
    numbersBefore(/(\d+)\s*[分秒]/g).every((value) => value < 60) &&
    numbersBefore(/(\d+)\s*月/g).every(isMonth) &&
    numbersBefore(/(\d+)\s*日/g).every(isDayNumber) &&
    numbersBefore(/年\s*(\d+)(?!\s*(?:\d|月))/g).every(isDayNumber) &&
    colonTimes.every((time) => {
      const [hour, ...rest] = time.split(':').map(Number);
      return rest.length <= 2 && hour < 24 && rest.every((value) => value < 60);
    })
  );
}

function isDayNumber(day: number): boolean {
  return day >= 1 && day <= 31;
}

/** Whether a year-first numeric date names a day that exists. */
function isExistingDay(year: number, month: number, day: number): boolean {
  return isMonth(month) && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

interface TimeParts {
  bare: string;
  designator?: { at: 'before' | 'after'; isPm: boolean };
}

/** A text after a date of numbers and time marks, apart from an AM/PM designator before or after it in any case. */
function timeParts(text: string, culture: Culture): TimeParts | undefined {
  for (const each of [culture, INVARIANT])
    for (const [designator, isPm] of [
      [each.amDesignator, false],
      [each.pmDesignator, true],
    ] as const) {
      if (!designator) continue;
      const [lower, wanted] = [text.toLowerCase(), designator.toLowerCase()];
      const bare = lower.startsWith(wanted)
        ? text.slice(designator.length)
        : lower.endsWith(wanted)
          ? text.slice(0, -designator.length)
          : undefined;
      if (bare !== undefined && /^[\d\s:.時分秒]+$/.test(bare.trim()))
        return { bare: bare.trim(), designator: { at: lower.startsWith(wanted) ? 'before' : 'after', isPm } };
    }
  return /^[\d\s:.時分秒]+$/.test(text) ? { bare: text } : undefined;
}

/**
 * Whether a time after a date is one .NET reads: numbers and time marks in range, with an hour of at most 12 beside an
 * AM designator, or an hour alone followed by a designator, as `1 PM`.
 */
function isTimeInRange({ bare, designator }: TimeParts): boolean {
  const hourAlone = /^\d{1,2}$/.test(bare);
  if (!/[:時]/.test(bare) && !(hourAlone && designator?.at === 'after')) return false;
  // A point only begins the seconds' fraction, as `10:20:30.5`, not `10.20` or `10:20.5`, or stands in a number before
  // `分` or `秒`, as `10時20分30.5秒`, which .NET reads.
  if (
    bare.includes('.') &&
    !/^\d{1,2}:\d{1,2}:\d{1,2}\.\d+$/u.test(bare) &&
    bare.replaceAll(/\d\.\d+\s*[分秒]/gu, '').includes('.')
  )
    return false;
  const hour = Number(/^\d+/.exec(bare)?.[0]);
  if (hour > (designator?.isPm === false ? 12 : 23)) return false;
  return isInMarkRanges(bare);
}

/**
 * Whether a text has a name as .NET's tokenizer reads one: a whole word, not part of a longer one, as `日` in `今日` is
 * not the day name.
 */
function containsName(text: string, name: string): boolean {
  // A name that starts with a digit, as ja-JP's `3月`, is not the end of a longer number, as in `13月`.
  if (/^\d/.test(name)) return new RegExp(`(?<!\\d)${escapeRegExp(name)}`).test(text);
  return new RegExp(`(?<!\\p{L})${escapeRegExp(name)}(?!\\p{L})`, 'u').test(text);
}

/** A culture's time of day after a date, as `parseDateParts` reads it: ` H:mm:ss`, or empty for none. */
function timeOfDay(text: string, culture: Culture): string | undefined {
  // .NET reads a comma beside a time as a space, as `3/5/2024, 10:00`, but not one between digits, a fraction's.
  const spaced = text.replaceAll(/(?<!\d),|,(?!\d)/g, ' ').trim();
  if (spaced === '') return '';
  const { text: rest, isPm } = withoutDesignator(spaced, culture);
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
  const styles = (argument('styles') as number | undefined) ?? 0;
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
