// oxlint-disable unicorn/no-null -- SQL NULL is represented as null, apart from undefined for an absent value.
// code-gauge-allow-file fileNcss -- Query bodies, joins and windows share the query level and its correlation tracking.
import type {
  CommonTableExpression,
  Expression,
  FrameBound,
  FunctionCall,
  Identifier,
  Join,
  OrderingTerm,
  Query,
  QueryBody,
  SelectBody,
  SelectItem,
  SetOperation,
  TableSource,
  ValuesBody,
  WindowSpecification,
} from '../ast';
import type { SqlSemantics } from '../dialect';
import { SqlRuntimeError, unsupported } from '../errors';
import type { Row } from '../storage';
import type { SqlType } from '../types';
import {
  compareNonNull,
  compareNumbers,
  isNumber,
  type SqlDecimal,
  type SqlNumber,
  type SqlValue,
  toDecimal,
} from '../values';
import { ClauseRecorder, type ClauseTable, UNTRACED } from './clauseTrace';
import { truthOf } from './conditions';
import {
  compareKeys,
  compileExpression,
  type ExpressionContext,
  expressionKey,
  keyOfValue,
  nullsFirst,
  staticKind,
  ungroupedColumnError,
  type WindowCall,
  WindowCollector,
} from './expressions';
import {
  type CommonTable,
  type Evaluate,
  type Frame,
  isVisible,
  keyOf,
  nameOf,
  type Relation,
  resolvedColumn,
  type ResultColumn,
  type RunContext,
  Scope,
  type ScopeColumn,
  type TableOrigin,
} from './scope';

export interface CompiledQuery {
  readonly columns: readonly ResultColumn[];
  /** Whether the query refers to a column of a query around it, so that its result depends on the outer row. */
  readonly correlated: boolean;
  readonly evaluate: (outer: Frame | undefined) => Relation;
}

/** Collects the scopes of one query level, whose references to outer queries make the query correlated. */
class QueryLevel {
  private readonly scopes: Scope[] = [];
  nestedCorrelated = false;

  constructor(
    readonly parent: Scope | undefined,
    readonly commonTables: ReadonlyMap<string, CommonTable>,
    readonly run: RunContext
  ) {}

  scope(columns: readonly ScopeColumn[]): Scope {
    const scope = new Scope(columns, this.parent, this.commonTables);
    this.scopes.push(scope);
    return scope;
  }

  get correlated(): boolean {
    return this.nestedCorrelated || this.scopes.some((scope) => scope.correlated);
  }

  /** Compiles a query nested at this level, such as a derived table, which sees the same outer queries. */
  nested(query: Query): CompiledQuery {
    const compiled = compileQuery(query, this.parent, this.run, this.commonTables);
    if (compiled.correlated) this.nestedCorrelated = true;
    return compiled;
  }

  context(scope: Scope, aggregatesForbidden: string | undefined): ExpressionContext {
    return { run: this.run, scope, grouping: undefined, aggregatesForbidden, windows: undefined };
  }
}

// code-gauge-allow functionCognitiveComplexity -- Common tables, the body, ordering and row limits follow the order SQL evaluates them in.
export function compileQuery(
  query: Query,
  parent: Scope | undefined,
  run: RunContext,
  inheritedTables: ReadonlyMap<string, CommonTable> = parent?.commonTables ?? new Map(),
  trace?: ClauseTable[]
): CompiledQuery {
  const commonTables = new Map(inheritedTables);
  let cteCorrelated = false;
  for (const cte of query.with) {
    const recursive = recursiveParts(cte, run);
    const compiled = recursive
      ? compileRecursive(cte, recursive, parent, run, commonTables)
      : compileQuery(cte.query, parent, run, commonTables);
    if (compiled.correlated) cteCorrelated = true;
    const columns = renameColumns(compiled.columns, cte.columns, run, cte.name);
    commonTables.set(keyOf(run.semantics, cte.name), {
      columns,
      evaluate: (outer) => ({ columns, rows: compiled.evaluate(outer).rows }),
    });
  }
  const level = new QueryLevel(parent, commonTables, run);
  const recorder = trace && query.body.kind === 'select' ? new ClauseRecorder(trace, run.source) : UNTRACED;
  let body =
    query.body.kind === 'select'
      ? compileSelect(query.body, query.orderBy, level, recorder)
      : compileBody(query.body, level);
  if (query.body.kind !== 'select' && query.orderBy.length > 0) body = sortByOutput(body, query.orderBy, level);
  const offset = query.offset && rowCount(query.offset, 'OFFSET', level);
  const limit = query.limit && rowCount(query.limit, 'FETCH FIRST', level);
  if (query.withTies && !body.ties)
    throw new SqlRuntimeError('WITH TIES を使うときは ORDER BY を書いてください。', query);
  const ties = query.withTies ? body.ties : undefined;
  const { columns } = body;
  return {
    columns,
    get correlated() {
      return cteCorrelated || level.correlated;
    },
    evaluate: (outer) => {
      let rows = body.evaluate(outer);
      if (offset || limit) {
        const start = offset ? offset(outer) : 0;
        const kept = rows.slice(start, limitEnd(rows, start, limit?.(outer), ties));
        rows = recorder.limited([query.offset, query.limit], columns, rows, kept);
      }
      return { columns, rows };
    },
  };
}

/** Where the rows that a limit keeps end, after the rows that tie with the last kept one when `ties` is given. */
function limitEnd(rows: readonly Row[], start: number, limit: number | undefined, ties: CompiledBody['ties']): number {
  let end = limit === undefined ? rows.length : start + limit;
  if (!ties || end <= start) return end;
  const tie = ties(rows);
  while (end < rows.length && tie(end - 1, end)) end++;
  return end;
}

/** The anchor and the recursive member of a common table that refers to itself, where the dialect lets it. */
function recursiveParts(cte: CommonTableExpression, run: RunContext): SetOperation | undefined {
  if (!cte.recursive && run.semantics.recursionNeedsKeyword) return undefined;
  const { body } = cte.query;
  if (body.kind !== 'setOperation' || body.operator !== 'union') return undefined;
  const name = keyOf(run.semantics, cte.name);
  if (!tableNames(body.right, run).includes(name)) return undefined;
  if (
    tableNames(body.left, run).includes(name) ||
    cte.query.orderBy.length > 0 ||
    cte.query.offset ||
    cte.query.limit
  ) {
    throw unsupported('この形の再帰の WITH', cte);
  }
  return body;
}

/** The names of the tables a query body reads, at any depth. */
function tableNames(body: QueryBody, run: RunContext): string[] {
  const names: string[] = [];
  JSON.stringify(body, (_key, value: unknown) => {
    if (typeof value === 'bigint') return 0;
    if (isTableSource(value) && value.name.parts.length === 1) {
      names.push(keyOf(run.semantics, value.name.parts[0] as Identifier));
    }
    return value;
  });
  return names;
}

function isTableSource(value: unknown): value is Extract<TableSource, { kind: 'table' }> {
  return typeof value === 'object' && value !== null && 'kind' in value && value.kind === 'table' && 'name' in value;
}

/**
 * Compiles a recursive common table: the anchor's rows, then the rows that the recursive member computes from the rows
 * the last step added, until a step adds none. `UNION` without `ALL` drops rows already found.
 */
function compileRecursive(
  cte: CommonTableExpression,
  body: SetOperation,
  parent: Scope | undefined,
  run: RunContext,
  commonTables: Map<string, CommonTable>
): CompiledQuery {
  const anchor = compileQuery(queryOf(body.left), parent, run, commonTables);
  const columns = renameColumns(anchor.columns, cte.columns, run, cte.name);
  let added: readonly Row[] = [];
  const inner = new Map([
    ...commonTables,
    [keyOf(run.semantics, cte.name), { columns, evaluate: () => ({ columns, rows: added }) }],
  ]);
  const member = compileQuery(queryOf(body.right), parent, run, inner);
  if (member.columns.length !== columns.length) {
    throw new SqlRuntimeError('UNION の両側の列の数をそろえてください。', body);
  }
  const keyOfRow = (row: Row): string => row.map((value) => keyOfValue(value, { run })).join('\u0000');
  return {
    columns: anchor.columns,
    get correlated() {
      return anchor.correlated || member.correlated;
    },
    evaluate: (outer) => {
      const seen = new Set<string>();
      const fresh = (rows: readonly Row[]): Row[] =>
        body.all
          ? [...rows]
          : rows.filter((row) => {
              const key = keyOfRow(row);
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            });
      const rows = fresh(anchor.evaluate(outer).rows);
      added = rows;
      while (added.length > 0) {
        run.budget.spend(added.length);
        added = fresh(member.evaluate(outer).rows);
        rows.push(...added);
      }
      return { columns: anchor.columns, rows };
    },
  };
}

function queryOf(body: QueryBody): Query {
  return { with: [], body, orderBy: [], offset: undefined, limit: undefined, start: body.start, end: body.end };
}

interface CompiledBody {
  columns: ResultColumn[];
  evaluate: (outer: Frame | undefined) => Row[];
  /** Whether two of the rows `evaluate` gave tie in `ORDER BY`, by their positions, for `WITH TIES`. */
  ties?: (rows: readonly Row[]) => (left: number, right: number) => boolean;
}

function compileBody(body: QueryBody, level: QueryLevel): CompiledBody {
  switch (body.kind) {
    case 'select': {
      return compileSelect(body, [], level);
    }
    case 'values': {
      return compileValues(body, level);
    }
    case 'nested': {
      const compiled = level.nested(body.query);
      return { columns: [...compiled.columns], evaluate: (outer) => [...compiled.evaluate(outer).rows] };
    }
    case 'setOperation': {
      return compileSetOperation(body, level);
    }
  }
}

function compileValues(body: ValuesBody, level: QueryLevel): CompiledBody {
  const { run } = level;
  const width = body.rows[0]?.length ?? 0;
  const context = level.context(level.scope([]), 'VALUES');
  const rows = body.rows.map((row) => {
    if (row.length !== width) throw new SqlRuntimeError('VALUES の行ごとに値の数をそろえてください。', body);
    return row.map((value) => {
      if (!value) throw new SqlRuntimeError('DEFAULT は INSERT の VALUES の中でだけ使えます。', body);
      return compileExpression(value, context);
    });
  });
  const columns = Array.from({ length: width }, (_, index) => {
    const name = nameOf(run.semantics, { text: `column${index + 1}`, quoted: false, start: 0, end: 0 });
    return { name, key: run.semantics.identifierKey(name) };
  });
  return {
    columns,
    evaluate: (outer) =>
      rows.map((row) => {
        run.budget.spend();
        const frame: Frame = { row: [], outer };
        return row.map((value) => value(frame));
      }),
  };
}

// code-gauge-allow functionCognitiveComplexity -- The three set operators share how they count duplicate rows.
function compileSetOperation(body: SetOperation, level: QueryLevel): CompiledBody {
  const left = compileBody(body.left, level);
  const right = compileBody(body.right, level);
  if (left.columns.length !== right.columns.length) {
    throw new SqlRuntimeError(`${body.operator.toUpperCase()} の両側の列の数をそろえてください。`, body);
  }
  const { run } = level;
  const keyOfRow = (row: Row): string => row.map((value) => keyOfValue(value, level)).join('\u0000');
  return {
    // A column of no kind on the left, such as NULL, takes the right's, as the databases resolve it; it reads one table
    // column as it is only where both sides read that column.
    columns: left.columns.map((column, index) => ({
      ...column,
      kind: column.kind ?? right.columns[index]?.kind,
      type: column.type === right.columns[index]?.type ? column.type : undefined,
    })),
    evaluate: (outer) => {
      const leftRows = left.evaluate(outer);
      const rightRows = right.evaluate(outer);
      run.budget.spend(leftRows.length + rightRows.length);
      if (body.operator === 'union')
        return body.all ? [...leftRows, ...rightRows] : distinctRows([...leftRows, ...rightRows], keyOfRow);
      const counts = new Map<string, number>();
      for (const row of rightRows) counts.set(keyOfRow(row), (counts.get(keyOfRow(row)) ?? 0) + 1);
      const source = body.all ? leftRows : distinctRows(leftRows, keyOfRow);
      return source.filter((row) => {
        const key = keyOfRow(row);
        const count = counts.get(key) ?? 0;
        if (body.all) counts.set(key, count - 1);
        return body.operator === 'intersect' ? count > 0 : count <= 0;
      });
    },
  };
}

function distinctRows<T>(rows: readonly T[], keyOfRow: (row: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = keyOfRow(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Sorts a body that is not a `SELECT` by its output columns, which its `ORDER BY` names by position or name. */
function sortByOutput(body: CompiledBody, terms: readonly OrderingTerm[], level: QueryLevel): CompiledBody {
  const positions = terms.map((term) => {
    const position = outputPosition(term.expression, body.columns, level.run);
    if (position === undefined) throw unsupported('この ORDER BY（結果の列の名前か番号でない並べ方）', term);
    return position;
  });
  const orderings = terms.map((term) => ({ descending: term.descending, nullsFirst: nullsFirst(term, level.run) }));
  const keysOf = (row: Row): SqlValue[] => positions.map((position) => row[position]);
  const { evaluate } = body;
  return {
    columns: body.columns,
    evaluate: (outer) => {
      const keyed = evaluate(outer).map((row) => ({ row, keys: keysOf(row) }));
      keyed.sort((a, b) => compareKeys(a.keys, b.keys, orderings, level.run));
      return keyed.map(({ row }) => row);
    },
    ties: (rows) => (left, right) => compareKeys(keysOf(rows[left]), keysOf(rows[right]), orderings, level.run) === 0,
  };
}

/** The output column that an `ORDER BY` term names by its position or name, if it does. */
function outputPosition(expression: Expression, columns: readonly ResultColumn[], run: RunContext): number | undefined {
  if (expression.kind === 'literal' && typeof expression.value === 'bigint') {
    const position = Number(expression.value);
    if (position < 1 || position > columns.length) {
      throw new SqlRuntimeError(`ORDER BY の ${position} 番目の列はありません。`, expression);
    }
    return position - 1;
  }
  if (expression.kind === 'column' && !expression.table) {
    const key = keyOf(run.semantics, expression.name);
    const index = columns.findIndex((column) => column.key === key);
    return index === -1 ? undefined : index;
  }
  return undefined;
}

/** An `OFFSET` or `FETCH FIRST` count, which must be a whole number that is not negative. */
function rowCount(expression: Expression, clause: string, level: QueryLevel): (outer: Frame | undefined) => number {
  const evaluate = compileExpression(expression, level.context(level.scope([]), clause));
  return (outer) => {
    const value = evaluate({ row: [], outer });
    if (typeof value !== 'bigint' || value < 0n) {
      throw new SqlRuntimeError(`${clause} には 0 以上の整数を書いてください。`, expression);
    }
    return Number(value);
  };
}

interface Source {
  columns: ScopeColumn[];
  rows: (outer: Frame | undefined) => readonly Row[];
}

// code-gauge-allow functionCognitiveComplexity -- The clauses of SELECT, kept in the order SQL evaluates them.
// code-gauge-allow functionNcss -- The clauses of SELECT, kept in the order SQL evaluates them.
function compileSelect(
  select: SelectBody,
  orderBy: readonly OrderingTerm[],
  level: QueryLevel,
  clauses: ClauseRecorder = UNTRACED
): CompiledBody {
  const { run } = level;
  const source = compileFrom(select.from, level);
  const recorder = clauses.withSource(source.columns);
  const scope = level.scope(source.columns);
  const { semantics } = run;
  const aliases = aliasesOf(select, run);
  const rowContext = level.context(scope, 'WHERE');
  const where =
    select.where &&
    compileExpression(select.where, { ...rowContext, aliases: semantics.aliasesInWhere ? aliases : undefined });
  const grouped =
    select.groupBy.length > 0 ||
    select.having !== undefined ||
    select.items.some((item) => item.kind === 'expression' && containsAggregate(item.expression, run)) ||
    orderBy.some((term) => containsAggregate(term.expression, run));
  const groupExpressions = select.groupBy.map(
    (expression) => selectedExpression(expression, select, scope, run) ?? expression
  );
  const groupBy = groupExpressions.map((expression) => compileExpression(expression, level.context(scope, 'GROUP BY')));
  const named = new Map<string, WindowSpecification>();
  for (const window of select.windows) named.set(window.name.text.toUpperCase(), window.window);
  const windows = new WindowCollector(named);
  const extremums = grouped && semantics.ungroupedColumns === 'any' ? extremumCalls(select, orderBy, level) : [];
  const outputContext: ExpressionContext = {
    run,
    scope,
    grouping: grouped ? groupingOf(groupExpressions, scope, run, extremums.length <= 1) : undefined,
    aggregatesForbidden: undefined,
    windows,
  };
  const { columns, values } = selectList(select.items, scope, outputContext);
  const having =
    select.having &&
    compileExpression(select.having, {
      ...outputContext,
      windows: undefined,
      aliases: semantics.aliasesInHaving ? aliases : undefined,
    });
  const ordering = orderBy.map((term): SelectOrdering => {
    const position = outputPosition(term.expression, columns, run);
    const descending = term.descending;
    const first = nullsFirst(term, run);
    if (position !== undefined) return { position, evaluate: undefined, descending, nullsFirst: first };
    if (select.distinct && semantics.distinctOrderBy === 'selected' && !isSelected(term.expression, select, run)) {
      throw new SqlRuntimeError(
        'SELECT DISTINCT では、ORDER BY に SELECT で選んだ列を書いてください。',
        term.expression
      );
    }
    return {
      position: undefined,
      evaluate: compileExpression(term.expression, outputContext),
      descending,
      nullsFirst: first,
    };
  });
  const windowCalls = windows.calls;
  const sorted = sortedOutputs(ordering, run);
  const [extremum] = extremums;
  const groupRow = extremum && extremums.length === 1 ? extremumRow(extremum, scope, level) : undefined;
  return {
    columns,
    evaluate: (outer) => {
      // Each step is one clause, in the order the standard evaluates them.
      let frames: Frame[] = source.rows(outer).map((row) => ({ row, outer }));
      recorder.from(select.from, frames);
      if (where) frames = recorder.filtered('where', [select.where], frames, framesWhere(frames, where, run));
      if (grouped) {
        const groups = group(frames, groupBy, source.columns.length, outer, level, groupRow);
        frames = recorder.grouped(select.groupBy, groups);
      }
      if (having) frames = recorder.filtered('having', [select.having], frames, framesWhere(frames, having, run));
      if (windowCalls.length > 0) computeWindows(frames, windowCalls, run);
      let outputs = frames.map((frame) => {
        run.budget.spend();
        return { frame, row: values.map((value) => value(frame)) as Row };
      });
      recorder.selected(select.items, columns, outputs);
      if (select.distinct) {
        const distinct = distinctRows(outputs, ({ row }) =>
          row.map((value) => keyOfValue(value, level)).join('\u0000')
        );
        outputs = recorder.distinct(select.items, columns, outputs, distinct);
      }
      return ordering.length > 0
        ? recorder.ordered(orderBy, columns, sorted.inOrder(outputs))
        : outputs.map(({ row }) => row);
    },
    ties: ordering.length > 0 ? sorted.ties : undefined,
  };
}

/** The frames that `condition` holds for, as `WHERE` and `HAVING` keep them. */
function framesWhere(frames: readonly Frame[], condition: Evaluate, run: RunContext): Frame[] {
  return frames.filter((frame) => truthOf(condition(frame), run.semantics) === true);
}

/** An `ORDER BY` term of a SELECT, which reads an output column by its position or evaluates over the source row. */
interface SelectOrdering {
  position: number | undefined;
  evaluate: Evaluate | undefined;
  descending: boolean;
  nullsFirst: boolean;
}

/**
 * Sorts a SELECT's outputs by its `ORDER BY` terms, which read either an output column or an expression over the row
 * the output came from, and tells which of the sorted rows tie.
 */
function sortedOutputs(
  ordering: readonly SelectOrdering[],
  run: RunContext
): { inOrder: (outputs: readonly { frame: Frame; row: Row }[]) => Row[]; ties: NonNullable<CompiledBody['ties']> } {
  // The values each sorted result's rows were sorted by, which `WITH TIES` compares.
  const sortKeys = new WeakMap<readonly Row[], SqlValue[][]>();
  return {
    inOrder: (outputs) => {
      const keyed = outputs.map((output) => ({
        row: output.row,
        keys: ordering.map((term) => (term.evaluate ? term.evaluate(output.frame) : output.row[term.position ?? 0])),
      }));
      keyed.sort((a, b) => compareKeys(a.keys, b.keys, ordering, run));
      const rows = keyed.map(({ row }) => row);
      sortKeys.set(
        rows,
        keyed.map(({ keys }) => keys)
      );
      return rows;
    },
    ties: (rows) => {
      const keys = sortKeys.get(rows);
      if (!keys) throw new Error('The rows of a sorted SELECT lost their sort keys');
      return (left, right) => compareKeys(keys[left], keys[right], ordering, run) === 0;
    },
  };
}

/** The select list's expressions by the keys of their aliases; the first of equal aliases wins. */
function aliasesOf(select: SelectBody, run: RunContext): ReadonlyMap<string, Expression> {
  const aliases = new Map<string, Expression>();
  for (const item of select.items) {
    if (item.kind !== 'expression' || !item.alias) continue;
    const key = keyOf(run.semantics, item.alias);
    if (!aliases.has(key)) aliases.set(key, item.expression);
  }
  return aliases;
}

/** Whether an `ORDER BY` term repeats an item of the select list, or may name a column that a `*` outputs. */
function isSelected(expression: Expression, select: SelectBody, run: RunContext): boolean {
  const key = expressionKey(expression, { run });
  return select.items.some((item) =>
    item.kind === 'expression' ? expressionKey(item.expression, { run }) === key : expression.kind === 'column'
  );
}

/**
 * The selected expression that a `GROUP BY` term names by its alias, when no column of the `FROM` clause has that name,
 * or by its position, where the dialect reads a whole number so.
 */
function selectedExpression(
  expression: Expression,
  select: SelectBody,
  scope: Scope,
  run: RunContext
): Expression | undefined {
  if (expression.kind === 'literal' && typeof expression.value === 'bigint' && run.semantics.groupByPosition) {
    const item = select.items[Number(expression.value) - 1];
    if (item?.kind !== 'expression') {
      throw new SqlRuntimeError(`GROUP BY の ${expression.value} 番目の列はありません。`, expression);
    }
    return item.expression;
  }
  if (expression.kind !== 'column' || expression.table) return undefined;
  const key = keyOf(run.semantics, expression.name);
  if (scope.columns.some((column) => column.key === key && isVisible(column, undefined))) return undefined;
  for (const item of select.items) {
    if (item.kind === 'expression' && item.alias && keyOf(run.semantics, item.alias) === key) return item.expression;
  }
  return undefined;
}

/** The grouping of a query, where `anyColumns` tells whether `ungroupedColumns: 'any'` lets every column be read. */
function groupingOf(
  groupBy: readonly Expression[],
  scope: Scope,
  run: RunContext,
  anyColumns: boolean
): ExpressionContext['grouping'] {
  const columns = new Set<number>();
  for (const expression of groupBy) {
    if (expression.kind === 'column') {
      const resolved = scope.resolve(run.semantics, expression.table, expression.name);
      if (resolved.depth === 0) columns.add(resolved.index);
    }
  }
  const { ungroupedColumns } = run.semantics;
  if (ungroupedColumns === 'any' && anyColumns) for (const index of scope.columns.keys()) columns.add(index);
  if (ungroupedColumns === 'primaryKey') for (const index of dependentColumns(scope, columns)) columns.add(index);
  return { expressionKeys: new Set(groupBy.map((expression) => expressionKey(expression, { run }))), columns };
}

/** The columns of the tables whose whole primary key is among the grouped columns, which have one value per group. */
function dependentColumns(scope: Scope, grouped: ReadonlySet<number>): number[] {
  const groupedKeys = new Map<TableOrigin, Set<string>>();
  for (const index of grouped) {
    const { origin, key } = scope.columns[index];
    if (!origin) continue;
    const keys = groupedKeys.get(origin) ?? new Set();
    keys.add(key);
    groupedKeys.set(origin, keys);
  }
  return scope.columns.flatMap(({ origin }, index) => {
    if (!origin || origin.primaryKey.length === 0) return [];
    const keys = groupedKeys.get(origin);
    return origin.primaryKey.every((key) => keys?.has(key)) ? [index] : [];
  });
}

/**
 * Splits rows into groups by their `GROUP BY` values; without `GROUP BY`, all rows form one group, even none. A group
 * stands for its first row, or the row that `groupRow` picks.
 */
function group(
  frames: readonly Frame[],
  groupBy: readonly Evaluate[],
  width: number,
  outer: Frame | undefined,
  level: QueryLevel,
  groupRow: GroupRow | undefined
): Frame[] {
  const frameOf = (rows: readonly Row[]): Frame => ({ row: groupRow?.(rows, outer) ?? rows[0], group: rows, outer });
  if (groupBy.length === 0) {
    const rows = frames.map((frame) => frame.row);
    return [rows.length > 0 ? frameOf(rows) : { row: Array.from({ length: width }, () => null), group: rows, outer }];
  }
  const groups = new Map<string, Row[]>();
  for (const frame of frames) {
    level.run.budget.spend();
    const key = groupBy.map((evaluate) => keyOfValue(evaluate(frame), level)).join('\u0000');
    const rows = groups.get(key);
    if (rows) rows.push(frame.row);
    else groups.set(key, [frame.row]);
  }
  return [...groups.values()].map((rows) => frameOf(rows));
}

/** The row of a group that the group's columns outside `GROUP BY` and aggregates read, when it is not the first. */
type GroupRow = (rows: readonly Row[], outer: Frame | undefined) => Row | undefined;

/** The first row of a group holding the value of a `MIN` or `MAX`, or none when it skips every row. */
function extremumRow(call: FunctionCall, scope: Scope, level: QueryLevel): GroupRow | undefined {
  const { run } = level;
  const [argument] = call.arguments;
  if (!argument) return undefined;
  const sign = extremumOf(call, run) ?? 1;
  const context = level.context(scope, '集約関数の引数の中');
  const evaluate = compileExpression(argument, context);
  const filter = call.filter && compileExpression(call.filter, context);
  return (rows, outer) => {
    let best: { row: Row; value: Exclude<SqlValue, null> } | undefined;
    for (const row of rows) {
      const frame = { row, outer };
      if (filter && truthOf(filter(frame), run.semantics) !== true) continue;
      const value = evaluate(frame);
      if (value !== null && (!best || sign * compareNonNull(value, best.value, run.functions) > 0)) {
        best = { row, value };
      }
    }
    return best?.row;
  };
}

/** The `MIN` and `MAX` calls of the select list, `HAVING` and `ORDER BY`, counting calls written alike once. */
function extremumCalls(select: SelectBody, orderBy: readonly OrderingTerm[], level: QueryLevel): FunctionCall[] {
  const expressions = [
    ...select.items.flatMap((item) => (item.kind === 'expression' ? [item.expression] : [])),
    ...(select.having ? [select.having] : []),
    ...orderBy.map((term) => term.expression),
  ];
  const calls = new Map<string, FunctionCall>();
  for (const call of expressions.flatMap((expression) => aggregateCalls(expression, level.run))) {
    if (extremumOf(call, level.run) !== undefined) calls.set(expressionKey(call, level), call);
  }
  return [...calls.values()];
}

function extremumOf(call: FunctionCall, run: RunContext): 1 | -1 | undefined {
  const definition = run.semantics.functions[call.name];
  return definition?.kind === 'aggregate' ? definition.extremum : undefined;
}

export function selectList(
  items: readonly SelectItem[],
  scope: Scope,
  context: ExpressionContext
): { columns: ResultColumn[]; values: Evaluate[] } {
  const { run } = context;
  const { semantics } = run;
  const columns: ResultColumn[] = [];
  const values: Evaluate[] = [];
  for (const item of items) {
    if (item.kind === 'all') {
      for (const { column, index } of starColumns(item, scope, context)) {
        columns.push({ name: column.name, key: column.key, kind: column.kind, type: column.type });
        values.push((frame) => frame.row[index]);
      }
      continue;
    }
    values.push(compileExpression(item.expression, context));
    const kind = staticKind(item.expression, context);
    const name = item.alias
      ? nameOf(semantics, item.alias)
      : item.expression.kind === 'column'
        ? columnResultName(item.expression, scope, semantics)
        : semantics.expressionColumnName(item.expression, run.source.slice(item.expression.start, item.expression.end));
    const type = item.expression.kind === 'column' ? columnTypeOf(item.expression, scope, semantics) : undefined;
    columns.push({ name, key: semantics.identifierKey(name), kind, type });
  }
  return { columns, values };
}

/** The declared type of the column that a column reference reads, if it reads a table's column. */
function columnTypeOf(
  expression: Extract<Expression, { kind: 'column' }>,
  scope: Scope,
  semantics: SqlSemantics
): SqlType | undefined {
  const resolved = scope.find(semantics, expression.table, expression.name);
  return resolved && resolvedColumn(scope, resolved)?.type;
}

/** The name of a result column that names a column, which the dialect may take from the column it finds. */
function columnResultName(
  expression: Extract<Expression, { kind: 'column' }>,
  scope: Scope,
  semantics: SqlSemantics
): string {
  const resolved = semantics.columnResultName && scope.find(semantics, expression.table, expression.name);
  const column = resolved && resolvedColumn(scope, resolved);
  return column && semantics.columnResultName
    ? semantics.columnResultName(expression.name, column.name)
    : nameOf(semantics, expression.name);
}

function starColumns(
  item: Extract<SelectItem, { kind: 'all' }>,
  scope: Scope,
  context: ExpressionContext
): { column: ScopeColumn; index: number }[] {
  const { semantics } = context.run;
  const tableKey = item.table ? keyOf(semantics, item.table.parts.at(-1) as Identifier) : undefined;
  const left = new Set(item.except?.map((name) => keyOf(semantics, name)));
  const matching = scope.columns.flatMap((column, index) =>
    isVisible(column, tableKey) && !left.has(column.key) ? [{ column, index }] : []
  );
  if (matching.length === 0) {
    throw new SqlRuntimeError(
      item.table
        ? `表「${item.table.parts.map((part) => part.text).join('.')}」がありません。`
        : 'FROM のない * は使えません。',
      item
    );
  }
  const ungrouped = matching.find(({ index }) => context.grouping && !context.grouping.columns.has(index));
  if (ungrouped) throw ungroupedColumnError(ungrouped.column.name, item, context.run);
  return matching;
}

/** Whether an expression calls an aggregate outside a window, not counting subqueries, which aggregate on their own. */
function containsAggregate(expression: Expression, run: RunContext): boolean {
  return aggregateCalls(expression, run).length > 0;
}

/** The calls of aggregates outside a window in an expression, not counting subqueries, which aggregate on their own. */
function aggregateCalls(expression: Expression, run: RunContext): FunctionCall[] {
  if (
    expression.kind === 'function' &&
    !expression.over &&
    run.semantics.functions[expression.name]?.kind === 'aggregate'
  ) {
    return [expression];
  }
  return operandsOf(expression).flatMap((operand) => (operand ? aggregateCalls(operand, run) : []));
}

/** The expressions that an expression holds, not counting subqueries. */
function operandsOf(expression: Expression): (Expression | undefined)[] {
  switch (expression.kind) {
    case 'function': {
      const { over } = expression;
      return [
        ...expression.arguments,
        expression.filter,
        ...(over?.partitionBy ?? []),
        ...(over?.orderBy.map((term) => term.expression) ?? []),
      ];
    }
    case 'unary':
    case 'cast':
    case 'inQuery':
    case 'quantified': {
      return [expression.operand];
    }
    case 'binary': {
      return [expression.left, expression.right];
    }
    case 'is': {
      return [expression.operand, expression.test.kind === 'distinctFrom' ? expression.test.other : undefined];
    }
    case 'between': {
      return [expression.operand, expression.low, expression.high];
    }
    case 'inList': {
      return [expression.operand, ...expression.list];
    }
    case 'like': {
      return [expression.operand, expression.pattern, expression.escape];
    }
    case 'case': {
      const branches = expression.branches.flatMap((branch) => [branch.when, branch.result]);
      return [expression.operand, ...branches, expression.else];
    }
    case 'row': {
      return expression.items;
    }
    default: {
      return [];
    }
  }
}

// code-gauge-allow functionCognitiveComplexity -- Partitioning, sorting, peer groups and frames together define each window row.
// code-gauge-allow functionNcss -- Partitioning, sorting, peer groups and frames together define each window row.
function computeWindows(frames: readonly Frame[], calls: readonly WindowCall[], run: RunContext): void {
  for (const frame of frames) frame.windows = Array.from({ length: calls.length });
  for (const [callIndex, call] of calls.entries()) {
    const partitions = new Map<string, Frame[]>();
    for (const frame of frames) {
      run.budget.spend();
      const key = call.partitionBy.map((evaluate) => keyOfValue(evaluate(frame), { run })).join('\u0000');
      const partition = partitions.get(key);
      if (partition) partition.push(frame);
      else partitions.set(key, [frame]);
    }
    for (const partition of partitions.values()) {
      const keyed = partition.map((frame) => ({ frame, keys: call.orderBy.map((term) => term.evaluate(frame)) }));
      keyed.sort((a, b) => compareKeys(a.keys, b.keys, call.orderBy, run));
      const sorted = keyed.map(({ frame }) => frame);
      const peerStarts: number[] = [];
      const peerEnds: number[] = [];
      const peerGroups: number[] = [];
      let groupIndex = 0;
      for (let index = 0; index < keyed.length;) {
        let end = index + 1;
        while (end < keyed.length && compareKeys(keyed[index].keys, keyed[end].keys, call.orderBy, run) === 0) end++;
        for (let position = index; position < end; position++) {
          peerStarts[position] = index;
          peerEnds[position] = end;
          peerGroups[position] = groupIndex;
        }
        groupIndex++;
        index = end;
      }
      const ordering = { keys: keyed.map(({ keys }) => keys[0] ?? null), descending: call.orderBy[0]?.descending };
      for (const [index, frame] of sorted.entries()) {
        run.budget.spend();
        const peers = { peerStart: peerStarts[index], peerEnd: peerEnds[index], peerGroup: peerGroups[index] };
        const [frameStart, frameEnd] = frameBounds(call.specification, index, ordering, peers);
        const value = call.evaluate(sorted, index, frameStart, frameEnd, peers);
        if (frame.windows) frame.windows[callIndex] = value;
      }
    }
  }
}

/** The first key of the window's `ORDER BY` for each sorted row of a partition, and the direction of that key. */
interface WindowOrdering {
  keys: readonly SqlValue[];
  descending: boolean | undefined;
}

/** The rows of a window's frame, from the first to before the second. */
function frameBounds(
  specification: WindowSpecification,
  index: number,
  ordering: WindowOrdering,
  peers: { peerStart: number; peerEnd: number }
): [number, number] {
  const { frame } = specification;
  const rowCount = ordering.keys.length;
  if (!frame) return specification.orderBy.length === 0 ? [0, rowCount] : [0, peers.peerEnd];
  if (frame.units === 'groups') throw unsupported('GROUPS の枠');
  if (frame.units === 'range' && hasOffset(frame.start, frame.end) && specification.orderBy.length !== 1) {
    throw new SqlRuntimeError('値の範囲で枠を決めるときは、ORDER BY に式を1つだけ書いてください。');
  }
  return [
    frameBound(frame.start, false, frame.units, index, ordering, peers),
    frameBound(frame.end, true, frame.units, index, ordering, peers),
  ];
}

function hasOffset(...bounds: FrameBound[]): boolean {
  return bounds.some((bound) => bound.kind === 'preceding' || bound.kind === 'following');
}

// code-gauge-allow functionCognitiveComplexity -- One case per kind of frame bound.
function frameBound(
  bound: FrameBound,
  isEnd: boolean,
  units: 'rows' | 'range',
  index: number,
  ordering: WindowOrdering,
  peers: { peerStart: number; peerEnd: number }
): number {
  const rowCount = ordering.keys.length;
  switch (bound.kind) {
    case 'unboundedPreceding': {
      return 0;
    }
    case 'unboundedFollowing': {
      return rowCount;
    }
    case 'currentRow': {
      if (units === 'range') return isEnd ? peers.peerEnd : peers.peerStart;
      return isEnd ? index + 1 : index;
    }
    case 'preceding':
    case 'following': {
      const offset = bound.offset.kind === 'literal' ? bound.offset.value : undefined;
      if (units === 'range') {
        if (offset === null || offset === undefined || !isNumber(offset) || compareNumbers(offset, 0n) < 0) {
          throw new SqlRuntimeError('枠の範囲には 0 以上の数を書いてください。', bound.offset);
        }
        return rangeBound(bound.kind === 'preceding', offset, isEnd, index, ordering, peers);
      }
      if (typeof offset !== 'bigint' || offset < 0n) {
        throw new SqlRuntimeError('枠の行数には 0 以上の整数を書いてください。', bound.offset);
      }
      const position = index + (bound.kind === 'preceding' ? -1 : 1) * Number(offset);
      return Math.min(Math.max(isEnd ? position + 1 : position, 0), rowCount);
    }
  }
}

/** A bound of a `RANGE` frame that lies `offset` away from the current row's key, among the rows whose key is not NULL. */
function rangeBound(
  preceding: boolean,
  offset: SqlNumber,
  isEnd: boolean,
  index: number,
  { keys, descending }: WindowOrdering,
  peers: { peerStart: number; peerEnd: number }
): number {
  const current = keys[index] ?? null;
  // Rows whose key is NULL are peers only of each other.
  if (current === null) return isEnd ? peers.peerEnd : peers.peerStart;
  const towardsEnd = preceding === Boolean(descending);
  const target = towardsEnd ? rangeKey(current).plus(toDecimal(offset)) : rangeKey(current).minus(toDecimal(offset));
  const direction = descending ? -1 : 1;
  for (const [position, key] of keys.entries()) {
    if (key === null) {
      if (position > index) return position;
      continue;
    }
    const order = direction * rangeKey(key).comparedTo(target);
    if (order > 0 || (!isEnd && order === 0)) return position;
  }
  return keys.length;
}

function rangeKey(value: Exclude<SqlValue, null>): SqlDecimal {
  if (!isNumber(value)) throw unsupported('数でない値での RANGE の枠');
  return toDecimal(value);
}

function compileFrom(sources: readonly TableSource[], level: QueryLevel): Source {
  if (sources.length === 0) return { columns: [], rows: () => [[]] };
  let result = compileSource(sources[0], level);
  for (const source of sources.slice(1)) result = crossJoin(result, compileSource(source, level), level);
  return result;
}

function crossJoin(left: Source, right: Source, level: QueryLevel): Source {
  return {
    columns: [...left.columns, ...right.columns],
    rows: (outer) => {
      const leftRows = left.rows(outer);
      const rightRows = right.rows(outer);
      const rows: Row[] = [];
      for (const leftRow of leftRows) {
        for (const rightRow of rightRows) {
          level.run.budget.spend();
          rows.push([...leftRow, ...rightRow]);
        }
      }
      return rows;
    },
  };
}

// code-gauge-allow functionCognitiveComplexity -- A name is looked up as a common table, a view, then a table, as SQL resolves it.
function compileSource(source: TableSource, level: QueryLevel): Source {
  const { run } = level;
  const { semantics } = run;
  switch (source.kind) {
    case 'table': {
      const nameKey = keyOf(semantics, source.name.parts.at(-1) as Identifier);
      const qualifier = source.alias ? keyOf(semantics, source.alias) : nameKey;
      const commonTable = source.name.parts.length === 1 ? level.commonTables.get(nameKey) : undefined;
      if (commonTable) {
        return {
          columns: commonTable.columns.map((column) => ({ ...column, table: qualifier, access: 'any' })),
          rows: (outer) => commonTable.evaluate(outer).rows,
        };
      }
      const view = run.database.view(nameKey);
      if (view) {
        const compiled = compileQuery(view.query, undefined, {
          ...viewRun(run, nameKey, source.name.parts.at(-1) as Identifier),
          source: view.source,
        });
        const columns = view.columns
          ? view.columns.map((name, index) => ({
              name,
              key: semantics.identifierKey(name),
              kind: compiled.columns[index]?.kind,
              type: compiled.columns[index]?.type,
            }))
          : compiled.columns;
        return {
          columns: columns.map((column) => ({ ...column, table: qualifier, access: 'any' })),
          rows: () => compiled.evaluate(undefined).rows,
        };
      }
      const table = run.database.table(nameKey);
      if (!table)
        throw new SqlRuntimeError(
          `表「${source.name.parts.map((part) => part.text).join('.')}」がありません。`,
          source.name
        );
      const origin: TableOrigin = {
        primaryKey: table.schema.keys.find((constraint) => constraint.primary)?.columns ?? [],
      };
      return {
        columns: table.schema.columns.map((column) => ({
          name: column.name,
          key: column.key,
          kind: column.type?.kind,
          type: column.type,
          table: qualifier,
          access: 'any',
          origin,
        })),
        rows: () => {
          const rows = run.database.table(nameKey)?.rows ?? [];
          run.budget.spend(rows.length);
          return rows;
        },
      };
    }
    case 'derived': {
      const compiled = level.nested(source.query);
      const qualifier = source.alias ? keyOf(semantics, source.alias) : undefined;
      const columns = renameColumns(compiled.columns, source.columns, run, source.alias ?? source);
      return {
        columns: columns.map((column) => ({ ...column, table: qualifier, access: 'any' })),
        rows: (outer) => compiled.evaluate(outer).rows,
      };
    }
    case 'join': {
      return compileJoin(source, level);
    }
  }
}

/** The run for compiling the query of the view `key`, which rejects the view if that query reads it. */
export function viewRun(run: RunContext, key: string, name: Identifier): RunContext {
  if (run.expandingViews?.has(key)) throw new SqlRuntimeError(`ビュー「${name.text}」が自分自身を読んでいます。`, name);
  // Each use compiles the view's query again, so views over views cost compile time that only this bounds.
  run.budget.spend();
  return { ...run, expandingViews: new Set([...(run.expandingViews ?? []), key]) };
}

function renameColumns(
  columns: readonly ResultColumn[],
  names: readonly Identifier[] | undefined,
  run: RunContext,
  at: { start: number; end: number }
): ResultColumn[] {
  if (!names) return [...columns];
  if (names.length !== columns.length)
    throw new SqlRuntimeError('列の名前の数が、問い合わせの列の数と合いません。', at);
  return names.map((name, index) => ({
    name: nameOf(run.semantics, name),
    key: keyOf(run.semantics, name),
    kind: columns[index]?.kind,
    type: columns[index]?.type,
  }));
}

function compileJoin(join: Join, level: QueryLevel): Source {
  const { run } = level;
  const left = compileSource(join.left, level);
  const right = compileSource(join.right, level);
  let usingKeys: string[] | undefined;
  if (join.using) usingKeys = join.using.map((name) => keyOf(run.semantics, name));
  else if (join.natural) {
    const rightKeys = new Set(
      right.columns.filter((column) => column.access !== 'qualified').map((column) => column.key)
    );
    usingKeys = left.columns
      .filter((column) => column.access !== 'qualified' && rightKeys.has(column.key))
      .map((column) => column.key);
  }
  if (usingKeys) return usingJoin(join, left, right, usingKeys, level);
  const columns = [...left.columns, ...right.columns];
  const on = join.on && compileExpression(join.on, level.context(level.scope(columns), 'ON'));
  return {
    columns,
    rows: (outer) =>
      joinRows(
        join.type,
        left.rows(outer),
        right.rows(outer),
        left.columns.length,
        right.columns.length,
        on && ((row) => truthOf(on({ row, outer }), level.run.semantics) === true),
        level
      ),
  };
}

/** A join on equal columns by name, whose merged columns come first and take the value of whichever side has one. */
function usingJoin(join: Join, left: Source, right: Source, keys: readonly string[], level: QueryLevel): Source {
  const pairs = keys.map((key) => [usingColumn(join, left, key, '左'), usingColumn(join, right, key, '右')] as const);
  const leftWidth = left.columns.length;
  const { semantics } = level.run;
  const matches = (row: Row): boolean =>
    pairs.every(([leftIndex, rightIndex]) => {
      const a = row[leftIndex];
      const b = row[leftWidth + rightIndex];
      return a !== null && b !== null && compareNonNull(a, b, semantics) === 0;
    });
  const type = join.type === 'cross' ? 'inner' : join.type;
  const joined = (outer: Frame | undefined): Row[] =>
    joinRows(type, left.rows(outer), right.rows(outer), leftWidth, right.columns.length, matches, level);
  const mergedValue = (row: Row, [leftIndex, rightIndex]: readonly [number, number]): SqlValue =>
    row[leftIndex] ?? row[leftWidth + rightIndex];
  const rightColumns = right.columns.map((column, index) =>
    qualifiedOnly(
      column,
      pairs.some(([, rightIndex]) => rightIndex === index)
    )
  );
  if (!semantics.usingColumnsFirst) {
    // Each merged column takes the place of the left table's column of the name.
    return {
      columns: [...left.columns, ...rightColumns],
      rows: (outer) =>
        joined(outer).map((row) => {
          const merged = [...row];
          for (const pair of pairs) merged[pair[0]] = mergedValue(row, pair);
          return merged;
        }),
    };
  }
  const merged: ScopeColumn[] = pairs.map(([leftIndex]) => ({
    ...left.columns[leftIndex],
    table: undefined,
    access: 'unqualified',
  }));
  const leftColumns = left.columns.map((column, index) =>
    qualifiedOnly(
      column,
      pairs.some(([leftIndex]) => leftIndex === index)
    )
  );
  return {
    columns: [...merged, ...leftColumns, ...rightColumns],
    rows: (outer) => joined(outer).map((row) => [...pairs.map((pair) => mergedValue(row, pair)), ...row]),
  };
}

/** The position of the column of one side of a `USING` join that the join's column names. */
function usingColumn(join: Join, source: Source, key: string, side: string): number {
  const indices = source.columns.flatMap((column, index) =>
    column.key === key && column.access !== 'qualified' ? [index] : []
  );
  if (indices.length !== 1) {
    throw new SqlRuntimeError(
      indices.length === 0
        ? `結合の${side}の表に列「${key}」がありません。`
        : `結合の${side}の表で列「${key}」が決まりません。`,
      join
    );
  }
  return indices[0];
}

function qualifiedOnly(column: ScopeColumn, hidden: boolean): ScopeColumn {
  return hidden ? { ...column, access: 'qualified' } : column;
}

// code-gauge-allow functionCognitiveComplexity -- Inner and outer joins share the matching loop, which pads unmatched rows of either side.
// code-gauge-allow functionParameterCount -- Inner and outer joins share the matching loop, which pads unmatched rows of either side.
function joinRows(
  type: Join['type'],
  leftRows: readonly Row[],
  rightRows: readonly Row[],
  leftWidth: number,
  rightWidth: number,
  condition: ((row: Row) => boolean) | undefined,
  level: QueryLevel
): Row[] {
  const rows: Row[] = [];
  const rightMatched = new Set<number>();
  const leftNulls: SqlValue[] = Array.from({ length: leftWidth }, () => null);
  const rightNulls: SqlValue[] = Array.from({ length: rightWidth }, () => null);
  for (const leftRow of leftRows) {
    let matched = false;
    for (const [rightIndex, rightRow] of rightRows.entries()) {
      level.run.budget.spend();
      const row = [...leftRow, ...rightRow];
      if (condition && !condition(row)) continue;
      matched = true;
      rightMatched.add(rightIndex);
      rows.push(row);
    }
    if (!matched && (type === 'left' || type === 'full')) rows.push([...leftRow, ...rightNulls]);
  }
  if (type === 'right' || type === 'full') {
    for (const [rightIndex, rightRow] of rightRows.entries()) {
      if (!rightMatched.has(rightIndex)) rows.push([...leftNulls, ...rightRow]);
    }
  }
  return rows;
}
