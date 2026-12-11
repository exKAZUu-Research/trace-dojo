// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { unsupported } from '../errors';
import type { SqlValue } from '../values';
import { numberPrefixOfText, sqliteInteger, sqliteText } from './values';

/** SQLite's `printf` (also called `format`) for the conversions that learners use: `%d %i %u %f %e %g %x %o %c %s %q %Q %%`. */
export function sqlitePrintf(format: string, args: readonly SqlValue[]): string {
  let next = 0;
  const take = (): SqlValue => args[next++] ?? null;
  return format.replaceAll(
    /%([-+ 0#,!]*)(\d+|\*)?(?:\.(\d+|\*))?(?:ll?)?([diufeEgGxXocsqQ%])/g,
    (_match, flags: string, widthText: string | undefined, precisionText: string | undefined, conversion: string) => {
      if (conversion === '%') return '%';
      const width = widthText === '*' ? Number(integerOf(take())) : Number(widthText ?? 0);
      const precision =
        precisionText === '*'
          ? Math.abs(Number(integerOf(take())))
          : precisionText === undefined
            ? undefined
            : Number(precisionText);
      return padded(convert(conversion, flags, precision, take()), conversion, flags, width);
    }
  );
}

/** Pads a converted value to the width: on the right with `-` or a negative width, with zeros after the sign with `0`. */
function padded(body: string, conversion: string, flags: string, width: number): string {
  const padding = Math.max(Math.abs(width) - widthOf(body, conversion, flags), 0);
  if (flags.includes('-') || width < 0) return body + ' '.repeat(padding);
  if (!flags.includes('0') || !/[diufeEgGxXo]/.test(conversion)) return ' '.repeat(padding) + body;
  const sign = /^[+ -]/.test(body) ? body[0] : '';
  return sign + '0'.repeat(padding) + body.slice(sign.length);
}

/** The width a converted value takes: UTF-8 bytes for text as SQLite counts them, characters with `!` and for `%c`. */
function widthOf(body: string, conversion: string, flags: string): number {
  return 'sqQ'.includes(conversion) && !flags.includes('!') ? new TextEncoder().encode(body).length : [...body].length;
}

function convert(conversion: string, flags: string, precision: number | undefined, value: SqlValue): string {
  if ('di'.includes(conversion)) return integerConversion(flags, precision, integerOf(value));
  if (conversion === 'u') {
    return integerConversion(flags.replaceAll(/[+ ]/g, ''), precision, BigInt.asUintN(64, integerOf(value)));
  }
  if ('feEgG'.includes(conversion))
    return withSign(flags, realOf(value), realConversion(conversion, flags, precision, realOf(value)));
  if ('xXo'.includes(conversion)) {
    const text = BigInt.asUintN(64, integerOf(value)).toString(conversion === 'o' ? 8 : 16);
    return conversion === 'X' ? text.toUpperCase() : text;
  }
  return textConversion(conversion, flags, precision, value);
}

/** `%s`, `%c`, and the quoting `%q` and `%Q`, whose precision cuts the text before it is quoted. */
function textConversion(conversion: string, flags: string, precision: number | undefined, value: SqlValue): string {
  if (value === null) return conversion === 'q' ? '(NULL)' : conversion === 'Q' ? 'NULL' : '';
  if (conversion === 'c') return [...sqliteText(value)][0] ?? '';
  const text = cutText(sqliteText(value), precision, flags.includes('!'));
  if (conversion === 'q') return text.replaceAll("'", "''");
  if (conversion === 'Q') return `'${text.replaceAll("'", "''")}'`;
  return text;
}

/** Text cut to a precision in UTF-8 bytes, as SQLite counts it, or in characters with the `!` flag. */
function cutText(text: string, precision: number | undefined, characters: boolean): string {
  if (precision === undefined) return text;
  if (characters) return [...text].slice(0, precision).join('');
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= precision) return text;
  // SQLite cuts inside the character and prints broken bytes.
  if (((bytes[precision] ?? 0) & 0xc0) === 0x80) throw unsupported('printf の精度で文字の途中を切ること');
  return new TextDecoder().decode(bytes.subarray(0, precision));
}

function integerConversion(flags: string, precision: number | undefined, integer: bigint): string {
  let digits = (integer < 0n ? -integer : integer).toString();
  if (precision !== undefined) digits = digits.padStart(precision, '0');
  if (flags.includes(',')) digits = grouped(digits);
  return withSign(flags, integer, `${integer < 0n ? '-' : ''}${digits}`);
}

/** Digits with a comma between each group of three, counted from the right. */
function grouped(digits: string): string {
  return digits.replaceAll(/\B(?=(\d{3})+$)/g, ',');
}

function realConversion(conversion: string, flags: string, precision: number | undefined, real: number): string {
  if (!Number.isFinite(real)) return Number.isNaN(real) ? 'NaN' : real < 0 ? '-Inf' : 'Inf';
  // `toFixed` takes at most 100 digits, and `%g`'s fixed form asks for up to 4 more than its precision.
  if (precision !== undefined && precision > 96) throw unsupported(`printf の「%${conversion}」で 96 桁を超える精度`);
  const text =
    conversion === 'f'
      ? real.toFixed(precision ?? 6)
      : conversion === 'g' || conversion === 'G'
        ? generalReal(real, precision, flags.includes('#'))
        : exponentText(real.toExponential(precision ?? 6));
  // The `,` flag groups the integer digits of the fixed form only, as SQLite does.
  const separated = flags.includes(',') && !/e/i.test(text) ? text.replace(/\d+/, (digits) => grouped(digits)) : text;
  return conversion === conversion.toUpperCase() ? separated.toUpperCase() : separated;
}

/**
 * `%g`: the exponent form when the exponent is below -4 or not below the significant digits, the fixed form otherwise,
 * without trailing zeros unless `#` keeps them.
 */
function generalReal(real: number, precision: number | undefined, keepZeros: boolean): string {
  const significant = precision === undefined ? 6 : Math.max(precision, 1);
  const exponential = real.toExponential(significant - 1);
  const exponent = Number(exponential.split('e')[1]);
  const useExponent = exponent < -4 || exponent >= significant;
  const [digits = '', power] = (useExponent ? exponential : real.toFixed(significant - 1 - exponent)).split('e');
  const trimmed = keepZeros || !digits.includes('.') ? digits : digits.replace(/\.?0+$/, '');
  return power === undefined ? trimmed : exponentText(`${trimmed}e${power}`);
}

/** An exponent of at least two digits, as C writes it (`1e+05`). */
function exponentText(text: string): string {
  return text.replace(/e([+-])(\d)$/, 'e$10$2');
}

/** Adds `+` or a space before a number that is not negative, as the flags of those names ask. */
function withSign(flags: string, number: number | bigint, text: string): string {
  if (number < 0) return text;
  if (flags.includes('+')) return `+${text}`;
  return flags.includes(' ') ? ` ${text}` : text;
}

function integerOf(value: SqlValue): bigint {
  return value === null ? 0n : sqliteInteger(value);
}

function realOf(value: SqlValue): number {
  if (value === null) return 0;
  const number = typeof value === 'string' ? numberPrefixOfText(value) : value;
  return Number(number);
}
