// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { unsupported } from '../errors';
import type { SqlValue } from '../values';
import { numberPrefixOfText, sqliteInteger, sqliteText } from './values';

/**
 * SQLite's `printf` (also called `format`) for the specifications that learners use: the conversions `%d %i %f %s %%`,
 * the flags `-`, `0`, `+` and `,`, and a width and a precision written in digits. Any other specification is rejected.
 */
export function sqlitePrintf(format: string, args: readonly SqlValue[]): string {
  let next = 0;
  return format.replaceAll(/%([^a-zA-Z%]*)([a-zA-Z%]?)/g, (match, specification: string, conversion: string) => {
    // `%%`, and a `%` that ends the format, are written as they are.
    if (match === '%%' || match === '%') return '%';
    const parts = /^([-+0,]*)(\d*)(?:\.(\d*))?$/.exec(specification);
    const [, flags = '', widthText = '', precisionText] = parts ?? [];
    // SQLite zero-pads `%-05d` but left-justifies `%-07.1f`.
    if (!parts || !CONVERSIONS.has(conversion) || (flags.includes('-') && flags.includes('0'))) {
      throw unsupported(`printf の書式「${match}」`);
    }
    const precision = precisionText === undefined ? undefined : Number(precisionText || 0);
    return padded(convert(conversion, flags, precision, args[next++] ?? null), conversion, flags, Number(widthText));
  });
}

const CONVERSIONS: ReadonlySet<string> = new Set(['d', 'i', 'f', 's']);

/**
 * Pads a converted value to a width counted in UTF-8 bytes, as SQLite counts it: on the right with `-`, and with zeros
 * after the sign for a number with `0`.
 */
function padded(body: string, conversion: string, flags: string, width: number): string {
  const padding = Math.max(width - new TextEncoder().encode(body).length, 0);
  if (flags.includes('-')) return body + ' '.repeat(padding);
  if (!flags.includes('0') || conversion === 's') return ' '.repeat(padding) + body;
  const sign = /^[+-]/.test(body) ? body[0] : '';
  return sign + '0'.repeat(padding) + body.slice(sign.length);
}

function convert(conversion: string, flags: string, precision: number | undefined, value: SqlValue): string {
  if (conversion === 's') return value === null ? '' : cutText(sqliteText(value), precision);
  if (conversion === 'f') return withSign(flags, realOf(value), realConversion(flags, precision, realOf(value)));
  return integerConversion(flags, precision, integerOf(value));
}

/** Text cut to a precision in UTF-8 bytes, as SQLite counts it. */
function cutText(text: string, precision: number | undefined): string {
  if (precision === undefined) return text;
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

function realConversion(flags: string, precision: number | undefined, real: number): string {
  if (!Number.isFinite(real)) return Number.isNaN(real) ? 'NaN' : real < 0 ? '-Inf' : 'Inf';
  if (precision !== undefined && precision > 100) throw unsupported('printf の「%f」で 100 桁を超える精度');
  const places = precision ?? 6;
  const fixed = real.toFixed(places);
  const text = /e|[1-9]\d{16}/.test(fixed.replace('.', '')) ? sixteenDigitText(real, places) : fixed;
  return flags.includes(',') ? text.replace(/\d+/, (digits) => grouped(digits)) : text;
}

/** `real` to `places` decimals, as SQLite writes a value whose digits run past 16 significant ones: zeros after them. */
function sixteenDigitText(real: number, places: number): string {
  const [mantissa = '', exponent = ''] = Math.abs(real).toExponential(15).split('e');
  const significand = BigInt(mantissa.replace('.', ''));
  const shift = places + Number(exponent) - 15;
  const scaled =
    shift >= 0
      ? significand * 10n ** BigInt(shift)
      : (significand + 5n * 10n ** BigInt(-shift - 1)) / 10n ** BigInt(-shift);
  const digits = scaled.toString().padStart(places + 1, '0');
  const integer = digits.slice(0, digits.length - places);
  return `${real < 0 ? '-' : ''}${integer}${places > 0 ? `.${digits.slice(-places)}` : ''}`;
}

/** Adds `+` before a number that is not negative when the flag asks for it. */
function withSign(flags: string, number: number | bigint, text: string): string {
  return number >= 0 && flags.includes('+') ? `+${text}` : text;
}

function integerOf(value: SqlValue): bigint {
  return value === null ? 0n : sqliteInteger(value);
}

function realOf(value: SqlValue): number {
  if (value === null) return 0;
  const number = typeof value === 'string' ? numberPrefixOfText(value) : value;
  return Number(number);
}
