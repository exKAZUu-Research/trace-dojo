import type { SqlExecution, SqlResultTable, SqlTableContents } from '../../sql/execute';
import { hasDifferences, rowsDifferences } from './differences';

/**
 * What a problem compares: the rows of the last query, or every table after the SQL. The model answer decides which,
 * so a learner's SQL is judged by the same part even when it also runs other statements.
 */
export type SqlOutcome = { kind: 'result'; table: SqlResultTable } | { kind: 'tables'; tables: SqlTableContents[] };

export function targetOf(execution: Extract<SqlExecution, { kind: 'executed' }>): SqlOutcome {
  return execution.result ? { kind: 'result', table: execution.result } : { kind: 'tables', tables: execution.tables };
}

/** The part of a run that `target` compares, or `undefined` when the run returns no rows for a result target. */
export function outcomeLike(
  target: SqlOutcome,
  execution: Extract<SqlExecution, { kind: 'executed' }>
): SqlOutcome | undefined {
  if (target.kind === 'tables') return { kind: 'tables', tables: execution.tables };
  return execution.result && { kind: 'result', table: execution.result };
}

/**
 * Whether `actual` equals `expected`: a result has the same number of columns, whatever their names, and the same
 * rows, in the same order only when `expected` orders them; tables have the same names, columns and rows in any order.
 */
export function outcomesMatch(expected: SqlOutcome, actual: SqlOutcome | undefined): boolean {
  if (!actual) return false;
  if (expected.kind === 'result') {
    return (
      actual.kind === 'result' &&
      !hasDifferences(
        rowsDifferences(expected.table, actual.table, { ordered: expected.table.ordered, columnNames: false })
      )
    );
  }
  if (actual.kind !== 'tables' || actual.tables.length !== expected.tables.length) return false;
  return expected.tables.every((expectedTable) => {
    const actualTable = actual.tables.find((table) => table.name === expectedTable.name);
    return (
      actualTable !== undefined &&
      !hasDifferences(rowsDifferences(expectedTable, actualTable, { ordered: false, columnNames: true }))
    );
  });
}
