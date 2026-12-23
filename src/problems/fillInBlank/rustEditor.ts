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
    if (!isTurtle(before, code)) return null;
    return { from, to, options: methods.map((method) => ({ ...method, apply: method.label + call })) };
  }
  if (!prefix.text && !context.explicit) return null;
  const startsStatement = /^\s*$/.test(state.sliceDoc(state.doc.lineAt(from).from, from));
  const construction =
    startsStatement && call
      ? snippetCompletion('let mut ${t} = Turtle::new(${});', turtle)
      : { ...turtle, apply: state.sliceDoc(to).startsWith('::') ? 'Turtle' : `Turtle::new${call}` };
  return { from, to, options: [...keywords, construction, ...programNames(code, from, to)] };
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
 * Whether `before` ends in a turtle and a dot: a name whose latest binding in its function makes it a turtle, or a
 * field that a struct declares as one. Turtles bound by a pattern or reached by an index are not followed.
 */
function isTurtle(before: string, code: string): boolean {
  const [, selected, receiver] = /(\.)?([\p{L}_][\p{L}_\d]*)\.$/u.exec(before) ?? [];
  if (!receiver) return false;
  if (selected) return new RegExp(String.raw`(?<![\p{L}_\d])${receiver}\s*:\s*Turtle\s*[,}]`, 'u').test(code);
  const bindings = new RegExp(
    String.raw`(?<![\p{L}_\d.])${receiver}\s*(?:=(?![=>])\s*([^;]*)|:(?!:)\s*((?:&\s*(?:mut\s+)?)?[\p{L}_][\p{L}_\d]*(?!\s*::|[\p{L}_\d])))|(?<![\p{L}_\d])for\s+${receiver}\s+in\b`,
    'gu'
  );
  const functionStart = Math.max(0, ...[...before.matchAll(/(?<![\p{L}_\d])fn\s/gu)].map(({ index }) => index));
  const latest = [...before.slice(functionStart).matchAll(bindings)].at(-1);
  const [, value, type] = latest ?? [];
  return value?.startsWith('Turtle::new') === true || (type !== undefined && /^(?:&\s*(?:mut\s+)?)?Turtle$/.test(type));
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
