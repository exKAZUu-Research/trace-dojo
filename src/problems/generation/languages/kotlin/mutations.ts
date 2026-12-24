import type { Node } from '@willbooster/web-tree-sitter';

import { argumentListChanges } from '../../argumentListChanges';
import type { Selector } from '../../types';
import {
  calleeOf,
  classNames,
  isConstruction,
  isInLoop,
  isVariableUse,
  meaningfulChildren,
  visibleNames,
} from './sourceFacts';

const TURTLE_METHODS = [
  ['forward', 'backward', 'turnLeft', 'turnRight'],
  ['前に進む', '後に戻る', '左を向く', '右を向く'],
];
export type Role =
  | 'expression'
  | 'operator'
  | 'keyword'
  | 'type'
  | 'name'
  | 'arguments'
  | 'modifier'
  | 'range'
  | 'statement';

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
  '/': ['*', '+'],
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
/** The ends of a range that learners confuse: whether `..` includes its end and whether `until` excludes it. */
const RANGE_ALTERNATIVES: Record<string, string> = { '..': ' until ', until: '..' };
const OPERATOR_NODES = new Set(['binary_expression', 'unary_expression', 'assignment']);
const ARRAY_FACTORIES = new Set(['intArrayOf', 'arrayOf', 'listOf', 'mutableListOf']);

export function operatorFamily(text: string): OperatorSelector | undefined {
  return (Object.keys(operatorFamilies) as OperatorSelector[]).find((key) =>
    (operatorFamilies[key] as readonly string[]).includes(text)
  );
}

export function isArrayFactory(call: Node): boolean {
  const callee = calleeOf(call);
  return callee?.type === 'identifier' && ARRAY_FACTORIES.has(callee.text);
}

/**
 * Each edit has its own learning prerequisites, independent of which selector exposed the range. Kotlin checks types
 * when it compiles, so an edit that does not compile or that throws is left for the interpreter to reject.
 */
export function replacementsFor(node: Node, role: Role, text: string, learned: readonly Selector[]): string[] {
  if (role === 'operator') return operatorReplacements(node, learned);
  if (role === 'keyword') return jumpChanges(node, learned);
  if (role === 'range') return learned.includes('for') ? [RANGE_ALTERNATIVES[text]] : [];
  if (role === 'modifier') return learned.includes('modifier') ? modifierChanges(text) : [];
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
  const expression = token.parent;
  if (expression?.type === 'unary_expression' && family === 'arithmeticOperator')
    return token.text === '-' ? ['+'] : ['-'];
  if (family === 'assignmentOperator' && !learned.includes('arithmeticOperator')) return [];
  return ALTERNATIVES[token.text] ?? [];
}

function expressionChanges(node: Node, learned: readonly Selector[]): string[] {
  const results: string[] = [];
  if (learned.includes('literal')) results.push(...literalChanges(node, learned));
  if (learned.includes('variableReference') && node.type === 'identifier' && isVariableUse(node))
    results.push(...visibleNames(node));
  if (learned.includes('logicalOperator')) results.push(...logicalChanges(node));
  if (learned.includes('member') && learned.includes('variableReference')) results.push(...shadowChanges(node));
  if (invocationLearned(node, learned)) results.push(...invocationChanges(node));
  if (learned.includes('array') && node.type === 'index_expression') results.push(...swappedIndices(node));
  return results;
}

/** Off-by-one and count mistakes on small decimal integers, and swapped truth values. */
function literalChanges(node: Node, learned: readonly Selector[]): string[] {
  if (node.type === 'identifier' && ['true', 'false'].includes(node.text))
    return [node.text === 'true' ? 'false' : 'true'];
  if (node.type !== 'number_literal' || !/^\d+$/.test(node.text)) return [];
  const n = Number(node.text);
  if (!Number.isSafeInteger(n) || n > 2_147_483_647) return [];
  return [n + 1, n - 1, 0, 1, 2]
    .filter((value) => value <= 2_147_483_647 && (value >= 0 || learned.includes('arithmeticOperator')))
    .map(String);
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

/** Omitting `this.` matters only when a parameter or local of the same name shadows the property. */
function shadowChanges(node: Node): string[] {
  if (node.type !== 'navigation_expression') return [];
  const [receiver, name] = meaningfulChildren(node);
  if (receiver?.type !== 'this_expression' || name?.type !== 'identifier') return [];
  return visibleNames(receiver).includes(name.text) ? [name.text] : [];
}

function swappedIndices(node: Node): string[] {
  const [inner, index] = meaningfulChildren(node);
  if (inner?.type !== 'index_expression' || !index) return [];
  const [innerValue, innerIndex] = meaningfulChildren(inner);
  return innerValue && innerIndex ? [`${innerValue.text}[${index.text}][${innerIndex.text}]`] : [];
}

function methodChanges(text: string, learned: readonly Selector[]): string[] {
  if (!learned.includes('call')) return [];
  return (TURTLE_METHODS.find((group) => group.includes(text)) ?? []).filter((value) => value !== text);
}

/** Opening a private member, or hiding a public one, changes what compiles; the interpreter judges the rest. */
function modifierChanges(text: string): string[] {
  if (text === 'private') return ['public'];
  if (text === 'public') return ['private'];
  return [''];
}

function jumpChanges(node: Node, learned: readonly Selector[]): string[] {
  if (!learned.includes('break') || !learned.includes('continue') || !['break', 'continue'].includes(node.text))
    return [];
  return isInLoop(node) ? [node.text === 'break' ? 'continue' : 'break'] : [];
}

function invocationLearned(node: Node | null | undefined, learned: readonly Selector[]): boolean {
  if (node?.type !== 'call_expression') return false;
  if (isArrayFactory(node)) return learned.includes('array');
  return learned.includes(isConstruction(node) ? 'construction' : 'call');
}

function invocationChanges(node: Node): string[] {
  const args = argumentsOf(node);
  if (!args) return [];
  return argumentChanges(args, args.text.slice(1, -1)).map(
    (value) =>
      node.text.slice(0, args.startIndex + 1 - node.startIndex) +
      value +
      node.text.slice(args.endIndex - 1 - node.startIndex)
  );
}

export function argumentsOf(call: Node): Node | undefined {
  return meaningfulChildren(call).find((child) => child.type === 'value_arguments');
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
    if (!['string_literal', 'character_literal'].includes(current.type))
      for (const child of current.namedChildren) if (child) stack.push(child);
  }
  return true;
}

function nodeOperatorsLearned(node: Node, learned: readonly Selector[]): boolean {
  if (!OPERATOR_NODES.has(node.type)) return true;
  return node.children.every((child) => {
    if (!child || child.isNamed) return true;
    const family = operatorFamily(child.text);
    return !family || learned.includes(family);
  });
}
