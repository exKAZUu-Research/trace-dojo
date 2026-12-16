/* oxlint-disable unicorn/no-null -- CodeMirror syntax trees and nodes use null. */
import type { ensureSyntaxTree } from '@codemirror/language';
import type { EditorState, SelectionRange } from '@codemirror/state';

import { isOffsetInJavaNonCode, type JavaNonCodeSpan } from './javaSource';

export type SyntaxTree = NonNullable<ReturnType<typeof ensureSyntaxTree>>;
export type SyntaxNode = SyntaxTree['topNode'];

export interface TargetSpan {
  from: number;
  to: number;
  filterTo: number;
  name: string;
  prefix: string;
}

export interface TurtleTarget extends TargetSpan {
  suffix: string;
}

export type TurtleVariablePredicate = (node: SyntaxNode, from: number, pos: number, name: string) => boolean;

export interface ResolveTurtleTargetsOptions {
  state: EditorState;
  source: string;
  maskedDoc: string;
  nonCodeSpans: readonly JavaNonCodeSpan[];
  tree: SyntaxTree | null;
  constructorCall: boolean;
  isTurtleVariable: TurtleVariablePredicate;
}

type TargetContext = ResolveTurtleTargetsOptions;
const identifierChar = /[\p{L}\p{N}\p{M}\p{Pc}\p{Sc}]/u;
const identifier = /[\p{L}\p{N}\p{M}\p{Pc}\p{Sc}]*/u;
const placeholder = /【[1-9]\d*】/g;
const leadingPlaceholder = /^【[1-9]\d*】/;
const parenthesizedStatementOp = /^(?:\+\+|--|=(?!=)|[+\-*/%&|^]=|<<=|>>=|>>>=|\[)/;
const invalidPostCallOp = /^(?:\+\+|--|=(?!=)|[+\-*/%&|^]=|<<=|>>=|>>>=|\/)/;
const trailingSelectionBoundary = /^\s*;?\s*$/;
const triviaChunk = /[ \t\f]+|\r\n|\r|\n|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//y;
const matchingCloser: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

export function isNonCodePosition(
  nonCodeSpans: readonly JavaNonCodeSpan[],
  tree: SyntaxTree | null,
  pos: number
): boolean {
  if (isOffsetInJavaNonCode(nonCodeSpans, pos)) return true;
  const node = tree?.resolveInner(pos, -1);
  for (let current: SyntaxNode | null | undefined = node; current; current = current.parent) {
    if (current.name === 'BlockComment' && current.to === pos) continue;
    if (/Comment|StringLiteral|CharacterLiteral|TextBlock/.test(current.name)) return true;
  }
  return false;
}

export function isAfterNewKeyword(maskedDoc: string, tree: SyntaxTree | null, pos: number): boolean {
  const end = skipWhitespaceBackward(maskedDoc, pos);
  if (end === pos || end < 3) return false;
  const start = end - 3;
  if (maskedDoc.slice(start, end) !== 'new') return false;
  if (start > 0 && /\w/.test(maskedDoc[start - 1])) return false;
  return tree?.resolveInner(start + 1).name === 'new';
}

export function isMemberAccessPrefix(maskedDoc: string, pos: number): boolean {
  const end = skipWhitespaceBackward(maskedDoc, pos);
  return end > 0 && maskedDoc[end - 1] === '.';
}

export function isRecoveredMemberDefinition(state: EditorState, node: SyntaxNode): boolean {
  if (node.name !== 'Definition' || node.parent?.name !== 'VariableDeclarator') return false;
  const declaration = node.parent.parent;
  let previous = node.parent.prevSibling;
  while (previous && /Comment/.test(previous.name)) previous = previous.prevSibling;
  if (
    declaration?.name !== 'LocalVariableDeclaration' ||
    !previous ||
    previous.name === 'PrimitiveType' ||
    !/[\r\n]/.test(state.sliceDoc(previous.to, node.from))
  ) {
    return false;
  }
  const error = node.parent.getChild('⚠');
  return Boolean(error && error.from >= node.to && state.sliceDoc(error.from, error.from + 1) === '.');
}

export function locateTargetSpan(state: EditorState, range: SelectionRange): TargetSpan {
  const line = state.doc.lineAt(range.from);
  const offset = range.from - line.from;
  const enclosing = findEnclosingPlaceholder(line.text, offset);
  if (enclosing) {
    const from = line.from + enclosing.start;
    return { from, to: line.from + enclosing.end, filterTo: from, name: enclosing.text, prefix: '' };
  }
  const beforeOffset = identifierStartBefore(line.text, offset);
  const selected = range.empty ? '' : state.sliceDoc(range.from, range.to);
  if (
    beforeOffset < offset &&
    !(line.text.slice(beforeOffset, offset) === 'new' && !range.empty && /^[ \t\r\n]+/.test(selected))
  ) {
    const from = line.from + beforeOffset;
    const name = identifier.exec(line.text.slice(beforeOffset))![0];
    return { from, to: from + name.length, filterTo: range.from, name, prefix: line.text.slice(beforeOffset, offset) };
  }
  const from = range.from + (range.empty ? 0 : /^[ \t\r\n]*/.exec(selected)![0].length);
  const targetLine = state.doc.lineAt(from);
  const rest = targetLine.text.slice(from - targetLine.from);
  const placeholderMatch = leadingPlaceholder.exec(rest);
  if (placeholderMatch) {
    const name = placeholderMatch[0];
    return { from, to: from + name.length, filterTo: from, name, prefix: '' };
  }
  const name = identifier.exec(rest)![0];
  const to = from + name.length;
  const selectedEnd = range.empty ? from : Math.min(Math.max(range.to, from), to);
  const filterTo = !range.empty && range.to >= to ? from : selectedEnd;
  return { from, to, filterTo, name, prefix: state.sliceDoc(from, selectedEnd) };
}

export function resolveTurtleTargets(options: ResolveTurtleTargetsOptions): TurtleTarget[] | undefined {
  const { state } = options;
  const mainTarget = resolveSingleTarget(options, state.selection.main);
  if (!mainTarget) return undefined;
  const targets: TurtleTarget[] = [];
  for (const range of state.selection.ranges) {
    const target = range === state.selection.main ? mainTarget : resolveSingleTarget(options, range);
    if (!target || target.prefix !== mainTarget.prefix) return undefined;
    targets.push(target);
  }
  return hasOverlappingTargets(targets) ? undefined : targets;
}

function hasOverlappingTargets(targets: TurtleTarget[]): boolean {
  const ordered = targets.toSorted((a, b) => a.from - b.from || a.to - b.to);
  return ordered.some(
    (curr, i) =>
      i > 0 && (ordered[i - 1].to > curr.from || (ordered[i - 1].from === curr.from && ordered[i - 1].to === curr.to))
  );
}

function resolveSingleTarget(targetContext: TargetContext, range: SelectionRange): TurtleTarget | undefined {
  const { state, source, nonCodeSpans, tree } = targetContext;
  if (isNonCodePosition(nonCodeSpans, tree, range.from)) return undefined;
  const span = locateTargetSpan(state, range);
  if (span.from !== range.from && isNonCodePosition(nonCodeSpans, tree, span.from)) return undefined;
  if (!matchesTargetPrefix(targetContext, span.from, range.from)) return undefined;
  if (isWrappedLeadingCaret(targetContext, range, span)) return undefined;
  const boundary = analyzeCallBoundary(targetContext, span);
  if (!boundary) return undefined;
  if (range.to > boundary.callEnd && !trailingSelectionBoundary.test(source.slice(boundary.callEnd, range.to))) {
    return undefined;
  }
  return { ...span, suffix: boundary.suffix };
}

function isWrappedLeadingCaret(targetContext: TargetContext, range: SelectionRange, span: TargetSpan): boolean {
  const { source, maskedDoc, tree, constructorCall } = targetContext;
  if (constructorCall || !range.empty || span.prefix || !span.name || leadingPlaceholder.test(span.name)) return false;
  const anchorEnd = skipWhitespaceBackward(maskedDoc, span.from);
  if (!/[\r\n]/.test(source.slice(anchorEnd, span.from))) return false;
  const owner = tree?.resolveInner(anchorEnd, -1).parent;
  return !owner || owner.parent?.name === 'ExpressionStatement';
}

function matchesTargetPrefix(targetContext: TargetContext, from: number, pos: number): boolean {
  const { state, source, maskedDoc, tree, constructorCall, isTurtleVariable } = targetContext;
  if (constructorCall) return isAfterNewKeyword(maskedDoc, tree, from);
  const receiver = memberReceiverAt(state, source, maskedDoc, tree, from);
  const node = receiver ? tree?.resolveInner(from, -1) : undefined;
  return Boolean(receiver && node && isTurtleVariable(node, from, pos, receiver));
}

function memberReceiverAt(
  state: EditorState,
  source: string,
  maskedDoc: string,
  tree: SyntaxTree | null,
  pos: number
): string | undefined {
  const dotEnd = skipWhitespaceBackward(maskedDoc, pos);
  if (dotEnd === 0 || maskedDoc[dotEnd - 1] !== '.') return undefined;
  const receiverEnd = skipWhitespaceBackward(maskedDoc, dotEnd - 1);
  const node = receiverEnd > 0 ? tree?.resolveInner(receiverEnd, -1) : undefined;
  if (
    !node ||
    node.to !== receiverEnd ||
    (node.name !== 'Identifier' && node.name !== 'TypeName' && !isRecoveredMemberDefinition(state, node))
  ) {
    return undefined;
  }
  const beforeName = skipWhitespaceBackward(maskedDoc, node.from);
  return beforeName > 0 && maskedDoc[beforeName - 1] === '.' ? undefined : source.slice(node.from, node.to);
}

function skipWhitespaceBackward(text: string, pos: number): number {
  let index = pos;
  while (index > 0 && /\s/.test(text[index - 1])) index -= 1;
  return index;
}

function analyzeCallBoundary(
  targetContext: TargetContext,
  span: TargetSpan
): { suffix: string; callEnd: number } | undefined {
  const { source, maskedDoc, tree, constructorCall } = targetContext;
  const afterName = skipTrivia(source, span.to);
  if (!afterName) return undefined;
  const { index: nextPos, hasNewline } = afterName;
  const nextChar = source[nextPos];
  if (nextChar === '(') return analyzeParenthesizedFollower(targetContext, span.to, nextPos, hasNewline);
  if (nextChar === '[') {
    return constructorCall
      ? { suffix: '', callEnd: matchArrayDimensionsEnd(source, maskedDoc, nextPos, span.to) }
      : undefined;
  }
  if (
    span.name.length === 0 &&
    nextPos < source.length &&
    isOwnedByTargetExpression(maskedDoc, tree, span.from, nextPos, constructorCall)
  ) {
    return undefined;
  }
  if (nextChar && /[\p{L}\p{N}\p{Pc}\p{Sc}【]/u.test(nextChar)) {
    return hasNewline ? { suffix: '()', callEnd: span.to } : undefined;
  }
  return nextChar && invalidPostCallOp.test(source.slice(nextPos, nextPos + 4))
    ? undefined
    : { suffix: '()', callEnd: span.to };
}

function analyzeParenthesizedFollower(
  targetContext: TargetContext,
  nameEnd: number,
  openIndex: number,
  hasNewline: boolean
): { suffix: string; callEnd: number } | undefined {
  const { source, maskedDoc, tree, constructorCall } = targetContext;
  const closeIndex = matchBalanced(maskedDoc, openIndex);
  if (!hasNewline) return { suffix: '', callEnd: closeIndex === undefined ? nameEnd : closeIndex + 1 };
  if (closeIndex === undefined) return undefined;
  const inside = skipTrivia(source, openIndex + 1);
  if (!inside) return undefined;
  if (inside.index === closeIndex || hasTopLevelArgumentComma(tree, openIndex, closeIndex)) {
    return { suffix: '', callEnd: closeIndex + 1 };
  }
  const afterParen = skipTrivia(source, closeIndex + 1);
  if (!afterParen) return undefined;
  const tail = source.slice(afterParen.index, afterParen.index + 4);
  if (parenthesizedStatementOp.test(tail)) return { suffix: '()', callEnd: nameEnd };
  if (tail.startsWith('.')) return constructorCall ? undefined : { suffix: '()', callEnd: nameEnd };
  return { suffix: '', callEnd: closeIndex + 1 };
}

function hasTopLevelArgumentComma(tree: SyntaxTree | null, openIndex: number, closeIndex: number): boolean {
  for (
    let current = tree?.resolveInner(openIndex, 1).parent;
    current && current.from >= openIndex;
    current = current.parent
  ) {
    if (current.from === openIndex && current.to === closeIndex + 1 && current.name === 'ArgumentList') {
      return Boolean(current.getChild(','));
    }
  }
  return false;
}

function matchArrayDimensionsEnd(source: string, maskedDoc: string, start: number, fallbackEnd: number): number {
  let end = fallbackEnd;
  let cursor = start;
  while (source[cursor] === '[') {
    const closeIndex = matchBalanced(maskedDoc, cursor);
    if (closeIndex === undefined) break;
    end = closeIndex + 1;
    const afterDimension = skipTrivia(source, end);
    if (!afterDimension || source[afterDimension.index] !== '[') break;
    cursor = afterDimension.index;
  }
  return end;
}

function isOwnedByTargetExpression(
  maskedDoc: string,
  tree: SyntaxTree | null,
  targetFrom: number,
  nextPos: number,
  constructorCall: boolean
): boolean {
  if (!tree) return true;
  const anchorEnd = skipWhitespaceBackward(maskedDoc, targetFrom);
  const anchor = tree.resolveInner(anchorEnd, -1);
  const owner = anchor.parent;
  if (!owner || !isCompleteTargetOwner(owner, constructorCall)) return false;
  for (let current: SyntaxNode | null = tree.resolveInner(nextPos, 1); current; current = current.parent) {
    if (current.type.isError) return false;
    if (current.from <= anchor.from) {
      return current.from === owner.from && current.to === owner.to && current.name === owner.name;
    }
  }
  return false;
}

function isCompleteTargetOwner(owner: SyntaxNode, constructorCall: boolean): boolean {
  if (!constructorCall) return owner.name === 'MethodInvocation' && Boolean(owner.getChild('ArgumentList'));
  if (owner.name === 'ObjectCreationExpression') return Boolean(owner.getChild('ArgumentList'));
  return owner.name === 'ArrayCreationExpression' && Boolean(owner.getChild('Dimension'));
}

function skipTrivia(source: string, start: number): { index: number; hasNewline: boolean } | undefined {
  let index = start;
  let hasNewline = false;
  while (index < source.length) {
    triviaChunk.lastIndex = index;
    const match = triviaChunk.exec(source);
    if (!match) return source.startsWith('/*', index) ? undefined : { index, hasNewline };
    if (/[\r\n]/.test(match[0])) hasNewline = true;
    index = triviaChunk.lastIndex;
  }
  return { index, hasNewline };
}

function matchBalanced(maskedDoc: string, openIndex: number): number | undefined {
  const stack: string[] = [];
  for (let i = openIndex; i < maskedDoc.length; i += 1) {
    const ch = maskedDoc[i];
    if (ch in matchingCloser) stack.push(matchingCloser[ch]);
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (stack.pop() !== ch) return undefined;
      if (stack.length === 0) return i;
    }
  }
  return undefined;
}

function findEnclosingPlaceholder(
  lineText: string,
  offset: number
): { start: number; end: number; text: string } | undefined {
  for (const match of lineText.matchAll(placeholder)) {
    const start = match.index;
    const end = start + match[0].length;
    if (start < offset && offset < end) return { start, end, text: match[0] };
  }
  return undefined;
}

function identifierStartBefore(lineText: string, offset: number): number {
  let start = offset;
  while (start > 0 && identifierChar.test(lineText[start - 1])) start -= 1;
  return start;
}
