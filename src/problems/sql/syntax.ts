import type { SqlDialectName } from '../../sql/dialects';
import type { SqlWritingProblem } from './types';

/**
 * Comments, string literals, and quoted names. A block comment ends at its first closing mark, as in PostgreSQL when it
 * holds no nested comment.
 */
const STANDARD_NON_CODE = /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^']|'')*(?:'|$)|"(?:[^"]|"")*(?:"|$)/g;
const NON_CODE: Record<SqlDialectName, RegExp> = {
  // MySQL also has `#` comments and backslash escapes, and needs a space after the `--` of a comment.
  mysql:
    /#[^\n]*|--(?=\s|$)[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^'\\]|\\[\s\S]|'')*(?:'|$)|"(?:[^"\\]|\\[\s\S]|"")*(?:"|$)|`[^`]*(?:`|$)/g,
  oracle: STANDARD_NON_CODE,
  postgresql: STANDARD_NON_CODE,
  // SQLite also quotes names as MySQL and SQL Server do.
  sqlite: new RegExp(STANDARD_NON_CODE.source + /|`[^`]*(?:`|$)|\[[^\]]*(?:\]|$)/.source, 'g'),
};

/** The quoted names that mean the same without their quotes, which depends on how a DBMS folds the case of a name. */
const PLAIN_NAMES: Record<SqlDialectName, RegExp> = {
  mysql: /^`[a-z_]\w*`$/i,
  oracle: /^"[A-Z]\w*"$/,
  postgresql: /^"[a-z_]\w*"$/,
  sqlite: /^["`[][a-z_]\w*["`\]]$/i,
};

/**
 * The label of the first of a problem's `requiredSyntax` that learners' SQL lacks. For SQL of one step, `modelPart` is
 * the part of the model answer that the step makes, and only the syntax that this part has is required.
 */
export function missingSyntax(problem: SqlWritingProblem, query: string, modelPart?: string): string | undefined {
  const hasSyntax = (sql: string, pattern: string): boolean => {
    const syntax = new RegExp(pattern);
    return syntax.test(codeOf(problem.dialect, sql, syntax));
  };
  return problem.requiredSyntax?.find(
    ({ pattern }) => !hasSyntax(query, pattern) && (modelPart === undefined || hasSyntax(modelPart, pattern))
  )?.label;
}

/**
 * The SQL in upper case with its comments and quoted text blanked, so that a word in them does not count as syntax. A
 * quoted name that means the same without its quotes stays, as `FROM "drinks"` reads the view that `FROM drinks` does,
 * unless the name alone would count as the syntax, as `AS "between"` would.
 */
function codeOf(dialect: SqlDialectName, sql: string, syntax: RegExp): string {
  return sql
    .replaceAll(NON_CODE[dialect], (part) => {
      const name = part.slice(1, -1);
      return PLAIN_NAMES[dialect].test(part) && !syntax.test(name.toUpperCase()) ? name : ' ';
    })
    .toUpperCase();
}
