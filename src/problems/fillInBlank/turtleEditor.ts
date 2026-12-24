import { type Completion, type CompletionContext, snippetCompletion } from '@codemirror/autocomplete';
import { type Language, syntaxTree } from '@codemirror/language';

/** Where a completion applies: the word around the cursor, outside strings and comments. */
export interface CompletionSite {
  from: number;
  to: number;
  /** The document before the word. */
  before: string;
  /** Whether the learner typed part of the word. */
  typed: boolean;
  /** `()` when no argument list follows the word, so that a completed call gets one. */
  call: string;
  startsStatement: boolean;
}

export function completionSite(context: CompletionContext): CompletionSite | undefined {
  const { state, pos } = context;
  const prefix = context.matchBefore(/[\p{L}\d_]*/u);
  if (!prefix || /string|comment/i.test(syntaxTree(state).resolveInner(pos, -1).name)) return;
  const { from } = prefix;
  const to = pos + (/^[\p{L}_\d]*/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  return {
    from,
    to,
    before: state.sliceDoc(0, from),
    typed: !!prefix.text,
    call: /^\s*\(/.test(state.sliceDoc(to)) ? '' : '()',
    startsStatement: /^\s*$/.test(state.sliceDoc(state.doc.lineAt(from).from, from)),
  };
}

/**
 * The completion that creates a turtle: a whole statement with a placeholder name at the start of a line, and the
 * call alone inside an expression.
 */
export function turtleCreation(site: CompletionSite, completion: Completion, statement: string): Completion {
  const call = `${completion.label}${site.call}`;
  return site.startsStatement
    ? snippetCompletion(statement.replace('#', call), completion)
    : { ...completion, apply: call };
}

/** Whether a `【n】` blank remains outside strings and comments. */
export function hasIncompletePlaceholdersIn(language: Language, source: string): boolean {
  if (!source.includes('【')) return false;
  const tree = language.parser.parse(source);
  return [...source.matchAll(/【[1-9]\d*】/g)].some(
    ({ index }) => !/string|comment/i.test(tree.resolveInner(index + 1).name)
  );
}
