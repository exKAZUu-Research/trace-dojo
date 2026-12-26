import type { Node } from '@willbooster/web-tree-sitter';

import type { SourceDiagnostic } from '../interpreter/diagnostics';
import { ExecutionBudget } from '../interpreter/limits';
import { type TraceAnnotation, traceAnnotationsIn } from '../interpreter/traceAnnotations';
import { commentTokens, loadParser, parseSource, parseTree } from '../interpreter/treeSitter';
import type { SourceFile } from './ast';
import { ASSIGN_OPERATORS, convertFile, INITIALIZER_SUFFIX_ERROR, isRepetition, REPETITION_ERROR } from './convert';
import {
  CONTAINER_DOC_PLACEMENT_ERROR,
  DOC_PLACEMENT_ERROR,
  docTargetError,
  inlineDocError,
  isComment,
} from './literals';

const parser = await loadParser('@willbooster/tree-sitter-zig/tree-sitter-zig.wasm');

const MISSING_TOKEN_NAMES: Record<string, string> = {
  identifier: '名前',
  builtin_identifier: '組み込み関数の名前',
  ';': ';',
};

/** Parses a source file, throwing a `CompileError` for invalid or unsupported syntax. */
export function parseZig(source: string, budget = new ExecutionBudget()): SourceFile {
  budget.spend(1 + Math.floor(source.length / 64));
  const parsedSource = maskBitpackNames(source, budget);
  const file = parseSource(parser, parsedSource, MISSING_TOKEN_NAMES, (root) => convertFile(root, source, budget), {
    locateErrors: (root, errors) => zigSyntaxErrors(root, parsedSource, errors, budget),
    progress: (cost) => budget.spend(cost),
  });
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
function zigSyntaxErrors(
  root: Node,
  source: string,
  errors: SourceDiagnostic[],
  budget: ExecutionBudget
): SourceDiagnostic[] {
  const first = errors.toSorted((a, b) => a.row - b.row)[0];
  const missing = missingReturnType(root);
  if (missing && (errors.length === 0 || missing.row <= first.row)) return [missing];
  if (errors.length === 0) return errors;
  return locateSyntaxError(root, source, first, budget);
}

function locateSyntaxError(
  root: Node,
  source: string,
  first: SourceDiagnostic,
  budget: ExecutionBudget
): SourceDiagnostic[] {
  const node = firstErrorNode(root);
  if (!node) return [first];
  const repetition = repetitionError(root, node.startIndex);
  if (repetition) return [repetition];
  const token = previousCodeToken(node);
  if (token && separatesStatements(node, token)) return [{ ...first, row: token.endPosition.row }];
  const targeted =
    misplacedContainerStatement(node) ??
    recoveredDocumentationError(node, source) ??
    initializerSuffixError(token, source);
  if (targeted) return [targeted];
  if (node.isError && node.parent?.type === 'errdefer_statement' && node.text.startsWith('|'))
    return [{ row: node.startPosition.row, message: 'errdefer の後には、値を受け取る |err| を書けません。' }];
  const opens = (node.text.match(/\{/g) ?? []).length;
  const closes = (node.text.match(/\}/g) ?? []).length;
  if (node.isError && node.endIndex >= source.trimEnd().length && opens > closes) {
    return [{ ...first, row: root.endPosition.row }];
  }
  const next = nextCodeSibling(node.nextSibling);
  const beforeBreak = node.isError && next && node.endPosition.row < next.startPosition.row ? node : token;
  const afterBreak = beforeBreak === node ? next : node;
  if (
    beforeBreak &&
    afterBreak &&
    beforeBreak.endPosition.row < afterBreak.startPosition.row &&
    semicolonRepairsError(source, beforeBreak.endIndex, afterBreak.startIndex, budget)
  ) {
    return [{ row: beforeBreak.endPosition.row, message: '「;」が足りません。' }];
  }
  return [first];
}

function misplacedContainerStatement(node: Node): SourceDiagnostic | undefined {
  const previous = node.previousNamedSibling;
  const block = node.parent;
  const misplaced =
    (node.parent?.type === 'source_file' && node.firstChild?.type === '{') ||
    (block?.type === 'block' &&
      block.parent?.type === 'container_field' &&
      block.parent.childForFieldName('name')?.id === block.id);
  if (misplaced)
    return { row: (block?.type === 'block' ? block : node).startPosition.row, message: '書き方に誤りがあります。' };
  if (node.parent?.type !== 'source_file' || previous?.type !== 'container_field') return undefined;
  const name = previous.childForFieldName('name');
  if (name && name.type !== 'identifier') return { row: name.startPosition.row, message: '書き方に誤りがあります。' };
}

function missingReturnType(root: Node): SourceDiagnostic | undefined {
  // A method without a return type can be recovered as a field with a named function signature.
  for (const declaration of root.descendantsOfType(['function_declaration', 'function_signature'])) {
    const type = declaration.childForFieldName('type');
    if (type?.type !== 'block') continue;
    if (declaration.childForFieldName('body') && !nextCodeSibling(type.nextSibling)?.isError) continue;
    if (declaration.type === 'function_signature' && !declaration.childForFieldName('name')) continue;
    const parameters = declaration.childForFieldName('parameters');
    if (parameters) return { row: parameters.endPosition.row, message: '関数の戻り値の型が足りません。' };
  }
}

/** The first `**` at or before the first parse error, which its operand can cause. */
function repetitionError(root: Node, errorIndex: number): SourceDiagnostic | undefined {
  // The outer expression of a chain comes first in the tree, but its operator is the last one.
  const [operator] = root
    .descendantsOfType('binary_expression')
    .filter(isRepetition)
    .map((repetition) => repetition.childForFieldName('operator') as Node)
    .toSorted((a, b) => a.startIndex - b.startIndex);
  if (!operator || operator.startIndex > errorIndex) return undefined;
  return { row: operator.startPosition.row, message: REPETITION_ERROR };
}

function separatesStatements(missing: Node, previous: Node): boolean {
  if (!missing.isMissing || missing.type !== ';') return false;
  const next = nextCodeSibling(missing.parent && missing.parent.nextNamedSibling);
  if (!next) return false;
  if (!next.hasError && next.startPosition.row > previous.endPosition.row) return true;
  for (const child of next.children) {
    if (child.hasError) return false;
    if (ASSIGN_OPERATORS.has(child.type)) return true;
  }
  return false;
}

function initializerSuffixError(token: Node | undefined, source: string): SourceDiagnostic | undefined {
  if (token?.type !== '}') return undefined;
  for (let part = token.parent; part?.endIndex === token.endIndex; part = part.parent) {
    if (
      part.type === 'struct_initializer' &&
      /^(?:\s|\/\/[^\n]*\n)*(?:\.(?!\.)|\[|\()/.test(source.slice(part.endIndex))
    )
      return { row: part.startPosition.row, message: INITIALIZER_SUFFIX_ERROR };
  }
  return undefined;
}

function recoveredDocumentationError(error: Node, source: string): SourceDiagnostic | undefined {
  const inlineError = inlineDocError(source, error);
  if (inlineError) return { row: error.startPosition.row, message: inlineError };
  const marker = error.firstChild;
  if (marker?.type === '//!') return { row: marker.startPosition.row, message: CONTAINER_DOC_PLACEMENT_ERROR };
  if (marker?.isError && /^\/\/\/(?!\/)/.test(error.text))
    return { row: marker.startPosition.row, message: DOC_PLACEMENT_ERROR };
  let doc = error.previousNamedSibling;
  while (doc?.type === 'comment') doc = doc.previousNamedSibling;
  let target = error.firstChild;
  if (target?.type === 'doc_comment') {
    doc = target;
    target = nextCodeSibling(doc.nextSibling) ?? nextCodeSibling(error.nextNamedSibling);
  }
  if (doc?.type !== 'doc_comment') return undefined;
  const message = docTargetError(target?.type);
  return message ? { row: doc.startPosition.row, message } : undefined;
}

function nextCodeSibling(first: Node | null): Node | null {
  let node = first;
  while (node && isComment(node)) node = node.nextSibling;
  return node;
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

function semicolonRepairsError(source: string, offset: number, errorIndex: number, budget: ExecutionBudget): boolean {
  const repaired = parseTree(parser, source.slice(0, offset) + ';' + source.slice(offset), () => budget.spend());
  try {
    if (!repaired.rootNode.hasError) return true;
    const remaining = firstErrorNode(repaired.rootNode);
    return remaining !== undefined && remaining.startIndex > errorIndex + 1;
  } finally {
    repaired.delete();
  }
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
