import { fieldOf, type Syntax } from '../../../../cpp/syntax';
import type { Candidate, Selector } from '../../types';

const operators: Record<string, [Selector, string]> = {
  '+': ['arithmeticOperator', '-'],
  '-': ['arithmeticOperator', '+'],
  '*': ['arithmeticOperator', '/'],
  '/': ['arithmeticOperator', '*'],
  '%': ['arithmeticOperator', '/'],
  '+=': ['assignmentOperator', '-='],
  '-=': ['assignmentOperator', '+='],
  '++': ['updateOperator', '--'],
  '--': ['updateOperator', '++'],
  '==': ['comparisonOperator', '!='],
  '!=': ['comparisonOperator', '=='],
  '<': ['comparisonOperator', '<='],
  '<=': ['comparisonOperator', '<'],
  '>': ['comparisonOperator', '>='],
  '>=': ['comparisonOperator', '>'],
  '&&': ['logicalOperator', '||'],
  '||': ['logicalOperator', '&&'],
};

export function operation(node: Syntax, parent: Syntax | undefined, selectors: Set<Selector>): Candidate[] {
  if (selectors.has('literal') && node.type === 'true') return [edit(node, 'false')];
  if (selectors.has('literal') && node.type === 'false') return [edit(node, 'true')];
  if (node.type === 'break_statement' && selectors.has('break')) return [edit(node.all[0]!, 'continue')];
  if (node.type === 'continue_statement' && selectors.has('continue')) return [edit(node.all[0]!, 'break')];
  if (!['binary_expression', 'assignment_expression', 'update_expression'].includes(node.type)) return [];
  const operator = fieldOf(node, 'operator');
  if (!operator) return [];
  const pair = operators[operator.text];
  if (!pair || !selectors.has(pair[0])) return [];
  if (node.type === 'update_expression' && parent?.type !== 'expression_statement') return [];
  return [edit(operator, pair[1])];
}

export function edit(node: Syntax, ...replacements: string[]): Candidate {
  return { start: node.start, end: node.end, replacements };
}
