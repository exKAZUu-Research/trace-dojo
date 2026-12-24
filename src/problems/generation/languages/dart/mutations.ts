import type { Node } from '@willbooster/web-tree-sitter';

import { argumentListChanges } from '../../argumentListChanges';
import type { Selector } from '../../types';
import {
  constructorNames,
  declaredCallables,
  isConstruction,
  isInLoop,
  isVariableUse,
  meaningfulChildren,
  visibleNames,
} from './sourceFacts';

const TURTLE_METHODS = ['forward', 'backward', 'turnLeft', 'turnRight'];
export type Role = 'expression' | 'operator' | 'keyword' | 'type' | 'name' | 'arguments' | 'statement';

export const operatorFamilies = {
  arithmeticOperator: ['+', '-', '*', '~/', '%'],
  comparisonOperator: ['<', '<=', '>', '>=', '==', '!='],
  logicalOperator: ['&&', '||', '!'],
  assignmentOperator: ['=', '+=', '-=', '*=', '~/=', '%='],
  updateOperator: ['++', '--'],
} as const;
export type OperatorSelector = keyof typeof operatorFamilies;
const ALTERNATIVES: Record<string, string[]> = {
  '+': ['-', '*'],
  '-': ['+', '*'],
  '*': ['+', '~/'],
  '~/': ['*', '%'],
  '%': ['~/', '*'],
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
  '*=': ['~/=', '='],
  '~/=': ['*=', '='],
  '%=': ['~/=', '='],
  '++': ['--'],
  '--': ['++'],
};
const LOGICAL_NODES = new Set(['logical_and_expression', 'logical_or_expression']);
export const OPERATOR_NODES = new Set([
  'additive_expression',
  'multiplicative_expression',
  'relational_expression',
  'equality_expression',
  ...LOGICAL_NODES,
  'unary_expression',
  'postfix_expression',
  'assignment_expression',
]);
/** The named nodes that the grammar wraps some operators in. */
const OPERATOR_WRAPPERS = new Set(['relational_operator', 'prefix_operator', 'negate_operator']);

export function operatorFamily(text: string): OperatorSelector | undefined {
  return (Object.keys(operatorFamilies) as OperatorSelector[]).find((key) =>
    (operatorFamilies[key] as readonly string[]).includes(text)
  );
}

export function operatorTokens(node: Node): Node[] {
  return node.children.filter(
    (child): child is Node => !!child && (!child.isNamed || OPERATOR_WRAPPERS.has(child.type))
  );
}

/**
 * Each edit has its own learning prerequisites, independent of which selector exposed the range.
 * An edit that Dart rejects at compile time, such as one that mixes types, is left for the interpreter to discard.
 */
export function replacementsFor(node: Node, role: Role, text: string, learned: readonly Selector[]): string[] {
  if (role === 'operator') return operatorReplacements(node, learned);
  if (role === 'keyword') return jumpChanges(node, learned);
  if (role === 'type')
    return learned.includes('construction') && isConstructorName(node)
      ? constructorNames(node).filter((name) => name !== text)
      : [];
  if (role === 'name') return nameChanges(node, text, learned);
  if (!operatorsLearned(node, learned)) return [];
  if (role === 'statement') return [];
  if (role === 'arguments') return invocationLearned(node.parent, learned) ? argumentChanges(node, text) : [];
  return [...new Set(expressionChanges(node, learned))].filter((value) => value !== text);
}

function operatorReplacements(token: Node, learned: readonly Selector[]): string[] {
  const family = operatorFamily(token.text);
  if (!family || !learned.includes(family)) return [];
  if (token.parent?.type === 'unary_expression') return [''];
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
  if (node.type !== 'decimal_integer_literal') return [];
  const n = Number(node.text);
  if (!Number.isSafeInteger(n)) return [];
  const taken = otherCaseLabels(node);
  return [n + 1, n - 1, 0, 1, 2]
    .filter((value) => value >= 0 || learned.includes('arithmeticOperator'))
    .map(String)
    .filter((value) => !taken.includes(value));
}

/** The labels of the other cases when `node` is a case label. Dart accepts a repeated label, but its case never runs. */
function otherCaseLabels(node: Node): string[] {
  const label = node.parent;
  if (label?.type !== 'constant_pattern') return [];
  let switchStatement = label.parent;
  while (switchStatement && switchStatement.type !== 'switch_statement') switchStatement = switchStatement.parent;
  return (switchStatement?.descendantsOfType('constant_pattern') ?? []).flatMap((other) =>
    other && other.id !== label.id ? [other.text] : []
  );
}

/** Dropping one side of `&&`/`||`, or a `!`, tests Boolean reasoning. */
function logicalChanges(node: Node): string[] {
  const parts = meaningfulChildren(node);
  if (LOGICAL_NODES.has(node.type) && parts.length === 2) return parts.map((part) => part.text);
  return node.type === 'unary_expression' && parts[0].type === 'negate_operator' ? [parts[1].text] : [];
}

/** The whole call with one argument missing or two swapped. */
function callArgumentChanges(call: Node): string[] {
  const args = call.childForFieldName('arguments');
  if (!args) return [];
  return argumentChanges(args, args.text.slice(1, -1)).map(
    (value) =>
      call.text.slice(0, args.startIndex + 1 - call.startIndex) +
      value +
      call.text.slice(args.endIndex - 1 - call.startIndex)
  );
}

function argumentChanges(args: Node, text: string): string[] {
  return argumentListChanges(
    meaningfulChildren(args).map((child) => child.text),
    text
  );
}

function swappedIndices(node: Node): string[] {
  const inner = node.childForFieldName('object');
  if (inner?.type !== 'index_expression') return [];
  const [list, row, column] = [
    inner.childForFieldName('object'),
    inner.childForFieldName('index'),
    node.childForFieldName('index'),
  ];
  return list && row && column ? [`${list.text}[${column.text}][${row.text}]`] : [];
}

/** A turtle movement confused with another, or a call of a function or method the program declares. */
function nameChanges(node: Node, text: string, learned: readonly Selector[]): string[] {
  if (!learned.includes('call')) return [];
  if (TURTLE_METHODS.includes(text)) return TURTLE_METHODS.filter((value) => value !== text);
  return learned.includes('return') ? declaredCallables(node).filter((value) => value !== text) : [];
}

function jumpChanges(node: Node, learned: readonly Selector[]): string[] {
  if (!learned.includes('break') || !learned.includes('continue') || !['break', 'continue'].includes(node.text))
    return [];
  return isInLoop(node) ? [node.text === 'break' ? 'continue' : 'break'] : [];
}

/** Whether the node names the constructor that a call runs, as opposed to the type of a declaration. */
function isConstructorName(node: Node): boolean {
  return node.parent?.type === 'call_expression' && isConstruction(node.parent);
}

function invocationLearned(node: Node | null | undefined, learned: readonly Selector[]): boolean {
  return !!node && node.type === 'call_expression' && learned.includes(isConstruction(node) ? 'construction' : 'call');
}

/** Parent-range edits cannot bypass operator permissions by removing or rewriting an unlearned child. */
function operatorsLearned(node: Node, learned: readonly Selector[]): boolean {
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (!nodeOperatorsLearned(current, learned)) return false;
    for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return true;
}

function nodeOperatorsLearned(node: Node, learned: readonly Selector[]): boolean {
  if (!OPERATOR_NODES.has(node.type)) return true;
  return operatorTokens(node).every((token) => {
    const family = operatorFamily(token.text);
    return !family || learned.includes(family);
  });
}
