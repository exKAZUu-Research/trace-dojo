import type { Node } from '@willbooster/web-tree-sitter';

import { argumentListChanges } from '../../argumentListChanges';
import type { Selector } from '../../types';
import {
  callArguments,
  errorNames,
  isConstruction,
  isInLoop,
  isVariableUse,
  meaningfulChildren,
  typeNames,
  visibleNames,
} from './sourceFacts';

const TURTLE_METHODS = [
  ['forward', 'backward', 'turnLeft', 'turnRight'],
  ['@"前に進む"', '@"後に戻る"', '@"左を向く"', '@"右を向く"'],
];
export type Role = 'expression' | 'operator' | 'keyword' | 'type' | 'name' | 'arguments' | 'statement';

export const operatorFamilies = {
  arithmeticOperator: ['+', '-', '*', '/', '%'],
  comparisonOperator: ['<', '<=', '>', '>=', '==', '!='],
  logicalOperator: ['and', 'or', '!'],
  assignmentOperator: ['=', '+=', '-=', '*=', '/=', '%='],
} as const;
export type OperatorSelector = keyof typeof operatorFamilies;
const ALTERNATIVES: Record<string, string[]> = {
  '+': ['-', '*'],
  '-': ['+', '*'],
  '*': ['+', '-'],
  '/': ['*', '%'],
  '%': ['/', '*'],
  '<': ['<=', '>'],
  '<=': ['<', '>='],
  '>': ['>=', '<'],
  '>=': ['>', '<='],
  '==': ['!='],
  '!=': ['=='],
  and: ['or'],
  or: ['and'],
  '!': [''],
  '=': ['+=', '-='],
  '+=': ['-=', '='],
  '-=': ['+=', '='],
  '*=': ['+=', '='],
  '/=': ['*=', '='],
  '%=': ['/=', '='],
};
const OPERATOR_NODES = new Set(['binary_expression', 'unary_expression', 'assignment_expression']);
const UNLEARNED_OPERATORS = new Set(['&', '|', '^', '~', '<<', '>>', '++', '**', '+%', '-%', '*%', '+|', '-|', '*|']);

export function operatorFamily(text: string): OperatorSelector | undefined {
  return (Object.keys(operatorFamilies) as OperatorSelector[]).find((key) =>
    (operatorFamilies[key] as readonly string[]).includes(text)
  );
}

/**
 * Each edit has its own learning prerequisites, independent of which selector exposed the range.
 * An edit that no longer compiles, such as one that leaves a variable unused, is left for the compiler to reject.
 */
export function replacementsFor(node: Node, role: Role, text: string, learned: readonly Selector[]): string[] {
  if (role === 'operator') return operatorReplacements(node, learned);
  if (role === 'keyword') return jumpChanges(node, learned);
  if (role === 'type') return learned.includes('construction') ? typeNames(node).filter((name) => name !== text) : [];
  if (role === 'name') return methodChanges(text, learned);
  if (!operatorsLearned(node, learned)) return [];
  if (role === 'statement') return [];
  if (role === 'arguments') return invocationLearned(node, learned) ? argumentChanges(node, text) : [];
  return [...new Set(expressionChanges(node, learned))].filter((value) => value !== text);
}

function operatorReplacements(token: Node, learned: readonly Selector[]): string[] {
  const family = operatorFamily(token.text);
  if (!family || !learned.includes(family)) return [];
  if (token.parent?.type === 'unary_expression') return token.text === '!' ? [''] : [];
  if (family === 'assignmentOperator' && !learned.includes('arithmeticOperator')) return [];
  return ALTERNATIVES[token.text] ?? [];
}

function expressionChanges(node: Node, learned: readonly Selector[]): string[] {
  const results: string[] = [];
  if (learned.includes('literal')) results.push(...literalChanges(node, learned));
  if (learned.includes('variableReference') && isVariableUse(node)) results.push(...visibleNames(node));
  if (learned.includes('logicalOperator')) results.push(...logicalChanges(node));
  if (invocationLearned(node, learned)) results.push(...invocationChanges(node));
  if (learned.includes('array') && node.type === 'index_expression') results.push(...swappedIndices(node));
  if (learned.includes('throw') && node.type === 'error_type') results.push(...errorChanges(node));
  return results;
}

/** Off-by-one and count mistakes on small decimal integers, and swapped truth values. */
function literalChanges(node: Node, learned: readonly Selector[]): string[] {
  if (node.type === 'boolean') return [node.text === 'true' ? 'false' : 'true'];
  if (node.type !== 'integer' || !/^\d+$/.test(node.text)) return [];
  const n = Number(node.text);
  if (!Number.isSafeInteger(n)) return [];
  return [n + 1, n - 1, 0, 1, 2].filter((value) => value >= 0 || learned.includes('arithmeticOperator')).map(String);
}

/** Dropping one side of `and`/`or`, or a `!`, tests Boolean reasoning. */
function logicalChanges(node: Node): string[] {
  if (node.type === 'binary_expression' && ['and', 'or'].includes(node.childForFieldName('operator')?.text ?? '')) {
    const left = node.childForFieldName('left'),
      right = node.childForFieldName('right');
    return left && right ? [left.text, right.text] : [];
  }
  if (node.type === 'unary_expression' && node.childForFieldName('operator')?.text === '!') {
    const operand = node.childForFieldName('argument');
    return operand ? [operand.text] : [];
  }
  return [];
}

function swappedIndices(node: Node): string[] {
  const inner = node.childForFieldName('object');
  const index = node.childForFieldName('index');
  const innerValue = inner?.type === 'index_expression' ? inner.childForFieldName('object') : undefined;
  const innerIndex = inner?.type === 'index_expression' ? inner.childForFieldName('index') : undefined;
  return innerValue && innerIndex && index ? [`${innerValue.text}[${index.text}][${innerIndex.text}]`] : [];
}

function errorChanges(node: Node): string[] {
  const name = meaningfulChildren(node).find((child) => child.type === 'identifier')?.text;
  return errorNames(node)
    .filter((other) => other !== name)
    .map((other) => `error.${other}`);
}

function methodChanges(text: string, learned: readonly Selector[]): string[] {
  if (!learned.includes('call')) return [];
  return (TURTLE_METHODS.find((group) => group.includes(text)) ?? []).filter((value) => value !== text);
}

function jumpChanges(node: Node, learned: readonly Selector[]): string[] {
  if (!learned.includes('break') || !learned.includes('continue') || !['break', 'continue'].includes(node.text))
    return [];
  return isInLoop(node) ? [node.text === 'break' ? 'continue' : 'break'] : [];
}

function invocationLearned(node: Node, learned: readonly Selector[]): boolean {
  return node.type === 'call_expression' && learned.includes(isConstruction(node) ? 'construction' : 'call');
}

function invocationChanges(node: Node): string[] {
  const args = callArguments(node);
  if (args.length === 0) return [];
  const start = args[0].startIndex - node.startIndex;
  const end = args.at(-1)!.endIndex - node.startIndex;
  return argumentChanges(node, node.text.slice(start, end)).map(
    (value) => node.text.slice(0, start) + value + node.text.slice(end)
  );
}

function argumentChanges(call: Node, text: string): string[] {
  return argumentListChanges(
    callArguments(call).map((child) => child.text),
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
    if (UNLEARNED_OPERATORS.has(child.text)) return false;
    const family = operatorFamily(child.text);
    return !family || learned.includes(family);
  });
}
