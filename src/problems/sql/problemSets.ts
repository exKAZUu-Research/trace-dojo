import { mysqlProblemSet } from './mysql/problemSet';
import { oracleProblemSet } from './oracle/problemSet';
import { postgresqlProblemSet } from './postgresql/problemSet';
import type { SqlProblemSet } from './problemSet';

export const sqlProblemSets: SqlProblemSet[] = [postgresqlProblemSet, mysqlProblemSet, oracleProblemSet];
