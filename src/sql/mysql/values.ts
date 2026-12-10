import { type ArithmeticOperator, SqlDecimal, type SqlNumber, type SqlValue, textOf } from '../values';

/** The digits that MySQL's `div_precision_increment` adds to the scale of a dividend: `1 / 3` is `0.3333`. */
export const DIVISION_SCALE_INCREMENT = 4;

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

/** The number that text starts with, as MySQL converts text to a number (`'12abc'` is 12, and `'abc'` is 0). */
export function numberPrefixOfText(text: string): SqlNumber {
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
