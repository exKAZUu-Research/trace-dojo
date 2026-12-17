/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { indentUnit, StreamLanguage, syntaxTree } from '@codemirror/language';
import { ruby } from '@codemirror/legacy-modes/mode/ruby';
import type { EditorState } from '@codemirror/state';

import { placeholderCheck } from './placeholders';
import { turtleMethodHints } from './turtleMethodHints';

// The mode's `indentOnInput` dedents a line once `end`, `else`, `elsif`, `rescue` or `}` completes it.
const language = StreamLanguage.define(ruby);
const methods: Completion[] = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${label} -> ${result === 'boolean' ? 'true / false' : 'nil'}`,
  info,
}));
const keywords = [
  'true',
  'false',
  'nil',
  'and',
  'or',
  'not',
  'if',
  'elsif',
  'else',
  'unless',
  'while',
  'until',
  'do',
  'end',
  'times',
  'upto',
  'downto',
  'step',
  'each',
  'break',
  'next',
  'def',
  'return',
  'class',
  'self',
  'super',
  'module',
  'include',
  'attr_reader',
  'attr_writer',
  'attr_accessor',
  'private',
  'case',
  'when',
  'then',
  'begin',
  'rescue',
  'ensure',
  'raise',
  'retry',
].map((label) => ({ label, type: 'keyword' }));
const turtle = { label: 'Turtle', detail: '亀を作る', type: 'class' };

export const rubyEditor = {
  extensions: [language, language.data.of({ autocomplete: complete }), indentUnit.of('  ')],
  hasIncompletePlaceholders: placeholderCheck(language),
};

// code-gauge-allow duplicateLines -- Each language completes its own spelling of constructing a turtle and calling its methods.
function complete(context: CompletionContext): CompletionResult | null {
  const { state, pos } = context;
  const prefix = context.matchBefore(/[\p{L}\d_]*/u);
  if (!prefix || /string|comment/i.test(syntaxTree(state).resolveInner(pos, -1).name)) return null;
  const { from } = prefix;
  const before = state.sliceDoc(0, from);
  const to = pos + (/^[\p{L}_\d]*/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  if (!before.endsWith('.')) {
    if (!prefix.text && !context.explicit) return null;
    const startsStatement = /^\s*$/.test(state.sliceDoc(state.doc.lineAt(from).from, from));
    const construction = startsStatement
      ? snippetCompletion('${亀} = Turtle.new', turtle)
      : { ...turtle, apply: 'Turtle.new' };
    return { from, to, options: [...keywords, construction, ...programNames(state, from, to)] };
  }
  const receiver = /([\p{L}_@][\p{L}_\d]*)\.$/u.exec(before)?.[1];
  if (!receiver || !new RegExp(`(?<![\\p{L}_\\d@])${receiver}\\s*=\\s*Turtle\\.new\\b`, 'u').test(before)) return null;
  return { from, to, options: methods };
}

// An exact name outranks the keywords it prefixes (e.g. `i` and `if`), so Enter keeps what the learner typed.
function programNames(state: EditorState, from: number, to: number): Completion[] {
  const names = new Set<string>();
  syntaxTree(state).iterate({
    enter(node) {
      if (node.to >= from && node.from <= to) return;
      const text = state.sliceDoc(node.from, node.to);
      if (/^variableName|^tagName$/.test(node.name) || (node.name === 'propertyName' && text.startsWith('@')))
        names.add(text);
    },
  });
  for (const { label } of [...keywords, turtle]) names.delete(label);
  return [...names].filter((name) => !name.includes('【')).map((label) => ({ label, type: 'variable' }));
}
