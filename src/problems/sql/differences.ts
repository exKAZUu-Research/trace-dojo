import type { SqlCell } from '../../sql/execute';

export interface SqlRows {
  columns: string[];
  rows: SqlCell[][];
}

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
            !expectedRow || columnIndex >= expectedRow.length || !cellsEqual(expectedRow[columnIndex], cell)
        );
      }),
      missingRows: Math.max(0, expected.rows.length - actual.rows.length),
    };
  }
  const unmatched = [...expected.rows];
  const cells = actual.rows.map((row) => {
    const index = unmatched.findIndex((expectedRow) => rowsEqual(expectedRow, row));
    if (index === -1) return row.map(() => true);
    unmatched.splice(index, 1);
    return row.map(() => false);
  });
  return { columnsDiffer, cells, missingRows: unmatched.length };
}

export function hasDifferences({ columnsDiffer, cells, missingRows }: SqlRowsDifferences): boolean {
  return columnsDiffer || missingRows > 0 || cells.some((row) => row.includes(true));
}

/** Compares numbers by value whatever their representation, and `NULL` as equal to `NULL`. */
export function cellsEqual(left: SqlCell, right: SqlCell): boolean {
  const leftNumber = numberText(left);
  const rightNumber = numberText(right);
  if (leftNumber !== undefined || rightNumber !== undefined) return leftNumber === rightNumber;
  return left === right;
}

function rowsEqual(left: SqlCell[], right: SqlCell[]): boolean {
  return left.length === right.length && left.every((cell, index) => cellsEqual(cell, right[index]));
}

function numberText(cell: SqlCell): string | undefined {
  if (typeof cell === 'number' || typeof cell === 'bigint') return String(cell);
  if (cell !== null && typeof cell === 'object') return cell.decimal;
  return undefined;
}
