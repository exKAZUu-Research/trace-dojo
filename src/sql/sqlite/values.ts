import { type SqlNumber, type SqlValue, toFloat } from '../values';

/** The text of a value as SQLite converts it: reals with up to 15 significant digits and always a decimal point. */
export function sqliteText(value: Exclude<SqlValue, null>): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'bigint') return value.toString();
  return realText(toFloat(value));
}

function realText(value: number): string {
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return value.toFixed(1);
  const text = Number(value.toPrecision(15)).toString();
  if (!text.includes('e')) return text;
  const [mantissa = '', exponent = ''] = text.split('e');
  return `${mantissa.includes('.') ? mantissa : `${mantissa}.0`}e${exponent.startsWith('-') ? exponent : `+${exponent}`}`;
}

/**
 * The number that text reads as when it is all a number, as SQLite's numeric affinity converts it: an integer when it
 * has neither a fraction nor an exponent and fits 64 bits, and a real otherwise. `undefined` for other text.
 */
export function numberOfText(text: string): SqlNumber | undefined {
  const trimmed = text.trim();
  if (/^[+-]?\d+$/.test(trimmed)) return integerOrReal(trimmed);
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(trimmed)) return Number(trimmed);
  return undefined;
}

/** The number that the longest numeric prefix of text reads as, `0` when there is none, as SQLite casts text to a number. */
export function numberPrefixOfText(text: string): SqlNumber {
  const match = /^\s*([+-]?)(\d*)(\.\d*)?(e[+-]?\d+)?/i.exec(text);
  const [, sign = '', integer = '', fraction = '', exponent = ''] = match ?? [];
  if (integer === '' && fraction.length <= 1) return 0n;
  if (fraction === '' && exponent === '') return integerOrReal(sign + integer);
  return Number(`${sign}${integer || '0'}${fraction}${exponent}`);
}

function integerOrReal(text: string): SqlNumber {
  const integer = BigInt(text);
  return integer >= -(2n ** 63n) && integer < 2n ** 63n ? integer : Number(text);
}

/** A real that holds an integer of 64 bits becomes that integer, as SQLite stores it in a numeric column. */
export function integralReal(value: number): SqlNumber {
  return Number.isInteger(value) && Math.abs(value) < 2 ** 63 ? BigInt(value) : value;
}

/** The type that SQLite's `typeof` names. */
export function storageClass(value: SqlValue): 'null' | 'integer' | 'real' | 'text' {
  if (value === null) return 'null';
  if (typeof value === 'string') return 'text';
  if (typeof value === 'bigint' || typeof value === 'boolean') return 'integer';
  return 'real';
}
