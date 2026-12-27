import type { Node } from '@willbooster/web-tree-sitter';

import { CompileError, diagnosticIndex, type SourceDiagnostic, sourceDiagnostic } from '../interpreter/diagnostics';
import { isHostStackOverflow } from '../interpreter/limits';
import { type TraceAnnotation, traceAnnotationsIn, type TraceOptions } from '../interpreter/traceAnnotations';
import { collectSyntaxErrors, commentTokens, loadParser, parseSource } from '../interpreter/treeSitter';
import { STARRED_TARGET_ERROR } from './assignmentExpressions';
import type { Module } from './ast';
import { findBlockNestingError } from './blockNesting';
import { firstGrammarError } from './grammarSyntax';
import { codeThrough, findFirstSyntaxError } from './headerColons';
import { deepNestingError } from './hostStack';
import { findIndentationError, type LogicalLine, logicalLines } from './indentation';
import { leadingFutureFeatures, ProgramConverter } from './programConverter';
import {
  hasClosedBrackets,
  INEQUALITY_ERROR,
  leafTokens,
  type Python2Candidate,
  python2Candidates,
  repairedSource,
} from './python2Syntax';
import { currentRuntime, runningProgram } from './runtimeContext';
import { SyntaxStorage } from './syntaxStorage';

const parser = await loadParser('@willbooster/tree-sitter-python/tree-sitter-python.wasm');

/** The characters to parse in search of a construct that causes an error, each attempt parsing all code up to one. */
const REPAIR_BUDGET = 2_000_000;

const FLUFL_ERROR = 'from __future__ import barry_as_FLUFL は、この採点環境では使えません。';

const STATEMENT_LISTS = new Set(['module', 'block']);
const MISSING_TOKEN_NAMES: Record<string, string> = {
  identifier: '名前',
  _indent: '字下げ（インデント）',
  _dedent: '字下げ（インデント）の終わり',
  _newline: '改行',
  string_end: '文字列の終わりの引用符',
};

/**
 * Parses a module, throwing a `CompileError` for the errors CPython reports before running and for unsupported syntax.
 *
 * @param trace Makes the statements that record steps report their rows, for a model program.
 * @param library Parses a standard library module written in Python, whose imports this grader checks when they run.
 */
export function parsePython(source: string, trace?: TraceOptions, library = false): Module {
  return parseModule(source, trace, { library, namesInLocals: false });
}

/** Parses code that `exec`, `eval`, or `compile` runs, which starts with the `__future__` features it inherits. */
export function parseDynamicCode(
  source: string,
  futureFeatures: readonly string[] = [],
  allowsTopLevelAwait = false,
  optimize = 0
): Module {
  return parseModule(source, undefined, {
    library: false,
    namesInLocals: true,
    futureFeatures,
    allowsTopLevelAwait,
    optimize,
  });
}

function parseModule(
  original: string,
  trace: TraceOptions | undefined,
  {
    library,
    namesInLocals,
    futureFeatures = [],
    allowsTopLevelAwait = false,
    optimize = 0,
  }: {
    library: boolean;
    namesInLocals: boolean;
    futureFeatures?: readonly string[];
    allowsTopLevelAwait?: boolean;
    optimize?: number;
  }
): Module {
  const source = library ? original : normalizeIdentifiers(original.replaceAll(/\r\n?/g, '\n'));
  const scanned = library ? { lines: [] } : logicalLines(source);
  if (!library) checkPythonIndentation(source, futureFeatures, scanned);
  const prefixErrors = (text: string): SourceDiagnostic[] => syntaxErrorsOf(text, futureFeatures);
  try {
    return parseSourceModule(source, trace, { library, namesInLocals, futureFeatures, allowsTopLevelAwait, optimize });
  } catch (error) {
    if (!library && error instanceof CompileError) {
      const first = findFirstSyntaxError(source, scanned.lines, prefixErrors);
      if (first) throw new CompileError(first);
    }
    // CPython parses up to thousands of nested levels, which converting and checking here recurse through.
    if (!isHostStackOverflow(error)) throw error;
    const row = withPythonTree(source, (root) => deepestNode(root).row);
    throw new CompileError([{ row, message: deepNestingError().message }]);
  }
}

export class PythonIndentationError extends CompileError {}

export function checkPythonIndentation(
  source: string,
  futureFeatures: readonly string[],
  scanned = logicalLines(source)
): void {
  const indentationError = findIndentationError(source, scanned.lines, scanned.lexicalError);
  if (!indentationError) return;
  const first = findFirstSyntaxError(
    source,
    scanned.lines,
    (text) => syntaxErrorsOf(text, futureFeatures),
    indentationError
  );
  if (first) throw new CompileError(first);
  const ErrorClass = indentationError.kind === 'IndentationError' ? PythonIndentationError : CompileError;
  throw new ErrorClass([indentationError.diagnostic]);
}

// code-gauge-allow functionCognitiveComplexity -- Keep grammar and nesting checks in diagnostic order around conversion.
function parseSourceModule(
  source: string,
  trace: TraceOptions | undefined,
  options: {
    library: boolean;
    namesInLocals: boolean;
    futureFeatures: readonly string[];
    allowsTopLevelAwait: boolean;
    optimize: number;
  }
): Module {
  const { library, namesInLocals, futureFeatures, allowsTopLevelAwait, optimize } = options;
  return parseSource(
    parser,
    source,
    MISSING_TOKEN_NAMES,
    (root) => {
      const error = library ? undefined : firstGrammarError(root);
      if (error) throw new CompileError([error]);
      const converter = new ProgramConverter(
        source,
        trace,
        namesInLocals,
        library,
        futureFeatures,
        allowsTopLevelAwait,
        optimize
      );
      if (namesInLocals && runningProgram()) converter.syntaxStorage = new SyntaxStorage(currentRuntime());
      const module = converter.convert(root);
      const nestingError = library ? undefined : findBlockNestingError(root);
      if (nestingError) throw new CompileError([nestingError]);
      // The standard library's sources, which are known to nest little, skip the walks that measure the nesting.
      const parsed = library ? { ...module, source } : { ...module, source, nestingDepth: deepestNode(root).depth };
      return converter.syntaxStorage?.account(parsed, true) ?? parsed;
    },
    // Past the deepest nesting CPython's parser and compiler accept, which a long chain such as `a.b.c...` reaches,
    // converting would only take long before the host's stack ran out.
    {
      locateErrors: (root, visible) => {
        const joined = joinedStatement(root);
        const errors = withJoinedStatement(joined, visible);
        return errors.length === 0 ? errors : earlierGrammarError(root, source, errors, joined, futureFeatures);
      },
      maxNestingDepth: library ? Number.POSITIVE_INFINITY : 24_000,
      tooDeepMessage: deepNestingError().message,
    }
  );
}

/** The depth of the deepest node of a syntax tree, and its row. */
function deepestNode(root: Node): { depth: number; row: number } {
  const cursor = root.walk();
  let deepest = { depth: 0, row: 0 };
  // The cursor's own `currentDepth` takes time in proportion to the depth, which deep nesting makes quadratic.
  let depth = 0;
  try {
    for (;;) {
      if (depth > deepest.depth) deepest = { depth, row: cursor.startPosition.row };
      if (cursor.gotoFirstChild()) {
        depth++;
        continue;
      }
      while (!cursor.gotoNextSibling()) {
        if (!cursor.gotoParent()) return deepest;
        depth--;
      }
    }
  } finally {
    cursor.delete();
  }
}

const KEYWORDS = new Set([
  'False',
  'None',
  'True',
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'try',
  'while',
  'with',
  'yield',
]);

/**
 * The source with each identifier in NFKC form, as CPython's tokenizer reads names (PEP 3131), so that `ｘ` and `x`
 * name one variable, attribute, or keyword argument. A name that normalizes to a keyword stays as written, since the
 * tokenizer recognizes keywords before normalizing. Identifiers lie within one line, so rows keep their meaning.
 */
function normalizeIdentifiers(source: string): string {
  // oxlint-disable-next-line eslint/no-control-regex -- Only text outside ASCII can change under NFKC.
  if (!/[^\u0000-\u007F]/.test(source)) return source;
  const tree = parser.parse(source);
  if (!tree) throw new Error('The Python parser returned no tree');
  try {
    let result = '';
    let copied = 0;
    for (const node of tree.rootNode.descendantsOfType('identifier')) {
      const normalized = node.text.normalize('NFKC');
      if (normalized === node.text || KEYWORDS.has(normalized)) continue;
      result += source.slice(copied, node.startIndex) + normalized;
      copied = node.endIndex;
    }
    return result + source.slice(copied);
  } finally {
    tree.delete();
  }
}

function syntaxErrorsOf(text: string, futureFeatures: readonly string[]): SourceDiagnostic[] {
  return withPythonTree(text, (root) => {
    const joined = joinedStatement(root);
    const visible = collectSyntaxErrors(root, MISSING_TOKEN_NAMES, true);
    const errors = withJoinedStatement(joined, visible);
    return earlierGrammarError(root, text, errors, joined, futureFeatures);
  });
}

/** Adds the error of a line break missing between statements, which only the flag of the node around them shows. */
function withJoinedStatement(joined: Node | undefined, errors: SourceDiagnostic[]): SourceDiagnostic[] {
  const firstIndex = errors.length > 0 ? (diagnosticIndex(errors[0]) ?? 0) : Number.POSITIVE_INFINITY;
  if (!joined || firstIndex <= joined.startIndex) return errors;
  return [sourceDiagnostic(joined.startPosition.row, joined.startIndex, '書き方に誤りがあります。'), ...errors];
}

/** The first statement that follows another one on its line without a `;`, which recovery separates by a hidden token. */
function joinedStatement(root: Node): Node | undefined {
  let node: Node | undefined = root;
  while (node?.hasError) {
    const joined = STATEMENT_LISTS.has(node.type) ? joinedChild(node) : undefined;
    if (joined) return joined;
    node = node.children.find((child) => child.hasError);
  }
  return undefined;
}

function joinedChild(list: Node): Node | undefined {
  let previous: Node | undefined;
  let lineEnd: number | undefined;
  for (const child of list.children) {
    if (child.type === 'comment') continue;
    const isOnSameLine = lineEnd === child.startPosition.row;
    if (child.type === 'line_continuation') {
      if (isOnSameLine) lineEnd = child.endPosition.row;
      continue;
    }
    if (child.isNamed && previous?.isNamed && isOnSameLine) return child;
    if (child.hasError) return undefined;
    previous = child;
    lineEnd = child.endPosition.row;
  }
  return undefined;
}

function earlierGrammarError(
  root: Node,
  source: string,
  errors: SourceDiagnostic[],
  joined: Node | undefined,
  futureFeatures: readonly string[]
): SourceDiagnostic[] {
  if (errors.length === 0) return withGrammarError(root, errors);
  const recovery = joined ?? firstVisibleError(root);
  const { lines } = logicalLines(source);
  if (recovery) {
    const cause = python2Cause(root, source, recovery.startIndex, futureFeatures, lines);
    if (cause) return cause;
  }
  const specific =
    (recovery && recoveredSyntaxError(root, recovery, lines)) ?? firstFailingLine(root, source, lines, errors[0]);
  return withGrammarError(root, specific ? [specific] : errors);
}

function firstFailingLine(
  root: Node,
  source: string,
  lines: LogicalLine[],
  first: SourceDiagnostic
): SourceDiagnostic | undefined {
  // Recovery can absorb an enclosing function or turn following lines into unrelated statements. Complete
  // each prefix to distinguish the first failing line from an unfinished block.
  let { startRow, budget } = acceptedPrefix(root, source, lines);
  for (const line of lines) {
    if (line.endRow < startRow) continue;
    if (line.end > budget) return undefined;
    const prefix = codeThrough(source, lines, line, line.end);
    budget -= prefix.length;
    if (budget < 0) return undefined;
    if (!withPythonTree(prefix, (tree) => tree.hasError)) continue;
    if (line.row <= first.row && first.row <= line.endRow) return first;
    return sourceDiagnostic(line.row, line.start, '書き方に誤りがあります。');
  }
}

function acceptedPrefix(root: Node, source: string, lines: LogicalLine[]): { startRow: number; budget: number } {
  // Even the root can be an ERROR. Skip preceding statements only if they parse independently.
  const start = root.children.find((child) => child.hasError || child.isMissing)?.startIndex ?? 0;
  const line = lines.findLast((candidate) => candidate.start <= start && candidate.indent.column === 0);
  if (!line || line.offset === 0 || line.offset > REPAIR_BUDGET) return { startRow: 0, budget: REPAIR_BUDGET };
  const invalid = withPythonTree(source.slice(0, line.offset), (prefix) => prefix.hasError);
  return { startRow: invalid ? 0 : line.row, budget: REPAIR_BUDGET - line.offset };
}

function recoveredSyntaxError(root: Node, error: Node, lines: LogicalLine[]): SourceDiagnostic | undefined {
  const parent = error.parent;
  if (!parent) return undefined;
  if (
    error.isMissing &&
    error.type === ',' &&
    parent.type === 'expression_list' &&
    parent.parent?.childForFieldName('left')?.id === parent.id
  ) {
    const target = parent.firstNamedChild;
    if (target?.type === 'list_splat' && parent.namedChildCount === 1)
      return sourceDiagnostic(target.startPosition.row, target.startIndex, STARRED_TARGET_ERROR);
  }
  const line = lines.findLast(({ start }) => start <= error.startIndex);
  const unnamed = line && invalidTypeParameter(root, error, line);
  if (unnamed)
    return sourceDiagnostic(unnamed.startPosition.row, unnamed.startIndex, '型引数には、名前を書いてください。');
}

function invalidTypeParameter(root: Node, error: Node, line: LogicalLine): Node | undefined {
  // Recovery may split the header across statements or insert a closing bracket before a call.
  const tokens = leafTokens(root, line.start, line.end);
  const start = tokens[0]?.type === 'async' ? 1 : 0;
  if (
    !['def', 'class'].includes(tokens[start]?.type) ||
    tokens[start + 1]?.type !== 'identifier' ||
    tokens[start + 2]?.type !== '['
  )
    return undefined;
  return firstUnnamedEntry(tokens, start + 3, error.startIndex);
}

function firstUnnamedEntry(tokens: Node[], first: number, errorIndex: number): Node | undefined {
  let entry = first;
  let depth = 0;
  let unnamed: Node | undefined;
  for (let i = entry; i < tokens.length; i++) {
    const token = tokens[i];
    if (depth === 0 && (token.type === ',' || token.type === ']')) {
      unnamed ??= unnamedParameter(tokens.slice(entry, i));
      if (token.type === ']') return errorIndex <= token.startIndex ? unnamed : undefined;
      entry = i + 1;
    } else if (['(', '[', '{'].includes(token.type)) depth++;
    else if ([')', ']', '}'].includes(token.type)) depth--;
  }
  return undefined;
}

function unnamedParameter(entry: Node[]): Node | undefined {
  if (entry.length === 0) return undefined;
  const name = ['*', '**'].includes(entry[0].type) ? 1 : 0;
  const next = entry[name + 1];
  if (entry[name]?.type === 'identifier' && (!next || next.type === ':' || next.type === '=')) return undefined;
  return entry[0];
}

/** The error of the Python 2 construct, or keyword used as a name, that causes the first error of a program. */
function python2Cause(
  root: Node,
  source: string,
  errorIndex: number,
  futureFeatures: readonly string[],
  lines: LogicalLine[]
): SourceDiagnostic[] | undefined {
  // What recovery inserts can be after the comment that ends a line.
  const lineAt = (index: number): LogicalLine | undefined => lines.findLast(({ start }) => start <= index);
  const errorLine = lineAt(errorIndex);
  // An unclosed bracket makes the rest of the program its line, and is reported in place of any error in there.
  if (!errorLine || !hasClosedBrackets(root, errorLine)) return undefined;
  const node = statementAt(root, errorIndex);
  // Recovery can split a line into several nodes.
  const start = Math.min(node.startIndex, errorLine.start);
  const end = Math.max(node.endIndex, lineAt(node.endIndex)?.end ?? 0);
  const candidates = python2Candidates(root, start, end, new Set(lines.map((line) => line.start)));
  // Code after the statement can make recovery blame all the code around it, so only the code up to there is judged.
  const statementOf = ({ token, separatorIndex }: Python2Candidate): string => {
    const line = lineAt(token.startIndex) ?? errorLine;
    return codeThrough(source, lines, line, Math.min(separatorIndex ?? line.end, line.end));
  };
  let budget = REPAIR_BUDGET;
  for (const repairs of repairAttempts(candidates)) {
    const statement = statementOf(repairs[0]);
    budget -= 2 * statement.length;
    if (budget < 0) return undefined;
    const cause = repairError(statement, repairs, futureFeatures);
    if (cause) return cause;
  }
  return undefined;
}

/** The candidates to repair together in each attempt, whose first one is at fault when that clears the error. */
function* repairAttempts(candidates: readonly Python2Candidate[]): Generator<readonly Python2Candidate[]> {
  for (const candidate of candidates) yield [candidate];
  // Several constructs of a statement can clear its error only together. The last one from which that works is the
  // first one at fault.
  for (let index = candidates.length - 2; index >= 0; index--) yield candidates.slice(index);
}

function repairError(
  statement: string,
  repairs: readonly Python2Candidate[],
  futureFeatures: readonly string[]
): SourceDiagnostic[] | undefined {
  const repaired = repairedSource(statement, repairs);
  return withPythonTree(repaired, (repairedRoot) =>
    firstErrorIndex(repairedRoot) === undefined && withPythonTree(statement, firstErrorIndex) !== undefined
      ? python2Error(repairs[0], repaired, repairedRoot, futureFeatures)
      : undefined
  );
}

/** The statement, or error node, around an index. */
function statementAt(root: Node, index: number): Node {
  let statement = root.descendantForIndex(index) ?? root;
  // From the root, as finding a node's parent takes time in proportion to its depth.
  for (let node: Node | undefined = root; node;) {
    const child: Node | undefined = node.children.find(
      ({ startIndex, endIndex }) => startIndex <= index && index < endIndex
    );
    if (child && (node.type === 'module' || node.type === 'block')) statement = child;
    node = child;
  }
  return statement;
}

/** The error of a construct whose repair gave `repairedRoot`, or an earlier one that is not in the tree. */
function python2Error(
  { token, message, isInPlace }: Python2Candidate,
  repaired: string,
  repairedRoot: Node,
  futureFeatures: readonly string[]
): SourceDiagnostic[] | undefined {
  const index = token.startIndex + repaired.slice(token.startIndex).search(/\S/);
  const node = repairedRoot.descendantForIndex(index);
  if (isInPlace && !(node && isInPlace(node))) return undefined;
  const { row } = token.startPosition;
  const grammar = firstGrammarError(repairedRoot);
  if (grammar && indexOf(grammar) < token.startIndex) return [grammar];
  // `!=` is an error under this feature, so replacing `<>` with it would not help.
  const isFlufl =
    message === INEQUALITY_ERROR &&
    [...futureFeatures, ...leadingFutureFeatures(repairedRoot)].includes('barry_as_FLUFL');
  return [{ row, message: isFlufl ? FLUFL_ERROR : message }];
}

function withGrammarError(root: Node, errors: SourceDiagnostic[]): SourceDiagnostic[] {
  const grammar = firstGrammarError(root);
  return grammar && (errors.length === 0 || indexOf(grammar) < indexOf(errors[0])) ? [grammar] : errors;
}

function indexOf(diagnostic: SourceDiagnostic): number {
  return diagnosticIndex(diagnostic) ?? 0;
}

function firstErrorIndex(root: Node): number | undefined {
  return joinedStatement(root)?.startIndex ?? firstVisibleError(root)?.startIndex;
}

/** Where the first error is, which an error node around a whole statement holds as a nested one. */
function firstVisibleError(root: Node): Node | undefined {
  let node = root;
  for (;;) {
    const child = node.children.find(({ hasError, isMissing }) => hasError || isMissing);
    if (!child) return node.isError || node.isMissing ? node : undefined;
    node = child;
  }
}

/** Matches the annotation a line comment ends with, which may follow an ordinary remark. */
const PYTHON_ANNOTATION_PATTERN = /#[ \t]*atomic[ \t]*$/;

/** The `# atomic` annotations of a module, read from its comment tokens. */
export function findPythonTraceAnnotations(source: string): TraceAnnotation[] {
  return traceAnnotationsIn(commentTokens(parser, source), PYTHON_ANNOTATION_PATTERN);
}

/** Parses source text and hands its syntax tree to `use` while the tree is alive. */
export function withPythonTree<T>(source: string, use: (root: Node) => T): T {
  const tree = parser.parse(source);
  if (!tree) throw new Error('The Python parser returned no tree');
  try {
    return use(tree.rootNode);
  } finally {
    tree.delete();
  }
}
