import { unsupported } from '../errors';
import { type ArithmeticOperator, SqlDecimal, type SqlNumber, type SqlValue, textOf } from '../values';

/** The digits that MySQL's `div_precision_increment` adds to the scale of a dividend: `1 / 3` is `0.3333`. */
const DIVISION_SCALE_INCREMENT = 4;

/** MySQL stores the digits after a decimal's point in words of nine. */
const DIGITS_PER_WORD = 9;

/**
 * The scale (digits after the point) of DECIMAL values, which MySQL keeps (`3.70` stays `3.70` in text) but
 * {@link SqlDecimal} drops. Columns, literals, arithmetic and aggregates record it; a decimal without one shows its own
 * digits.
 */
const scales = new WeakMap<SqlDecimal, number>();

const ESCAPES: Readonly<Record<string, string>> = {
  '0': '\0',
  b: '\b',
  n: '\n',
  r: '\r',
  t: '\t',
  Z: '\u001A',
  // MySQL keeps the backslash of `\%` and `\_`, so that a pattern of LIKE still escapes them.
  '%': String.raw`\%`,
  _: String.raw`\_`,
};

/** The text of a value as MySQL converts it to a string: truth values are 1 and 0, and decimals keep their scale. */
export function mysqlText(value: Exclude<SqlValue, null>): string {
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (value instanceof SqlDecimal) return value.toFixed(scaleOf(value));
  if (typeof value === 'number') return String(value);
  return textOf(value);
}

/** MySQL keeps the scale of decimals through arithmetic: the larger scale for `+` and `-`, and their sum for `*`. */
export function arithmeticResult(
  operator: ArithmeticOperator,
  left: SqlNumber,
  right: SqlNumber,
  result: SqlNumber
): SqlNumber {
  if (!(result instanceof SqlDecimal) || operator === '/') return result;
  const [leftScale, rightScale] = [left, right].map((value) => (value instanceof SqlDecimal ? scaleOf(value) : 0));
  return withScale(result, operator === '*' ? leftScale + rightScale : Math.max(leftScale, rightScale));
}

/**
 * MySQL's quotient of exact numbers, which shows four more digits after the point than the dividend (`1 / 3` is
 * `0.3333`) but keeps the whole words of digits that MySQL's `do_div_mod` (`strings/decimal.cc`) computes, so that
 * `1 / 3 * 3` is `1.0000` and `1 / 3 = 0.3333` does not hold.
 */
export function mysqlQuotient(dividend: SqlDecimal, divisor: SqlDecimal): SqlDecimal {
  const [dividendScale, divisorScale] = [scaleOf(dividend), scaleOf(divisor)];
  const [dividendDigits, divisorDigits] = [wholeWords(dividendScale), wholeWords(divisorScale)];
  const increment = Math.max(
    0,
    DIVISION_SCALE_INCREMENT - (dividendDigits - dividendScale) - (divisorDigits - divisorScale)
  );
  const digits = wholeWords(dividendDigits + divisorDigits + increment);
  return withScale(
    dividend.dividedBy(divisor).toDecimalPlaces(digits, SqlDecimal.ROUND_DOWN),
    dividendScale + DIVISION_SCALE_INCREMENT
  );
}

function wholeWords(digits: number): number {
  return Math.ceil(digits / DIGITS_PER_WORD) * DIGITS_PER_WORD;
}

/** A decimal rounded to the scale it shows, as MySQL sends it in a result. */
export function shownDecimal(value: SqlDecimal): SqlDecimal {
  const scale = scaleOf(value);
  return value.decimalPlaces() > scale ? withScale(value.toDecimalPlaces(scale), scale) : value;
}

export function scaleOf(value: SqlDecimal): number {
  return scales.get(value) ?? value.decimalPlaces();
}

/** Reads a numeric literal, keeping the scale of a decimal one (`1.50` has scale 2). */
export function mysqlNumericLiteral(text: string): SqlNumber {
  if (/^\d+$/.test(text)) return BigInt(text);
  if (/e/i.test(text)) return Number(text);
  return withScale(new SqlDecimal(text), text.split('.')[1]?.length ?? 0);
}

export function withScale(value: SqlDecimal, scale: number): SqlDecimal {
  scales.set(value, scale);
  return value;
}

/** A date, or a date and time, as the dialect writes them. */
export const DATE_TEXT = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}):(\d{2}))?$/;

/**
 * The number that text starts with, as MySQL converts text to a number (`'12abc'` is 12, and `'abc'` is 0). Text
 * written as a date is rejected: MySQL reads a date value as its digits (20230501) but date text as its year (2023),
 * and a date whose type the runtime does not know cannot be told from such text.
 */
export function numberPrefixOfText(text: string): SqlNumber {
  rejectDateText(text);
  const match = /^\s*([+-]?(?:\d+\.?\d*|\.\d+))(e[+-]?\d+)?/i.exec(text);
  if (!match) return 0n;
  if (match[2]) return Number(match[0]);
  return /^[+-]?\d+$/.test(match[1]) ? BigInt(match[1]) : new SqlDecimal(match[1]);
}

/** The text of a MySQL string literal, quoted with `'` or `"`, whose backslashes escape the next character. */
export function mysqlStringText(literal: string): string {
  const quote = literal[0];
  const body = literal.slice(1, -1);
  return body.replaceAll(new RegExp(String.raw`\\([\s\S])|${quote}${quote}`, 'g'), (_whole, escaped?: string) =>
    escaped === undefined ? quote : (ESCAPES[escaped] ?? escaped)
  );
}

/** Rejects text written as a date where a number is needed; see {@link numberPrefixOfText}. */
export function rejectDateText(text: string): void {
  if (DATE_TEXT.test(text.trim())) throw unsupported('日付を数として読むこと');
}
