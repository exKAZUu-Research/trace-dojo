import type { SqlWritingProblem } from './types';

/**
 * The label of the first of a problem's `requiredSyntax` that learners' SQL lacks. For SQL of one step, `modelPart` is
 * the part of the model answer that the step makes, and only the syntax that this part has is required.
 */
export function missingSyntax(problem: SqlWritingProblem, query: string, modelPart?: string): string | undefined {
  return problem.requiredSyntax?.find(
    ({ pattern }) => !hasSyntax(query, pattern) && (modelPart === undefined || hasSyntax(modelPart, pattern))
  )?.label;
}

function hasSyntax(sql: string, pattern: string): boolean {
  return new RegExp(pattern).test(codeOf(sql).toUpperCase());
}

/**
 * The SQL with its comments, string literals, and quoted identifiers blanked, so that a word in them does not count as
 * syntax. A block comment ends at its first closing mark, as in PostgreSQL when it holds no nested comment.
 */
function codeOf(sql: string): string {
  return sql.replaceAll(/--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^']|'')*(?:'|$)|"(?:[^"]|"")*(?:"|$)/g, ' ');
}
