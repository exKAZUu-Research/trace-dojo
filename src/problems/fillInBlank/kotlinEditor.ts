/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { indentUnit, StreamLanguage, syntaxTree } from '@codemirror/language';
import { kotlin } from '@codemirror/legacy-modes/mode/clike';
import type { EditorState } from '@codemirror/state';

import { turtleMethodHints } from './turtleMethodHints';

const language = StreamLanguage.define(kotlin);
const methods: Completion[] = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${label}(): ${result === 'boolean' ? 'Boolean' : 'Unit'}`,
  info,
}));
const keywords = [
  'val',
  'var',
  'Int',
  'Boolean',
  'String',
  'true',
  'false',
  'null',
  'fun',
  'return',
  'if',
  'else',
  'when',
  'while',
  'for',
  'in',
  'until',
  'downTo',
  'step',
  'break',
  'continue',
  'class',
  'object',
  'companion',
  'init',
  'constructor',
  'this',
  'super',
  'open',
  'override',
  'abstract',
  'interface',
  'private',
  'protected',
  'get',
  'set',
  'try',
  'catch',
  'finally',
  'throw',
].map((label) => ({ label, type: 'keyword' }));
const turtle = { label: 'Turtle', detail: '亀を作る', type: 'class' };

export const kotlinEditor = {
  // The problems indent by four spaces, as Kotlin's coding conventions do.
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
  const before = state.sliceDoc(0, from);
  const to = pos + (/^[\p{L}_\d]*/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  const call = /^\s*\(/.test(state.sliceDoc(to)) ? '' : '()';
  if (!before.endsWith('.')) {
    if (!prefix.text && !context.explicit) return null;
    const startsStatement = /^\s*$/.test(state.sliceDoc(state.doc.lineAt(from).from, from));
    const construction = startsStatement
      ? snippetCompletion(`val \${亀} = Turtle${call}`, turtle)
      : { ...turtle, apply: `Turtle${call}` };
    return { from, to, options: [...keywords, construction, ...programNames(state, from, to)] };
  }
  const receiver = /([\p{L}_][\p{L}_\d]*)\.$/u.exec(before)?.[1];
  if (!receiver || !new RegExp(`(?<![\\p{L}_\\d])${receiver}\\s*=\\s*Turtle\\s*\\(`, 'u').test(before)) return null;
  return { from, to, options: methods.map((method) => ({ ...method, apply: method.label + call })) };
}

// An exact name outranks the keywords it prefixes (e.g. `i` and `if`), so Enter keeps what the learner typed.
function programNames(state: EditorState, from: number, to: number): Completion[] {
  const names = new Set<string>();
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name.startsWith('variableName') && (node.to < from || node.from > to))
        names.add(state.sliceDoc(node.from, node.to));
    },
  });
  for (const { label } of [...keywords, turtle, ...methods]) names.delete(label);
  return [...names].filter((name) => /^[\p{L}_][\p{L}_\d]*$/u.test(name)).map((label) => ({ label, type: 'variable' }));
}
