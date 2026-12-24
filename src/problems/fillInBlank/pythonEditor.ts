/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import { type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { pythonLanguage as language } from '@codemirror/lang-python';
import { indentUnit, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';

import { completionSite, hasIncompletePlaceholdersIn, turtleCreation } from './turtleEditor';
import { turtleMethodHints } from './turtleMethodHints';

const methods: Completion[] = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'method',
  detail: `${label}() -> ${result === 'boolean' ? 'bool' : 'None'}`,
  info: info.replaceAll('true', 'True'),
}));
const keywords = [
  'True',
  'False',
  'None',
  'and',
  'or',
  'not',
  'if',
  'elif',
  'else',
  'while',
  'for',
  'in',
  'range',
  'break',
  'continue',
  'def',
  'return',
  'class',
  'self',
  'match',
  'case',
  'try',
  'except',
  'raise',
].map((label) => ({ label, type: 'keyword' }));
const turtle = { label: 'Turtle', detail: '亀を作る', type: 'class' };

export const pythonEditor = {
  // A line indented otherwise than by the problems' four spaces does not run.
  extensions: [language, language.data.of({ autocomplete: complete }), indentUnit.of('    ')],
  hasIncompletePlaceholders: (source: string): boolean => hasIncompletePlaceholdersIn(language, source),
};

function complete(context: CompletionContext): CompletionResult | null {
  const site = completionSite(context);
  if (!site) return null;
  const { state } = context;
  const { from, to, before, call } = site;
  if (!before.endsWith('.')) {
    if (!site.typed && !context.explicit) return null;
    const construction = turtleCreation(site, turtle, '${亀} = #');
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
      if (node.name === 'VariableName' && (node.to < from || node.from > to))
        names.add(state.sliceDoc(node.from, node.to));
    },
  });
  for (const { label } of [...keywords, turtle]) names.delete(label);
  return [...names].map((label) => ({ label, type: 'variable' }));
}
