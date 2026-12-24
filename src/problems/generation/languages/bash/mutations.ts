// code-gauge-allow-file duplicateLines -- Each language lists its own operators and the mistakes learners make with them.
import type { Node } from '@willbooster/web-tree-sitter';

import { argumentListChanges } from '../../argumentListChanges';
import type { Selector } from '../../types';
import {
  descendants,
  fieldNodes,
  isCall,
  isConstruction,
  isInLoop,
  isRecord,
  otherKeys,
  quotedExpansion,
  variableRead,
  visibleNames,
} from './sourceFacts';

const MOVES: readonly string[] = ['前に進む', '後に戻る', '左を向く', '右を向く'];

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
export const OPERATOR_NODES = new Set([
  'binary_expression',
  'unary_expression',
  'postfix_expression',
  'binary_test',
  'negated_command',
  'list',
]);

export function operatorFamily(text: string): OperatorSelector | undefined {
  return (Object.keys(operatorFamilies) as OperatorSelector[]).find((key) =>
    (operatorFamilies[key] as readonly string[]).includes(text)
  );
}

/** The operator tokens of a node, which the grammar leaves unnamed except in `[[ ]]`. */
export function operatorTokens(node: Node): Node[] {
  if (!OPERATOR_NODES.has(node.type)) return [];
  return node.children.filter(
    (child): child is Node =>
      !!child && (!child.isNamed || child.type === 'test_operator') && !!operatorFamily(child.text)
  );
}

/**
 * Each edit has its own learning prerequisites, independent of which selector exposed the range.
 * Bash checks names and values only as it runs, so an edit that breaks a program is left for the interpreter to reject.
 */
export function replacementsFor(node: Node, role: Role, text: string, learned: readonly Selector[]): string[] {
  if (role === 'operator') return operatorReplacements(node, text, learned);
  if (role === 'keyword') return keywordChanges(node, learned);
  if (role === 'name') return learned.includes('call') && MOVES.includes(text) ? MOVES.filter((n) => n !== text) : [];
  if (role === 'statement' || !operatorsLearned(node, learned)) return [];
  if (role === 'arguments') return invocationLearned(node, learned) ? argumentChanges(node, text) : [];
  return [...new Set(expressionChanges(node, learned))].filter((value) => value !== text);
}

function operatorReplacements(node: Node, text: string, learned: readonly Selector[]): string[] {
  const family = operatorFamily(text);
  if (!family || !learned.includes(family)) return [];
  // Outside `(( ))`, `+=` joins text and `-=` does not exist; only adding to an array and replacing it are alike.
  if (node.type === 'variable_assignment') return text === '+=' ? ['='] : [];
  if (family === 'assignmentOperator' && !learned.includes('arithmeticOperator')) return [];
  if (node.parent?.type === 'unary_expression') return [];
  return ALTERNATIVES[text] ?? [];
}

function expressionChanges(node: Node, learned: readonly Selector[]): string[] {
  const results: string[] = [];
  if (learned.includes('literal')) results.push(...literalChanges(node, learned));
  if (learned.includes('variableReference')) results.push(...referenceChanges(node));
  if (learned.includes('logicalOperator')) results.push(...logicalChanges(node));
  if (invocationLearned(node, learned)) results.push(...invocationChanges(node));
  if (learned.includes('array')) results.push(...subscriptChanges(node, learned));
  // A fixed status in place of the one the last command returned.
  if (learned.includes('throw') && node.text === '$?') results.push('0', '1');
  return results;
}

/** Off-by-one and count mistakes on small decimal integers, which the grammar calls words outside `(( ))`. */
function literalChanges(node: Node, learned: readonly Selector[]): string[] {
  if (!['number', 'word'].includes(node.type) || !/^\d+$/.test(node.text)) return [];
  const n = Number(node.text);
  if (!Number.isSafeInteger(n)) return [];
  return [n + 1, n - 1, 0, 1, 2].filter((value) => value >= 0 || learned.includes('arithmeticOperator')).map(String);
}

/** Another variable, or another argument of the function, in place of the one read. */
function referenceChanges(node: Node): string[] {
  const reading = quotedExpansion(node) ?? node;
  const name = variableRead(reading);
  if (!name) return [];
  const names = visibleNames(node, name);
  if (reading.type === 'variable_name') return names.map((other) => (/^\d$/.test(other) ? `$${other}` : other));
  return names.map((other) => node.text.replace(`$${name}`, () => `$${other}`));
}

/** Dropping one side of `&&`/`||`, or a `!`, tests Boolean reasoning. */
function logicalChanges(node: Node): string[] {
  if (node.type === 'negated_command') return node.namedChildren.flatMap((child) => (child ? [child.text] : []));
  if (node.type !== 'binary_expression' || !['&&', '||'].includes(node.childForFieldName('operator')?.text ?? ''))
    return [];
  const [left, right] = [node.childForFieldName('left'), node.childForFieldName('right')];
  return left && right ? [left.text, right.text] : [];
}

/** Another field of the same associative array, or the last two parts of an index such as `$r,$c` swapped. */
function subscriptChanges(node: Node, learned: readonly Selector[]): string[] {
  const subscript = node.type === 'subscript' ? node : (quotedExpansion(node) ?? node).childForFieldName('parameter');
  const index = subscript?.type === 'subscript' ? subscript.childForFieldName('index') : undefined;
  if (!subscript || !index) return [];
  const parts = index.text.split(',');
  const indices =
    parts.length > 1
      ? [[...parts.slice(0, -2), parts.at(-1), parts.at(-2)].join(',')]
      : learned.includes('member') && isRecord(subscript)
        ? otherKeys(subscript)
        : [];
  const offset = index.startIndex - node.startIndex;
  return indices.map((value) => node.text.slice(0, offset) + value + node.text.slice(offset + index.text.length));
}

function keywordChanges(node: Node, learned: readonly Selector[]): string[] {
  if (!['break', 'continue'].includes(node.text) || !learned.includes('break') || !learned.includes('continue'))
    return [];
  return isInLoop(node) ? [node.text === 'break' ? 'continue' : 'break'] : [];
}

function invocationLearned(node: Node, learned: readonly Selector[]): boolean {
  if (isConstruction(node)) return learned.includes('construction');
  return isCall(node) && learned.includes('call');
}

function invocationChanges(node: Node): string[] {
  const children = fieldNodes(node, 'argument');
  if (children.length === 0) return [];
  const start = children[0].startIndex - node.startIndex;
  const end = children.at(-1)!.endIndex - node.startIndex;
  return argumentChanges(node, node.text.slice(start, end)).map((value) =>
    (node.text.slice(0, start) + value + node.text.slice(end)).trimEnd()
  );
}

function argumentChanges(node: Node, text: string): string[] {
  return argumentListChanges(
    fieldNodes(node, 'argument').map((child) => child.text),
    text,
    ' '
  );
}

/** Parent-range edits cannot bypass operator permissions by removing or rewriting an unlearned child. */
function operatorsLearned(node: Node, learned: readonly Selector[]): boolean {
  return descendants(node).every((current) =>
    operatorTokens(current).every((token) => learned.includes(operatorFamily(token.text)!))
  );
}
