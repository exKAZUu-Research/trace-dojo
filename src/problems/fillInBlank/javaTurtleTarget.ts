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
  candidateLabels: readonly string[];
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

export function locateTargetSpan(state: EditorState, range: SelectionRange): TargetSpan {
  const line = state.doc.lineAt(range.from);
  const offset = range.from - line.from;
  const enclosingPlaceholder = findEnclosingPlaceholder(line.text, offset);
  if (enclosingPlaceholder) {
    const from = line.from + enclosingPlaceholder.start;
    const to = line.from + enclosingPlaceholder.end;
    return { from, to, filterTo: from, name: enclosingPlaceholder.text, prefix: '' };
  }

  const beforeOffset = identifierStartBefore(line.text, offset);
  const selected = range.empty ? '' : state.sliceDoc(range.from, range.to);
  if (
    beforeOffset < offset &&
    !(line.text.slice(beforeOffset, offset) === 'new' && !range.empty && /^[ \t\r\n]+/.test(selected))
  ) {
    const from = line.from + beforeOffset;
    const name = identifier.exec(line.text.slice(beforeOffset))![0];
    return {
      from,
      to: from + name.length,
      filterTo: range.from,
      name,
      prefix: line.text.slice(beforeOffset, offset),
    };
  }

  let from = range.from;
  if (!range.empty) {
    const leadingWhitespace = /^[ \t\r\n]*/.exec(selected)![0].length;
    from += leadingWhitespace;
  }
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
  for (let i = 1; i < ordered.length; i += 1) {
    const previous = ordered[i - 1];
    const current = ordered[i];
    if (previous.to > current.from || (previous.from === current.from && previous.to === current.to)) return true;
  }
  return false;
}

function resolveSingleTarget(targetContext: TargetContext, range: SelectionRange): TurtleTarget | undefined {
  const { state, source, nonCodeSpans, tree } = targetContext;
  if (isNonCodePosition(nonCodeSpans, tree, range.from)) return undefined;
  const span = locateTargetSpan(state, range);
  if (span.from !== range.from && isNonCodePosition(nonCodeSpans, tree, span.from)) return undefined;
  if (!matchesTargetPrefix(targetContext, span.from, range.from)) return undefined;

  const suffixResult = analyzeCallBoundary(targetContext, span);
  if (!suffixResult) return undefined;
  if (
    range.to > suffixResult.callEnd &&
    !trailingSelectionBoundary.test(source.slice(suffixResult.callEnd, range.to))
  ) {
    return undefined;
  }
  return { ...span, suffix: suffixResult.suffix };
}

function matchesTargetPrefix(targetContext: TargetContext, from: number, pos: number): boolean {
  const { source, maskedDoc, tree, constructorCall, isTurtleVariable } = targetContext;
  if (constructorCall) return isAfterNewKeyword(maskedDoc, tree, from);
  const receiver = memberReceiverAt(source, maskedDoc, tree, from);
  if (!receiver) return false;
  const node = tree?.resolveInner(from, -1);
  return Boolean(node && isTurtleVariable(node, from, pos, receiver));
}

function memberReceiverAt(source: string, maskedDoc: string, tree: SyntaxTree | null, pos: number): string | undefined {
  const dotEnd = skipWhitespaceBackward(maskedDoc, pos);
  if (dotEnd === 0 || maskedDoc[dotEnd - 1] !== '.') return undefined;
  const receiverEnd = skipWhitespaceBackward(maskedDoc, dotEnd - 1);
  if (receiverEnd === 0) return undefined;
  const receiverNode = tree?.resolveInner(receiverEnd, -1);
  if (
    !receiverNode ||
    (receiverNode.name !== 'Identifier' && receiverNode.name !== 'TypeName') ||
    receiverNode.to !== receiverEnd
  ) {
    return undefined;
  }
  const beforeName = skipWhitespaceBackward(maskedDoc, receiverNode.from);
  if (beforeName > 0 && maskedDoc[beforeName - 1] === '.') return undefined;
  return source.slice(receiverNode.from, receiverNode.to);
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
  const { source, maskedDoc, constructorCall } = targetContext;
  const afterName = skipTrivia(source, span.to);
  if (!afterName) return undefined;
  const { index: nextPos, hasNewline } = afterName;
  const nextChar = source[nextPos];

  if (nextChar === '(') {
    return analyzeParenthesizedFollower(targetContext, span.to, nextPos, hasNewline);
  }
  if (nextChar === '[') {
    if (!constructorCall) return undefined;
    return { suffix: '', callEnd: matchArrayDimensionsEnd(source, maskedDoc, nextPos, span.to) };
  }
  if (nextChar && /[\p{L}\p{N}\p{Pc}\p{Sc}【]/u.test(nextChar)) {
    if (!hasNewline) return undefined;
    if (span.name.length === 0 && looksLikeWrappedCallName(targetContext, span.from, nextPos)) {
      return undefined;
    }
    return { suffix: '()', callEnd: span.to };
  }
  if (nextChar && invalidPostCallOp.test(source.slice(nextPos, nextPos + 4))) return undefined;
  return { suffix: '()', callEnd: span.to };
}

function analyzeParenthesizedFollower(
  targetContext: TargetContext,
  nameEnd: number,
  openIndex: number,
  hasNewline: boolean
): { suffix: string; callEnd: number } | undefined {
  const { source, maskedDoc, tree, constructorCall } = targetContext;
  const balanced = matchBalanced(maskedDoc, openIndex, '(');
  if (!hasNewline) {
    return { suffix: '', callEnd: balanced ? balanced.closeIndex + 1 : nameEnd };
  }
  if (!balanced) return undefined;

  const inside = skipTrivia(source, openIndex + 1);
  if (!inside) return undefined;
  if (
    inside.index === balanced.closeIndex ||
    hasTopLevelArgumentComma(tree, openIndex, balanced.closeIndex, balanced.hasTopLevelComma)
  ) {
    return { suffix: '', callEnd: balanced.closeIndex + 1 };
  }

  const afterParen = skipTrivia(source, balanced.closeIndex + 1);
  if (!afterParen) return undefined;
  const tail = source.slice(afterParen.index, afterParen.index + 4);
  if (parenthesizedStatementOp.test(tail)) {
    return { suffix: '()', callEnd: nameEnd };
  }
  if (tail.startsWith('.')) {
    return constructorCall ? undefined : { suffix: '()', callEnd: nameEnd };
  }
  return { suffix: '', callEnd: balanced.closeIndex + 1 };
}

function hasTopLevelArgumentComma(
  tree: SyntaxTree | null,
  openIndex: number,
  closeIndex: number,
  fallback: boolean
): boolean {
  const parenNode = tree?.resolveInner(openIndex, 1);
  for (let current = parenNode?.parent; current; current = current.parent) {
    if (current.from === openIndex && current.to === closeIndex + 1 && current.name === 'ArgumentList') {
      return Boolean(current.getChild(','));
    }
    if (current.from < openIndex) break;
  }
  return fallback;
}

function matchArrayDimensionsEnd(source: string, maskedDoc: string, start: number, fallbackEnd: number): number {
  let end = fallbackEnd;
  let cursor = start;
  while (source[cursor] === '[') {
    const matched = matchBalanced(maskedDoc, cursor, '[');
    if (!matched) break;
    end = matched.closeIndex + 1;
    const afterDimension = skipTrivia(source, end);
    if (!afterDimension || source[afterDimension.index] !== '[') break;
    cursor = afterDimension.index;
  }
  return end;
}

function looksLikeWrappedCallName(targetContext: TargetContext, targetFrom: number, nameStart: number): boolean {
  const { source, tree, constructorCall, candidateLabels } = targetContext;
  const rest = source.slice(nameStart, nameStart + 250);
  const name = leadingPlaceholder.exec(rest)?.[0] ?? identifier.exec(rest)![0];
  if (!name) return false;
  if (constructorCall) {
    if (hasWrappedCreationType(tree, targetFrom, nameStart)) return true;
    if (!leadingPlaceholder.test(name)) return false;
  } else if (!leadingPlaceholder.test(name)) {
    const nextNode = tree?.resolveInner(nameStart, 1);
    if (nextNode?.name !== 'Identifier') return false;
    if (!candidateLabels.some((label) => label.startsWith(name))) return false;
  }
  const after = skipTrivia(source, nameStart + name.length);
  if (!after) return true;
  const follower = source[after.index];
  return follower === '(' || (constructorCall && follower === '[');
}

function hasWrappedCreationType(tree: SyntaxTree | null, targetFrom: number, nameStart: number): boolean {
  const nextNode = tree?.resolveInner(nameStart, 1);
  for (let current: SyntaxNode | null | undefined = nextNode; current; current = current.parent) {
    if (current.from >= targetFrom) continue;
    if (current.name === 'ObjectCreationExpression') return Boolean(current.getChild('ArgumentList'));
    if (current.name === 'ArrayCreationExpression') return Boolean(current.getChild('Dimension'));
    break;
  }
  return false;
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

function matchBalanced(
  maskedDoc: string,
  openIndex: number,
  openChar: '(' | '['
): { closeIndex: number; hasTopLevelComma: boolean } | undefined {
  const stack: string[] = [];
  let hasTopLevelComma = false;
  for (let i = openIndex; i < maskedDoc.length; i += 1) {
    const ch = maskedDoc[i];
    if (ch in matchingCloser) {
      stack.push(matchingCloser[ch]);
    } else if (ch === ')' || ch === ']' || ch === '}') {
      if (stack.pop() !== ch) return undefined;
      if (stack.length === 0) return { closeIndex: i, hasTopLevelComma };
    } else if (ch === ',' && openChar === '(' && stack.length === 1) {
      hasTopLevelComma = true;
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
