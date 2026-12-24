import type { SqlClause, SqlExecution, SqlRunOptions, SqlTableContents } from '../../../sql/execute';
import { outcomeLike, outcomesMatch, targetOf } from '../outcome';
import { executedOf, type ExecuteSql, setupsOf, type SqlDataset, type SqlGrade } from '../run';
import { missingSyntax } from '../syntax';
import type { SqlProblem, SqlWritingProblem } from '../types';
import { columnIdsOf, sourceOf, type SqlSource, type SqlStepClause, type StepTable, stepTableOf } from './columns';
import { stepTablesMatch } from './compare';
import { combinedOf, isCompound, parseCompound } from './compound';
import {
  assignedColumnsOf,
  isModification,
  modifiedOf,
  parseModification,
  targetsOf,
  targetsQuery,
} from './modification';
import { isNamedQuery, parseNamedQuery, partAlone } from './namedQuery';
import { namesAsStored } from './names';
import { partitionRows } from './operations';
import {
  MIN_STEPS,
  parseSources,
  planSteps,
  type SqlStep,
  type SqlStepPlan,
  type SqlStepsAbsence,
  type StepQuery,
} from './plan';
import { parseSelectItems } from './selectItems';
import { isTransaction, parseTransaction } from './transaction';
import { hasWindow, parseWindow, partitionColumnsOf, windowStepQuery } from './window';

/** What the table of a step depends on besides the SQL. */
type AttemptedStep = Pick<SqlStep, 'clause' | 'partition'>;

/** How the SQL that learners assembled up to a step ended on one dataset. */
export type SqlStepAttempt = { kind: 'executed'; table: StepTable } | Exclude<SqlExecution, { kind: 'executed' }>;

const TRACED: SqlRunOptions = { traceClauses: true };

/** The clause whose table the run of the SQL of a step records, for a step that is not a clause of a SELECT. */
const TRACED_CLAUSES: Partial<Record<SqlStepClause, SqlClause>> = {
  firstSelect: 'select',
  secondSelect: 'select',
  exists: 'where',
  partitionBy: 'groupBy',
  windowOrder: 'orderBy',
};

/** How learners solve a problem one part at a time, or why the problem has no such steps. */
export async function prepareSteps(
  execute: ExecuteSql,
  definition: SqlProblem,
  datasets: SqlDataset[]
): Promise<SqlStepPlan | SqlStepsAbsence> {
  const problem = { ...definition, answer: namesAsStored(definition.dialect, definition.answer) };
  const executions = await execute(problem.dialect, setupsOf(problem), problem.answer, TRACED);
  const executed = executions.map((execution) => executedOf(problem, problem.answer, execution));
  const { initialTables } = datasets[0];
  if (isTransaction(problem.answer)) return planTransaction(execute, problem, initialTables, executed);
  if (isModification(problem.answer)) return planModification(execute, problem, initialTables, executed);
  if (isCompound(problem.answer)) return planCompound(execute, problem, initialTables, executed);
  if (isNamedQuery(problem.answer, problem.kind === 'writeSql'))
    return planNamedQuery(execute, problem, initialTables, executed);
  if (hasWindow(problem.answer)) return planWindow(execute, problem, initialTables, executed);
  if (!executed[0].result && onlyAdds(initialTables, executed[0].tables)) return 'noTables';
  return planSteps(
    problem,
    initialTables,
    executed.map(({ clauses }) => clauses)
  );
}

/** Runs the SQL that learners assembled up to a step on the dataset that they see. */
export async function runStep(
  execute: ExecuteSql,
  problem: SqlProblem,
  query: string,
  step: AttemptedStep,
  sources: readonly SqlSource[]
): Promise<SqlStepAttempt> {
  const [execution] = await execute(problem.dialect, setupsOf(problem).slice(0, 1), query, TRACED);
  return stepAttemptOf(execution, step, sources);
}

/**
 * Runs the SQL that learners assembled up to a step on every dataset and compares the tables that the step leaves. The
 * SQL must also have the required syntax that the model answer has in this step, as learners cannot return to it later.
 */
export async function gradeStep(
  execute: ExecuteSql,
  problem: SqlWritingProblem,
  query: string,
  step: SqlStep,
  sources: readonly SqlSource[]
): Promise<Pick<SqlGrade, 'verdict' | 'missing'>> {
  const executions = await execute(problem.dialect, setupsOf(problem), query, TRACED);
  const { expected } = step;
  const passed = executions.map((execution, index) => {
    const attempt = stepAttemptOf(execution, step, sources);
    return attempt.kind === 'executed' && stepTablesMatch(expected[index], attempt.table);
  });
  if (!passed[0]) return { verdict: 'incorrect' };
  if (!passed.every(Boolean)) return { verdict: 'incorrectOnHidden' };
  if (step.clause === 'windowOrder' && !(await keepsWindowValues(execute, problem, query, step))) {
    return { verdict: 'incorrectOnHidden' };
  }
  // The steps of the query of `EXISTS` run SQL rewritten from the model answer, in which their offsets do not hold.
  const modelPart = step.part === 'exists' ? '' : problem.answer.slice(step.start, step.end);
  const missing = missingSyntax(problem, query, modelPart);
  return missing === undefined ? { verdict: 'correct' } : { verdict: 'incorrect', missing };
}

/**
 * Whether the window function gives the model answer's values in the order that `query` sorts rows by. A sort key too many
 * can leave the rows in the same order and still split those that `SUM` adds together, which learners would notice only in
 * the next step, where they can no longer change the order.
 */
async function keepsWindowValues(
  execute: ExecuteSql,
  problem: SqlWritingProblem,
  query: string,
  { start, end }: SqlStep
): Promise<boolean> {
  const { answer } = problem;
  // The columns of the partitions that `windowStepQuery` puts first are equal within a partition, so they may stay.
  const order = query.slice(query.lastIndexOf('ORDER BY')).replace(/;\s*$/, '');
  const [models, learners] = await Promise.all(
    [answer, `${answer.slice(0, start)}${order}${answer.slice(end)}`].map((sql) =>
      execute(problem.dialect, setupsOf(problem), sql)
    )
  );
  return models.every((model, index) => {
    const target = targetOf(executedOf(problem, answer, model));
    return outcomesMatch(target, outcomeLike(target, executedOf(problem, answer, learners[index])));
  });
}

/**
 * Plans the steps of an UPDATE or a DELETE: its `WHERE`, which picks rows, and then its change of them. The rows that
 * `WHERE` picks come from running it in a SELECT, as the run of the statement itself records no clauses.
 */
async function planModification(
  execute: ExecuteSql,
  problem: SqlProblem,
  initialTables: readonly SqlTableContents[],
  executed: readonly Extract<SqlExecution, { kind: 'executed' }>[]
): Promise<SqlStepPlan | SqlStepsAbsence> {
  const { answer } = problem;
  const modification = parseModification(answer);
  if (typeof modification === 'string') return modification;
  const { kind, table, head, where } = modification;
  const contents = initialTables.find(({ name }) => name === table);
  if (!contents) return 'unsupported';
  const sources = [sourceOf(contents)];
  const assigned =
    kind === 'set' ? assignedColumnsOf(answer.slice(head.start, head.end), sources, problem.kind === 'writeSql') : [];
  if (!assigned) return 'unsupported';

  const query = targetsQuery(table, answer.slice(where.start, where.end));
  const executions = await execute(problem.dialect, setupsOf(problem), query, TRACED);
  const targets = executions.map((execution) => targetsOf(executedOf(problem, query, execution), sources));
  // The changed rows stay marked, which shows them when learners look back at the step.
  const results = executed.map((execution, index) => {
    const result = modifiedOf(execution, kind, sources);
    if (kind === 'delete') return result;
    const rows = result.rows.map((row, position) =>
      targets[index].rows[position]?.targeted ? { ...row, targeted: true as const } : row
    );
    return { ...result, rows };
  });
  const untouched: StepTable = { ...targets[0], rows: contents.rows.map((cells) => ({ cells })) };
  return {
    sources,
    steps: [
      { clause: 'targets', ...where, before: untouched, after: targets[0], expected: targets },
      { clause: kind, ...head, before: targets[0], after: results[0], expected: results },
    ],
    selected: [],
    hiddenSortKeys: [],
    assigned,
  };
}

/**
 * Plans the steps of an UPDATE or a DELETE in a transaction: those of the statement, which runs on its own as the run of
 * the whole SQL may undo it, then the end of the transaction, and then the clauses of a SELECT after it.
 */
async function planTransaction(
  execute: ExecuteSql,
  problem: SqlProblem,
  initialTables: readonly SqlTableContents[],
  executed: readonly Extract<SqlExecution, { kind: 'executed' }>[]
): Promise<SqlStepPlan | SqlStepsAbsence> {
  const transaction = parseTransaction(problem.answer);
  // The parts of writing problems make no SELECT after a transaction.
  if (!transaction || (transaction.mainStart !== undefined && problem.kind === 'writeSql')) return 'unsupported';
  const { statement, end, mainStart } = transaction;
  const statementSql = partAlone(problem.answer, statement);
  const executions = await execute(problem.dialect, setupsOf(problem), statementSql, TRACED);
  const modification = await planModification(
    execute,
    { ...problem, answer: statementSql },
    initialTables,
    executions.map((execution) => executedOf(problem, statementSql, execution))
  );
  if (typeof modification === 'string') return 'unsupported';
  const ended = executed.map((execution) => modifiedOf(execution, 'endTransaction', modification.sources));
  const steps: SqlStep[] = [
    ...modification.steps,
    { clause: 'endTransaction', ...end, before: modification.steps[1].after, after: ended[0], expected: ended },
  ];
  if (mainStart === undefined) return { ...modification, steps };
  const mainPlan = planSteps(
    { ...problem, answer: `${' '.repeat(mainStart)}${problem.answer.slice(mainStart)}` },
    initialTables,
    executed.map(({ clauses }) => clauses),
    1
  );
  if (typeof mainPlan === 'string') return 'unsupported';
  return { ...modification, steps: [...steps, ...scopedSteps(mainPlan, {})] };
}

/**
 * Plans the steps of two SELECTs that a set operation combines: each SELECT, and then the set operation. Each SELECT
 * runs on its own, as the run of the whole SQL records no clauses, and only one that takes columns of one table makes a
 * step that learners can take.
 */
async function planCompound(
  execute: ExecuteSql,
  problem: SqlProblem,
  initialTables: readonly SqlTableContents[],
  executed: readonly Extract<SqlExecution, { kind: 'executed' }>[]
): Promise<SqlStepPlan | SqlStepsAbsence> {
  const compound = parseCompound(problem.answer);
  if (!compound) return 'unsupported';
  const steps: SqlStep[] = [];
  for (const [index, { start, end }] of compound.queries.entries()) {
    const query = `${problem.answer.slice(start, end)};`;
    const executions = await execute(problem.dialect, setupsOf(problem), query, TRACED);
    const traces = executions.map((execution) => executedOf(problem, query, execution).clauses ?? []);
    const [from, select] = traces[0];
    if (traces[0].length !== 2 || from.clause !== 'from' || select.clause !== 'select') return 'unsupported';
    const sources = parseSources(query.slice(from.start, from.end), initialTables);
    const selected =
      sources?.length === 1 ? parseSelectItems(query.slice(select.start, select.end), sources) : undefined;
    if (!sources || !selected) return 'unsupported';
    const clause: SqlStepClause = index === 0 ? 'firstSelect' : 'secondSelect';
    const expected = traces.map((trace) => ({ ...stepTableOf(trace[1], sources), clause }));
    const before = stepTableOf(from, sources);
    steps.push({
      clause,
      start,
      end,
      before,
      after: expected[0],
      expected,
      query: { sources, selected, hiddenSortKeys: [] },
    });
  }
  const results = executed.map((execution) => combinedOf(execution));
  steps.push({
    clause: 'setOperation',
    ...compound.operator,
    before: steps[1].after,
    after: results[0],
    expected: results,
  });
  return {
    sources: steps.flatMap(({ query }) => query?.sources ?? []),
    steps,
    selected: [],
    hiddenSortKeys: [],
    assigned: [],
  };
}

/**
 * Plans the steps of a SELECT that reads a query: the clauses of that query, and then those of the SELECT, which reads
 * its result as a table or, in `WHERE`, as a value or rows to test. The query runs on its own, as the run of the whole SQL
 * records only the clauses of the SELECT. The query of `EXISTS` runs without the condition that ties it to the SELECT's
 * row, which learners give in the step of `EXISTS`.
 */
async function planNamedQuery(
  execute: ExecuteSql,
  problem: SqlProblem,
  initialTables: readonly SqlTableContents[],
  executed: readonly Extract<SqlExecution, { kind: 'executed' }>[]
): Promise<SqlStepPlan | SqlStepsAbsence> {
  const namedQuery = parseNamedQuery(problem.answer);
  // Only the steps of `planWindow` offer the parts of a window function, so learners could not finish this query's `SELECT`.
  if (!namedQuery || hasWindow(namedQuery.query)) return 'unsupported';
  const { kind, name, query, main } = namedQuery;
  // SQLite and Oracle cannot name the columns of a subquery in `FROM` after its alias, as `namedQueryFrame` does.
  if (kind === 'from' && (problem.dialect === 'sqlite' || problem.dialect === 'oracle')) return 'unsupported';
  const executions = await execute(problem.dialect, setupsOf(problem), query, TRACED);
  const runs = executions.map((execution) => executedOf(problem, query, execution));
  const result = runs[0].result;
  if (!result) return 'unsupported';
  const namedPlan = planSteps(
    { ...problem, answer: query },
    initialTables,
    runs.map(({ clauses }) => clauses),
    1
  );
  const readAsTable = kind === 'with' || kind === 'view' || kind === 'from';
  const tables = readAsTable ? [...initialTables, { name, columns: result.columns, rows: result.rows }] : undefined;
  const mainPlan = planSteps(
    { ...problem, answer: main },
    tables ?? initialTables,
    executed.map(({ clauses }) => clauses),
    1
  );
  if (typeof namedPlan === 'string' || typeof mainPlan === 'string') return 'unsupported';
  // The columns that tie the query of `EXISTS` to the SELECT's row name their tables, which must differ.
  if (kind === 'exists' && sharesTable(namedPlan, mainPlan)) return 'unsupported';
  const namedSteps = scopedSteps(namedPlan, { part: kind });
  const mainSteps = scopedSteps(mainPlan, {}, tables);
  const steps =
    kind === 'exists'
      ? // What the query of `EXISTS` takes does not matter, so it has no SELECT step.
        [...namedSteps.filter(({ clause }) => clause !== 'select'), ...mainSteps.map(existsStepOf)]
      : [...namedSteps, ...mainSteps];
  if (steps.length < MIN_STEPS) return 'oneStep';
  return { ...mainPlan, steps, named: { kind, name, columns: result.columns } };
}

function sharesTable(left: SqlStepPlan, right: SqlStepPlan): boolean {
  return left.sources.some(({ table }) => right.sources.some((source) => source.table === table));
}

function existsStepOf(step: SqlStep): SqlStep {
  if (step.clause !== 'where') return step;
  const clause = 'exists';
  return {
    ...step,
    clause,
    after: { ...step.after, clause },
    expected: step.expected.map((table) => ({ ...table, clause })),
  };
}

/**
 * Plans the steps of a SELECT with a window function: its `PARTITION BY` and its `ORDER BY`, and then its `SELECT`, which
 * takes the function's value for each row. The run of the SELECT records no table of `OVER`, so the steps of `OVER` come
 * from runs of SQL that groups and orders the rows of `FROM` as `OVER` does.
 */
async function planWindow(
  execute: ExecuteSql,
  problem: SqlProblem,
  initialTables: readonly SqlTableContents[],
  executed: readonly Extract<SqlExecution, { kind: 'executed' }>[]
): Promise<SqlStepPlan | SqlStepsAbsence> {
  const { answer } = problem;
  const window = parseWindow(answer);
  const plan = planSteps(
    problem,
    initialTables,
    executed.map(({ clauses }) => clauses),
    1
  );
  const from = executed[0].clauses?.find(({ clause }) => clause === 'from');
  // The SQL that makes the steps of `OVER` reads the rows of `FROM` as they are.
  if (!window || typeof plan === 'string' || !from) return 'unsupported';
  if (plan.steps.some(({ clause }) => clause !== 'from' && clause !== 'select')) return 'unsupported';
  const select = plan.steps.findIndex(({ clause }) => clause === 'select');
  const [partition, order] = [window.partition, window.order].map((span) => span && answer.slice(span.start, span.end));
  const partitionColumns = partition ? partitionColumnsOf(partition, plan.sources) : [];
  if (!partitionColumns) return 'unsupported';

  const fromSql = answer.slice(from.start, from.end);
  const windowSteps: SqlStep[] = [];
  for (const [clause, span] of [
    ['partitionBy', window.partition],
    ['windowOrder', window.order],
  ] as const) {
    if (!span) continue;
    const step: AttemptedStep = { clause, partition: clause === 'windowOrder' ? partitionColumns : undefined };
    const query = windowStepQuery(clause, fromSql, partition, order) ?? '';
    const expected = await expectedTablesOf(execute, problem, query, step, plan.sources);
    if (!expected) return 'unsupported';
    const before = windowSteps.at(-1)?.after ?? plan.steps[select].before;
    windowSteps.push({ ...step, ...span, before, after: expected[0], expected });
  }
  // An empty `OVER ()` leaves only the SELECT, whose parts cannot write `OVER` without a step of it.
  if (windowSteps.length === 0) return 'oneStep';
  return { ...plan, steps: plan.steps.toSpliced(select, 0, ...windowSteps) };
}

/** The tables that SQL leaves for a step on each dataset, or `undefined` when a run fails. */
async function expectedTablesOf(
  execute: ExecuteSql,
  problem: SqlProblem,
  query: string,
  step: AttemptedStep,
  sources: readonly SqlSource[]
): Promise<StepTable[] | undefined> {
  const executions = await execute(problem.dialect, setupsOf(problem), query, TRACED);
  const attempts = executions.map((execution) => stepAttemptOf(execution, step, sources));
  const tables = attempts.flatMap((attempt) => (attempt.kind === 'executed' ? [attempt.table] : []));
  return tables.length === attempts.length ? tables : undefined;
}

/** The steps of one of the queries of SQL, each with the tables and the columns of that query. */
function scopedSteps(plan: SqlStepPlan, extra: Partial<SqlStep>, tables?: SqlTableContents[]): SqlStep[] {
  const { sources, selected, hiddenSortKeys } = plan;
  const query: StepQuery = { sources, selected, hiddenSortKeys, tables };
  return plan.steps.map((step) => ({ ...step, ...extra, query }));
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

function stepAttemptOf(
  execution: SqlExecution,
  { clause, partition = [] }: AttemptedStep,
  sources: readonly SqlSource[]
): SqlStepAttempt {
  if (execution.kind !== 'executed') return execution;
  if (clause === 'targets') return { kind: 'executed', table: targetsOf(execution, sources) };
  if (clause === 'set' || clause === 'delete' || clause === 'endTransaction') {
    return { kind: 'executed', table: modifiedOf(execution, clause, sources) };
  }
  if (clause === 'setOperation') return { kind: 'executed', table: combinedOf(execution) };
  // Each SELECT of a set operation runs on its own up to its step, and each step of `OVER` runs as `windowStepQuery` writes it.
  const traced = TRACED_CLAUSES[clause] ?? clause;
  const table = execution.clauses?.find((candidate) => candidate.clause === traced);
  if (!table) throw new Error(`The assembled SQL has no ${traced} clause.`);
  const stepTable = stepTableOf(table, sources);
  // The SQL of the order of `OVER` takes every column of `FROM`, which the window function sees.
  const columns = clause === 'windowOrder' ? columnIdsOf(sources) : stepTable.columns;
  return { kind: 'executed', table: partitionRows({ ...stepTable, clause, columns }, partition) };
}
