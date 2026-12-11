import type { TypeName } from '../ast';
import { SqlRuntimeError } from '../errors';
import { booleanType, floatType, roundToScale, type SqlType } from '../types';
import { isNumber, SqlDecimal, type SqlValue, toDecimal } from '../values';
import { formatDate, formatTimestamp, parseDateText, validDateParts } from './dates';
import { byteLength, oracleNumber, oracleText } from './values';

/** Oracle's `NUMBER` holds at most 38 digits. */
const MAX_PRECISION = 38;

/**
 * Oracle's types. The ANSI names map to Oracle's own: `INTEGER` is `NUMBER(38)`, `DECIMAL(p, s)` is `NUMBER(p, s)`,
 * and `FLOAT`, `REAL` and `DOUBLE PRECISION` are decimal `NUMBER`s too. `BIGINT` and `TEXT` do not exist.
 */
export function oracleColumnType(type: TypeName | undefined): SqlType | undefined {
  return type && TYPES[type.name]?.(type.name, type.arguments);
}

type TypeOf = (name: string, args: readonly number[]) => SqlType | undefined;

const integer: TypeOf = (name, args) => (args.length === 0 ? numberType(name, MAX_PRECISION, 0) : undefined);
const decimal: TypeOf = (name, [precision = MAX_PRECISION, scale = 0]) => numberType(name, precision, scale);
const float: TypeOf = (name) => numberType(name, undefined, undefined);
// Oracle requires the length of a variable-length text type.
const varchar =
  (unit: LengthUnit): TypeOf =>
  (name, [length]) =>
    length === undefined ? undefined : textType(name, length, false, unit);
const char =
  (unit: LengthUnit): TypeOf =>
  (name, [length = 1]) =>
    textType(name, length, true, unit);
const lob: TypeOf = (name) => textType(name, undefined, false, 'byte');

const TYPES: Readonly<Record<string, TypeOf>> = {
  NUMBER: (name, [precision, scale]) => numberType(name, precision, scale),
  INTEGER: integer,
  INT: integer,
  SMALLINT: integer,
  DECIMAL: decimal,
  NUMERIC: decimal,
  DEC: decimal,
  FLOAT: float,
  REAL: float,
  'DOUBLE PRECISION': float,
  BINARY_FLOAT: floatType,
  BINARY_DOUBLE: floatType,
  // A length counts bytes unless `CHAR` follows it, as in `VARCHAR2(10 CHAR)`; the national types count characters.
  ...Object.fromEntries(
    ['VARCHAR2', 'VARCHAR'].flatMap((base) => [
      [base, varchar('byte')],
      [`${base} BYTE`, varchar('byte')],
      [`${base} CHAR`, varchar('character')],
    ])
  ),
  ...Object.fromEntries(
    ['CHAR', 'CHARACTER'].flatMap((base) => [
      [base, char('byte')],
      [`${base} BYTE`, char('byte')],
      [`${base} CHAR`, char('character')],
    ])
  ),
  NVARCHAR2: varchar('character'),
  NCHAR: char('character'),
  CLOB: lob,
  NCLOB: lob,
  BOOLEAN: oracleBooleanType,
  DATE: (name) => dateType(name, false),
  TIMESTAMP: (name) => dateType(name, true),
};

/** `NUMBER(p, s)`: rounds to `s` digits after the point and rejects values with more than `p - s` before it. */
function numberType(name: string, precision: number | undefined, scale: number | undefined): SqlType {
  const integral = precision !== undefined && (scale ?? 0) <= 0;
  return {
    name,
    kind: integral ? 'integer' : 'decimal',
    coerce: (value) => {
      const number = oracleNumber(value);
      if (typeof number === 'number' && !Number.isFinite(number)) throw tooLarge(value, name);
      let decimal = toDecimal(number);
      if (precision !== undefined) {
        decimal = roundToScale(decimal, scale ?? 0);
        if (decimal.abs().gte(new SqlDecimal(10).pow(precision - (scale ?? 0)))) throw tooLarge(value, name);
      } else {
        decimal = decimal.toSignificantDigits(MAX_PRECISION + 2, SqlDecimal.ROUND_HALF_UP);
      }
      return integral ? BigInt(decimal.toFixed(0)) : decimal;
    },
  };
}

function tooLarge(value: Exclude<SqlValue, null>, type: string): SqlRuntimeError {
  return new SqlRuntimeError(`${oracleText(value)} は ${type} の桁に入りきりません。`);
}

type LengthUnit = 'byte' | 'character';

/** Text whose length Oracle counts in bytes or characters, padding `CHAR` with spaces to its length. */
function textType(name: string, length: number | undefined, fixed: boolean, unit: LengthUnit): SqlType {
  const [base, unitWord] = name.split(' ');
  const written = unitWord ? `${base}(${length} ${unitWord})` : `${name}(${length})`;
  return {
    name,
    kind: 'text',
    coerce: (value) => {
      const text = typeof value === 'string' ? value : oracleText(value);
      if (length === undefined) return text;
      const size = unit === 'byte' ? byteLength(text) : [...text].length;
      if (size > length) throw new SqlRuntimeError(`「${text}」は ${written} に入りきりません。`);
      return fixed ? text + ' '.repeat(length - size) : text;
    },
  };
}

/** Oracle's BOOLEAN also takes numbers, where any number but zero is true. */
function oracleBooleanType(name: string): SqlType {
  const base = booleanType(name);
  return { ...base, coerce: (value) => (isNumber(value) ? !toDecimal(value).isZero() : base.coerce(value)) };
}

/** Oracle's DATE holds a time of day; a TIMESTAMP also holds a fraction of a second. */
function dateType(name: string, timestamp: boolean): SqlType {
  return {
    name,
    kind: timestamp ? 'timestamp' : 'date',
    coerce: (value) => {
      const parts = typeof value === 'string' ? parseDateText(value) : undefined;
      if (typeof value !== 'string' || !parts) {
        throw new SqlRuntimeError(
          `${typeof value === 'string' ? `「${value}」` : oracleText(value)} は ${name} の値にできません。`
        );
      }
      const valid = validDateParts(parts, value);
      return timestamp ? formatTimestamp(valid) : formatDate(valid);
    },
  };
}
