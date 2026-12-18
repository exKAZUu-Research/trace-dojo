import type { TypeName } from '../ast';
import type { SqlType } from '../types';
import { type SqlValue, toFloat } from '../values';
import { integralReal, numberOfText, sqliteText } from './values';

export type Affinity = 'integer' | 'real' | 'numeric' | 'text' | 'blob';

/**
 * A column's type in SQLite, which accepts any type name and only decides the column's affinity: what values it converts
 * when they convert without loss. A value that does not convert is stored as it is.
 */
export function sqliteColumnType(type: TypeName | undefined): SqlType | undefined {
  const name = type ? `${type.name}${type.arguments.length > 0 ? `(${type.arguments.join(', ')})` : ''}` : '';
  const affinity = affinityOf(type?.name ?? '');
  return {
    name,
    kind: kindOf(type?.name ?? '', affinity),
    coerce: (value) => withAffinity(affinity, value),
  };
}

/** The kind of a type, where dates and times, which SQLite stores as text or numbers, keep their kind for arithmetic. */
function kindOf(name: string, affinity: Affinity): SqlType['kind'] {
  if (name === 'DATE') return 'date';
  if (name === 'DATETIME' || name === 'TIMESTAMP') return 'timestamp';
  if (affinity === 'numeric') return 'decimal';
  return affinity === 'integer' ? 'integer' : affinity === 'real' ? 'float' : affinity === 'text' ? 'text' : 'any';
}

/** The rules of SQLite's "Determination Of Column Affinity", in order. */
export function affinityOf(name: string): Affinity {
  if (name.includes('INT')) return 'integer';
  if (/CHAR|CLOB|TEXT/.test(name)) return 'text';
  if (name === '' || name.includes('BLOB')) return 'blob';
  if (/REAL|FLOA|DOUB/.test(name)) return 'real';
  return 'numeric';
}

/** A value converted to an affinity as storing it into a column converts it. */
export function withAffinity(affinity: Affinity, value: Exclude<SqlValue, null>): SqlValue {
  const plain = typeof value === 'boolean' ? (value ? 1n : 0n) : value;
  switch (affinity) {
    case 'text': {
      return sqliteText(plain);
    }
    case 'blob': {
      return plain;
    }
    case 'real': {
      const number = typeof plain === 'string' ? numberOfText(plain) : plain;
      return number === undefined ? plain : toFloat(number);
    }
    case 'integer':
    case 'numeric': {
      const number = typeof plain === 'string' ? numberOfText(plain) : plain;
      if (number === undefined) return plain;
      return typeof number === 'bigint' ? number : integralReal(toFloat(number));
    }
  }
}
