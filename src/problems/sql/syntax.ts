import type { SqlWritingProblem } from './types';

/** The label of the first of a problem's `requiredSyntax` that learners' SQL lacks. */
export function missingSyntax(problem: SqlWritingProblem, query: string): string | undefined {
  const code = codeOf(query).toUpperCase();
  return problem.requiredSyntax?.find(({ pattern }) => !new RegExp(pattern).test(code))?.label;
}

/**
 * The SQL with its comments, string literals, and quoted identifiers blanked, so that a word in them does not count as
 * syntax. A block comment ends at its first closing mark, as in PostgreSQL when it holds no nested comment.
 */
function codeOf(sql: string): string {
  return sql.replaceAll(/--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^']|'')*(?:'|$)|"(?:[^"]|"")*(?:"|$)/g, ' ');
}
