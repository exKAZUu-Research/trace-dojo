import seedrandom from 'seedrandom';

import type { SqlDialectName } from '../../sql/dialects';
import type { SqlExecution, SqlRunOptions, SqlTableContents } from '../../sql/execute';
import { outcomeLike, outcomesMatch, type SqlOutcome, targetOf } from './outcome';
import { missingSyntax } from './syntax';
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
  | { kind: 'executed'; outcome: SqlOutcome | undefined }
  | Exclude<SqlExecution, { kind: 'executed' }>;

export interface SqlGrade {
  /** The run on the dataset that learners see. */
  shown: SqlAttempt;
  /** `incorrectOnHidden` when the outcome equals the target on the dataset learners see but not on another. */
  verdict: 'correct' | 'incorrect' | 'incorrectOnHidden';
  /** Under `incorrectOnHidden`, the first run on another dataset that ended in an error or a limit, if any. */
  hiddenFailure?: SqlFailure;
  /** Under `incorrect` for SQL whose outcome equals the target, one of the problem's `refusedStatements` that ran. */
  accepted?: string;
  /** Under `incorrect` for SQL whose outcome equals the target, one of the problem's `checks` that returned otherwise. */
  differing?: string;
  /** Under `incorrect` for SQL whose outcome equals the target, the label of a `requiredSyntax` that the SQL lacks. */
  missing?: string;
}

type SqlFailure = Exclude<SqlAttempt, { kind: 'executed' }>;

export interface SqlChoice {
  /** The SQL whose outcome the choice shows: the model answer or one of the problem's mistakes. */
  sql: string;
  outcome: SqlOutcome;
  correct: boolean;
}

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
  const [execution] = await execute(problem.dialect, setupsOf(problem).slice(0, 1), query);
  return attemptOf(datasets[0], execution);
}

/**
 * Runs a learner's SQL on every dataset. It passes when its outcome equals the target on all of them and it also meets
 * the problem's `requiredSyntax`, `refusedStatements`, and `checks`.
 */
export async function gradeAnswer(
  execute: ExecuteSql,
  problem: SqlWritingProblem,
  datasets: SqlDataset[],
  query: string
): Promise<SqlGrade> {
  const executions = await execute(problem.dialect, setupsOf(problem), query);
  const attempts = datasets.map((dataset, index) => attemptOf(dataset, executions[index]));
  const passed = attempts.map(
    (attempt, index) => attempt.kind === 'executed' && outcomesMatch(datasets[index].target, attempt.outcome)
  );
  const [shown] = attempts;
  if (!passed[0]) return { shown, verdict: 'incorrect' };
  if (passed.every(Boolean)) {
    const missing = missingSyntax(problem, query);
    if (missing !== undefined) return { shown, verdict: 'incorrect', missing };
    const accepted = await acceptedStatement(execute, problem, query);
    if (accepted !== undefined) return { shown, verdict: 'incorrect', accepted };
    const differing = await differingCheck(execute, problem, query);
    return differing === undefined ? { shown, verdict: 'correct' } : { shown, verdict: 'incorrect', differing };
  }
  const hiddenFailure = attempts.find((attempt): attempt is SqlFailure => attempt.kind !== 'executed');
  return { shown, verdict: 'incorrectOnHidden', hiddenFailure };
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

/** The first of a problem's `refusedStatements` that runs after a learner's SQL on the dataset that learners see. */
async function acceptedStatement(
  execute: ExecuteSql,
  problem: SqlWritingProblem,
  query: string
): Promise<string | undefined> {
  const [setup] = setupsOf(problem);
  for (const statement of problem.refusedStatements ?? []) {
    // Learners' SQL runs as part of the setup, so that only an error of the statement itself counts as a refusal.
    const [execution] = await execute(problem.dialect, [`${setup}\n${query}`], statement);
    if (execution.kind !== 'error' || execution.error.part !== 'query') return statement;
  }
  return undefined;
}

/** The first of a problem's `checks` that returns otherwise after a learner's SQL than after the model answer. */
async function differingCheck(
  execute: ExecuteSql,
  problem: SqlWritingProblem,
  query: string
): Promise<string | undefined> {
  const setups = setupsOf(problem).slice(0, 1);
  for (const check of problem.checks ?? []) {
    // The empty statement ends SQL that lacks a final semicolon.
    const [[model], [learner]] = await Promise.all(
      [problem.answer, query].map((sql) => execute(problem.dialect, setups, `${sql}\n;\n${check}`))
    );
    if (model.kind !== 'executed' || !model.result) throw new SqlProblemDefinitionError(problem, check, model);
    const expected = targetOf(model, problem.columnNames);
    if (learner.kind !== 'executed' || !outcomesMatch(expected, outcomeLike(expected, learner))) return check;
  }
  return undefined;
}

export function setupsOf(problem: SqlProblem): string[] {
  return problem.datasets.map((dataset) => `${problem.schema}\n${dataset}`);
}

function attemptOf(dataset: SqlDataset, execution: SqlExecution): SqlAttempt {
  return execution.kind === 'executed'
    ? { kind: 'executed', outcome: outcomeLike(dataset.target, execution) }
    : execution;
}

export function executedOf(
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
    const item = result[index];
    result[index] = result[other];
    result[other] = item;
  }
  return result;
}
