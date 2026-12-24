import type { Node } from '@willbooster/web-tree-sitter';

import { CompileError, diagnosticIndex, type SourceDiagnostic, sourceDiagnostic } from '../interpreter/diagnostics';
import { isHostStackOverflow } from '../interpreter/limits';
import { type TraceAnnotation, traceAnnotationsIn, type TraceOptions } from '../interpreter/traceAnnotations';
import { collectSyntaxErrors, commentTokens, loadParser, parseSource } from '../interpreter/treeSitter';
import { STARRED_TARGET_ERROR, unparenthesizedAssignmentError } from './assignmentExpressions';
import type { Module } from './ast';
import { findBlockNestingError } from './blockNesting';
import { argumentContainerError, ArgumentOrder, namedChildren } from './convertNodes';
import { findFirstSyntaxError } from './headerColons';
import { deepNestingError } from './hostStack';
import { findIndentationError, logicalLines } from './indentation';
import { lambdaOperandError } from './lambdaPositions';
import { dictionarySyntaxError, stringPrefix, stringPrefixError } from './literalSyntax';
import { numberSyntaxError } from './numberLiterals';
import { parameterSyntaxError } from './parameterSyntax';
import { leadingFutureFeatures, ProgramConverter } from './programConverter';
import {
  INEQUALITY_ERROR,
  type Python2Candidate,
  python2Candidates,
  repairedSource,
  TUPLE_PARAMETER_ERROR,
} from './python2Syntax';
import { currentRuntime, runningProgram } from './runtimeContext';
import { GrammarError } from './scopes';
import { SyntaxStorage } from './syntaxStorage';

const parser = await loadParser('@willbooster/tree-sitter-python/tree-sitter-python.wasm');

/** The characters to parse in search of a construct that causes an error, each attempt parsing the whole program. */
const REPAIR_BUDGET = 2_000_000;

const FLUFL_ERROR = 'from __future__ import barry_as_FLUFL は、この採点環境では使えません。';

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
  const source = library ? original : normalizeIdentifiers(original);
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
      locateErrors: (root, errors) =>
        errors.length === 0
          ? errors
          : earlierGrammarError(root, source, locateStarredTargetError(root, errors), futureFeatures),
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
    const errors = locateStarredTargetError(root, collectSyntaxErrors(root, MISSING_TOKEN_NAMES, true));
    const converted = errors.length === 0 ? convertedGrammarError(root, text, futureFeatures) : undefined;
    if (converted) return converted;
    return earlierGrammarError(root, text, errors, futureFeatures);
  });
}

function earlierGrammarError(
  root: Node,
  source: string,
  errors: SourceDiagnostic[],
  futureFeatures: readonly string[]
): SourceDiagnostic[] {
  const errorIndex = firstErrorIndex(root);
  const cause = errorIndex === undefined ? undefined : python2Cause(root, source, errorIndex, futureFeatures);
  return cause ?? withGrammarError(root, errors);
}

/** The error of the Python 2 construct, or keyword used as a name, that causes the first error of a program. */
function python2Cause(
  root: Node,
  source: string,
  errorIndex: number,
  futureFeatures: readonly string[]
): SourceDiagnostic[] | undefined {
  let budget = REPAIR_BUDGET;
  for (const repairs of repairAttempts(python2Candidates(statementsAt(root, errorIndex)))) {
    budget -= source.length;
    if (budget < 0) return undefined;
    const [candidate] = repairs;
    const repaired = repairedSource(source, repairs);
    // The repaired code must also parse past the construct: `async f()` does not use `async` as a name.
    const reached = Math.max(errorIndex, candidate.next?.startIndex ?? 0);
    const cause = withPythonTree(repaired, (repairedRoot) =>
      (firstErrorIndex(repairedRoot) ?? Number.POSITIVE_INFINITY) > reached
        ? python2Error(candidate, repaired, repairedRoot, futureFeatures)
        : undefined
    );
    if (cause) return cause;
  }
  return undefined;
}

/** The candidates to repair together in each attempt, whose first one is at fault when the attempt succeeds. */
function* repairAttempts(candidates: readonly Python2Candidate[]): Generator<readonly Python2Candidate[]> {
  // Tuples are common in valid code, so the other candidates come first.
  for (const candidate of candidates) if (candidate.message !== TUPLE_PARAMETER_ERROR) yield [candidate];
  for (const candidate of candidates) if (candidate.message === TUPLE_PARAMETER_ERROR) yield [candidate];
  // Recovery can blame the header of a function for several constructs, which only repairing all of them shows. The
  // last candidate from which that works is the first one at fault.
  for (let start = candidates.length - 1; start >= 0; start--) yield candidates.slice(start);
}

/** The statement, or error node, around an index, with the neighbors that recovery may have split from it. */
function statementsAt(root: Node, index: number): Node[] {
  let node = root.descendantForIndex(index) ?? root;
  while (node.parent && node.parent.type !== 'module' && node.parent.type !== 'block') node = node.parent;
  const { previousSibling, nextSibling } = node;
  const isSplit = previousSibling?.type === 'expression_statement' || previousSibling?.isError;
  return [...(isSplit ? [previousSibling] : []), node, ...(nextSibling ? [nextSibling] : [])];
}

/** The error of a construct whose repair gave `repairedRoot`, or an earlier one that is not in the tree. */
function python2Error(
  { token, message, parent }: Python2Candidate,
  repaired: string,
  repairedRoot: Node,
  futureFeatures: readonly string[]
): SourceDiagnostic[] | undefined {
  const index = token.startIndex + repaired.slice(token.startIndex).search(/\S/);
  if (parent && !parent.test(repairedRoot.descendantForIndex(index)?.parent?.type ?? '')) return undefined;
  const { row } = token.startPosition;
  const grammar = firstGrammarSyntaxError(repairedRoot);
  if (grammar && grammar.node.startIndex < token.startIndex) return withGrammarError(repairedRoot, []);
  const before = repaired.slice(0, token.startIndex);
  const earlier = withPythonTree(before, (prefixRoot) => convertedGrammarError(prefixRoot, before, futureFeatures));
  if (earlier) return earlier;
  // `!=` is an error under this feature, so replacing `<>` with it would not help.
  const isFlufl =
    message === INEQUALITY_ERROR &&
    [...futureFeatures, ...leadingFutureFeatures(repairedRoot)].includes('barry_as_FLUFL');
  return [{ row, message: isFlufl ? FLUFL_ERROR : message }];
}

function withGrammarError(root: Node, errors: SourceDiagnostic[]): SourceDiagnostic[] {
  const errorIndex = errors.length > 0 ? (diagnosticIndex(errors[0]) ?? 0) : Number.POSITIVE_INFINITY;
  const grammar = firstGrammarSyntaxError(root);
  if (grammar && grammar.node.startIndex < errorIndex)
    return [{ row: grammar.node.startPosition.row, message: grammar.message }];
  return errors;
}

const BLOCK_KEYWORDS = new Set([
  'async',
  'class',
  'def',
  'elif',
  'else',
  'except',
  'finally',
  'for',
  'if',
  'try',
  'while',
  'with',
]);

/** Where the first error is, which an error node around a whole statement holds as a nested one. */
function firstErrorIndex(node: Node): number | undefined {
  if (!node.hasError && !node.isMissing) return undefined;
  for (const child of node.children) {
    const index = firstErrorIndex(child);
    if (index !== undefined) return index;
  }
  if (!node.isError) return node.isMissing ? node.startIndex : undefined;
  // Recovery can put the complete statements before the error, and the headers of their blocks, into its node.
  const { children } = node;
  let start = 0;
  for (const [index, { type }] of children.entries()) {
    const endsHeader = type === ':' && BLOCK_KEYWORDS.has(children[start].type);
    if (endsHeader || (index === start && (type === ';' || /_(?:statement|definition)$/.test(type)))) start = index + 1;
  }
  return (children.at(start) ?? node).startIndex;
}

function locateStarredTargetError(root: Node, errors: SourceDiagnostic[]): SourceDiagnostic[] {
  if (errors.length === 0) return errors;
  const index = diagnosticIndex(errors[0]);
  for (const node of root.descendantsOfType('pattern_list')) {
    const comma = node.lastChild;
    if (node.startIndex !== index && comma?.startIndex !== index) continue;
    if (node.firstNamedChild?.type === 'list_splat_pattern' && comma?.isMissing && comma.type === ',')
      return [sourceDiagnostic(node.startPosition.row, node.startIndex, STARRED_TARGET_ERROR)];
  }
  return errors;
}

function firstGrammarSyntaxError(root: Node): { node: Node; message: string } | undefined {
  let first: { node: Node; message: string } | undefined;
  for (const node of root.descendantsOfType([
    ...Object.keys(expressionSyntaxChecks),
    'argument_list',
    'generator_expression',
    'parameters',
    'lambda_parameters',
  ])) {
    const problem = grammarSyntaxError(node);
    if (problem && (!first || problem.node.startIndex < first.node.startIndex)) first = problem;
  }
  return first;
}

function convertedGrammarError(
  root: Node,
  text: string,
  futureFeatures: readonly string[]
): SourceDiagnostic[] | undefined {
  try {
    new ProgramConverter(text, undefined, false, false, futureFeatures).convert(root);
  } catch (error) {
    if (error instanceof GrammarError) return error.diagnostics;
    if (!(error instanceof CompileError) && !isHostStackOverflow(error)) throw error;
  }
  return undefined;
}

const expressionSyntaxChecks: Record<string, ((node: Node) => string | undefined) | undefined> = {
  integer: (node) => numberSyntaxError(node.text),
  float: (node) => numberSyntaxError(node.text),
  lambda: lambdaOperandError,
  dictionary: dictionarySyntaxError,
  named_expression: unparenthesizedAssignmentError,
  string: (node) => stringPrefixError(stringPrefix(node)),
};

function grammarSyntaxError(node: Node): { node: Node; message: string } | undefined {
  const check = expressionSyntaxChecks[node.type];
  if (check) {
    const message = check(node);
    return message ? { node, message } : undefined;
  }
  if (node.type.endsWith('parameters')) return parameterSyntaxError(node);
  if (node.type === 'generator_expression' && node.parent?.childForFieldName('arguments')?.id !== node.id)
    return undefined;
  const message = argumentContainerError(node);
  if (message) return { node, message };
  if (node.type !== 'argument_list') return undefined;
  const nodes = namedChildren(node);
  const order = new ArgumentOrder();
  for (const argument of nodes) {
    const problem = order.accept(argument, nodes.length);
    if (problem) return { node: argument, message: problem };
  }
  return undefined;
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
