/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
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

export interface TurtleEditor {
  extensions: Extension;
  hasIncompletePlaceholders: (source: string) => boolean;
}

type CompletionOptions = Omit<TurtleEditorOptions, 'language' | 'keywords'> & { keywords: Completion[] };

const turtle = { label: 'Turtle', detail: '亀を作る', type: 'class' };

/**
 * An editor for a turtle course: it completes turtle methods after a turtle's name, and keywords, `Turtle` and the
 * program's own names elsewhere, and indents by the four spaces the problems use.
 */
export function turtleEditor(options: TurtleEditorOptions): TurtleEditor {
  const keywords = options.keywords.map((label) => ({ label, type: 'keyword' }));
  return completingEditor(options.language, (context) => completeTurtleProgram(context, { ...options, keywords }));
}

/** The frame of an editor for a turtle course, around the completion of its language. */
export function completingEditor(language: Language, complete: CompletionSource): TurtleEditor {
  return {
    extensions: [language, language.data.of({ autocomplete: complete }), indentUnit.of('    ')],
    hasIncompletePlaceholders: (source) => {
      if (!source.includes('【')) return false;
      const tree = language.parser.parse(source);
      return [...source.matchAll(/【[1-9]\d*】/g)].some(
        ({ index }) => !/string|comment/i.test(tree.resolveInner(index + 1).name)
      );
    },
  };
}

function completeTurtleProgram(context: CompletionContext, options: CompletionOptions): CompletionResult | null {
  const { state, pos } = context;
  const prefix = context.matchBefore(/[\p{L}\d_]*/u);
  if (!prefix || /string|comment/i.test(syntaxTree(state).resolveInner(pos, -1).name)) return null;
  const { from } = prefix;
  const before = state.sliceDoc(0, from);
  const to = pos + (/^[\p{L}_\d]*/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  const call = /^\s*\(/.test(state.sliceDoc(to)) ? '' : '()';
  if (!before.endsWith('.')) {
    if (!prefix.text && !context.explicit) return null;
    const startsStatement = /^\s*$/.test(state.sliceDoc(state.doc.lineAt(from).from, from));
    const construction = startsStatement
      ? snippetCompletion(options.declaration(`Turtle${call}`), turtle)
      : { ...turtle, apply: `Turtle${call}` };
    return { from, to, options: [...options.keywords, construction, ...programNames(state, from, to, options)] };
  }
  if (!options.isTurtle(before.slice(0, -1), state.sliceDoc())) return null;
  return { from, to, options: options.methods.map((method) => ({ ...method, apply: method.label + call })) };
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
