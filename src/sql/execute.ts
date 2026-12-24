import seedrandom from 'seedrandom';

import { ExecutionBudget, ExecutionLimitError, isHostStackOverflow, LIMITS } from '../interpreter/limits';
import type { LanguageParser } from '../interpreter/treeSitter';
import type { Statement } from './ast';
import type { ClauseTable, SqlClause } from './compile/clauseTrace';
import type { RunContext } from './compile/scope';
import { executeStatement, type QueryResult } from './compile/statements';
import type { SqlDialect } from './dialect';
import { SqlRuntimeError } from './errors';
import { loadSqlParser, parseSql, SqlSourceError, statementBoundaries } from './parse';
import { Database } from './storage';
import { isNumber, type SqlValue, toDecimal, toFloat } from './values';

/**
 * A cell of a result: numbers of every SQL type become JavaScript numbers, except those a number cannot hold exactly,
 * which keep their digits: integers as bigints and exact decimals as {@link SqlDecimalCell}. Dates and times are text.
 */
export type SqlCell = null | boolean | number | bigint | string | SqlDecimalCell;

/** An exact decimal with more digits than a JavaScript number holds, such as `72.3333333333333333`. */
export interface SqlDecimalCell {
  decimal: string;
}

/** The rows of the last query that the learner's SQL ran. */
export interface SqlResultTable {
  columns: string[];
  rows: SqlCell[][];
  /** Whether the query's `ORDER BY` fixes the order of the rows, so that a grader should compare them in order. */
  ordered: boolean;
}

/** A table as it is after the run, with its rows in the order they were added. */
export interface SqlTableContents {
  name: string;
  columns: string[];
  rows: SqlCell[][];
}

export type { SqlClause } from './compile/clauseTrace';

/** The table that a clause of a SELECT left, with the rows that the clause dropped kept and marked. */
export interface SqlClauseTable {
  clause: SqlClause;
  /** Where the clause's text lies in the learner's SQL, as offsets in UTF-16 code units. */
  start: number;
  end: number;
  columns: string[];
  rows: SqlClauseRow[];
}

export interface SqlClauseRow {
  cells: SqlCell[];
  /** The group of the row, counted from 0, from `GROUP BY` until `SELECT` makes one row of each group. */
  group?: number;
  /** Whether the clause dropped the row. */
  removed?: true;
}

/** The part of a run: the problem's setup, or the learner's SQL. */
export type SqlPart = 'setup' | 'query';

export interface SqlError {
  part: SqlPart;
  /** The statement that failed, counted from 1 within its part. */
  statement: number;
  /** Where the error lies in the part's source: an offset in UTF-16 code units, and the 0-based row and column. */
  index: number;
  row: number;
  column: number;
  /** A message for learners. */
  message: string;
}

export type SqlExecution =
  | {
      kind: 'executed';
      /** The result of the last query of the learner's SQL, or `undefined` when it ran none. */
      result: SqlResultTable | undefined;
      /** Every table after the run, in the order they were created. */
      tables: SqlTableContents[];
      /**
       * With {@link SqlRunOptions.traceClauses}, the tables that the clauses of the SELECT giving `result` left, in the
       * order SQL evaluates them; `undefined` when no SELECT gave `result` or the SELECT combines queries, as `UNION`
       * does.
       */
      clauses?: SqlClauseTable[];
    }
  | { kind: 'error'; error: SqlError }
  | { kind: 'limitExceeded'; part: SqlPart; limit: ExecutionLimitError['limit'] };

export interface SqlRunOptions {
  /** What `CURRENT_TIMESTAMP` and the like return in every run, as `YYYY-MM-DD HH:MM:SS`. */
  now?: string;
  /** Whether to record the table that each clause of the learner's last SELECT leaves. */
  traceClauses?: boolean;
}

/** The learner's SQL, read once to run against many setups. */
export interface PreparedSql {
  /** Runs the setup and then the prepared SQL against a new, empty database. */
  run: (setup: string, options?: SqlRunOptions) => SqlExecution;
}

export interface SqlInterpreter {
  readonly dialect: SqlDialect;
  prepare: (query: string) => PreparedSql;
  /** Runs `setup` and then `query` against a new, empty database. */
  execute: (setup: string, query: string, options?: SqlRunOptions) => SqlExecution;
}

const DEFAULT_NOW = '2025-01-01 12:00:00';
const RUN_STACK_OVERFLOW = '入れ子や再帰が深すぎて、実行できません。';
/** Seeds the random functions of dialects alike in every run, so that a run's result never varies. */
const RANDOM_SEED = 'trace-dojo-sql';

/** Loads the dialect's grammar and returns an interpreter that runs synchronously. */
export async function createSqlInterpreter(dialect: SqlDialect): Promise<SqlInterpreter> {
  const parser = await loadSqlParser(dialect.grammar);
  const prepare = (query: string): PreparedSql => {
    const parsed = parsePart(parser, dialect, query, 'query');
    return { run: (setup, options) => run(parser, dialect, setup, query, parsed, options) };
  };
  return { dialect, prepare, execute: (setup, query, options) => prepare(query).run(setup, options) };
}

type ParsedPart = { statements: Statement[] } | { error: SqlError };

function parsePart(parser: LanguageParser, dialect: SqlDialect, source: string, part: SqlPart): ParsedPart {
  try {
    return { statements: parseSql(parser, dialect, source) };
  } catch (error) {
    if (!(error instanceof SqlSourceError)) throw error;
    const boundaries = statementBoundaries(parser, source);
    const statement = boundaries.filter((boundary) => boundary <= error.index).length + 1;
    return { error: errorAt(part, source, statement, error.index, error.message) };
  }
}

// code-gauge-allow functionCognitiveComplexity -- The setup and the query share the handling of each result kind and the error reporting.
function run(
  parser: LanguageParser,
  dialect: SqlDialect,
  setup: string,
  query: string,
  parsedQuery: ParsedPart,
  options: SqlRunOptions = {}
): SqlExecution {
  const database = new Database(dialect.semantics.autocommit);
  const random = seedrandom(RANDOM_SEED);
  const functions = {
    compareText: dialect.semantics.compareText,
    compareMixed: dialect.semantics.compareMixed,
    integerDivision: dialect.semantics.integerDivision,
    now: options.now ?? DEFAULT_NOW,
    random: () => random(),
    firstGeneratedNumber: () => database.firstGeneratedNumber,
    nextValue: (key: string, name: string) => database.nextValue(key, name),
    currentValue: (key: string, name: string) => database.currentValue(key, name),
  };
  const runPart = (part: SqlPart, source: string, parsed: ParsedPart): SqlExecution | QueryResult | undefined => {
    if ('error' in parsed) return { kind: 'error', error: parsed.error };
    const budget = new ExecutionBudget();
    let result: QueryResult | undefined;
    for (const [index, statement] of parsed.statements.entries()) {
      const context: RunContext = {
        database,
        dialect,
        semantics: dialect.semantics,
        budget,
        functions,
        source,
        clauseTrace: options.traceClauses && part === 'query' ? [] : undefined,
        subqueryKinds: new WeakMap(),
      };
      try {
        result = executeStatement(statement, context) ?? result;
        database.endStatement();
        if (database.cellCount() > LIMITS.maxSlots) throw new ExecutionLimitError('storage');
      } catch (error) {
        return stoppedRun(error, part, source, index + 1, statement.start);
      }
    }
    return result;
  };
  const setupOutcome = runPart('setup', setup, parsePart(parser, dialect, setup, 'setup'));
  if (setupOutcome && 'kind' in setupOutcome) return setupOutcome;
  // The setup is the problem's, which a learner's `ROLLBACK` must not undo.
  database.commit();
  const queryOutcome = runPart('query', query, parsedQuery);
  if (queryOutcome && 'kind' in queryOutcome) return queryOutcome;
  return {
    kind: 'executed',
    result: queryOutcome && {
      columns: queryOutcome.columns.map((column) => column.name),
      rows: queryOutcome.rows.map((row) => row.map((value) => cellOf(dialect, value))),
      ordered: queryOutcome.ordered,
    },
    tables: database.allTables().map((table) => ({
      name: table.schema.name,
      columns: table.schema.columns.map((column) => column.name),
      rows: table.rows.map((row) => row.map((value) => cellOf(dialect, value))),
    })),
    clauses: queryOutcome?.clauses?.length ? clauseTablesOf(dialect, queryOutcome.clauses) : undefined,
  };
}

function clauseTablesOf(dialect: SqlDialect, tables: readonly ClauseTable[]): SqlClauseTable[] {
  return tables.map((table) => ({
    ...table,
    rows: table.rows.map(({ values, ...marks }) => ({
      cells: values.map((value) => cellOf(dialect, value)),
      ...marks,
    })),
  }));
}

function cellOf(dialect: SqlDialect, value: SqlValue): SqlCell {
  const presented = dialect.semantics.presentValue(value);
  if (!isNumber(presented)) return presented;
  const number = toFloat(presented);
  if (typeof presented === 'number' || toDecimal(presented).equals(number)) return number;
  return typeof presented === 'bigint' ? presented : { decimal: presented.toString() };
}

/** What a run that a statement stopped returns, for the errors that the learner's SQL may cause. */
function stoppedRun(error: unknown, part: SqlPart, source: string, statement: number, start: number): SqlExecution {
  if (error instanceof ExecutionLimitError) return { kind: 'limitExceeded', part, limit: error.limit };
  // A browser worker's host stack may end before any limit of the runtime, as other interpreters' entries allow for.
  if (isHostStackOverflow(error))
    return { kind: 'error', error: errorAt(part, source, statement, start, RUN_STACK_OVERFLOW) };
  if (!(error instanceof SqlRuntimeError)) throw error;
  return { kind: 'error', error: errorAt(part, source, statement, error.span?.start ?? start, error.message) };
}

function errorAt(part: SqlPart, source: string, statement: number, index: number, message: string): SqlError {
  const before = source.slice(0, index);
  const row = before.split('\n').length - 1;
  const column = index - (before.lastIndexOf('\n') + 1);
  return { part, statement, index, row, column, message };
}
