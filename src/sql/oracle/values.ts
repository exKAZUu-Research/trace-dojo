// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { SqlRuntimeError } from '../errors';
import { isNumber, numberFromText, SqlDecimal, type SqlNumber, type SqlValue, toDecimal } from '../values';

/** Decimals with room for the digits that Oracle rounds away, so that a quotient is rounded once. */
const WideDecimal = SqlDecimal.clone({ precision: 60 });

/** The most characters Oracle uses for a number converted to text before it switches to scientific notation. */
const NUMBER_TEXT_WIDTH = 40;

/**
 * The text Oracle converts a value to, as `||` and the text functions do: numbers without a leading zero (`.5`) or
 * trailing zeros, dates in the session's `YYYY-MM-DD HH24:MI:SS` form, and booleans as `TRUE` and `FALSE`.
 */
export function oracleText(value: Exclude<SqlValue, null>): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return numberText(value);
}

function numberText(value: SqlNumber): string {
  if (typeof value === 'bigint') {
    const text = value.toString();
    return text.replace(/^-/, '').length <= NUMBER_TEXT_WIDTH ? text : scientific(toDecimal(value));
  }
  const decimal = toDecimal(value);
  if (decimal.isZero()) return '0';
  // `toString` writes every digit without an exponent in SqlDecimal's range; `toFixed` without places would too, but
  // the linter's fix adds `0`, which rounds to an integer.
  const plain = decimal.toString().replace(/^(-?)0\./, '$1.');
  return plain.length <= NUMBER_TEXT_WIDTH ? plain : scientific(decimal);
}

/** `1.2345E+41`, with as many digits as fit in {@link NUMBER_TEXT_WIDTH} characters. */
function scientific(value: SqlDecimal): string {
  const exponent = value.e;
  const exponentText = `E${exponent < 0 ? '-' : '+'}${String(Math.abs(exponent)).padStart(2, '0')}`;
  const digits = NUMBER_TEXT_WIDTH - exponentText.length - (value.isNegative() ? 3 : 2);
  const mantissa = value.dividedBy(new SqlDecimal(10).pow(exponent)).toSignificantDigits(digits);
  return `${mantissa.toString()}${exponentText}`;
}

/** Oracle treats `''` as null, so a text result that is empty is null. */
export function nullIfEmpty(value: SqlValue): SqlValue {
  return value === '' ? null : value;
}

/** Converts a value to a number as Oracle's implicit conversion does, rejecting text that is no number. */
export function oracleNumber(value: Exclude<SqlValue, null>): SqlNumber {
  if (isNumber(value)) return value;
  if (typeof value === 'string') {
    try {
      return numberFromText(value);
    } catch {
      throw new SqlRuntimeError(`「${value}」は数ではありません。`);
    }
  }
  throw new SqlRuntimeError('真偽値は数として使えません。');
}

/** The number of bytes that text takes in UTF-8, which Oracle's `VARCHAR2(n)` counts by default. */
export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * Rounds a decimal as Oracle's NUMBER stores it: 20 base-100 digits aligned on the decimal point, which hold 40
 * significant decimal digits, or 39 when the first base-100 digit is below 10 (`3.33…` keeps 38 digits after the point,
 * and `15.15…` keeps 38 too).
 */
export function oracleDecimal(value: SqlDecimal): SqlDecimal {
  if (value.isZero() || !value.isFinite()) return value;
  const digits = value.e % 2 === 0 ? 39 : 40;
  return value.toSignificantDigits(digits, SqlDecimal.ROUND_HALF_UP);
}

/** The quotient of exact numbers as Oracle's NUMBER holds it. */
export function oracleQuotient(dividend: SqlDecimal, divisor: SqlDecimal): SqlDecimal {
  return oracleDecimal(new SqlDecimal(new WideDecimal(dividend).dividedBy(divisor).toString()));
}
