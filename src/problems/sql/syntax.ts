import type { SqlWritingProblem } from './types';

/**
 * The comments, string literals, and quoted identifiers of SQL, which are blanked so that a word in them does not count
 * as syntax. A block comment ends at its first closing mark, as in PostgreSQL when it holds no nested comment.
 */
const NON_CODE = /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^']|'')*(?:'|$)|"(?:[^"]|"")*(?:"|$)/g;
/** MySQL also has `#` comments, backslash escapes, and backticks, and needs a space after the `--` of a comment. */
const MYSQL_NON_CODE =
  /#[^\n]*|--(?=\s|$)[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^'\\]|\\[\s\S]|'')*(?:'|$)|"(?:[^"\\]|\\[\s\S]|"")*(?:"|$)|`[^`]*(?:`|$)/g;

/**
 * The label of the first of a problem's `requiredSyntax` that learners' SQL lacks. For SQL up to a step, only the syntax
 * in the part of the model answer that the step makes is due.
 */
export function missingSyntax(problem: SqlWritingProblem, query: string, part?: string): string | undefined {
  const codeOf = (sql: string): string =>
    sql.replaceAll(problem.dialect === 'mysql' ? MYSQL_NON_CODE : NON_CODE, ' ').toUpperCase();
  return problem.requiredSyntax?.find(({ pattern }) => {
    const syntax = new RegExp(pattern);
    return (part === undefined || syntax.test(codeOf(part))) && !syntax.test(codeOf(query));
  })?.label;
}
