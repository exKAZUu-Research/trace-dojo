import type { Node } from '@willbooster/web-tree-sitter';

import { argumentListChanges } from './argumentListChanges';
import type { Selector } from './types';

/** Records a candidate range: a node, or the run of its children from `start` to `end`, in the given role. */
export type RangeEmitter<Role extends string> = (
  node: Node | null | undefined,
  role?: Role,
  start?: number,
  end?: number
) => void;
type SharedRole = 'expression' | 'keyword' | 'arguments' | 'statement';

export function meaningfulChildren(node: Node): Node[] {
  return node.namedChildren.filter((child): child is Node => !!child && child.type !== 'comment');
}

export function keywords(node: Node | null, emit: RangeEmitter<SharedRole>, words: string[]): void {
  for (const child of node?.children ?? [])
    if (child && !child.isNamed && words.includes(child.text)) emit(child, 'keyword');
}

export function fields(node: Node, emit: RangeEmitter<SharedRole>, names: string[]): void {
  for (const name of names) {
    const parts = node.childrenForFieldName(name);
    if (parts.length > 1) emit(node, 'expression', parts[0].startIndex, parts.at(-1)!.endIndex);
    else emit(parts[0]);
  }
}

export function operandStatement(node: Node, emit: RangeEmitter<SharedRole>): void {
  emit(node, 'statement');
  for (const child of meaningfulChildren(node)) emit(child);
}

export function emitArguments(node: Node, emit: RangeEmitter<SharedRole>): void {
  const args = node.childForFieldName('arguments');
  if (!args) return;
  const children = meaningfulChildren(args);
  for (const child of children) emit(child);
  if (children.length > 0) emit(args, 'arguments', children[0].startIndex, children.at(-1)!.endIndex);
}

/** The whole call with one argument missing or two swapped. */
export function callArgumentChanges(call: Node): string[] {
  const args = call.childForFieldName('arguments');
  if (!args) return [];
  return argumentChanges(args, args.text.slice(1, -1)).map(
    (value) =>
      call.text.slice(0, args.startIndex + 1 - call.startIndex) +
      value +
      call.text.slice(args.endIndex - 1 - call.startIndex)
  );
}

export function argumentChanges(args: Node, text: string): string[] {
  return argumentListChanges(
    meaningfulChildren(args).map((child) => child.text),
    text
  );
}

/** Off-by-one and count mistakes on a small decimal integer, negative only once arithmetic has been learned. */
export function integerChanges(text: string, learned: readonly Selector[]): string[] {
  if (!/^\d+$/.test(text)) return [];
  const n = Number(text);
  if (!Number.isSafeInteger(n)) return [];
  return [n + 1, n - 1, 0, 1, 2].filter((value) => value >= 0 || learned.includes('arithmeticOperator')).map(String);
}

/** Whether `test` holds for a node and all its named descendants, without looking inside opaque ones. */
export function everyNode(node: Node, test: (node: Node) => boolean, isOpaque: (node: Node) => boolean): boolean {
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (!test(current)) return false;
    if (!isOpaque(current)) for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return true;
}
