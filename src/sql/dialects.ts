import type { SqlDialect } from './dialect';
import { createSqlInterpreter, type SqlInterpreter } from './execute';
import { mysqlDialect } from './mysql/dialect';
import { oracleDialect } from './oracle/dialect';
import { postgresqlDialect } from './postgresql/dialect';
import { sqliteDialect } from './sqlite/dialect';

/** The dialects that a problem may name, one per database. */
const sqlDialects = {
  sqlite: sqliteDialect,
  postgresql: postgresqlDialect,
  mysql: mysqlDialect,
  oracle: oracleDialect,
} satisfies Record<string, () => SqlDialect>;

export type SqlDialectName = keyof typeof sqlDialects;

const interpreters = new Map<SqlDialectName, Promise<SqlInterpreter>>();

/** Loads a dialect's interpreter once per process. */
export function loadSqlInterpreter(name: SqlDialectName): Promise<SqlInterpreter> {
  let interpreter = interpreters.get(name);
  if (!interpreter) {
    interpreter = createSqlInterpreter(sqlDialects[name]());
    interpreters.set(name, interpreter);
  }
  return interpreter;
}
