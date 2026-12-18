import { type SqlDialect, standardDialect } from './dialect';
import { createSqlInterpreter, type SqlInterpreter } from './execute';
import { mysqlDialect } from './mysql/dialect';
import { oracleDialect } from './oracle/dialect';
import { postgresqlDialect } from './postgresql/dialect';

/**
 * The dialects that a problem may name, one per database. Until a database's dialect replaces its entry, the entry
 * reads that database's grammar with the standard's semantics.
 */
const sqlDialects = {
  sqlite: () => standardDialect('sqlite'),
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
