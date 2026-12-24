import type { SqlDialectName } from '../../../sql/dialects';

const QUOTED_OR_LETTERS = /'(?:[^']|'')*'|"(?:[^"]|"")*"|[a-z]+/g;

/**
 * SQL with its names spelled as the tables that a run returns spell them, each at the same offset: Oracle stores a name
 * without quotes in upper case.
 */
export function namesAsStored(dialect: SqlDialectName, sql: string): string {
  if (dialect !== 'oracle') return sql;
  return sql.replaceAll(QUOTED_OR_LETTERS, (part) => (/^['"]/.test(part) ? part : part.toUpperCase()));
}
