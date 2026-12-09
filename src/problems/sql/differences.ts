import { rowsKey, type SqlRows } from '../../sql/compare';
import type { SqlCell } from '../../sql/execute';

/** Where a table differs from the one it should equal, for showing learners what to fix. */
export interface SqlRowsDifferences {
  columnsDiffer: boolean;
  /** For each row and cell of the actual table, whether it differs from the expected table. */
  cells: boolean[][];
  /** How many rows of the expected table the actual table lacks. */
  missingRows: number;
}

export interface SqlRowsComparison {
  /** Whether the expected table fixes the order of its rows. */
  ordered: boolean;
  /** Whether the columns must have the same names, or only the same count. */
  columnNames: boolean;
}

/** Marks what `resultsMatch` and `tablesMatch` of `src/sql/compare.ts` find unequal, comparing cells as they do. */
export function rowsDifferences(
  expected: SqlRows,
  actual: SqlRows,
  { ordered, columnNames }: SqlRowsComparison
): SqlRowsDifferences {
  const columnsDiffer = columnNames
    ? expected.columns.length !== actual.columns.length ||
      expected.columns.some((column, index) => column !== actual.columns[index])
    : expected.columns.length !== actual.columns.length;
  if (ordered) {
    return {
      columnsDiffer,
      cells: actual.rows.map((row, rowIndex) => {
        const expectedRow = expected.rows[rowIndex];
        return row.map(
          (cell, columnIndex) =>
            !expectedRow || columnIndex >= expectedRow.length || cellKey(expectedRow[columnIndex]) !== cellKey(cell)
        );
      }),
      missingRows: Math.max(0, expected.rows.length - actual.rows.length),
    };
  }
  const unmatched = rowKeys(expected);
  const cells = rowKeys(actual).map((key, rowIndex) => {
    const index = unmatched.indexOf(key);
    if (index !== -1) unmatched.splice(index, 1);
    return actual.rows[rowIndex].map(() => index === -1);
  });
  return { columnsDiffer, cells, missingRows: unmatched.length };
}

function rowKeys(table: SqlRows): string[] {
  return [...rowsKey(table, { ordered: true, columnNames: false }).rows];
}

function cellKey(cell: SqlCell): string | undefined {
  return rowsKey({ columns: [], rows: [[cell]] }, { ordered: true, columnNames: false }).rows[0];
}
