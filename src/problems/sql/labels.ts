import type { SqlDialectName } from '../../sql/dialects';
import type { SqlProblem } from './types';

export const sqlDialectLabels: Record<SqlDialectName, string> = {
  sqlite: 'SQLite',
  postgresql: 'PostgreSQL',
  mysql: 'MySQL',
  oracle: 'Oracle',
};

export const sqlProblemKindLabels: Record<SqlProblem['kind'], string> = {
  writeSql: 'SQL を書く',
  chooseTable: '表を選ぶ',
};
