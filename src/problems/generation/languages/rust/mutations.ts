import type { Node } from '@willbooster/web-tree-sitter';

import type { Selector } from '../../types';
import {
  constructibleTypes,
  declaredCallables,
  descendants,
  isConstruction,
  isInLoop,
  isVariableUse,
  meaningfulChildren,
  siblingVariants,
  visibleNames,
} from './sourceFacts';

const TURTLE_MOVES = ['前に進む', '後に戻る', '左を向く', '右を向く'];
export type Role = 'expression' | 'operator' | 'keyword' | 'type' | 'name' | 'arguments' | 'statement';

export const operatorFamilies = {
  arithmeticOperator: ['+', '-', '*', '/', '%'],
  comparisonOperator: ['<', '<=', '>', '>=', '==', '!='],
  logicalOperator: ['&&', '||', '!'],
  assignmentOperator: ['=', '+=', '-=', '*=', '/=', '%='],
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
};
export const OPERATOR_NODES = new Set([
  'binary_expression',
  'unary_expression',
  'assignment_expression',
  'compound_assignment_expr',
]);
const BIT_OPERATORS = new Set(['&', '|', '^', '<<', '>>']);
const RANGE_OPERATORS = ['..', '..='];

export function operatorFamily(text: string): OperatorSelector | undefined {
  return (Object.keys(operatorFamilies) as OperatorSelector[]).find((key) =>
    (operatorFamilies[key] as readonly string[]).includes(text)
  );
}

/**
 * Each edit has its own learning prerequisites, independent of which selector exposed the range.
 * An edit that Rust rejects at compile time, such as one that mixes types or uses a moved value, is left for the
 * interpreter to discard.
 */
export function replacementsFor(node: Node, role: Role, text: string, learned: readonly Selector[]): string[] {
  if (role === 'operator') return operatorReplacements(node, learned);
  if (role === 'keyword') return keywordChanges(node, learned);
  if (role === 'type')
    return learned.includes('construction') ? constructibleTypes(node).filter((name) => name !== text) : [];
  if (role === 'name') return nameChanges(node, text, learned);
  if (role === 'statement' || !operatorsLearned(node, learned)) return [];
  if (role === 'arguments') return invocationLearned(node.parent, learned) ? argumentChanges(node, text) : [];
  return [...new Set(expressionChanges(node, learned))].filter((value) => value !== text);
}

function operatorReplacements(token: Node, learned: readonly Selector[]): string[] {
  const family = operatorFamily(token.text);
  if (!family || !learned.includes(family)) return [];
  if (token.parent?.type === 'unary_expression') return token.text === '*' ? [] : [''];
  if (family === 'assignmentOperator' && !learned.includes('arithmeticOperator')) return [];
  return ALTERNATIVES[token.text] ?? [];
}

function expressionChanges(node: Node, learned: readonly Selector[]): string[] {
  const results: string[] = [];
  if (learned.includes('literal')) results.push(...literalChanges(node));
  if (learned.includes('variableReference') && node.type === 'identifier' && isVariableUse(node))
    results.push(...visibleNames(node));
  if (learned.includes('logicalOperator')) results.push(...logicalChanges(node));
  if (invocationLearned(node, learned)) results.push(...invocationChanges(node));
  if (learned.includes('array') && node.type === 'index_expression') results.push(...swappedIndices(node));
  if (learned.includes('throw') && node.type === 'scoped_identifier') results.push(...siblingVariants(node));
  return results;
}

/** Off-by-one and count mistakes on small decimal integers, and swapped truth values. */
function literalChanges(node: Node): string[] {
  if (node.type === 'boolean_literal') return [node.text === 'true' ? 'false' : 'true'];
  if (node.type !== 'integer_literal' || !/^\d+$/.test(node.text)) return [];
  const n = Number(node.text);
  if (!Number.isSafeInteger(n)) return [];
  return [n + 1, n - 1, 0, 1, 2].filter((value) => value >= 0).map(String);
}

/** Dropping one side of `&&`/`||`, or a `!`, tests Boolean reasoning. */
function logicalChanges(node: Node): string[] {
  const operator = node.childForFieldName('operator')?.text;
  if (node.type === 'binary_expression' && (operator === '&&' || operator === '||')) {
    const left = node.childForFieldName('left'),
      right = node.childForFieldName('right');
    return left && right ? [left.text, right.text] : [];
  }
  if (node.type === 'unary_expression' && node.text.startsWith('!')) return [meaningfulChildren(node)[0].text];
  return [];
}

function swappedIndices(node: Node): string[] {
  const [inner, index] = meaningfulChildren(node);
  if (inner?.type !== 'index_expression' || !index) return [];
  const [value, innerIndex] = meaningfulChildren(inner);
  return [`${value.text}[${index.text}][${innerIndex.text}]`];
}

/** A turtle movement confused with another, or a call of a function or method the program declares. */
function nameChanges(node: Node, text: string, learned: readonly Selector[]): string[] {
  if (!learned.includes('call')) return [];
  if (TURTLE_MOVES.includes(text)) return TURTLE_MOVES.filter((value) => value !== text);
  const callables = declaredCallables(node);
  return learned.includes('return') && callables.includes(text) ? callables.filter((value) => value !== text) : [];
}

/** `break` and `continue` swap in loops, and a range includes its end or not. */
function keywordChanges(node: Node, learned: readonly Selector[]): string[] {
  if (RANGE_OPERATORS.includes(node.text))
    return learned.includes('for') ? RANGE_OPERATORS.filter((value) => value !== node.text) : [];
  if (!learned.includes('break') || !learned.includes('continue') || !['break', 'continue'].includes(node.text))
    return [];
  const hasValue = node.parent && meaningfulChildren(node.parent).some((child) => child.type !== 'label');
  return isInLoop(node) && !hasValue ? [node.text === 'break' ? 'continue' : 'break'] : [];
}

function invocationLearned(node: Node | null | undefined, learned: readonly Selector[]): boolean {
  return node?.type === 'call_expression' && learned.includes(isConstruction(node) ? 'construction' : 'call');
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

/**
 * Two arguments in the wrong order. A missing argument never compiles in Rust, although the interpreter accepts
 * `Turtle::new()`.
 */
function argumentChanges(args: Node, text: string): string[] {
  const values = meaningfulChildren(args).map((child) => child.text);
  return values
    .flatMap((_, i) => values.slice(i + 1).map((_, offset) => swapped(values, i, i + 1 + offset).join(', ')))
    .filter((value) => value !== text);
}

function swapped(values: readonly string[], i: number, j: number): string[] {
  return values.with(i, values[j]).with(j, values[i]);
}

/** Parent-range edits cannot bypass operator permissions by removing or rewriting an unlearned child. */
function operatorsLearned(node: Node, learned: readonly Selector[]): boolean {
  return descendants(node, ...OPERATOR_NODES).every((operation) =>
    operation.children.every((token) => {
      if (!token || token.isNamed || (operation.type === 'unary_expression' && token.text === '*')) return true;
      if (BIT_OPERATORS.has(token.text)) return false;
      const family = operatorFamily(token.text);
      return !family || learned.includes(family);
    })
  );
}
