import { postgresqlProblemSet } from './postgresql/problemSet';
import type { SqlProblemSet } from './problemSet';
import { sqliteProblemSet } from './sqlite/problemSet';

export const sqlProblemSets: SqlProblemSet[] = [postgresqlProblemSet, sqliteProblemSet];
