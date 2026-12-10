// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import type { SqlSemantics } from '../dialect';
import { SqlRuntimeError } from '../errors';
import { isNumber, numberFromText, type SqlNumber, type SqlValue, toDecimal } from '../values';

type TextReading = Pick<SqlSemantics, 'textToNumber' | 'truthValuesAreNumbers'>;

/**
 * The truth of a condition's value: `null` for unknown. Numbers count as true unless zero, as some databases allow, and
 * so does text in dialects that read it as a number.
 */
export function truthOf(value: SqlValue, semantics: TextReading): boolean | null {
  if (value === null || typeof value === 'boolean') return value;
  if (isNumber(value)) return !toDecimal(value).isZero();
  if (semantics.textToNumber) return !toDecimal(semantics.textToNumber(value)).isZero();
  throw new SqlRuntimeError('条件に文字列は使えません。条件には比較などの真偽値の式を書いてください。');
}

export function and(left: boolean | null, right: () => boolean | null): boolean | null {
  if (left === false) return false;
  const other = right();
  if (other === false) return false;
  return left === null || other === null ? null : true;
}

export function or(left: boolean | null, right: () => boolean | null): boolean | null {
  if (left === true) return true;
  const other = right();
  if (other === true) return true;
  return left === null || other === null ? null : false;
}

/** Converts an operand of arithmetic to a number, reading text, and truth values where the dialect says so, as one. */
export function numberOperand(value: Exclude<SqlValue, null>, semantics: TextReading): SqlNumber {
  if (isNumber(value)) return value;
  if (typeof value === 'string') return (semantics.textToNumber ?? numberFromText)(value);
  if (semantics.truthValuesAreNumbers) return BigInt(value);
  throw new SqlRuntimeError('真偽値で計算はできません。');
}
