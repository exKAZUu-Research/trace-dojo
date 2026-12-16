import type { SqlCell, SqlClause, SqlTableContents } from '../../../sql/execute';
import { type ColumnId, columnSql, sourceOf, type SqlSource } from './columns';
import { itemSql, type SelectItem } from './selectItems';

export const OPERATORS = ['=', '<>', '>', '>=', '<', '<=', 'BETWEEN', 'IN', 'LIKE', 'IS NULL', 'IS NOT NULL'] as const;
export type Operator = (typeof OPERATORS)[number];

export interface Condition {
  operand?: SelectItem;
  operator: Operator;
  /** What learners typed: the second is for `BETWEEN` only, and the first of `IN` lists its values with commas. */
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

export interface SortKey {
  item?: SelectItem;
  descending: boolean;
}

/** The parts that learners put in each clause, from which their SQL is written. */
export interface Assembly {
  base: string;
  joins: Join[];
  where: Conditions;
  groupBy: ColumnId[];
  having: Conditions;
  select: SelectItem[];
  orderBy: SortKey[];
  limit: string;
  offset: string;
}

const NUMBER = /^-?\d+(?:\.\d+)?$/;
const COUNT = /^\d+$/;

export function emptyAssembly(base: string): Assembly {
  return {
    base,
    joins: [],
    where: { connector: 'AND', list: [emptyCondition()] },
    groupBy: [],
    having: { connector: 'AND', list: [emptyCondition()] },
    select: [],
    orderBy: [{ descending: false }],
    limit: '',
    offset: '',
  };
}

export function emptyCondition(): Condition {
  return { operator: '=', values: ['', ''] };
}

export function assembledSources({ base, joins }: Assembly, tables: readonly SqlTableContents[]): SqlSource[] {
  return [base, ...joins.map(({ table }) => table)].flatMap((name) =>
    tables.filter((table) => table.name === name).map((table) => sourceOf(table))
  );
}

/** A line of the assembled SQL; `undefined` text stands for a clause that still lacks a part. */
export interface SqlLine {
  clause: SqlClause;
  sql: string | undefined;
}

/**
 * Writes the SQL up to a step, whose clauses are the model answer's: before `SELECT`, it takes every column, or those
 * that the rows are grouped by.
 */
export function assembleSql(
  assembly: Assembly,
  clauses: readonly SqlClause[],
  tables: readonly SqlTableContents[]
): SqlLine[] {
  const sources = assembledSources(assembly, tables);
  const columns = (ids: readonly ColumnId[]): string => ids.map((id) => columnSql(id, sources)).join(', ');
  const isNumeric = (item: SelectItem): boolean => isNumericItem(item, tables);
  const has = (clause: SqlClause): boolean => clauses.includes(clause);

  const lines: SqlLine[] = [
    { clause: 'select', sql: `SELECT ${has('groupBy') ? columns(assembly.groupBy) : '*'}` },
    { clause: 'from', sql: fromSql(assembly, sources) },
  ];
  if (has('select')) {
    const items = assembly.select.map((item) => itemSql(item, sources));
    lines[0].sql = items.length > 0 ? `SELECT ${items.join(', ')}` : undefined;
  }
  if (has('where'))
    lines.push({
      clause: 'where',
      sql: conditionsSql('WHERE', assembly.where, sources, isNumeric),
    });
  if (has('groupBy')) {
    const sql = assembly.groupBy.length > 0 ? `GROUP BY ${columns(assembly.groupBy)}` : undefined;
    lines.push({ clause: 'groupBy', sql });
  }
  if (has('having'))
    lines.push({
      clause: 'having',
      sql: conditionsSql('HAVING', assembly.having, sources, isNumeric),
    });
  if (has('orderBy')) lines.push({ clause: 'orderBy', sql: orderBySql(assembly.orderBy, sources) });
  if (has('limit')) lines.push({ clause: 'limit', sql: limitSql(assembly) });
  return lines;
}

function fromSql({ base, joins }: Assembly, sources: readonly SqlSource[]): string | undefined {
  const joined = joins.map(({ kind, table, left, right }) =>
    left && right ? `${kind} ${table} ON ${columnSql(left, sources)} = ${columnSql(right, sources)}` : undefined
  );
  return joined.includes(undefined) ? undefined : [`FROM ${base}`, ...joined].join('\n');
}

function conditionsSql(
  keyword: string,
  { connector, list }: Conditions,
  sources: readonly SqlSource[],
  isNumeric: (item: SelectItem) => boolean
): string | undefined {
  const conditions = list.map((condition) => conditionSql(condition, sources, isNumeric));
  return conditions.includes(undefined) ? undefined : `${keyword} ${conditions.join(` ${connector} `)}`;
}

function conditionSql(
  { operand, operator, values }: Condition,
  sources: readonly SqlSource[],
  isNumeric: (item: SelectItem) => boolean
): string | undefined {
  if (!operand) return undefined;
  const left = `${itemSql(operand, sources)} ${operator}`;
  const literal = (text: string): string | undefined => literalSql(text, operator !== 'LIKE' && isNumeric(operand));
  switch (operator) {
    case 'IS NULL':
    case 'IS NOT NULL': {
      return left;
    }
    case 'BETWEEN': {
      const [low, high] = values.map((value) => literal(value));
      return low && high && `${left} ${low} AND ${high}`;
    }
    case 'IN': {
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
 * that learners have not finished typing. Numbers may be typed in full-width digits, which Japanese input gives.
 */
function literalSql(typed: string, numeric: boolean): string | undefined {
  const text = typed.trim().replace(/^'(.*)'$/, '$1');
  if (numeric) {
    const number = text.normalize('NFKC');
    return NUMBER.test(number) ? number : undefined;
  }
  return text ? `'${text.replaceAll("'", "''")}'` : undefined;
}

function orderBySql(keys: readonly SortKey[], sources: readonly SqlSource[]): string | undefined {
  const written = keys.map(({ item, descending }) => item && `${itemSql(item, sources)}${descending ? ' DESC' : ''}`);
  return written.includes(undefined) ? undefined : `ORDER BY ${written.join(', ')}`;
}

function limitSql({ limit, offset }: Assembly): string | undefined {
  if (!COUNT.test(limit) || (offset && !COUNT.test(offset))) return undefined;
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
