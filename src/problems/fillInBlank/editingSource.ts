import { hasIncompleteJavaPlaceholders } from './javaSource';

/** The languages of the problems in which learners edit a program: fill-in-blank and bug-fix challenges. */
export type EditingProblemLanguage = 'java' | 'python';

export const editingLanguageNames: Record<EditingProblemLanguage, string> = { java: 'Java', python: 'Python' };

const pythonNonCodePattern =
  /#[^\r\n]*|"""(?:\\[\s\S]|(?!""")[^\\])*?(?:"""|$)|'''(?:\\[\s\S]|(?!''')[^\\])*?(?:'''|$)|"(?:\\[\s\S]|[^"\\\r\n])*(?:"|$)|'(?:\\[\s\S]|[^'\\\r\n])*(?:'|$)/g;

export function hasIncompletePlaceholders(source: string, programmingLanguageId: EditingProblemLanguage): boolean {
  return programmingLanguageId === 'java'
    ? hasIncompleteJavaPlaceholders(source)
    : pythonPlaceholderRanges(source).length > 0;
}

/** The `【1】` placeholders outside the comments and strings of a Python program. */
export function pythonPlaceholderRanges(source: string): { from: number; to: number }[] {
  const code = source.replaceAll(pythonNonCodePattern, (literal) => literal.replaceAll(/[^\r\n]/g, ' '));
  return [...code.matchAll(/【[1-9]\d*】/g)].map((match) => ({ from: match.index, to: match.index + match[0].length }));
}
