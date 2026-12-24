import type { TypeName } from '../ast';
import { SqlRuntimeError } from '../errors';
import { dateType, decimalType, floatType, integerType, type SqlType, textType, timestampType } from '../types';
import { isNumber, type SqlDecimal, type SqlValue, textOf } from '../values';
import { formatDate, formatDateTime, readDateTime } from './dates';
import { mysqlText, numberPrefixOfText, rejectDateText, withScale } from './values';

const INTEGER_BITS: Readonly<Record<string, number>> = {
  TINYINT: 8,
  SMALLINT: 16,
  MEDIUMINT: 24,
  INT: 32,
  INTEGER: 32,
  BIGINT: 64,
};

const UNSIGNED_RANGE = 2n ** 64n;

type TypeOf = (name: string, args: readonly number[]) => SqlType | undefined;

/** MySQL's column types by name. */
const MYSQL_TYPES: Readonly<Record<string, TypeOf>> = {
  // MySQL's BOOLEAN is TINYINT(1), which stores truth values as 1 and 0.
  ...namesOf(['BOOLEAN', 'BOOL'], (name) => rangedInteger(name, -128n, 128n)),
  // MySQL's DECIMAL without a precision is DECIMAL(10, 0).
  ...namesOf(['DECIMAL', 'NUMERIC', 'DEC'], (name, [precision = 10, scale = 0]) =>
    scaledDecimal(name, precision, scale)
  ),
  // FLOAT(M, D) and DOUBLE(M, D) round each stored value to D digits, which is not modelled.
  ...namesOf(['FLOAT', 'DOUBLE', 'DOUBLE PRECISION', 'REAL'], (name, args) =>
    args.length > 1 ? undefined : readingTruthValues(floatType(name))
  ),
  ...namesOf(['CHAR', 'CHARACTER', 'NCHAR'], (name, [length = 1]) => charType(name, length)),
  // VARCHAR needs a length in MySQL.
  ...namesOf(['VARCHAR', 'CHARACTER VARYING', 'NVARCHAR'], (name, [length]) =>
    length === undefined ? undefined : mysqlTextType(name, length)
  ),
  ...namesOf(['TEXT', 'TINYTEXT', 'MEDIUMTEXT', 'LONGTEXT'], (name) => mysqlTextType(name, undefined)),
  DATE: (name) => mysqlDateType(name),
  DATETIME: (name) => datetimeType(name),
  TIMESTAMP: (name) => timestampRangeType(name),
};

function namesOf(names: readonly string[], typeOf: TypeOf): Record<string, TypeOf> {
  return Object.fromEntries(names.map((name) => [name, typeOf]));
}

/**
 * The types that `CAST` converts to, which convert text by its leading number and give NULL for text that is no date,
 * where a column rejects them.
 */
export function mysqlCastType(type: TypeName): SqlType | undefined {
  if (['SIGNED', 'SIGNED INTEGER', 'SIGNED INT'].includes(type.name)) return castToInteger(type.name, false);
  if (['UNSIGNED', 'UNSIGNED INTEGER', 'UNSIGNED INT'].includes(type.name)) return castToInteger(type.name, true);
  if (type.name === 'CHAR' || type.name === 'NCHAR') return castToText(type.name, type.arguments[0]);
  const column = mysqlColumnType(type);
  switch (column?.kind) {
    case 'decimal':
    case 'float': {
      return {
        ...column,
        coerce: (value) => column.coerce(typeof value === 'string' ? numberPrefixOfText(value) : value),
      };
    }
    case 'date':
    case 'timestamp': {
      return {
        ...column,
        // oxlint-disable-next-line unicorn/no-null -- SQL NULL is represented as null.
        coerce: (value) => (readDateTime(value) ? column.coerce(value) : null),
      };
    }
    default: {
      return column;
    }
  }
}

/** MySQL's column types. */
export function mysqlColumnType(type: TypeName | undefined): SqlType | undefined {
  if (!type) return undefined;
  const bits = INTEGER_BITS[type.name];
  if (bits !== undefined) return rangedInteger(type.name, -(2n ** BigInt(bits - 1)), 2n ** BigInt(bits - 1));
  const unsignedBits = INTEGER_BITS[type.name.replace(/ UNSIGNED$/, '')];
  if (unsignedBits !== undefined && type.name.endsWith(' UNSIGNED')) {
    return rangedInteger(type.name, 0n, 2n ** BigInt(unsignedBits));
  }
  return MYSQL_TYPES[type.name]?.(type.name, type.arguments);
}

/**
 * `CAST(x AS CHAR[(n)])`: text of any length without `n`, and otherwise the first `n` characters, keeping trailing
 * spaces that a CHAR column would drop.
 */
function castToText(name: string, length: number | undefined): SqlType {
  return {
    name,
    kind: 'text',
    coerce: (value) => {
      const text = mysqlText(value);
      return length === undefined ? text : [...text].slice(0, length).join('');
    },
  };
}

/** An integer type whose values lie from `minimum` up to but not including `limit`. */
function rangedInteger(name: string, minimum: bigint, limit: bigint): SqlType {
  const base = readingTruthValues(integerType(name));
  return {
    ...base,
    coerce: (value) => {
      const integer = base.coerce(value);
      if (typeof integer === 'bigint' && (integer < minimum || integer >= limit)) {
        throw new SqlRuntimeError(`${textOf(value)} は ${name} の範囲を超えています。`);
      }
      return integer;
    },
  };
}

/**
 * `CAST(x AS SIGNED)` and `CAST(x AS UNSIGNED)`, which read the number that text starts with and round a number to an
 * integer. UNSIGNED wraps a negative integer around 2^64, as MySQL's unsigned 64-bit integers do.
 */
function castToInteger(name: string, unsigned: boolean): SqlType {
  const integer = integerType(name);
  const signed = (value: Exclude<SqlValue, null>): SqlValue => {
    if (typeof value === 'boolean') return BigInt(value);
    if (isNumber(value)) return integer.coerce(value);
    // Text converts by its leading integer, so that '1.9' gives 1.
    rejectDateText(value as string);
    const match = /^\s*[+-]?\d+/.exec(value as string);
    return match ? BigInt(match[0].trim()) : integer.coerce(numberPrefixOfText(value as string));
  };
  return {
    name,
    kind: 'integer',
    coerce: (value) => {
      const result = signed(value);
      return unsigned && typeof result === 'bigint' && result < 0n ? result + UNSIGNED_RANGE : result;
    },
  };
}

function scaledDecimal(name: string, precision: number, scale: number): SqlType {
  const decimal = readingTruthValues(decimalType(name, precision, scale));
  return { ...decimal, coerce: (value) => withScale(decimal.coerce(value) as SqlDecimal, scale) };
}

/** A numeric type that stores a truth value as the integer 1 or 0, as MySQL does. */
function readingTruthValues(type: SqlType): SqlType {
  return { ...type, coerce: (value) => type.coerce(typeof value === 'boolean' ? BigInt(value) : value) };
}

/** MySQL's CHAR, whose values lose their trailing spaces, as MySQL removes them when reading a CHAR. */
function charType(name: string, length: number): SqlType {
  const text = mysqlTextType(name, length);
  return { ...text, coerce: (value) => (text.coerce(value) as string).replace(/ +$/, '') };
}

/** Text of at most `length` characters, which converts numbers and truth values as MySQL does. */
function mysqlTextType(name: string, length: number | undefined): SqlType {
  const text = textType(name, length, false);
  return { ...text, coerce: (value) => text.coerce(mysqlText(value)) };
}

/** MySQL's DATE, which reads the dates and times that MySQL reads (`2024/03/01`) and keeps a time's date. */
function mysqlDateType(name: string): SqlType {
  const date = dateType(name);
  return {
    ...date,
    coerce: (value) => {
      const dateTime = readDateTime(value);
      return dateTime ? formatDate(dateTime.date) : date.coerce(value);
    },
  };
}

/** The first and last moments that MySQL's TIMESTAMP holds, in UTC, the time zone of the runtime. */
const TIMESTAMP_RANGE = ['1970-01-01 00:00:01', '2038-01-19 03:14:07'] as const;

/** MySQL's TIMESTAMP: a DATETIME that holds only the moments a 32-bit count of seconds since 1970 reaches. */
function timestampRangeType(name: string): SqlType {
  const datetime = datetimeType(name);
  return {
    ...datetime,
    coerce: (value) => {
      const text = datetime.coerce(value) as string;
      if (text < TIMESTAMP_RANGE[0] || text > TIMESTAMP_RANGE[1]) {
        throw new SqlRuntimeError(`「${text}」 は ${name} の範囲を超えています。`);
      }
      return text;
    },
  };
}

/** MySQL's DATETIME, which reads the dates and times that MySQL reads and shows a date without a time as midnight. */
function datetimeType(name: string): SqlType {
  const timestamp = timestampType(name);
  return {
    ...timestamp,
    coerce: (value) => {
      const dateTime = readDateTime(value);
      return dateTime ? formatDateTime(dateTime.date) : timestamp.coerce(value);
    },
  };
}
