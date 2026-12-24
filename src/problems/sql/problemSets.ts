import { postgresqlProblemSet } from './postgresql/problemSet';
import type { SqlProblemSet } from './problemSet';

export const sqlProblemSets: SqlProblemSet[] = [postgresqlProblemSet];
