import type { Node } from '@willbooster/web-tree-sitter';

import { argumentListChanges } from '../../argumentListChanges';
import type { Selector } from '../../types';
import { classNames, isSwappableJump, isVariableUse, meaningfulChildren, visibleNames } from './sourceFacts';

const TURTLE_METHODS = [
  ['forward', 'backward', 'turnLeft', 'turnRight'],
  ['前に進む', '後に戻る', '左を向く', '右を向く'],
];
export type Role = 'expression' | 'operator' | 'keyword' | 'type' | 'name' | 'arguments' | 'modifier' | 'statement';

export const operatorFamilies = {
  arithmeticOperator: ['+', '-', '*', '/', '%'],
  comparisonOperator: ['<', '<=', '>', '>=', '===', '!=='],
  logicalOperator: ['&&', '||', '!'],
  assignmentOperator: ['=', '+=', '-=', '*=', '/=', '%='],
  updateOperator: ['++', '--'],
} as const;
export type OperatorSelector = keyof typeof operatorFamilies;
const ALTERNATIVES: Record<string, string[]> = {
  '+': ['-', '*'],
  '-': ['+', '*'],
  '*': ['+', '/'],
  '/': ['*', '+'],
  '%': ['/', '*'],
  '<': ['<=', '>'],
  '<=': ['<', '>='],
  '>': ['>=', '<'],
  '>=': ['>', '<='],
  '===': ['!=='],
  '!==': ['==='],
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
  'update_expression',
  'assignment_expression',
  'augmented_assignment_expression',
]);

export function operatorFamily(text: string): OperatorSelector | undefined {
  return (Object.keys(operatorFamilies) as OperatorSelector[]).find((key) =>
    (operatorFamilies[key] as readonly string[]).includes(text)
  );
}

/**
 * Each edit has its own learning prerequisites, independent of which selector exposed the range. An edit that the type
 * checker or the runtime rejects is left for the interpreter to discard.
 */
export function replacementsFor(node: Node, role: Role, text: string, learned: readonly Selector[]): string[] {
  if (role === 'operator') return operatorReplacements(node, learned);
  if (role === 'keyword') return jumpChanges(node, learned);
  if (role === 'modifier') return learned.includes('modifier') ? modifierChanges(node) : [];
  if (role === 'type') return learned.includes('construction') ? classNames(node).filter((name) => name !== text) : [];
  if (role === 'name') return methodChanges(text, learned);
  if (!operatorsLearned(node, learned)) return [];
  if (role === 'statement') return [];
  if (role === 'arguments') return invocationLearned(node.parent, learned) ? argumentChanges(node, text) : [];
  return [...new Set(expressionChanges(node, learned))].filter((value) => value !== text);
}

function operatorReplacements(token: Node, learned: readonly Selector[]): string[] {
  const family = operatorFamily(token.text);
  if (!family || !learned.includes(family)) return [];
  if (token.parent?.type === 'unary_expression' && family === 'arithmeticOperator')
    return token.text === '-' ? ['+'] : [];
  if (family === 'assignmentOperator' && !learned.includes('arithmeticOperator')) return [];
  return ALTERNATIVES[token.text] ?? [];
}

// code-gauge-allow duplicateLines -- The Python generator makes the same edits on its own grammar's nodes, and sharing them would change that generator, which this course leaves to its own pull request.
function expressionChanges(node: Node, learned: readonly Selector[]): string[] {
  const results: string[] = [];
  if (learned.includes('literal')) results.push(...literalChanges(node, learned));
  if (learned.includes('variableReference') && node.type === 'identifier' && isVariableUse(node))
    results.push(...visibleNames(node));
  if (learned.includes('logicalOperator')) results.push(...logicalChanges(node));
  if (invocationLearned(node, learned)) results.push(...invocationChanges(node));
  if (learned.includes('array') && node.type === 'subscript_expression') results.push(...swappedIndices(node));
  return results;
}

/** Off-by-one and count mistakes on small decimal integers, and swapped truth values. */
function literalChanges(node: Node, learned: readonly Selector[]): string[] {
  if (node.type === 'true' || node.type === 'false') return [node.type === 'true' ? 'false' : 'true'];
  if (node.type !== 'number' || !/^\d+$/.test(node.text)) return [];
  const n = Number(node.text);
  if (!Number.isSafeInteger(n)) return [];
  return [n + 1, n - 1, 0, 1, 2].filter((value) => value >= 0 || learned.includes('arithmeticOperator')).map(String);
}

/** Dropping one side of `&&`/`||`, or a `!`, tests Boolean reasoning. */
function logicalChanges(node: Node): string[] {
  const operator = node.childForFieldName('operator')?.text;
  if (node.type === 'binary_expression' && (operator === '&&' || operator === '||')) {
    const left = node.childForFieldName('left'),
      right = node.childForFieldName('right');
    return left && right ? [left.text, right.text] : [];
  }
  if (node.type === 'unary_expression' && operator === '!') {
    const operand = node.childForFieldName('argument');
    return operand ? [operand.text] : [];
  }
  return [];
}

function swappedIndices(node: Node): string[] {
  const inner = node.childForFieldName('object');
  const index = node.childForFieldName('index');
  const innerObject = inner?.type === 'subscript_expression' ? inner.childForFieldName('object') : undefined;
  const innerIndex = inner?.type === 'subscript_expression' ? inner.childForFieldName('index') : undefined;
  return innerObject && innerIndex && index ? [`${innerObject.text}[${index.text}][${innerIndex.text}]`] : [];
}

function methodChanges(text: string, learned: readonly Selector[]): string[] {
  if (!learned.includes('call')) return [];
  return (TURTLE_METHODS.find((group) => group.includes(text)) ?? []).filter((value) => value !== text);
}

/** Dropping `static` or `readonly`, or swapping access, tests what the modifier guards. */
function modifierChanges(node: Node): string[] {
  if (node.text === 'public' || node.text === 'private') return [node.text === 'public' ? 'private' : 'public'];
  return node.text === 'static' || node.text === 'readonly' ? [''] : [];
}

function jumpChanges(node: Node, learned: readonly Selector[]): string[] {
  if (!learned.includes('break') || !learned.includes('continue') || !['break', 'continue'].includes(node.text))
    return [];
  return node.parent && isSwappableJump(node.parent) ? [node.text === 'break' ? 'continue' : 'break'] : [];
}

function invocationLearned(node: Node | null | undefined, learned: readonly Selector[]): boolean {
  if (node?.type === 'new_expression') return learned.includes('construction');
  return node?.type === 'call_expression' && learned.includes('call');
}

function invocationChanges(node: Node): string[] {
  const args = node.childForFieldName('arguments');
  if (args?.type !== 'arguments') return [];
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
    if (current.type !== 'string' && current.type !== 'template_string')
      for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return true;
}

function nodeOperatorsLearned(node: Node, learned: readonly Selector[]): boolean {
  if (!OPERATOR_NODES.has(node.type)) return true;
  return node.children.every((child) => {
    if (!child || child.isNamed) return true;
    if (['&', '|', '^', '~', '<<', '>>', '>>>', '**', '??'].includes(child.text)) return false;
    const family = operatorFamily(child.text);
    return !family || learned.includes(family);
  });
}
