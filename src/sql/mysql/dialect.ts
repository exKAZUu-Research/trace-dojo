// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
import type {
  ColumnDefinition,
  DeleteStatement,
  Expression,
  Query,
  QueryBody,
  Statement,
  TableReference,
  TableSource,
  UpdateStatement,
} from '../ast';
import type { SyntaxConverter, SyntaxNode } from '../convert/converter';
import { convertExpression } from '../convert/expressions';
import { deleteStatement, updateStatement } from '../convert/modifications';
import { SqlSyntaxError } from '../convert/syntaxError';
import { spanOf, TokenCursor, unexpected } from '../convert/tokens';
import { type DateArithmetic, isDateKind } from '../dates';
import { defineDialect, type NodeConverter, type SqlDialect } from '../dialect';
import { unsupported } from '../errors';
import type { AutoIncrement } from '../storage';
import type { SqlType, TypedOperand } from '../types';
import { arithmetic, compareNumbers, isNumber, SqlDecimal, type SqlNumber, type SqlValue, toDecimal } from '../values';
import { callOf, intervalArguments, keywordCall } from './calls';
import { collationKey, compareCollated, likeCharacterKey } from './collation';
import { readDateTime } from './dates';
import { DATE_ADD_INTERVAL, DIV_OPERATOR, mysqlFunctions } from './functions';
import { mysqlCastType, mysqlColumnType } from './types';
import {
  arithmeticResult,
  DATE_TEXT,
  mysqlNumericLiteral,
  mysqlQuotient,
  mysqlStringText,
  mysqlText,
  numberPrefixOfText,
  shownDecimal,
} from './values';

/** The expression node types of the grammar, which all may end a select-list item. */
const EXPRESSION_TYPES = [
  'numeric_literal',
  'string_literal',
  'null',
  'boolean_literal',
  'typed_literal',
  'current_time',
  'current_value',
  'column_reference',
  'parenthesized_expression',
  'unary_expression',
  'binary_expression',
  'is_expression',
  'between_expression',
  'in_expression',
  'like_expression',
  'exists_expression',
  'subquery',
  'case_expression',
  'cast_expression',
  'function_call',
];

const sources = new WeakMap<object, string>();

/**
 * MySQL 8.4 with its default settings: text compares without case by `utf8mb4_0900_ai_ci`, `||` is `OR`, double quotes
 * write strings, backslashes escape in strings, dividing integers gives a decimal, dividing by zero gives NULL, truth
 * values are the integers 1 and 0, and statements that define tables commit.
 */
export function mysqlDialect(): SqlDialect {
  return defineDialect('mysql', {
    syntax: {
      expressions: withLexerColumnNames({
        numeric_literal: (node) => ({ kind: 'literal', value: mysqlNumericLiteral(node.text), ...spanOf(node) }),
        string_literal: stringLiteral,
        binary_expression: binaryExpression,
        unary_expression: unaryExpression,
        like_expression: likeExpression,
        function_call: keywordCall,
      }),
      statements: {
        generic_statement: transactionStatement,
        update_statement: (node, c) => withoutTargetInSubqueries(updateStatement(node, c)),
        delete_statement: (node, c) => withoutTargetInSubqueries(deleteStatement(node, c)),
      },
      tableSources: { table: dualTable },
      queryClauses: { limit_clause: limitClause },
      tableOptions,
    },
    semantics: {
      // Column names ignore case and keep the case the query writes them in.
      identifierName: (identifier) => identifier.text,
      identifierKey: (name) => name.toLowerCase(),
      // A string names its column by its text.
      expressionColumnName: (expression, sourceText) =>
        expression.kind === 'literal' && typeof expression.value === 'string' && !expression.type
          ? expression.value
          : sourceText,
      compareText: compareCollated,
      textKey: collationKey,
      caseInsensitiveLike: true,
      likeCharacterKey,
      valueText: mysqlText,
      nullsFirstWhenAscending: true,
      integerDivision: 'exact',
      divisionByZero: 'null',
      dateArithmetic,
      functions: mysqlFunctions,
      columnType: mysqlColumnType,
      castType: mysqlCastType,
      compareMixed,
      comparisonOperands,
      literalKind,
      exactQuotient: mysqlQuotient,
      arithmeticResult,
      textToNumber: numberPrefixOfText,
      truthValuesAreNumbers: true,
      sequentialAssignments: true,
      aliasesInHaving: true,
      groupByPosition: true,
      sortsDistinctAggregates: true,
      autoIncrement,
      // MySQL reads a `REFERENCES` clause written on a column and ignores it.
      foreignKeys: 'tableConstraints',
      uniqueCheck: 'row',
      ddlCommitsTransaction: true,
      autocommit: true,
      presentValue: (value) =>
        typeof value === 'boolean' ? BigInt(value) : value instanceof SqlDecimal ? shownDecimal(value) : value,
    },
  });
}

/**
 * MySQL numbers an AUTO_INCREMENT column that NULL or 0 is written to, and rejects one that is no key (error 1075). A
 * key that only a table constraint other than the sole primary key makes (`UNIQUE (id)`, `KEY (id)`, a composite
 * primary key) is not visible here, so that form is refused as unsupported too.
 */
function autoIncrement(column: ColumnDefinition, primaryKey: boolean): AutoIncrement | undefined {
  const constraint = column.constraints.find(({ kind }) => kind === 'autoIncrement');
  if (!constraint) return undefined;
  if (!primaryKey && !column.constraints.some(({ kind }) => kind === 'unique')) {
    throw unsupported('主キーでも UNIQUE でもない列の「AUTO_INCREMENT」', constraint.span);
  }
  return {
    next: 'afterLargestKept',
    numbers: (value) => value === null || (isNumber(value) && toDecimal(value).isZero()),
  };
}

/**
 * MySQL compares text beside a number or a truth value (1 or 0) as the number the text starts with, so `'abc' = 0`
 * holds.
 */
function compareMixed(left: Exclude<SqlValue, null>, right: Exclude<SqlValue, null>): number | undefined {
  if (typeof right === 'string' && typeof left !== 'string')
    return compareNumbers(numberOfOperand(left), numberPrefixOfText(right));
  if (typeof left === 'string' && typeof right !== 'string')
    return compareNumbers(numberPrefixOfText(left), numberOfOperand(right));
  return undefined;
}

/**
 * MySQL compares a date or a date and time with text or a number that reads as one as dates and times, so
 * `ts = '2024-03-15'` finds midnight of that day, and with another number as the number its digits make, so
 * `d >= 2024` holds for `2023-05-01` (20230501). When either side reads as no date otherwise, as `COALESCE(d, '')` gives
 * text that MySQL compares as text, both sides compare as they are; MySQL rejects such text beside a date column, which
 * this does not tell apart.
 */
function comparisonOperands(left: TypedOperand, right: TypedOperand): readonly [SqlValue, SqlValue] {
  if (!isDateKind(left.kind) && !isDateKind(right.kind)) return [left.value, right.value];
  const [leftTime, rightTime] = [dateTimeOperand(left), dateTimeOperand(right)];
  if (leftTime !== undefined && rightTime !== undefined) return [leftTime, rightTime];
  if (leftTime !== undefined && isNumber(right.value)) return [digitsOf(left.value), right.value];
  if (rightTime !== undefined && isNumber(left.value)) return [left.value, digitsOf(right.value)];
  return [left.value, right.value];
}

/** The milliseconds of an operand's date and time, or `undefined` for a value that reads as no date. */
function dateTimeOperand(operand: TypedOperand): bigint | undefined {
  const dateTime = readDateTime(operand.value);
  return dateTime && BigInt(dateTime.date.getTime());
}

/** MySQL types a literal by its value: `'x'` is text, `1` an integer and `1.5` a decimal. */
function literalKind(value: SqlValue): SqlType['kind'] | undefined {
  if (typeof value === 'string') return 'text';
  if (typeof value === 'bigint' || typeof value === 'boolean') return 'integer';
  if (value instanceof SqlDecimal) return 'decimal';
  return typeof value === 'number' ? 'float' : undefined;
}

function numberOfOperand(value: Exclude<SqlValue, null>): SqlNumber {
  return typeof value === 'boolean' ? BigInt(value) : (value as SqlNumber);
}

/** MySQL spells `BEGIN TRANSACTION` as `START TRANSACTION`, and has no `TRANSACTION` after `COMMIT` or `ROLLBACK`. */
function transactionStatement(node: SyntaxNode): Statement | undefined {
  const cursor = TokenCursor.of(node);
  if (cursor.acceptOneOf('BEGIN', 'COMMIT', 'ROLLBACK') && cursor.isKeyword('TRANSACTION'))
    throw unexpected(cursor.next());
  return undefined;
}

/**
 * MySQL rejects an UPDATE or DELETE whose subqueries read the table it changes, unless a derived table reads it, which
 * MySQL first copies.
 */
function withoutTargetInSubqueries<T extends UpdateStatement | DeleteStatement>(statement: T): T {
  const target = statement.table.parts.at(-1)?.text;
  const parts = statement.kind === 'update' ? [statement.assignments, statement.where] : [statement.where];
  const found = parts.map((part) => tableReference(part, target)).find((reference) => reference !== undefined);
  if (found) {
    throw new SqlSyntaxError(`変更する表「${target}」を、同じ文の副問い合わせで読むことはできません。`, found);
  }
  return statement;
}

function tableReference(node: unknown, name: string | undefined): TableReference | undefined {
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = tableReference(item, name);
      if (found) return found;
    }
    return undefined;
  }
  if (!node || typeof node !== 'object') return undefined;
  const object = node as { kind?: unknown };
  if (object.kind === 'derived') return undefined;
  if (object.kind === 'table') {
    const reference = object as TableReference;
    // The runtime finds table names ignoring case, so the check does too.
    if (reference.name.parts.at(-1)?.text.toLowerCase() === name?.toLowerCase()) return reference;
  }
  return tableReference(Object.values(object), name);
}

/**
 * The table options that keep the table's behavior: the transactional engine InnoDB, the default character set
 * `utf8mb4` and its collation `utf8mb4_0900_ai_ci`, and `COMMENT`. Others, such as `ENGINE=MyISAM`, which does not
 * roll back, and `AUTO_INCREMENT=100`, are not supported.
 */
const TABLE_OPTION_VALUES: Readonly<Record<string, RegExp>> = {
  ENGINE: /^innodb$/i,
  CHARSET: /^utf8mb4$/i,
  CHARACTER: /^utf8mb4$/i,
  COLLATE: /^utf8mb4_0900_ai_ci$/i,
};

function tableOptions(node: SyntaxNode): void {
  const cursor = TokenCursor.of(node);
  while (!cursor.done) {
    cursor.acceptKeyword('DEFAULT');
    const option = cursor.peek() ?? node;
    const name = cursor.acceptOneOf('ENGINE', 'CHARSET', 'CHARACTER', 'COLLATE', 'COMMENT');
    if (name === 'CHARACTER') cursor.expectKeyword('SET');
    cursor.acceptKeyword('=');
    const value = cursor.next();
    const keeps =
      name === 'COMMENT'
        ? value.type === 'string_literal'
        : name !== undefined &&
          TABLE_OPTION_VALUES[name].test(value.type === 'string_literal' ? mysqlStringText(value.text) : value.text);
    if (!name || !keeps) throw unexpected(option);
    // MySQL allows a comma between table options, but not after the last one.
    const separator = cursor.peek() ?? node;
    if (cursor.acceptKeyword(',') && cursor.done) throw unexpected(separator);
  }
}

/** `FROM DUAL`, which MySQL reads as a query without tables. */
function dualTable(node: SyntaxNode): TableSource | undefined {
  if (node.text.toUpperCase() !== 'DUAL') return undefined;
  const span = spanOf(node);
  const one: Expression = { kind: 'literal', value: 1n, ...span };
  return {
    kind: 'derived',
    query: {
      with: [],
      body: { kind: 'values', rows: [[one]], ...span },
      orderBy: [],
      offset: undefined,
      limit: undefined,
      ...span,
    },
    alias: { text: 'dual', quoted: true, ...span },
    columns: undefined,
    ...span,
  };
}

/**
 * MySQL names a select-list item without an alias by its source text, which includes the whitespace after a final name
 * or keyword (`a * b ` in `SELECT a * b FROM t`): its lexer reads past the whitespace to see whether a `(` follows.
 */
function withLexerColumnNames(
  converters: Readonly<Record<string, NodeConverter<Expression>>>
): Record<string, NodeConverter<Expression>> {
  return Object.fromEntries(
    EXPRESSION_TYPES.map((type) => [
      type,
      (node: SyntaxNode, converter: SyntaxConverter) => {
        const expression = converters[type]?.(node, converter) ?? convertExpression(node, converter);
        rejectLimitInQuantifiedSubquery(expression);
        return endsWithWord(node) ? { ...expression, end: node.endIndex + trailingWhitespace(node) } : expression;
      },
    ])
  );
}

/**
 * MySQL rejects `LIMIT` anywhere in the subquery of `IN`, `ANY`, `ALL` and `SOME` (error 1235), including its
 * parenthesized parts and set operations, though not in a derived table or another subquery within it.
 */
function rejectLimitInQuantifiedSubquery(expression: Expression): void {
  if (expression.kind !== 'inQuery' && expression.kind !== 'quantified') return;
  const clause = limitClauseOf(expression.query);
  if (clause) throw new SqlSyntaxError('IN、ANY、ALL、SOME の副問い合わせには LIMIT を書けません。', clause);
}

function limitClauseOf(query: Query): Expression | undefined {
  return query.limit ?? query.offset ?? limitClauseOfBody(query.body);
}

function limitClauseOfBody(body: QueryBody): Expression | undefined {
  if (body.kind === 'nested') return limitClauseOf(body.query);
  if (body.kind === 'setOperation') return limitClauseOfBody(body.left) ?? limitClauseOfBody(body.right);
  return undefined;
}

function endsWithWord(node: SyntaxNode): boolean {
  let last: SyntaxNode | null = node;
  while (last && last.childCount > 0) last = last.lastChild;
  if (!last) return false;
  return last.type === 'identifier' || last.type === 'keyword' || (!last.isNamed && /^\w+$/.test(last.type));
}

function trailingWhitespace(node: SyntaxNode): number {
  let source = sources.get(node.tree);
  if (source === undefined) {
    source = node.tree.rootNode.text;
    sources.set(node.tree, source);
  }
  return /^\s*/.exec(source.slice(node.endIndex))?.[0].length ?? 0;
}

/**
 * A string literal, which may have the `N` prefix of the national character set. Other prefixes (`X'41'`,
 * `_utf8mb4'x'`) and adjacent literals, which MySQL joins but names a column by the first of, are not supported.
 */
function stringLiteral(node: SyntaxNode): Expression {
  const text = node.text.replace(/^n(?=['"])/i, '');
  if (!/^(['"])(?:\\[\s\S]|\1\1|(?!\1)[^\\])*\1$/.test(text)) throw unexpected(node);
  return { kind: 'literal', value: mysqlStringText(text), ...spanOf(node) };
}

/** MySQL's operators that the standard spells otherwise, or lacks. */
function binaryExpression(node: SyntaxNode, c: SyntaxConverter): Expression | undefined {
  const left = node.childForFieldName('left');
  const right = node.childForFieldName('right');
  const operator = node.childForFieldName('operator');
  if (!left || !right || !operator) return undefined;
  const span = spanOf(node);
  switch (operator.type.toUpperCase()) {
    case '||': {
      return { kind: 'binary', operator: 'or', left: c.expression(left), right: c.expression(right), ...span };
    }
    case '&&': {
      return { kind: 'binary', operator: 'and', left: c.expression(left), right: c.expression(right), ...span };
    }
    case 'MOD': {
      return { kind: 'binary', operator: '%', left: c.expression(left), right: c.expression(right), ...span };
    }
    case 'XOR': {
      // `a XOR b` is true when exactly one side is true, and NULL when either is.
      const not = (operand: Expression): Expression => ({ kind: 'unary', operator: 'not', operand, ...span });
      return {
        kind: 'binary',
        operator: '<>',
        left: not(c.expression(left)),
        right: not(c.expression(right)),
        ...span,
      };
    }
    case '<=>': {
      const other = c.expression(right);
      return { kind: 'is', operand: c.expression(left), not: true, test: { kind: 'distinctFrom', other }, ...span };
    }
    case 'DIV': {
      return callOf(DIV_OPERATOR, [c.expression(left), c.expression(right)], spanOf(operator), span);
    }
    case '+':
    case '-': {
      return intervalArithmetic(node, c);
    }
    default: {
      return undefined;
    }
  }
}

/** `date + INTERVAL n unit`, `INTERVAL n unit + date` and `date - INTERVAL n unit`. */
function intervalArithmetic(node: SyntaxNode, c: SyntaxConverter): Expression | undefined {
  const [left, operator, right] = ['left', 'operator', 'right'].map((field) => node.childForFieldName(field));
  if (!left || !operator || !right) return undefined;
  const interval = [right, left].find((side) => side.type === 'interval_expression');
  if (!interval || (interval === left && operator.type === '-')) return undefined;
  const [amount, unit] = intervalArguments(interval, c);
  const date = c.expression(interval === right ? left : right);
  const signed: Expression =
    operator.type === '-' ? { kind: 'unary', operator: '-', operand: amount, ...spanOf(interval) } : amount;
  return callOf(DATE_ADD_INTERVAL, [date, signed, unit], spanOf(operator), spanOf(node));
}

function unaryExpression(node: SyntaxNode, c: SyntaxConverter): Expression | undefined {
  const cursor = TokenCursor.of(node);
  if (!cursor.acceptKeyword('!')) return undefined;
  const operand = c.expression(cursor.expectNamed());
  cursor.expectEnd();
  return { kind: 'unary', operator: 'not', operand, ...spanOf(node) };
}

/**
 * `LIKE`, whose escape character is a backslash unless `ESCAPE` names another, and `[NOT] REGEXP` and `[NOT] RLIKE`,
 * which the grammar reads as `LIKE` and which are calls of `REGEXP_LIKE`.
 */
function likeExpression(node: SyntaxNode, c: SyntaxConverter): Expression | undefined {
  const regexp = regexpMatch(node, c);
  if (regexp) return regexp;
  const expression = convertExpression(node, c);
  if (expression.kind !== 'like' || expression.escape) return expression;
  return { ...expression, escape: { kind: 'literal', value: '\\', start: expression.end, end: expression.end } };
}

function regexpMatch(node: SyntaxNode, c: SyntaxConverter): Expression | undefined {
  const cursor = TokenCursor.of(node);
  const operand = cursor.expectNamed();
  const not = cursor.acceptKeyword('NOT');
  if (!cursor.acceptOneOf('REGEXP', 'RLIKE')) return undefined;
  const pattern = c.expression(cursor.expectNamed());
  cursor.expectEnd();
  const span = spanOf(node);
  const match = callOf('REGEXP_LIKE', [c.expression(operand), pattern], span, span);
  return not ? { kind: 'unary', operator: 'not', operand: match, ...span } : match;
}

/** `LIMIT count [OFFSET skip]` and `LIMIT skip, count`. */
function limitClause(node: SyntaxNode, query: Query, c: SyntaxConverter): boolean {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('LIMIT');
  const first = c.expression(cursor.expectNamed());
  if (cursor.acceptKeyword(',')) {
    query.offset = first;
    query.limit = c.expression(cursor.expectNamed());
  } else {
    query.limit = first;
    if (cursor.acceptKeyword('OFFSET')) query.offset = c.expression(cursor.expectNamed());
  }
  cursor.expectEnd();
  if (query.limit.kind !== 'literal' || (query.offset && query.offset.kind !== 'literal')) throw unexpected(node);
  return true;
}

/**
 * MySQL computes with a date as the number its digits make (`2024-01-15` is 20240115), so `+ 1` gives 20240116 and the
 * difference of two dates is not a number of days. The other operand reads as arithmetic reads it, so text written as a
 * date is rejected there (see `numberPrefixOfText`).
 */
const dateArithmetic: DateArithmetic = (operator, left, right) =>
  arithmetic(operator, arithmeticOperand(left), arithmeticOperand(right), 'exact');

function arithmeticOperand(operand: TypedOperand): SqlNumber {
  if (isDateKind(operand.kind)) return digitsOf(operand.value);
  return typeof operand.value === 'string' ? numberPrefixOfText(operand.value) : numberOfOperand(operand.value);
}

function digitsOf(value: Exclude<SqlValue, null>): SqlNumber {
  if (isNumber(value)) return value;
  if (typeof value === 'boolean') return BigInt(value);
  const date = DATE_TEXT.exec(value);
  if (!date) return numberPrefixOfText(value);
  return BigInt(date.slice(1).filter(Boolean).join(''));
}
