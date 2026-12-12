import { isNumber, type SqlNumber, type SqlValue, toFloat } from '../values';

/** The text of a value as SQLite converts it: reals with up to 15 significant digits and always a decimal point. */
export function sqliteText(value: Exclude<SqlValue, null>): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'bigint') return value.toString();
  return realText(toFloat(value));
}

/**
 * A real as SQLite writes it: the 15 significant digits that read back as the same value, or 17 when 15 do not; an
 * exponent below -4 or from 17 up in exponent form (`1.0e+20`); `.0` on what has no fraction; and `Inf` for an infinity.
 */
function realText(value: number): string {
  if (!Number.isFinite(value)) return Number.isNaN(value) ? 'NaN' : value < 0 ? '-Inf' : 'Inf';
  const precision = Number(value.toPrecision(15)) === value ? 15 : 17;
  const [mantissa = '', exponentText = ''] = Math.abs(value)
    .toExponential(precision - 1)
    .split('e');
  const digits = mantissa.replace('.', '').replace(/0+$/, '') || '0';
  const exponent = Number(exponentText);
  const sign = value < 0 ? '-' : '';
  if (exponent < -4 || exponent >= 17) return `${sign}${exponentForm(digits, exponent)}`;
  const integerDigits = exponent < 0 ? '0' : digits.slice(0, exponent + 1).padEnd(exponent + 1, '0');
  const fraction = exponent < 0 ? '0'.repeat(-exponent - 1) + digits : digits.slice(exponent + 1);
  return `${sign}${integerDigits}.${fraction || '0'}`;
}

function exponentForm(digits: string, exponent: number): string {
  const power = `${exponent < 0 ? '-' : '+'}${String(Math.abs(exponent)).padStart(2, '0')}`;
  return `${digits[0]}.${digits.slice(1) || '0'}e${power}`;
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

/** A number from a value, reading text as SQLite casts it to a number (its numeric prefix, or `0`). */
export function numberOf(value: Exclude<SqlValue, null>): SqlNumber {
  if (isNumber(value)) return value;
  if (typeof value === 'boolean') return value ? 1n : 0n;
  return numberPrefixOfText(value);
}

/** The number that the longest numeric prefix of text reads as, `0` when there is none, as SQLite casts text to a number. */
export function numberPrefixOfText(text: string): SqlNumber {
  const match = /^\s*([+-]?)(\d*)(\.\d*)?(e[+-]?\d+)?/i.exec(text);
  const [, sign = '', integer = '', fraction = '', exponent = ''] = match ?? [];
  if (integer === '' && fraction.length <= 1) return 0n;
  if (fraction === '' && exponent === '') return integerOrReal(sign + integer);
  return Number(`${sign}${integer || '0'}${fraction}${exponent}`);
}

const MIN_INTEGER = -(2n ** 63n);
const MAX_INTEGER = 2n ** 63n - 1n;

/** A value as SQLite converts it to an integer: text by the integer it starts with, and reals truncated; within 64 bits. */
export function sqliteInteger(value: Exclude<SqlValue, null>): bigint {
  if (typeof value === 'string') {
    const digits = /^\s*([+-]?\d+)/.exec(value)?.[1];
    return digits === undefined ? 0n : clamped(BigInt(digits));
  }
  if (typeof value === 'boolean') return value ? 1n : 0n;
  if (typeof value === 'bigint') return value;
  const real = toFloat(value);
  if (Number.isNaN(real)) return 0n;
  return Number.isFinite(real) ? clamped(BigInt(Math.trunc(real))) : real < 0 ? MIN_INTEGER : MAX_INTEGER;
}

function clamped(integer: bigint): bigint {
  return integer < MIN_INTEGER ? MIN_INTEGER : integer > MAX_INTEGER ? MAX_INTEGER : integer;
}

function integerOrReal(text: string): SqlNumber {
  const integer = BigInt(text);
  return integer >= MIN_INTEGER && integer <= MAX_INTEGER ? integer : Number(text);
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
