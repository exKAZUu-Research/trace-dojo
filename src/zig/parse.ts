import type { Node } from '@willbooster/web-tree-sitter';

import type { SourceDiagnostic } from '../interpreter/diagnostics';
import { ExecutionBudget } from '../interpreter/limits';
import { type TraceAnnotation, traceAnnotationsIn } from '../interpreter/traceAnnotations';
import { commentTokens, loadParser, parseSource, parseTree } from '../interpreter/treeSitter';
import type { SourceFile } from './ast';
import { convertFile, INITIALIZER_SUFFIX_ERROR } from './convert';
import { docTargetError, isComment } from './literals';

const parser = await loadParser('@willbooster/tree-sitter-zig/tree-sitter-zig.wasm');

const MISSING_TOKEN_NAMES: Record<string, string> = {
  identifier: '名前',
  builtin_identifier: '組み込み関数の名前',
  ';': ';',
};

/** Parses a source file, throwing a `CompileError` for invalid or unsupported syntax. */
export function parseZig(source: string, budget = new ExecutionBudget()): SourceFile {
  budget.spend(1 + Math.floor(source.length / 64));
  const file = parseSource(
    parser,
    maskBitpackNames(source, budget),
    MISSING_TOKEN_NAMES,
    (root) => convertFile(root, source, budget),
    {
      locateErrors: (root, errors) => zigSyntaxErrors(root, source, errors),
      progress: (cost) => budget.spend(cost),
    }
  );
  budget.spend();
  return file;
}

/** Zig 0.17 permits bitpack as a name. Keep token offsets so the converter can read its original spelling. */
function maskBitpackNames(source: string, budget: ExecutionBudget): string {
  if (!source.includes('bitpack')) return source;
  const tree = parseTree(parser, source, () => budget.spend());
  try {
    let start = 0;
    const parts: string[] = [];
    for (const token of tree.rootNode.descendantsOfType('bitpack')) {
      budget.spend();
      let next = token.nextSibling;
      while (next?.type === 'comment') next = next.nextSibling;
      if (next?.type === 'struct' || next?.type === 'union') continue;
      parts.push(source.slice(start, token.startIndex), 'bitpacK');
      start = token.endIndex;
    }
    return start === 0 ? source : parts.join('') + source.slice(start);
  } finally {
    tree.delete();
  }
}

/**
 * Zig's parser reports the first syntax error: a missing `;` at the end of the line before the next statement, and an
 * unclosed block at the end of the file. tree-sitter's recovery reports the token after the gap, and often several.
 */
function zigSyntaxErrors(root: Node, source: string, errors: SourceDiagnostic[]): SourceDiagnostic[] {
  if (errors.length === 0) return errors;
  const first = errors.toSorted((a, b) => a.row - b.row)[0];
  const node = firstErrorNode(root);
  if (!node) return [first];
  const targeted = previousDeclarationError(node, source);
  if (targeted) return [targeted];
  const opens = (node.text.match(/\{/g) ?? []).length;
  const closes = (node.text.match(/\}/g) ?? []).length;
  if (node.isError && node.endIndex >= source.trimEnd().length && opens > closes) {
    return [{ ...first, row: root.endPosition.row }];
  }
  const token = previousCodeToken(node);
  if (!token || token.endPosition.row >= node.startPosition.row) return [first];
  // A `}` ends a literal that needs `;` inside a function, but a declaration at the top level.
  if (/[\w)\]"']$/.test(token.text) || (token.type === '}' && insideBlock(node))) {
    return [{ row: token.endPosition.row, message: '「;」が足りません。' }];
  }
  return [first];
}

function previousDeclarationError(node: Node, source: string): SourceDiagnostic | undefined {
  let preceding = node.previousNamedSibling;
  while (preceding?.type === 'comment') preceding = preceding.previousNamedSibling;
  const documentation = recoveredDocumentationError(node, preceding);
  if (documentation) return documentation;
  if (
    preceding?.type === 'struct_initializer' &&
    /^(?:\s|\/\/[^\n]*\n)*(?:\.(?!\.)|\[|\()/.test(source.slice(preceding.endIndex))
  )
    return { row: preceding.startPosition.row, message: INITIALIZER_SUFFIX_ERROR };
  return undefined;
}

function recoveredDocumentationError(error: Node, previous: Node | null): SourceDiagnostic | undefined {
  let doc = previous;
  let target = error.firstChild;
  if (target?.type === 'doc_comment') {
    doc = target;
    target = doc.nextSibling;
    while (target && isComment(target)) target = target.nextSibling;
    target ??= error.nextNamedSibling;
    while (target && isComment(target)) target = target.nextSibling;
  }
  if (doc?.type !== 'doc_comment') return undefined;
  const message = docTargetError(target?.type);
  return message ? { row: doc.startPosition.row, message } : undefined;
}

function previousCodeToken(node: Node): Node | undefined {
  let cursor: Node | null = node;
  while (cursor) {
    if (!cursor.previousSibling) {
      cursor = cursor.parent;
      continue;
    }
    cursor = cursor.previousSibling;
    while (!isComment(cursor) && cursor.lastChild) cursor = cursor.lastChild;
    if (!isComment(cursor) && !cursor.isMissing) return cursor;
  }
  return undefined;
}

function insideBlock(node: Node): boolean {
  for (let current = node.parent; current; current = current.parent) if (current.type === 'block') return true;
  return false;
}

/** The first node in source order that is a parse error or a token the parser inserted. */
function firstErrorNode(node: Node): Node | undefined {
  if (node.isError || node.isMissing) return node;
  if (!node.hasError) return undefined;
  for (const child of node.children) {
    const found = firstErrorNode(child);
    if (found) return found;
  }
  return undefined;
}

/** The `// atomic` annotations of a file, read from its line comments (not doc comments). */
export function findZigTraceAnnotations(source: string): TraceAnnotation[] {
  return traceAnnotationsIn(commentTokens(parser, source).filter((comment) => /^\/\/(?![/!])/.test(comment.text)));
}
