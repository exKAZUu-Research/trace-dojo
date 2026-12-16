/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { pythonLanguage as language } from '@codemirror/lang-python';
import { indentUnit, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';

import { turtleMethodHints } from './turtleMethodHints';

const methods: Completion[] = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${label}() -> ${result === 'boolean' ? 'bool' : 'None'}`,
  info: info.replaceAll('true', 'True'),
}));
const keywords = [
  'True',
  'False',
  'None',
  'and',
  'or',
  'not',
  'if',
  'elif',
  'else',
  'while',
  'for',
  'in',
  'range',
  'break',
  'continue',
  'def',
  'return',
  'class',
  'self',
  'match',
  'case',
  'try',
  'except',
  'raise',
].map((label) => ({ label, type: 'keyword' }));
const turtleStatement = snippetCompletion('${亀} = Turtle()', {
  label: 'Turtle',
  detail: '亀を作る',
  type: 'class',
});
const turtleExpression: Completion = { label: 'Turtle', detail: '亀を作る', type: 'class', apply: 'Turtle()' };

export const pythonEditor = {
  // A line indented otherwise than by the problems' four spaces does not run.
  extensions: [language, language.data.of({ autocomplete: complete }), indentUnit.of('    ')],
  hasIncompletePlaceholders: (source: string): boolean => {
    if (!source.includes('【')) return false;
    const tree = language.parser.parse(source);
    return [...source.matchAll(/【[1-9]\d*】/g)].some(
      ({ index }) => !/string|comment/i.test(tree.resolveInner(index + 1).name)
    );
  },
};

function complete(context: CompletionContext): CompletionResult | null {
  const { state, pos } = context;
  const prefix = context.matchBefore(/[\p{L}\d_]*/u);
  if (!prefix || /string|comment/i.test(syntaxTree(state).resolveInner(pos, -1).name)) return null;
  const { from } = prefix;
  const before = state.sliceDoc(0, from);
  if (!before.endsWith('.')) {
    if (!prefix.text && !context.explicit) return null;
    const startsStatement = /^\s*$/.test(state.sliceDoc(state.doc.lineAt(from).from, from));
    const turtle = startsStatement ? turtleStatement : turtleExpression;
    return { from, options: [...keywords, turtle, ...programNames(state, from, pos)] };
  }
  const receiver = /([\p{L}_][\p{L}_\d]*)\.$/u.exec(before)?.[1];
  if (!receiver || !new RegExp(`(?<![\\p{L}_\\d])${receiver}\\s*=\\s*Turtle\\s*\\(`, 'u').test(before)) return null;
  const to = pos + (/^[\p{L}_\d]*/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  const suffix = /^\s*\(/.test(state.sliceDoc(to)) ? '' : '()';
  return { from, to, options: methods.map((method) => ({ ...method, apply: method.label + suffix })) };
}

// An exact name outranks the keywords it prefixes (e.g. `i` and `if`), so Enter keeps what the learner typed.
function programNames(state: EditorState, from: number, to: number): Completion[] {
  const names = new Set<string>();
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === 'VariableName' && (node.to < from || node.from > to))
        names.add(state.sliceDoc(node.from, node.to));
    },
  });
  for (const { label } of [...keywords, turtleStatement]) names.delete(label);
  return [...names].map((label) => ({ label, type: 'variable' }));
}
