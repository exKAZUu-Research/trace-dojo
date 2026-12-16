/* oxlint-disable unicorn/no-null -- CodeMirror syntax trees and nodes use null. */
import type { ensureSyntaxTree } from '@codemirror/language';
import type { EditorState, SelectionRange } from '@codemirror/state';

import { maskJavaNonCode } from './javaSource';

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
  maskedDoc: string;
  tree: SyntaxTree | null;
  constructorCall: boolean;
  candidateLabels: readonly string[];
  isTurtleVariable: TurtleVariablePredicate;
}

interface TargetContext extends ResolveTurtleTargetsOptions {
  source: string;
}

const identifierChar = /[\p{L}\p{N}\p{M}_$]/u;
const identifier = /[\p{L}\p{N}\p{M}_$]*/u;
const placeholder = /【[1-9]\d*】/g;
const leadingPlaceholder = /^【[1-9]\d*】/;
const memberReceiver = /([\p{L}_$][\p{L}\p{N}\p{M}_$]*)\s*\.\s*$/u;
const trailingDot = /\.\s*$/;
const newKeyword = /\bnew\s+$/;
const parenthesizedStatementOp = /^(?:\+\+|--|=(?!=)|[+\-*/%&|^]=|<<=|>>=|>>>=|\[)/;
const invalidPostCallOp = /^(?:\+\+|--|=(?!=)|[+\-*/%&|^]=|<<=|>>=|>>>=|\/)/;
const trailingSelectionBoundary = /^\s*;?\s*$/;
const triviaChunk = /[ \t\f]+|\r\n|\r|\n|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//y;
const matchingCloser: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

export function isNonCodePosition(state: EditorState, tree: SyntaxTree | null, pos: number): boolean {
  if (!maskJavaNonCode(state.sliceDoc(0, pos) + 'x').endsWith('x')) return true;
  const node = tree?.resolveInner(pos, -1);
  for (let current: SyntaxNode | null | undefined = node; current; current = current.parent) {
    if (current.name === 'BlockComment' && current.to === pos) continue;
    if (/Comment|StringLiteral|CharacterLiteral|TextBlock/.test(current.name)) return true;
  }
  return false;
}

export function isAfterNewKeyword(maskedDoc: string, tree: SyntaxTree | null, pos: number): boolean {
  const keyword = newKeyword.exec(maskedDoc.slice(0, pos));
  return Boolean(keyword && tree?.resolveInner(keyword.index + 1).name === 'new');
}

export function isMemberAccessPrefix(maskedBefore: string): boolean {
  return trailingDot.test(maskedBefore);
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
  const filterTo = range.empty ? from : Math.min(Math.max(range.to, from), to);
  return { from, to, filterTo, name, prefix: state.sliceDoc(from, filterTo) };
}

export function resolveTurtleTargets(options: ResolveTurtleTargetsOptions): TurtleTarget[] | undefined {
  const targetContext: TargetContext = {
    ...options,
    source: options.state.doc.toString(),
  };
  const { state } = options;
  const mainTarget = resolveSingleTarget(targetContext, state.selection.main);
  if (!mainTarget) return undefined;

  const targets: TurtleTarget[] = [];
  for (const range of state.selection.ranges) {
    const target = range === state.selection.main ? mainTarget : resolveSingleTarget(targetContext, range);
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
  const { state, source, tree } = targetContext;
  if (isNonCodePosition(state, tree, range.from)) return undefined;
  const span = locateTargetSpan(state, range);
  if (span.from !== range.from && isNonCodePosition(state, tree, span.from)) return undefined;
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
  const { maskedDoc, tree, constructorCall, isTurtleVariable } = targetContext;
  if (constructorCall) return isAfterNewKeyword(maskedDoc, tree, from);
  const maskedBefore = maskedDoc.slice(0, from);
  const receiver = memberReceiver.exec(maskedBefore);
  if (!receiver || trailingDot.test(maskedBefore.slice(0, receiver.index))) return false;
  const node = tree?.resolveInner(from, -1);
  return Boolean(node && isTurtleVariable(node, from, pos, receiver[1]));
}

function analyzeCallBoundary(
  targetContext: TargetContext,
  span: TargetSpan
): { suffix: string; callEnd: number } | undefined {
  const { source, maskedDoc, constructorCall, candidateLabels } = targetContext;
  const afterName = skipTrivia(source, span.to);
  if (!afterName) return undefined;
  const { index: nextPos, hasNewline } = afterName;
  const nextChar = source[nextPos];

  if (nextChar === '(') {
    return analyzeParenthesizedFollower(source, maskedDoc, span.to, nextPos, hasNewline, constructorCall);
  }
  if (nextChar === '[') {
    if (!constructorCall) return undefined;
    return { suffix: '', callEnd: matchArrayDimensionsEnd(source, maskedDoc, nextPos, span.to) };
  }
  if (nextChar && /[\p{L}\p{N}_$【]/u.test(nextChar)) {
    if (!hasNewline) return undefined;
    if (span.name.length === 0 && looksLikeWrappedCallName(source, nextPos, constructorCall, candidateLabels)) {
      return undefined;
    }
    return { suffix: '()', callEnd: span.to };
  }
  if (nextChar && invalidPostCallOp.test(source.slice(nextPos))) return undefined;
  return { suffix: '()', callEnd: span.to };
}

function analyzeParenthesizedFollower(
  source: string,
  maskedDoc: string,
  nameEnd: number,
  openIndex: number,
  hasNewline: boolean,
  constructorCall: boolean
): { suffix: string; callEnd: number } | undefined {
  const balanced = matchBalanced(maskedDoc, openIndex, '(');
  if (!hasNewline) {
    return { suffix: '', callEnd: balanced ? balanced.closeIndex + 1 : nameEnd };
  }
  if (!balanced) return undefined;

  const inside = skipTrivia(source, openIndex + 1);
  if (!inside) return undefined;
  if (inside.index === balanced.closeIndex || balanced.hasTopLevelComma) {
    return { suffix: '', callEnd: balanced.closeIndex + 1 };
  }

  const afterParen = skipTrivia(source, balanced.closeIndex + 1);
  if (!afterParen) return undefined;
  const tail = source.slice(afterParen.index);
  if (parenthesizedStatementOp.test(tail)) {
    return { suffix: '()', callEnd: nameEnd };
  }
  if (tail.startsWith('.')) {
    return constructorCall ? undefined : { suffix: '()', callEnd: nameEnd };
  }
  return { suffix: '', callEnd: balanced.closeIndex + 1 };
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

function looksLikeWrappedCallName(
  source: string,
  nameStart: number,
  constructorCall: boolean,
  candidateLabels: readonly string[]
): boolean {
  const rest = source.slice(nameStart);
  const name = leadingPlaceholder.exec(rest)?.[0] ?? identifier.exec(rest)![0];
  if (!name) return false;
  if (!leadingPlaceholder.test(name) && !candidateLabels.some((label) => label.startsWith(name))) return false;
  const after = skipTrivia(source, nameStart + name.length);
  if (!after) return true;
  const follower = source[after.index];
  return follower === '(' || (constructorCall && follower === '[');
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
