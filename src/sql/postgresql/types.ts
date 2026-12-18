import type { TypeName } from '../ast';
import { SqlRuntimeError, unsupported } from '../errors';
import { booleanType, decimalType, floatType, type SqlType, standardColumnType } from '../types';
import { isNumber, SqlDecimal, type SqlValue, toDecimal } from '../values';
import { INTERVAL_KIND, intervalText, parseDate, parseInterval, parseTimestamp } from './dates';
import { codePoints, postgresqlText } from './values';

const INTEGER_BITS: Readonly<Record<string, number>> = {
  SMALLINT: 16,
  INT2: 16,
  SMALLSERIAL: 16,
  INTEGER: 32,
  INT: 32,
  INT4: 32,
  SERIAL: 32,
  BIGINT: 64,
  INT8: 64,
  BIGSERIAL: 64,
};

/** The types that number rows: `SERIAL` is an integer whose default takes the next number of its own sequence. */
export const SERIAL_TYPES: ReadonlySet<string> = new Set(['SMALLSERIAL', 'SERIAL', 'BIGSERIAL']);

/** The types PostgreSQL refuses a modifier on, as in `TEXT(3)`. */
const UNMODIFIABLE_TYPES: ReadonlySet<string> = new Set([
  'TEXT',
  'BOOL',
  'BOOLEAN',
  'FLOAT4',
  'FLOAT8',
  'REAL',
  'DOUBLE PRECISION',
  'DATE',
]);

/** A column's type in PostgreSQL, or `undefined` for one this runtime does not model. */
// code-gauge-allow functionNcss -- One case per type name that PostgreSQL accepts.
export function postgresqlColumnType(type: TypeName | undefined): SqlType | undefined {
  if (!type || (UNMODIFIABLE_TYPES.has(type.name) && type.arguments.length > 0)) return undefined;
  const bits = INTEGER_BITS[type.name];
  if (bits !== undefined) return type.arguments.length === 0 ? integerType(type.name, bits) : undefined;
  const [first] = type.arguments;
  switch (type.name) {
    case 'TEXT': {
      return textType(type.name, undefined, false, 'store');
    }
    case 'CHAR':
    case 'CHARACTER':
    case 'VARCHAR':
    case 'CHARACTER VARYING': {
      return characterType(type, 'store');
    }
    case 'BOOL': {
      return booleanType(type.name);
    }
    case 'FLOAT4':
    case 'FLOAT8': {
      return floatType(type.name);
    }
    case 'FLOAT': {
      return first !== undefined && (first < 1 || first > 53) ? undefined : floatType(type.name);
    }
    case 'DATE': {
      return dateTimeType(type.name, 'date', parseDate);
    }
    case 'TIMESTAMP':
    case 'TIMESTAMP WITHOUT TIME ZONE': {
      return type.arguments.length === 0 ? dateTimeType(type.name, 'timestamp', parseTimestamp) : undefined;
    }
    case 'INTERVAL': {
      return type.arguments.length === 0 ? intervalType(type.name) : undefined;
    }
    case 'DECIMAL':
    case 'NUMERIC':
    case 'DEC': {
      return numericType(type);
    }
    case 'BOOLEAN':
    case 'REAL':
    case 'DOUBLE PRECISION': {
      return standardColumnType(type);
    }
    default: {
      return undefined;
    }
  }
}

/** The type that `CAST` converts to, which truncates text that is too long and converts truth values and integers. */
export function postgresqlCastType(type: TypeName): SqlType | undefined {
  const column = postgresqlColumnType(type);
  if (!column) return undefined;
  if (column.kind === 'text') return type.name === 'TEXT' ? column : characterType(type, 'cast');
  if (column.kind === 'integer') {
    return { ...column, coerce: (value) => column.coerce(typeof value === 'boolean' ? BigInt(value) : value) };
  }
  if (column.kind === 'boolean') {
    return { ...column, coerce: (value) => column.coerce(typeof value === 'bigint' ? value !== 0n : value) };
  }
  return column;
}

function integerType(name: string, bits: number): SqlType {
  const limit = 2n ** BigInt(bits - 1);
  return {
    name,
    kind: 'integer',
    coerce: (value) => {
      let integer: bigint;
      if (typeof value === 'bigint') integer = value;
      else if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw outOfRange(name);
        integer = BigInt(roundHalfEven(value));
      } else if (isNumber(value))
        integer = BigInt(toDecimal(value).toDecimalPlaces(0, SqlDecimal.ROUND_HALF_UP).toFixed(0));
      else if (typeof value === 'string') integer = integerFromText(value, name);
      else throw invalidInput(value, name);
      if (integer < -limit || integer >= limit) throw outOfRange(name);
      return integer;
    },
  };
}

/** Reads text as PostgreSQL's integer input does: a whole number with an optional sign and surrounding spaces. */
export function integerFromText(text: string, type: string): bigint {
  if (!/^\s*[+-]?\d+\s*$/.test(text)) throw invalidInput(text, type);
  return BigInt(text.trim());
}

function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  if (value - floor !== 0.5) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}

function numericType(type: TypeName): SqlType | undefined {
  const [precision, scale = 0] = type.arguments;
  if (precision !== undefined && (precision < 1 || precision > 1000 || scale < 0 || scale > precision))
    return undefined;
  const standard = precision === undefined ? decimalType(type.name) : decimalType(type.name, precision, scale);
  return {
    ...standard,
    coerce: (value) => {
      if (typeof value === 'boolean') throw invalidInput(value, type.name);
      return standard.coerce(value);
    },
  };
}

/** `CHAR(n)` or `VARCHAR(n)`, where a bare `CHAR` holds one character and a bare `VARCHAR` any number. */
function characterType(type: TypeName, use: 'store' | 'cast'): SqlType {
  const fixed = type.name === 'CHAR' || type.name === 'CHARACTER';
  return textType(type.name, type.arguments[0] ?? (fixed ? 1 : undefined), fixed, use);
}

/**
 * Text of at most `length` characters. Storing text that is too long is an error unless only spaces are cut, as the
 * standard says; `CAST` cuts it silently. A `CHAR` value that would end in spaces, padded or not, is refused: PostgreSQL
 * ignores those spaces in comparisons, `LENGTH` and casts to text, which the shared runtime cannot tell from text.
 */
function textType(name: string, length: number | undefined, fixed: boolean, use: 'store' | 'cast'): SqlType {
  const typeText = length === undefined ? name : `${name}(${length})`;
  return {
    name: typeText,
    kind: 'text',
    coerce: (value) => {
      const characters = codePoints(postgresqlText(value));
      if (length === undefined) return characters.join('');
      if (characters.length > length) {
        if (use === 'store' && characters.slice(length).some((character) => character !== ' ')) {
          throw new SqlRuntimeError(`「${characters.join('')}」は ${typeText} に入りきりません。`);
        }
        return characters.slice(0, length).join('');
      }
      if (fixed && (characters.length < length || characters.at(-1) === ' ')) {
        throw unsupported(`${typeText} で末尾が空白になる値`);
      }
      return characters.join('');
    },
  };
}

function dateTimeType(name: string, kind: 'date' | 'timestamp', parse: (text: string) => string | undefined): SqlType {
  return {
    name,
    kind,
    coerce: (value) => {
      const parsed = typeof value === 'string' ? parse(value) : undefined;
      if (parsed === undefined) throw invalidInput(value, name);
      return parsed;
    },
  };
}

function intervalType(name: string): SqlType {
  return {
    name,
    kind: INTERVAL_KIND,
    coerce: (value) => {
      if (typeof value === 'string' && /\.\d{7}/.test(value)) throw unsupported('マイクロ秒より細かい秒');
      const parsed = typeof value === 'string' ? parseInterval(value) : undefined;
      if (!parsed) throw invalidInput(value, name);
      return intervalText(parsed);
    },
  };
}

function invalidInput(value: Exclude<SqlValue, null>, type: string): SqlRuntimeError {
  return new SqlRuntimeError(`「${postgresqlText(value)}」は ${type} の値にできません。`);
}

function outOfRange(type: string): SqlRuntimeError {
  return new SqlRuntimeError(`${type} の範囲を超えています。`);
}
