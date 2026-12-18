// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { defineDialect, type SqlDialect } from '../dialect';
import { SqlRuntimeError } from '../errors';
import type { SqlType, TypedOperand } from '../types';
import { isNumber, type SqlValue } from '../values';
import { identifierText, postgresqlColumnName } from './columnNames';
import { INTERVAL_KIND, intervalLength, parseDate, parseTimestamp, postgresqlDateArithmetic } from './dates';
import { postgresqlFunctions, scaleOf } from './functions';
import { divideNumeric } from './numeric';
import { postgresqlSyntax } from './syntax';
import { integerFromText, postgresqlCastType, postgresqlColumnType, SERIAL_TYPES } from './types';
import { postgresqlText } from './values';

/**
 * PostgreSQL 18 with the `en_US.utf8` collation of its official image: names fold to lower case, text sorts by the
 * locale, statements outside a transaction commit at once, and the operands of a comparison must have comparable types.
 */
export function postgresqlDialect(): SqlDialect {
  return defineDialect('postgresql', {
    syntax: postgresqlSyntax,
    semantics: {
      identifierName: identifierText,
      expressionColumnName: (expression) => postgresqlColumnName(expression),
      compareText,
      concatenate: (left, right) =>
        left === null || right === null ? null : postgresqlText(left) + postgresqlText(right),
      comparisonOperands,
      dateArithmetic: postgresqlDateArithmetic,
      functions: postgresqlFunctions,
      columnType: postgresqlColumnType,
      castType: postgresqlCastType,
      autoIncrement: (column) =>
        (column.type && SERIAL_TYPES.has(column.type.name)) ||
        column.constraints.some((constraint) => constraint.kind === 'autoIncrement')
          ? { next: 'sequence', numbers: () => false }
          : undefined,
      groupByPosition: true,
      sortsDistinctAggregates: true,
      exactQuotient: (dividend, divisor) => divideNumeric(dividend, divisor, [scaleOf(dividend), scaleOf(divisor)]),
      missingInsertValues: 'default',
      // A unique constraint that is not deferrable is checked as each row changes.
      uniqueCheck: 'row',
      autocommit: true,
    },
  });
}

/**
 * Compares text as the `en_US.utf8` locale sorts it: by letters first, ignoring punctuation and spaces, then lower case
 * before upper case. Texts that the locale finds equal are ordered by their code points, as PostgreSQL breaks the tie
 * for a deterministic collation, so only equal texts compare equal.
 */
const collator = new Intl.Collator('en-US', { ignorePunctuation: true });

function compareText(left: string, right: string): number {
  return collator.compare(left, right) || (left < right ? -1 : left > right ? 1 : 0);
}

const NUMERIC_KINDS: ReadonlySet<SqlType['kind'] | undefined> = new Set(['integer', 'decimal', 'float']);

/**
 * The operands of a comparison, which PostgreSQL types before it compares: text of no fixed type (a quoted literal)
 * takes the type of the other side, and a typed operand compares only with an operand of a related type.
 */
function comparisonOperands(left: TypedOperand, right: TypedOperand): readonly [SqlValue, SqlValue] {
  if (left.kind === INTERVAL_KIND || right.kind === INTERVAL_KIND)
    return [intervalOperand(left), intervalOperand(right)];
  return [operandFor(left, right), operandFor(right, left)];
}

function operandFor(operand: TypedOperand, other: TypedOperand): SqlValue {
  const kind =
    operand.kind ?? (isNumber(operand.value) ? 'decimal' : typeof operand.value === 'boolean' ? 'boolean' : undefined);
  const otherKind =
    other.kind ?? (isNumber(other.value) ? 'decimal' : typeof other.value === 'boolean' ? 'boolean' : undefined);
  if (kind === undefined || otherKind === undefined) {
    if (kind === undefined && typeof operand.value === 'string' && otherKind !== undefined) {
      return literalAs(operand.value, otherKind);
    }
    return operand.value;
  }
  if (!comparable(kind, otherKind)) {
    throw new SqlRuntimeError('型の違う値どうしは比べられません。');
  }
  // A date compares with a timestamp as its midnight, and `+00` marks the session's zone, UTC.
  if ((kind === 'timestamp' || otherKind === 'timestamp') && typeof operand.value === 'string') {
    return parseTimestamp(operand.value) ?? operand.value;
  }
  return operand.value;
}

/** An interval compares by its length, and an operand of no fixed type beside one is read as an interval. */
function intervalOperand(operand: TypedOperand): SqlValue {
  if (operand.kind !== undefined && operand.kind !== INTERVAL_KIND) {
    throw new SqlRuntimeError('型の違う値どうしは比べられません。');
  }
  return operand.value === null ? null : intervalLength(operand.value);
}

function comparable(left: SqlType['kind'], right: SqlType['kind']): boolean {
  if (NUMERIC_KINDS.has(left) && NUMERIC_KINDS.has(right)) return true;
  if ((left === 'date' || left === 'timestamp') && (right === 'date' || right === 'timestamp')) return true;
  return left === right;
}

/** A quoted literal read as a value of the type it is compared with, as PostgreSQL types an `unknown` literal. */
function literalAs(text: string, kind: SqlType['kind']): SqlValue {
  if (kind === 'integer') return integerFromText(text, 'integer');
  if (kind === 'date' || kind === 'timestamp') {
    const parsed = kind === 'date' ? parseDate(text) : parseTimestamp(text);
    if (parsed === undefined) throw new SqlRuntimeError(`「${text}」を日付として読めません。`);
    return parsed;
  }
  return text;
}
