import { resultsMatch, tablesMatch } from '../../sql/compare';
import type { SqlExecution, SqlResultTable, SqlTableContents } from '../../sql/execute';

/**
 * What a problem compares: the rows of the last query, or every table after the SQL. The model answer decides which,
 * so a learner's SQL is judged by the same part even when it also runs other statements.
 */
export type SqlOutcome =
  | {
      kind: 'result';
      table: SqlResultTable;
      /** Whether a result equals this one only with the same column names, when this one is a target. */
      columnNames?: true;
    }
  | { kind: 'tables'; tables: SqlTableContents[] };

export function targetOf(execution: Extract<SqlExecution, { kind: 'executed' }>, columnNames?: true): SqlOutcome {
  return execution.result
    ? { kind: 'result', table: execution.result, columnNames }
    : { kind: 'tables', tables: execution.tables };
}

/** The part of a run that `target` compares, or `undefined` when the run returns no rows for a result target. */
export function outcomeLike(
  target: SqlOutcome,
  execution: Extract<SqlExecution, { kind: 'executed' }>
): SqlOutcome | undefined {
  if (target.kind === 'tables') return { kind: 'tables', tables: execution.tables };
  return execution.result && { kind: 'result', table: execution.result };
}

export function outcomesMatch(expected: SqlOutcome, actual: SqlOutcome | undefined): boolean {
  if (expected.kind === 'result') {
    return (
      actual?.kind === 'result' &&
      resultsMatch(expected.table, actual.table, { columnNames: expected.columnNames ?? false })
    );
  }
  return actual?.kind === 'tables' && tablesMatch(expected.tables, actual.tables);
}
