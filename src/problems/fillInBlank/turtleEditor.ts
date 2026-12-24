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
    // Python runs a line only when it is indented as the problems are, and Kotlin's coding conventions use four spaces.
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
  const receiver = /([\p{L}_][\p{L}_\d]*)\.$/u.exec(before)?.[1];
  if (!receiver || !new RegExp(`(?<![\\p{L}_\\d])${receiver}\\s*=\\s*Turtle\\s*\\(`, 'u').test(before)) return null;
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
