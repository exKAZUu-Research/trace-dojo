import type { Node } from '@willbooster/web-tree-sitter';

import type {
  AlterTableAction,
  AlterTableStatement,
  ColumnConstraint,
  ColumnDefinition,
  CreateIndexStatement,
  CreateTableStatement,
  CreateViewStatement,
  DropStatement,
  Expression,
  ForeignKeyTarget,
  Identifier,
  ObjectName,
  ReferentialAction,
  Span,
  TableConstraint,
} from '../ast';
import type { SyntaxConverter } from './converter';
import { spanOf, TokenCursor, unexpected } from './tokens';

/**
 * Nodes that only group the keywords of a constraint. MySQL's and Oracle's grammars write constraints as bare keywords,
 * so reading every grammar's constraints as keywords handles all four alike.
 */
const CONSTRAINT_WRAPPERS: ReadonlySet<string> = new Set([
  'constraint_name',
  'not_null_constraint',
  'null_constraint',
  'primary_key_constraint',
  'unique_constraint',
  'default_constraint',
  'check_constraint',
  'generated_constraint',
  'table_constraint',
  'foreign_key_constraint',
  'table_element_list',
  'add_column',
  'add_constraint',
  'drop_column',
  'rename_action',
  'alter_action',
]);

const NAME_TYPES = ['qualified_name', 'object_name', 'identifier', 'quoted_identifier'];

export function createTableStatement(node: Node, c: SyntaxConverter): CreateTableStatement {
  const cursor = TokenCursor.of(node, CONSTRAINT_WRAPPERS);
  cursor.expectKeyword('CREATE');
  cursor.expectKeyword('TABLE');
  const ifNotExists = cursor.acceptType('if_not_exists') !== undefined;
  const name = c.objectName(cursor.expectType(...NAME_TYPES));
  const statement: CreateTableStatement = {
    kind: 'createTable',
    name,
    ifNotExists,
    columns: [],
    constraints: [],
    query: undefined,
    ...spanOf(node),
  };
  if (cursor.acceptKeyword('AS')) {
    statement.query = c.query(cursor.expectType('select_statement'));
    cursor.expectEnd();
    return statement;
  }
  cursor.expectKeyword('(');
  do {
    const column = cursor.acceptType('column_definition');
    if (column) statement.columns.push(columnDefinition(column, c));
    else if (!acceptIndex(cursor, c)) statement.constraints.push(tableConstraint(cursor, c));
  } while (cursor.acceptKeyword(','));
  cursor.expectKeyword(')');
  const options = cursor.acceptType('table_options');
  if (options) {
    if (!c.dialect.syntax.tableOptions) throw unexpected(options);
    c.dialect.syntax.tableOptions(options, c);
  }
  cursor.expectEnd();
  return statement;
}

/** MySQL's `KEY [name] (columns)` and `INDEX [name] (columns)`, an index, which changes no result. */
function acceptIndex(cursor: TokenCursor, c: SyntaxConverter): boolean {
  if (!cursor.acceptOneOf('KEY', 'INDEX')) return false;
  cursor.acceptType('identifier');
  columnList(cursor, c);
  return true;
}

export function columnDefinition(node: Node, c: SyntaxConverter): ColumnDefinition {
  const cursor = TokenCursor.of(node, CONSTRAINT_WRAPPERS);
  const name = c.identifier(cursor.next());
  const typeNode = cursor.acceptType('type_name', 'data_type');
  const constraints: ColumnConstraint[] = [];
  while (!cursor.done) {
    // MySQL's `COMMENT 'text'` describes a column without changing it.
    if (cursor.acceptKeyword('COMMENT')) cursor.expectType('string_literal');
    else constraints.push(columnConstraint(cursor, c));
  }
  return { name, type: typeNode ? c.typeName(typeNode) : undefined, constraints, ...spanOf(node) };
}

function columnConstraint(cursor: TokenCursor, c: SyntaxConverter): ColumnConstraint {
  const start = cursor.peek()?.startIndex ?? cursor.parent.startIndex;
  const name = constraintName(cursor, c);
  const at = (): Span => ({ start, end: cursor.peek()?.startIndex ?? cursor.parent.endIndex });
  if (cursor.acceptKeyword('NOT')) {
    expectNull(cursor);
    return { kind: 'notNull', name, span: at() };
  }
  if (acceptNull(cursor)) return { kind: 'null', name, span: at() };
  if (cursor.acceptKeyword('PRIMARY')) {
    cursor.expectKeyword('KEY');
    cursor.acceptOneOf('ASC', 'DESC');
    return { kind: 'primaryKey', name, span: at() };
  }
  if (cursor.acceptKeyword('UNIQUE')) {
    cursor.acceptKeyword('KEY');
    return { kind: 'unique', name, span: at() };
  }
  if (cursor.acceptKeyword('DEFAULT')) return { kind: 'default', name, value: defaultValue(cursor, c), span: at() };
  if (acceptAutoIncrement(cursor)) return { kind: 'autoIncrement', name, span: at() };
  if (cursor.acceptKeyword('CHECK')) return { kind: 'check', name, condition: parenthesized(cursor, c), span: at() };
  const references = cursor.acceptType('references_clause', 'foreign_key_clause');
  if (references) return { kind: 'references', name, references: foreignKeyTarget(references, cursor, c), span: at() };
  throw unexpected(cursor.peek() ?? cursor.parent);
}

/** SQLite's AUTOINCREMENT, MySQL's AUTO_INCREMENT, or the standard's identity column. */
function acceptAutoIncrement(cursor: TokenCursor): boolean {
  if (cursor.acceptOneOf('AUTOINCREMENT', 'AUTO_INCREMENT')) return true;
  if (!cursor.acceptKeyword('GENERATED')) return false;
  if (!cursor.acceptKeyword('ALWAYS')) cursor.expectKeyword('BY', 'DEFAULT');
  cursor.expectKeyword('AS', 'IDENTITY');
  return true;
}

function constraintName(cursor: TokenCursor, c: SyntaxConverter): Identifier | undefined {
  return cursor.acceptKeyword('CONSTRAINT') ? c.identifier(cursor.next()) : undefined;
}

function acceptNull(cursor: TokenCursor): boolean {
  return cursor.acceptKeyword('NULL') || cursor.acceptType('null') !== undefined;
}

function expectNull(cursor: TokenCursor): void {
  if (!acceptNull(cursor)) throw unexpected(cursor.peek() ?? cursor.parent);
}

/** A column's default: a literal, a signed number, or a parenthesized expression. */
function defaultValue(cursor: TokenCursor, c: SyntaxConverter): Expression {
  if (cursor.isKeyword('(')) return parenthesized(cursor, c);
  const sign = cursor.peek();
  if (sign && (sign.type === '-' || sign.type === '+')) {
    cursor.next();
    const operand = c.expression(cursor.expectNamed());
    return { kind: 'unary', operator: sign.type, operand, start: sign.startIndex, end: operand.end };
  }
  return c.expression(cursor.expectNamed());
}

function parenthesized(cursor: TokenCursor, c: SyntaxConverter): Expression {
  cursor.expectKeyword('(');
  const expression = c.expression(cursor.expectNamed());
  cursor.expectKeyword(')');
  return expression;
}

export function tableConstraint(cursor: TokenCursor, c: SyntaxConverter): TableConstraint {
  const start = cursor.peek()?.startIndex ?? cursor.parent.startIndex;
  const name = constraintName(cursor, c);
  const at = (): Span => ({ start, end: cursor.peek()?.startIndex ?? cursor.parent.endIndex });
  if (cursor.acceptKeyword('PRIMARY')) {
    cursor.expectKeyword('KEY');
    return { kind: 'primaryKey', name, columns: columnList(cursor, c), span: at() };
  }
  if (cursor.acceptKeyword('UNIQUE')) {
    // MySQL names the index after `KEY` or `INDEX`.
    const indexName = cursor.acceptOneOf('KEY', 'INDEX') ? cursor.acceptType('identifier') : undefined;
    const unique = name ?? (indexName && c.identifier(indexName));
    return { kind: 'unique', name: unique, columns: columnList(cursor, c), span: at() };
  }
  if (cursor.acceptKeyword('CHECK')) return { kind: 'check', name, condition: parenthesized(cursor, c), span: at() };
  if (cursor.acceptKeyword('FOREIGN')) {
    cursor.expectKeyword('KEY');
    const columns = columnList(cursor, c);
    const references = cursor.expectType('references_clause', 'foreign_key_clause');
    return { kind: 'foreignKey', name, columns, references: foreignKeyTarget(references, cursor, c), span: at() };
  }
  throw unexpected(cursor.peek() ?? cursor.parent);
}

/** A parenthesized list of column names, as a node or (in SQLite's grammar) as tokens. */
function columnList(cursor: TokenCursor, c: SyntaxConverter): Identifier[] {
  const list = cursor.acceptType('column_list', 'key_part_list');
  if (list) return c.columnNames(list);
  cursor.expectKeyword('(');
  const names: Identifier[] = [];
  do names.push(c.columnName(cursor.next()));
  while (cursor.acceptKeyword(','));
  cursor.expectKeyword(')');
  return names;
}

/**
 * `REFERENCES table (columns) ON DELETE ...`. Oracle's grammar leaves the actions outside the clause, so they are read
 * from `outer` as well.
 */
function foreignKeyTarget(node: Node, outer: TokenCursor, c: SyntaxConverter): ForeignKeyTarget {
  const cursor = TokenCursor.of(node, new Set(['foreign_key_action', 'referential_action']));
  cursor.expectKeyword('REFERENCES');
  const table = c.objectName(cursor.expectType(...NAME_TYPES));
  const list = cursor.acceptType('column_list');
  const target: ForeignKeyTarget = {
    table,
    columns: list ? c.columnNames(list) : undefined,
    onDelete: 'noAction',
    onUpdate: 'noAction',
  };
  referentialActions(cursor, target);
  cursor.expectEnd();
  referentialActions(outer, target);
  return target;
}

function referentialActions(cursor: TokenCursor, target: ForeignKeyTarget): void {
  while (cursor.isKeyword('ON')) {
    cursor.next();
    const event = cursor.acceptOneOf('DELETE', 'UPDATE');
    if (!event) throw unexpected(cursor.peek() ?? cursor.parent);
    const action = referentialAction(cursor);
    if (event === 'DELETE') target.onDelete = action;
    else target.onUpdate = action;
  }
}

function referentialAction(cursor: TokenCursor): ReferentialAction {
  if (cursor.acceptKeyword('CASCADE')) return 'cascade';
  if (cursor.acceptKeyword('RESTRICT')) return 'restrict';
  if (cursor.acceptKeyword('NO', 'ACTION')) return 'noAction';
  if (cursor.acceptKeyword('SET')) {
    if (acceptNull(cursor)) return 'setNull';
    cursor.expectKeyword('DEFAULT');
    return 'setDefault';
  }
  throw unexpected(cursor.peek() ?? cursor.parent);
}

export function createViewStatement(node: Node, c: SyntaxConverter): CreateViewStatement {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('CREATE');
  const orReplace = cursor.acceptKeyword('OR', 'REPLACE');
  cursor.expectKeyword('VIEW');
  const name = c.objectName(cursor.expectType(...NAME_TYPES));
  const list = cursor.acceptType('column_list');
  cursor.expectKeyword('AS');
  const query = c.query(cursor.expectType('select_statement'));
  cursor.expectEnd();
  return {
    kind: 'createView',
    name,
    orReplace,
    columns: list ? c.columnNames(list) : undefined,
    query,
    ...spanOf(node),
  };
}

export function createIndexStatement(node: Node, c: SyntaxConverter): CreateIndexStatement {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('CREATE');
  const unique = cursor.acceptKeyword('UNIQUE');
  cursor.expectKeyword('INDEX');
  const name = c.objectName(cursor.expectType(...NAME_TYPES));
  cursor.expectKeyword('ON');
  const table = c.objectName(cursor.expectType(...NAME_TYPES));
  const columns = columnList(cursor, c);
  cursor.expectEnd();
  return { kind: 'createIndex', name, table, unique, columns, ...spanOf(node) };
}

const DROPPED_KINDS = { TABLE: 'table', VIEW: 'view', INDEX: 'index', SEQUENCE: 'sequence' } as const;

export function dropStatement(node: Node, c: SyntaxConverter): DropStatement {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('DROP');
  const kind = cursor.acceptOneOf('TABLE', 'VIEW', 'INDEX', 'SEQUENCE');
  if (!kind) throw unexpected(cursor.peek() ?? node);
  const ifExists = cursor.acceptType('if_exists') !== undefined;
  const names: ObjectName[] = [];
  do names.push(c.objectName(cursor.expectType(...NAME_TYPES)));
  while (cursor.acceptKeyword(','));
  cursor.expectEnd();
  return {
    kind: 'drop',
    objectKind: DROPPED_KINDS[kind as keyof typeof DROPPED_KINDS],
    names,
    ifExists,
    ...spanOf(node),
  };
}

export function alterTableStatement(node: Node, c: SyntaxConverter): AlterTableStatement {
  const cursor = TokenCursor.of(node, CONSTRAINT_WRAPPERS);
  cursor.expectKeyword('ALTER');
  cursor.expectKeyword('TABLE');
  const table = c.objectName(cursor.expectType(...NAME_TYPES));
  const action = alterTableAction(cursor, c);
  cursor.expectEnd();
  return { kind: 'alterTable', table, action, ...spanOf(node) };
}

function alterTableAction(cursor: TokenCursor, c: SyntaxConverter): AlterTableAction {
  if (cursor.acceptKeyword('ADD')) {
    const column = cursor.acceptType('column_definition');
    if (column) return { kind: 'addColumn', column: columnDefinition(column, c) };
    if (cursor.acceptKeyword('COLUMN'))
      return { kind: 'addColumn', column: columnDefinition(cursor.expectType('column_definition'), c) };
    return { kind: 'addConstraint', constraint: tableConstraint(cursor, c) };
  }
  if (cursor.acceptKeyword('DROP')) {
    cursor.acceptKeyword('COLUMN');
    return { kind: 'dropColumn', column: c.identifier(cursor.next()) };
  }
  if (cursor.acceptKeyword('RENAME')) {
    if (cursor.acceptKeyword('TO')) return { kind: 'renameTable', to: c.objectName(cursor.expectType(...NAME_TYPES)) };
    cursor.acceptKeyword('COLUMN');
    const from = c.identifier(cursor.next());
    cursor.expectKeyword('TO');
    return { kind: 'renameColumn', from, to: c.identifier(cursor.next()) };
  }
  throw unexpected(cursor.peek() ?? cursor.parent);
}
