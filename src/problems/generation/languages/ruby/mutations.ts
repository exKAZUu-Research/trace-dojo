import type { Node } from '@willbooster/web-tree-sitter';

import { argumentListChanges } from '../../argumentListChanges';
import type { Selector } from '../../types';
import {
  classNames,
  isConstruction,
  isInLoop,
  isVariableUse,
  meaningfulChildren,
  sameKindMembers,
  visibleNames,
} from './sourceFacts';

/** Names a learner could mix up, each with the selector a lecture must have taught before a bug swaps them. */
const NAME_GROUPS: readonly (readonly [Selector, readonly string[]])[] = [
  ['call', ['forward', 'backward', 'turnLeft', 'turnRight']],
  ['call', ['前に進む', '後に戻る', '左を向く', '右を向く']],
  ['for', ['upto', 'downto']],
  ['modifier', ['attr_reader', 'attr_writer', 'attr_accessor']],
];
const KEYWORD_GROUPS: readonly (readonly [Selector, readonly string[]])[] = [
  ['while', ['while', 'until']],
  ['if', ['if', 'unless']],
  ['modifier', ['private', 'public']],
];
export type Role = 'expression' | 'operator' | 'keyword' | 'type' | 'name' | 'arguments' | 'statement';

export const operatorFamilies = {
  arithmeticOperator: ['+', '-', '*', '/', '%'],
  comparisonOperator: ['<', '<=', '>', '>=', '==', '!='],
  logicalOperator: ['&&', '||', '!', 'and', 'or', 'not'],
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
  and: ['or'],
  or: ['and'],
  '!': [''],
  not: [''],
  '=': ['+=', '-='],
  '+=': ['-=', '='],
  '-=': ['+=', '='],
  '*=': ['/=', '='],
  '/=': ['*=', '='],
  '%=': ['/=', '='],
};
const NON_POSITIONAL_ARGUMENTS = new Set(['pair', 'splat_argument', 'hash_splat_argument', 'block_argument']);
const OPERATOR_NODES = new Set(['binary', 'unary', 'operator_assignment']);
const UNTAUGHT_OPERATORS = new Set(['&', '|', '^', '~', '>>', '**', '<=>', '===', '=~', '!~', '&.']);

export function operatorFamily(text: string): OperatorSelector | undefined {
  return (Object.keys(operatorFamilies) as OperatorSelector[]).find((key) =>
    (operatorFamilies[key] as readonly string[]).includes(text)
  );
}

/**
 * Each edit has its own learning prerequisites, independent of which selector exposed the range.
 * Ruby has no static types, so an edit that breaks a program at run time is left for the interpreter to reject.
 */
export function replacementsFor(node: Node, role: Role, text: string, learned: readonly Selector[]): string[] {
  if (role === 'operator') return operatorReplacements(node, learned);
  if (role === 'keyword') return keywordChanges(node, learned);
  if (role === 'type') return learned.includes('construction') ? classNames(node).filter((name) => name !== text) : [];
  if (role === 'name') return groupChanges(NAME_GROUPS, text, learned);
  if (!operatorsLearned(node, learned)) return [];
  if (role === 'statement') return [];
  if (role === 'arguments') return invocationLearned(node.parent, learned) ? argumentChanges(node, text) : [];
  return [...new Set(expressionChanges(node, learned))].filter((value) => value !== text);
}

function operatorReplacements(token: Node, learned: readonly Selector[]): string[] {
  const family = operatorFamily(token.text);
  if (!family || !learned.includes(family)) return [];
  if (token.parent?.type === 'unary' && token.text === '-') return ['+'];
  if (family === 'assignmentOperator' && !learned.includes('arithmeticOperator')) return [];
  return ALTERNATIVES[token.text] ?? [];
}

function expressionChanges(node: Node, learned: readonly Selector[]): string[] {
  const results: string[] = [];
  if (learned.includes('literal')) results.push(...literalChanges(node, learned));
  if (learned.includes('variableReference') && node.type === 'identifier' && isVariableUse(node))
    results.push(...visibleNames(node));
  if (learned.includes('member') && ['instance_variable', 'class_variable'].includes(node.type))
    results.push(...sameKindMembers(node));
  if (learned.includes('logicalOperator')) results.push(...logicalChanges(node));
  if (invocationLearned(node, learned)) results.push(...invocationChanges(node));
  if (learned.includes('array') && node.type === 'element_reference') results.push(...swappedIndices(node));
  return results;
}

/** Off-by-one and count mistakes on small decimal integers, and swapped truth values. */
function literalChanges(node: Node, learned: readonly Selector[]): string[] {
  if (node.type === 'true' || node.type === 'false') return [node.type === 'true' ? 'false' : 'true'];
  if (node.type !== 'integer' || !/^\d+$/.test(node.text)) return [];
  const n = Number(node.text);
  if (!Number.isSafeInteger(n)) return [];
  return [n + 1, n - 1, 0, 1, 2].filter((value) => value >= 0 || learned.includes('arithmeticOperator')).map(String);
}

/** Dropping one side of `&&`/`||`, or a `!`, tests Boolean reasoning. */
function logicalChanges(node: Node): string[] {
  const operator = node.childForFieldName('operator')?.text ?? '';
  if (node.type === 'binary' && ['&&', '||', 'and', 'or'].includes(operator)) {
    const left = node.childForFieldName('left'),
      right = node.childForFieldName('right');
    return left && right ? [left.text, right.text] : [];
  }
  if (node.type === 'unary' && ['!', 'not'].includes(operator)) {
    const operand = node.childForFieldName('operand');
    return operand ? [operand.text] : [];
  }
  return [];
}

function swappedIndices(node: Node): string[] {
  const [index] = meaningfulChildren(node).slice(1);
  const inner = node.childForFieldName('object');
  if (inner?.type !== 'element_reference' || !index) return [];
  const [innerIndex] = meaningfulChildren(inner).slice(1);
  const innerValue = inner.childForFieldName('object');
  return innerValue && innerIndex ? [`${innerValue.text}[${index.text}][${innerIndex.text}]`] : [];
}

function groupChanges(
  groups: readonly (readonly [Selector, readonly string[]])[],
  text: string,
  learned: readonly Selector[]
): string[] {
  const [selector, names] = groups.find(([, group]) => group.includes(text)) ?? [];
  return selector && names && learned.includes(selector) ? names.filter((value) => value !== text) : [];
}

function keywordChanges(node: Node, learned: readonly Selector[]): string[] {
  if (node.text === 'break' || node.text === 'next') {
    if (!learned.includes('break') || !learned.includes('continue')) return [];
    return isInLoop(node) ? [node.text === 'break' ? 'next' : 'break'] : [];
  }
  return groupChanges(KEYWORD_GROUPS, node.text, learned);
}

function invocationLearned(node: Node | null | undefined, learned: readonly Selector[]): boolean {
  return !!node && node.type === 'call' && learned.includes(isConstruction(node) ? 'construction' : 'call');
}

function invocationChanges(node: Node): string[] {
  const args = node.childForFieldName('arguments');
  if (!args || node.childForFieldName('block')) return [];
  const children = meaningfulChildren(args);
  if (children.length === 0) return [];
  const [first, last] = [children[0], children.at(-1)!];
  return argumentChanges(
    args,
    node.text.slice(first.startIndex - node.startIndex, last.endIndex - node.startIndex)
  ).map(
    (value) =>
      node.text.slice(0, first.startIndex - node.startIndex) + value + node.text.slice(last.endIndex - node.startIndex)
  );
}

/** Only positional arguments move: Ruby rejects a positional argument after a keyword one. */
function argumentChanges(node: Node, text: string): string[] {
  const children = meaningfulChildren(node);
  if (children.some((child) => NON_POSITIONAL_ARGUMENTS.has(child.type))) return [];
  return argumentListChanges(
    children.map((child) => child.text),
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
    if (UNTAUGHT_OPERATORS.has(child.text)) return false;
    if (child.text === '<<') return learned.includes('array');
    const family = operatorFamily(child.text);
    return !family || learned.includes(family);
  });
}
