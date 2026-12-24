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

import { placeholderCheck } from './placeholders';
import { turtleMethodHints } from './turtleMethodHints';

const blockWords = [
  'if',
  'elseif',
  'else',
  'while',
  'for',
  'foreach',
  'do',
  'switch',
  'case',
  'try',
  'catch',
  'finally',
];
const typeWords = ['int', 'string', 'bool', 'array', 'void'];
const literalWords = ['true', 'false', 'null'];
const otherWords = [
  'as',
  'break',
  'continue',
  'default',
  'match',
  'function',
  'return',
  'new',
  'class',
  'extends',
  'implements',
  'interface',
  'abstract',
  'instanceof',
  'public',
  'private',
  'protected',
  'static',
  'self',
  'parent',
  'throw',
  'namespace',
  'use',
];
const mode = clike({
  name: 'php',
  keywords: wordSet([...blockWords, ...otherWords]),
  blockKeywords: wordSet(blockWords),
  types: wordSet(typeWords),
  atoms: wordSet(literalWords),
  multiLineStrings: true,
  dontAlignCalls: true,
  hooks: {
    // Read as code, the opening tag would start a statement that the first line of the program continues.
    '<': (stream: StringStream) => (stream.match('?php') ? 'meta' : false),
    '#': (stream: StringStream) => {
      stream.skipToEnd();
      return 'comment';
    },
  },
});
// The mode's own word list would also complete inside strings and comments, which `complete` leaves alone.
const { autocomplete: _, ...languageData } = mode.languageData ?? {};
const language = StreamLanguage.define({ ...mode, languageData });
const methods: Completion[] = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${label}(): ${result === 'boolean' ? 'bool' : 'void'}`,
  info,
}));
const keywords = [...blockWords, ...otherWords, ...typeWords, ...literalWords].map((label) => ({
  label,
  type: 'keyword',
}));
/** A parameter list, a return type or a property declaration up to the type being typed. */
const typePosition = /\bfunction\b[^{;]*$|\b(?:public|private|protected|static|readonly)\s+\??$/;
const turtle = { label: 'Turtle', detail: '亀を作る', type: 'class' };

export const phpEditor = {
  extensions: [language, language.data.of({ autocomplete: complete }), indentUnit.of('    ')],
  hasIncompletePlaceholders: placeholderCheck(language),
};

function complete(context: CompletionContext): CompletionResult | null {
  const { state, pos } = context;
  const prefix = context.matchBefore(/\$?[\p{L}\d_]*/u);
  if (!prefix || /string|comment/i.test(syntaxTree(state).resolveInner(pos, -1).name)) return null;
  const { from } = prefix;
  const before = state.sliceDoc(0, from);
  const to = pos + (/^[\p{L}_\d]*/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  const call = /^\s*\(/.test(state.sliceDoc(to)) ? '' : '()';
  if (before.endsWith('->')) {
    const options = isTurtle(before, state.doc.toString())
      ? methods.map((method) => ({ ...method, apply: method.label + call }))
      : memberNames(state, before.endsWith('$this->'));
    return { from, to, options };
  }
  if (!prefix.text && !context.explicit) return null;
  const names = programNames(state, from, to);
  if (prefix.text.startsWith('$')) return { from, to, options: names.filter(({ label }) => label.startsWith('$')) };
  const startsStatement = /^\s*$/.test(state.sliceDoc(state.doc.lineAt(from).from, from));
  const construction = startsStatement
    ? snippetCompletion(`$\${亀} = new Turtle${call};`, turtle)
    : { ...turtle, apply: `${/\bnew\s+\\?$/.test(before) ? '' : 'new '}Turtle${call}` };
  const turtleClass = typePosition.test(before) ? { ...turtle, detail: '亀の型' } : construction;
  return { from, to, options: [...keywords, turtleClass, ...names] };
}

/** Whether the variable, property or array element before the final `->` holds a turtle. */
function isTurtle(before: string, program: string): boolean {
  const name = /(?:\$|->)([\p{L}_][\p{L}_\d]*)(?:\[[^\]]*\])*->$/u.exec(before)?.[1];
  return !!name && turtleNames(program).has(name);
}

/** The variables and properties that hold a turtle or an array of turtles, whichever function they belong to. */
function turtleNames(program: string): Set<string> {
  const names = new Set(namesIn(program, /(?<![\p{L}_\d])Turtle\s+&?\$(?<name>[\p{L}_\d]+)/gu));
  const makers = new Set(
    namesIn(program, /function\s+(?<name>[\p{L}_\d]+)\s*\([^)]*\)\s*:\s*[?\\]*Turtle(?![\p{L}_\d])/gu)
  );
  const bindings = [
    ...program.matchAll(/(?:\$|->)(?<name>[\p{L}_\d]+)(?:\[[^\]]*\])*\s*=(?![=>])(?<value>[^;]*)/gu),
    ...program.matchAll(/foreach\s*\((?<value>.+?)\s+as\s+(?:[^)]*=>\s*)?\$(?<name>[\p{L}_\d]+)\s*\)/gu),
  ].map(({ groups }) => ({ name: groups!.name, value: groups!.value }));
  // A name can take its turtle from a name bound further down, such as a property that a constructor assigns.
  for (let count = -1; count < names.size;) {
    count = names.size;
    for (const { name, value } of bindings) if (isTurtleValue(value, names, makers)) names.add(name);
  }
  return names;
}

/** An array counts as turtles when its first element is one. */
function isTurtleValue(value: string, names: ReadonlySet<string>, makers: ReadonlySet<string>): boolean {
  if (/^[\s[]*new\s+\\?Turtle(?![\p{L}_\d])/u.test(value)) return true;
  const source =
    /^[\s[&]*(?:\$[\p{L}_\d]+->)*\$?(?<name>[\p{L}_\d]+)(?:(?<call>\()|(?:\[[^\]]*\])*\s*(?:$|[,\]]))/u.exec(
      value
    )?.groups;
  return !!source && (source.call ? makers : names).has(source.name);
}

function namesIn(program: string, pattern: RegExp): string[] {
  return [...program.matchAll(pattern)].map(({ groups }) => groups!.name);
}

/** The members that the classes of the program declare, without those that only a class itself can use if `!inside`. */
function memberNames(state: EditorState, inside: boolean): Completion[] {
  const declarations = state.doc
    .toString()
    .matchAll(
      /(?<access>public|private|protected)\s+(?:(?:readonly\s+)?[?\\\p{L}_\d]+\s+\$(?<property>[\p{L}_\d]+)|function\s+(?<method>[\p{L}_\d]+))/gu
    );
  const names = new Map<string, Completion>();
  for (const { groups } of declarations) {
    const label = groups?.property ?? groups?.method;
    if (!label || label === '__construct' || (!inside && groups?.access !== 'public')) continue;
    names.set(label, { label, type: groups?.method ? 'method' : 'property' });
  }
  return [...names.values()];
}

// An exact name outranks the keywords it prefixes (e.g. `form` and `for`), so Enter keeps what the learner typed.
function programNames(state: EditorState, from: number, to: number): Completion[] {
  const names = new Set<string>();
  syntaxTree(state).iterate({
    enter(node) {
      if (!node.name.startsWith('variableName') || (node.to >= from && node.from <= to)) return;
      if (!state.sliceDoc(0, node.from).endsWith('->')) names.add(state.sliceDoc(node.from, node.to));
    },
  });
  names.delete(turtle.label);
  names.delete('$');
  return [...names].filter((name) => !name.includes('【')).map((label) => ({ label, type: 'variable' }));
}

function wordSet(words: readonly string[]): Record<string, true> {
  return Object.fromEntries(words.map((word) => [word, true]));
}
