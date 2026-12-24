/**
 * How the model answer has a query that its SELECT reads: a query that `WITH` or a view names, a subquery in `FROM`, one
 * whose single value a condition of `WHERE` compares with, or one that `WHERE EXISTS` tests for each row.
 */
export type NamedQueryKind = 'with' | 'view' | 'from' | 'scalar' | 'exists';

/** A SELECT that reads one query, which comes apart from it. */
export interface SqlNamedQuery {
  kind: NamedQueryKind;
  /** The name by which the SELECT reads the query as a table; empty for a subquery in `WHERE`. */
  name: string;
  /** The query alone, as SQL. */
  query: string;
  /** The model answer without the query, whose clauses keep their offsets. */
  main: string;
}

interface Span {
  start: number;
  end: number;
}

const PATTERNS = {
  with: /^\s*WITH\s+(\w+)\s+AS\s*\(\s*(SELECT\b[^;]*?)\s*\)\s*(SELECT\b[^;]*?)\s*;?\s*$/di,
  view: /^\s*CREATE\s+VIEW\s+(\w+)\s+AS\s+(SELECT\b[^;]*?)\s*;\s*(SELECT\b[^;]*?)\s*;?\s*$/di,
} as const;
const SUBQUERY = /\(\s*SELECT\b/i;
const CLAUSE_KEYWORD = /\b(?:SELECT|FROM|WHERE|GROUP|HAVING|ORDER|LIMIT)\b/gi;
/** The end of a `WHERE`: the end of the SQL or the next clause. */
const WHERE_END = /^\s*(?:;?\s*$|(?:GROUP|ORDER)\s+BY\b|LIMIT\b|OFFSET\b)/i;
const CORRELATION = /^(\w+)\.(\w+)\s*=\s*(\w+)\.(\w+)$/;
const EXISTS_QUERY = /^SELECT\s+\*\s+FROM\s+(\w+)(?:\s+(?:AS\s+)?(?!WHERE\b)(\w+))?\s+WHERE\s+([^;]+)$/i;

/** Whether the model answer has a query that its SELECT reads, of a form that a problem of its kind can make steps of. */
export function isNamedQuery(answer: string, writing: boolean): boolean {
  return /^\s*(?:WITH|CREATE\s+VIEW)\b/i.test(answer) || (writing && SUBQUERY.test(answer));
}

/** Reads a SELECT that reads one query, without a list of the query's columns. */
export function parseNamedQuery(answer: string): SqlNamedQuery | undefined {
  for (const kind of ['with', 'view'] as const) {
    const indices = PATTERNS[kind].exec(answer)?.indices;
    if (!indices?.[1] || !indices[2] || !indices[3]) continue;
    const [nameStart, nameEnd] = indices[1];
    const [start, end] = indices[2];
    const mainStart = indices[3][0];
    return {
      kind,
      name: answer.slice(nameStart, nameEnd),
      query: partAlone(answer, { start, end }),
      main: `${' '.repeat(mainStart)}${answer.slice(mainStart)}`,
    };
  }
  return parseSubquery(answer);
}

/**
 * The part of SQL alone, after as many spaces as there were characters before it, so that the offsets that a run
 * records are those in the whole SQL.
 */
export function partAlone(sql: string, { start, end }: Span): string {
  return `${' '.repeat(start)}${sql.slice(start, end)};`;
}

/**
 * The SQL before the query and after it. The head or the tail names the columns of the query as the model answer's query
 * does, so that the SELECT reads them by those names even when learners' query leaves its columns unnamed, as
 * `SUM(quantity)` does. A subquery in `WHERE` goes into its condition instead.
 */
export function namedQueryFrame(
  kind: NamedQueryKind,
  name: string,
  columns: readonly string[]
): { head: string; tail: string } {
  const header = `${name} (${columns.join(', ')})`;
  switch (kind) {
    case 'with': {
      return { head: `WITH ${header} AS (`, tail: ')' };
    }
    case 'view': {
      return { head: `CREATE VIEW ${header} AS`, tail: ';' };
    }
    default: {
      return { head: 'FROM (', tail: `) AS ${header}` };
    }
  }
}

/** Reads one subquery, which `FROM`, a comparison or `EXISTS` takes, unless the SQL has another. */
function parseSubquery(answer: string): SqlNamedQuery | undefined {
  const open = SUBQUERY.exec(answer);
  if (!open) return undefined;
  const close = closingParenthesis(answer, open.index);
  if (close === undefined || SUBQUERY.test(answer.slice(close))) return undefined;
  const inner: Span = { start: open.index + open[0].length - 'SELECT'.length, end: close };
  const before = answer.slice(0, open.index);
  const blanked = (end: number, text = ''): string =>
    `${answer.slice(0, open.index)}${text.padEnd(end - open.index)}${answer.slice(end)}`;
  if (/\bFROM\s*$/i.test(before)) {
    const alias = /^\s*(?:AS\s+)?(\w+)/i.exec(answer.slice(close + 1));
    if (!alias) return undefined;
    const [aliasText, name] = alias;
    return { kind: 'from', name, query: partAlone(answer, inner), main: blanked(close + 1 + aliasText.length, name) };
  }
  // Only the conditions of `WHERE` can compare with the subquery's value.
  if (/(?:=|<>|<|>)\s*$/.test(before) && lastClauseOf(before) === 'WHERE') {
    return { kind: 'scalar', name: '', query: partAlone(answer, inner), main: blanked(close + 1) };
  }
  // The step of `EXISTS` makes the whole `WHERE`, which has no `NOT` or other conditions.
  const wholeWhere = /\bWHERE\s+EXISTS\s*$/i.test(before) && WHERE_END.test(answer.slice(close + 1));
  const query = wholeWhere && uncorrelatedQuery(answer.slice(inner.start, inner.end).trim());
  return query ? { kind: 'exists', name: '', query, main: blanked(close + 1) } : undefined;
}

function lastClauseOf(sql: string): string | undefined {
  return [...sql.matchAll(CLAUSE_KEYWORD)].at(-1)?.[0].toUpperCase();
}

function closingParenthesis(sql: string, open: number): number | undefined {
  let depth = 0;
  for (let index = open; index < sql.length; index++) {
    if (sql[index] === '(') depth++;
    if (sql[index] === ')' && --depth === 0) return index;
  }
  return undefined;
}

/**
 * The query of `EXISTS` without the one condition that ties it to the row of the outer SELECT, which learners give in the
 * step of `EXISTS` instead; `undefined` unless the query is `SELECT *` of one table with such a condition and others.
 */
function uncorrelatedQuery(query: string): string | false {
  const match = EXISTS_QUERY.exec(query);
  if (!match || /\bOR\b/i.test(match[3])) return false;
  const [, table, alias = table, where] = match;
  const conditions = where.split(/\s+AND\s+/i).map((condition) => condition.trim());
  const isCorrelation = (condition: string): boolean => {
    const [, left, , right] = CORRELATION.exec(condition) ?? [];
    return left !== undefined && (left === alias) !== (right === alias);
  };
  const own = conditions.filter((condition) => !isCorrelation(condition));
  if (conditions.length - own.length !== 1 || own.length === 0) return false;
  return `SELECT * FROM ${table} ${alias} WHERE ${own.join(' AND ')};`;
}
