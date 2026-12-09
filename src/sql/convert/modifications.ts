import type { Node } from '@willbooster/web-tree-sitter';

import type {
  Assignment,
  DeleteStatement,
  Expression,
  Identifier,
  InsertStatement,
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
  cursor.expectKeyword('INSERT');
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
  const returning = returningOf(cursor, c);
  cursor.expectEnd();
  return {
    kind: 'insert',
    table,
    columns: columnList ? c.columnNames(columnList) : undefined,
    source,
    returning,
    ...spanOf(node),
  };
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
  const returning = returningOf(cursor, c);
  cursor.expectEnd();
  return { kind: 'update', table, alias, assignments, where, returning, ...spanOf(node) };
}

export function deleteStatement(node: Node, c: SyntaxConverter): DeleteStatement {
  const cursor = TokenCursor.of(node, TARGET_WRAPPERS);
  cursor.expectKeyword('DELETE');
  cursor.expectKeyword('FROM');
  const { table, alias } = targetTable(cursor, c);
  const where = whereOf(cursor, c);
  const returning = returningOf(cursor, c);
  cursor.expectEnd();
  return { kind: 'delete', table, alias, where, returning, ...spanOf(node) };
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
