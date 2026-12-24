/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  insertCompletionText,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { StreamLanguage, type StringStream, syntaxTree } from '@codemirror/language';
import { clike } from '@codemirror/legacy-modes/mode/clike';
import type { EditorState } from '@codemirror/state';

import { completingEditor } from './turtleEditor';
import { turtleMethodHints } from './turtleMethodHints';
import { receiverMembers } from './zigReceiver';

const blockWords = ['if', 'else', 'while', 'for', 'switch', 'struct', 'union'];
const otherWords = [
  'const',
  'var',
  'fn',
  'pub',
  'return',
  'break',
  'continue',
  'enum',
  'error',
  'try',
  'catch',
  'orelse',
  'defer',
  'errdefer',
  'and',
  'or',
];
const typeWords = ['void', 'bool', 'i32', 'u32', 'usize', 'u8'];
const literalWords = ['true', 'false', 'null', 'undefined'];
// CodeMirror has no Zig mode, so the C-like legacy mode gets Zig's words; `@"name"` is one name and `@name` a builtin.
const mode = clike({
  name: 'zig',
  keywords: wordSet([...blockWords, ...otherWords]),
  blockKeywords: wordSet(blockWords),
  types: wordSet(typeWords),
  atoms: wordSet(literalWords),
  hooks: {
    '@': (stream: StringStream) => {
      // oxlint-disable-next-line unicorn/prefer-regexp-test -- StringStream#match consumes the text it matches.
      if (stream.match(/^"[^"\n]*"?/)) return 'variable';
      stream.eatWhile(/\w/);
      return 'builtin';
    },
  },
});
// The mode's own word list would also complete inside strings and comments, which `complete` leaves alone.
const { autocomplete: _, ...languageData } = mode.languageData ?? {};
const methods = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `fn ${quoted(label)}() ${result === 'boolean' ? 'bool' : 'void'}`,
  info,
}));
const keywords: Completion[] = [...blockWords, ...otherWords, ...typeWords, ...literalWords, 'self'].map((label) => ({
  label,
  type: 'keyword',
}));
const turtle = { label: 'Turtle', detail: '亀を作る', type: 'class' };

export const zigEditor = completingEditor(StreamLanguage.define({ ...mode, languageData }), complete);

function complete(context: CompletionContext): CompletionResult | null {
  const { state, pos } = context;
  const typed = context.matchBefore(/(?:@"?)?[\p{L}\d_]*/u);
  if (!typed || /string|comment/i.test(syntaxTree(state).resolveInner(pos, -1).name)) return null;
  const { from, text } = typed;
  const to = pos + lengthOfRest(text, state.sliceDoc(pos, state.doc.lineAt(pos).to));
  const call = /^\s*\(/.test(state.sliceDoc(to)) ? '' : '()';
  const code = codeOf(state);
  const before = code.slice(0, from);
  // `0..n` is a range, whose end is a name of its own.
  if (/(?<!\.)\.$/.test(before)) {
    const options = memberOptions(receiverMembers(before, code), text.startsWith('@'), call);
    return options.length > 0 ? { from, options: replacingUntil(options, to - pos) } : null;
  }
  if (text.startsWith('@') || (!text && !context.explicit)) return null;
  return {
    from,
    options: replacingUntil(
      [...keywords, turtleConstruction(state, before, to, call), ...programNames(code, from, to)],
      to - pos
    ),
  };
}

/** How far the name begun with `text` goes on in `after`, the rest of its line. `@"name"` is one token. */
function lengthOfRest(text: string, after: string): number {
  const letters = /^[\p{L}_\d]*/u;
  const opening = text === '@' ? /^"/ : text.startsWith('@') ? /^/ : /^[\p{L}_\d]*@"/u;
  const start = opening.exec(after)?.[0].length;
  if (start === undefined) return text === '@' ? 0 : letters.exec(after)![0].length;
  const rest = after.slice(start);
  // Quotes pair up on a line, so an odd number of them means that the first one closes this name.
  const isClosed = rest.split('"').length % 2 === 0;
  return start + (isClosed ? rest.indexOf('"') + 1 : letters.exec(rest)![0].length);
}

/**
 * Options that also replace the `length` characters after the cursor. The `to` of a completion result would do so too,
 * but CodeMirror filters the options by all the text up to it, which leaves only the name to be replaced.
 */
function replacingUntil(options: Completion[], length: number): Completion[] {
  if (length === 0) return options;
  return options.map((option) => {
    const { apply = option.label } = option;
    return {
      ...option,
      apply: (view, completion, from, to) => {
        if (typeof apply === 'function') apply(view, completion, from, to + length);
        else view.dispatch(insertCompletionText(view.state, apply, from, to + length));
      },
    };
  });
}

function memberOptions(members: ReturnType<typeof receiverMembers>, isQuoted: boolean, call: string): Completion[] {
  if (members === 'TurtleType') return [{ ...turtle, label: 'init', apply: `init${call}` }];
  if (members !== 'Turtle') return members.map((label) => ({ label, type: 'property' }));
  return methods.map((method) => ({
    ...method,
    // A learner who has typed `@"` filters by the quoted form, and one who has not by the bare name.
    label: isQuoted ? quoted(method.label) : method.label,
    displayLabel: quoted(method.label),
    apply: quoted(method.label) + call,
  }));
}

/** A whole declaration at the start of a line, the bare name in a type, and a call elsewhere. */
function turtleConstruction(state: EditorState, before: string, to: number, call: string): Completion {
  const isType = /(?::|\]|\bfn\b[^{}]*\))\s*(?:[!?*]|\[[^\]]*\]|const\s+)*$/.test(before);
  if (isType || state.sliceDoc(to).startsWith('.')) return { ...turtle, apply: 'Turtle' };
  return call && /(?:^|\n)\s*$/.test(before)
    ? snippetCompletion('const ${t} = Turtle.init(${});', turtle)
    : { ...turtle, apply: `Turtle.init${call}` };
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

// An exact name outranks the keywords it prefixes (e.g. `i` and `if`), so Enter keeps what the learner typed.
function programNames(code: string, from: number, to: number): Completion[] {
  const names = new Set<string>();
  for (const { 0: name, index } of code.matchAll(/(?<![\w.@"])[A-Za-z_]\w*/g))
    if (index + name.length < from || index > to) names.add(name);
  for (const { label } of [...keywords, turtle]) names.delete(label);
  return [...names].map((label) => ({ label, type: 'variable' }));
}

function quoted(name: string): string {
  return `@"${name}"`;
}

function wordSet(words: readonly string[]): Record<string, true> {
  return Object.fromEntries(words.map((word) => [word, true]));
}
