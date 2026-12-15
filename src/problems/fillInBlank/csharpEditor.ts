/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { StreamLanguage, syntaxTree } from '@codemirror/language';
import { csharp } from '@codemirror/legacy-modes/mode/clike';

import { turtleMethodHints } from './turtleMethodHints';

const language = StreamLanguage.define(csharp);
const methods: Completion[] = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${result === 'boolean' ? 'bool' : result} ${label}()`,
  info,
}));
const keywords = [
  'int',
  'double',
  'string',
  'bool',
  'true',
  'false',
  'const',
  'void',
  'new',
  'if',
  'else',
  'while',
  'for',
  'foreach',
  'in',
  'break',
  'continue',
  'return',
  'struct',
  'class',
  'public',
  'private',
  'static',
  'this',
  'get',
  'set',
  'virtual',
  'override',
  'abstract',
  'base',
  'interface',
  'delegate',
].map((label) => ({ label, type: 'keyword' }));
const turtle = snippetCompletion('Turtle ${亀} = new Turtle();', {
  label: 'Turtle',
  detail: '亀を作る',
  type: 'class',
});

export const csharpEditor = {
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
  if (!before.endsWith('.')) return prefix.text || context.explicit ? { from, options: [...keywords, turtle] } : null;
  const receiver = /([\p{L}_][\p{L}_\d]*)\.$/u.exec(before)?.[1];
  if (!receiver || !new RegExp(`\\bTurtle\\s+${receiver}\\s*=`).test(before)) return null;
  const to = pos + (/^[\p{L}_\d]*/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  const suffix = /^\s*\(/.test(state.sliceDoc(to)) ? '' : '()';
  return { from, to, options: methods.map((method) => ({ ...method, apply: method.label + suffix })) };
}
