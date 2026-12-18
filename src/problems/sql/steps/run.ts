import type { SqlClause, SqlExecution, SqlRunOptions, SqlTableContents } from '../../../sql/execute';
import { executedOf, type ExecuteSql, setupsOf, type SqlDataset, type SqlGrade } from '../run';
import type { SqlProblem } from '../types';
import { type SqlSource, type StepTable, stepTableOf } from './columns';
import { stepTablesMatch } from './compare';
import { planSteps, type SqlStep, type SqlStepPlan, type SqlStepsAbsence } from './plan';

/** How the SQL that learners assembled up to a step ended on one dataset. */
export type SqlStepAttempt = { kind: 'executed'; table: StepTable } | Exclude<SqlExecution, { kind: 'executed' }>;

const TRACED: SqlRunOptions = { traceClauses: true };

/** How learners solve a problem one clause at a time, or why the problem has no such steps. */
export async function prepareSteps(
  execute: ExecuteSql,
  problem: SqlProblem,
  datasets: SqlDataset[]
): Promise<SqlStepPlan | SqlStepsAbsence> {
  const executions = await execute(problem.dialect, setupsOf(problem), problem.answer, TRACED);
  const executed = executions.map((execution) => executedOf(problem, problem.answer, execution));
  const { initialTables } = datasets[0];
  if (!executed[0].result && onlyAdds(initialTables, executed[0].tables)) return 'noTables';
  return planSteps(
    problem,
    initialTables,
    executed.map(({ clauses }) => clauses)
  );
}

/** Runs the SQL that learners assembled up to a clause on the dataset that they see. */
export async function runStep(
  execute: ExecuteSql,
  problem: SqlProblem,
  query: string,
  clause: SqlClause,
  sources: readonly SqlSource[]
): Promise<SqlStepAttempt> {
  const [execution] = await execute(problem.dialect, setupsOf(problem).slice(0, 1), query, TRACED);
  return stepAttemptOf(execution, clause, sources);
}

/** Runs the SQL that learners assembled up to a step on every dataset and compares the tables that its clause leaves. */
export async function gradeStep(
  execute: ExecuteSql,
  problem: SqlProblem,
  query: string,
  { clause, expected }: SqlStep,
  sources: readonly SqlSource[]
): Promise<SqlGrade['verdict']> {
  const executions = await execute(problem.dialect, setupsOf(problem), query, TRACED);
  const passed = executions.map((execution, index) => {
    const attempt = stepAttemptOf(execution, clause, sources);
    return attempt.kind === 'executed' && stepTablesMatch(expected[index], attempt.table);
  });
  if (!passed[0]) return 'incorrect';
  return passed.every(Boolean) ? 'correct' : 'incorrectOnHidden';
}

/** Whether SQL left each of the tables as it was but for the rows it added, as `CREATE TABLE` and `INSERT` do. */
function onlyAdds(before: readonly SqlTableContents[], after: readonly SqlTableContents[]): boolean {
  return before.every((table) => {
    const changed = after.find(({ name }) => name === table.name);
    return (
      changed !== undefined &&
      JSON.stringify(changed.columns) === JSON.stringify(table.columns) &&
      JSON.stringify(changed.rows.slice(0, table.rows.length)) === JSON.stringify(table.rows)
    );
  });
}

function stepAttemptOf(execution: SqlExecution, clause: SqlClause, sources: readonly SqlSource[]): SqlStepAttempt {
  if (execution.kind !== 'executed') return execution;
  const table = execution.clauses?.find((candidate) => candidate.clause === clause);
  if (!table) throw new Error(`The assembled SQL has no ${clause} clause.`);
  return { kind: 'executed', table: stepTableOf(table, sources) };
}
