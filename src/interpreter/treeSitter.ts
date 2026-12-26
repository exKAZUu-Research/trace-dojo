import {
  Language,
  type LogCallback,
  type Node,
  type ParseOptions,
  Parser,
  type Tree,
} from '@willbooster/web-tree-sitter';

import { readWasm } from '#interpreterWasm';

import { CompileError, diagnosticIndex, type SourceDiagnostic, sourceDiagnostic } from './diagnostics';

const runtimeWasm = await readWasm('@willbooster/web-tree-sitter/web-tree-sitter.wasm');
await Parser.init({ wasmBinary: runtimeWasm.buffer });

/**
 * Names for learners of the grammar's named tokens that error recovery may insert, by token type or by the inserted
 * node; punctuation, and a token left unnamed, names itself.
 */
export type MissingTokenNames = Readonly<Record<string, string>> | ((missing: Node) => string | undefined);

export interface LanguageParser {
  /** Parses one program with an optional per-call logger. Callbacks must finish before starting another parse. */
  parse(source: string, options?: ParseOptions, logger?: LogCallback): Tree | null;
}

const parser = new Parser();
const languages = new Map<string, Promise<Language>>();
let parsing = false;

/** @param languageWasmSpecifier A grammar specifier supported by both implementations of `#interpreterWasm`. */
export async function loadParser(languageWasmSpecifier: string): Promise<LanguageParser> {
  let pending = languages.get(languageWasmSpecifier);
  if (!pending) {
    pending = readWasm(languageWasmSpecifier)
      .then((bytes) => Language.load(bytes))
      .catch((error: unknown) => {
        languages.delete(languageWasmSpecifier);
        throw error;
      });
    languages.set(languageWasmSpecifier, pending);
  }
  const language = await pending;
  return { parse: (source, options, logger) => parseLanguage(language, source, options, logger) };
}

function parseLanguage(language: Language, source: string, options?: ParseOptions, logger?: LogCallback): Tree | null {
  if (parsing) throw new Error('Cannot start a parse inside a Tree-sitter callback');
  parsing = true;
  try {
    if (parser.language !== language) parser.setLanguage(language);
    if (logger) parser.setLogger(logger);
    const tree = parser.parse(source, options);
    // Tree-sitter would otherwise resume a cancelled parse when this language parses its next program.
    if (!tree) parser.reset();
    return tree;
  } catch (error) {
    parser.reset();
    throw error;
  } finally {
    if (logger) parser.setLogger(false);
    parsing = false;
  }
}

/**
 * Parses a program and converts its tree while the tree is alive, throwing a {@link CompileError} for syntax errors.
 *
 * @param options.isBenignError Tells the error nodes of constructs that the language rejects only when it runs them.
 */
export function parseSource<T>(
  parser: LanguageParser,
  source: string,
  missingTokenNames: MissingTokenNames,
  convert: (root: Node) => T,
  {
    maxNestingDepth = MAX_NESTING_DEPTH,
    tooDeepMessage = NESTING_TOO_DEEP,
    locateErrors = (_root: Node, errors: SourceDiagnostic[]): SourceDiagnostic[] => errors,
    isBenignError,
    progress,
  }: {
    maxNestingDepth?: number;
    tooDeepMessage?: string;
    locateErrors?: (root: Node, errors: SourceDiagnostic[]) => SourceDiagnostic[];
    isBenignError?: (node: Node) => boolean;
    progress?: (cost?: number) => void;
  } = {}
): T {
  const tree = parseTree(parser, source, progress);
  try {
    assertNestingDepth(tree.rootNode, maxNestingDepth, tooDeepMessage, progress);
    const syntaxErrors = locateErrors(
      tree.rootNode,
      collectSyntaxErrors(tree.rootNode, missingTokenNames, false, isBenignError, progress)
    );
    if (syntaxErrors.length > 0) throw new CompileError(syntaxErrors);
    const converted = convert(tree.rootNode);
    // The converter's own checks name the errors it recognizes better than an error only the tree's flags show.
    const hiddenErrors = collectSyntaxErrors(tree.rootNode, missingTokenNames, true, isBenignError, progress);
    if (hiddenErrors.length > 0) throw new CompileError(hiddenErrors);
    return converted;
  } finally {
    tree.delete();
  }
}

export function parseTree(parser: LanguageParser, source: string, progress?: (cost?: number) => void): Tree {
  let parsingFailure: { error: unknown } | undefined;
  const tree = parser.parse(
    source,
    progress
      ? {
          progressCallback: () => {
            try {
              progress();
              return false;
            } catch (error) {
              parsingFailure = { error };
              return true;
            }
          },
        }
      : undefined
  );
  if (!tree) {
    if (parsingFailure) throw parsingFailure.error;
    throw new Error('The parser returned no tree');
  }
  return tree;
}

/**
 * The syntax errors of a text that is not a whole program, such as the part of one before another error.
 *
 * @param includeHidden Whether to also report errors only a node's error flag shows, as {@link parseSource} does
 * after converting.
 */
export function findSyntaxErrors(
  parser: LanguageParser,
  source: string,
  missingTokenNames: MissingTokenNames,
  includeHidden = true
): SourceDiagnostic[] {
  const tree = parser.parse(source);
  if (!tree) throw new Error('The parser returned no tree');
  try {
    return collectSyntaxErrors(tree.rootNode, missingTokenNames, includeHidden);
  } finally {
    tree.delete();
  }
}

/** The `comment` tokens of `source`, in source order. */
export function commentTokens(parser: LanguageParser, source: string): { index: number; text: string }[] {
  const tree = parser.parse(source);
  if (!tree) throw new Error('The parser returned no tree');
  try {
    return tree.rootNode.descendantsOfType('comment').map((node) => ({ index: node.startIndex, text: node.text }));
  } finally {
    tree.delete();
  }
}

/** Converting, compiling, and running recurse into nested constructs, so deeper nesting would exhaust the stack. */
export const MAX_NESTING_DEPTH = 300;

export const NESTING_TOO_DEEP = '括弧やブロックなどの入れ子が深すぎます。';

export function assertNestingDepth(
  root: Node,
  maxDepth = MAX_NESTING_DEPTH,
  message = NESTING_TOO_DEEP,
  progress?: () => void
): void {
  const tooDeep = findTooDeepNode(root, maxDepth, progress);
  if (tooDeep) throw new CompileError([{ row: tooDeep.startPosition.row, message }]);
}

function findTooDeepNode(root: Node, maxDepth: number, progress?: () => void): Node | undefined {
  if (maxDepth === Number.POSITIVE_INFINITY) return;
  const cursor = root.walk();
  // The cursor's own `currentDepth` takes time in proportion to the depth, which deep nesting makes quadratic.
  let depth = 0;
  try {
    for (;;) {
      progress?.();
      if (depth > maxDepth) return cursor.currentNode;
      if (cursor.gotoFirstChild()) {
        depth++;
        continue;
      }
      while (!cursor.gotoNextSibling()) {
        if (!cursor.gotoParent()) return;
        depth--;
      }
    }
  } finally {
    cursor.delete();
  }
}

export function locateNestedSyntaxErrors(root: Node, errors: SourceDiagnostic[]): SourceDiagnostic[] {
  if (errors.length === 0) return errors;
  const nodes = root.descendantsOfType('ERROR');
  return errors.map((error) => {
    let node = nodes.find((candidate) => candidate.startIndex === diagnosticIndex(error));
    while (node) {
      const inner = node.children.find((child) => child.hasError);
      if (!inner) break;
      node = inner;
    }
    if (!node?.isError) return error;
    const token = unexpectedCloser(node) ?? node;
    return sourceDiagnostic(token.startPosition.row, token.startIndex, error.message);
  });
}

function unexpectedCloser(node: Node): Node | undefined {
  const pairs = new Map([
    ['(', ')'],
    ['[', ']'],
    ['{', '}'],
  ]);
  const expected: string[] = [];
  for (const child of node.children) {
    if (child.isNamed) continue;
    const close = pairs.get(child.type);
    if (close) expected.push(close);
    else if ([')', ']', '}'].includes(child.type) && expected.pop() !== child.type) return child;
  }
}

/**
 * The syntax errors a tree shows, and with `includeHidden` also where only a node's error flag shows one: a token the
 * parser inserted to recover is invisible when its grammar rule is hidden, like Python's newline and dedent.
 */
export function collectSyntaxErrors(
  root: Node,
  missingTokenNames: MissingTokenNames,
  includeHidden: boolean,
  isBenignError?: (node: Node) => boolean,
  progress?: (cost?: number) => void
): SourceDiagnostic[] {
  const errors: SourceDiagnostic[] = [];
  // Code can be nested more deeply than the host's stack allows a recursive visit. A node with `errorsBefore` is one
  // whose children have been visited.
  const pending: { node: Node; errorsBefore?: number }[] = [{ node: root }];
  for (let next = pending.pop(); next && errors.length < 5; next = pending.pop()) {
    const { node, errorsBefore } = next;
    if (errorsBefore !== undefined) {
      if (errors.length === errorsBefore) {
        const location = hiddenErrorNode(node);
        errors.push(sourceDiagnostic(location.startPosition.row, location.startIndex, '書き方に誤りがあります。'));
      }
      continue;
    }
    if (!hasUnexplainedError(node, isBenignError)) continue;
    const own = ownError(node, missingTokenNames);
    if (own) {
      errors.push(own);
      continue;
    }
    progress?.(node.childCount);
    if (includeHidden) pending.push({ node, errorsBefore: errors.length });
    for (const child of erroneousChildren(node).toReversed()) pending.push({ node: child });
  }
  return errors;
}

function hasUnexplainedError(node: Node, isBenignError?: (node: Node) => boolean): boolean {
  return (node.hasError || node.isMissing) && !(isBenignError && isExplainedError(node, isBenignError));
}

/** Whether `root`'s errors all lie in benign descendants; a hidden token missing in a node itself is not benign. */
export function isExplainedError(root: Node, isBenignError: (node: Node) => boolean): boolean {
  const pending = [root];
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (isBenignError(node)) continue;
    const children = node.isError || node.isMissing ? [] : erroneousChildren(node);
    if (children.length === 0) return false;
    for (const child of children) pending.push(child);
  }
  return true;
}

function erroneousChildren(node: Node): Node[] {
  return node.children.filter((child) => child.hasError || child.isMissing);
}

/** The error a node is itself: a token the parser inserted, or text it could not parse. */
function ownError(node: Node, missingTokenNames: MissingTokenNames): SourceDiagnostic | undefined {
  if (node.isMissing) {
    const name = missingTokenName(missingTokenNames, node) ?? node.type;
    return sourceDiagnostic(rowBeforeMissing(node), node.startIndex, `「${name}」が足りません。`);
  }
  return node.isError
    ? sourceDiagnostic(node.startPosition.row, node.startIndex, '書き方に誤りがあります。')
    : undefined;
}

function missingTokenName(names: MissingTokenNames, missing: Node): string | undefined {
  if (typeof names === 'function') return names(missing);
  // An own name only, as a token type such as `constructor` would otherwise find Object.prototype's.
  return Object.hasOwn(names, missing.type) ? names[missing.type] : undefined;
}

/**
 * The node at an error the parser recovered from with a hidden token: where two of the node's parts share a line with
 * nothing between them, as two statements do when the newline between them is missing, or else the node itself.
 */
function hiddenErrorNode(node: Node): Node {
  const { children } = node;
  for (const [index, part] of children.slice(1).entries()) {
    const previous = children[index];
    if (previous.isNamed && part.isNamed && previous.endPosition.row === part.startPosition.row) {
      return part;
    }
  }
  return node;
}

/** The row where the code before a missing token ends, since the parser places that token at the next one. */
function rowBeforeMissing(missing: Node): number {
  for (let node: Node | null = missing; node; node = node.parent) {
    const previous = node.previousSibling;
    if (previous) return previous.endPosition.row;
  }
  return missing.startPosition.row;
}
