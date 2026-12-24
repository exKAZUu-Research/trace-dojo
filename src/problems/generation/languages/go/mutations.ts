import type { Node } from '@willbooster/web-tree-sitter';

import { argumentChanges, callArgumentChanges, everyNode, integerChanges } from '../../syntaxRanges';
import type { Selector } from '../../types';
import {
  constructorNames,
  declaredCallables,
  isConstruction,
  isInLoop,
  isVariableUse,
  structNames,
  visibleNames,
} from './sourceFacts';

const TURTLE_METHODS = [
  ['Forward', 'Backward', 'TurnLeft', 'TurnRight'],
  ['前に進む', '後に戻る', '左を向く', '右を向く'],
];
export type Role = 'expression' | 'operator' | 'keyword' | 'type' | 'name' | 'arguments' | 'statement';

export const operatorFamilies = {
  arithmeticOperator: ['+', '-', '*', '/', '%'],
  comparisonOperator: ['<', '<=', '>', '>=', '==', '!='],
  logicalOperator: ['&&', '||', '!'],
  assignmentOperator: ['=', '+=', '-=', '*=', '/=', '%='],
  updateOperator: ['++', '--'],
} as const;
export type OperatorSelector = keyof typeof operatorFamilies;
const ALTERNATIVES: Record<string, string[]> = {
  '+': ['-', '*'],
  '-': ['+', '*'],
  '*': ['+', '/'],
  '/': ['*', '%'],
  '%': ['/', '*'],
  '<': ['<=', '>'],
  '<=': ['<', '>='],
  '>': ['>=', '<'],
  '>=': ['>', '<='],
  '==': ['!='],
  '!=': ['=='],
  '&&': ['||'],
  '||': ['&&'],
  '!': [''],
  '=': ['+=', '-='],
  '+=': ['-=', '='],
  '-=': ['+=', '='],
  '*=': ['/=', '='],
  '/=': ['*=', '='],
  '%=': ['/=', '='],
  '++': ['--'],
  '--': ['++'],
};
export const OPERATOR_NODES = new Set([
  'binary_expression',
  'unary_expression',
  'assignment_statement',
  'inc_statement',
  'dec_statement',
]);
const BIT_OPERATORS = new Set(['&', '|', '^', '&^', '<<', '>>']);

export function operatorFamily(text: string): OperatorSelector | undefined {
  return (Object.keys(operatorFamilies) as OperatorSelector[]).find((key) =>
    (operatorFamilies[key] as readonly string[]).includes(text)
  );
}

/**
 * Each edit has its own learning prerequisites, independent of which selector exposed the range.
 * An edit that Go rejects at compile time, such as one that leaves a variable unused or mixes types, is left for the
 * interpreter to discard.
 */
export function replacementsFor(node: Node, role: Role, text: string, learned: readonly Selector[]): string[] {
  if (role === 'operator') return operatorReplacements(node, learned);
  if (role === 'keyword') return keywordChanges(node, learned);
  if (role === 'type')
    return learned.includes('construction') ? constructions(node).filter((name) => name !== text) : [];
  if (role === 'name') return nameChanges(node, text, learned);
  if (!operatorsLearned(node, learned)) return [];
  if (role === 'statement') return [];
  if (role === 'arguments') return invocationLearned(node.parent, learned) ? argumentChanges(node, text) : [];
  return [...new Set(expressionChanges(node, learned))].filter((value) => value !== text);
}

function operatorReplacements(token: Node, learned: readonly Selector[]): string[] {
  const family = operatorFamily(token.text);
  if (!family || !learned.includes(family)) return [];
  if (token.parent?.type === 'unary_expression') return token.text === '-' ? ['+'] : token.text === '!' ? [''] : [];
  if (family === 'assignmentOperator' && !learned.includes('arithmeticOperator')) return [];
  return ALTERNATIVES[token.text] ?? [];
}

function expressionChanges(node: Node, learned: readonly Selector[]): string[] {
  const results: string[] = [];
  if (learned.includes('literal')) results.push(...literalChanges(node, learned));
  if (learned.includes('variableReference') && node.type === 'identifier' && isVariableUse(node))
    results.push(...visibleNames(node));
  if (learned.includes('logicalOperator')) results.push(...logicalChanges(node));
  if (invocationLearned(node, learned)) results.push(...callArgumentChanges(node));
  if (learned.includes('array') && node.type === 'index_expression') results.push(...swappedIndices(node));
  return results;
}

/** Off-by-one and count mistakes on small decimal integers, and swapped truth values. */
function literalChanges(node: Node, learned: readonly Selector[]): string[] {
  if (node.type === 'true' || node.type === 'false') return [node.type === 'true' ? 'false' : 'true'];
  return node.type === 'int_literal' ? integerChanges(node.text, learned) : [];
}

// code-gauge-allow duplicateLines -- Each language reads the operators and operands of its own grammar.
/** Dropping one side of `&&`/`||`, or a `!`, tests Boolean reasoning. */
function logicalChanges(node: Node): string[] {
  const operator = node.childForFieldName('operator')?.text;
  if (node.type === 'binary_expression' && (operator === '&&' || operator === '||')) {
    const left = node.childForFieldName('left'),
      right = node.childForFieldName('right');
    return left && right ? [left.text, right.text] : [];
  }
  if (node.type === 'unary_expression' && operator === '!') {
    const operand = node.childForFieldName('operand');
    return operand ? [operand.text] : [];
  }
  return [];
}

function swappedIndices(node: Node): string[] {
  const inner = node.childForFieldName('operand');
  const index = node.childForFieldName('index');
  const innerValue = inner?.type === 'index_expression' ? inner.childForFieldName('operand') : undefined;
  const innerIndex = inner?.type === 'index_expression' ? inner.childForFieldName('index') : undefined;
  return innerValue && innerIndex && index ? [`${innerValue.text}[${index.text}][${innerIndex.text}]`] : [];
}

function constructions(node: Node): string[] {
  return node.parent?.type === 'composite_literal' ? structNames(node) : constructorNames(node);
}

/** A turtle movement confused with another, or a call of a function or method the program declares. */
function nameChanges(node: Node, text: string, learned: readonly Selector[]): string[] {
  if (!learned.includes('call')) return [];
  const turtle = TURTLE_METHODS.find((group) => group.includes(text));
  if (turtle) return turtle.filter((value) => value !== text);
  if (!learned.includes('return')) return [];
  return declaredCallables(node).filter((value) => value !== text && !constructorNames(node).includes(value));
}

/** `break` and `continue` swap in loops; `fallthrough` and the `*` of a pointer receiver may go missing. */
function keywordChanges(node: Node, learned: readonly Selector[]): string[] {
  if (node.text === 'fallthrough') return learned.includes('switch') ? [''] : [];
  if (node.text === '*') return learned.includes('modifier') ? [''] : [];
  if (!learned.includes('break') || !learned.includes('continue') || !['break', 'continue'].includes(node.text))
    return [];
  return isInLoop(node) ? [node.text === 'break' ? 'continue' : 'break'] : [];
}

function invocationLearned(node: Node | null | undefined, learned: readonly Selector[]): boolean {
  return !!node && node.type === 'call_expression' && learned.includes(isConstruction(node) ? 'construction' : 'call');
}

/** Parent-range edits cannot bypass operator permissions by removing or rewriting an unlearned child. */
function operatorsLearned(node: Node, learned: readonly Selector[]): boolean {
  return everyNode(
    node,
    (current) => nodeOperatorsLearned(current, learned),
    () => false
  );
}

function nodeOperatorsLearned(node: Node, learned: readonly Selector[]): boolean {
  if (!OPERATOR_NODES.has(node.type)) return true;
  return node.children.every((child) => {
    if (!child || child.isNamed) return true;
    if (node.type === 'binary_expression' && BIT_OPERATORS.has(child.text)) return false;
    const family = operatorFamily(child.text);
    return !family || learned.includes(family);
  });
}
