/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { indentUnit, StreamLanguage, type StringStream, syntaxTree } from '@codemirror/language';
import { clike } from '@codemirror/legacy-modes/mode/clike';
import type { EditorState } from '@codemirror/state';

import { turtleMethodHints } from './turtleMethodHints';

const keywordNames = [
  'const',
  'var',
  'fn',
  'pub',
  'return',
  'if',
  'else',
  'while',
  'for',
  'switch',
  'break',
  'continue',
  'struct',
  'union',
  'enum',
  'error',
  'try',
  'catch',
  'orelse',
  'defer',
  'errdefer',
  'and',
  'or',
] as const;
const typeNames = ['void', 'bool', 'i32', 'u32', 'usize', 'u8'] as const;
const atomNames = ['true', 'false', 'null', 'undefined'] as const;

// CodeMirror has no Zig mode, so the C-like legacy mode gets Zig's words; `@"name"` is one name and `@name` a builtin.
const language = StreamLanguage.define(
  clike({
    name: 'zig',
    keywords: Object.fromEntries(keywordNames.map((word) => [word, true])),
    types: Object.fromEntries(typeNames.map((word) => [word, true])),
    atoms: Object.fromEntries(atomNames.map((word) => [word, true])),
    blockKeywords: Object.fromEntries(
      ['if', 'else', 'while', 'for', 'switch', 'struct', 'union'].map((w) => [w, true])
    ),
    hooks: {
      '@': (stream: StringStream) => {
        // oxlint-disable-next-line unicorn/prefer-regexp-test -- StringStream#match consumes the text it matches.
        if (stream.match(/^"[^"\n]*"?/)) return 'variable';
        stream.eatWhile(/\w/);
        return 'builtin';
      },
    },
  })
);
const methods = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `fn ${quoted(label)}() ${result === 'boolean' ? 'bool' : 'void'}`,
  info,
}));
const keywords: Completion[] = [...keywordNames, ...typeNames, ...atomNames, 'self'].map((label) => ({
  label,
  type: 'keyword',
}));
const turtle = { label: 'Turtle', detail: '亀を作る', type: 'class' };

export const zigEditor = {
  // `zig fmt` indents by four spaces.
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
  if (/string|comment/i.test(syntaxTree(state).resolveInner(pos, -1).name)) return null;
  const member = context.matchBefore(/([\p{L}_][\p{L}_\d]*)\.(@"?)?[\p{L}\d_]*/u);
  if (member) return completeMember(context, member.text, member.from);
  const prefix = context.matchBefore(/[\p{L}\d_]*/u);
  if (!prefix) return null;
  if (!prefix.text && !context.explicit) return null;
  const { from } = prefix;
  const to = pos + (/^[\p{L}_\d]*/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  const call = /^\s*\(/.test(state.sliceDoc(to)) ? '' : '()';
  const startsStatement = /^\s*$/.test(state.sliceDoc(state.doc.lineAt(from).from, from));
  const construction = startsStatement
    ? snippetCompletion(`const \${亀} = Turtle.init${call === '' ? '' : '(${})'};`, turtle)
    : { ...turtle, apply: `Turtle.init${call}` };
  return { from, to, options: [...keywords, construction, ...programNames(state, from, to)] };
}

function completeMember(context: CompletionContext, text: string, start: number): CompletionResult | null {
  const { state, pos } = context;
  const receiver = /^[\p{L}_][\p{L}_\d]*/u.exec(text)![0];
  const from = start + receiver.length + 1;
  const to = pos + (/^[\p{L}_\d]*"?/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  const call = /^\s*\(/.test(state.sliceDoc(to)) ? '' : '()';
  if (receiver === 'Turtle') return { from, to, options: [{ ...turtle, label: 'init', apply: `init${call}` }] };
  const before = state.sliceDoc(0, start);
  const declaration = new RegExp(
    `(?<![\\p{L}_\\d])${receiver}\\s*(?:=\\s*Turtle\\.init\\s*\\(|:\\s*\\??Turtle\\b)`,
    'u'
  );
  if (!declaration.test(before)) return null;
  // A learner who has typed `@"` filters by the quoted form, and one who has not by the bare name.
  const typedQuote = text.slice(receiver.length + 1).startsWith('@');
  return {
    from,
    to,
    options: methods.map((method) => ({
      ...method,
      label: typedQuote ? quoted(method.label) : method.label,
      displayLabel: quoted(method.label),
      apply: quoted(method.label) + call,
    })),
  };
}

function quoted(name: string): string {
  return `@"${name}"`;
}

// An exact name outranks the keywords it prefixes (e.g. `i` and `if`), so Enter keeps what the learner typed.
function programNames(state: EditorState, from: number, to: number): Completion[] {
  const names = new Set<string>();
  syntaxTree(state).iterate({
    enter(node) {
      const isMember = state.sliceDoc(node.from - 1, node.from) === '.';
      if (/variable|def/i.test(node.name) && !isMember && (node.to < from || node.from > to)) {
        const name = state.sliceDoc(node.from, node.to);
        if (/^[\p{L}_][\p{L}_\d]*$/u.test(name)) names.add(name);
      }
    },
  });
  for (const { label } of [...keywords, turtle]) names.delete(label);
  return [...names].map((label) => ({ label, type: 'variable' }));
}
