import type { Node } from '@willbooster/web-tree-sitter';

import { GenerationLimitError, MAX_REPLACEMENTS } from '../../limits';
import type { Selector } from '../../types';
import {
  applicationArguments,
  applicationHead,
  isConstruction,
  isVariableUse,
  recordFields,
  siblingConstructors,
  visibleNames,
} from './sourceFacts';

const TURTLE_FUNCTIONS = [
  ['forward', 'backward', 'turnLeft', 'turnRight'],
  ['前に進む', '後に戻る', '左を向く', '右を向く'],
];
export type Role = 'expression' | 'operator' | 'keyword' | 'type' | 'name' | 'field' | 'arguments' | 'statement';

export const operatorFamilies = {
  arithmeticOperator: ['+', '-', '*', '`div`', '`mod`'],
  comparisonOperator: ['<', '<=', '>', '>=', '==', '/='],
  logicalOperator: ['&&', '||'],
} as const;
export type OperatorSelector = keyof typeof operatorFamilies;
const ALTERNATIVES: Record<string, string[]> = {
  '+': ['-', '*'],
  '-': ['+', '*'],
  '*': ['+', '`div`'],
  '`div`': ['*', '`mod`'],
  '`mod`': ['`div`', '*'],
  '<': ['<=', '>'],
  '<=': ['<', '>='],
  '>': ['>=', '<'],
  '>=': ['>', '<='],
  '==': ['/='],
  '/=': ['=='],
  '&&': ['||'],
  '||': ['&&'],
};
/** `when` and `unless` run their action under opposite conditions, a confusion that tests the learner's reading of it. */
const KEYWORD_ALTERNATIVES: Record<string, string[]> = { when: ['unless'], unless: ['when'] };

export function operatorFamily(text: string): OperatorSelector | undefined {
  return (Object.keys(operatorFamilies) as OperatorSelector[]).find((key) =>
    (operatorFamilies[key] as readonly string[]).includes(text)
  );
}

/**
 * Each edit has its own learning prerequisites, independent of which selector exposed the range.
 * The interpreter type-checks every edit, so an edit that no longer compiles is left for it to reject.
 */
export function replacementsFor(node: Node, role: Role, text: string, learned: readonly Selector[]): string[] {
  if (role === 'operator') return operatorReplacements(node, learned);
  if (role === 'keyword') return KEYWORD_ALTERNATIVES[text] ?? [];
  if (role === 'type') return learned.includes('construction') ? siblingConstructors(node) : [];
  if (role === 'name') return turtleFunctionChanges(text, learned);
  if (role === 'field') return fieldChanges(node, text, learned);
  if (!operatorsLearned(node, learned)) return [];
  if (role === 'statement') return [];
  if (role === 'arguments') return argumentChanges(node);
  return [...new Set(expressionChanges(node, learned))].filter((value) => value !== text);
}

function operatorReplacements(token: Node, learned: readonly Selector[]): string[] {
  const family = operatorFamily(token.text);
  if (!family || !learned.includes(family)) return [];
  return ALTERNATIVES[token.text] ?? [];
}

function expressionChanges(node: Node, learned: readonly Selector[]): string[] {
  const results: string[] = [];
  if (learned.includes('literal')) results.push(...literalChanges(node));
  if (learned.includes('variableReference') && isVariableUse(node)) results.push(...visibleNames(node));
  if (learned.includes('logicalOperator') && node.type === 'apply' && applicationHead(node)?.text === 'not')
    results.push(applicationArguments(node)[0]?.text ?? '');
  if (node.type === 'apply' && learned.includes(isConstruction(node) ? 'construction' : 'call'))
    results.push(...argumentChanges(node));
  if (learned.includes('array')) results.push(...swappedIndices(node));
  return results.filter((value) => value !== '');
}

/**
 * Off-by-one and count mistakes on small decimal integers, and swapped truth values. A negative literal would read
 * as a subtraction in an argument, so the changes stay at zero or above.
 */
function literalChanges(node: Node): string[] {
  if (node.type === 'constructor' && ['True', 'False'].includes(node.text))
    return [node.text === 'True' ? 'False' : 'True'];
  if (node.type !== 'literal' || !/^\d+$/.test(node.text)) return [];
  const n = Number(node.text);
  if (!Number.isSafeInteger(n)) return [];
  return [n + 1, n - 1, 0, 1, 2].filter((value) => value >= 0).map(String);
}

/** Swapping the two indices of `xss !! i !! j` reads a list of lists the wrong way round. */
function swappedIndices(node: Node): string[] {
  if (node.type !== 'operator_chain') return [];
  const operators = node.childrenForFieldName('operator').filter((child): child is Node => !!child);
  const operands = node.childrenForFieldName('operand').filter((child): child is Node => !!child);
  if (operators.length !== 2 || operators.some((operator) => operator.text !== '!!') || operands.length !== 3)
    return [];
  return [`${operands[0].text} !! ${operands[2].text} !! ${operands[1].text}`];
}

function turtleFunctionChanges(text: string, learned: readonly Selector[]): string[] {
  if (!learned.includes('call')) return [];
  return (TURTLE_FUNCTIONS.find((group) => group.includes(text)) ?? []).filter((value) => value !== text);
}

function fieldChanges(node: Node, text: string, learned: readonly Selector[]): string[] {
  if (!learned.includes('member')) return [];
  return (recordFields(node).find((fields) => fields.includes(text)) ?? []).filter((field) => field !== text);
}

/** Missing arguments and pair swaps model arity and order mistakes; the type checker rejects most of them. */
function argumentChanges(application: Node): string[] {
  const head = applicationHead(application);
  const values = applicationArguments(application).map((arg) => arg.text);
  const count = values.length;
  if (!head || count === 0) return [];
  if (count + (count * (count - 1)) / 2 > MAX_REPLACEMENTS)
    throw new GenerationLimitError('Too many argument permutations');
  const results: string[][] = [];
  for (let i = 0; i < count; i++) {
    results.push(values.filter((_, index) => index !== i));
    for (let j = i + 1; j < count; j++) {
      const swapped = [...values];
      [swapped[i], swapped[j]] = [swapped[j], swapped[i]];
      results.push(swapped);
    }
  }
  return [...new Set(results.map((args) => [head.text, ...args].join(' ')))].filter(
    (value) => value !== application.text
  );
}

/** Parent-range edits cannot bypass operator permissions by removing or rewriting an unlearned child. */
function operatorsLearned(node: Node, learned: readonly Selector[]): boolean {
  return [node, ...node.descendantsOfType(['operator', 'infix_id'])].every((child) => {
    if (!child || !['operator', 'infix_id'].includes(child.type)) return true;
    const family = operatorFamily(child.text);
    return !family || learned.includes(family);
  });
}
