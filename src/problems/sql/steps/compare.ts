import { rowsKey, type SqlRows } from '../../../sql/compare';
import type { SqlCell } from '../../../sql/execute';
import type { StepTable } from './columns';

/**
 * Whether two tables are the same after a clause. Only the rows that the clause kept count, in order only from
 * `ORDER BY` on and in the partitions of a window function, and the order in which `FROM` joins its tables does not
 * matter.
 */
export function stepTablesMatch(expected: StepTable, actual: StepTable): boolean {
  return expected.clause === actual.clause && stepTableKey(expected) === stepTableKey(actual);
}

export function keptRows({ rows }: Pick<StepTable, 'rows'>): StepTable['rows'] {
  return rows.filter(({ removed }) => !removed);
}

/** The rows of each group, in the order of their first rows. */
export function groupsOf(rows: StepTable['rows']): StepTable['rows'][] {
  return [...Map.groupBy(rows, ({ group }) => group).values()];
}

/** A string that only rows with equal cells share. */
export function rowKey(cells: SqlCell[]): string {
  return cellsKey([cells]);
}

function stepTableKey(table: StepTable): string {
  const rows = keptRows(table);
  switch (table.clause) {
    case 'from':
    case 'where':
    case 'exists':
    case 'set':
    case 'delete':
    case 'endTransaction': {
      return cellsKey(...sourceRows(table, rows));
    }
    case 'targets': {
      return cellsKey(
        ...sourceRows(
          table,
          rows.filter(({ targeted }) => targeted)
        )
      );
    }
    case 'groupBy':
    case 'having':
    case 'partitionBy': {
      return JSON.stringify(
        groupsOf(rows)
          .map((group) => cellsKey(...sourceRows(table, group)))
          .toSorted()
      );
    }
    case 'select':
    case 'distinct':
    case 'firstSelect':
    case 'secondSelect':
    case 'setOperation': {
      return cellsKey(
        rows.map(({ cells }) => cells),
        { columns: table.columns.map(() => '') }
      );
    }
    case 'windowOrder': {
      // The window function orders the rows of each partition on its own.
      return JSON.stringify(
        groupsOf(rows)
          .map((group) => {
            const [cells, { columns }] = sourceRows(table, group);
            return cellsKey(cells, { ordered: true, columns });
          })
          .toSorted()
      );
    }
    case 'orderBy':
    case 'limit': {
      return cellsKey(
        rows.map(({ cells }) => cells),
        { ordered: true, columns: table.columns.map(() => '') }
      );
    }
  }
}

/** Rows with their columns in an order that does not depend on the order of the joined tables. */
function sourceRows({ columns }: StepTable, rows: StepTable['rows']): [SqlCell[][], { columns: string[] }] {
  const sorted = columns.toSorted();
  const indexes = sorted.map((column) => columns.indexOf(column));
  return [rows.map(({ cells }) => indexes.map((index) => cells[index])), { columns: sorted }];
}

function cellsKey(
  rows: SqlRows['rows'],
  { ordered = false, columns = [] }: { ordered?: boolean; columns?: string[] } = {}
): string {
  return JSON.stringify(rowsKey({ columns, rows }, { ordered, columnNames: true }));
}
