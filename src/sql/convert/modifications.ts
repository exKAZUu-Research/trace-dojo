import type { Node } from '@willbooster/web-tree-sitter';

import type {
  Assignment,
  ConflictAction,
  DeleteStatement,
  Expression,
  Identifier,
  InsertStatement,
  OrderingTerm,
  Query,
  SelectItem,
  UpdateStatement,
} from '../ast';
import type { SyntaxConverter } from './converter';
import { selectItem, valuesBody } from './queries';
import { spanOf, TokenCursor, unexpected } from './tokens';

/** The nodes that wrap a statement's target table with its alias. */
const TARGET_WRAPPERS: ReadonlySet<string> = new Set(['table_target', 'table']);

export function insertStatement(node: Node, c: SyntaxConverter): InsertStatement {
  const cursor = TokenCursor.of(node, TARGET_WRAPPERS);
  let conflict = conflictBeforeInto(cursor);
  cursor.expectKeyword('INTO');
  const table = c.objectName(cursor.expectType('qualified_name', 'object_name', 'identifier', 'quoted_identifier'));
  const columnList = cursor.acceptType('column_list');
  let source: Query | undefined;
  if (cursor.acceptKeyword('DEFAULT')) cursor.expectKeyword('VALUES');
  else {
    const sourceNode = cursor.expectType('select_statement', 'values_clause');
    source =
      sourceNode.type === 'select_statement'
        ? c.query(sourceNode)
        : {
            with: [],
            body: valuesBody(sourceNode, c),
            orderBy: [],
            offset: undefined,
            limit: undefined,
            ...spanOf(sourceNode),
          };
  }
  // MySQL names the new row with `AS alias`, which ON DUPLICATE KEY UPDATE reads as `alias.column`.
  const rowAlias =
    source && cursor.acceptKeyword('AS') ? cursor.expectType('identifier', 'quoted_identifier') : undefined;
  conflict = conflictAfterValues(cursor, c, rowAlias && c.identifier(rowAlias)) ?? conflict;
  const returning = returningOf(cursor, c);
  cursor.expectEnd();
  return {
    kind: 'insert',
    table,
    columns: columnList ? c.columnNames(columnList) : undefined,
    source,
    conflict,
    returning,
    ...spanOf(node),
  };
}

/** `INSERT OR REPLACE`, `INSERT OR IGNORE` (SQLite), `REPLACE` and `INSERT IGNORE` (MySQL), or a plain `INSERT`. */
function conflictBeforeInto(cursor: TokenCursor): ConflictAction | undefined {
  if (cursor.acceptKeyword('REPLACE')) return { kind: 'replace' };
  cursor.expectKeyword('INSERT');
  if (cursor.acceptKeyword('IGNORE')) return { kind: 'ignore', target: undefined };
  if (!cursor.acceptKeyword('OR')) return undefined;
  const action = cursor.acceptOneOf('REPLACE', 'IGNORE');
  if (!action) throw unexpected(cursor.peek() ?? cursor.parent);
  return action === 'REPLACE' ? { kind: 'replace' } : { kind: 'ignore', target: undefined };
}

/** `ON CONFLICT ... DO ...` (SQLite and PostgreSQL) or `ON DUPLICATE KEY UPDATE` (MySQL). */
function conflictAfterValues(
  cursor: TokenCursor,
  c: SyntaxConverter,
  rowAlias: Identifier | undefined
): ConflictAction | undefined {
  const clause = cursor.acceptType('upsert_clause', 'on_conflict_clause');
  if (clause) return onConflict(clause, c);
  if (!cursor.acceptKeyword('ON')) return undefined;
  cursor.expectKeyword('DUPLICATE', 'KEY', 'UPDATE');
  const assignments: Assignment[] = [];
  do {
    const { value, ...rest } = assignment(cursor.expectType('assignment'), c);
    assignments.push({ ...rest, value: value && insertedValues(value, rowAlias) });
  } while (cursor.acceptKeyword(','));
  return { kind: 'update', target: undefined, assignments, where: undefined };
}

function onConflict(node: Node, c: SyntaxConverter): ConflictAction {
  const cursor = TokenCursor.of(node, new Set(['conflict_target', 'set_clause']));
  cursor.expectKeyword('ON', 'CONFLICT');
  let target: Identifier[] | undefined;
  if (cursor.acceptKeyword('(')) {
    target = [];
    do target.push(c.columnName(cursor.expectType('indexed_column', 'index_element')));
    while (cursor.acceptKeyword(','));
    cursor.expectKeyword(')');
  }
  cursor.expectKeyword('DO');
  if (cursor.acceptKeyword('NOTHING')) {
    cursor.expectEnd();
    return { kind: 'ignore', target };
  }
  cursor.expectKeyword('UPDATE', 'SET');
  const assignments: Assignment[] = [];
  do assignments.push(assignment(cursor.expectType('assignment'), c));
  while (cursor.acceptKeyword(','));
  const where = whereOf(cursor, c);
  cursor.expectEnd();
  return { kind: 'update', target, assignments, where };
}

/**
 * Rewrites MySQL's `VALUES(column)` and `alias.column`, where `alias` names the new row, to `excluded.column`: the value
 * the row would have inserted.
 */
function insertedValues<T>(value: T, rowAlias: Identifier | undefined): T {
  if (Array.isArray(value)) return value.map((item: unknown) => insertedValues(item, rowAlias)) as T;
  // Only the AST's own plain objects are walked; a literal's value, such as a decimal, keeps its class.
  if (typeof value !== 'object' || value === null || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const call = isValuesCall(value) ? value : undefined;
  const column = call ? call.arguments[0] : isAliasColumn(value, rowAlias) ? value : undefined;
  if (column) {
    const at = (call ?? column).start;
    const excluded = { text: 'excluded', quoted: false, start: at, end: at };
    return { ...column, table: { parts: [excluded], start: at, end: at } } as T;
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, insertedValues(item, rowAlias)])) as T;
}

function isAliasColumn(
  value: object,
  rowAlias: Identifier | undefined
): value is Extract<Expression, { kind: 'column' }> {
  if (!rowAlias || !('kind' in value) || value.kind !== 'column') return false;
  const { table } = value as Extract<Expression, { kind: 'column' }>;
  return table?.parts.length === 1 && table.parts[0].text === rowAlias.text;
}

function isValuesCall(
  value: object
): value is Extract<Expression, { kind: 'function' }> & { arguments: [Extract<Expression, { kind: 'column' }>] } {
  if (!('kind' in value) || value.kind !== 'function') return false;
  const call = value as Extract<Expression, { kind: 'function' }>;
  return call.name === 'VALUES' && call.arguments.length === 1 && call.arguments[0].kind === 'column';
}

export function updateStatement(node: Node, c: SyntaxConverter): UpdateStatement {
  const cursor = TokenCursor.of(node, new Set([...TARGET_WRAPPERS, 'set_clause']));
  cursor.expectKeyword('UPDATE');
  const { table, alias } = targetTable(cursor, c);
  cursor.expectKeyword('SET');
  const assignments: Assignment[] = [];
  do assignments.push(assignment(cursor.expectType('assignment'), c));
  while (cursor.acceptKeyword(','));
  const where = whereOf(cursor, c);
  const limited = orderAndLimit(cursor, c);
  const returning = returningOf(cursor, c);
  cursor.expectEnd();
  return { kind: 'update', table, alias, assignments, where, ...limited, returning, ...spanOf(node) };
}

export function deleteStatement(node: Node, c: SyntaxConverter): DeleteStatement {
  const cursor = TokenCursor.of(node, TARGET_WRAPPERS);
  cursor.expectKeyword('DELETE');
  cursor.expectKeyword('FROM');
  const { table, alias } = targetTable(cursor, c);
  const where = whereOf(cursor, c);
  const limited = orderAndLimit(cursor, c);
  const returning = returningOf(cursor, c);
  cursor.expectEnd();
  return { kind: 'delete', table, alias, where, ...limited, returning, ...spanOf(node) };
}

/** MySQL's `ORDER BY ... LIMIT n` after the `WHERE` of `UPDATE` and `DELETE`, which takes no offset. */
function orderAndLimit(cursor: TokenCursor, c: SyntaxConverter): { orderBy?: OrderingTerm[]; limit?: Expression } {
  const order = cursor.acceptType('order_by_clause');
  const limitNode = cursor.acceptType('limit_clause');
  let limit: Expression | undefined;
  if (limitNode) {
    const clause = TokenCursor.of(limitNode);
    clause.expectKeyword('LIMIT');
    limit = c.expression(clause.expectNamed());
    clause.expectEnd();
  }
  return { orderBy: order ? c.orderBy(order) : undefined, limit };
}

function returningOf(cursor: TokenCursor, c: SyntaxConverter): SelectItem[] | undefined {
  const node = cursor.acceptType('returning_clause');
  if (!node) return undefined;
  const clause = TokenCursor.of(node);
  clause.expectKeyword('RETURNING');
  const items: SelectItem[] = [];
  do items.push(selectItem(clause.next(), c));
  while (clause.acceptKeyword(','));
  clause.expectEnd();
  return items;
}

function targetTable(
  cursor: TokenCursor,
  c: SyntaxConverter
): { table: ReturnType<SyntaxConverter['objectName']>; alias: Identifier | undefined } {
  const table = c.objectName(cursor.expectType('qualified_name', 'object_name', 'identifier', 'quoted_identifier'));
  const hasAs = cursor.acceptKeyword('AS');
  const aliasNode = cursor.acceptType('identifier', 'quoted_identifier');
  if (hasAs && !aliasNode) throw unexpected(cursor.peek() ?? cursor.parent);
  return { table, alias: aliasNode ? c.identifier(aliasNode) : undefined };
}

function whereOf(cursor: TokenCursor, c: SyntaxConverter): Expression | undefined {
  const where = cursor.acceptType('where_clause');
  if (!where) return undefined;
  const clause = TokenCursor.of(where);
  clause.expectKeyword('WHERE');
  const condition = c.expression(clause.expectNamed());
  clause.expectEnd();
  return condition;
}

function assignment(node: Node, c: SyntaxConverter): Assignment {
  const cursor = TokenCursor.of(node);
  const target = cursor.next();
  const column = c.columnName(target.type === 'qualified_name' ? singlePart(target) : target);
  cursor.expectKeyword('=');
  const valueNode = cursor.expectNamed();
  cursor.expectEnd();
  return { column, value: valueNode.type === 'default' ? undefined : c.expression(valueNode), ...spanOf(node) };
}

function singlePart(node: Node): Node {
  const parts = node.namedChildren;
  if (parts.length !== 1) throw unexpected(node);
  return parts[0];
}
