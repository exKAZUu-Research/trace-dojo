/** How SQL names a query that a SELECT after it reads as a table. */
export type NamedQueryKind = 'with' | 'view';

/** A SELECT that reads one query that `WITH` or a view names, with where its parts lie in the model answer. */
export interface SqlNamedQuery {
  kind: NamedQueryKind;
  name: string;
  /** The query that gets the name. */
  named: Span;
  /** Where the SELECT that reads it starts. */
  mainStart: number;
}

interface Span {
  start: number;
  end: number;
}

const PATTERNS: Record<NamedQueryKind, RegExp> = {
  with: /^\s*WITH\s+(\w+)\s+AS\s*\(\s*(SELECT\b[^;]*?)\s*\)\s*(SELECT\b[^;]*?)\s*;?\s*$/di,
  view: /^\s*CREATE\s+VIEW\s+(\w+)\s+AS\s+(SELECT\b[^;]*?)\s*;\s*(SELECT\b[^;]*?)\s*;?\s*$/di,
};

export function isNamedQuery(answer: string): boolean {
  return /^\s*(?:WITH|CREATE\s+VIEW)\b/i.test(answer);
}

/** Reads a SELECT that reads one query that `WITH` or a view names, without a list of its columns. */
export function parseNamedQuery(answer: string): SqlNamedQuery | undefined {
  for (const [kind, pattern] of Object.entries(PATTERNS) as [NamedQueryKind, RegExp][]) {
    const match = pattern.exec(answer);
    if (!match?.indices?.[2] || !match.indices[3]) continue;
    const [start, end] = match.indices[2];
    return { kind, name: match[1], named: { start, end }, mainStart: match.indices[3][0] };
  }
  return undefined;
}

/**
 * The part of SQL alone, after as many spaces as there were characters before it, so that the offsets that a run
 * records are those in the whole SQL.
 */
export function partAlone(sql: string, { start, end }: Span): string {
  return `${' '.repeat(start)}${sql.slice(start, end)};`;
}

/**
 * The SQL before the named query and after it. The head names the columns of the query as the model answer's query
 * does, so that the SELECT after it reads them by those names even when learners' query leaves its columns unnamed, as
 * `SUM(quantity)` does.
 */
export function namedQueryFrame(
  kind: NamedQueryKind,
  name: string,
  columns: readonly string[]
): { head: string; tail: string } {
  const header = `${name} (${columns.join(', ')})`;
  return kind === 'with' ? { head: `WITH ${header} AS (`, tail: ')' } : { head: `CREATE VIEW ${header} AS`, tail: ';' };
}
