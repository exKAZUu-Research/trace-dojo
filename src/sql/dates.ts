import { SqlRuntimeError, unsupported } from './errors';
import { dateType, type SqlType, type TypedOperand } from './types';
import type { SqlValue } from './values';

/** What `left + right` or `left - right` gives when an operand is a date or a timestamp. */
export type DateArithmetic = (operator: '+' | '-', left: TypedOperand, right: TypedOperand) => SqlValue;

export function isDateKind(kind: SqlType['kind'] | undefined): kind is 'date' | 'timestamp' {
  return kind === 'date' || kind === 'timestamp';
}

/**
 * Date arithmetic as PostgreSQL and Oracle compute it for `DATE`: a date minus a date, or minus text that reads as a
 * date, is the number of days between them, and a date plus or minus an integer is the date that many days away.
 */
export const standardDateArithmetic: DateArithmetic = (operator, left, right) => {
  if (operator === '-') {
    const leftDay = dayOfDate(left);
    const rightDay = dayOfDate(right);
    if (leftDay !== undefined && rightDay !== undefined) return BigInt(leftDay - rightDay);
  }
  if (left.kind === 'date' && typeof right.value === 'bigint') {
    return dateOfDay(dayNumber(left.value) + (operator === '-' ? -1 : 1) * Number(right.value));
  }
  if (operator === '+' && right.kind === 'date' && typeof left.value === 'bigint') {
    return dateOfDay(dayNumber(right.value) + Number(left.value));
  }
  throw unsupported('この日付・日時の計算');
};

const MILLISECONDS_PER_DAY = 86_400_000;
/** The days since 1970-01-01 of the first and last dates that the four databases' DATE holds, years 1 to 9999. */
const FIRST_DAY = Date.parse('0001-01-01') / MILLISECONDS_PER_DAY;
const LAST_DAY = Date.parse('9999-12-31') / MILLISECONDS_PER_DAY;
const DATE_TYPE = dateType('DATE');

/** The day of a date, or of text of no fixed type that reads as one, as PostgreSQL reads a quoted literal beside a date. */
function dayOfDate(operand: TypedOperand): number | undefined {
  if (operand.kind === 'date') return dayNumber(operand.value);
  if (operand.kind !== undefined || typeof operand.value !== 'string') return undefined;
  let date: SqlValue;
  try {
    date = DATE_TYPE.coerce(operand.value);
  } catch {
    return undefined;
  }
  return date === null ? undefined : dayNumber(date);
}

/** The days since 1970-01-01 of a date in `YYYY-MM-DD` form. */
function dayNumber(value: Exclude<SqlValue, null>): number {
  const match = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : undefined;
  if (!match) throw unsupported('この日付・日時の計算');
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / MILLISECONDS_PER_DAY;
}

function dateOfDay(day: number): string {
  if (!(day >= FIRST_DAY && day <= LAST_DAY)) throw new SqlRuntimeError('日付が範囲の外です。');
  return new Date(day * MILLISECONDS_PER_DAY).toISOString().slice(0, 10);
}
