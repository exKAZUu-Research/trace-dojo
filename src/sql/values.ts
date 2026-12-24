import { Decimal } from 'decimal.js';

import { ExecutionLimitError, LIMITS } from '../interpreter/limits';
import { SqlRuntimeError } from './errors';

/**
 * A value in a cell or an expression: `bigint` for exact integers, {@link SqlDecimal} for exact numbers with a fractional
 * part, `number` for approximate (floating-point) numbers, and `string` for text, dates, and times.
 */
export type SqlValue = null | boolean | string | bigint | number | SqlDecimal;

/** Exact decimal arithmetic, which keeps `0.1 + 0.2` equal to `0.3` as SQL's exact numeric types do. */
export const SqlDecimal = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -40,
  toExpPos: 40,
});
export type SqlDecimal = Decimal;

export type SqlNumber = bigint | number | SqlDecimal;

export function isNumber(value: SqlValue): value is SqlNumber {
  return typeof value === 'bigint' || typeof value === 'number' || value instanceof SqlDecimal;
}

/** The result of a comparison: negative, zero, or positive, or `null` when either side is null. */
export type Comparison = number | null;

export function toDecimal(value: SqlNumber): SqlDecimal {
  return value instanceof SqlDecimal ? value : new SqlDecimal(typeof value === 'bigint' ? value.toString() : value);
}

export function toFloat(value: SqlNumber): number {
  return typeof value === 'number' ? value : Number(typeof value === 'bigint' ? value : value.toNumber());
}

/** Rejects a float that overflowed, as the databases do, so that no infinity or NaN that follows from it is a value. */
export function finiteFloat(value: number): number {
  if (!Number.isFinite(value)) throw new SqlRuntimeError('数値が大きすぎて扱えません。');
  return value;
}

/**
 * Reads a numeric literal the way SQL types it: an integer, an exact decimal, or (with an exponent) an approximate
 * number; `undefined` for a form the runtime does not read, such as Oracle's `1.5f`, or a float too large for a double.
 */
export function parseNumericLiteral(text: string): SqlNumber | undefined {
  if (/^\d+$/.test(text)) return BigInt(text);
  if (/^(\d+\.?\d*|\.\d+)$/.test(text)) return new SqlDecimal(text);
  if (!/^(\d+\.?\d*|\.\d+)e[+-]?\d+$/i.test(text)) return undefined;
  const float = Number(text);
  return Number.isFinite(float) ? float : undefined;
}

/** Converts text to a number for arithmetic and comparison with numbers, rejecting text that is no number. */
export function numberFromText(text: string): SqlNumber {
  const trimmed = text.trim();
  if (/^[+-]?\d+$/.test(trimmed)) return BigInt(trimmed);
  if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(trimmed)) return new SqlDecimal(trimmed);
  if (/^[+-]?(\d+\.?\d*|\.\d+)e[+-]?\d+$/i.test(trimmed)) return finiteFloat(Number(trimmed));
  throw new SqlRuntimeError(`「${text}」を数に変換できません。`);
}

export function compareNumbers(left: SqlNumber, right: SqlNumber): number {
  if (typeof left === 'bigint' && typeof right === 'bigint') return left < right ? -1 : left > right ? 1 : 0;
  if (typeof left === 'number' || typeof right === 'number') {
    const a = toFloat(left);
    const b = toFloat(right);
    return a < b ? -1 : a > b ? 1 : 0;
  }
  return toDecimal(left).comparedTo(toDecimal(right));
}

export function negate(value: SqlNumber): SqlNumber {
  if (typeof value === 'bigint') return -value;
  if (typeof value === 'number') return -value;
  return value.negated();
}

export type ArithmeticOperator = '+' | '-' | '*' | '/' | '%';

/**
 * Exact operands give an exact result and an approximate operand an approximate one. `integerDivision` decides what
 * dividing two integers gives, and `quotient` how exact numbers divide, which dialects disagree on.
 */
// code-gauge-allow functionCognitiveComplexity -- Floats, integers and decimals each need their own operations, which keeps the three switches alike.
// code-gauge-allow functionNcss -- Floats, integers and decimals each need their own operations, which keeps the three switches alike.
// code-gauge-allow duplicateLines -- Floats, integers and decimals each need their own operations, which keeps the three switches alike.
export function arithmetic(
  operator: ArithmeticOperator,
  left: SqlNumber,
  right: SqlNumber,
  integerDivision: 'truncate' | 'exact',
  quotient: (dividend: SqlDecimal, divisor: SqlDecimal) => SqlDecimal = exactQuotient
): SqlNumber {
  if (typeof left === 'number' || typeof right === 'number') {
    const a = toFloat(left);
    const b = toFloat(right);
    if ((operator === '/' || operator === '%') && b === 0) throw divisionByZero();
    switch (operator) {
      case '+': {
        return finiteFloat(a + b);
      }
      case '-': {
        return finiteFloat(a - b);
      }
      case '*': {
        return finiteFloat(a * b);
      }
      case '/': {
        return finiteFloat(a / b);
      }
      case '%': {
        return finiteFloat(a % b);
      }
    }
  }
  if (typeof left === 'bigint' && typeof right === 'bigint') {
    if ((operator === '/' || operator === '%') && right === 0n) throw divisionByZero();
    switch (operator) {
      case '+': {
        return left + right;
      }
      case '-': {
        return left - right;
      }
      case '*': {
        return left * right;
      }
      case '/': {
        return integerDivision === 'truncate' ? left / right : quotient(toDecimal(left), toDecimal(right));
      }
      case '%': {
        return left % right;
      }
    }
  }
  const a = toDecimal(left);
  const b = toDecimal(right);
  if ((operator === '/' || operator === '%') && b.isZero()) throw divisionByZero();
  switch (operator) {
    case '+': {
      return a.plus(b);
    }
    case '-': {
      return a.minus(b);
    }
    case '*': {
      return a.times(b);
    }
    case '/': {
      return quotient(a, b);
    }
    case '%': {
      // SQL's remainder keeps the sign of the dividend, as truncating division does.
      return a.minus(a.dividedBy(b).truncated().times(b));
    }
  }
}

/** The quotient of exact numbers to 20 significant digits, without trailing zeros. */
export function exactQuotient(left: SqlDecimal, right: SqlDecimal): SqlDecimal {
  return left.dividedBy(right).toSignificantDigits(20);
}

function divisionByZero(): SqlRuntimeError {
  return new SqlRuntimeError('0 で割ることはできません。');
}

/** How a dialect orders text, and values of different types. */
export interface ValueOrder {
  compareText: (left: string, right: string) => number;
  compareMixed: (left: Exclude<SqlValue, null>, right: Exclude<SqlValue, null>) => number | undefined;
}

/** Whether two values are the same for `DISTINCT`, `GROUP BY`, `UNION`, and unique keys, where nulls are alike. */
export function sameValue(left: SqlValue, right: SqlValue, order: ValueOrder): boolean {
  if (left === null || right === null) return left === right;
  return compareNonNull(left, right, order) === 0;
}

/**
 * Compares two values that are not null. Values of different types go to the dialect's `compareMixed` first; by default,
 * text beside a number converts to a number.
 */
// code-gauge-allow functionCognitiveComplexity -- One case per pair of value types that SQL compares.
export function compareNonNull(
  left: Exclude<SqlValue, null>,
  right: Exclude<SqlValue, null>,
  order: ValueOrder
): number {
  if (isNumber(left) && isNumber(right)) return compareNumbers(left, right);
  if (typeof left === 'string' && typeof right === 'string') return order.compareText(left, right);
  if (typeof left === 'boolean' && typeof right === 'boolean') return Number(left) - Number(right);
  const mixed = order.compareMixed(left, right);
  if (mixed !== undefined) return mixed;
  if (isNumber(left) && typeof right === 'string') return compareNumbers(left, numberFromText(right));
  if (typeof left === 'string' && isNumber(right)) return compareNumbers(numberFromText(left), right);
  if (typeof left === 'boolean' && isNumber(right)) return compareNumbers(BigInt(left), right);
  if (isNumber(left) && typeof right === 'boolean') return compareNumbers(left, BigInt(right));
  if (typeof left === 'boolean' && typeof right === 'string') return Number(left) - Number(booleanFromText(right));
  if (typeof left === 'string' && typeof right === 'boolean') return Number(booleanFromText(left)) - Number(right);
  throw new SqlRuntimeError('比べられない値どうしを比べています。');
}

export function booleanFromText(text: string): boolean {
  const word = text.trim().toLowerCase();
  if (['true', 't', 'yes', 'y', 'on', '1'].includes(word)) return true;
  if (['false', 'f', 'no', 'n', 'off', '0'].includes(word)) return false;
  throw new SqlRuntimeError(`「${text}」を真偽値に変換できません。`);
}

/** A key that is equal for values {@link sameValue} treats as the same, for hashing rows when text compares exactly. */
export function valueKey(value: SqlValue): string {
  if (value === null) return 'n';
  if (typeof value === 'string') return `s${value}`;
  if (typeof value === 'boolean') return value ? 'b1' : 'b0';
  // Numbers of different types that are equal share a key, as comparison converts them.
  if (typeof value === 'number') return Number.isFinite(value) ? `d${new SqlDecimal(value).toString()}` : `f${value}`;
  return `d${toDecimal(value).toString()}`;
}

/** Stops a run whose text outgrows {@link LIMITS.maxStringLength}, before the host runs out of memory. */
export function boundedText<T extends SqlValue>(value: T): T {
  if (typeof value === 'string') checkTextLength(value.length);
  return value;
}

export function checkTextLength(length: number): void {
  if (length > LIMITS.maxStringLength) throw new ExecutionLimitError('storage');
}

/** The text of a value as SQL converts it to a string. */
export function textOf(value: Exclude<SqlValue, null>): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number') return formatFloat(value);
  // `toFixed` needs no argument to write every digit, but the linter's fix adds `0`, which rounds to an integer.
  return value.toString();
}

function formatFloat(value: number): string {
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return value.toFixed(1);
  return String(value);
}
