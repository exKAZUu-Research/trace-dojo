import type { SqlCell, SqlTableContents } from '../../../sql/execute';
import { type ColumnId, columnIdsOf, type SqlSource, type StepTable } from './columns';
import { groupsOf, keptRows, rowKey } from './compare';
import type { SqlStep } from './plan';
import type { SelectItem } from './selectItems';

/** The rows that learners joined: for each, the index of its row in every source, `undefined` for a row of `NULL`s. */
export type JoinedRow = (number | undefined)[];

export function joinRows(
  joined: readonly JoinedRow[],
  sources: readonly SqlSource[],
  tables: readonly SqlTableContents[]
): StepTable {
  const contents = sources.map(({ table }) => tables.find(({ name }) => name === table)?.rows ?? []);
  return {
    clause: 'from',
    columns: columnIdsOf(sources),
    rows: joined.map((indexes) => ({
      cells: sources.flatMap(({ columns }, source) => {
        const index = indexes[source];
        // oxlint-disable-next-line unicorn/no-null -- `null` is the `NULL` of SQL.
        return index === undefined ? columns.map(() => null) : contents[source][index];
      }),
    })),
  };
}

/**
 * Groups the rows before `GROUP BY` or before a window function's `PARTITION BY` by columns; without columns, they stay
 * as they are.
 */
export function groupRows({ clause, before }: SqlStep, columns: readonly ColumnId[]): StepTable {
  const { rows } = partitionRows({ ...before, rows: keptRows(before) }, columns);
  return {
    clause,
    columns: before.columns,
    rows: rows.toSorted((left, right) => (left.group ?? 0) - (right.group ?? 0)),
  };
}

/** Marks the rows of a table by the group that the values of columns put them in, keeping their order. */
export function partitionRows(table: StepTable, columns: readonly ColumnId[]): StepTable {
  const indexes = columns.map((column) => table.columns.indexOf(column));
  if (indexes.length === 0) return table;
  const keys = table.rows.map(({ cells }) => rowKey(indexes.map((index) => cells[index])));
  const groups = [...new Set(keys)];
  return { ...table, rows: table.rows.map(({ cells }, row) => ({ cells, group: groups.indexOf(keys[row]) })) };
}

/** A cell of the table that learners make in `SELECT`. */
export type SelectedCell =
  | { kind: 'value'; value: SqlCell }
  /** An aggregate or a window function, whose value learners work out. */
  | { kind: 'typed' }
  /** A column that has several values in a group. */
  | { kind: 'ambiguous' };

/** The rows of the items that learners took: one for each group once rows are grouped or aggregated. */
export function selectRows({ before }: SqlStep, items: readonly SelectItem[]): SelectedCell[][] {
  const rows = keptRows(before);
  const aggregated = items.some(({ kind }) => kind === 'aggregate') || rows.some(({ group }) => group !== undefined);
  const groups = aggregated ? groupsOf(rows) : rows.map((row) => [row]);
  return groups.map((group) =>
    items.map((item): SelectedCell => {
      if (item.kind !== 'column') return { kind: 'typed' };
      const index = before.columns.indexOf(item.column);
      const value = group[0].cells[index];
      return group.every(({ cells }) => rowKey([cells[index]]) === rowKey([value]))
        ? { kind: 'value', value }
        : { kind: 'ambiguous' };
    })
  );
}

/** Whether what learners typed is the value of a cell, however they write a number. */
export function typedCellMatches(typed: string, expected: SqlCell): boolean {
  const text = typed.normalize('NFKC').trim();
  if (expected === null) return text.toUpperCase() === 'NULL';
  if (typeof expected === 'string' || typeof expected === 'boolean') return text === String(expected);
  return /^-?\d+(?:\.\d+)?$/.test(text) && rowKey([{ decimal: text }]) === rowKey([expected]);
}
