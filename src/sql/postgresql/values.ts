import { SqlRuntimeError } from '../errors';
import type { FunctionContext, ScalarFunction } from '../functions';
import type { SqlType } from '../types';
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

/**
 * A whole number from an argument, rejecting other numbers as PostgreSQL finds no function that takes them for an
 * `integer` parameter.
 */
export function integerOf(value: Exclude<SqlValue, null>): number {
  const number = numberOf(value);
  if (typeof number !== 'bigint') throw new SqlRuntimeError('整数を渡す引数に整数でない数を渡しています。');
  return Number(number);
}

/** The characters of text as PostgreSQL counts them in a UTF-8 database: one per code point. */
export function codePoints(text: string): string[] {
  // oxlint-disable-next-line typescript/no-misused-spread -- PostgreSQL counts code points, not grapheme clusters.
  return [...text];
}

/** PostgreSQL's `rint`: rounds half to even, as `round(double precision)` and casts of floats to integers do. */
export function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  if (value - floor !== 0.5) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}

/** A scalar function whose result is null when any argument is null, as PostgreSQL's strict functions are. */
export function strict(
  minArguments: number,
  maxArguments: number,
  call: (
    args: Exclude<SqlValue, null>[],
    context: FunctionContext,
    kinds: Parameters<ScalarFunction['call']>[2]
  ) => SqlValue,
  resultKind?: SqlType['kind']
): ScalarFunction {
  return {
    kind: 'scalar',
    minArguments,
    maxArguments,
    resultKind,
    call: (args, context, kinds) => {
      const values = args.map((arg) => arg());
      // oxlint-disable-next-line unicorn/no-null -- SQL NULL is represented as null.
      return values.every((value) => value !== null) ? call(values as Exclude<SqlValue, null>[], context, kinds) : null;
    },
  };
}
