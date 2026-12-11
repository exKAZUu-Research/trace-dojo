// code-gauge-allow-file fileNcss -- Query bodies, FROM clauses and windows share the alias and clause readers.
import type { Node } from '@willbooster/web-tree-sitter';

import type {
  CommonTableExpression,
  Expression,
  FrameBound,
  Identifier,
  JoinType,
  NamedWindow,
  OrderingTerm,
  Query,
  QueryBody,
  SelectBody,
  SelectItem,
  Span,
  TableSource,
  ValuesBody,
  WindowFrame,
  WindowSpecification,
} from '../ast';
import type { SyntaxConverter } from './converter';
import { SqlSyntaxError } from './syntaxError';
import { flattenChildren, namedChildren, spanOf, TokenCursor, unexpected } from './tokens';

// code-gauge-allow functionNcss -- The clauses around a query body, in the order SQL writes them.
export function convertQuery(node: Node, c: SyntaxConverter): Query {
  if (node.type !== 'select_statement') {
    const body = queryBody(node, c);
    return { with: [], body, orderBy: [], offset: undefined, limit: undefined, ...spanOf(node) };
  }
  const cursor = TokenCursor.of(node);
  const withNode = cursor.acceptType('with_clause');
  const ctes = withNode ? withClause(withNode, c) : [];
  let body = queryBody(cursor.next(), c);
  // SQLite's grammar lists the operands and operators of compound queries side by side, which apply from left to right.
  while (cursor.peek()?.type === 'compound_operator') {
    const operator = setOperator(TokenCursor.of(cursor.next()));
    const right = queryBody(cursor.next(), c);
    body = { kind: 'setOperation', ...operator, left: body, right, start: body.start, end: right.end };
  }
  const query: Query = { with: ctes, body, orderBy: [], offset: undefined, limit: undefined, ...spanOf(node) };
  while (!cursor.done) {
    const clause = cursor.next();
    if (c.dialect.syntax.queryClauses[clause.type]?.(clause, query, c)) continue;
    switch (clause.type) {
      case 'order_by_clause': {
        query.orderBy = orderBy(clause, c);
        break;
      }
      case 'offset_clause': {
        const offset = TokenCursor.of(clause);
        offset.expectKeyword('OFFSET');
        query.offset = c.expression(offset.expectNamed());
        offset.acceptOneOf('ROW', 'ROWS');
        offset.expectEnd();
        break;
      }
      case 'fetch_clause': {
        Object.assign(query, fetchFirst(clause, c));
        break;
      }
      default: {
        throw unexpected(clause);
      }
    }
  }
  return query;
}

/** `FETCH FIRST n ROWS ONLY` and `FETCH FIRST n ROWS WITH TIES`, the standard's ways to limit a query's rows. */
function fetchFirst(node: Node, c: SyntaxConverter): Pick<Query, 'limit' | 'withTies'> {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('FETCH');
  if (!cursor.acceptOneOf('FIRST', 'NEXT')) throw unexpected(cursor.peek() ?? node);
  const count = cursor.isKeyword('ROW') || cursor.isKeyword('ROWS') ? undefined : c.expression(cursor.expectNamed());
  if (!cursor.acceptOneOf('ROW', 'ROWS')) throw unexpected(cursor.peek() ?? node);
  const withTies = cursor.acceptKeyword('WITH', 'TIES');
  if (!withTies) cursor.expectKeyword('ONLY');
  cursor.expectEnd();
  const span = spanOf(node);
  return { limit: count ?? { kind: 'literal', value: 1n, ...span }, withTies: withTies || undefined };
}

function withClause(node: Node, c: SyntaxConverter): CommonTableExpression[] {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('WITH');
  const recursive = cursor.acceptKeyword('RECURSIVE');
  const ctes: CommonTableExpression[] = [];
  do {
    const cte = TokenCursor.of(cursor.expectType('common_table_expression'));
    const name = c.identifier(cte.next());
    const columnList = cte.acceptType('column_list');
    cte.expectKeyword('AS');
    cte.expectKeyword('(');
    const query = c.query(cte.expectType('select_statement'));
    cte.expectKeyword(')');
    cte.expectEnd();
    ctes.push({
      name,
      columns: columnList ? c.columnNames(columnList) : undefined,
      query,
      recursive,
      ...spanOf(cte.parent),
    });
  } while (cursor.acceptKeyword(','));
  cursor.expectEnd();
  return ctes;
}

function setOperator(cursor: TokenCursor): { operator: 'union' | 'intersect' | 'except'; all: boolean } {
  const word = cursor.acceptOneOf('UNION', 'INTERSECT', 'EXCEPT', 'MINUS');
  if (!word) throw unexpected(cursor.peek() ?? cursor.parent);
  const all = cursor.acceptKeyword('ALL');
  if (!all) cursor.acceptKeyword('DISTINCT');
  return { operator: word === 'UNION' ? 'union' : word === 'INTERSECT' ? 'intersect' : 'except', all };
}

function queryBody(node: Node, c: SyntaxConverter): QueryBody {
  const span = spanOf(node);
  switch (node.type) {
    case 'select_core':
    case 'select_clause': {
      return selectBody(node, c);
    }
    case 'values_clause': {
      return valuesBody(node, c);
    }
    case 'compound_query': {
      const left = node.childForFieldName('left') ?? namedChildren(node)[0];
      const right = node.childForFieldName('right') ?? namedChildren(node).at(-1);
      if (!left || !right || left.id === right.id) throw unexpected(node);
      const operatorTokens = node.children.filter((child) => child.id !== left.id && child.id !== right.id);
      const operator = setOperator(new TokenCursor(node, operatorTokens));
      return { kind: 'setOperation', ...operator, left: queryBody(left, c), right: queryBody(right, c), ...span };
    }
    case 'select_statement': {
      return { kind: 'nested', query: c.query(node), ...span };
    }
    case 'parenthesized_select':
    case 'parenthesized_query':
    case 'subquery': {
      const cursor = TokenCursor.of(node);
      cursor.expectKeyword('(');
      const query = c.query(cursor.expectType('select_statement'));
      cursor.expectKeyword(')');
      cursor.expectEnd();
      return { kind: 'nested', query, ...span };
    }
    default: {
      throw unexpected(node);
    }
  }
}

export function valuesBody(node: Node, c: SyntaxConverter): ValuesBody {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('VALUES');
  const rows: (Expression | undefined)[][] = [];
  do {
    // Oracle's grammar spells out each row's parentheses instead of a `row` node.
    const rowNode = cursor.acceptType('row');
    const row = rowNode ? TokenCursor.of(rowNode) : cursor;
    row.expectKeyword('(');
    const values: (Expression | undefined)[] = [];
    while (!row.acceptKeyword(')')) {
      const item = row.expectNamed();
      values.push(item.type === 'default' ? undefined : c.expression(item));
      if (!row.isKeyword(')')) row.expectKeyword(',');
    }
    if (row !== cursor) row.expectEnd();
    rows.push(values);
  } while (cursor.acceptKeyword(','));
  cursor.expectEnd();
  return { kind: 'values', rows, ...spanOf(node) };
}

// code-gauge-allow functionNcss -- One case per clause of SELECT, after the dialect's own clauses.
function selectBody(node: Node, c: SyntaxConverter): SelectBody {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('SELECT');
  const distinct = cursor.acceptKeyword('DISTINCT');
  if (!distinct) cursor.acceptKeyword('ALL');
  const select: SelectBody = {
    kind: 'select',
    distinct,
    items: [],
    from: [],
    where: undefined,
    groupBy: [],
    having: undefined,
    windows: [],
    ...spanOf(node),
  };
  do select.items.push(selectItem(cursor.next(), c));
  while (cursor.acceptKeyword(','));
  while (!cursor.done) {
    const clause = cursor.next();
    if (c.dialect.syntax.selectClauses[clause.type]?.(clause, select, c)) continue;
    switch (clause.type) {
      case 'from_clause': {
        select.from = fromClause(clause, c);
        break;
      }
      case 'where_clause': {
        select.where = singleExpression(clause, 'WHERE', c);
        break;
      }
      case 'group_by_clause': {
        select.groupBy = groupBy(clause, c);
        break;
      }
      case 'having_clause': {
        select.having = singleExpression(clause, 'HAVING', c);
        break;
      }
      case 'window_clause': {
        select.windows = windowClause(clause, c);
        break;
      }
      default: {
        throw unexpected(clause);
      }
    }
  }
  return select;
}

/** The expression of a clause made of a keyword and one expression, such as `WHERE`. */
function singleExpression(node: Node, keyword: string, c: SyntaxConverter): Expression {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword(keyword);
  const expression = c.expression(cursor.expectNamed());
  cursor.expectEnd();
  return expression;
}

export function selectItem(node: Node, c: SyntaxConverter): SelectItem {
  const span = spanOf(node);
  switch (node.type) {
    case 'all_columns':
    case 'table_columns':
    case '*': {
      return allColumns(node, c);
    }
    case 'result_column':
    case 'select_target':
    case 'select_item': {
      const cursor = TokenCursor.of(node);
      const value = cursor.next();
      if (value.type === '*' || value.type === 'all_columns') {
        cursor.expectEnd();
        return allColumns(value, c);
      }
      if (value.type === 'column_reference' && flattenChildren(value).at(-1)?.type === 'all_columns') {
        cursor.expectEnd();
        return allColumns(value, c);
      }
      const expression = c.expression(value);
      const hasAs = cursor.acceptKeyword('AS');
      const aliasNode = cursor.done ? undefined : cursor.next();
      if (hasAs && !aliasNode) throw unexpected(node);
      cursor.expectEnd();
      return { kind: 'expression', expression, alias: aliasNode ? c.identifier(aliasNode) : undefined, ...span };
    }
    default: {
      throw unexpected(node);
    }
  }
}

/** `*` or `t.*`, which the grammars spell in several ways. */
function allColumns(node: Node, c: SyntaxConverter): SelectItem {
  const parts = flattenChildren(node).filter((child) => !['.', '*', 'all_columns'].includes(child.type));
  const span = spanOf(node);
  if (parts.length === 0) return { kind: 'all', table: undefined, ...span };
  const identifiers = parts.map((part) => c.identifier(part));
  return {
    kind: 'all',
    table: { parts: identifiers, start: identifiers[0].start, end: identifiers.at(-1)?.end ?? identifiers[0].end },
    ...span,
  };
}

const SOURCE_TYPES = new Set([
  'table',
  'table_reference',
  'subquery_table',
  'derived_table',
  'parenthesized_select',
  'subquery',
  'join',
  'join_table',
  'parenthesized_join',
  'join_group',
]);

export function fromClause(node: Node, c: SyntaxConverter): TableSource[] {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('FROM');
  return sourceList(node, cursor, c);
}

/** Reads the sources that `cursor` lists, up to its end or a closing parenthesis. */
// code-gauge-allow functionCognitiveComplexity -- The four grammars shape joins differently: flat lists, nested joins and aliases outside the table node.
// code-gauge-allow functionNcss -- The four grammars shape joins differently: flat lists, nested joins and aliases outside the table node.
function sourceList(node: Node, cursor: TokenCursor, c: SyntaxConverter): TableSource[] {
  const sources: TableSource[] = [];
  while (!cursor.done && !cursor.isKeyword(')')) {
    const item = cursor.next();
    if (item.type === ',') continue;
    if (item.type === 'join_operator') {
      // SQLite's grammar lists joins side by side: an operator, a table, and the join's condition.
      const type = TokenCursor.of(item);
      if (type.acceptKeyword(',')) {
        type.expectEnd();
        sources.push(sourceWithAlias(cursor, c));
        continue;
      }
      const left = sources.pop();
      if (!left) throw unexpected(item);
      sources.push(joinRest(joinType(type), left, cursor, c, item));
      continue;
    }
    if (item.type === 'join_clause' || (item.type === 'join' && item.childForFieldName('operator'))) {
      const left = sources.pop();
      if (!left) throw unexpected(item);
      const join = TokenCursor.of(item);
      const operator = join.acceptType('join_operator');
      const typeCursor = operator ? TokenCursor.of(operator) : join;
      if (typeCursor.acceptKeyword(',')) {
        sources.push(left, sourceWithAlias(join, c));
        join.expectEnd();
        continue;
      }
      sources.push(joinRest(joinType(typeCursor), left, join, c, item));
      join.expectEnd();
      continue;
    }
    sources.push(sourceWithAlias(new TokenCursor(node, [item, ...remainingAliasTokens(cursor)]), c));
  }
  return sources;
}

/** The alias tokens that follow a source at the level of the `FROM` clause, as PostgreSQL's and Oracle's grammars put them. */
function remainingAliasTokens(cursor: TokenCursor): Node[] {
  const tokens: Node[] = [];
  if (cursor.isKeyword('AS')) tokens.push(cursor.next());
  if (isAliasNode(cursor.peek())) tokens.push(cursor.next());
  if (tokens.length > 0 && cursor.peek()?.type === 'column_list') tokens.push(cursor.next());
  return tokens;
}

function isAliasNode(node: Node | undefined): node is Node {
  return node !== undefined && (node.type === 'identifier' || node.type === 'quoted_identifier');
}

/** Reads a table source and the alias that may follow it from `cursor`. */
function sourceWithAlias(cursor: TokenCursor, c: SyntaxConverter): TableSource {
  if (cursor.isKeyword('(')) return parenthesizedJoin(cursor, c);
  const node = cursor.next();
  if (!SOURCE_TYPES.has(node.type) && !Object.hasOwn(c.dialect.syntax.tableSources, node.type)) throw unexpected(node);
  const source = c.tableSource(node);
  const hasAs = cursor.acceptKeyword('AS');
  const aliasNode = isAliasNode(cursor.peek()) ? cursor.next() : undefined;
  if (hasAs && !aliasNode) throw unexpected(cursor.peek() ?? node);
  const columnList = aliasNode ? cursor.acceptType('column_list') : undefined;
  if (!aliasNode) return source;
  const alias = c.identifier(aliasNode);
  if (source.kind === 'join' || (source.alias && source.kind !== 'derived')) throw unexpected(aliasNode);
  if (source.kind === 'table') {
    if (columnList) throw unexpected(columnList);
    return { ...source, alias, end: alias.end };
  }
  return { ...source, alias, columns: columnList ? c.columnNames(columnList) : source.columns, end: alias.end };
}

/** A join in parentheses whose parentheses Oracle's grammar puts among the tokens of the enclosing join. */
function parenthesizedJoin(cursor: TokenCursor, c: SyntaxConverter): TableSource {
  const open = cursor.next();
  const source = sourceWithAlias(cursor, c);
  if (!cursor.isKeyword(')')) throw unexpected(cursor.peek() ?? open);
  const close = cursor.next();
  if (source.kind !== 'join') throw unexpected(open);
  return { ...source, start: open.startIndex, end: close.endIndex };
}

function joinType(cursor: TokenCursor): { type: JoinType; natural: boolean } {
  const natural = cursor.acceptKeyword('NATURAL');
  let type: JoinType = 'inner';
  if (cursor.acceptKeyword('LEFT')) type = 'left';
  else if (cursor.acceptKeyword('RIGHT')) type = 'right';
  else if (cursor.acceptKeyword('FULL')) type = 'full';
  else if (cursor.acceptKeyword('CROSS')) type = 'cross';
  else cursor.acceptKeyword('INNER');
  if (type === 'left' || type === 'right' || type === 'full') cursor.acceptKeyword('OUTER');
  cursor.expectKeyword('JOIN');
  return { type, natural };
}

/** Reads the right side and condition of a join whose type is known. */
function joinRest(
  { type, natural }: { type: JoinType; natural: boolean },
  left: TableSource,
  cursor: TokenCursor,
  c: SyntaxConverter,
  at: Node
): TableSource {
  const right = sourceWithAlias(cursor, c);
  let on: Expression | undefined;
  let using: Identifier[] | undefined;
  const constraint = cursor.acceptType('join_constraint');
  const conditions = constraint ? TokenCursor.of(constraint) : cursor;
  if (conditions.acceptKeyword('ON')) on = c.expression(conditions.expectNamed());
  else if (conditions.acceptKeyword('USING')) using = c.columnNames(conditions.expectType('column_list'));
  if (constraint) conditions.expectEnd();
  if ((type === 'cross' || natural) && (on || using)) throw unexpected(at);
  if (type !== 'cross' && !natural && !on && !using) {
    throw new SqlSyntaxError('結合の条件（ON または USING）が足りません。', spanOf(at));
  }
  return { kind: 'join', type, natural, left, right, on, using, start: left.start, end: cursor.parent.endIndex };
}

/** A single table source node, without an alias that follows it outside the node. */
// code-gauge-allow functionCognitiveComplexity -- One case per table source node type across the grammars.
// code-gauge-allow functionNcss -- One case per table source node type across the grammars.
export function convertTableSource(node: Node, c: SyntaxConverter): TableSource {
  const span = spanOf(node);
  switch (node.type) {
    case 'table':
    case 'table_reference': {
      const cursor = TokenCursor.of(node);
      const name = c.objectName(cursor.expectType('qualified_name', 'object_name', 'identifier', 'quoted_identifier'));
      const hasAs = cursor.acceptKeyword('AS');
      const aliasNode = isAliasNode(cursor.peek()) ? cursor.next() : undefined;
      if (hasAs && !aliasNode) throw unexpected(cursor.peek() ?? node);
      cursor.expectEnd();
      return { kind: 'table', name, alias: aliasNode ? c.identifier(aliasNode) : undefined, ...span };
    }
    case 'subquery_table':
    case 'derived_table': {
      const cursor = TokenCursor.of(node);
      let query: Query;
      const inner = cursor.acceptType('parenthesized_query');
      if (inner) {
        const parenthesized = TokenCursor.of(inner);
        parenthesized.expectKeyword('(');
        query = c.query(parenthesized.expectType('select_statement'));
        parenthesized.expectKeyword(')');
        parenthesized.expectEnd();
      } else {
        cursor.expectKeyword('(');
        query = c.query(cursor.expectType('select_statement'));
        cursor.expectKeyword(')');
      }
      const hasAs = cursor.acceptKeyword('AS');
      const aliasNode = isAliasNode(cursor.peek()) ? cursor.next() : undefined;
      if (hasAs && !aliasNode) throw unexpected(cursor.peek() ?? node);
      const columnList = cursor.acceptType('column_list');
      cursor.expectEnd();
      return {
        kind: 'derived',
        query,
        alias: aliasNode ? c.identifier(aliasNode) : undefined,
        columns: columnList ? c.columnNames(columnList) : undefined,
        ...span,
      };
    }
    case 'parenthesized_select':
    case 'subquery': {
      const cursor = TokenCursor.of(node);
      cursor.expectKeyword('(');
      const query = c.query(cursor.expectType('select_statement'));
      cursor.expectKeyword(')');
      cursor.expectEnd();
      return { kind: 'derived', query, alias: undefined, columns: undefined, ...span };
    }
    case 'join': {
      // Oracle's grammar nests joins, with the left side in a field.
      const leftNode = node.childForFieldName('left');
      if (!leftNode) throw unexpected(node);
      const cursor = new TokenCursor(
        node,
        flattenChildren(node).filter((child) => child.id !== leftNode.id)
      );
      const left = c.tableSource(leftNode);
      // The alias of a subquery on the left follows it in the join node.
      if (left.kind === 'derived' && cursor.peek()?.type === 'identifier') left.alias = c.identifier(cursor.next());
      return joinRest(joinType(cursor), left, cursor, c, node);
    }
    case 'join_table':
    case 'parenthesized_join':
    case 'join_group': {
      return { ...joinInParentheses(node, c), ...span };
    }
    default: {
      throw unexpected(node);
    }
  }
}

/** A join in parentheses that SQLite's, PostgreSQL's and MySQL's grammars read as one node. */
function joinInParentheses(node: Node, c: SyntaxConverter): TableSource {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('(');
  const [source, ...rest] = sourceList(node, cursor, c);
  cursor.expectKeyword(')');
  cursor.expectEnd();
  if (!source || rest.length > 0 || source.kind !== 'join') throw unexpected(node);
  return source;
}

function groupBy(node: Node, c: SyntaxConverter): Expression[] {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('GROUP');
  cursor.expectKeyword('BY');
  const expressions: Expression[] = [];
  do {
    let item = cursor.expectNamed();
    if (item.type === 'ordering_term') {
      // MySQL's grammar reads a grouping term as an ordering term.
      const term = TokenCursor.of(item);
      item = term.expectNamed();
      term.expectEnd();
    }
    expressions.push(c.expression(item));
  } while (cursor.acceptKeyword(','));
  cursor.expectEnd();
  return expressions;
}

export function orderBy(node: Node, c: SyntaxConverter): OrderingTerm[] {
  const cursor = TokenCursor.of(node);
  cursor.expectKeyword('ORDER');
  cursor.expectKeyword('BY');
  const terms: OrderingTerm[] = [];
  do {
    const term = cursor.expectType('ordering_term');
    const termCursor = TokenCursor.of(term);
    const expression = c.expression(termCursor.expectNamed());
    const descending = termCursor.acceptOneOf('ASC', 'DESC') === 'DESC';
    let nullsFirst: boolean | undefined;
    if (termCursor.acceptKeyword('NULLS')) {
      const position = termCursor.acceptOneOf('FIRST', 'LAST');
      if (!position) throw unexpected(termCursor.peek() ?? term);
      nullsFirst = position === 'FIRST';
    }
    termCursor.expectEnd();
    terms.push({ expression, descending, nullsFirst, ...spanOf(term) });
  } while (cursor.acceptKeyword(','));
  cursor.expectEnd();
  return terms;
}

function windowClause(node: Node, c: SyntaxConverter): NamedWindow[] {
  const cursor = TokenCursor.of(node, new Set(['named_window']));
  cursor.expectKeyword('WINDOW');
  const windows: NamedWindow[] = [];
  do {
    const nameNode = cursor.next();
    const name = c.identifier(nameNode);
    cursor.expectKeyword('AS');
    cursor.expectKeyword('(');
    const window = windowSpecification(cursor, c, spanOf(nameNode));
    cursor.expectKeyword(')');
    windows.push({ name, window, start: name.start, end: window.end });
  } while (cursor.acceptKeyword(','));
  cursor.expectEnd();
  return windows;
}

const WINDOW_PARTS: ReadonlySet<string> = new Set([
  'window_definition',
  'partition_by_clause',
  'frame_clause',
  'frame_bound',
]);

/** The `OVER` of a call: a window's name, or its definition in parentheses. */
export function windowOver(cursor: TokenCursor, c: SyntaxConverter): WindowSpecification {
  const over = cursor.peek();
  cursor.expectKeyword('OVER');
  const start = over?.startIndex ?? 0;
  const specification = cursor.acceptType('window_specification');
  if (specification) {
    const inner = TokenCursor.of(specification, WINDOW_PARTS);
    inner.expectKeyword('(');
    const window = windowSpecification(inner, c, spanOf(specification));
    inner.expectKeyword(')');
    inner.expectEnd();
    return window;
  }
  if (cursor.acceptKeyword('(')) {
    const definition = cursor.acceptType('window_definition');
    const inner = definition ? TokenCursor.of(definition, WINDOW_PARTS) : cursor;
    const window = windowSpecification(inner, c, definition ? spanOf(definition) : { start, end: start });
    if (definition) inner.expectEnd();
    cursor.expectKeyword(')');
    return window;
  }
  const name = c.identifier(cursor.next());
  return { base: name, partitionBy: [], orderBy: [], frame: undefined, start: name.start, end: name.end };
}

/** Reads a window's definition from `cursor` up to the closing parenthesis, which it leaves unread. */
function windowSpecification(cursor: TokenCursor, c: SyntaxConverter, span: Span): WindowSpecification {
  const window: WindowSpecification = { base: undefined, partitionBy: [], orderBy: [], frame: undefined, ...span };
  const definition = cursor.acceptType('window_definition');
  const inner = definition ? TokenCursor.of(definition, WINDOW_PARTS) : cursor;
  const first = inner.peek();
  if (isAliasNode(first) && !['PARTITION', 'ORDER', 'ROWS', 'RANGE', 'GROUPS'].includes(first.text.toUpperCase())) {
    window.base = c.identifier(inner.next());
  }
  if (inner.acceptKeyword('PARTITION')) {
    inner.expectKeyword('BY');
    do window.partitionBy.push(c.expression(inner.expectNamed()));
    while (inner.acceptKeyword(','));
  }
  const order = inner.acceptType('order_by_clause');
  if (order) window.orderBy = orderBy(order, c);
  const units = inner.acceptOneOf('ROWS', 'RANGE', 'GROUPS');
  if (units) window.frame = frame(units, inner, c);
  if (definition) inner.expectEnd();
  return window;
}

function frame(units: string, cursor: TokenCursor, c: SyntaxConverter): WindowFrame {
  const between = cursor.acceptKeyword('BETWEEN');
  const start = frameBound(cursor, c);
  let end: FrameBound = { kind: 'currentRow' };
  if (between) {
    cursor.expectKeyword('AND');
    end = frameBound(cursor, c);
  }
  if (cursor.isKeyword('EXCLUDE')) throw unexpected(cursor.next());
  return { units: units === 'ROWS' ? 'rows' : units === 'RANGE' ? 'range' : 'groups', start, end };
}

function frameBound(cursor: TokenCursor, c: SyntaxConverter): FrameBound {
  if (cursor.acceptKeyword('UNBOUNDED', 'PRECEDING')) return { kind: 'unboundedPreceding' };
  if (cursor.acceptKeyword('UNBOUNDED', 'FOLLOWING')) return { kind: 'unboundedFollowing' };
  if (cursor.acceptKeyword('CURRENT', 'ROW')) return { kind: 'currentRow' };
  const offset = c.expression(cursor.expectNamed());
  if (cursor.acceptKeyword('PRECEDING')) return { kind: 'preceding', offset };
  cursor.expectKeyword('FOLLOWING');
  return { kind: 'following', offset };
}
