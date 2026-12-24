import type { SqlDialectName } from '../../../sql/dialects';
import type { SqlCell, SqlTableContents } from '../../../sql/execute';
import { type ColumnId, columnSql, sourceOf, type SqlSource, type SqlStepClause } from './columns';
import type { SetOperator } from './compound';
import { type DeleteStatement, type SqlModification, targetsQuery } from './modification';
import { namedQueryFrame } from './namedQuery';
import type { SqlStep, SqlStepPlan } from './plan';
import { itemSql, type SelectItem } from './selectItems';
import type { TransactionEnd } from './transaction';
import { windowLinesQuery } from './window';

export const OPERATORS = [
  '=',
  '<>',
  '>',
  '>=',
  '<',
  '<=',
  'BETWEEN',
  'IN',
  'NOT IN',
  'LIKE',
  'IS NULL',
  'IS NOT NULL',
] as const;
export type Operator = (typeof OPERATORS)[number];
/** The operators that compare with one value, which a subquery can give. */
export const SINGLE_VALUE_OPERATORS: ReadonlySet<Operator> = new Set(['=', '<>', '>', '>=', '<', '<=']);
/** The operators that compare with a list of values. */
export const LIST_OPERATORS: ReadonlySet<Operator> = new Set(['IN', 'NOT IN']);

export interface Condition {
  operand?: SelectItem;
  operator: Operator;
  /** Whether the condition compares with the value of the subquery rather than with `values`. */
  subquery?: true;
  /** What learners typed: the second is for `BETWEEN` only, and the first of `LIST_OPERATORS` lists its values with commas. */
  values: [string, string];
}

export interface Conditions {
  connector: 'AND' | 'OR';
  list: Condition[];
}

export interface Join {
  kind: 'JOIN' | 'LEFT JOIN';
  table: string;
  left?: ColumnId;
  right?: ColumnId;
}

export const ARITHMETIC = ['+', '-', '*', '/'] as const;
export type Arithmetic = (typeof ARITHMETIC)[number];

/** A column that `SET` gives a new value: the typed value, or one computed from a column and it. */
export interface Assignment {
  column?: ColumnId;
  operand?: ColumnId;
  operator: Arithmetic;
  value: string;
}

export interface SortKey {
  item?: SelectItem;
  descending: boolean;
}

/** The parts that learners put in each clause, from which their SQL is written. */
export interface Assembly {
  dialect: SqlDialectName;
  base: string;
  joins: Join[];
  where: Conditions;
  groupBy: ColumnId[];
  having: Conditions;
  select: SelectItem[];
  /** The names that `AS` gives the taken columns by their position, which learners do not choose. */
  aliases?: SqlStepPlan['aliases'];
  orderBy: SortKey[];
  /** The `PARTITION BY` and the `ORDER BY` of the `OVER` of a window function. */
  partitionBy: ColumnId[];
  windowOrder: SortKey[];
  limit: string;
  offset: string;
  set: Assignment[];
  /** The second of two SELECTs that `setOperator` combines; the first is `base` and `select`. */
  second: { base: string; select: SelectItem[] };
  setOperator?: SetOperator;
  /** The columns that tie a row of the query of `EXISTS` to the row of the SELECT that tests it. */
  exists: { inner?: ColumnId; outer?: ColumnId };
  transactionEnd?: TransactionEnd;
  deleteStatement?: DeleteStatement;
}

const DELETE_HEADS: Record<DeleteStatement, (table: string) => string> = {
  DELETE: (table) => `DELETE FROM ${table}`,
  SELECT: (table) => `SELECT * FROM ${table}`,
};

const NUMBER = /^-?\d+(?:\.\d+)?$/;
const COUNT = /^\d+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function emptyAssembly(dialect: SqlDialectName, base: string): Assembly {
  return {
    dialect,
    base,
    joins: [],
    where: { connector: 'AND', list: [emptyCondition()] },
    groupBy: [],
    having: { connector: 'AND', list: [emptyCondition()] },
    select: [],
    orderBy: [{ descending: false }],
    partitionBy: [],
    windowOrder: [{ descending: false }],
    limit: '',
    offset: '',
    set: [emptyAssignment()],
    second: { base, select: [] },
    exists: {},
  };
}

export function emptyCondition(): Condition {
  return { operator: '=', values: ['', ''] };
}

export function emptyAssignment(): Assignment {
  return { operator: '+', value: '' };
}

export function assembledSources({ base, joins }: Assembly, tables: readonly SqlTableContents[]): SqlSource[] {
  return [base, ...joins.map(({ table }) => table)].flatMap((name) =>
    tables.filter((table) => table.name === name).map((table) => sourceOf(table))
  );
}

/**
 * A line of the assembled SQL: a clause, or text that learners do not make. `undefined` text stands for a clause that
 * still lacks a part, shown as `placeholder`.
 */
export interface SqlLine extends Partial<Pick<SqlStep, 'clause' | 'part'>> {
  sql: string | undefined;
  placeholder?: string;
}

/**
 * Writes the SQL up to a step, whose clauses are the model answer's: before `SELECT`, it takes every column, or those
 * that the rows are grouped by.
 */
export function assembleSql(
  assembly: Assembly,
  clauses: readonly SqlStepClause[],
  tables: readonly SqlTableContents[],
  /** The SQL of the subquery whose value a condition of `WHERE` may compare with. */
  subquery?: string
): SqlLine[] {
  const sources = assembledSources(assembly, tables);
  const columns = (ids: readonly ColumnId[]): string => ids.map((id) => columnSql(id, sources)).join(', ');
  const isNumeric = (item: SelectItem): boolean => isNumericItem(item, tables);
  const has = (clause: SqlStepClause): boolean => clauses.includes(clause);

  // A SELECT with a window function has only the clauses of `OVER` besides its `FROM`, as `planWindow` makes sure.
  if (has('partitionBy') || has('windowOrder')) {
    return [...windowLines(assembly, has, sources), { clause: 'from', sql: fromSql(assembly, sources) }];
  }
  const lines: SqlLine[] = [
    { clause: 'select', sql: `SELECT ${has('groupBy') ? columns(assembly.groupBy) : '*'}` },
    { clause: 'from', sql: fromSql(assembly, sources) },
  ];
  if (has('select')) {
    const items = assembly.select.map((item, index) => `${itemSql(item, sources)}${aliasSql(index, assembly)}`);
    lines[0].sql = items.length > 0 ? `SELECT ${items.join(', ')}` : undefined;
  }
  if (has('where'))
    lines.push({
      clause: 'where',
      sql: conditionsSql('WHERE', assembly.dialect, assembly.where, sources, isNumeric, subquery),
    });
  if (has('groupBy')) {
    const sql = assembly.groupBy.length > 0 ? `GROUP BY ${columns(assembly.groupBy)}` : undefined;
    lines.push({ clause: 'groupBy', sql });
  }
  if (has('having'))
    lines.push({
      clause: 'having',
      sql: conditionsSql('HAVING', assembly.dialect, assembly.having, sources, isNumeric),
    });
  if (has('orderBy')) lines.push({ clause: 'orderBy', sql: orderBySql(assembly.orderBy, sources) });
  if (has('limit')) lines.push({ clause: 'limit', sql: limitSql(assembly) });
  return lines;
}

/**
 * Writes a SELECT with one window function, whose `OVER` has a line for each of its clauses, as each makes a step. A
 * SELECT of no window function or of several is not finished yet.
 */
function windowLines(
  assembly: Assembly,
  has: (clause: SqlStepClause) => boolean,
  sources: readonly SqlSource[]
): SqlLine[] {
  const { select, partitionBy, windowOrder } = assembly;
  const over = select.findIndex(({ kind }) => kind === 'window');
  // The name of the window function comes after its `OVER`.
  const items = select.map(
    (item, index) => `${itemSql(item, sources)}${index === over ? '' : aliasSql(index, assembly)}`
  );
  const finished = has('select') && over !== -1 && select.filter(({ kind }) => kind === 'window').length === 1;
  const lines: SqlLine[] = [
    {
      clause: 'select',
      sql: finished ? `SELECT ${items.slice(0, over + 1).join(', ')} OVER (` : undefined,
      placeholder: 'SELECT … OVER (',
    },
  ];
  if (has('partitionBy')) {
    const sql =
      partitionBy.length > 0 ? `PARTITION BY ${partitionBy.map((id) => columnSql(id, sources)).join(', ')}` : undefined;
    lines.push({ clause: 'partitionBy', sql });
  }
  if (has('windowOrder')) lines.push({ clause: 'windowOrder', sql: orderBySql(windowOrder, sources) });
  const end = finished ? [`)${aliasSql(over, assembly)}`, ...items.slice(over + 1)] : [')'];
  lines.push({ clause: 'select', sql: end.join(', ') });
  return lines;
}

function aliasSql(index: number, { aliases }: Assembly): string {
  const alias = aliases?.[index];
  return alias === undefined ? '' : ` AS ${alias}`;
}

/** Writes an UPDATE or a DELETE of the table that learners start from. */
export function assembleModification(
  kind: SqlModification['kind'],
  assembly: Assembly,
  tables: readonly SqlTableContents[]
): SqlLine[] {
  const sources = assembledSources(assembly, tables);
  return [
    kind === 'set'
      ? { clause: kind, sql: assignmentsSql(assembly, sources, tables), placeholder: `UPDATE ${assembly.base} SET …` }
      : {
          clause: kind,
          sql: assembly.deleteStatement && DELETE_HEADS[assembly.deleteStatement](assembly.base),
          placeholder: `… FROM ${assembly.base}`,
        },
    {
      clause: 'targets',
      sql: conditionsSql('WHERE', assembly.dialect, assembly.where, sources, (item) => isNumericItem(item, tables)),
    },
  ];
}

interface Pair<T> {
  main: T;
  inner: T;
}

/**
 * Writes a SELECT and the query that it reads, which learners make first. A subquery of `WHERE` goes into its condition
 * once learners reach the SELECT; until then, the SELECT is not theirs yet.
 */
export function assembleNamedQuery(
  { kind, name, columns }: NonNullable<SqlStepPlan['named']>,
  assemblies: Pair<Assembly>,
  clauses: Pair<readonly SqlStepClause[]>,
  tables: Pair<readonly SqlTableContents[]>
): SqlLine[] {
  const inner = assembleSql(assemblies.inner, clauses.inner, tables.inner).map((line): SqlLine => ({
    ...line,
    part: kind,
  }));
  const reached = clauses.main.length > 0;
  if (kind === 'scalar' || kind === 'exists') {
    if (!reached) return inner;
    if (kind === 'scalar') return assembleSql(assemblies.main, clauses.main, tables.main, linesSql(inner, ' '));
    const lines = assembleSql(assemblies.main, clauses.main, tables.main);
    const { inner: innerColumn, outer } = assemblies.main.exists;
    const { connector, list } = assemblies.inner.where;
    const sql =
      innerColumn && outer && existsSql(inner, `${innerColumn} = ${outer}`, connector === 'OR' && list.length > 1);
    // `assembleSql` writes the SELECT and the FROM first, and EXISTS is the WHERE that follows them.
    return [...lines.slice(0, 2), { clause: 'exists', sql }, ...lines.slice(2)];
  }
  const { head, tail } = namedQueryFrame(kind, name, columns);
  const block: SqlLine[] = [{ sql: head }, ...inner, { sql: tail }];
  const lines: SqlLine[] = reached
    ? assembleSql(assemblies.main, clauses.main, tables.main)
    : [{ clause: 'select', sql: undefined, placeholder: 'SELECT …' }];
  if (kind !== 'from') return [...block, ...lines];
  const from = lines.findIndex(({ clause }) => clause === 'from');
  return from === -1 ? [...lines, ...block] : lines.toSpliced(from, 1, ...block);
}

/** `WHERE EXISTS` of the query, with the condition that ties the query to the row of the SELECT added to its `WHERE`. */
function existsSql(query: readonly SqlLine[], tie: string, disjunction: boolean): string | undefined {
  const where = query.find(({ clause }) => clause === 'where');
  // `AND` binds tighter than `OR`, so the tie would hold for the first of OR's conditions only.
  const conditions = (sql: string): string => (disjunction ? `(${sql})` : sql);
  const lines = where
    ? query.map((line) =>
        line === where
          ? {
              ...line,
              sql: line.sql?.replace(/^WHERE (.*)$/s, (_, list: string) => `WHERE ${tie} AND ${conditions(list)}`),
            }
          : line
      )
    : [...query, { sql: `WHERE ${tie}` }];
  const sql = linesSql(lines, ' ');
  return sql && `WHERE EXISTS (${sql})`;
}

function linesSql(lines: readonly SqlLine[], separator = '\n'): string | undefined {
  return lines.some(({ sql }) => sql === undefined) ? undefined : lines.map(({ sql }) => sql).join(separator);
}

/** Writes an UPDATE or a DELETE in a transaction, and the end of the transaction once learners reach it. */
export function assembleTransaction(
  kind: SqlModification['kind'],
  assembly: Assembly,
  ending: boolean,
  tables: readonly SqlTableContents[]
): SqlLine[] {
  const statement = assembleModification(kind, assembly, tables);
  if (!ending) return [{ sql: 'BEGIN;' }, ...statement];
  const last = statement.at(-1);
  return [
    { sql: 'BEGIN;' },
    ...statement.slice(0, -1),
    ...(last ? [{ ...last, sql: last.sql && `${last.sql};` }] : []),
    { clause: 'endTransaction', sql: assembly.transactionEnd, placeholder: 'COMMIT または ROLLBACK' },
  ];
}

/** Writes two SELECTs of a table each and the set operation that combines them. */
export function assembleCompound(assembly: Assembly, tables: readonly SqlTableContents[]): SqlLine[] {
  const querySql = ({ base, select }: Assembly['second']): string | undefined => {
    const sources = tables.filter(({ name }) => name === base).map((table) => sourceOf(table));
    const items = select.map((item) => itemSql(item, sources));
    return items.length > 0 ? `SELECT ${items.join(', ')} FROM ${base}` : undefined;
  };
  return [
    { clause: 'firstSelect', sql: querySql(assembly), placeholder: `SELECT … FROM ${assembly.base}` },
    { clause: 'setOperation', sql: assembly.setOperator },
    { clause: 'secondSelect', sql: querySql(assembly.second), placeholder: `SELECT … FROM ${assembly.second.base}` },
  ];
}

/** The tables that the SQL of a step reads, which name its columns. */
export function stepSources(
  assembly: Assembly,
  clause: SqlStepClause,
  tables: readonly SqlTableContents[]
): SqlSource[] {
  if (clause !== 'secondSelect') return assembledSources(assembly, tables);
  return tables.filter(({ name }) => name === assembly.second.base).map((table) => sourceOf(table));
}

/**
 * The SQL that gives the table of a step: the assembled SQL, except that the `WHERE` of an UPDATE or a DELETE runs in a
 * SELECT, before learners make the rest of the statement, and that each SELECT of a set operation and the query that
 * the SELECT reads (see `NamedQueryKind`) run on their own.
 */
export function stepQuery(
  lines: readonly SqlLine[],
  { clause, part }: Pick<SqlStep, 'clause' | 'part'>,
  base: string
): string | undefined {
  if (clause === 'partitionBy' || clause === 'windowOrder') return windowLinesQuery(lines, clause);
  const alone = clause === 'targets' || clause === 'firstSelect' || clause === 'secondSelect';
  const used =
    part !== undefined
      ? lines.filter((line) => line.part === part)
      : alone
        ? lines.filter((line) => line.clause === clause)
        : lines;
  const sql = linesSql(used);
  if (sql === undefined) return undefined;
  return clause === 'targets' ? targetsQuery(base, sql) : `${sql};`;
}

function fromSql({ base, joins }: Assembly, sources: readonly SqlSource[]): string | undefined {
  const joined = joins.map(({ kind, table, left, right }) =>
    left && right ? `${kind} ${table} ON ${columnSql(left, sources)} = ${columnSql(right, sources)}` : undefined
  );
  return joined.includes(undefined) ? undefined : [`FROM ${base}`, ...joined].join('\n');
}

function conditionsSql(
  keyword: string,
  dialect: SqlDialectName,
  { connector, list }: Conditions,
  sources: readonly SqlSource[],
  isNumeric: (item: SelectItem) => boolean,
  subquery?: string
): string | undefined {
  const conditions = list.map((condition) => conditionSql(dialect, condition, sources, isNumeric, subquery));
  return conditions.includes(undefined) ? undefined : `${keyword} ${conditions.join(` ${connector} `)}`;
}

function conditionSql(
  dialect: SqlDialectName,
  { operand, operator, values, subquery: comparesWithSubquery }: Condition,
  sources: readonly SqlSource[],
  isNumeric: (item: SelectItem) => boolean,
  subquery: string | undefined
): string | undefined {
  if (!operand) return undefined;
  const left = `${itemSql(operand, sources)} ${operator}`;
  if (comparesWithSubquery && SINGLE_VALUE_OPERATORS.has(operator)) return subquery && `${left} (${subquery})`;
  const literal = (text: string): string | undefined =>
    literalSql(dialect, text, operator !== 'LIKE' && isNumeric(operand));
  switch (operator) {
    case 'IS NULL':
    case 'IS NOT NULL': {
      return left;
    }
    case 'BETWEEN': {
      const [low, high] = values.map((value) => literal(value));
      return low && high && `${left} ${low} AND ${high}`;
    }
    case 'IN':
    case 'NOT IN': {
      const literals = values[0].split(/[,、，]/).map((value) => literal(value));
      return literals.includes(undefined) ? undefined : `${left} (${literals.join(', ')})`;
    }
    default: {
      const right = literal(values[0]);
      return right && `${left} ${right}`;
    }
  }
}

/**
 * Writes a value as SQL does, quoting text whether or not learners typed the quotes, or returns `undefined` for one
 * that learners have not finished typing. Numbers may be typed in full-width digits, which Japanese input gives. Oracle
 * reads text as a date by a setting of the session, which `DATE` before the text does not depend on.
 */
function literalSql(dialect: SqlDialectName, typed: string, numeric: boolean): string | undefined {
  const text = typed.trim().replace(/^(?:DATE\s*)?'(.*)'$/i, '$1');
  if (numeric) {
    const number = text.normalize('NFKC');
    return NUMBER.test(number) ? number : undefined;
  }
  if (!text) return undefined;
  const literal = `'${text.replaceAll("'", "''")}'`;
  return dialect === 'oracle' && DATE.test(text) ? `DATE ${literal}` : literal;
}

function assignmentsSql(
  { dialect, base, set }: Assembly,
  sources: readonly SqlSource[],
  tables: readonly SqlTableContents[]
): string | undefined {
  const written = set.map(({ column, operand, operator, value }) => {
    if (!column) return;
    const literal = literalSql(
      dialect,
      value,
      operand !== undefined || isNumericItem({ kind: 'column', column }, tables)
    );
    const computed = operand ? `${columnSql(operand, sources)} ${operator} ${literal}` : literal;
    return literal && `${columnSql(column, sources)} = ${computed}`;
  });
  return written.includes(undefined) ? undefined : `UPDATE ${base} SET ${written.join(', ')}`;
}

function orderBySql(keys: readonly SortKey[], sources: readonly SqlSource[]): string | undefined {
  const written = keys.map(({ item, descending }) => item && `${itemSql(item, sources)}${descending ? ' DESC' : ''}`);
  return written.includes(undefined) ? undefined : `ORDER BY ${written.join(', ')}`;
}

function limitSql({ dialect, limit, offset }: Assembly): string | undefined {
  if (!COUNT.test(limit) || (offset && !COUNT.test(offset))) return undefined;
  if (dialect === 'oracle') {
    return offset ? `OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY` : `FETCH FIRST ${limit} ROWS ONLY`;
  }
  return offset ? `LIMIT ${limit} OFFSET ${offset}` : `LIMIT ${limit}`;
}

function isNumericItem(item: SelectItem, tables: readonly SqlTableContents[]): boolean {
  if (item.kind === 'aggregate' && item.aggregate !== 'MAX' && item.aggregate !== 'MIN') return true;
  const [tableName, columnName] = item.column?.split('.') ?? [];
  const table = tables.find(({ name }) => name === tableName);
  const index = table?.columns.indexOf(columnName) ?? -1;
  return table?.rows.some((row) => isNumber(row[index])) ?? false;
}

function isNumber(cell: SqlCell | undefined): boolean {
  return typeof cell === 'number' || typeof cell === 'bigint' || (cell !== null && typeof cell === 'object');
}
