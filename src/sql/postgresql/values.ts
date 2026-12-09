import { SqlRuntimeError } from '../errors';
import { isNumber, numberFromText, type SqlNumber, type SqlValue } from '../values';

/** The text PostgreSQL's output functions give a value, which `||`, `CONCAT` and casts to text show. */
export function postgresqlText(value: Exclude<SqlValue, null>): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number') return floatText(value);
  // `toString` writes every digit: `SqlDecimal` uses no exponent below 40 digits.
  return value.toString();
}

/** A `double precision` as PostgreSQL writes it: the shortest exact digits, with an exponent past 15 digits. */
export function floatText(value: number): string {
  if (Number.isNaN(value)) return 'NaN';
  if (!Number.isFinite(value)) return value > 0 ? 'Infinity' : '-Infinity';
  if (value === 0) return Object.is(value, -0) ? '-0' : '0';
  const exponent = Math.floor(Math.log10(Math.abs(value)));
  if (exponent < -4 || exponent >= 15) {
    const [mantissa = '', power = '0'] = value.toExponential().split('e');
    const sign = power.startsWith('-') ? '-' : '+';
    return `${mantissa}e${sign}${power.replace(/^[+-]/, '').padStart(2, '0')}`;
  }
  return String(value);
}

/** A number from an argument, where text is read as PostgreSQL reads a quoted literal of no fixed type. */
export function numberOf(value: Exclude<SqlValue, null>): SqlNumber {
  if (isNumber(value)) return value;
  if (typeof value === 'string') return numberFromText(value);
  throw new SqlRuntimeError('数でない値を数として使っています。');
}

/** A whole number from an argument, rejecting a fraction as PostgreSQL rejects it for an `integer` parameter. */
export function integerOf(value: Exclude<SqlValue, null>): number {
  const number = numberOf(value);
  if (typeof number === 'bigint') return Number(number);
  const rounded = typeof number === 'number' ? Math.round(number) : Number(number.toDecimalPlaces(0).toFixed(0));
  return rounded;
}

/** The characters of text as PostgreSQL counts them in a UTF-8 database: one per code point. */
export function codePoints(text: string): string[] {
  // oxlint-disable-next-line typescript/no-misused-spread -- PostgreSQL counts code points, not grapheme clusters.
  return [...text];
}
