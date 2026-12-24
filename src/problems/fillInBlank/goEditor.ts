/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { indentUnit, StreamLanguage } from '@codemirror/language';
import { go } from '@codemirror/legacy-modes/mode/go';

import { goCompletionSite } from './goProgram';
import { completingEditor, completionSite, turtleCreation } from './turtleEditor';
import { turtleMethodHints } from './turtleMethodHints';

const language = StreamLanguage.define(go);
const methods = turtleMethodHints.map(([label, result, info]) => ({
  label,
  hasResult: result === 'boolean',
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
  'make',
  'panic',
  'recover',
].map((label) => ({ label, type: 'keyword' }));
/** The functions of the standard packages that the courses use. */
const packageFunctions = new Map([
  ['strings', ['Count', 'Fields', 'Repeat', 'Split']],
  ['strconv', ['Atoi', 'Itoa']],
  ['errors', ['New', 'Is', 'As']],
  ['fmt', ['Errorf']],
]);
const turtle = { label: 'NewTurtle', detail: '亀を作る', type: 'function' };
const turtleType = { label: 'Turtle', type: 'type' };
const fixedLabels = new Set([...keywords, turtle, turtleType].map(({ label }) => label));

const editor = completingEditor(language, complete);
export const goEditor = {
  ...editor,
  // The first unit wins, and gofmt indents with tabs.
  extensions: [indentUnit.of('\t'), editor.extensions],
};

function complete(context: CompletionContext): CompletionResult | null {
  const site = completionSite(context);
  if (!site) return null;
  const { from, to, call } = site;
  const { receiver, isValue, members, names } = goCompletionSite(context.state.sliceDoc(), from, to);
  if (receiver) {
    if (receiver.type === 'Turtle') {
      // A method without a result is a value only when it is not called, as in `act(1, t.前に進む)`.
      const options = methods.map(({ hasResult, ...method }) => ({
        ...method,
        apply: method.label + (isValue && !hasResult ? '' : call),
      }));
      return { from, to, options };
    }
    const functions = receiver.type ? undefined : packageFunctions.get(receiver.text);
    const options = completionsOf(functions ?? members, functions ? 'function' : 'property');
    return options.length > 0 ? { from, to, options } : null;
  }
  if (/(?<!\.\.)\.$/.test(site.before) || (!site.typed && !context.explicit)) return null;
  const construction = turtleCreation(site, turtle, (creation) => `\${亀} := ${creation}`);
  const programNames = completionsOf(
    names.filter((name) => !fixedLabels.has(name)),
    'variable'
  );
  return { from, to, options: [...keywords, construction, turtleType, ...programNames] };
}

function completionsOf(labels: string[], type: string): Completion[] {
  return labels.map((label) => ({ label, type }));
}
