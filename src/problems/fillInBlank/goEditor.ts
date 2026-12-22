/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import { type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { indentUnit, StreamLanguage, syntaxTree } from '@codemirror/language';
import { go } from '@codemirror/legacy-modes/mode/go';
import type { EditorState } from '@codemirror/state';

import { completionSite, hasIncompletePlaceholdersIn, turtleCreation } from './turtleEditor';
import { turtleMethodHints } from './turtleMethodHints';

const language = StreamLanguage.define(go);
const methods: Completion[] = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${label}()${result === 'boolean' ? ' bool' : ''}`,
  info,
}));
const keywords = [
  'package',
  'import',
  'func',
  'return',
  'var',
  'const',
  'type',
  'struct',
  'interface',
  'if',
  'else',
  'for',
  'range',
  'switch',
  'case',
  'default',
  'fallthrough',
  'break',
  'continue',
  'defer',
  'true',
  'false',
  'nil',
  'int',
  'string',
  'bool',
  'error',
  'len',
  'append',
  'panic',
  'recover',
].map((label) => ({ label, type: 'keyword' }));
const turtle = { label: 'NewTurtle', detail: '亀を作る', type: 'function' };
const turtleType = { label: 'Turtle', type: 'type' };

export const goEditor = {
  // gofmt indents with tabs.
  extensions: [language, language.data.of({ autocomplete: complete }), indentUnit.of('\t')],
  hasIncompletePlaceholders: (source: string): boolean => hasIncompletePlaceholdersIn(language, source),
};

function complete(context: CompletionContext): CompletionResult | null {
  const site = completionSite(context);
  if (!site) return null;
  const { from, to, before, call } = site;
  if (!before.endsWith('.')) {
    if (!site.typed && !context.explicit) return null;
    const construction = turtleCreation(site, turtle, '${亀} := #');
    return { from, to, options: [...keywords, construction, turtleType] };
  }
  const [, selected, receiver] = /(\.\s*)?([\p{L}_][\p{L}_\d]*)\.$/u.exec(before) ?? [];
  if (!receiver || selected || !isTurtle(receiver, codeBefore(context.state, before.length))) return null;
  return { from, to, options: methods.map((method) => ({ ...method, apply: method.label + call })) };
}

/** The document before `end` with comments and strings blanked out, so that only code declares a turtle. */
function codeBefore(state: EditorState, end: number): string {
  const characters = state.sliceDoc(0, end).split('');
  syntaxTree(state).iterate({
    to: end,
    enter({ name, from, to }) {
      if (/string|comment/iu.test(name)) characters.fill(' ', from, Math.min(to, end));
    },
  });
  return characters.join('');
}

const word = String.raw`[\p{L}_][\p{L}_\d]*`;

/**
 * Whether the latest binding of `name` in the function that `code` ends in, its signature included, is
 * `name := NewTurtle(...)`, `name = NewTurtle(...)` or a `*Turtle` declaration. Other receivers, such as fields,
 * aliases and slice elements, are not followed, and blocks inside a function are not told apart.
 */
function isTurtle(name: string, code: string): boolean {
  const others = String.raw`(?:[ \t]*,[ \t]*${word})*`;
  const bindings = new RegExp(
    String.raw`(?<![\p{L}_\d.])((?:${word}[ \t]*,[ \t]*)*)${name}(?:(${others})[ \t]*(?::=|=(?!=))[ \t]*([^\n;]*)|${others}[ \t]+(\*?${word}))`,
    'gu'
  );
  const [, before = '', after = '', values, type] =
    [...code.slice(code.lastIndexOf('\nfunc ') + 1).matchAll(bindings)].at(-1) ?? [];
  if (values === undefined) return type === '*Turtle';
  // `a, t := x, NewTurtle(...)` gives `t` the value at its own position.
  const position = before.split(',').length - 1;
  const parts = topLevelParts(values);
  return parts.length === position + after.split(',').length && !!parts[position]?.trim().startsWith('NewTurtle(');
}

/** `text` split at the commas outside brackets. */
function topLevelParts(text: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const character of text) {
    if ('([{'.includes(character)) depth++;
    if (')]}'.includes(character)) depth--;
    if (character === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += character;
  }
  return parts;
}
