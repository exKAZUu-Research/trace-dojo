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

import { isRubyTurtle } from './rubyTurtleReceiver';
import { completingEditor } from './turtleEditor';
import { turtleMethodHints } from './turtleMethodHints';

// The mode's own word list would also complete inside strings and comments, which `complete` leaves alone.
const { autocomplete: _, ...languageData } = ruby.languageData ?? {};
const language = StreamLanguage.define({
  ...ruby,
  // The mode puts `rescue` back at the level of its `begin`, but not `ensure`.
  indent: (state, textAfter, context) => ruby.indent!(state, textAfter.replace(/^ensure\b/, 'rescue'), context),
  languageData: { ...languageData, indentOnInput: /^\s*(?:end|else|elsif|when|rescue|ensure|\})$/ },
});
const turtleMethods: Completion[] = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${label} -> ${result === 'boolean' ? 'true / false' : 'nil'}`,
  info,
}));
const keywords: Completion[] = [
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
  'loop',
  'do',
  'end',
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
const errorClasses: Completion[] = ['StandardError', 'RuntimeError', 'ArgumentError', 'ZeroDivisionError'].map(
  (label) => ({ label, type: 'class' })
);
/** The methods of numbers, strings and arrays that the lectures teach, and `new`. */
const libraryMethods: Completion[] = [
  'times',
  'upto',
  'downto',
  'step',
  'each',
  'each_with_index',
  'reverse_each',
  'each_char',
  'length',
  'push',
  'shift',
  'index',
  'sum',
  'reverse',
  'split',
  'new',
].map((label) => ({ label, type: 'method' }));
const turtle = { label: 'Turtle', detail: '亀を作る', type: 'class' };
const NAME = String.raw`[\p{L}_][\p{L}_\d]*`;

const editor = completingEditor(language, complete);
export const rubyEditor = {
  ...editor,
  // The first unit wins, and the problems indent by two spaces.
  extensions: [indentUnit.of('  '), editor.extensions],
};

function complete(context: CompletionContext): CompletionResult | null {
  const { state, pos } = context;
  const prefix = context.matchBefore(/@{0,2}[\p{L}\d_]*/u);
  if (!prefix || /string|comment/i.test(syntaxTree(state).resolveInner(pos, -1).name)) return null;
  const { from } = prefix;
  const to = pos + (/^[\p{L}_\d]*/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  const code = codeOf(state);
  const before = code.slice(0, from);
  // Two dots make a range, whose end is an ordinary expression.
  if (/(?<!\.)\.$/.test(before)) {
    const receiver = before.slice(0, -1);
    if (isRubyTurtle(receiver, code)) return { from, to, options: turtleMethods };
    return { from, to, options: [...libraryMethods, ...programMethods(code, from, to)] };
  }
  if (!prefix.text && !context.explicit) return null;
  const names = programNames(code, from, to);
  if (prefix.text.startsWith('@')) return { from, to, options: names.filter(({ label }) => label.startsWith('@')) };
  const construction = code.startsWith('.', to)
    ? turtle
    : /(?:^|\n)[ \t]*$/.test(before)
      ? snippetCompletion('${亀} = Turtle.new(${})', turtle)
      : { ...turtle, apply: 'Turtle.new' };
  return { from, to, options: [...keywords, ...errorClasses, construction, ...names] };
}

/** The document with its comments and strings blanked out, so that only code declares a name. */
function codeOf(state: EditorState): string {
  const characters = state.doc.toString().split('');
  syntaxTree(state).iterate({
    enter({ name, from, to }) {
      if (/string|comment/i.test(name)) characters.fill(' ', from, to);
    },
  });
  return characters.join('');
}

/** The methods that the classes of the program define, by `def` or by an accessor. */
function programMethods(code: string, from: number, to: number): Completion[] {
  const names = new Set<string>();
  for (const { 1: name, index } of code.matchAll(new RegExp(`\\bdef\\s+(?:self\\.)?(${NAME})`, 'gu')))
    if (index > to || index + name.length < from) names.add(name);
  for (const [, list] of code.matchAll(/\battr_(?:reader|writer|accessor)\s+(.*)/g))
    for (const [, name] of list.matchAll(new RegExp(`:(${NAME})`, 'gu'))) names.add(name);
  names.delete('initialize');
  for (const { label } of libraryMethods) names.delete(label);
  return [...names].map((label) => ({ label, type: 'method' }));
}

// An exact name outranks the keywords it prefixes (e.g. `i` and `if`), so Enter keeps what the learner typed.
function programNames(code: string, from: number, to: number): Completion[] {
  const names = new Set<string>();
  for (const { 0: name, index } of code.matchAll(new RegExp(`(?<![\\p{L}_\\d@:]|(?<!\\.)\\.)@{0,2}${NAME}`, 'gu')))
    if (index + name.length < from || index > to) names.add(name);
  for (const { label } of [...keywords, ...errorClasses, turtle]) names.delete(label);
  names.delete('initialize');
  return [...names].map((label) => ({ label, type: 'variable' }));
}
