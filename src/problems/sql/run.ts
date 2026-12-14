import seedrandom from 'seedrandom';

import type { SqlDialectName } from '../../sql/dialects';
import type { SqlClauseTable, SqlExecution, SqlRunOptions, SqlTableContents } from '../../sql/execute';
import { outcomeLike, outcomesMatch, type SqlOutcome, targetOf } from './outcome';
import type { SqlChoiceProblem, SqlProblem, SqlWritingProblem } from './types';

/** Runs `query` after each of `setups`, each against a new database, as `executeSql` of the interpreter runner does. */
export type ExecuteSql = (
  dialect: SqlDialectName,
  setups: string[],
  query: string,
  options?: SqlRunOptions
) => Promise<SqlExecution[]>;

/** A dataset of a problem: the tables before the model answer, and what the answer produces from them. */
export interface SqlDataset {
  initialTables: SqlTableContents[];
  target: SqlOutcome;
}

/** How a learner's SQL ended on one dataset. */
export type SqlAttempt =
  | {
      kind: 'executed';
      outcome: SqlOutcome | undefined;
      /** The tables that the clauses of the SELECT giving the result left, for the trace. */
      clauses: SqlClauseTable[] | undefined;
    }
  | Exclude<SqlExecution, { kind: 'executed' }>;

export interface SqlGrade {
  /** The run on the dataset that learners see. */
  shown: SqlAttempt;
  /** `incorrectOnHidden` when the outcome equals the target on the dataset learners see but not on another. */
  verdict: 'correct' | 'incorrect' | 'incorrectOnHidden';
}

export interface SqlChoice {
  /** The SQL whose outcome the choice shows: the model answer or one of the problem's mistakes. */
  sql: string;
  outcome: SqlOutcome;
  correct: boolean;
}

/** Runs SQL so that how each of its clauses changes the tables can be shown. */
const TRACED: SqlRunOptions = { traceClauses: true };

/** Rejects a problem whose own SQL fails, which only its author can fix. */
export class SqlProblemDefinitionError extends Error {
  constructor(problem: SqlProblem, sql: string, execution: SqlExecution) {
    super(`The SQL of problem ${problem.id} does not run: ${sql}\n${JSON.stringify(execution)}`);
    this.name = 'SqlProblemDefinitionError';
  }
}

export async function prepareDatasets(execute: ExecuteSql, problem: SqlProblem): Promise<SqlDataset[]> {
  const setups = setupsOf(problem);
  const [initial, model] = await Promise.all([
    execute(problem.dialect, setups, ''),
    execute(problem.dialect, setups, problem.answer),
  ]);
  return setups.map((_, index) => ({
    initialTables: executedOf(problem, '', initial[index]).tables,
    target: targetOf(executedOf(problem, problem.answer, model[index]), problem.columnNames),
  }));
}

/** Runs a learner's SQL on the dataset that learners see. */
export async function runAnswer(
  execute: ExecuteSql,
  problem: SqlWritingProblem,
  datasets: SqlDataset[],
  query: string
): Promise<SqlAttempt> {
  const [execution] = await execute(problem.dialect, setupsOf(problem).slice(0, 1), query, TRACED);
  return attemptOf(datasets[0], execution);
}

/** Runs a learner's SQL on every dataset, which passes when its outcome equals the target on all of them. */
export async function gradeAnswer(
  execute: ExecuteSql,
  problem: SqlWritingProblem,
  datasets: SqlDataset[],
  query: string
): Promise<SqlGrade> {
  const executions = await execute(problem.dialect, setupsOf(problem), query, TRACED);
  const attempts = datasets.map((dataset, index) => attemptOf(dataset, executions[index]));
  const passed = attempts.map(
    (attempt, index) => attempt.kind === 'executed' && outcomesMatch(datasets[index].target, attempt.outcome)
  );
  const [shown] = attempts;
  if (!passed[0]) return { shown, verdict: 'incorrect' };
  return { shown, verdict: passed.every(Boolean) ? 'correct' : 'incorrectOnHidden' };
}

/**
 * The choices for a dataset: the model answer's outcome and those of the problem's mistakes, without repeating an
 * outcome, in an order fixed by the problem and the dataset.
 */
export async function prepareChoices(
  execute: ExecuteSql,
  problem: SqlChoiceProblem,
  datasets: SqlDataset[],
  datasetIndex: number
): Promise<SqlChoice[]> {
  const setup = setupsOf(problem)[datasetIndex];
  const choices: SqlChoice[] = [{ sql: problem.answer, outcome: datasets[datasetIndex].target, correct: true }];
  const mistakes = await Promise.all(problem.mistakes.map((sql) => execute(problem.dialect, [setup], sql)));
  for (const [index, [execution]] of mistakes.entries()) {
    const sql = problem.mistakes[index];
    const outcome = outcomeLike(choices[0].outcome, executedOf(problem, sql, execution));
    if (!outcome) throw new SqlProblemDefinitionError(problem, sql, execution);
    if (choices.some((choice) => outcomesMatch(choice.outcome, outcome))) continue;
    choices.push({ sql, outcome, correct: false });
  }
  return shuffled(choices, `${problem.id}/${datasetIndex}`);
}

/**
 * The tables that the clauses of the model answer leave on the dataset that learners see, which learners who chose a
 * wrong table see; none when no single SELECT gives the answer's result, as with `UNION` or `UPDATE`.
 */
export async function prepareTrace(execute: ExecuteSql, problem: SqlChoiceProblem): Promise<SqlClauseTable[]> {
  const [execution] = await execute(problem.dialect, setupsOf(problem).slice(0, 1), problem.answer, TRACED);
  return executedOf(problem, problem.answer, execution).clauses ?? [];
}

function setupsOf(problem: SqlProblem): string[] {
  return problem.datasets.map((dataset) => `${problem.schema}\n${dataset}`);
}

function attemptOf(dataset: SqlDataset, execution: SqlExecution): SqlAttempt {
  return execution.kind === 'executed'
    ? { kind: 'executed', outcome: outcomeLike(dataset.target, execution), clauses: execution.clauses }
    : execution;
}

function executedOf(
  problem: SqlProblem,
  sql: string,
  execution: SqlExecution
): Extract<SqlExecution, { kind: 'executed' }> {
  if (execution.kind !== 'executed') throw new SqlProblemDefinitionError(problem, sql, execution);
  return execution;
}

function shuffled<T>(items: T[], seed: string): T[] {
  const random = seedrandom(seed);
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}
