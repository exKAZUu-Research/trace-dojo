import type { TypeName } from './ast';
import { SqlRuntimeError } from './errors';
import {
  booleanFromText,
  checkTextLength,
  finiteFloat,
  isNumber,
  numberFromText,
  SqlDecimal,
  type SqlNumber,
  type SqlValue,
  textOf,
  toDecimal,
  toFloat,
} from './values';

/** An operand that is not null, with the kind of type the query fixes for it, if any. */
export interface TypedOperand {
  value: Exclude<SqlValue, null>;
  kind: SqlType['kind'] | undefined;
}

/** A column's or `CAST`'s type: what it is called and how a value becomes one of its values. */
export interface SqlType {
  /** The type as the source wrote it, for messages. */
  name: string;
  kind: 'integer' | 'decimal' | 'float' | 'text' | 'boolean' | 'date' | 'timestamp' | 'any';
  /** Converts a value that is not null to the type, throwing a {@link SqlRuntimeError} when it does not fit. */
  coerce: (value: Exclude<SqlValue, null>) => SqlValue;
}

/** The types of the SQL standard that all four databases accept. */
// code-gauge-allow functionNcss -- One case per standard type name.
export function standardColumnType(type: TypeName | undefined): SqlType | undefined {
  if (!type) return undefined;
  const [first = 0, second = 0] = type.arguments;
  switch (type.name) {
    case 'INTEGER':
    case 'INT':
    case 'SMALLINT':
    case 'BIGINT': {
      return integerType(type.name);
    }
    case 'DECIMAL':
    case 'NUMERIC':
    case 'DEC': {
      return type.arguments.length === 0 ? decimalType(type.name) : decimalType(type.name, first, second);
    }
    case 'REAL':
    case 'FLOAT':
    case 'DOUBLE':
    case 'DOUBLE PRECISION': {
      return floatType(type.name);
    }
    case 'CHAR':
    case 'CHARACTER':
    case 'NCHAR': {
      return textType(type.name, type.arguments.length === 0 ? 1 : first, true);
    }
    case 'VARCHAR':
    case 'CHARACTER VARYING':
    case 'CHAR VARYING':
    case 'NVARCHAR': {
      return textType(type.name, type.arguments.length === 0 ? undefined : first, false);
    }
    case 'BOOLEAN': {
      return booleanType(type.name);
    }
    case 'DATE': {
      return dateType(type.name);
    }
    case 'TIMESTAMP': {
      return timestampType(type.name);
    }
    default: {
      return undefined;
    }
  }
}

export function integerType(name: string): SqlType {
  return {
    name,
    kind: 'integer',
    coerce: (value) => {
      const number = numberOf(value, name);
      if (typeof number === 'bigint') return number;
      // Exact and approximate numbers round half away from zero when stored in an integer column.
      const rounded = toDecimal(number).toDecimalPlaces(0, SqlDecimal.ROUND_HALF_UP);
      if (!rounded.isFinite()) throw cannotStore(value, name);
      return BigInt(rounded.toFixed(0));
    },
  };
}

export function decimalType(name: string, precision?: number, scale = 0): SqlType {
  return {
    name,
    kind: 'decimal',
    coerce: (value) => {
      const number = numberOf(value, name);
      if (typeof number === 'number' && !Number.isFinite(number)) throw cannotStore(value, name);
      let decimal = toDecimal(number);
      if (precision !== undefined) {
        decimal = roundToScale(decimal, scale);
        if (decimal.abs().gte(new SqlDecimal(10).pow(precision - scale))) throw cannotStore(value, name);
      }
      return decimal;
    },
  };
}

/**
 * More digits than any value of the runtime has on either side of the point, so that rounding to more leaves the value
 * as it is and rounding to fewer gives 0, without overflowing decimal.js.
 */
const MAX_SCALE = 1000;

/** Rounds half away from zero to `scale` digits after the point; a negative scale rounds to tens, hundreds, and so on. */
export function roundToScale(value: SqlDecimal, requestedScale: number): SqlDecimal {
  const scale = Math.min(Math.max(requestedScale, -MAX_SCALE), MAX_SCALE);
  if (scale >= 0) return value.toDecimalPlaces(scale, SqlDecimal.ROUND_HALF_UP);
  const unit = new SqlDecimal(10).pow(-scale);
  return value.dividedBy(unit).toDecimalPlaces(0, SqlDecimal.ROUND_HALF_UP).times(unit);
}

export function floatType(name: string): SqlType {
  return { name, kind: 'float', coerce: (value) => finiteFloat(toFloat(numberOf(value, name))) };
}

export function textType(name: string, length: number | undefined, fixed: boolean): SqlType {
  return {
    name,
    kind: 'text',
    coerce: (value) => {
      const text = textOf(value);
      const characters = [...text];
      if (length === undefined || characters.length === length) return text;
      if (characters.length < length) {
        if (!fixed) return text;
        const padded = text.length + length - characters.length;
        checkTextLength(padded);
        return text.padEnd(padded);
      }
      // The standard drops trailing spaces that do not fit, and rejects any other character that does not.
      if (characters.slice(length).every((character) => character === ' ')) return characters.slice(0, length).join('');
      throw new SqlRuntimeError(`「${text}」は ${name}(${length}) に入りきりません。`);
    },
  };
}

export function booleanType(name: string): SqlType {
  return {
    name,
    kind: 'boolean',
    coerce: (value) => {
      if (typeof value === 'boolean') return value;
      if (typeof value === 'string') return booleanFromText(value);
      throw cannotStore(value, name);
    },
  };
}

export function dateType(name: string): SqlType {
  return {
    name,
    kind: 'date',
    coerce: (value) => {
      if (typeof value !== 'string') throw cannotStore(value, name);
      const match = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})\s*$/.exec(value);
      if (!match || !isValidDate(Number(match[1]), Number(match[2]), Number(match[3]))) throw cannotStore(value, name);
      return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
    },
  };
}

export function timestampType(name: string): SqlType {
  return {
    name,
    kind: 'timestamp',
    coerce: (value) => {
      if (typeof value !== 'string') throw cannotStore(value, name);
      const match = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(\.\d+)?)?)?\s*$/.exec(value);
      if (!match || !isValidDate(Number(match[1]), Number(match[2]), Number(match[3]))) throw cannotStore(value, name);
      const [, year, month, day, hour = '0', minute = '00', second = '00', fraction = ''] = match;
      if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) throw cannotStore(value, name);
      return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')} ${hour.padStart(2, '0')}:${minute}:${second}${fraction}`;
    },
  };
}

function isValidDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function numberOf(value: Exclude<SqlValue, null>, type: string): SqlNumber {
  if (isNumber(value)) return value;
  if (typeof value === 'string') {
    try {
      return numberFromText(value);
    } catch {
      throw cannotStore(value, type);
    }
  }
  throw cannotStore(value, type);
}

function cannotStore(value: Exclude<SqlValue, null>, type: string): SqlRuntimeError {
  return new SqlRuntimeError(
    `${typeof value === 'string' ? `「${value}」` : textOf(value)} は ${type} の値にできません。`
  );
}
