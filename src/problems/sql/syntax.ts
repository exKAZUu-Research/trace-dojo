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
 * The SQL with its comments and quoted text blanked, so that a word in them does not count as syntax. A quoted name that
 * means the same without its quotes stays, as `FROM "drinks"` reads the view that `FROM drinks` does. A block comment
 * ends at its first closing mark, as in PostgreSQL when it holds no nested comment.
 */
function codeOf(sql: string): string {
  return sql.replaceAll(
    /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^']|'')*(?:'|$)|"(?:[^"]|"")*(?:"|$)/g,
    (part) => /^"([a-z_]\w*)"$/.exec(part)?.[1] ?? ' '
  );
}
