import { type ColumnId, columnIdsOf, columnSql, parseColumn, type SqlSource } from './columns';

export const AGGREGATES = {
  COUNT: '件数',
  SUM: '合計',
  AVG: '平均',
  MAX: '最大',
  MIN: '最小',
} as const;
export type Aggregate = keyof typeof AGGREGATES;

/** A column of a result that learners can assemble: a column of the tables, or an aggregate of one. */
export type SelectItem =
  | { kind: 'column'; column: ColumnId }
  /** `column` is `undefined` for `COUNT(*)`. */
  | { kind: 'aggregate'; aggregate: Aggregate; column: ColumnId | undefined };

export function itemSql(item: SelectItem, sources: readonly SqlSource[]): string {
  if (item.kind === 'column') return columnSql(item.column, sources);
  return `${item.aggregate}(${item.column ? columnSql(item.column, sources) : '*'})`;
}

export function itemLabel(item: SelectItem, sources: readonly SqlSource[]): string {
  if (item.kind === 'column') return columnSql(item.column, sources);
  const label = AGGREGATES[item.aggregate];
  return item.column ? `${columnSql(item.column, sources)} の${label}` : label;
}

export function itemsEqual(left: SelectItem, right: SelectItem): boolean {
  return (
    left.column === right.column &&
    (left.kind === 'aggregate' ? left.aggregate : undefined) ===
      (right.kind === 'aggregate' ? right.aggregate : undefined)
  );
}

const ITEM =
  /^(?:(?<aggregate>COUNT|SUM|AVG|MAX|MIN)\((?<argument>\*|[\w.]+)\)|(?<column>\*|[\w.]+))(?:\s+AS\s+\S+)?$/i;

/** Reads a `SELECT` clause, or returns `undefined` when it has an item that learners cannot assemble. */
export function parseSelectItems(clause: string, sources: readonly SqlSource[]): SelectItem[] | undefined {
  const items = clause
    .replace(/^SELECT\s+(?:DISTINCT\s+)?/i, '')
    .split(',')
    .map((item) => parseItem(item.trim(), sources));
  return items.every((item) => item !== undefined) ? items.flat() : undefined;
}

/** Reads an item of a `SELECT` clause, of which `*` stands for several. */
export function parseItem(sql: string, sources: readonly SqlSource[]): SelectItem[] | undefined {
  const { aggregate, argument, column } = ITEM.exec(sql)?.groups ?? {};
  if (column === '*') return columnIdsOf(sources).map((id) => ({ kind: 'column', column: id }));
  if (column) {
    const id = parseColumn(column, sources);
    return id && [{ kind: 'column', column: id }];
  }
  if (!aggregate) return undefined;
  const id = argument === '*' ? undefined : parseColumn(argument, sources);
  if (argument !== '*' && !id) return undefined;
  return [{ kind: 'aggregate', aggregate: aggregate.toUpperCase() as Aggregate, column: id }];
}
