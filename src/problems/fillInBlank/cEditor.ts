/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { type IndentContext, indentUnit, StreamLanguage } from '@codemirror/language';
import { c } from '@codemirror/legacy-modes/mode/clike';

import { programNames } from './cProgramNames';
import { placeholderCheck } from './placeholders';
import { completionSite, turtleCreation } from './turtleEditor';
import { turtleMethodHints } from './turtleMethodHints';

// The mode's own word list would also be offered in strings and comments.
const { autocomplete: _, ...languageData } = c.languageData ?? {};
const language = StreamLanguage.define({ ...c, indent, languageData });
const keywords = [
  'int',
  'char',
  'bool',
  'void',
  'const',
  'static',
  'struct',
  'enum',
  'typedef',
  'if',
  'else',
  'while',
  'do',
  'for',
  'switch',
  'case',
  'default',
  'break',
  'continue',
  'return',
  'sizeof',
  'true',
  'false',
  'NULL',
].map((label) => ({ label, type: 'keyword' }));
/** The library functions the courses use, which the blank may hide from the names of the program. */
const libraryFunctions = ['abs', 'free', 'isdigit', 'malloc', 'strcat', 'strcmp', 'strlen'].map((label) => ({
  label,
  type: 'function',
}));
const turtle = { label: 'new_turtle', detail: '亀を作る', type: 'function' };
const turtleType = { label: 'Turtle', type: 'type' };
const fixedLabels = new Set([
  ...[...keywords, ...libraryFunctions, turtle, turtleType].map(({ label }) => label),
  ...turtleMethodHints.map(([label]) => label),
]);

export const cEditor = {
  // C has no official formatter; clang-format indents by two spaces unless told otherwise.
  extensions: [language, language.data.of({ autocomplete: complete }), indentUnit.of('  ')],
  hasIncompletePlaceholders: placeholderCheck(language),
};

/** Puts `case` at the depth of its `switch` as clang-format does, one level less than the mode's own rule. */
function indent(state: unknown, textAfter: string, context: IndentContext): number | null {
  const depthOf = (text: string): number | null => c.indent?.(state, text, context) ?? null;
  const depth = depthOf(textAfter);
  const isInSwitch = depthOf('case') !== depthOf('');
  return depth !== null && isInSwitch && !textAfter.startsWith('}') ? depth - context.unit : depth;
}

function complete(context: CompletionContext): CompletionResult | null {
  const site = completionSite(context);
  if (!site) return null;
  const { from, to, before, call } = site;
  const isMember = /(?:\.|->)\s*$/.test(before);
  if (!isMember && !site.typed && !context.explicit) return null;
  const { all, members, nearestTurtle = '亀' } = programNames(context.state.doc.toString(), from, to);
  if (isMember) return { from, to, options: completionsOf(members, 'property') };
  const functions = turtleMethodHints.map(([label, result, info]) => {
    const completion = {
      label,
      type: 'function',
      detail: `${result === 'boolean' ? 'bool' : 'void'} ${label}(Turtle *)`,
      info,
    };
    return call ? snippetCompletion(`${label}(\${${nearestTurtle}})`, completion) : completion;
  });
  const construction = turtleCreation(site, turtle, (call) => `Turtle *\${亀} = ${call};`);
  const names = completionsOf(
    all.filter((name) => !fixedLabels.has(name)),
    'variable'
  );
  return { from, to, options: [...keywords, construction, turtleType, ...functions, ...libraryFunctions, ...names] };
}

function completionsOf(names: string[], type: string): Completion[] {
  return [...new Set(names)].map((label) => ({ label, type }));
}
