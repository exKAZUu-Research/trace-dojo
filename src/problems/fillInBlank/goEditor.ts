/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import { type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { indentUnit, StreamLanguage } from '@codemirror/language';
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
  const { state } = context;
  const { from, to, before, call } = site;
  if (!before.endsWith('.')) {
    if (!site.typed && !context.explicit) return null;
    const construction = turtleCreation(site, turtle, '${亀} := #');
    return { from, to, options: [...keywords, construction, turtleType, ...programNames(state, from, to)] };
  }
  const receiver = /([\p{L}_][\p{L}_\d]*)\.$/u.exec(before)?.[1];
  if (!receiver) return null;
  if (!isTurtle(receiver, before)) return null;
  return { from, to, options: methods.map((method) => ({ ...method, apply: method.label + call })) };
}

/** Whether a name holds a turtle: `t := NewTurtle(...)`, `var t = NewTurtle(...)`, or `t *Turtle` in a declaration. */
function isTurtle(name: string, before: string): boolean {
  const unprefixed = `(?<![\\p{L}_\\d])${name}`;
  return (
    new RegExp(`${unprefixed}\\s*(?::=|=)\\s*NewTurtle\\s*\\(`, 'u').test(before) ||
    new RegExp(`${unprefixed}\\s+\\*Turtle(?![\\p{L}_\\d])`, 'u').test(before)
  );
}

const name = String.raw`[\p{L}_][\p{L}_\d]*`;
// The legacy Go mode tags every identifier alike, fields and methods included, so names come from declarations.
const declarations = [
  // `a, b := ...` and `for i, v := range ...`
  new RegExp(String.raw`(${name}(?:\s*,\s*${name})*)\s*:=`, 'gu'),
  // `var a, b int`, `const c = 1`, and functions, but not methods
  new RegExp(String.raw`\b(?:var|const|func)\s+(${name}(?:\s*,\s*${name})*)`, 'gu'),
  // parameters and receivers: `func (w *Walker) ...`, `func f(a, b int, t *Turtle)`
  new RegExp(String.raw`\bfunc\b[^{]*?\(([^()]*)\)`, 'gu'),
  new RegExp(String.raw`\bfunc\b[^{(]*\([^()]*\)\s*${name}\s*\(([^()]*)\)`, 'gu'),
];

// An exact name outranks the keywords it prefixes (e.g. `i` and `if`), so Enter keeps what the learner typed.
function programNames(state: EditorState, from: number, to: number): Completion[] {
  const source = state.sliceDoc(0, from) + ' '.repeat(to - from) + state.sliceDoc(to);
  const names = new Set<string>();
  for (const declaration of declarations)
    for (const [, list = ''] of source.matchAll(declaration))
      for (const part of list.split(',')) names.add(new RegExp(name, 'u').exec(part.trim())?.[0] ?? '');
  for (const label of ['', '_', ...[...keywords, turtle, turtleType, ...methods].map(({ label }) => label)])
    names.delete(label);
  return [...names].map((label) => ({ label, type: 'variable' }));
}
