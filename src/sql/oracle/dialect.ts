// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import { defineDialect, type SqlDialect } from '../dialect';
import type { SqlType, TypedOperand } from '../types';
import { SqlDecimal, type SqlValue } from '../values';
import { oracleDateArithmetic } from './dates';
import { convertTo, CURRENT_VALUE, NEXT_VALUE, oracleFunctions } from './functions';
import { oracleSyntax } from './syntax';
import { oracleColumnType } from './types';
import { nullIfEmpty, oracleDecimal, oracleQuotient, oracleText } from './values';

/**
 * Oracle Database 23ai: `''` is null, names without quotes are upper case, dividing integers gives a decimal of up to
 * 40 digits, a DATE holds a time of day, statements do not commit until `COMMIT`, and statements that define tables
 * commit. The settings follow the recorded results: `NLS_DATE_FORMAT` is `YYYY-MM-DD HH24:MI:SS`, and text compares
 * by its binary value (`NLS_COMP` and `NLS_SORT` are `BINARY`).
 */
export function oracleDialect(): SqlDialect {
  return defineDialect('oracle', {
    syntax: oracleSyntax,
    semantics: {
      expressionColumnName: (expression, sourceText) => {
        if (expression.kind === 'function' && expression.name === NEXT_VALUE) return 'NEXTVAL';
        if (expression.kind === 'function' && expression.name === CURRENT_VALUE) return 'CURRVAL';
        return expressionColumnName(sourceText);
      },
      emptyStringIsNull: true,
      // A quoted literal is text (CHAR) and a number a NUMBER, which Oracle converts by where it is used.
      literalKind,
      comparisonOperands,
      integerDivision: 'exact',
      exactQuotient: oracleQuotient,
      arithmeticResult: (_operator, _left, _right, result) =>
        result instanceof SqlDecimal ? oracleDecimal(result) : result,
      concatenate: (left, right) =>
        nullIfEmpty((left === null ? '' : oracleText(left)) + (right === null ? '' : oracleText(right))),
      dateArithmetic: oracleDateArithmetic,
      functions: oracleFunctions,
      columnType: oracleColumnType,
      // CREATE TABLE ... AS SELECT gives a number column an unconstrained NUMBER.
      queryColumnType: (kind) =>
        kind === 'integer' || kind === 'decimal'
          ? oracleColumnType({ name: 'NUMBER', arguments: [], start: 0, end: 0 })
          : undefined,
      ungroupedColumns: 'none',
      aliasesInHaving: true,
      recursionNeedsKeyword: false,
      ddlCommitsTransaction: true,
    },
  });
}

function literalKind(value: SqlValue): SqlType['kind'] | undefined {
  if (typeof value === 'string') return 'text';
  if (typeof value === 'bigint') return 'integer';
  return value instanceof SqlDecimal || typeof value === 'number' ? 'decimal' : undefined;
}

/**
 * Oracle names a select-list item without an alias by its text without whitespace, in upper case outside quoted names:
 * `a + b` is `A+B`, and `'a b'` is `'AB'`.
 */
function expressionColumnName(sourceText: string): string {
  return sourceText.replaceAll(/"(?:[^"]|"")*"|\s+|[^"\s]+/g, (part) =>
    part.startsWith('"') ? part : /^\s/.test(part) ? '' : part.toUpperCase()
  );
}

/** Oracle converts text compared with a DATE or TIMESTAMP to a date in the session's format. */
function isDate(kind: TypedOperand['kind']): boolean {
  return kind === 'date' || kind === 'timestamp';
}

function comparisonOperands(left: TypedOperand, right: TypedOperand): readonly [SqlValue, SqlValue] {
  return [asDate(left, right), asDate(right, left)];
}

function asDate(operand: TypedOperand, other: TypedOperand): SqlValue {
  if (isDate(operand.kind) || !isDate(other.kind) || typeof operand.value !== 'string') return operand.value;
  return convertTo(operand.value, other.kind);
}
