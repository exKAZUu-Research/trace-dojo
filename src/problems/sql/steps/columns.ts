import type { SqlClause, SqlClauseRow, SqlClauseTable, SqlTableContents } from '../../../sql/execute';

/** A table that `FROM` reads, under the name that the SQL gives it. */
export interface SqlSource {
  alias: string;
  table: string;
  columns: string[];
}

/** A column named by its table whatever alias the SQL uses, such as `orders.id`. */
export type ColumnId = `${string}.${string}`;

/**
 * What a step makes: a clause of a SELECT; a part of an UPDATE or a DELETE, whose `WHERE` picks the rows (`targets`)
 * that `SET` changes or `DELETE` removes; a part of two SELECTs that `UNION`, `INTERSECT`, `EXCEPT` or `MINUS`
 * combines; or a part of the `OVER` of a window function, which splits the rows (`partitionBy`) or orders them
 * (`windowOrder`).
 */
export type SqlStepClause =
  | SqlClause
  | 'targets'
  | 'set'
  | 'delete'
  | 'endTransaction'
  | 'exists'
  | 'firstSelect'
  | 'secondSelect'
  | 'setOperation'
  | 'partitionBy'
  | 'windowOrder';

export interface StepRow extends SqlClauseRow {
  /** Whether the `WHERE` of an UPDATE or a DELETE picked the row. */
  targeted?: true;
}

export interface StepTable {
  clause: SqlStepClause;
  /** {@link ColumnId}s, except the names of the result's columns from the `SELECT` of a query on. */
  columns: string[];
  rows: StepRow[];
}

export function sourceOf({ name, columns }: SqlTableContents): SqlSource {
  return { alias: name, table: name, columns };
}

export function columnIdsOf(sources: readonly SqlSource[]): ColumnId[] {
  return sources.flatMap(({ table, columns }) => columns.map((column): ColumnId => `${table}.${column}`));
}

/** A column as the SQL writes it, which qualifies it only when `FROM` reads several tables. */
export function columnSql(id: ColumnId, sources: readonly SqlSource[]): string {
  const [table, column] = id.split('.');
  return sources.length > 1 ? `${sources.find((source) => source.table === table)?.alias}.${column}` : column;
}

/** Reads a column that the SQL wrote; one without a table's name belongs to the only table that has it. */
export function parseColumn(sql: string, sources: readonly SqlSource[]): ColumnId | undefined {
  const [column, alias] = sql.split('.').toReversed();
  const owners = sources.filter(
    (source) => source.columns.includes(column) && (alias === undefined || source.alias === alias)
  );
  return owners.length === 1 ? `${owners[0].table}.${column}` : undefined;
}

/** The table a clause left, with its columns named alike whatever aliases the SQL uses. */
export function stepTableOf({ clause, columns, rows }: SqlClauseTable, sources: readonly SqlSource[]): StepTable {
  const readsSources = clause === 'from' || clause === 'where' || clause === 'groupBy' || clause === 'having';
  return { clause, columns: readsSources ? columnIdsOf(sources) : columns, rows };
}
