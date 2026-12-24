/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import { type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { indentUnit, StreamLanguage, syntaxTree } from '@codemirror/language';
import { dart } from '@codemirror/legacy-modes/mode/clike';
import type { EditorState } from '@codemirror/state';

import { completionSite, hasIncompletePlaceholdersIn, turtleCreation } from './turtleEditor';
import { turtleMethodHints } from './turtleMethodHints';

const language = StreamLanguage.define(dart);
/** The Dart names of the turtle's methods, whose shared descriptions are in Japanese. */
const dartNames: Partial<Record<string, string>> = {
  前に進む: 'forward',
  後に戻る: 'backward',
  右を向く: 'turnRight',
  左を向く: 'turnLeft',
  前に進めるか: 'canMoveForward',
  前のマスが塗られているか: 'isFrontPainted',
};
const methods: Completion[] = turtleMethodHints.flatMap(([name, result, info]) => {
  const label = dartNames[name];
  if (!label) return [];
  return { label, type: 'method', detail: `${label}()${result === 'boolean' ? ' bool' : ''} ${name}`, info };
});
const keywords = [
  'import',
  'as',
  'show',
  'void',
  'return',
  'var',
  'final',
  'const',
  'late',
  'class',
  'extends',
  'implements',
  'static',
  'get',
  'set',
  'required',
  'this',
  'super',
  'if',
  'else',
  'for',
  'in',
  'while',
  'do',
  'switch',
  'case',
  'default',
  'break',
  'continue',
  'try',
  'on',
  'catch',
  'throw',
  'rethrow',
  'true',
  'false',
  'null',
  'int',
  'String',
  'bool',
  'List',
  'Exception',
].map((label) => ({ label, type: 'keyword' }));
const turtle = { label: 'Turtle', detail: '亀を作る', type: 'class' };
const knownLabels = new Set([turtle.label, ...keywords.map(({ label }) => label)]);

export const dartEditor = {
  // dart format indents with two spaces.
  extensions: [language, language.data.of({ autocomplete: complete }), indentUnit.of('  ')],
  hasIncompletePlaceholders: (source: string): boolean => hasIncompletePlaceholdersIn(language, source),
};

function complete(context: CompletionContext): CompletionResult | null {
  const site = completionSite(context);
  if (!site) return null;
  const { from, to, before, call } = site;
  if (!before.endsWith('.')) {
    if (!site.typed && !context.explicit) return null;
    const construction = turtleCreation(site, turtle, 'final ${t} = #;');
    return { from, to, options: [...keywords, construction, ...programNames(context.state, from, to)] };
  }
  const [, selected, receiver] = /(\.\s*)?(\w+)\.$/.exec(before) ?? [];
  if (!receiver || selected || !isTurtle(receiver, codeOf(context.state).slice(0, before.length))) return null;
  return { from, to, options: methods.map((method) => ({ ...method, apply: method.label + call })) };
}

/** The names the program uses outside the word being completed, except members, which need their receiver. */
function programNames(state: EditorState, from: number, to: number): Completion[] {
  const names = new Set<string>();
  for (const { 0: name, index } of codeOf(state).matchAll(/(?<![\w.])[A-Za-z_]\w*/g))
    if (!(index >= from && index < to) && !knownLabels.has(name)) names.add(name);
  return [...names].map((label) => ({ label, type: 'variable' }));
}

/** The document with comments and strings blanked out, so that only code declares or names anything. */
function codeOf(state: EditorState): string {
  const characters = state.sliceDoc().split('');
  syntaxTree(state).iterate({
    enter({ name, from, to }) {
      if (/string|comment/i.test(name)) characters.fill(' ', from, to);
    },
  });
  return characters.join('');
}

/**
 * Whether the latest binding of `name` in `code` creates a turtle or declares one, as `name = Turtle(...)` or
 * `Turtle name`. Aliases, list elements and members of other objects are not followed. Fields need no `this.` in
 * Dart, so a binding outside the current function counts too.
 */
function isTurtle(name: string, code: string): boolean {
  const assignment = String.raw`(?<![\w.])${name}[ \t]*=(?![=>])\s*(\S*)`;
  const iteration = String.raw`(?:final|var)\s+${name}\s+(in)\b`;
  const declaration = String.raw`(?<![\w.])((?!(?:final|var|return|in|else|case|throw)\b)\w+[?>]?)\s+${name}\b(?!\s*[=(])`;
  const bindings = new RegExp(`${assignment}|${iteration}|${declaration}`, 'g');
  const [, value, iterated, type] = [...code.matchAll(bindings)].at(-1) ?? [];
  return !iterated && (value?.startsWith('Turtle(') === true || type === 'Turtle');
}
