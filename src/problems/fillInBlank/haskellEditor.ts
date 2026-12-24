/* oxlint-disable unicorn/no-null -- CodeMirror expects null when there is no completion. */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { type IndentContext, indentService, indentUnit, StreamLanguage, syntaxTree } from '@codemirror/language';
import { haskell } from '@codemirror/legacy-modes/mode/haskell';
import type { EditorState } from '@codemirror/state';

import { turtleMethodHints } from './turtleMethodHints';

const INDENT = '  ';
const NAME = /^[\p{L}_][\p{L}\p{N}_']*$/u;

// The mode reads only ASCII names and reports any other letter as an error, but problems name turtles and their
// functions in Japanese; such a letter outside a string or comment starts a name. A string that is not closed yet, which
// the mode reports as an error too, stays one.
const language = StreamLanguage.define({
  ...haskell,
  token: (stream, state) => {
    const style = haskell.token(stream, state);
    if (style !== 'error' || !/^\P{ASCII}/u.test(stream.current())) return style;
    stream.eatWhile(/[\p{L}\p{N}_']/u);
    return 'variable';
  },
});
const turtleFunctions: Completion[] = turtleMethodHints.map(([label, result, info]) => ({
  label,
  type: 'function',
  detail: `${label} :: Turtle -> ${result === 'boolean' ? 'IO Bool' : 'IO ()'}`,
  info: info.replaceAll('true', 'True'),
}));
const keywords: Completion[] = [
  'do',
  'let',
  'in',
  'where',
  'if',
  'then',
  'else',
  'case',
  'of',
  'data',
  'class',
  'instance',
  'deriving',
  'import',
  'otherwise',
].map((label) => ({ label, type: 'keyword' }));
const libraryNames: Completion[] = [
  'return',
  'when',
  'unless',
  'forM_',
  'mapM_',
  'not',
  'div',
  'mod',
  'even',
  'odd',
  'length',
  'reverse',
  'zip',
  'words',
  'sum',
  'print',
  'putStrLn',
  'fromMaybe',
  'maybe',
  'newIORef',
  'readIORef',
  'writeIORef',
  'modifyIORef',
  'throwIO',
  'catch',
  'handle',
  'try',
].map((label) => ({ label, type: 'function' }));
const typeNames: Completion[] = [
  'True',
  'False',
  'Nothing',
  'Just',
  'Left',
  'Right',
  'Int',
  'Bool',
  'String',
  'Maybe',
  'Either',
  'IO',
  'IORef',
  'Turtle',
  'Show',
  'Exception',
].map((label) => ({ label, type: 'type' }));
const newTurtleAt = { label: 'newTurtleAt', detail: '亀を作る', type: 'function' };
const fixedNames = new Set(
  [...keywords, ...libraryNames, ...typeNames, ...turtleFunctions, newTurtleAt].map(({ label }) => label)
);

export const haskellEditor = {
  // The problems indent by two spaces, and a line indented otherwise may leave the block it belongs to.
  extensions: [
    language,
    language.data.of({ autocomplete: complete }),
    indentUnit.of(INDENT),
    indentService.of(indentAfter),
  ],
  hasIncompletePlaceholders: (source: string): boolean => {
    if (!source.includes('【')) return false;
    const tree = language.parser.parse(source);
    return [...source.matchAll(/【[1-9]\d*】/g)].some(
      ({ index }) => !/string|comment/i.test(tree.resolveInner(index + 1).name)
    );
  },
};

/**
 * A new line starts where the previous one does, so that it stays in the same `do` block, and one level deeper after
 * a line that opens a block or a body, such as one ending with `do` or `=`.
 */
function indentAfter(context: IndentContext, pos: number): number {
  for (let line = context.lineAt(pos, -1); ; line = context.lineAt(line.from - 1, -1)) {
    if (line.text.trim() !== '') {
      const indentation = /^ */.exec(line.text)![0].length;
      const code = line.text.replace(/--.*$/, '').trimEnd();
      return /(?:\b(?:do|of|where|then|else)|[^=]=|->)$/.test(code) ? indentation + INDENT.length : indentation;
    }
    if (line.from === 0) return 0;
  }
}

function complete(context: CompletionContext): CompletionResult | null {
  const { state, pos } = context;
  const prefix = context.matchBefore(/[\p{L}\p{N}_']*/u);
  if (!prefix || /string|comment|invalid/i.test(syntaxTree(state).resolveInner(pos, -1).name)) return null;
  if (!prefix.text && !context.explicit) return null;
  const { from } = prefix;
  const to = pos + (/^[\p{L}\p{N}_']*/u.exec(state.sliceDoc(pos))?.[0].length ?? 0);
  const startsStatement = /^\s*$/.test(state.sliceDoc(state.doc.lineAt(from).from, from));
  const construction = startsStatement ? snippetCompletion('${亀} <- newTurtleAt ${} ${}', newTurtleAt) : newTurtleAt;
  return {
    from,
    to,
    options: [
      ...keywords,
      ...libraryNames,
      ...typeNames,
      ...turtleFunctions,
      construction,
      ...programNames(state, from, to),
    ],
  };
}

// An exact name outranks the keywords it prefixes (e.g. `i` and `if`), so Enter keeps what the learner typed.
function programNames(state: EditorState, from: number, to: number): Completion[] {
  const names = new Set<string>();
  syntaxTree(state).iterate({
    enter(node) {
      if (!/^(?:variable|type)Name$/.test(node.name) || (node.to >= from && node.from <= to)) return;
      if (state.doc.lineAt(node.from).text.startsWith('import ')) return;
      const name = state.sliceDoc(node.from, node.to);
      if (NAME.test(name) && !fixedNames.has(name)) names.add(name);
    },
  });
  return [...names].map((label) => ({ label, type: 'variable' }));
}
