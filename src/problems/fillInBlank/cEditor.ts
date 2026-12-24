/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { type IndentContext, indentUnit, StreamLanguage, syntaxTree } from '@codemirror/language';
import { c } from '@codemirror/legacy-modes/mode/clike';
import type { EditorState } from '@codemirror/state';

import { completionSite, hasIncompletePlaceholdersIn, turtleCreation } from './turtleEditor';
import { turtleMethodHints } from './turtleMethodHints';

const language = StreamLanguage.define({ ...c, indent });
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
const turtle = { label: 'new_turtle', detail: '亀を作る', type: 'function' };
const turtleType = { label: 'Turtle', type: 'type' };
const fixedLabels = [...keywords, turtle, turtleType, ...turtleMethodHints.map(([label]) => ({ label }))].map(
  ({ label }) => label
);
const word = String.raw`[\p{L}_][\p{L}_\d]*`;
/** The name a declarator ends with, before the lengths of an array. */
const memberName = new RegExp(String.raw`(${word})\s*(?:\[[^\]]*\]\s*)*$`, 'u');

export const cEditor = {
  // C has no official formatter; clang-format indents by two spaces unless told otherwise.
  extensions: [language, language.data.of({ autocomplete: complete }), indentUnit.of('  ')],
  hasIncompletePlaceholders: (source: string): boolean => hasIncompletePlaceholdersIn(language, source),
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
  if (/(?:\.|->)\s*$/.test(before)) return { from, to, options: memberNames(context.state) };
  if (!site.typed && !context.explicit) return null;
  const receiver = lastTurtle(before);
  const functions = turtleMethodHints.map(([label, result, info]) => {
    const completion = {
      label,
      type: 'function',
      detail: `${result === 'boolean' ? 'bool' : 'void'} ${label}(Turtle *)`,
      info,
    };
    return call ? snippetCompletion(`${label}(\${${receiver}})`, completion) : completion;
  });
  const construction = turtleCreation(site, turtle, 'Turtle *${亀} = #;');
  return {
    from,
    to,
    options: [...keywords, construction, turtleType, ...functions, ...programNames(context.state, from, to)],
  };
}

/** The turtle declared last before the cursor, which the learner most likely moves next. */
function lastTurtle(before: string): string {
  return [...before.matchAll(new RegExp(String.raw`(?<![\p{L}_\d])Turtle\s*\*\s*(${word})`, 'gu'))].at(-1)?.[1] ?? '亀';
}

/** The members of every struct in the program, whose types the editor does not follow. */
function memberNames(state: EditorState): Completion[] {
  const code = state.doc.toString().replaceAll(/\/\/.*|\/\*[\s\S]*?\*\//g, '');
  const declarations = [...code.matchAll(/\bstruct\b[^;{}()]*\{([^{}]*)\}/g)].flatMap(([, body]) => body.split(';'));
  const names = declarations.flatMap((declaration) => {
    const functionPointer = new RegExp(String.raw`\(\s*\*\s*(${word})\s*\)\s*\(`, 'u').exec(declaration);
    if (functionPointer) return functionPointer[1];
    return declaration.split(',').flatMap((part) => memberName.exec(part)?.[1] ?? []);
  });
  return [...new Set(names)].map((label) => ({ label, type: 'property' }));
}

/** The names in the program besides the word being typed. */
function programNames(state: EditorState, from: number, to: number): Completion[] {
  const names = new Set<string>();
  const tree = syntaxTree(state);
  for (const { 0: name, index } of state.doc.toString().matchAll(new RegExp(word, 'gu'))) {
    if (index <= to && index + name.length >= from) continue;
    if (!/string|comment|meta/i.test(tree.resolveInner(index, 1).name)) names.add(name);
  }
  for (const label of fixedLabels) names.delete(label);
  return [...names].map((label) => ({ label, type: 'variable' }));
}
