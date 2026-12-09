// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import type { Expression, Query } from '../ast';
import type { SyntaxConverter, SyntaxNode } from '../convert/converter';
import { spanOf, TokenCursor } from '../convert/tokens';
import type { DateArithmetic } from '../dates';
import { defineDialect, type SqlDialect } from '../dialect';
import { arithmetic, isNumber, type SqlNumber, type SqlValue, toFloat } from '../values';
import { sqliteFunctions } from './functions';
import { sqliteColumnType } from './types';
import { numberPrefixOfText, sqliteText } from './values';

/**
 * SQLite: values carry their own type (integer, real, or text) whatever the column says, a column's type only converts
 * what converts without loss, decimals are floating point, and comparisons give integers.
 */
export function sqliteDialect(): SqlDialect {
  return defineDialect('sqlite', {
    syntax: {
      expressions: {
        // SQLite has no exact decimals: `1.5` is a floating-point number.
        numeric_literal: (node) =>
          /^\d+$/.test(node.text) && BigInt(node.text) < 2n ** 63n
            ? undefined
            : { kind: 'literal', value: Number(node.text), ...spanOf(node) },
        like_expression: globExpression,
      },
      queryClauses: { limit_clause: limitClause },
    },
    semantics: {
      // SQLite keeps a name as written and finds it ignoring the case of ASCII letters.
      identifierName: (identifier) => identifier.text,
      identifierKey: (name) => name.replaceAll(/[A-Z]+/g, (letters) => letters.toLowerCase()),
      caseInsensitiveLike: true,
      nullsFirstWhenAscending: true,
      divisionByZero: 'null',
      concatenate: (left, right) => (left === null || right === null ? null : sqliteText(left) + sqliteText(right)),
      dateArithmetic,
      functions: sqliteFunctions,
      columnType: sqliteColumnType,
      autocommit: true,
      presentValue,
    },
  });
}

/** SQLite stores dates as text, which arithmetic reads as the number it starts with (`'2024-01-15'` is `2024`). */
const dateArithmetic: DateArithmetic = (operator, left, right) =>
  arithmetic(operator, numberOf(left.value), numberOf(right.value), 'truncate');

function numberOf(value: Exclude<SqlValue, null>): SqlNumber {
  if (typeof value === 'string') return numberPrefixOfText(value);
  return isNumber(value) ? value : BigInt(value);
}

function presentValue(value: SqlValue): SqlValue {
  if (typeof value === 'boolean') return value ? 1n : 0n;
  if (isNumber(value) && typeof value !== 'bigint') return toFloat(value);
  return value;
}

/** `x GLOB pattern`, which SQLite defines as the call `glob(pattern, x)`. */
function globExpression(node: SyntaxNode, converter: SyntaxConverter): Expression | undefined {
  const cursor = TokenCursor.of(node);
  const operand = converter.expression(cursor.expectNamed());
  const not = cursor.acceptKeyword('NOT');
  if (!cursor.acceptKeyword('GLOB')) return undefined;
  const pattern = converter.expression(cursor.expectNamed());
  cursor.expectEnd();
  const span = spanOf(node);
  const call: Expression = {
    kind: 'function',
    name: 'GLOB',
    nameSpan: span,
    arguments: [pattern, operand],
    star: false,
    distinct: false,
    filter: undefined,
    over: undefined,
    ...span,
  };
  return not ? { kind: 'unary', operator: 'not', operand: call, ...span } : call;
}

/** `LIMIT count [OFFSET skip]`, and `LIMIT skip, count` as MySQL writes it. */
function limitClause(node: SyntaxNode, query: Query, converter: SyntaxConverter): boolean {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('LIMIT');
  const first = converter.expression(cursor.expectNamed());
  if (cursor.acceptKeyword(',')) {
    query.offset = first;
    query.limit = converter.expression(cursor.expectNamed());
  } else {
    query.limit = first;
    if (cursor.acceptKeyword('OFFSET')) query.offset = converter.expression(cursor.expectNamed());
  }
  cursor.expectEnd();
  return true;
}
