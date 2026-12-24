import type { SqlLine } from './assembly';
import { type ColumnId, parseColumn, type SqlSource } from './columns';

/** The `OVER` of the one window function of a SELECT: where its `PARTITION BY` and its `ORDER BY` lie, if it has them. */
export interface SqlWindow {
  partition?: Span;
  order?: Span;
}

interface Span {
  start: number;
  end: number;
}

const OVER = /\bOVER\s*\(\s*(PARTITION\s+BY\s+[^()]*?)?\s*(ORDER\s+BY\s+[^()]*?)?\s*\)/dgi;
const PARTITION_BY = /^PARTITION\s+BY\s+/i;
const ORDER_BY = /^ORDER\s+BY\s+/i;

export function hasWindow(answer: string): boolean {
  return /\bOVER\s*\(/i.test(answer);
}

/** Reads the `OVER` of a SELECT, unless the SELECT has several window functions. */
export function parseWindow(answer: string): SqlWindow | undefined {
  const [match, ...others] = answer.matchAll(OVER);
  if (!match?.indices || others.length > 0) return undefined;
  const [partition, order] = [match.indices[1], match.indices[2]].map(
    (span) => span && { start: span[0], end: span[1] }
  );
  return { partition, order };
}

/** The columns that `PARTITION BY` reads, or `undefined` when it reads something else. */
export function partitionColumnsOf(clause: string, sources: readonly SqlSource[]): ColumnId[] | undefined {
  const columns = clause
    .replace(PARTITION_BY, '')
    .split(',')
    .map((column) => parseColumn(column.trim(), sources));
  return columns.every((column) => column !== undefined) ? columns : undefined;
}

/** The SQL of a step of `OVER` from the lines that learners assembled. */
export function windowLinesQuery(lines: readonly SqlLine[], clause: 'partitionBy' | 'windowOrder'): string | undefined {
  const [from, partition, order] = (['from', 'partitionBy', 'windowOrder'] as const).map(
    (name) => lines.find((line) => line.clause === name)?.sql
  );
  return from && windowStepQuery(clause, from, partition, order);
}

/**
 * SQL whose run records the table of a step of `OVER`: `GROUP BY` groups the rows as `PARTITION BY` does, and
 * `ORDER BY`, after the columns of the partitions, orders the rows of each partition as the window function sees them.
 */
export function windowStepQuery(
  clause: 'partitionBy' | 'windowOrder',
  from: string,
  partition: string | undefined,
  order: string | undefined
): string | undefined {
  const columns = partition?.replace(PARTITION_BY, '');
  if (clause === 'partitionBy') return columns && `SELECT ${columns} ${from} GROUP BY ${columns};`;
  const keys = order?.replace(ORDER_BY, '');
  return keys && `SELECT * ${from} ORDER BY ${columns ? `${columns}, ` : ''}${keys};`;
}
