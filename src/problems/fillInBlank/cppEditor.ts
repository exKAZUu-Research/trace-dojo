/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { cppLanguage as language } from '@codemirror/lang-cpp';
import { syntaxTree } from '@codemirror/language';

import { turtleMethodHints } from './turtleMethodHints';

const methods: Completion[] = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${result === 'boolean' ? 'bool' : result} ${label}()`,
  info,
}));
const keywords = [
  'int',
  'double',
  'bool',
  'true',
  'false',
  'const',
  'void',
  'if',
  'else',
  'while',
  'for',
  'break',
  'continue',
  'return',
  'auto',
  'struct',
  'class',
  'public',
  'private',
  'static',
  'this',
  'virtual',
  'override',
].map((label) => ({ label, type: 'keyword' }));
const turtle = snippetCompletion('Turtle ${亀};', {
  label: 'Turtle',
  detail: '亀を作る',
  type: 'class',
});

export const cppEditor = {
  extensions: [language, language.data.of({ autocomplete: complete })],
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
  if (!(before.endsWith('.') || before.endsWith('->')))
    return prefix.text || context.explicit ? { from, options: [...keywords, turtle] } : null;
  const receiver = /([\p{L}_][\p{L}_\d]*)(?:\.|->)$/u.exec(before)?.[1];
  if (!receiver || !new RegExp(`\\bTurtle\\s*[*&]?\\s*${receiver}(?![\\p{L}_\\d])`, 'u').test(before)) return null;
  const to = pos + (/^[\p{L}_\d]*/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  const suffix = /^\s*\(/.test(state.sliceDoc(to)) ? '' : '()';
  return { from, to, options: methods.map((method) => ({ ...method, apply: method.label + suffix })) };
}
