import type { SqlProblem } from './types';

/** A コマ of a problem set: what one class teaches, and the problems that check it. */
export interface SqlLesson {
  title: string;
  /** What the problems use, in a few words, for the list of lessons. */
  topics: string;
  problems: SqlProblem[];
}

/** The tables that problems share: `CREATE TABLE` statements and the `INSERT` statements of each dataset. */
export interface SqlTables {
  schema: string;
  datasets: string[];
}
