import type { SqlCell, SqlResultTable, SqlTableContents } from './execute';

/** The columns and rows of a result or a table. */
export interface SqlRows {
  columns: readonly string[];
  rows: readonly (readonly SqlCell[])[];
}

/**
 * A result or a table in a form where those that compare equal are deeply equal, so that a test can show what differs.
 * Columns are their names, or only their count when names do not matter, and rows are strings, sorted when their order
 * does not matter.
 */
export interface SqlRowsKey {
  columns: readonly string[] | number;
  rows: readonly string[];
}

export interface SqlTableKey extends SqlRowsKey {
  name: string;
}

/**
 * Whether a query's result equals the expected one: the same columns in the same order, and the same rows, in the same
 * order only when the expected query orders them. Column names matter only under `columnNames`, so that by default a
 * column may have any alias. Numbers compare by value whatever cell holds them, and `NULL` equals `NULL`.
 */
export function resultsMatch(
  expected: SqlResultTable,
  actual: SqlResultTable,
  { columnNames = false }: { columnNames?: boolean } = {}
): boolean {
  const comparison = { ordered: expected.ordered, columnNames };
  return keysMatch(rowsKey(expected, comparison), rowsKey(actual, comparison));
}

/**
 * Whether the tables after a run equal the expected ones: the same tables by name, each with the same columns in the
 * same order and the same rows in any order, compared as {@link resultsMatch} compares cells.
 */
export function tablesMatch(expected: readonly SqlTableContents[], actual: readonly SqlTableContents[]): boolean {
  return keysMatch(tablesKey(expected, { columnNames: true }), tablesKey(actual, { columnNames: true }));
}

function keysMatch(expected: SqlRowsKey | SqlTableKey[], actual: SqlRowsKey | SqlTableKey[]): boolean {
  return JSON.stringify(expected) === JSON.stringify(actual);
}

export function tablesKey(
  tables: readonly (SqlRows & { name: string })[],
  { columnNames }: { columnNames: boolean }
): SqlTableKey[] {
  return tables
    .map((table) => ({ name: table.name, ...rowsKey(table, { ordered: false, columnNames }) }))
    .toSorted((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
}

export function rowsKey(
  table: SqlRows,
  { ordered, columnNames }: { ordered: boolean; columnNames: boolean }
): SqlRowsKey {
  const rows = table.rows.map((row) => JSON.stringify(row.map(cellKey)));
  return { columns: columnNames ? table.columns : table.columns.length, rows: ordered ? rows : rows.toSorted() };
}

/**
 * Floats compare exactly: both sides come from this runtime, and a tolerance would make equality intransitive, which
 * sorting unordered rows relies on.
 */
function cellKey(cell: SqlCell): string {
  if (cell === null) return 'null';
  if (typeof cell === 'number' || typeof cell === 'bigint') return `number:${normalizeNumber(String(cell))}`;
  if (typeof cell === 'object') return `number:${normalizeNumber(cell.decimal)}`;
  return `${typeof cell}:${String(cell)}`;
}

/** Writes a number's text without exponent, a plus sign, or redundant zeros, so that `1.50` and `1.5` read alike. */
function normalizeNumber(text: string): string {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text.trim());
  if (!match) return text.trim().toLowerCase();
  const [, sign = '', integer = '', fraction = '', exponent = '0'] = match;
  let digits = integer + fraction;
  let point = integer.length + Number(exponent);
  if (point < 0) {
    digits = '0'.repeat(-point) + digits;
    point = 0;
  }
  digits = digits.padEnd(point, '0');
  const whole = digits.slice(0, point).replace(/^0+/, '') || '0';
  const decimals = digits.slice(point).replace(/0+$/, '');
  const negative = sign === '-' && (whole !== '0' || decimals !== '');
  return `${negative ? '-' : ''}${whole}${decimals ? `.${decimals}` : ''}`;
}
