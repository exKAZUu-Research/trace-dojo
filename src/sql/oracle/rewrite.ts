import { holdsForOrder } from '../../interpreter/comparison';
import type {
  ColumnExpression,
  DerivedTable,
  Expression,
  FunctionCall,
  Identifier,
  Join,
  Query,
  SelectBody,
  SelectItem,
  Span,
  Statement,
  TableSource,
} from '../ast';
import { SqlSyntaxError } from '../convert/syntaxError';
import type { SqlSemantics } from '../dialect';
import { CURRENT_VALUE, NEXT_VALUE } from './functions';
import { isPrior, rewriteHierarchy } from './hierarchy';

// Oracle constructs that the shared AST expresses without nodes of their own: the `DUAL` table, `(+)` outer joins,
// `ROWNUM`, and nested aggregates. The converter rewrites each statement's tree into the shared constructs that mean the
// same, after checking what Oracle rejects that the shared runtime would accept.

// A mark is kept on the column's name, which a converter copying the column (as parentheses do) keeps.
const outerJoinColumns = new WeakSet<Identifier>();

/** Marks a column written with `(+)`. */
export function markOuterJoinColumn(column: ColumnExpression): ColumnExpression {
  outerJoinColumns.add(column.name);
  return column;
}

export function isMarked(node: unknown): boolean {
  const column = node as Expression;
  return column.kind === 'column' && outerJoinColumns.has(column.name);
}

/** Window functions that Oracle computes only over an ordered window. */
const ORDERED_WINDOW_FUNCTIONS = new Set([
  'ROW_NUMBER',
  'RANK',
  'DENSE_RANK',
  'PERCENT_RANK',
  'CUME_DIST',
  'NTILE',
  'LAG',
  'LEAD',
]);

/** What the rewrites read besides the tree: the dialect's semantics and the source text of a span of the statement. */
export interface Rewriting {
  semantics: SqlSemantics;
  sourceText: (span: Span) => string;
}

export function rewriteStatement(statement: Statement, rewriting: Rewriting): Statement {
  check(statement);
  checkSequenceReferences(statement);
  const rewritten = rewrite(statement, rewriting);
  // The outer joins unmark the columns they use, so a mark left anywhere, even on a node a rewrite rebuilt, is misplaced.
  const outerJoinColumn = findNode([rewritten, statement], (node) => isMarked(node));
  if (outerJoinColumn) {
    throw new SqlSyntaxError('(+) は、WHERE の AND でつないだ条件の中でだけ使えます。', outerJoinColumn as Span);
  }
  // Oracle reserves the unquoted name, so a ROWNUM left after the rewrites is the pseudo-column in a place they skip.
  const rownumLeft = findNode(rewritten, (node) => isRownum(node as Expression));
  if (rownumLeft) throw unsupportedRownum(rownumLeft as Span);
  const prior = findNode(rewritten, (node) => isPrior(node as Expression));
  if (prior) throw new SqlSyntaxError('この PRIOR の書き方は、この採点環境では使えません。', prior as Span);
  return rewritten;
}

/**
 * Rejects what reads a sequence differently from Oracle, which gives every reference in a row the one value that
 * `NEXTVAL` takes for the row: a second `NEXTVAL`, a `CURRVAL` written before it, and any other reference in a group
 * such as `INSERT ALL`, whose statements each run over all the rows.
 */
function checkSequenceReferences(statement: Statement): void {
  const references = new Map<unknown, FunctionCall[]>();
  findNode(statement, (node) => {
    const call = node as Expression;
    if (call.kind === 'function' && (call.name === NEXT_VALUE || call.name === CURRENT_VALUE)) {
      const key = call.arguments[0].kind === 'literal' ? call.arguments[0].value : undefined;
      references.set(key, [...(references.get(key) ?? []), call]);
    }
    return false;
  });
  for (const calls of references.values()) {
    const advanced = statement.kind === 'group' && calls.length > 1 ? calls : calls.slice(1);
    if (advanced.some((call) => call.name === NEXT_VALUE)) {
      throw new SqlSyntaxError(
        '1つの文で NEXTVAL と同じ順序の値をこのように読む書き方は、この採点環境では使えません。',
        calls[1]
      );
    }
  }
}

/** Rejects what Oracle rejects in a tree that the shared runtime would run. */
export function check(tree: unknown): void {
  findNode(tree, (node) => {
    const expression = node as Expression;
    if (
      expression.kind === 'function' &&
      expression.over &&
      ORDERED_WINDOW_FUNCTIONS.has(expression.name) &&
      !expression.over.base &&
      expression.over.orderBy.length === 0
    ) {
      throw new SqlSyntaxError(
        `ウィンドウ関数「${expression.name}」の OVER には ORDER BY を書いてください。`,
        expression
      );
    }
    const select = node as SelectBody;
    if (
      select.kind === 'select' &&
      select.items.length > 1 &&
      select.items.some((item) => item.kind === 'all' && !item.table)
    ) {
      throw new SqlSyntaxError('* にほかの列を並べるときは、表の名前を付けて「表.*」と書いてください。', select);
    }
    if (expression.kind === 'case') {
      checkSameTypes(
        [...expression.branches.map((branch) => branch.result), expression.else],
        'CASE の結果',
        expression
      );
    }
    if (expression.kind === 'function' && expression.name === 'COALESCE') {
      checkSameTypes(expression.arguments, 'COALESCE の引数', expression);
    }
    return false;
  });
}

/** Oracle rejects a CASE or COALESCE that mixes numbers and text; literals show their types before the query runs. */
function checkSameTypes(expressions: readonly (Expression | undefined)[], what: string, span: Span): void {
  const kinds = new Set(
    expressions.flatMap((expression) => {
      if (expression?.kind !== 'literal' || expression.type || expression.value === null || expression.value === '')
        return [];
      return [
        typeof expression.value === 'string' ? 'text' : typeof expression.value === 'boolean' ? 'boolean' : 'number',
      ];
    })
  );
  if (kinds.size > 1) throw new SqlSyntaxError(`${what}の型がそろっていません。`, span);
}

/**
 * Calls `test` on every object of the tree, depth first, and returns the first for which it returns true, not looking
 * inside objects for which `skip` returns true.
 */
function findNode(
  tree: unknown,
  test: (node: object) => boolean,
  skip: (node: object) => boolean = () => false
): object | undefined {
  if (Array.isArray(tree)) {
    for (const item of tree) {
      const found = findNode(item, test, skip);
      if (found) return found;
    }
    return undefined;
  }
  if (!tree || typeof tree !== 'object') return undefined;
  if (test(tree)) return tree;
  if (skip(tree)) return undefined;
  return findNode(Object.values(tree), test, skip);
}

/** Whether a node holds a query of its own, whose aggregates do not belong to the query around it. */
function isNestedQuery(node: object): boolean {
  const { kind } = node as { kind?: unknown };
  return kind === 'subquery' || kind === 'exists' || kind === 'inQuery' || kind === 'quantified' || kind === 'derived';
}

/** Whether a value is a node of the tree, which the rewrites copy, rather than a value such as a decimal. */
function isPlainObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

/** Rewrites the tree from the leaves up, so that a query is rewritten after the queries inside it. */
function rewrite<T>(tree: T, rewriting: Rewriting, done = new WeakMap<object, unknown>()): T {
  if (Array.isArray(tree)) return tree.map((item: unknown) => rewrite(item, rewriting, done)) as T;
  if (!isPlainObject(tree) || isMarked(tree)) return tree;
  // A converter may put one subtree in several places, as MERGE does with its source; it is rewritten once, since the
  // outer joins unmark the columns they use.
  if (done.has(tree)) return done.get(tree) as T;
  const rewritten = rewriteNode(tree, rewriting, done);
  done.set(tree, rewritten);
  return rewritten;
}

function rewriteNode<T extends object>(tree: T, rewriting: Rewriting, done: WeakMap<object, unknown>): T {
  const copy = Object.fromEntries(
    Object.entries(tree).map(([key, value]) => [key, rewrite(value, rewriting, done)])
  ) as T & { kind?: string };
  const { semantics } = rewriting;
  if (copy.kind === 'table') return dualTable(copy as unknown as TableSource, semantics) as T;
  if (copy.kind === 'select') {
    const original = tree as unknown as SelectBody;
    const overDual = original.from.length === 1 && isDual(original.from[0], semantics);
    const rewritten = rewriteSelect(rewriteHierarchy(original, copy as unknown as SelectBody, overDual), semantics);
    return keepItemNames(original, rewritten, rewriting) as T;
  }
  // The rewrite of nested aggregates leaves the ORDER BY only the output to read, not the source's columns.
  const { body, orderBy = [] } = tree as Partial<Query>;
  if (body?.kind === 'select' && hasNestedAggregate(body, semantics)) {
    const outputs = new Set(
      body.items.map((item) => (item.kind === 'expression' && item.alias ? keyOf(item.alias, semantics) : ''))
    );
    const isSource = (node: object): boolean =>
      (node as Expression).kind === 'column' && !outputs.has(keyOf((node as ColumnExpression).name, semantics));
    const term = orderBy.find(({ expression }) => findNode(expression, isSource, isNestedQuery));
    if (term)
      throw new SqlSyntaxError('集約関数を入れ子にした問い合わせの ORDER BY は、この採点環境では使えません。', term);
  }
  return copy;
}

/**
 * Names each unaliased item that a rewrite turned into a column reference by the text it was written as, as Oracle
 * names it, instead of by the column it now reads.
 */
function keepItemNames(original: SelectBody, rewritten: SelectBody, { semantics, sourceText }: Rewriting): SelectBody {
  if (original.items.length !== rewritten.items.length) return rewritten;
  const items = rewritten.items.map((item, index): SelectItem => {
    const written = original.items[index];
    if (item.kind !== 'expression' || item.alias || item.expression.kind !== 'column') return item;
    if (written.kind !== 'expression' || written.expression.kind === 'column') return item;
    const text = semantics.expressionColumnName(written.expression, sourceText(written.expression));
    return { ...item, alias: { text, quoted: true, start: item.start, end: item.end } };
  });
  return { ...rewritten, items };
}

function rewriteSelect(select: SelectBody, semantics: SqlSemantics): SelectBody {
  return nestedAggregates(rownum(outerJoins(select, semantics), semantics), semantics);
}

/** `DUAL`, Oracle's table of one row and the column `DUMMY`. */
function dualTable(source: TableSource, semantics: SqlSemantics): TableSource {
  if (source.kind !== 'table' || !isDual(source, semantics)) return source;
  const [name] = source.name.parts;
  const span: Span = { start: source.start, end: source.end };
  const dummy: SelectItem = {
    kind: 'expression',
    expression: { kind: 'literal', value: 'X', ...span },
    alias: { text: 'DUMMY', quoted: false, ...span },
    ...span,
  };
  return derived(selectOf([dummy], [], undefined, span), source.alias ?? name, span);
}

/** Whether a source is Oracle's `DUAL` table. */
export function isDual(source: TableSource, semantics: SqlSemantics): boolean {
  return source.kind === 'table' && source.name.parts.length === 1 && keyOf(source.name.parts[0], semantics) === 'DUAL';
}

function keyOf(identifier: Identifier, semantics: SqlSemantics): string {
  return semantics.identifierKey(semantics.identifierName(identifier));
}

function selectOf(items: SelectItem[], from: TableSource[], where: Expression | undefined, span: Span): SelectBody {
  return { kind: 'select', distinct: false, items, from, where, groupBy: [], having: undefined, windows: [], ...span };
}

function queryOf(body: SelectBody, limit: Expression | undefined): Query {
  return { with: [], body, orderBy: [], offset: undefined, limit, start: body.start, end: body.end };
}

function derived(body: SelectBody, alias: Identifier | undefined, span: Span, limit?: Expression): DerivedTable {
  return { kind: 'derived', query: queryOf(body, limit), alias, columns: undefined, ...span };
}

function conjuncts(condition: Expression | undefined): Expression[] {
  if (!condition) return [];
  if (condition.kind === 'binary' && condition.operator === 'and') {
    return [...conjuncts(condition.left), ...conjuncts(condition.right)];
  }
  return [condition];
}

function conjunction(conditions: readonly Expression[]): Expression | undefined {
  let result: Expression | undefined;
  for (const right of conditions) {
    result = result
      ? { kind: 'binary', operator: 'and', left: result, right, start: result.start, end: right.end }
      : right;
  }
  return result;
}

/** The columns of an expression that `(+)` marks; those of inner queries were rewritten already. */
function markedColumns(expression: Expression): ColumnExpression[] {
  const found: ColumnExpression[] = [];
  findNode(expression, (node) => {
    if (isMarked(node)) found.push(node as ColumnExpression);
    return false;
  });
  return found;
}

/**
 * Old-style outer joins: `FROM a, b WHERE a.x = b.y(+)` keeps every row of `a`. The tables of the `FROM` list without
 * `(+)` are crossed, and each table with it is left-joined to them on the conditions that mark it.
 */
function outerJoins(select: SelectBody, semantics: SqlSemantics): SelectBody {
  const { marked, rest } = outerJoinConditions(select.where, semantics);
  if (marked.size === 0) return select;
  const sourceKey = (source: TableSource): string => {
    const name = sourceName(source);
    return name ? keyOf(name, semantics) : '';
  };
  const unordered = select.from.filter((source) => marked.has(sourceKey(source)));
  const preserved = select.from.filter((source) => !unordered.includes(source));
  if (
    unordered.length !== marked.size ||
    preserved.length === 0 ||
    select.from.some((source) => source.kind === 'join')
  ) {
    throw new SqlSyntaxError('この (+) の書き方は、この採点環境では使えません。', select);
  }
  const optional = joinOrder(
    unordered,
    (source) => {
      const own = sourceKey(source);
      const read = (marked.get(own) ?? []).flatMap((condition) => qualifierKeys(condition, semantics));
      return read.filter((key) => key !== own);
    },
    sourceKey
  );
  if (!optional) throw new SqlSyntaxError('(+) で外部結合する表が、互いの列を読み合っています。', select);
  const reordered = [...preserved, ...optional].some((source, index) => select.from[index] !== source);
  if (reordered && select.items.some((item) => item.kind === 'all' && !item.table)) {
    throw new SqlSyntaxError('(+) で外部結合する表を FROM の最後に書かない * は、この採点環境では使えません。', select);
  }
  let [joined] = preserved;
  for (const source of preserved.slice(1)) joined = join('cross', joined, source, undefined);
  for (const source of optional) {
    const condition = marked.get(sourceKey(source)) ?? [];
    for (const column of condition.flatMap(markedColumns)) outerJoinColumns.delete(column.name);
    joined = join('left', joined, source, conjunction(condition));
  }
  return { ...select, from: [joined], where: conjunction(rest) };
}

/**
 * Orders the outer-joined tables so that each comes after the tables its conditions read, keeping their order in `FROM`
 * otherwise, or `undefined` when their conditions read each other.
 */
function joinOrder(
  sources: readonly TableSource[],
  reads: (source: TableSource) => string[],
  keyOfSource: (source: TableSource) => string
): TableSource[] | undefined {
  const pending = [...sources];
  const ordered: TableSource[] = [];
  while (pending.length > 0) {
    const waiting = new Set(pending.map(keyOfSource));
    const index = pending.findIndex((source) => reads(source).every((key) => !waiting.has(key)));
    if (index === -1) return undefined;
    ordered.push(...pending.splice(index, 1));
  }
  return ordered;
}

/** The keys of the tables that qualify the columns of an expression. */
function qualifierKeys(expression: Expression, semantics: SqlSemantics): string[] {
  const keys: string[] = [];
  findNode(expression, (node) => {
    const column = node as Expression;
    const table = column.kind === 'column' ? column.table?.parts.at(-1) : undefined;
    if (table) keys.push(keyOf(table, semantics));
    return false;
  });
  return keys;
}

/** The name that qualifies a source's columns: its alias, or a table's own name. */
function sourceName(source: TableSource): Identifier | undefined {
  if (source.kind === 'join') return undefined;
  return source.alias ?? (source.kind === 'table' ? source.name.parts.at(-1) : undefined);
}

/** Splits a WHERE into the conditions with `(+)`, by the key of the table they mark, and the rest. */
function outerJoinConditions(
  where: Expression | undefined,
  semantics: SqlSemantics
): { marked: Map<string, Expression[]>; rest: Expression[] } {
  const marked = new Map<string, Expression[]>();
  const rest: Expression[] = [];
  for (const condition of conjuncts(where)) {
    const columns = markedColumns(condition);
    if (columns.length === 0) {
      rest.push(condition);
      continue;
    }
    const unmarked = unmarkedAlternative(condition);
    if (unmarked) {
      throw new SqlSyntaxError('(+) を使う OR や IN では、どの条件にも (+) を付けてください。', unmarked);
    }
    // Oracle rejects a subquery here (ORA-01799), and joins with `x NOT IN (b.y(+), ...)` otherwise than ON would.
    const unsupported = findNode(condition, (node) => {
      const expression = node as Expression;
      const notIn = expression.kind === 'inList' && expression.not && markedColumns(expression.operand).length === 0;
      return isNestedQuery(node) || notIn;
    });
    if (unsupported) throw new SqlSyntaxError('この (+) の書き方は、この採点環境では使えません。', unsupported as Span);
    const tables = new Set(
      columns.map((column) => (column.table ? keyOf(column.table.parts.at(-1) as Identifier, semantics) : ''))
    );
    const [table] = tables;
    if (tables.size !== 1 || !table) {
      throw new SqlSyntaxError('(+) を付けた列には、1つの表の名前を付けてください。', columns[0]);
    }
    marked.set(table, [...(marked.get(table) ?? []), condition]);
  }
  return { marked, rest };
}

/**
 * An operand of OR, or a value of IN, without `(+)` in a condition that has it, which Oracle rejects (ORA-25556): the
 * condition would not belong to the join alone.
 */
function unmarkedAlternative(condition: Expression): Expression | undefined {
  const found = findNode(condition, (node) => {
    const expression = node as Expression;
    if (expression.kind === 'binary' && expression.operator === 'or') {
      return markedColumns(expression.left).length === 0 || markedColumns(expression.right).length === 0;
    }
    if (expression.kind === 'inList' && !expression.not && markedColumns(expression.operand).length === 0) {
      return expression.list.some((value) => markedColumns(value).length === 0);
    }
    return false;
  });
  return found as Expression | undefined;
}

function join(type: 'cross' | 'left', left: TableSource, right: TableSource, on: Expression | undefined): Join {
  return { kind: 'join', type, natural: false, left, right, on, using: undefined, start: left.start, end: right.end };
}

function isRownum(expression: Expression): boolean {
  return (
    expression.kind === 'column' &&
    !expression.table &&
    !expression.name.quoted &&
    expression.name.text.toUpperCase() === 'ROWNUM'
  );
}

/** Whether ROWNUM appears in the tree; the queries inside a query are rewritten before it, so any left is its own. */
function hasRownum(tree: unknown): boolean {
  return findNode(tree, (node) => isRownum(node as Expression)) !== undefined;
}

/**
 * `ROWNUM`, which numbers the rows that pass `WHERE` in the order they come. A condition on it in `WHERE` keeps the
 * first rows only, which becomes a limit on a derived table; elsewhere it is the row's number in that order.
 */
function rownum(select: SelectBody, semantics: SqlSemantics): SelectBody {
  const conditions = conjuncts(select.where);
  const limits = conditions.filter((condition) => hasRownum(condition));
  if (!hasRownum(select)) return select;
  if (hasRownum(select.groupBy) || hasRownum(select.having)) throw unsupportedRownum(select);
  let result = select;
  if (limits.length > 0) {
    const count = rowLimit(limits);
    if (select.from.length !== 1 || select.from[0].kind === 'join') throw unsupportedRownum(select);
    const [source] = select.from;
    const alias = sourceName(source);
    const span: Span = { start: source.start, end: source.end };
    const all: SelectItem = { kind: 'all', table: undefined, ...span };
    const inner = selectOf(
      [all],
      [source],
      conjunction(conditions.filter((condition) => !limits.includes(condition))),
      span
    );
    const limit: Expression | undefined =
      count === undefined ? undefined : { kind: 'literal', value: BigInt(count), ...span };
    result = { ...select, from: [derived(inner, alias, span, limit)], where: undefined };
  }
  if (!hasRownum(result.items)) return result;
  if (
    result.groupBy.length > 0 ||
    result.items.some((item) => item.kind === 'expression' && hasAggregate(item.expression, semantics))
  ) {
    throw unsupportedRownum(select);
  }
  return { ...result, items: result.items.map((item) => replaceRownum(item)) };
}

function unsupportedRownum(span: Span): SqlSyntaxError {
  return new SqlSyntaxError('この ROWNUM の書き方は、この採点環境では使えません。', span);
}

/**
 * The number of rows that conditions such as `ROWNUM <= 3` keep, or `undefined` for all. A row takes the next number
 * only when it passes, so the rows kept end at the first number that fails a condition.
 */
function rowLimit(conditions: readonly Expression[]): number | undefined {
  const tests = conditions.map((condition) => rownumTest(condition));
  // A comparison with `value` changes its truth only at `value` or `value + 1`.
  const candidates = [1, ...tests.flatMap((test) => [test.value, test.value + 1])].filter((number) => number >= 1);
  const failing = candidates.filter((number) => !tests.every((test) => test.holds(number)));
  return failing.length === 0 ? undefined : Math.min(...failing) - 1;
}

const COMPARISONS: Readonly<Record<string, string>> = {
  '=': '==',
  '<>': '!=',
  '<': '<',
  '<=': '<=',
  '>': '>',
  '>=': '>=',
};

function rownumTest(condition: Expression): { value: number; holds: (number: number) => boolean } {
  if (condition.kind !== 'binary') throw unsupportedRownum(condition);
  const operator = COMPARISONS[condition.operator];
  const flipped = isRownum(condition.right);
  const constant = flipped ? condition.left : isRownum(condition.left) ? condition.right : undefined;
  if (!operator || constant?.kind !== 'literal' || typeof constant.value !== 'bigint')
    throw unsupportedRownum(condition);
  const value = Number(constant.value);
  return { value, holds: (number) => holdsForOrder(operator, flipped ? value - number : number - value) };
}

function replaceRownum<T>(tree: T): T {
  if (Array.isArray(tree)) return tree.map((item: unknown) => replaceRownum(item)) as T;
  if (!isPlainObject(tree)) return tree;
  const node = tree as unknown as Expression;
  if (!isRownum(node)) {
    return Object.fromEntries(Object.entries(tree).map(([key, value]) => [key, replaceRownum(value)])) as T;
  }
  const span: Span = { start: node.start, end: node.end };
  const rowNumber: FunctionCall = {
    kind: 'function',
    name: 'ROW_NUMBER',
    nameSpan: span,
    arguments: [],
    star: false,
    distinct: false,
    filter: undefined,
    over: { base: undefined, partitionBy: [], orderBy: [], frame: undefined, ...span },
    ...span,
  };
  return rowNumber as T;
}

function isAggregate(expression: Expression, semantics: SqlSemantics): expression is FunctionCall {
  return (
    expression.kind === 'function' && !expression.over && semantics.functions[expression.name]?.kind === 'aggregate'
  );
}

function hasAggregate(expression: Expression, semantics: SqlSemantics): boolean {
  return findNode(expression, (node) => isAggregate(node as Expression, semantics), isNestedQuery) !== undefined;
}

function hasNestedAggregate(select: SelectBody, semantics: SqlSemantics): boolean {
  return select.items.some(
    (item) =>
      item.kind === 'expression' &&
      findNode(item.expression, (node) => isNestedAggregate(node as Expression, semantics), isNestedQuery) !== undefined
  );
}

function isNestedAggregate(expression: Expression, semantics: SqlSemantics): boolean {
  return (
    isAggregate(expression, semantics) && expression.arguments.some((argument) => hasAggregate(argument, semantics))
  );
}

/** A key that is equal for expressions written alike, wherever they stand. */
function structureKey(expression: Expression): string {
  return JSON.stringify(expression, (key, value: unknown) =>
    key === 'start' || key === 'end' || key === 'nameSpan' ? undefined : typeof value === 'bigint' ? `${value}n` : value
  );
}

/**
 * Nested aggregates such as `MAX(COUNT(*))`, which Oracle allows in a grouped query: the inner aggregates are computed
 * per group in a derived table, and the outer ones over its rows.
 */
function nestedAggregates(select: SelectBody, semantics: SqlSemantics): SelectBody {
  const inner: FunctionCall[] = [];
  const aliasOf = (call: FunctionCall): Identifier => {
    const key = structureKey(call);
    let index = inner.findIndex((other) => structureKey(other) === key);
    if (index === -1) index = inner.push(call) - 1;
    return { text: `aggregate ${index + 1}`, quoted: true, start: call.start, end: call.end };
  };
  const replaceInner = (expression: Expression): Expression => {
    if (isAggregate(expression, semantics)) {
      return { ...expression, arguments: expression.arguments.map((argument) => replaceAggregates(argument)) };
    }
    return mapExpressions(expression, replaceInner);
  };
  const replaceAggregates = (expression: Expression): Expression => {
    if (isAggregate(expression, semantics)) {
      const name = aliasOf(expression);
      return { kind: 'column', table: undefined, name, start: expression.start, end: expression.end };
    }
    return mapExpressions(expression, replaceAggregates);
  };
  if (!hasNestedAggregate(select, semantics)) return select;
  if (select.groupBy.length === 0) {
    throw new SqlSyntaxError('集約関数を入れ子にするときは、GROUP BY を書いてください。', select);
  }
  // Oracle computes nested aggregates as one group (ORA-00937, ORA-00979), which a column outside them, even in an
  // aggregate of its own, cannot belong to.
  const plain = select.items.find(
    (item) =>
      item.kind === 'all' ||
      findNode(
        item.expression,
        (node) => (node as Expression).kind === 'column',
        (node) => isNestedQuery(node) || isNestedAggregate(node as Expression, semantics)
      ) !== undefined
  );
  if (plain) throw new SqlSyntaxError('集約関数を入れ子にするときは、ほかの列や集約関数を並べられません。', plain);
  const items = select.items.map((item) =>
    item.kind === 'expression' ? { ...item, expression: replaceInner(item.expression) } : item
  );
  const span: Span = { start: select.start, end: select.end };
  // DISTINCT belongs to the query's output, which the outer select keeps.
  const innerSelect: SelectBody = {
    ...select,
    distinct: false,
    items: inner.map((call, index) => ({
      kind: 'expression',
      expression: call,
      alias: { text: `aggregate ${index + 1}`, quoted: true, start: call.start, end: call.end },
      start: call.start,
      end: call.end,
    })),
  };
  return { ...selectOf(items, [derived(innerSelect, undefined, span)], undefined, span), distinct: select.distinct };
}

/** Applies `replace` to the direct subexpressions of an expression, outside subqueries. */
function mapExpressions(expression: Expression, replace: (expression: Expression) => Expression): Expression {
  const entries = Object.entries(expression).map(([key, value]) => [key, mapValue(value, replace)]);
  return Object.fromEntries(entries) as Expression;
}

function mapValue(value: unknown, replace: (expression: Expression) => Expression): unknown {
  if (Array.isArray(value)) return value.map((item) => mapValue(item, replace));
  if (!isPlainObject(value)) return value;
  const kind = (value as { kind?: unknown }).kind;
  if (typeof kind === 'string' && EXPRESSION_KINDS.has(kind)) return replace(value as Expression);
  if ('when' in value || 'result' in value) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapValue(item, replace)]));
  }
  return value;
}

const EXPRESSION_KINDS = new Set([
  'literal',
  'column',
  'unary',
  'binary',
  'is',
  'between',
  'inList',
  'like',
  'case',
  'cast',
  'function',
  'row',
  'inQuery',
  'quantified',
  'exists',
  'subquery',
]);
