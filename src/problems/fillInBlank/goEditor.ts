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
const leadingNames = new RegExp(String.raw`^\s*(${name}(?:\s*,\s*${name})*)`, 'u');
// The legacy Go mode tags every identifier alike, fields and methods included, so names come from declarations.
const declarations = [
  // `a, b := ...` and `for i, v := range ...`
  new RegExp(String.raw`(${name}(?:\s*,\s*${name})*)\s*:=`, 'gu'),
  // `var a, b int`, `const c = 1`, and functions, but not methods
  new RegExp(String.raw`\b(?:var|const|func)\s+(${name}(?:\s*,\s*${name})*)`, 'gu'),
];

// An exact name outranks the keywords it prefixes (e.g. `i` and `if`), so Enter keeps what the learner typed.
function programNames(state: EditorState, from: number, to: number): Completion[] {
  const source = codeOnly(state, from, to);
  const lists = [
    ...declarations.flatMap((declaration) => [...source.matchAll(declaration)].map(([, list = '']) => list)),
    ...[...source.matchAll(/\b(?:var|const)\s*\(/gu)].flatMap(({ index, 0: keyword }) =>
      bracketedLists(source, index + keyword.length - 1, 1).flatMap((group) =>
        topLevelParts(group, /[\n;]/u).map((spec) => leadingNames.exec(spec)?.[1] ?? '')
      )
    ),
    ...[...source.matchAll(/\bfunc\b/gu)]
      .filter(({ index }) => !isFunctionType(source.slice(0, index)))
      .flatMap(({ index }) => bracketedLists(source, index + 'func'.length).flatMap(parameterNames)),
  ];
  const names = new Set(lists.flatMap((list) => list.split(',').map((part) => part.trim())));
  for (const label of ['', '_', ...[...keywords, turtle, turtleType, ...methods].map(({ label }) => label)])
    names.delete(label);
  return [...names].map((label) => ({ label, type: 'variable' }));
}

/** The source with comments, strings and the name being typed blanked out, keeping every offset. */
function codeOnly(state: EditorState, from: number, to: number): string {
  const characters = state.doc.toString().split('');
  const blank = (start: number, end: number): void => {
    for (let index = start; index < end; index++) if (characters[index] !== '\n') characters[index] = ' ';
  };
  syntaxTree(state).iterate({
    enter(node) {
      if (/string|comment/iu.test(node.name)) blank(node.from, node.to);
    },
  });
  blank(from, to);
  return characters.join('');
}

/**
 * Whether the `func` after `before` names a function type, as in `g func(a int)`, `[]func()` or a result type,
 * whose parameter names declare nothing.
 */
function isFunctionType(before: string): boolean {
  const previous = /(\S+)[ \t]*$/u.exec(before)?.[1] ?? '';
  return (
    /[)\]*]$/u.test(previous) || (new RegExp(`${name}$`, 'u').test(previous) && !/\b(?:return|defer)$/u.test(previous))
  );
}

/** The contents of the parenthesized lists from `start` up to the body, the line's end, or the `limit`-th list. */
function bracketedLists(source: string, start: number, limit = Infinity): string[] {
  const lists: string[] = [];
  let depth = 0;
  let listStart = 0;
  for (let index = start; index < source.length && lists.length < limit; index++) {
    const character = source[index] ?? '';
    if (depth === 0 && (character === '{' || character === '\n')) break;
    if ('([{'.includes(character) && depth++ === 0) listStart = index + 1;
    if (')]}'.includes(character) && --depth === 0) lists.push(source.slice(listStart, index));
  }
  return lists;
}

/** In a list such as `a, b int, g func(int) int`, the names, or none when the list holds only types. */
function parameterNames(list: string): string[] {
  const parts = topLevelParts(list, /,/u);
  const named = parts.some((part) => new RegExp(String.raw`^\s*${name}\s+\S`, 'u').test(part));
  return named ? parts.map((part) => leadingNames.exec(part)?.[1] ?? '') : [];
}

/** `text` split at the separators outside brackets. */
function topLevelParts(text: string, separator: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let partStart = 0;
  for (let index = 0; index < text.length; index++) {
    const character = text[index] ?? '';
    if ('([{'.includes(character)) depth++;
    else if (')]}'.includes(character)) depth--;
    else if (depth === 0 && separator.test(character)) {
      parts.push(text.slice(partStart, index));
      partStart = index + 1;
    }
  }
  parts.push(text.slice(partStart));
  return parts;
}
