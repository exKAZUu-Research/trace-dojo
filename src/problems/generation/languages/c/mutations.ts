// code-gauge-allow-file duplicateLines -- Each language lists its own operators and the mistakes learners make with them.
import type { Node } from '@willbooster/web-tree-sitter';

import { argumentChanges, callArgumentChanges, everyNode, integerChanges } from '../../syntaxRanges';
import type { Selector } from '../../types';
import { interchangeableNames, isConstruction, isVariableUse, jumpTarget } from './sourceFacts';

const TURTLE_FUNCTIONS = [
  ['forward', 'backward', 'turnLeft', 'turnRight'],
  ['前に進む', '後に戻る', '左を向く', '右を向く'],
];
export type Role = 'expression' | 'operator' | 'keyword' | 'name' | 'arguments' | 'statement';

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
  '=': ['+=', '-='],
  '+=': ['-=', '='],
  '-=': ['+=', '='],
  '*=': ['/=', '='],
  '/=': ['*=', '='],
  '%=': ['/=', '='],
  '++': ['--'],
  '--': ['++'],
};
/** `*` and `&` before an operand make a `pointer_expression`, which is no arithmetic. */
export const OPERATOR_NODES = new Set([
  'binary_expression',
  'unary_expression',
  'assignment_expression',
  'update_expression',
]);
const BIT_OPERATORS = new Set(['&', '|', '^', '~', '<<', '>>']);

export function operatorFamily(text: string): OperatorSelector | undefined {
  return (Object.keys(operatorFamilies) as OperatorSelector[]).find((key) =>
    (operatorFamilies[key] as readonly string[]).includes(text)
  );
}

/**
 * Each edit has its own learning prerequisites, independent of which selector exposed the range.
 * An edit that does not compile or that reads outside an array is left for the interpreter to discard.
 */
export function replacementsFor(node: Node, role: Role, text: string, learned: readonly Selector[]): string[] {
  if (role === 'operator') return operatorReplacements(node, learned);
  if (role === 'keyword') return keywordChanges(node, learned);
  if (role === 'name') return nameChanges(node, text, learned);
  if (role === 'statement' || !operatorsLearned(node, learned)) return [];
  if (role === 'arguments') return invocationLearned(node.parent, learned) ? argumentChanges(node, text) : [];
  return [...new Set(expressionChanges(node, learned))].filter((value) => value !== text);
}

function operatorReplacements(token: Node, learned: readonly Selector[]): string[] {
  const family = operatorFamily(token.text);
  if (!family || !learned.includes(family)) return [];
  if (token.parent?.type === 'unary_expression') return token.text === '-' ? ['+'] : [''];
  if (family === 'assignmentOperator') {
    const value = token.parent?.childForFieldName('right');
    if (!learned.includes('arithmeticOperator') || (value && isTruthValue(value))) return [];
  }
  return ALTERNATIVES[token.text] ?? [];
}

/** Whether an expression gives a truth value, which C would add or subtract without an error. */
function isTruthValue(node: Node): boolean {
  if (node.type === 'true' || node.type === 'false') return true;
  const family = operatorFamily(node.childForFieldName('operator')?.text ?? '');
  return family === 'comparisonOperator' || family === 'logicalOperator';
}

function expressionChanges(node: Node, learned: readonly Selector[]): string[] {
  const results: string[] = [];
  if (learned.includes('literal')) results.push(...literalChanges(node, learned));
  if (learned.includes('variableReference') && node.type === 'identifier' && isVariableUse(node))
    results.push(...interchangeableNames(node));
  if (learned.includes('logicalOperator')) results.push(...logicalChanges(node));
  if (invocationLearned(node, learned)) results.push(...callArgumentChanges(node));
  if (learned.includes('array') && node.type === 'subscript_expression') results.push(...swappedIndices(node));
  return results;
}

/** Off-by-one and count mistakes on small decimal integers, and swapped truth values. */
function literalChanges(node: Node, learned: readonly Selector[]): string[] {
  if (node.type === 'true' || node.type === 'false') return [node.type === 'true' ? 'false' : 'true'];
  return node.type === 'number_literal' ? integerChanges(node.text, learned) : [];
}

/** Dropping one side of `&&`/`||`, or a `!`, tests Boolean reasoning. */
function logicalChanges(node: Node): string[] {
  const operator = node.childForFieldName('operator')?.text;
  if (operator === '&&' || operator === '||')
    return ['left', 'right'].flatMap((side) => node.childForFieldName(side)?.text ?? []);
  return operator === '!' ? [node.childForFieldName('argument')?.text ?? ''] : [];
}

function swappedIndices(node: Node): string[] {
  const inner = node.childForFieldName('argument');
  if (inner?.type !== 'subscript_expression') return [];
  const array = inner.childForFieldName('argument');
  const first = inner.childForFieldName('index');
  const second = node.childForFieldName('index');
  return array && first && second ? [`${array.text}[${second.text}][${first.text}]`] : [];
}

/** A turtle movement confused with another, or a call of a function the program declares. */
function nameChanges(node: Node, text: string, learned: readonly Selector[]): string[] {
  if (!learned.includes('call')) return [];
  const turtle = TURTLE_FUNCTIONS.find((group) => group.includes(text));
  if (turtle) return turtle.filter((value) => value !== text);
  if (!learned.includes('return')) return [];
  return interchangeableNames(node);
}

/** `break` and `continue` swap in loops; the `break` of a `case` and a `static` may go missing. */
function keywordChanges(node: Node, learned: readonly Selector[]): string[] {
  if (node.text === 'static') return learned.includes('modifier') ? [''] : [];
  if (!learned.includes('break') || !learned.includes('continue')) return [];
  if (node.text === 'break') return jumpTarget(node) === 'switch' ? [''] : ['continue'];
  return node.text === 'continue' && jumpTarget(node) === 'loop' ? ['break'] : [];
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
    if (BIT_OPERATORS.has(child.text)) return false;
    const family = operatorFamily(child.text);
    return !family || learned.includes(family);
  });
}
