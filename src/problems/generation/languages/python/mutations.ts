import type { Node } from '@willbooster/web-tree-sitter';

import { argumentListChanges } from '../../argumentListChanges';
import type { Selector } from '../../types';
import { classNames, isConstruction, isInLoop, isVariableUse, meaningfulChildren, visibleNames } from './sourceFacts';

const TURTLE_METHODS = [
  ['forward', 'backward', 'turnLeft', 'turnRight'],
  ['前に進む', '後に戻る', '左を向く', '右を向く'],
];
export type Role = 'expression' | 'operator' | 'keyword' | 'type' | 'name' | 'arguments' | 'statement';

export const operatorFamilies = {
  arithmeticOperator: ['+', '-', '*', '/', '//', '%'],
  comparisonOperator: ['<', '<=', '>', '>=', '==', '!='],
  logicalOperator: ['and', 'or', 'not'],
  assignmentOperator: ['=', '+=', '-=', '*=', '/=', '//=', '%='],
} as const;
export type OperatorSelector = keyof typeof operatorFamilies;
const ALTERNATIVES: Record<string, string[]> = {
  '+': ['-', '*'],
  '-': ['+', '*'],
  '*': ['+', '//'],
  '/': ['*', '+'],
  '//': ['*', '%'],
  '%': ['//', '*'],
  '<': ['<=', '>'],
  '<=': ['<', '>='],
  '>': ['>=', '<'],
  '>=': ['>', '<='],
  '==': ['!='],
  '!=': ['=='],
  and: ['or'],
  or: ['and'],
  not: [''],
  '=': ['+=', '-='],
  '+=': ['-=', '='],
  '-=': ['+=', '='],
  '*=': ['//=', '='],
  '/=': ['*=', '='],
  '//=': ['*=', '='],
  '%=': ['//=', '='],
};
const OPERATOR_NODES = new Set([
  'binary_operator',
  'comparison_operator',
  'boolean_operator',
  'not_operator',
  'unary_operator',
  'augmented_assignment',
]);

export function operatorFamily(text: string): OperatorSelector | undefined {
  return (Object.keys(operatorFamilies) as OperatorSelector[]).find((key) =>
    (operatorFamilies[key] as readonly string[]).includes(text)
  );
}

/**
 * Each edit has its own learning prerequisites, independent of which selector exposed the range.
 * Python has no static types, so an edit that breaks a program at run time is left for the interpreter to reject.
 */
export function replacementsFor(node: Node, role: Role, text: string, learned: readonly Selector[]): string[] {
  if (role === 'operator') return operatorReplacements(node, learned);
  if (role === 'keyword') return jumpChanges(node, learned);
  if (role === 'type') return learned.includes('construction') ? classNames(node).filter((name) => name !== text) : [];
  if (role === 'name') return methodChanges(node, text, learned);
  if (!operatorsLearned(node, learned)) return [];
  if (role === 'statement') return [];
  if (role === 'arguments') return invocationLearned(node.parent, learned) ? argumentChanges(node, text) : [];
  return [...new Set(expressionChanges(node, learned))].filter((value) => value !== text);
}

function operatorReplacements(token: Node, learned: readonly Selector[]): string[] {
  const family = operatorFamily(token.text);
  if (!family || !learned.includes(family)) return [];
  if (token.parent?.type === 'unary_operator') return token.text === '-' ? ['+'] : [];
  if (family === 'assignmentOperator' && !learned.includes('arithmeticOperator')) return [];
  return ALTERNATIVES[token.text] ?? [];
}

function expressionChanges(node: Node, learned: readonly Selector[]): string[] {
  const results: string[] = [];
  if (learned.includes('literal')) results.push(...literalChanges(node, learned));
  if (learned.includes('variableReference') && node.type === 'identifier' && isVariableUse(node))
    results.push(...visibleNames(node));
  if (learned.includes('logicalOperator')) results.push(...logicalChanges(node));
  if (invocationLearned(node, learned)) results.push(...invocationChanges(node));
  if (learned.includes('array') && node.type === 'subscript') results.push(...swappedIndices(node));
  return results;
}

/** Off-by-one and count mistakes on small decimal integers, and swapped truth values. */
function literalChanges(node: Node, learned: readonly Selector[]): string[] {
  if (node.type === 'true' || node.type === 'false') return [node.type === 'true' ? 'False' : 'True'];
  if (node.type !== 'integer' || !/^\d+$/.test(node.text)) return [];
  const n = Number(node.text);
  if (!Number.isSafeInteger(n)) return [];
  return [n + 1, n - 1, 0, 1, 2].filter((value) => value >= 0 || learned.includes('arithmeticOperator')).map(String);
}

/** Dropping one side of `and`/`or`, or a `not`, tests Boolean reasoning. */
function logicalChanges(node: Node): string[] {
  if (node.type === 'boolean_operator') {
    const left = node.childForFieldName('left'),
      right = node.childForFieldName('right');
    return left && right ? [left.text, right.text] : [];
  }
  if (node.type === 'not_operator') {
    const operand = node.childForFieldName('argument');
    return operand ? [operand.text] : [];
  }
  return [];
}

function swappedIndices(node: Node): string[] {
  const inner = node.childForFieldName('value');
  const index = node.childForFieldName('subscript');
  const innerValue = inner?.type === 'subscript' ? inner.childForFieldName('value') : undefined;
  const innerIndex = inner?.type === 'subscript' ? inner.childForFieldName('subscript') : undefined;
  return innerValue && innerIndex && index ? [`${innerValue.text}[${index.text}][${innerIndex.text}]`] : [];
}

function methodChanges(node: Node, text: string, learned: readonly Selector[]): string[] {
  if (!learned.includes('call')) return [];
  return (TURTLE_METHODS.find((group) => group.includes(text)) ?? []).filter((value) => value !== text);
}

function jumpChanges(node: Node, learned: readonly Selector[]): string[] {
  if (!learned.includes('break') || !learned.includes('continue') || !['break', 'continue'].includes(node.text))
    return [];
  return isInLoop(node) ? [node.text === 'break' ? 'continue' : 'break'] : [];
}

function invocationLearned(node: Node | null | undefined, learned: readonly Selector[]): boolean {
  return !!node && node.type === 'call' && learned.includes(isConstruction(node) ? 'construction' : 'call');
}

function invocationChanges(node: Node): string[] {
  const args = node.childForFieldName('arguments');
  if (!args) return [];
  return argumentChanges(args, args.text.slice(1, -1)).map(
    (value) =>
      node.text.slice(0, args.startIndex + 1 - node.startIndex) +
      value +
      node.text.slice(args.endIndex - 1 - node.startIndex)
  );
}

function argumentChanges(node: Node, text: string): string[] {
  return argumentListChanges(
    meaningfulChildren(node).map((child) => child.text),
    text
  );
}

/** Parent-range edits cannot bypass operator permissions by removing or rewriting an unlearned child. */
function operatorsLearned(node: Node, learned: readonly Selector[]): boolean {
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (!nodeOperatorsLearned(current, learned)) return false;
    if (current.type !== 'string') for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return true;
}

function nodeOperatorsLearned(node: Node, learned: readonly Selector[]): boolean {
  if (!OPERATOR_NODES.has(node.type)) return true;
  return node.children.every((child) => {
    if (!child || child.isNamed) return true;
    if (['&', '|', '^', '~', '<<', '>>', '**'].includes(child.text)) return false;
    const family = operatorFamily(child.text);
    return !family || learned.includes(family);
  });
}
