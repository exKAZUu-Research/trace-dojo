// code-gauge-allow-file duplicateLines -- Each editor completes its own language; only the frame around it looks alike.
/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { indentUnit, StreamLanguage, syntaxTree } from '@codemirror/language';
import { rust } from '@codemirror/legacy-modes/mode/rust';
import type { EditorState } from '@codemirror/state';

import { turtleMethodHints } from './turtleMethodHints';

const language = StreamLanguage.define(rust);
const methods: Completion[] = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${label}()${result === 'boolean' ? ' -> bool' : ''}`,
  info,
}));
const keywords: Completion[] = [
  'let',
  'mut',
  'const',
  'fn',
  'return',
  'if',
  'else',
  'match',
  'while',
  'loop',
  'for',
  'in',
  'break',
  'continue',
  'struct',
  'enum',
  'impl',
  'trait',
  'dyn',
  'mod',
  'pub',
  'use',
  'self',
  'Self',
  'true',
  'false',
  'i32',
  'usize',
  'bool',
  'char',
  'String',
  'Vec',
  'Box',
  'Option',
  'Some',
  'None',
  'Result',
  'Ok',
  'Err',
  'drop',
].map((label) => ({ label, type: 'keyword' }));
/** A name, and the start of one that is no part of a longer name or a field of another value. */
const NAME = String.raw`[\p{L}_][\p{L}\p{N}_]*`;
const START = String.raw`(?<![\p{L}\p{N}_.])`;
const turtle = { label: 'Turtle', detail: '亀を作る', type: 'class' };

export const rustEditor = {
  // rustfmt indents by four spaces.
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
  const prefix = context.matchBefore(/[\p{L}\d_]*/u);
  if (!prefix || /string|comment/i.test(syntaxTree(state).resolveInner(pos, -1).name)) return null;
  const { from } = prefix;
  const to = pos + (/^[\p{L}_\d]*/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  const call = /^\s*\(/.test(state.sliceDoc(to)) ? '' : '()';
  const code = codeOf(state);
  const before = code.slice(0, from);
  if (before.endsWith('::')) {
    return /(?<![\p{L}_\d])Turtle::$/u.test(before)
      ? { from, to, options: [{ ...turtle, label: 'new', apply: `new${call}` }] }
      : null;
  }
  if (before.endsWith('.')) {
    if (typeOf(receiverOf(before), before, code) !== 'Turtle') return null;
    return { from, to, options: methods.map((method) => ({ ...method, apply: method.label + call })) };
  }
  if (!prefix.text && !context.explicit) return null;
  const construction = turtleConstruction(state, before, to, call);
  return { from, to, options: [...keywords, construction, ...programNames(code, from, to)] };
}

/** A whole declaration at the start of a line, the bare name in a type, and a call elsewhere. */
function turtleConstruction(state: EditorState, before: string, to: number, call: string): Completion {
  if (state.sliceDoc(to).startsWith('::') || isInType(before)) return { ...turtle, apply: 'Turtle' };
  return call && /(?:^|\n)\s*$/.test(before)
    ? snippetCompletion('let mut ${t} = Turtle::new(${});', turtle)
    : { ...turtle, apply: `Turtle::new${call}` };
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

/**
 * The type of an expression at the end of `before`, without its references, as far as the forms of the course's programs
 * tell it. A field or a function is found by its name alone, since `code` is not type-checked.
 */
function typeOf(expression: string, before: string, code: string): string | undefined {
  const text = expression.trim().replace(/^(?:&\s*(?:mut\s+)?|\*)+/, '');
  if (text.endsWith(']')) {
    const start = openingIndex(text);
    const array = text.slice(0, start);
    if (array && array !== 'vec!') return elementOf(typeOf(array, before, code));
    const element = typeOf(/^(?:[^,(]|\([^)]*\))*/.exec(text.slice(start + 1, -1))![0], before, code);
    return element && `[${element}]`;
  }
  if (text.endsWith(')')) {
    const callee = text.slice(0, openingIndex(text));
    if (callee === 'Turtle::new') return 'Turtle';
    const [, owner] = /^(.*)\.(?:remove|swap_remove)$/s.exec(callee) ?? [];
    if (owner) return elementOf(typeOf(owner, before, code));
    const name = new RegExp(`${NAME}$`, 'u').exec(callee)?.[0];
    return withoutReference(new RegExp(`\\bfn\\s+${name}\\s*\\([^)]*\\)\\s*->([^{;]*)`, 'u').exec(code)?.[1]);
  }
  const [, owner, name] = new RegExp(`^(.*\\.)?(${NAME})$`, 'su').exec(text) ?? [];
  if (!name) return;
  return owner ? fieldType(name, code) : variableType(name, before, code);
}

function fieldType(name: string, code: string): string | undefined {
  for (const [, fields] of code.matchAll(/\bstruct\s[^{;]*\{([^}]*)\}/g)) {
    const type = new RegExp(`${START}${name}\\s*:([^,]*)`, 'u').exec(fields)?.[1];
    if (type) return withoutReference(type);
  }
  return;
}

/** The type that the latest binding or assignment in the function around the end of `before` gives a variable. */
function variableType(name: string, before: string, code: string): string | undefined {
  const functionStart = Math.max(0, before.search(/\bfn\s(?!.*\bfn\s)/s));
  const bodyStart = functionStart + before.slice(functionStart).indexOf('{');
  const bindings = new RegExp(
    [
      `${START}${name}\\s*(?::(?!:)[^=;,{}]*)?=(?![=>])([^;]*)`,
      `\\bfor\\s+${name}\\s+in\\s([^{]*)`,
      `\\bSome\\(\\s*${name}\\s*\\)\\s*=(?!>)([^{]*)`,
      `\\bSome\\(\\s*${name}\\s*\\)\\s*=>`,
    ].join('|'),
    'gu'
  );
  const latest = [...before.slice(bodyStart).matchAll(bindings)].at(-1);
  if (!latest) {
    const header = before.slice(functionStart, bodyStart);
    return withoutReference(new RegExp(`${START}${name}\\s*:([^,)]*)`, 'u').exec(header)?.[1]);
  }
  const earlier = before.slice(0, bodyStart + latest.index);
  const [, value, iterated, optional] = latest;
  if (value !== undefined) {
    if (value.trim() !== 'Vec::new()') return typeOf(value, earlier, code);
    const pushed = new RegExp(`${START}${name}\\.push\\(([^;]*)\\);`, 'u').exec(before.slice(bodyStart + latest.index));
    const element = pushed && typeOf(pushed[1], before.slice(0, bodyStart + latest.index + pushed.index), code);
    return element ? `[${element}]` : undefined;
  }
  if (iterated !== undefined) return elementOf(typeOf(iterated, earlier, code));
  const matched = optional ?? [...earlier.matchAll(/\bmatch\s([^{]*)\{/g)].at(-1)?.[1];
  return elementOf(matched && typeOf(matched, earlier, code));
}

/** The type inside `[T; n]`, `Vec<T>` or `Option<T>`. */
function elementOf(type: string | undefined): string | undefined {
  return withoutReference(/^(?:(?:Vec|Option)<|\[)(.*?)(?:;[^;\]]*)?[>\]]$/s.exec(type ?? '')?.[1]);
}

function withoutReference(type: string | undefined): string | undefined {
  return type?.trim().replace(/^&\s*(?:mut\s+)?/, '');
}

/** Where the bracket that closes at the end of the text opens. */
function openingIndex(text: string): number {
  let depth = 0;
  for (let index = text.length - 1; index > 0; index--) {
    if (')]'.includes(text[index])) depth++;
    else if ('(['.includes(text[index]) && --depth === 0) return index;
  }
  return 0;
}

/** The expression before the final dot: a name, a call or an element, and what it is selected from. */
function receiverOf(before: string): string {
  const end = before.length - 1;
  let start = end;
  for (;;) {
    const text = before.slice(0, start);
    if (/[)\]]$/.test(text)) start = openingIndex(text);
    else {
      const name = new RegExp(`(?:\\.|::)?${NAME}$`, 'u').exec(text)?.[0];
      if (!name) return before.slice(start, end);
      start -= name.length;
      if (!/^[.:]/.test(name)) return before.slice(start, end);
    }
  }
}

/** Whether a name at the end of `before` names a type, as in `t: &mut Turtle` but not in the `t: Turtle::new(…)` of a value. */
function isInType(before: string): boolean {
  if (/(?:->|<)\s*(?:&\s*(?:mut\s+)?)?$/.test(before)) return true;
  const [annotation] = /(?<!:):\s*(?:&\s*(?:mut\s+)?|\[)*$/.exec(before) ?? [];
  if (!annotation) return false;
  const outer = before.slice(0, -annotation.length);
  if (/\blet\s+(?:mut\s+)?\S+$/.test(outer)) return true;
  let depth = 0;
  for (let index = outer.length - 1; index >= 0; index--) {
    if (')}]'.includes(outer[index])) depth++;
    else if ('({['.includes(outer[index]) && depth-- === 0)
      return outer[index] === '(' || /\bstruct\s+\S+\s*$/.test(outer.slice(0, index));
  }
  return false;
}

// An exact name outranks the keywords it prefixes (e.g. `i` and `if`), so Enter keeps what the learner typed.
// The CodeMirror mode takes only ASCII names, so the names are read from the text rather than from its tokens.
function programNames(code: string, from: number, to: number): Completion[] {
  const names = new Set<string>();
  for (const { 0: name, index } of code.matchAll(/(?<![\p{L}_\d.])[\p{L}_][\p{L}_\d]*/gu))
    if (index + name.length < from || index > to) names.add(name);
  for (const { label } of [...keywords, turtle]) names.delete(label);
  return [...names].map((label) => ({ label, type: 'variable' }));
}
