/** A SELECT that reads one query that `WITH` names, with where its parts lie in the model answer. */
export interface SqlWithQuery {
  name: string;
  /** The query that `WITH` names. */
  named: Span;
  /** The SELECT that reads it. */
  main: Span;
}

interface Span {
  start: number;
  end: number;
}

const WITH_QUERY = /^\s*WITH\s+(\w+)\s+AS\s*\(\s*(SELECT\b[^;]*?)\s*\)\s*(SELECT\b[^;]*?)\s*;?\s*$/di;

export function isWithQuery(answer: string): boolean {
  return /^\s*WITH\b/i.test(answer);
}

/** Reads a SELECT that reads one query that `WITH` names, without a list of its columns. */
export function parseWithQuery(answer: string): SqlWithQuery | undefined {
  const match = WITH_QUERY.exec(answer);
  if (!match?.indices) return undefined;
  const span = (group: number): Span => {
    const [start, end] = match.indices?.[group] ?? [0, 0];
    return { start, end };
  };
  return { name: match[1], named: span(2), main: span(3) };
}

/**
 * The part of SQL alone, after as many spaces as there were characters before it, so that the offsets that a run
 * records are those in the whole SQL.
 */
export function partAlone(sql: string, { start, end }: Span): string {
  return `${' '.repeat(start)}${sql.slice(start, end)};`;
}

/**
 * The head of `WITH`, which names the columns of the query as the model answer's query does, so that the SELECT after it
 * reads them by those names even when learners' query leaves its columns unnamed, as `SUM(quantity)` does.
 */
export function withHeader(name: string, columns: readonly string[]): string {
  return `WITH ${name} (${columns.join(', ')}) AS (`;
}
