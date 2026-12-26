import { type Culture, INVARIANT, providerCulture } from '../cultures';
import type { NativeCall } from '../natives';
import { CsArray, stringText, type Value } from '../values';
import type { ZonedTicks } from './nativesDateParsing';
import {
  badFormat,
  INVARIANT_DATE_FORMATS,
  nowTicks,
  partsOf,
  TICKS_PER_HOUR,
  TICKS_PER_MINUTE,
  ticksFromParts,
  unmatchedQuoteMessage,
} from './nativesTime';
import { fail, failNull, unsupportedCall } from './support';

/** What the specifiers of a format read from a text. */
interface ReadFields {
  year?: number;
  month?: number;
  day?: number;
  dayOfWeek?: number;
  hour?: number;
  minute?: number;
  second?: number;
  fraction?: bigint;
  isPm?: boolean;
  offset?: bigint;
}

const RFC_PATTERN = "ddd, dd MMM yyyy HH':'mm':'ss 'GMT'";
/** The patterns of the standard formats that every culture reads alike. */
const FIXED_PATTERNS = { ...INVARIANT_DATE_FORMATS, r: RFC_PATTERN, R: RFC_PATTERN };

/** Why a text is not a date in a format, as the message of the FormatException. */
class Mismatch extends Error {}

/**
 * The date that `ParseExact` or `TryParseExact` reads from its string by its format, or by the first of its formats
 * that fits, or else the message of the FormatException.
 */
export function exactDate(
  call: NativeCall,
  args: Value[],
  fixedPatterns: Readonly<Record<string, string>> = FIXED_PATTERNS
): ZonedTicks | string {
  const { parameters } = call.method;
  const argument = (...names: string[]): Value =>
    args[parameters.findIndex((parameter) => names.includes(parameter.name))];
  checkStyle(call, argument('style') as number | undefined);
  const isTry = call.method.name.startsWith('Try');
  const [text, given] = args;
  if (text === undefined) return isTry ? '' : failNull('s');
  if (given === undefined) return isTry ? '' : failNullFormat(parameters[1].name);
  const culture = providerCulture(call.frame.runtime, argument('provider'), 'dateTime');
  const formats = given instanceof CsArray ? given.values : [given];
  if (formats.length === 0) return 'No format specifiers were provided.';
  let message = '';
  for (const format of formats) {
    if (format === undefined || stringText(format as string) === '') return invalidFormat('');
    const result = dateInFormat(call, stringText(text as string), stringText(format as string), culture, fixedPatterns);
    if (typeof result !== 'string') return result;
    message = result;
  }
  return formats.length === 1 ? message : notRecognized(stringText(text as string));
}

function checkStyle(call: NativeCall, style = 0): void {
  if (style !== 0) unsupportedCall(call, 'DateTimeStyles の None 以外の指定');
}

function failNullFormat(name: string): never {
  if (name === 'format') failNull(name);
  return fail('System.ArgumentNullException', 'String reference not set to an instance of a String.', name);
}

function dateInFormat(
  call: NativeCall,
  text: string,
  format: string,
  culture: Culture,
  fixedPatterns: Readonly<Record<string, string>>
): ZonedTicks | string {
  call.frame.runtime.spend(Math.ceil((text.length + format.length) / 16));
  const fixed = Object.hasOwn(fixedPatterns, format) ? fixedPatterns[format] : undefined;
  const reader = new ExactReader(text, fixed ?? patternOf(call, format, culture), fixed ? INVARIANT : culture);
  try {
    return dateOfFields(call, text, reader.read());
  } catch (error) {
    if (error instanceof Mismatch) return error.message || notRecognized(text);
    throw error;
  }
}

/** The custom format that a format stands for: a standard one's pattern in a culture, or itself. */
function patternOf(call: NativeCall, format: string, culture: Culture): string {
  if (format.length > 1) return format;
  if (format === 'U') unsupportedCall(call, '書式 U での日付の読み取り');
  const pattern = (culture.datePatterns as Record<string, string | undefined>)[format];
  if (pattern === undefined) throw badFormat();
  return pattern;
}

/** The date of the fields a text gave, with .NET's defaults for the ones it lacks: today, or January and the 1st. */
function dateOfFields(call: NativeCall, text: string, fields: ReadFields): ZonedTicks {
  const { year, month, day, hour = 0, minute = 0, second = 0, fraction = 0n } = fields;
  const isDateless = year === undefined && month === undefined && day === undefined;
  const today = partsOf(nowTicks(call));
  let ticks: bigint;
  try {
    ticks =
      ticksFromParts(
        year ?? today.year,
        month ?? (isDateless ? today.month : 1),
        day ?? (isDateless ? today.day : 1),
        hour,
        minute,
        second
      ) + fraction;
  } catch {
    throw new Mismatch(
      `The DateTime represented by the string '${text}' is not supported in calendar 'System.Globalization.GregorianCalendar'.`
    );
  }
  if (fields.dayOfWeek !== undefined && partsOf(ticks).dayOfWeek !== fields.dayOfWeek)
    throw new Mismatch(
      `String '${text}' was not recognized as a valid DateTime because the day of week was incorrect.`
    );
  return { ticks, offset: fields.offset };
}

/** Reads a text by a custom date format, one run of a specifier or one literal at a time, as .NET's ParseExact does. */
class ExactReader {
  private readonly fields: ReadFields = {};
  private index = 0;
  private position = 0;
  private isTwelveHour = false;

  constructor(
    private readonly text: string,
    private readonly format: string,
    private readonly culture: Culture
  ) {}

  read(): ReadFields {
    while (this.position < this.format.length) {
      const char = this.format[this.position];
      let count = 1;
      if (/[a-zA-Z]/.test(char)) while (this.format[this.position + count] === char) count++;
      this.position += count;
      this.readRun(char, count);
    }
    if (this.index < this.text.length) throw new Mismatch();
    this.applyDesignator();
    return this.fields;
  }

  // code-gauge-allow functionNcss -- One case per custom date format specifier.
  // code-gauge-allow functionCognitiveComplexity -- One case per custom date format specifier.
  private readRun(char: string, count: number): void {
    const { culture } = this;
    switch (char) {
      case 'y': {
        const year = this.digits(count);
        // .NET reads two digits within the century that ends in 2049.
        return this.set('year', count > 2 ? year : year + (year <= 49 ? 2000 : 1900), char);
      }
      case 'M': {
        if (count <= 2) return this.set('month', this.digits(count), char);
        return this.set('month', this.name(count === 3 ? culture.abbreviatedMonthNames : culture.monthNames) + 1, char);
      }
      case 'd': {
        if (count <= 2) return this.set('day', this.digits(count), char);
        return this.set('dayOfWeek', this.name(count === 3 ? culture.abbreviatedDayNames : culture.dayNames), char);
      }
      case 'h':
      case 'H': {
        this.isTwelveHour ||= char === 'h';
        return this.set('hour', this.digits(Math.min(count, 2)), char);
      }
      case 'm': {
        return this.set('minute', this.digits(Math.min(count, 2)), char);
      }
      case 's': {
        return this.set('second', this.digits(Math.min(count, 2)), char);
      }
      case 'f':
      case 'F': {
        return this.readFraction(char, count);
      }
      case 't': {
        return this.readDesignator(count);
      }
      case 'g': {
        this.name([culture.era]);
        return;
      }
      case 'z': {
        return this.set('offset', this.offset(count), char);
      }
      case 'Z': {
        for (let index = 0; index < count; index++) this.literal(char);
        return this.set('offset', 0n, char);
      }
      case 'K': {
        if (this.text[this.index] === 'Z') return this.readRun('Z', 1);
        if (/[+-]/.test(this.text[this.index] ?? '')) this.set('offset', this.offset(3), char);
        return;
      }
      case ':': {
        return this.literal(culture.timeSeparator);
      }
      case '/': {
        return this.literal(culture.dateSeparator);
      }
      default: {
        return this.readLiteral(char, count);
      }
    }
  }

  private readLiteral(char: string, count: number): void {
    const { format } = this;
    if (char === "'" || char === '"') return this.readQuoted(char);
    if (char === '%' || char === '\\') {
      const next = format[this.position];
      if (next === undefined || (char === '%' && next === '%')) throw new Mismatch(invalidFormat(format));
      this.position++;
      if (char === '%') this.readRun(next, 1);
      else this.literal(next);
      return;
    }
    // A point before `F` digits may be left out with them.
    if (char === '.' && this.text[this.index] !== '.' && format[this.position] === 'F') {
      while (format[this.position] === 'F') this.position++;
      return;
    }
    this.literal(char.repeat(count));
  }

  private readQuoted(quote: string): void {
    const end = this.format.indexOf(quote, this.position);
    if (end === -1) throw new Mismatch(unmatchedQuoteMessage(quote));
    this.literal(this.format.slice(this.position, end));
    this.position = end + 1;
  }

  private literal(literal: string): void {
    if (!this.text.startsWith(literal, this.index)) throw new Mismatch();
    this.index += literal.length;
  }

  /** Reads a number of one or two digits for a run of one specifier, and of the run's length for a longer one. */
  private digits(count: number): number {
    return Number(this.match(count === 1 ? /\d{1,2}/y : new RegExp(`\\d{${count}}`, 'y')));
  }

  /** Reads the longest of some names, in any case, and gives its index. */
  private name(names: readonly string[]): number {
    const rest = this.text.slice(this.index).toLowerCase();
    let longest = -1;
    for (const [index, name] of names.entries())
      if (rest.startsWith(name.toLowerCase()) && name.length > (names[longest]?.length ?? 0)) longest = index;
    if (longest === -1) throw new Mismatch();
    this.index += names[longest].length;
    return longest;
  }

  private readFraction(char: string, count: number): void {
    if (count > 7) throw new Mismatch();
    const digits = this.match(new RegExp(`\\d{${char === 'f' ? count : 0},${count}}`, 'y'));
    this.set('fraction', BigInt(digits.padEnd(7, '0')), char);
  }

  private readDesignator(count: number): void {
    const designators = [this.culture.amDesignator, this.culture.pmDesignator];
    if (count > 1) return this.set('isPm', this.name(designators) === 1, 't');
    // .NET reads a designator's first letter only in its own case.
    const index = designators.findIndex((designator) => designator[0] === this.text[this.index]);
    if (index === -1) throw new Mismatch();
    this.index++;
    this.set('isPm', index === 1, 't');
  }

  private offset(count: number): bigint {
    const sign = this.match(/[+-]/y);
    const hours = this.digits(count === 2 ? 2 : 1);
    const minutes = count > 2 ? Number(this.match(/:?[0-5]\d/y).replace(':', '')) : 0;
    const offset = BigInt(hours) * TICKS_PER_HOUR + BigInt(minutes) * TICKS_PER_MINUTE;
    return sign === '-' ? -offset : offset;
  }

  private match(pattern: RegExp): string {
    pattern.lastIndex = this.index;
    const match = pattern.exec(this.text);
    if (!match) throw new Mismatch();
    this.index += match[0].length;
    return match[0];
  }

  private set<Name extends keyof ReadFields>(name: Name, value: ReadFields[Name], char: string): void {
    if (this.fields[name] !== undefined && this.fields[name] !== value)
      throw new Mismatch(`DateTime pattern '${char}' appears more than once with different values.`);
    this.fields[name] = value;
  }

  /** Makes the hour of a 12-hour clock one of 24 hours, in the morning unless the text says otherwise. */
  private applyDesignator(): void {
    const { hour, isPm } = this.fields;
    if (hour === undefined) return;
    if (this.isTwelveHour) {
      if (hour > 12) throw new Mismatch();
      this.fields.hour = (hour % 12) + (isPm ? 12 : 0);
    } else if (isPm !== undefined && isPm !== hour >= 12) throw new Mismatch();
  }
}

function notRecognized(text: string): string {
  return `String '${text}' was not recognized as a valid DateTime.`;
}

function invalidFormat(format: string): string {
  return `Format specifier '${format}' was invalid.`;
}
