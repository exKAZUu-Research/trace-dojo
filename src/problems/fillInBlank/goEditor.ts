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
  const receiver = /([\p{L}_][\p{L}_\d]*)\.$/u.exec(before)?.[1];
  if (!receiver || !isTurtle(receiver, codeBefore(context.state, before.length))) return null;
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

/**
 * Whether the latest declaration or assignment of `name` in `code` gives it a turtle: `t := NewTurtle(...)`,
 * `t *Turtle`, or `t = u` where `u` holds a turtle there, but not `t := &Walker{...}` or `var t Walker`.
 * Blocks are not tracked: no problem declares a name again inside a nested block.
 */
function isTurtle(name: string, code: string): boolean {
  const unprefixed = String.raw`(?<![\p{L}_\d.])${name}`;
  const declarations = new RegExp(
    String.raw`${unprefixed}(?:[ \t]*(?::=|=(?!=))[ \t]*(\S+)|[ \t]+(\*?[\p{L}_][\p{L}_\d]*))`,
    'gu'
  );
  const latest = [...code.matchAll(declarations)].at(-1);
  if (!latest) return false;
  const [, value = '', type] = latest;
  const source = new RegExp(String.raw`^[\p{L}_][\p{L}_\d]*$`, 'u').exec(value)?.[0];
  return (
    value.startsWith('NewTurtle(') ||
    type === '*Turtle' ||
    (!!source && source !== name && isTurtle(source, code.slice(0, latest.index)))
  );
}
