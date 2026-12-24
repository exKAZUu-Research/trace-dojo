import type {
  AlterTableStatement,
  Assignment,
  ColumnExpression,
  CreateSequenceStatement,
  Expression,
  Identifier,
  InsertStatement,
  ObjectName,
  Query,
  SelectBody,
  SelectItem,
  Span,
  StatementGroup,
  TableSource,
  UpdateStatement,
} from '../ast';
import type { SyntaxConverter, SyntaxNode } from '../convert/converter';
import { columnDefinition } from '../convert/definitions';
import { valuesBody } from '../convert/queries';
import { SqlSyntaxError } from '../convert/syntaxError';
import { flattenChildren, namedChildren, spanOf, TokenCursor, unexpected } from '../convert/tokens';
import type { SqlSemantics } from '../dialect';
import { CURRENT_VALUE, NEXT_VALUE } from './functions';
import { isDual } from './rewrite';
import { callOf } from './syntax';

const NAME_TYPES = ['qualified_name', 'object_name', 'identifier', 'quoted_identifier'];

/**
 * Sequence options that change nothing a single session observes: caching and ordering across instances, and the
 * defaults of not cycling and having no bounds.
 */
const INERT_SEQUENCE_OPTIONS = ['NOCACHE', 'NOCYCLE', 'NOMAXVALUE', 'NOMINVALUE', 'ORDER', 'NOORDER'] as const;

/**
 * `CREATE SEQUENCE name [START WITH n] [INCREMENT BY n]` and options without effect here, which Oracle's grammar reads
 * as a statement of words.
 */
export function createSequence(node: SyntaxNode, c: SyntaxConverter): CreateSequenceStatement | undefined {
  const cursor = TokenCursor.of(node);
  if (!cursor.acceptKeyword('CREATE', 'SEQUENCE')) return undefined;
  const name = c.objectName(cursor.expectType(...NAME_TYPES));
  const statement: CreateSequenceStatement = {
    kind: 'createSequence',
    name,
    first: undefined,
    increment: undefined,
    ...spanOf(node),
  };
  while (!cursor.done && !cursor.isKeyword(';')) {
    if (cursor.acceptKeyword('START', 'WITH')) statement.first = sequenceNumber(cursor);
    else if (cursor.acceptKeyword('INCREMENT', 'BY')) statement.increment = sequenceNumber(cursor);
    else if (cursor.acceptKeyword('CACHE')) sequenceNumber(cursor);
    else if (!cursor.acceptOneOf(...INERT_SEQUENCE_OPTIONS)) throw unexpected(cursor.next());
  }
  return statement;
}

/**
 * `ALTER TABLE t ADD (column, ...)` and `ALTER TABLE t DROP (column, ...)`, Oracle's lists of columns, as one ALTER
 * TABLE per column; other forms convert as the common converter does.
 */
export function alterTableColumns(
  node: SyntaxNode,
  c: SyntaxConverter
): AlterTableStatement | StatementGroup | undefined {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('ALTER');
  cursor.expectKeyword('TABLE');
  const table = c.objectName(cursor.expectType(...NAME_TYPES));
  const adding = cursor.acceptKeyword('ADD');
  const list = adding
    ? cursor.acceptType('table_element_list')
    : cursor.acceptKeyword('DROP') && cursor.acceptType('column_list');
  if (!list) return undefined;
  cursor.expectEnd();
  const actions: AlterTableStatement['action'][] = adding
    ? namedChildren(list).map((element) => {
        if (element.type !== 'column_definition') throw unexpected(element);
        return { kind: 'addColumn', column: columnDefinition(element, c) };
      })
    : c.columnNames(list).map((column) => ({ kind: 'dropColumn', column }));
  const statements = actions.map((action): AlterTableStatement => ({
    kind: 'alterTable',
    table,
    action,
    ...spanOf(node),
  }));
  return statements.length === 1 ? statements[0] : { kind: 'group', statements, ...spanOf(node) };
}

function sequenceNumber(cursor: TokenCursor): bigint {
  const negative = cursor.acceptKeyword('-');
  const number = cursor.expectType('numeric_literal');
  if (!/^\d+$/.test(number.text)) throw unexpected(number);
  return negative ? -BigInt(number.text) : BigInt(number.text);
}

/** `sequence.NEXTVAL` and `sequence.CURRVAL`, which the grammar reads as a qualified column. */
export function sequenceValue(node: SyntaxNode, c: SyntaxConverter): Expression | undefined {
  const parts = flattenChildren(node).filter((child) => child.type !== '.');
  if (parts.length !== 2 || parts[1].type !== 'identifier') return undefined;
  const pseudoColumn = parts[1].text.toUpperCase();
  if (pseudoColumn !== 'NEXTVAL' && pseudoColumn !== 'CURRVAL') return undefined;
  const sequence = c.identifier(parts[0]);
  const { semantics } = c.dialect;
  const span = spanOf(node);
  const key: Expression = { kind: 'literal', value: keyOf(sequence, semantics), ...spanOf(parts[0]) };
  const name: Expression = { kind: 'literal', value: semantics.identifierName(sequence), ...spanOf(parts[0]) };
  return callOf(pseudoColumn === 'NEXTVAL' ? NEXT_VALUE : CURRENT_VALUE, [key, name], spanOf(parts[1]), span);
}

function keyOf(identifier: Identifier, semantics: SqlSemantics): string {
  return semantics.identifierKey(semantics.identifierName(identifier));
}

/**
 * `INSERT ALL INTO t1 [(columns)] [VALUES (...)] INTO t2 ... SELECT ...`, which inserts the values of each `INTO` for
 * every row of the query: one INSERT per `INTO`, each from the query. Each INSERT reads the query again, where Oracle
 * reads it once, so several `INTO` clauses may read only DUAL, which no statement writes.
 */
export function insertAll(node: SyntaxNode, c: SyntaxConverter): StatementGroup | undefined {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('INSERT');
  if (!cursor.acceptKeyword('ALL')) return undefined;
  const targets: IntoClause[] = [];
  while (cursor.isKeyword('INTO')) targets.push(intoClause(cursor, c));
  if (targets.length === 0) throw unexpected(cursor.peek() ?? node);
  const sourceNode = cursor.expectType('select_statement');
  cursor.expectEnd();
  const query = c.query(sourceNode);
  const read = tablesOf([query, targets.map(({ values }) => values)]);
  if (targets.length > 1 && read.some((table) => !isDual(table, c.dialect.semantics))) {
    throw new SqlSyntaxError(
      'INTO が2つ以上ある INSERT ALL で DUAL 以外の表を読む書き方は、この採点環境では使えません。',
      spanOf(node)
    );
  }
  const source: TableSource = {
    kind: 'derived',
    query,
    alias: undefined,
    columns: undefined,
    ...spanOf(sourceNode),
  };
  const statements = targets.map(({ table, columns, values, span }): InsertStatement => {
    const items: SelectItem[] = values
      ? values.map((expression) => ({
          kind: 'expression',
          expression,
          alias: undefined,
          start: expression.start,
          end: expression.end,
        }))
      : [{ kind: 'all', table: undefined, ...span }];
    return { kind: 'insert', table, columns, source: queryOf(selectOf(items, [source], undefined, span)), ...span };
  });
  return { kind: 'group', statements, ...spanOf(node) };
}

/** An `INTO` of `INSERT ALL`; without `VALUES`, it inserts the query's columns. */
interface IntoClause {
  table: ObjectName;
  columns: Identifier[] | undefined;
  values: Expression[] | undefined;
  span: Span;
}

function intoClause(cursor: TokenCursor, c: SyntaxConverter): IntoClause {
  const into = cursor.next();
  const table = c.objectName(cursor.expectType(...NAME_TYPES));
  const columnList = cursor.acceptType('column_list');
  const valuesNode = cursor.acceptType('values_clause');
  const [row, ...rest] = valuesNode ? valuesBody(valuesNode, c).rows : [];
  if (valuesNode && (!row || rest.length > 0)) throw unexpected(valuesNode);
  if (row?.includes(undefined)) {
    throw new SqlSyntaxError(
      'INSERT ALL の VALUES の DEFAULT は、この採点環境では使えません。',
      spanOf(valuesNode ?? into)
    );
  }
  return {
    table,
    columns: columnList ? c.columnNames(columnList) : undefined,
    values: row as Expression[] | undefined,
    span: { start: into.startIndex, end: (valuesNode ?? columnList)?.endIndex ?? table.end },
  };
}

/** The target, source and condition of a MERGE, which its WHEN clauses read. */
interface MergeParts {
  table: ObjectName;
  alias: Identifier | undefined;
  source: Exclude<TableSource, { kind: 'join' }>;
  condition: Expression;
  span: Span;
}

/**
 * `MERGE INTO target USING source ON (condition) WHEN MATCHED THEN UPDATE SET ... WHEN NOT MATCHED THEN INSERT ...`:
 * an UPDATE of the target rows that a source row matches, from that row, and then an INSERT of the source rows that
 * match no target row. Oracle forbids updating the columns of the condition, so the INSERT sees the same matches.
 */
export function merge(node: SyntaxNode, c: SyntaxConverter): StatementGroup {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('MERGE');
  cursor.expectKeyword('INTO');
  const table = c.objectName(cursor.expectType(...NAME_TYPES));
  const alias = cursor.peek()?.type === 'identifier' ? c.identifier(cursor.next()) : undefined;
  cursor.expectKeyword('USING');
  const source = mergeSource(cursor, c);
  cursor.expectKeyword('ON');
  const parts: MergeParts = {
    table,
    alias,
    source,
    condition: c.expression(cursor.expectType('parenthesized_expression')),
    span: spanOf(node),
  };
  const { update, insert } = whenClauses(cursor, parts, c);
  cursor.expectEnd();
  if (update && insert) assertSourceUnwritten(source, table, spanOf(node), c.dialect.semantics);
  const statements = [update, insert].filter((statement) => statement !== undefined);
  if (statements.length === 0) throw unexpected(node);
  return { kind: 'group', statements, ...parts.span };
}

/** The `WHEN MATCHED` and `WHEN NOT MATCHED` clauses of a MERGE, at most one of each. */
function whenClauses(
  cursor: TokenCursor,
  parts: MergeParts,
  c: SyntaxConverter
): { update: UpdateStatement | undefined; insert: InsertStatement | undefined } {
  let update: UpdateStatement | undefined;
  let insert: InsertStatement | undefined;
  while (cursor.peek()?.type === 'merge_when_clause') {
    const clause = TokenCursor.of(cursor.next(), new Set(['set_clause']));
    clause.expectKeyword('WHEN');
    const matched = !clause.acceptKeyword('NOT');
    clause.expectKeyword('MATCHED');
    clause.expectKeyword('THEN');
    if (matched && !update) update = whenMatched(clause, parts, c);
    else if (!matched && !insert) insert = whenNotMatched(clause, parts, c);
    else throw unexpected(clause.parent);
  }
  return { update, insert };
}

function mergeSource(cursor: TokenCursor, c: SyntaxConverter): MergeParts['source'] {
  const node = cursor.expectType('table_reference', 'subquery');
  const source = c.tableSource(node);
  if (source.kind === 'join') throw unexpected(node);
  if (cursor.peek()?.type !== 'identifier') return source;
  if (source.alias) throw unexpected(cursor.next());
  return { ...source, alias: c.identifier(cursor.next()) };
}

/** `UPDATE SET ... [WHERE condition]`: each assignment takes its value from the source row that matches. */
function whenMatched(clause: TokenCursor, parts: MergeParts, c: SyntaxConverter): UpdateStatement {
  clause.expectKeyword('UPDATE');
  clause.expectKeyword('SET');
  const assignments: Assignment[] = [];
  do assignments.push(mergeAssignment(clause.expectType('assignment'), c));
  while (clause.acceptKeyword(','));
  const where = whereOf(clause, c);
  if (clause.isKeyword('DELETE')) {
    throw new SqlSyntaxError('MERGE の DELETE は、この採点環境では使えません。', spanOf(clause.next()));
  }
  clause.expectEnd();
  assertConditionUnchanged(assignments, parts, c.dialect.semantics);
  // The values read the source in a subquery, whose scope would hide a target column of the same name, where Oracle
  // reports the name as ambiguous (ORA-00918).
  const unqualified = [...assignments.map(({ value }) => value), where].flatMap(outerColumns).find((x) => !x.table);
  if (unqualified) {
    throw new SqlSyntaxError(
      `MERGE の UPDATE で表の名前か別名を付けない列「${unqualified.name.text}」は、この採点環境では使えません。`,
      unqualified
    );
  }
  const { table, alias, source, condition, span } = parts;
  const matching = (items: SelectItem[]): SelectBody =>
    selectOf(items, [source], where ? and(condition, where) : condition, span);
  const updated = assignments.map(({ value, ...assignment }): Assignment => {
    const expression = value as Expression;
    const item: SelectItem = {
      kind: 'expression',
      expression,
      alias: undefined,
      start: expression.start,
      end: expression.end,
    };
    return {
      ...assignment,
      value: { kind: 'subquery', query: queryOf(matching([item])), start: assignment.start, end: assignment.end },
    };
  });
  return { kind: 'update', table, alias, assignments: updated, where: exists(matching([one(span)]), span), ...span };
}

/** `INSERT [(columns)] VALUES (...) [WHERE condition]`, for the source rows that match no target row. */
function whenNotMatched(clause: TokenCursor, parts: MergeParts, c: SyntaxConverter): InsertStatement {
  clause.expectKeyword('INSERT');
  const columnList = clause.acceptType('column_list');
  const values = clause.expectType('values_clause');
  const [row, ...rest] = valuesBody(values, c).rows;
  if (!row || rest.length > 0 || row.includes(undefined)) throw unexpected(values);
  const where = whereOf(clause, c);
  clause.expectEnd();
  const { table, alias, source, condition, span } = parts;
  const target: TableSource = { kind: 'table', name: table, alias, start: table.start, end: table.end };
  const notMatched: Expression = {
    kind: 'unary',
    operator: 'not',
    operand: exists(selectOf([one(span)], [target], condition, span), span),
    ...span,
  };
  const items = (row as Expression[]).map((expression): SelectItem => ({
    kind: 'expression',
    expression,
    alias: undefined,
    start: expression.start,
    end: expression.end,
  }));
  return {
    kind: 'insert',
    table,
    columns: columnList ? mergeColumns(columnList, parts, c) : undefined,
    source: queryOf(selectOf(items, [source], where ? and(notMatched, where) : notMatched, span)),
    ...span,
  };
}

/** The columns of the INSERT of a MERGE, which Oracle lets the target's name or alias qualify. */
function mergeColumns(node: SyntaxNode, parts: MergeParts, c: SyntaxConverter): Identifier[] {
  const { semantics } = c.dialect;
  const target = keyOf(parts.alias ?? (parts.table.parts.at(-1) as Identifier), semantics);
  const cursor = TokenCursor.of(node);
  const names: Identifier[] = [];
  cursor.expectKeyword('(');
  do {
    let name = c.columnName(cursor.next());
    if (cursor.isKeyword('.')) {
      if (keyOf(name, semantics) !== target) throw unexpected(cursor.next());
      cursor.next();
      name = c.columnName(cursor.next());
    }
    names.push(name);
  } while (cursor.acceptKeyword(','));
  cursor.expectKeyword(')');
  cursor.expectEnd();
  return names;
}

function mergeAssignment(node: SyntaxNode, c: SyntaxConverter): Assignment {
  const left = node.childForFieldName('left');
  const right = node.childForFieldName('right');
  if (!left || !right) throw unexpected(node);
  const target = c.expression(left);
  if (target.kind !== 'column') throw unexpected(left);
  return { column: target.name, value: c.expression(right), ...spanOf(node) };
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

/** Oracle rejects a MERGE that updates a column its condition reads (ORA-38104). */
function assertConditionUnchanged(
  assignments: readonly Assignment[],
  parts: MergeParts,
  semantics: SqlSemantics
): void {
  const target = keyOf(parts.alias ?? (parts.table.parts.at(-1) as Identifier), semantics);
  const read = new Set(
    columnsOf(parts.condition)
      .filter((column) => !column.table || keyOf(column.table.parts.at(-1) as Identifier, semantics) === target)
      .map((column) => keyOf(column.name, semantics))
  );
  const changed = assignments.find((assignment) => read.has(keyOf(assignment.column, semantics)));
  if (changed) throw new SqlSyntaxError(`MERGE の ON に使う列「${changed.column.text}」は更新できません。`, changed);
}

function columnsOf(tree: unknown): ColumnExpression[] {
  if (Array.isArray(tree)) return tree.flatMap(columnsOf);
  if (!tree || typeof tree !== 'object') return [];
  if ((tree as Expression).kind === 'column') return [tree as ColumnExpression];
  return Object.values(tree).flatMap(columnsOf);
}

/**
 * Refuses a MERGE with both WHEN clauses whose source reads its target: its INSERT reads the source again after its
 * UPDATE changed the target, where Oracle reads the source once.
 */
function assertSourceUnwritten(source: unknown, target: ObjectName, span: Span, semantics: SqlSemantics): void {
  const targetKey = keyOf(target.parts.at(-1) as Identifier, semantics);
  if (tablesOf(source).some((table) => keyOf(table.name.parts.at(-1) as Identifier, semantics) === targetKey)) {
    throw new SqlSyntaxError(
      'WHEN MATCHED と WHEN NOT MATCHED の両方がある MERGE で、書き込む表を USING で読む書き方は、この採点環境では使えません。',
      span
    );
  }
}

/** Every table that a tree reads, at any depth. */
function tablesOf(tree: unknown): Extract<TableSource, { kind: 'table' }>[] {
  if (Array.isArray(tree)) return tree.flatMap(tablesOf);
  if (!tree || typeof tree !== 'object') return [];
  const source = tree as TableSource;
  if (source.kind === 'table') return [source];
  return Object.values(tree).flatMap(tablesOf);
}

/** The columns of an expression outside its subqueries. */
function outerColumns(tree: unknown): ColumnExpression[] {
  if (Array.isArray(tree)) return tree.flatMap(outerColumns);
  if (!tree || typeof tree !== 'object') return [];
  const expression = tree as Expression;
  if (expression.kind === 'column') return [expression];
  if (expression.kind === 'subquery' || expression.kind === 'exists') return [];
  if (expression.kind === 'inQuery' || expression.kind === 'quantified') return outerColumns(expression.operand);
  return Object.values(tree).flatMap(outerColumns);
}

function one(span: Span): SelectItem {
  return { kind: 'expression', expression: { kind: 'literal', value: 1n, ...span }, alias: undefined, ...span };
}

function exists(select: SelectBody, span: Span): Expression {
  return { kind: 'exists', query: queryOf(select), ...span };
}

function and(left: Expression, right: Expression): Expression {
  return { kind: 'binary', operator: 'and', left, right, start: left.start, end: right.end };
}

function selectOf(items: SelectItem[], from: TableSource[], where: Expression | undefined, span: Span): SelectBody {
  return { kind: 'select', distinct: false, items, from, where, groupBy: [], having: undefined, windows: [], ...span };
}

function queryOf(body: SelectBody): Query {
  return { with: [], body, orderBy: [], offset: undefined, limit: undefined, start: body.start, end: body.end };
}
