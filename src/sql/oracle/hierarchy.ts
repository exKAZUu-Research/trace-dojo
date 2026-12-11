import type {
  ColumnExpression,
  CommonTableExpression,
  Expression,
  FunctionCall,
  Identifier,
  OrderingTerm,
  Query,
  SelectBody,
  SelectItem,
  Span,
  TableSource,
} from '../ast';
import type { SyntaxConverter, SyntaxNode } from '../convert/converter';
import { SqlSyntaxError } from '../convert/syntaxError';
import { spanOf, TokenCursor, unexpected } from '../convert/tokens';
import { callOf } from './syntax';

// Oracle's hierarchical queries (`START WITH ... CONNECT BY PRIOR ...`), rewritten into a recursive common table: the
// rows of `START WITH` are level 1, and each level adds the rows that `CONNECT BY` connects to a row of the level
// before, reading `PRIOR` columns from that row.

/** The function behind `PRIOR x`, which the rewrite replaces with the parent row's `x`. */
const PRIOR = 'PRIOR OF';

interface Hierarchy {
  start: Expression | undefined;
  connect: Expression | undefined;
  span: Span;
}

const hierarchies = new WeakMap<SelectBody, Hierarchy>();

/** `START WITH condition` and `CONNECT BY condition`, which Oracle's grammar reads as hierarchical clauses. */
export function hierarchicalClause(node: SyntaxNode, select: SelectBody, c: SyntaxConverter): boolean {
  const cursor = TokenCursor.of(node);
  const hierarchy = hierarchies.get(select) ?? { start: undefined, connect: undefined, span: spanOf(node) };
  if (cursor.acceptKeyword('START', 'WITH')) {
    if (hierarchy.start) throw unexpected(node);
    hierarchy.start = c.expression(cursor.expectNamed());
  } else {
    cursor.expectKeyword('CONNECT');
    cursor.expectKeyword('BY');
    if (cursor.isKeyword('NOCYCLE')) throw unexpected(cursor.next());
    if (hierarchy.connect) throw unexpected(node);
    hierarchy.connect = c.expression(cursor.expectNamed());
  }
  cursor.expectEnd();
  hierarchy.span = {
    start: Math.min(hierarchy.span.start, node.startIndex),
    end: Math.max(hierarchy.span.end, node.endIndex),
  };
  hierarchies.set(select, hierarchy);
  return true;
}

/** Whether an expression is `PRIOR x`, which only a hierarchical query reads. */
export function isPrior(expression: Expression): boolean {
  return expression.kind === 'function' && expression.name === PRIOR;
}

/** `PRIOR x`, the value of `x` in the parent row. */
export function priorExpression(node: SyntaxNode, c: SyntaxConverter): Expression | undefined {
  const operator = node.childForFieldName('operator');
  const operand = node.childForFieldName('operand');
  if (operator?.text.toUpperCase() !== 'PRIOR' || !operand) return undefined;
  return callOf(PRIOR, [c.expression(operand)], spanOf(operator), spanOf(node));
}

/** The name of the column that orders the rows of a hierarchy, each followed by its descendants. */
const SIBLING_ORDER: Identifier = { text: 'SIBLING ORDER', quoted: true, start: 0, end: 0 };

const siblingOrders = new WeakMap<SelectBody, OrderingTerm[]>();

/** The terms of every `ORDER SIBLINGS BY` in a tree, which the rewrites place outside it. */
export function siblingTermsIn(tree: unknown): Expression[] {
  if (Array.isArray(tree)) return tree.flatMap(siblingTermsIn);
  if (!tree || typeof tree !== 'object') return [];
  const terms = siblingOrders.get(tree as SelectBody)?.map((term) => term.expression) ?? [];
  return [...terms, ...Object.values(tree).flatMap(siblingTermsIn)];
}

/** `ORDER SIBLINGS BY terms`, which orders the rows of a level under their parent, keeping the hierarchy's order. */
export function orderSiblingsBy(node: SyntaxNode, query: Query, c: SyntaxConverter): boolean {
  const cursor = TokenCursor.of(node);
  if (!cursor.acceptKeyword('ORDER', 'SIBLINGS', 'BY')) return false;
  if (query.body.kind !== 'select') throw unexpected(node);
  if (!hierarchies.has(query.body))
    throw new SqlSyntaxError('ORDER SIBLINGS BY には CONNECT BY も書いてください。', spanOf(node));
  const terms: OrderingTerm[] = [];
  do {
    const term = TokenCursor.of(cursor.expectType('ordering_term'));
    const expression = c.expression(term.expectNamed());
    const descending = term.acceptOneOf('ASC', 'DESC') === 'DESC';
    let nullsFirst: boolean | undefined;
    if (term.acceptKeyword('NULLS')) nullsFirst = term.acceptOneOf('FIRST', 'LAST') === 'FIRST';
    term.expectEnd();
    terms.push({ expression, descending, nullsFirst, ...spanOf(term.parent) });
  } while (cursor.acceptKeyword(','));
  cursor.expectEnd();
  siblingOrders.set(query.body, terms);
  const span = spanOf(node);
  query.orderBy = [
    { expression: column(SIBLING_ORDER, undefined, span), descending: false, nullsFirst: undefined, ...span },
  ];
  return true;
}

/** The names the rewrite reads a hierarchy's rows by. */
interface Names {
  /** The source's name or alias, which the select list and the conditions read the child row by. */
  child: Identifier;
  /** The parent row in the recursive member. */
  parent: Identifier;
  /** The recursive common table. */
  table: Identifier;
  span: Span;
}

/** A column of the recursive table that carries a value from parent to child: a path, or a parent row's value. */
interface Carried {
  alias: Identifier;
  /** The value in a row of `START WITH`. */
  anchor: Expression;
  /** The value in a child row, which may read the parent row's. */
  step: Expression;
}

/**
 * Rewrites a SELECT with `START WITH` or `CONNECT BY` into a SELECT from a derived table that holds the recursive common
 * table, which keeps the source's name or alias so that the select list reads it as before. `overDual` tells whether
 * the source is Oracle's DUAL.
 */
export function rewriteHierarchy(original: SelectBody, select: SelectBody, overDual: boolean): SelectBody {
  const hierarchy = hierarchies.get(original);
  if (!hierarchy) return select;
  const { span, connect } = hierarchy;
  const [source, ...others] = select.from;
  if (!connect) throw new SqlSyntaxError('START WITH には CONNECT BY も書いてください。', span);
  // Without PRIOR every row of a level connects to every row of the level before, which only over DUAL's one row is
  // a single chain, in depth-first order already.
  if (!source || others.length > 0 || source.kind === 'join' || (!containsPrior(connect) && !overDual)) {
    throw new SqlSyntaxError('この CONNECT BY の書き方は、この採点環境では使えません。', span);
  }
  const names: Names = {
    child:
      source.alias ??
      (source.kind === 'table' ? source.name.parts.at(-1) : undefined) ??
      quoted('CONNECT BY ROW', span),
    parent: quoted('CONNECT BY PRIOR', span),
    table: quoted('CONNECT BY', span),
    span,
  };
  const carried: Carried[] = [];
  const replaceCarried = (expression: Expression): Expression =>
    mapTree(expression, (node) => carriedColumn(node, carried, names));
  const expressions = select.items.map((entry) =>
    entry.kind === 'expression' ? { ...entry, expression: replaceCarried(entry.expression) } : entry
  );
  const where = select.where && replaceCarried(select.where);
  const siblings = siblingOrder(original, select.items, connect);
  const added = [{ text: 'LEVEL', quoted: false, ...span }, ...carried.map(({ alias }) => alias)];
  if (siblings) added.push(SIBLING_ORDER);
  const items = expressions.map((entry) => (entry.kind === 'all' ? { ...entry, except: added } : entry));
  const columns = hierarchyColumns(names, carried, siblings);
  const asChild = (expression: Expression): Expression => qualify(expression, names);
  const anchor = selectOf(columns.anchor, [source], hierarchy.start && asChild(hierarchy.start), span);
  const join: TableSource = {
    kind: 'join',
    type: 'inner',
    natural: false,
    left: source,
    right: tableOf(names.table, names.parent, span),
    on: asChild(connect),
    using: undefined,
    ...span,
  };
  const cte: CommonTableExpression = {
    name: names.table,
    columns: undefined,
    query: queryOf({
      kind: 'setOperation',
      operator: 'union',
      all: true,
      left: anchor,
      right: selectOf(columns.step, [join], undefined, span),
      ...span,
    }),
    recursive: true,
    ...span,
  };
  const all: SelectItem = { kind: 'all', table: undefined, ...span };
  // Oracle returns each row followed by its descendants, which the recursive common table yields level by level.
  const hierarchicalOrder: OrderingTerm[] = siblings
    ? [{ expression: column(SIBLING_ORDER, undefined, span), descending: false, nullsFirst: undefined, ...span }]
    : [];
  const derived: TableSource = {
    kind: 'derived',
    query: {
      ...queryOf(selectOf([all], [tableOf(names.table, names.table, span)], undefined, span)),
      with: [cte],
      orderBy: hierarchicalOrder,
    },
    alias: names.child,
    columns: undefined,
    ...span,
  };
  return { ...select, items, from: [derived], where };
}

/**
 * The column that carries the value of a `SYS_CONNECT_BY_PATH` or `PRIOR` call, added to `carried`, or `undefined` for
 * other expressions.
 */
function carriedColumn(node: Expression, carried: Carried[], names: Names): Expression | undefined {
  if (
    node.kind === 'column' &&
    !node.table &&
    !node.name.quoted &&
    /^CONNECT_BY_IS(LEAF|CYCLE)$/i.test(node.name.text)
  ) {
    throw new SqlSyntaxError(`「${node.name.text}」は、この採点環境では使えません。`, node);
  }
  if (node.kind !== 'function' || (node.name !== 'SYS_CONNECT_BY_PATH' && node.name !== PRIOR)) return undefined;
  const alias = quoted(`CONNECT BY VALUE ${carried.length + 1}`, names.span);
  carried.push({ alias, ...(node.name === PRIOR ? priorValue(node, names) : pathValue(node, alias, names)) });
  return column(alias, undefined, node);
}

function quoted(text: string, span: Span): Identifier {
  return { text, quoted: true, start: span.start, end: span.end };
}

function tableOf(name: Identifier, alias: Identifier, span: Span): TableSource {
  return { kind: 'table', name: { parts: [name], ...span }, alias, ...span };
}

/** `SYS_CONNECT_BY_PATH(x, separator)`, which the common table accumulates level by level. */
function pathValue(call: FunctionCall, alias: Identifier, names: Names): Omit<Carried, 'alias'> {
  if (call.arguments.length !== 2) throw new SqlSyntaxError('SYS_CONNECT_BY_PATH の引数は2つです。', call);
  const segment = concat(call.arguments[1], qualify(call.arguments[0], names));
  return { anchor: segment, step: concat(column(alias, names.parent, names.span), segment) };
}

/** `PRIOR x` outside `CONNECT BY`: the parent row's `x`, null in a row of `START WITH`. */
function priorValue(call: FunctionCall, names: Names): Omit<Carried, 'alias'> {
  // `NULLIF(x, x)` is null with the kind of `x`, which date arithmetic on the column depends on.
  const value = qualify(call.arguments[0], names);
  return { anchor: callOf('NULLIF', [value, value], names.span, names.span), step: qualify(call, names) };
}

/**
 * The columns the anchor and the recursive member add to the source's: `LEVEL`, each carried value, and, given `siblings`, the
 * positions of the row and its ancestors among their siblings, in the order of `siblings` or else of the source.
 */
function hierarchyColumns(
  names: Names,
  carried: readonly Carried[],
  siblings: readonly OrderingTerm[] | undefined
): { anchor: SelectItem[]; step: SelectItem[] } {
  const { child, parent, span } = names;
  const levelName: Identifier = { text: 'LEVEL', quoted: false, ...span };
  const one: Expression = { kind: 'literal', value: 1n, ...span };
  const childColumns: SelectItem = { kind: 'all', table: { parts: [child], ...span }, ...span };
  const anchor: SelectItem[] = [childColumns, item(one, levelName)];
  const step: SelectItem[] = [
    childColumns,
    item({ kind: 'binary', operator: '+', left: column(levelName, parent, span), right: one, ...span }, levelName),
  ];
  for (const value of carried) {
    anchor.push(item(value.anchor, value.alias));
    step.push(item(value.step, value.alias));
  }
  if (siblings) {
    const parentOrder = column(SIBLING_ORDER, parent, span);
    anchor.push(item(siblingPosition([], siblings, names), SIBLING_ORDER));
    step.push(item(concat(parentOrder, siblingPosition([parentOrder], siblings, names)), SIBLING_ORDER));
  }
  return { anchor, step };
}

/**
 * The terms that order siblings, or `undefined` where the rows need no ordering: without PRIOR the source is DUAL,
 * whose levels need no ordering key, which grows as the depth squared.
 */
function siblingOrder(
  original: SelectBody,
  items: readonly SelectItem[],
  connect: Expression
): OrderingTerm[] | undefined {
  const terms = siblingOrders.get(original);
  if (terms) return terms.map((term) => ({ ...term, expression: siblingTerm(term.expression, items) }));
  return containsPrior(connect) ? [] : undefined;
}

/**
 * A term of `ORDER SIBLINGS BY` as the source's rows read it: a position or an alias is the select-list item's
 * expression, as ORDER BY reads them.
 */
function siblingTerm(expression: Expression, items: readonly SelectItem[]): Expression {
  let resolved = expression;
  if (expression.kind === 'literal' && typeof expression.value === 'bigint') {
    const position = Number(expression.value);
    const item = items[position - 1];
    // A star before the position would shift the columns it counts, which are not known here.
    if (item?.kind !== 'expression' || items.slice(0, position).some((entry) => entry.kind === 'all')) {
      throw new SqlSyntaxError('この ORDER SIBLINGS BY の書き方は、この採点環境では使えません。', expression);
    }
    resolved = item.expression;
  } else if (expression.kind === 'column' && !expression.table) {
    resolved = aliasedExpression(items, expression.name) ?? expression;
  }
  mapTree(resolved, (node) => {
    // Oracle rejects LEVEL and PRIOR here (ORA-00976).
    if (isLevel(node) || isPrior(node))
      throw new SqlSyntaxError('ORDER SIBLINGS BY には LEVEL や PRIOR を使えません。', node);
    // The terms join the hierarchy after the statement's rewrites, which a subquery in them would miss.
    if (NESTED_QUERIES.has(node.kind)) {
      throw new SqlSyntaxError('ORDER SIBLINGS BY の副問い合わせは、この採点環境では使えません。', node);
    }
    return;
  });
  return resolved;
}

/** The expression of the select-list item that `name` is the alias of, if any. */
function aliasedExpression(items: readonly SelectItem[], name: Identifier): Expression | undefined {
  for (const item of items) {
    if (item.kind !== 'expression' || !item.alias) continue;
    if (oracleName(item.alias) === oracleName(name)) return item.expression;
  }
  return undefined;
}

/** A name as Oracle reads it: upper case unless quoted. */
function oracleName({ text, quoted }: Identifier): string {
  return quoted ? text : text.toUpperCase();
}

/** A row's position among its siblings, as fixed-width text that sorts as the number does. */
function siblingPosition(partition: Expression[], siblings: readonly OrderingTerm[], names: Names): Expression {
  const { span } = names;
  const rowNumber: FunctionCall = {
    ...callOf('ROW_NUMBER', [], span, span),
    over: {
      base: undefined,
      partitionBy: partition,
      orderBy: siblings.map((term) => ({ ...term, expression: qualify(term.expression, names) })),
      frame: undefined,
      ...span,
    },
  };
  const width: Expression = { kind: 'literal', value: 10n, ...span };
  return callOf('LPAD', [rowNumber, width, { kind: 'literal', value: '0', ...span }], span, span);
}

function item(expression: Expression, alias: Identifier): SelectItem {
  return { kind: 'expression', expression, alias, start: expression.start, end: expression.end };
}

function column(name: Identifier, table: Identifier | undefined, { start, end }: Span): ColumnExpression {
  return { kind: 'column', table: table && { parts: [table], start, end }, name: { ...name, start, end }, start, end };
}

function concat(left: Expression, right: Expression): Expression {
  return { kind: 'binary', operator: '||', left, right, start: left.start, end: right.end };
}

/**
 * Reads an expression of `CONNECT BY`, `START WITH` or `ORDER SIBLINGS BY` in the recursive member: unqualified columns
 * are the child row's, `PRIOR x` reads `x` from the parent row, and `LEVEL` is the child's level.
 */
function qualify(expression: Expression, { child, parent, span }: Names): Expression {
  return mapTree(expression, (node) => {
    if (node.kind === 'function' && node.name === PRIOR) {
      return mapTree(node.arguments[0], (inner) =>
        inner.kind === 'column' && !isLevel(inner) ? column(inner.name, parent, inner) : undefined
      );
    }
    if (isLevel(node)) {
      const one: Expression = { kind: 'literal', value: 1n, start: node.start, end: node.end };
      const parentLevel = column({ text: 'LEVEL', quoted: false, ...span }, parent, node);
      return { kind: 'binary', operator: '+', left: parentLevel, right: one, start: node.start, end: node.end };
    }
    // ROWNUM stays unqualified, which the statement's check refuses as unsupported.
    const rownum = node.kind === 'column' && !node.name.quoted && node.name.text.toUpperCase() === 'ROWNUM';
    if (node.kind === 'column' && !node.table && !rownum) return column(node.name, child, node);
    return;
  });
}

function containsPrior(expression: Expression): boolean {
  let found = false;
  mapTree(expression, (node) => {
    if (node.kind === 'function' && node.name === PRIOR) found = true;
    return;
  });
  return found;
}

function isLevel(expression: Expression): boolean {
  return (
    expression.kind === 'column' &&
    !expression.table &&
    !expression.name.quoted &&
    expression.name.text.toUpperCase() === 'LEVEL'
  );
}

const NESTED_QUERIES = new Set(['subquery', 'exists', 'inQuery', 'quantified']);

/** Replaces the expressions for which `replace` gives one, outside subqueries, which have their own rows. */
function mapTree(expression: Expression, replace: (node: Expression) => Expression | undefined): Expression {
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit);
    if (typeof value !== 'object' || value === null || Object.getPrototypeOf(value) !== Object.prototype) return value;
    const node = value as Expression;
    const replaced = typeof node.kind === 'string' ? replace(node) : undefined;
    if (replaced) return replaced;
    // The operand of `IN` and of a quantified comparison is outside their subquery.
    if (NESTED_QUERIES.has(node.kind)) return 'operand' in node ? { ...node, operand: visit(node.operand) } : node;
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, visit(inner)]));
  };
  return visit(expression) as Expression;
}

function selectOf(items: SelectItem[], from: TableSource[], where: Expression | undefined, span: Span): SelectBody {
  return { kind: 'select', distinct: false, items, from, where, groupBy: [], having: undefined, windows: [], ...span };
}

function queryOf(body: Query['body']): Query {
  return { with: [], body, orderBy: [], offset: undefined, limit: undefined, start: body.start, end: body.end };
}
