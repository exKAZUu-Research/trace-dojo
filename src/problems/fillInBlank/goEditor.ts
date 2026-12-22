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
  const [, selector, receiver] = /(\.\s*)?([\p{L}_][\p{L}_\d]*)\.$/u.exec(before) ?? [];
  if (!receiver) return null;
  const code = codeBefore(context.state, before.length);
  if (!(selector ? isTurtleField(receiver, context.state.doc.toString()) : isTurtle(receiver, code))) return null;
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
const identifier = new RegExp(`^${word}$`, 'u');
// Literals, composite literals, functions and other types' constructors: values that cannot hold a turtle.
const nonTurtleValue = new RegExp(
  String.raw`^(?:[&\[\d"'\x60-]|map\[|func\b|nil\b|New(?!Turtle\()|[\p{L}_][\p{L}_\d]*\{)`,
  'u'
);

/** Whether the field `name`, as in `m.t.`, is declared `t *Turtle`, or is declared nowhere the editor can see. */
function isTurtleField(name: string, source: string): boolean {
  const declaration = new RegExp(String.raw`^[ \t]*\*?${name}(?:[ \t]+(\*?${word}))?[ \t]*$`, 'mu').exec(source);
  // An embedded field such as `MyTurtle` is a struct, not a turtle.
  return !declaration || declaration[1] === '*Turtle';
}

/**
 * Whether `name` may hold a turtle, or with `collection` a slice of turtles, by its latest declaration or assignment
 * in the function that `code` ends in, or else at package level. `t *Turtle`, `t := NewTurtle(...)` and
 * `for _, t := range turtles` do, `t = u` does when `u` does there, and a value whose type the editor cannot see, such
 * as `pair[1]`, `m.t` or a call, is taken to; another declared type, a literal or another constructor does not. Blocks
 * inside a function are not told apart: no problem declares a name again inside a nested block.
 */
function isTurtle(name: string, code: string, collection = false): boolean {
  const unprefixed = String.raw`(?<![\p{L}_\d.])${name}`;
  const declarations = new RegExp(
    String.raw`${unprefixed}((?:[ \t]*,[ \t]*${word})*)(?:[ \t]*(?::=|=(?!=))[ \t]*(?:range[ \t]+(\S+)|(\S+))|[ \t]+((?:\[\]|\.\.\.|\*)*${word}))`,
    'gu'
  );
  const functionStart = code.lastIndexOf('\nfunc ') + 1;
  const latest =
    [...code.slice(functionStart).matchAll(declarations)].map((match) => ({ match, start: functionStart })).at(-1) ??
    [...code.matchAll(declarations)].map((match) => ({ match, start: 0 })).at(-1);
  if (!latest) return false;
  const [, others, ranged, value = '', type] = latest.match;
  if (type) return collection ? /^(?:\[\]|\.\.\.)\*Turtle$/u.test(type) : type === '*Turtle';
  const prefix = code.slice(0, latest.start + latest.match.index);
  if (ranged) return !collection && holdsTurtle(ranged, name, prefix, true);
  // The value of `a, b := ...` is not written beside the name.
  return !!others || holdsTurtle(value, name, prefix, collection);
}

function holdsTurtle(value: string, name: string, code: string, collection: boolean): boolean {
  if (identifier.test(value)) return value !== name && isTurtle(value, code, collection);
  if (!collection) return !nonTurtleValue.test(value);
  return /^(?:make\()?\[\]\*Turtle\b/u.test(value) || !/^(?:make\(|[&[\d"'\u0060-]|map\[|nil\b)/u.test(value);
}
