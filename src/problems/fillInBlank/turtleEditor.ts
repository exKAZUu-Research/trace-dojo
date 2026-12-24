/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { indentUnit, type Language, syntaxTree } from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';

interface TurtleEditorOptions {
  language: Language;
  keywords: readonly string[];
  methods: readonly Completion[];
  /** The statement that declares a turtle, with `${亀}` for the name the learner types. */
  declaration: (construction: string) => string;
  /** Whether the expression that ends `before`, whose dot the learner has just typed, is a turtle. */
  isTurtle: (before: string, source: string) => boolean;
  /** Whether a node of the language's syntax tree names a variable, function or class of the program. */
  isProgramName: (nodeName: string) => boolean;
}

type CompletionOptions = Omit<TurtleEditorOptions, 'language' | 'keywords'> & { keywords: Completion[] };

const turtle = { label: 'Turtle', detail: '亀を作る', type: 'class' };

/**
 * An editor for a turtle course: it completes turtle methods after a turtle's name, and keywords, `Turtle` and the
 * program's own names elsewhere, and indents by the four spaces the problems use.
 */
export function turtleEditor(options: TurtleEditorOptions): {
  extensions: Extension;
  hasIncompletePlaceholders: (source: string) => boolean;
} {
  const { language } = options;
  const keywords = options.keywords.map((label) => ({ label, type: 'keyword' }));
  const complete = (context: CompletionContext): CompletionResult | null =>
    completeTurtleProgram(context, { ...options, keywords });
  return {
    extensions: [language, language.data.of({ autocomplete: complete }), indentUnit.of('    ')],
    hasIncompletePlaceholders: (source) => hasIncompletePlaceholdersIn(language, source),
  };
}

function completeTurtleProgram(context: CompletionContext, options: CompletionOptions): CompletionResult | null {
  const site = completionSite(context);
  if (!site) return null;
  const { state } = context;
  const { from, to, before, call } = site;
  if (!before.endsWith('.')) {
    if (!site.typed && !context.explicit) return null;
    const construction = turtleCreation(site, turtle, options.declaration);
    return { from, to, options: [...options.keywords, construction, ...programNames(state, from, to, options)] };
  }
  if (!options.isTurtle(before.slice(0, -1), state.sliceDoc())) return null;
  return { from, to, options: options.methods.map((method) => ({ ...method, apply: method.label + call })) };
}

/** Where a completion applies: the word around the cursor. */
interface CompletionSite {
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

/** The site at the cursor, unless it is in a string or a comment. */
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

/** The completion that creates a turtle: a whole declaration at the start of a line, and the call alone elsewhere. */
export function turtleCreation(
  site: CompletionSite,
  completion: Completion,
  declaration: (construction: string) => string
): Completion {
  const construction = completion.label + site.call;
  return site.startsStatement
    ? snippetCompletion(declaration(construction), completion)
    : { ...completion, apply: construction };
}

// An exact name outranks the keywords it prefixes (e.g. `i` and `if`), so Enter keeps what the learner typed.
function programNames(
  state: EditorState,
  from: number,
  to: number,
  { keywords, methods, isProgramName }: CompletionOptions
): Completion[] {
  const names = new Set<string>();
  syntaxTree(state).iterate({
    enter(node) {
      if (isProgramName(node.name) && (node.to < from || node.from > to)) names.add(state.sliceDoc(node.from, node.to));
    },
  });
  for (const { label } of [...keywords, turtle, ...methods]) names.delete(label);
  return [...names].filter((name) => /^[\p{L}_][\p{L}_\d]*$/u.test(name)).map((label) => ({ label, type: 'variable' }));
}

/** Whether a `【n】` blank remains outside strings and comments. */
export function hasIncompletePlaceholdersIn(language: Language, source: string): boolean {
  if (!source.includes('【')) return false;
  const tree = language.parser.parse(source);
  return [...source.matchAll(/【[1-9]\d*】/g)].some(
    ({ index }) => !/string|comment/i.test(tree.resolveInner(index + 1).name)
  );
}
