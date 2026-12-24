/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { type IndentContext, indentService, indentUnit, StreamLanguage, syntaxTree } from '@codemirror/language';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { countColumn, type EditorState } from '@codemirror/state';

import { placeholderCheck } from './placeholders';
import { turtleMethodHints } from './turtleMethodHints';

const INDENT = 2;
const language = StreamLanguage.define({
  ...shell,
  // The mode's own list completes commands such as `awk` and `wget`, which no problem uses.
  languageData: {
    closeBrackets: { brackets: ['(', '[', '{', '"', "'"] },
    commentTokens: { line: '#' },
    indentOnInput: /^\s*(?:fi|done|else|elif|esac|\}|\))$/,
  },
});
const turtleCommands = [
  ...turtleMethodHints.map(([label, result, info]) => ({
    label,
    type: 'function',
    detail: result === 'boolean' ? '条件に書ける' : '亀を動かす',
    info: info.replaceAll('true', '真'),
  })),
  { label: 'remove', type: 'function', detail: '亀を片付ける', info: '亀を盤面から取り除く' },
];
const construction = { label: 'turtle_new', detail: '亀を作る', type: 'function' };
const keywords = [
  'if',
  'then',
  'elif',
  'else',
  'fi',
  'while',
  'for',
  'in',
  'do',
  'done',
  'break',
  'continue',
  'case',
  'esac',
  'local',
  'readonly',
  'declare',
  'return',
  'exit',
  'echo',
  'true',
].map((label) => ({ label, type: 'keyword' }));

export const bashEditor = {
  extensions: [
    language,
    language.data.of({ autocomplete: complete }),
    indentUnit.of(' '.repeat(INDENT)),
    indentService.of(indentation),
  ],
  // A blank such as `"$【1】"` often lies in a string, so only a comment may keep the marks.
  hasIncompletePlaceholders: placeholderCheck(language, /comment/),
};

function complete(context: CompletionContext): CompletionResult | null {
  const { state, pos } = context;
  const prefix = context.matchBefore(/[\p{L}\d_]*/u);
  if (!prefix) return null;
  const { from } = prefix;
  const line = state.doc.lineAt(from);
  const before = state.sliceDoc(line.from, from);
  const to = pos + (/^[\p{L}_\d]*/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  const names = programNames(state, from, to);
  const token = syntaxTree(state).resolveInner(pos, -1).name;
  if (token === 'comment') return null;
  if (/\$\{?#?$/.test(before)) return { from, to, options: names.variables };
  // A turtle stored in an array is named in quotes, as in `turtle_new 'robot[t]' 1 2`.
  if (/\bturtle_new[ \t]+['"](?:\w+\[)?$/.test(before))
    return { from, to, options: [...names.variables, ...names.keys] };
  if (token === 'string' || (!prefix.text && !context.explicit)) return null;
  const startsCommand = /(?:^|[;&|!(]|\b(?:if|elif|while|then|else|do))\s*$/.test(before);
  const hasArguments = /^[ \t]*[^\s;)]/.test(state.sliceDoc(to, line.to));
  const commands = startsCommand
    ? [
        ...turtleCommands.map((command) =>
          hasArguments ? command : snippetCompletion(`${command.label} "$\${t}"`, command)
        ),
        hasArguments ? construction : snippetCompletion('turtle_new ${t} ${x} ${y}', construction),
      ]
    : [];
  return { from, to, options: [...keywords, ...commands, ...names.functions, ...names.variables, ...names.keys] };
}

// An exact name outranks the keywords it prefixes (e.g. `i` and `if`), so Enter keeps what the learner typed.
function programNames(
  state: EditorState,
  from: number,
  to: number
): Record<'functions' | 'variables' | 'keys', Completion[]> {
  const source = `${state.sliceDoc(0, from)} ${state.sliceDoc(to)}`;
  // Arithmetic reads a name without `$`, as in `$(( base * 2 ))`, but `$(size)` in it runs a command.
  const arithmetic = [...source.replaceAll(/\$\((?!\()[^()]*\)/g, ' ').matchAll(/\(\((.*?)\)\)/g)]
    .map(([, expression]) => expression)
    .join('\n');
  const variables = toCompletions(
    'variable',
    source.matchAll(/(?<![\w$])([A-Za-z_]\w*)(?:\[[^\]\n]*\])?[ \t]*(?:[-+*/%]?=(?!=)|\+\+|--)/g),
    source.matchAll(/\b(?:for|turtle_new|local|readonly|declare(?:[ \t]+-\w+)?)[ \t]+['"]?([A-Za-z_]\w*)/g),
    source.matchAll(/\$(?:\{[#!]?)?([A-Za-z_]\w*)/g),
    // A name after `[` may be the key of an associative array.
    arithmetic.matchAll(/(?<![\w$[])([A-Za-z_]\w*)/g)
  );
  return {
    functions: toCompletions('function', source.matchAll(/^[ \t]*([\p{L}_][\p{L}\d_]*)[ \t]*\(\)/gmu)),
    variables,
    // The keys of associative arrays, such as `speed` in `robot[speed]`, but not a variable index as in `steps[i]`.
    keys: toCompletions('property', source.matchAll(/\[([A-Za-z_]\w*)\]/g)).filter(
      ({ label }) => !variables.some((variable) => variable.label === label)
    ),
  };
}

function toCompletions(type: string, ...matches: Iterable<RegExpExecArray>[]): Completion[] {
  const labels = matches.flatMap((match) => [...match].map(([, label]) => label!));
  return [...new Set(labels)].map((label) => ({ label, type }));
}

/** Indents a line from the one above it, as `if`, `do`, `{` and a `case` pattern open a block and `;;` ends one. */
function indentation(context: IndentContext, pos: number): number | null {
  const { state } = context;
  const current = context.lineAt(pos, 1);
  const above = context.lineAt(pos, -1);
  let previous = above.from === current.from ? '' : above.text;
  for (let number = state.doc.lineAt(above.from).number - 1; !previous.trim() && number > 0; number--)
    previous = state.doc.line(number).text;
  const code = previous.replace(/(?:^|\s)#.*$/, '').trim();
  let level = 0;
  if (/(?:(?:^|[\s;])(?:then|do|else|in)|[{(])$/.test(code) || /^[^()]+\)$/.test(code)) level++;
  else if (code.endsWith(';;') && !/^[^()]*\)/.test(code)) level--;
  if (/^(?:(?:fi|done|else|elif|esac)\b|[})])/.test(current.text.trim())) level--;
  return Math.max(0, countColumn(/^\s*/.exec(previous)![0], state.tabSize) + level * INDENT);
}
