import type { Node } from '@willbooster/web-tree-sitter';

import { argumentListChanges } from '../../argumentListChanges';
import type { Selector } from '../../types';
import {
  argumentList,
  classNames,
  isInLoop,
  isVariableUse,
  localNames,
  meaningfulChildren,
  sameKindMembers,
  visibleNames,
} from './sourceFacts';

/** Names a learner could mix up, each with the selector a lecture must have taught before a bug swaps them. */
const NAME_GROUPS: readonly (readonly [Selector, readonly string[]])[] = [
  ['call', ['前に進む', '後に戻る', '左を向く', '右を向く']],
  ['call', ['max', 'min']],
  ['modifier', ['public', 'private', 'protected']],
];
export type Role = 'expression' | 'operator' | 'keyword' | 'type' | 'name' | 'arguments' | 'statement';

export const operatorFamilies = {
  arithmeticOperator: ['+', '-', '*', '/', '%'],
  comparisonOperator: ['<', '<=', '>', '>=', '===', '!==', '==', '!='],
  logicalOperator: ['&&', '||', '!'],
  assignmentOperator: ['=', '+=', '-=', '*=', '/=', '%='],
  updateOperator: ['++', '--'],
} as const;
export type OperatorSelector = keyof typeof operatorFamilies;
/** `/` is not offered in place of another operator: it turns integers into floats. */
const ALTERNATIVES: Record<string, string[]> = {
  '+': ['-', '*'],
  '-': ['+', '*'],
  '*': ['+', '-'],
  '/': ['*', '%'],
  '%': ['*', '-'],
  '<': ['<=', '>'],
  '<=': ['<', '>='],
  '>': ['>=', '<'],
  '>=': ['>', '<='],
  '===': ['!=='],
  '!==': ['==='],
  '==': ['!='],
  '!=': ['=='],
  '&&': ['||'],
  '||': ['&&'],
  '!': [''],
  '=': ['+=', '-='],
  '+=': ['-=', '='],
  '-=': ['+=', '='],
  '*=': ['+=', '='],
  '/=': ['*=', '='],
  '%=': ['*=', '='],
  '++': ['--'],
  '--': ['++'],
};
const INVOCATIONS = new Set([
  'member_call_expression',
  'function_call_expression',
  'scoped_call_expression',
  'object_creation_expression',
]);
const OPERATOR_NODES = new Set([
  'binary_expression',
  'unary_op_expression',
  'augmented_assignment_expression',
  'update_expression',
]);

export function operatorFamily(text: string): OperatorSelector | undefined {
  return (Object.keys(operatorFamilies) as OperatorSelector[]).find((key) =>
    (operatorFamilies[key] as readonly string[]).includes(text)
  );
}

/**
 * Each edit has its own learning prerequisites, independent of which selector exposed the range.
 * PHP checks types while it runs, so an edit that breaks them is left for the interpreter to reject.
 */
export function replacementsFor(node: Node, role: Role, text: string, learned: readonly Selector[]): string[] {
  if (role === 'operator') return operatorReplacements(node, learned);
  if (role === 'keyword') return keywordChanges(node, learned);
  if (role === 'type') return learned.includes('construction') ? classNames(node).filter((name) => name !== text) : [];
  if (role === 'name') return groupChanges(text, learned);
  if (role === 'statement' || !operatorsLearned(node, learned)) return [];
  if (role === 'arguments') return invocationLearned(node.parent, learned) ? argumentChanges(node, text) : [];
  return [...new Set(expressionChanges(node, learned))].filter((value) => value !== text);
}

function operatorReplacements(token: Node, learned: readonly Selector[]): string[] {
  const family = operatorFamily(token.text);
  if (!family || !learned.includes(family)) return [];
  if (token.parent?.type === 'unary_op_expression' && token.text === '-') return ['+'];
  if (family === 'assignmentOperator' && !learned.includes('arithmeticOperator')) return [];
  if (token.text === '=' && !isReassignment(token.parent)) return [];
  return ALTERNATIVES[token.text] ?? [];
}

/** PHP only warns about `+=` on a variable without a value, so that edit would not stop the program. */
function isReassignment(assignment: Node | null): boolean {
  const left = assignment?.childForFieldName('left');
  return !!left && (left.type !== 'variable_name' || localNames(left).includes(left.text));
}

function expressionChanges(node: Node, learned: readonly Selector[]): string[] {
  const results: string[] = [];
  if (learned.includes('literal')) results.push(...literalChanges(node, learned));
  if (learned.includes('variableReference') && node.type === 'variable_name' && isVariableUse(node))
    results.push(...visibleNames(node));
  if (learned.includes('member')) results.push(...sameKindMembers(node));
  if (learned.includes('logicalOperator')) results.push(...logicalChanges(node));
  if (invocationLearned(node, learned)) results.push(...invocationChanges(node));
  if (learned.includes('array') && node.type === 'subscript_expression') results.push(...swappedIndices(node));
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

/** Dropping one side of `&&`/`||`, or a `!`, tests Boolean reasoning. */
function logicalChanges(node: Node): string[] {
  const operator = node.childForFieldName('operator')?.text ?? '';
  if (node.type === 'binary_expression' && ['&&', '||'].includes(operator)) {
    const left = node.childForFieldName('left'),
      right = node.childForFieldName('right');
    return left && right ? [left.text, right.text] : [];
  }
  if (node.type === 'unary_op_expression' && operator === '!') {
    const operand = node.childForFieldName('argument');
    return operand ? [operand.text] : [];
  }
  return [];
}

function swappedIndices(node: Node): string[] {
  const [inner, index] = meaningfulChildren(node);
  if (inner.type !== 'subscript_expression' || !index) return [];
  const [value, innerIndex] = meaningfulChildren(inner);
  return innerIndex ? [`${value.text}[${index.text}][${innerIndex.text}]`] : [];
}

function groupChanges(text: string, learned: readonly Selector[]): string[] {
  const [selector, names] = NAME_GROUPS.find(([, group]) => group.includes(text)) ?? [];
  return selector && names && learned.includes(selector) ? names.filter((value) => value !== text) : [];
}

function keywordChanges(node: Node, learned: readonly Selector[]): string[] {
  if (node.text === 'break' || node.text === 'continue') {
    if (!learned.includes('break') || !learned.includes('continue')) return [];
    return isInLoop(node) ? [node.text === 'break' ? 'continue' : 'break'] : [];
  }
  return groupChanges(node.text, learned);
}

function invocationLearned(node: Node | null | undefined, learned: readonly Selector[]): boolean {
  if (!node || !INVOCATIONS.has(node.type)) return false;
  return learned.includes(node.type === 'object_creation_expression' ? 'construction' : 'call');
}

function invocationChanges(node: Node): string[] {
  const args = argumentList(node);
  const children = args ? meaningfulChildren(args) : [];
  if (!args || children.length === 0) return [];
  const start = children[0].startIndex - node.startIndex;
  const end = children.at(-1)!.endIndex - node.startIndex;
  return argumentChanges(args, node.text.slice(start, end)).map(
    (value) => node.text.slice(0, start) + value + node.text.slice(end)
  );
}

/** Only positional arguments move: a named argument means the same anywhere, and `...` must stay last. */
function argumentChanges(node: Node, text: string): string[] {
  const children = meaningfulChildren(node);
  const positional = children.every(
    (child) => child.type === 'argument' && !child.childForFieldName('name') && !child.text.startsWith('...')
  );
  if (!positional) return [];
  return argumentListChanges(
    children.map((child) => child.text),
    text
  );
}

/** Parent-range edits cannot bypass operator permissions by removing or rewriting an unlearned child. */
function operatorsLearned(node: Node, learned: readonly Selector[]): boolean {
  if (OPERATOR_NODES.has(node.type)) {
    const family = operatorFamily(node.childForFieldName('operator')?.text ?? '');
    if (!family || !learned.includes(family)) return false;
  }
  return node.namedChildren.every((child) => !child || operatorsLearned(child, learned));
}
