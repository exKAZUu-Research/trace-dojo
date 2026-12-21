// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import type { Expression, Query, TypeName } from '../ast';
import type { SyntaxConverter, SyntaxNode } from '../convert/converter';
import { convertExpression } from '../convert/expressions';
import { SqlSyntaxError } from '../convert/syntaxError';
import { spanOf, TokenCursor } from '../convert/tokens';
import type { DateArithmetic } from '../dates';
import { defineDialect, type SqlDialect, type SqlSemantics } from '../dialect';
import { SqlRuntimeError, unsupported } from '../errors';
import type { SqlType, TypedOperand } from '../types';
import { arithmetic, isNumber, type SqlValue, toFloat } from '../values';
import { SCALAR_MAX, SCALAR_MIN, sqliteFunctions } from './functions';
import { type Affinity, affinityOf, sqliteColumnType, withAffinity } from './types';
import { integralReal, numberOf, numberOfText, numberPrefixOfText, sqliteInteger, sqliteText } from './values';

/**
 * SQLite: values carry their own type (integer, real, or text) whatever the column says, a column's type only converts
 * what converts without loss, decimals are floating point, and comparisons give integers.
 */
export function sqliteDialect(): SqlDialect {
  return defineDialect('sqlite', {
    syntax: {
      expressions: {
        numeric_literal: numericLiteral,
        like_expression: globExpression,
        function_call: functionCall,
      },
      queryClauses: { limit_clause: limitClause },
    },
    semantics: {
      // SQLite keeps a name as written and finds it ignoring the case of ASCII letters.
      identifierName: (identifier) => identifier.text,
      identifierKey: asciiLowerCase,
      // SQLite's LIKE ignores the case of ASCII letters only.
      caseInsensitiveLike: false,
      likeCharacterKey: asciiLowerCase,
      nullsFirstWhenAscending: true,
      divisionByZero: 'null',
      textToNumber: numberPrefixOfText,
      truthValuesAreNumbers: true,
      concatenate: (left, right) => (left === null || right === null ? null : sqliteText(left) + sqliteText(right)),
      dateArithmetic,
      functions: sqliteFunctions,
      columnType: sqliteColumnType,
      autocommit: true,
      presentValue,
      columnResultName: (_written, defined) => defined,
      quotedUnknownNameIsText: true,
      // Every SQLite table has a hidden rowid column, which this runtime does not model.
      unsupportedColumnName: (name) => ['rowid', 'oid', '_rowid_'].includes(name.text.toLowerCase()),
      aliasesInWhere: true,
      aliasesInHaving: true,
      ungroupedColumns: 'any',
      groupByPosition: true,
      distinctOrderBy: 'any',
      usingColumnsFirst: false,
      scalarSubqueryRows: 'first',
      compareMixed: (left, right) =>
        typeof left === 'string' || typeof right === 'string' ? rank(left) - rank(right) : undefined,
      comparisonOperands: (left, right) => [withAffinityOf(right, left), withAffinityOf(left, right)],
      castType: sqliteCastType,
      arithmeticResult,
      autoIncrement,
      recursionNeedsKeyword: false,
      primaryKeyAllowsNull: true,
      foreignKeys: 'none',
      uniqueCheck: 'row',
      endOutsideTransaction: 'error',
    },
  });
}

/**
 * An `INTEGER PRIMARY KEY` column, which is the table's rowid: it numbers a row given NULL, and holds only integers.
 * `AUTOINCREMENT` is allowed only on such a column.
 */
const autoIncrement: SqlSemantics['autoIncrement'] = (column, primaryKey) => {
  const integerKey = column.type?.name === 'INTEGER' && primaryKey;
  const keyword = column.constraints.find((constraint) => constraint.kind === 'autoIncrement');
  if (keyword && !integerKey) {
    throw new SqlRuntimeError('AUTOINCREMENT は、INTEGER PRIMARY KEY の列にだけ付けられます。', keyword.span);
  }
  if (!integerKey) return;
  return { next: keyword ? 'afterLargest' : 'afterCurrentLargest', numbers: rowidNumbers };
};

/** Whether the rowid numbers a row given `value`, rejecting a value that is no integer. An UPDATE does not come here. */
function rowidNumbers(value: SqlValue): boolean {
  if (value === null) return true;
  if (typeof withAffinity('integer', value) !== 'bigint') {
    throw new SqlRuntimeError('INTEGER PRIMARY KEY の列には、整数しか入れられません。');
  }
  return false;
}

function asciiLowerCase(text: string): string {
  return text.replaceAll(/[A-Z]+/g, (letters) => letters.toLowerCase());
}

/**
 * SQLite redoes integer arithmetic that leaves 64 bits in floating point, and takes `%` of reals on their integer parts,
 * as a real.
 */
const arithmeticResult: NonNullable<SqlSemantics['arithmeticResult']> = (operator, left, right, result) => {
  if (operator === '%' && (typeof left === 'number' || typeof right === 'number')) {
    const divisor = sqliteInteger(right);
    // SQLite gives NULL here, which the hook cannot return.
    if (divisor === 0n) throw unsupported('整数の部分が 0 になる数で割った余り');
    return Number(sqliteInteger(left) % divisor);
  }
  return typeof result === 'bigint' && BigInt.asIntN(64, result) !== result
    ? arithmetic(operator, toFloat(left), toFloat(right), 'truncate')
    : result;
};

/** SQLite stores dates as text, which arithmetic reads as the number it starts with (`'2024-01-15'` is `2024`). */
const dateArithmetic: DateArithmetic = (operator, left, right) =>
  arithmetic(operator, numberOf(left.value), numberOf(right.value), 'truncate');

function presentValue(value: SqlValue): SqlValue {
  if (typeof value === 'boolean') return value ? 1n : 0n;
  if (isNumber(value) && typeof value !== 'bigint') return toFloat(value);
  return value;
}

/**
 * A numeric literal, where `_` may separate digits, a hexadecimal one of at most 64 bits is an integer wrapped to 64
 * bits, and, as SQLite has no exact decimals, one with a fraction or exponent or too large for 64 bits is a
 * floating-point number.
 */
function numericLiteral(node: SyntaxNode): Expression | undefined {
  if (/^\d+$/.test(node.text) && BigInt(node.text) < 2n ** 63n) return undefined;
  const text = node.text.replaceAll('_', '');
  if (/^0x/i.test(text) && BigInt(text) >= 2n ** 64n) {
    throw new SqlSyntaxError('16 進数のリテラルが 64 ビットに収まりません。', spanOf(node));
  }
  const value = /^0x/i.test(text)
    ? BigInt.asIntN(64, BigInt(text))
    : /^\d+$/.test(text) && BigInt(text) < 2n ** 63n
      ? BigInt(text)
      : Number(text);
  return { kind: 'literal', value, ...spanOf(node) };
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

/**
 * A call, where `max` and `min` of two or more arguments are SQLite's scalar functions of those names, and `DISTINCT`
 * takes one argument, as SQLite requires of every aggregate.
 */
function functionCall(node: SyntaxNode, converter: SyntaxConverter): Expression {
  const call = convertExpression(node, converter);
  if (call.kind !== 'function' || call.arguments.length < 2) return call;
  if (call.distinct && sqliteFunctions[call.name]?.kind === 'aggregate') {
    throw new SqlSyntaxError('DISTINCT を付けた集約関数には、引数を 1 つだけ書いてください。', call);
  }
  if (call.distinct || call.filter || call.over || call.orderBy) return call;
  if (call.name === 'MAX') return { ...call, name: SCALAR_MAX };
  return call.name === 'MIN' ? { ...call, name: SCALAR_MIN } : call;
}

/**
 * `LIMIT count [OFFSET skip]`, and `LIMIT skip, count` as MySQL writes it, where a negative count, as `LIMIT -1` writes
 * it, takes every row.
 */
function limitClause(node: SyntaxNode, query: Query, converter: SyntaxConverter): boolean {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('LIMIT');
  const first = converter.expression(cursor.expectNamed());
  let count = first;
  if (cursor.acceptKeyword(',')) {
    query.offset = first;
    count = converter.expression(cursor.expectNamed());
  } else if (cursor.acceptKeyword('OFFSET')) query.offset = converter.expression(cursor.expectNamed());
  cursor.expectEnd();
  if (!isNegativeNumber(count)) query.limit = count;
  return true;
}

function isNegativeNumber(expression: Expression): boolean {
  if (expression.kind === 'literal') return isNumber(expression.value) && toFloat(expression.value) < 0;
  return (
    expression.kind === 'unary' &&
    expression.operator === '-' &&
    expression.operand.kind === 'literal' &&
    isNumber(expression.operand.value) &&
    toFloat(expression.operand.value) > 0
  );
}

/** SQLite orders numbers, among them truth values, before text. */
function rank(value: Exclude<SqlValue, null>): number {
  return typeof value === 'string' ? 2 : 1;
}

const NUMERIC_KINDS = new Set(['integer', 'float', 'decimal', 'date', 'timestamp']);

/** `operand` converted by the affinity of `other`, as SQLite converts the operands of a comparison. */
function withAffinityOf(other: TypedOperand, operand: TypedOperand): SqlValue {
  const otherNumeric = other.kind !== undefined && NUMERIC_KINDS.has(other.kind);
  const operandNumeric = operand.kind !== undefined && NUMERIC_KINDS.has(operand.kind);
  if (otherNumeric && !operandNumeric && typeof operand.value === 'string') {
    return numberOfText(operand.value) ?? operand.value;
  }
  if (
    other.kind === 'text' &&
    (operand.kind === undefined || operand.kind === 'any') &&
    typeof operand.value !== 'string'
  ) {
    return sqliteText(operand.value);
  }
  return operand.value;
}

/** `CAST`, which converts the numeric prefix of text and truncates reals, unlike storing into a column. */
function sqliteCastType(type: TypeName): SqlType | undefined {
  // Values are never bytes, so a cast to BLOB, which would make them bytes, is rejected.
  if (type.name.includes('BLOB')) return undefined;
  const column = sqliteColumnType(type);
  if (!column) return undefined;
  const affinity = affinityOf(type.name);
  return { ...column, coerce: (value) => castValue(value, affinity) };
}

/** A value converted to an affinity as `CAST` converts it, where a cast to NUMERIC leaves numbers as they are. */
function castValue(value: Exclude<SqlValue, null>, affinity: Affinity): SqlValue {
  const plain = typeof value === 'boolean' ? BigInt(value) : value;
  switch (affinity) {
    case 'text': {
      return sqliteText(plain);
    }
    case 'blob': {
      return plain;
    }
    case 'real': {
      return toFloat(numberOf(plain));
    }
    case 'integer': {
      return sqliteInteger(plain);
    }
    case 'numeric': {
      if (typeof plain !== 'string') return plain;
      const number = numberPrefixOfText(plain);
      return typeof number === 'bigint' ? number : integralReal(toFloat(number));
    }
  }
}
