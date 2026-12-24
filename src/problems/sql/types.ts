import type { SqlDialectName } from '../../sql/dialects';

/**
 * A SQL problem as data. Every table that learners see and every expected answer comes from running the problem's SQL
 * in its dialect, so a definition never writes out a table.
 */
export type SqlProblem = SqlWritingProblem | SqlChoiceProblem;

/** Shows the tables before and after the model answer and asks learners to write SQL that does the same. */
export interface SqlWritingProblem extends SqlProblemBase {
  kind: 'writeSql';
  /**
   * Statements that the tables of a right answer refuse, for problems that ask for constraints (a primary key,
   * `NOT NULL`, `UNIQUE`, `REFERENCES`), which the rows of the tables do not show. Each runs after learners' SQL.
   */
  refusedStatements?: string[];
  /**
   * SQL whose last query must return the same after learners' SQL as after the model answer, for problems that ask for
   * what the tables after do not show (a view, a default, a commit). Each runs in the same run as the SQL before it, so
   * that a transaction left open is still open.
   */
  checks?: string[];
  /**
   * The constructs that the statement asks for (e.g. `BETWEEN`), which give the same result as other SQL. Each pattern,
   * the source of a regular expression so that the problem passes to client components, must match learners' SQL in
   * upper case with its comments and string literals blanked.
   */
  requiredSyntax?: { pattern: string; label: string }[];
}

/**
 * Shows the tables before the model answer and the answer itself, and asks learners to choose the tables after it, on
 * the first dataset only.
 */
export interface SqlChoiceProblem extends SqlProblemBase {
  kind: 'chooseTable';
  /**
   * Plausible wrong versions of the answer (e.g. `>` for `>=`, an inner join for an outer one, a missing `WHERE`),
   * whose outcomes on the same dataset become the wrong choices. One whose outcome equals the answer's is left out.
   */
  mistakes: string[];
}

interface SqlProblemBase {
  /** The last segment of the problem's URL. */
  id: string;
  title: string;
  dialect: SqlDialectName;
  /** What learners are asked, in Japanese. */
  statement: string;
  /** The `CREATE TABLE` statements that every dataset fills. */
  schema: string;
  /**
   * The `INSERT` statements of each dataset, which fill the schema with different values. Learners see the first; the
   * others catch SQL that only fits the values shown.
   */
  datasets: string[];
  /**
   * The model answer. When its last query returns rows, they are the target; otherwise, every table after it is.
   */
  answer: string;
  /** Whether a result must name its columns as the answer's does, for problems that teach column aliases. */
  columnNames?: true;
}
