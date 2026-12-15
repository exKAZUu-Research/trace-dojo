import type { Node } from '@willbooster/web-tree-sitter';

import type { Candidate, GenerationRule } from '../../types';

const bounds = new Map([
  ['<', '<='],
  ['<=', '<'],
  ['>', '>='],
  ['>=', '>'],
]);
const comparisons = new Map([...bounds, ['===', '!=='], ['!==', '===']]);
const logical = new Map([
  ['&&', '||'],
  ['||', '&&'],
]);

export function conditionCandidates(root: Node, rules: readonly GenerationRule[]): Candidate[] {
  const candidates: Candidate[] = [];
  const compareBranches = rules.some(
    (rule) => rule.selector === 'comparisonOperator' && rule.context !== 'loopCondition'
  );
  const compareLoops = rules.some(
    (rule) => rule.selector === 'comparisonOperator' && rule.context !== 'branchCondition'
  );
  const combine = rules.some((rule) => rule.selector === 'logicalOperator');
  for (const node of root.descendantsOfType(['if_statement', 'while_statement', 'for_clause'])) {
    const condition = node.childForFieldName('condition');
    if (!condition) continue;
    if (node.type === 'if_statement') {
      candidates.push(...branchCandidates(condition, compareBranches, combine));
    } else if (compareLoops) {
      const operator = binaryOperator(unwrap(condition));
      if (operator) candidates.push(...replacementFor(operator, bounds));
    }
  }
  return candidates;
}

function branchCandidates(condition: Node, compare: boolean, combine: boolean): Candidate[] {
  const candidates: Candidate[] = [];
  const pending = [condition];
  while (pending.length > 0) {
    const node = unwrap(pending.pop()!);
    if (node.type === 'unary_expression' && node.childForFieldName('operator')?.text === '!') {
      pending.push(node.childForFieldName('argument')!);
      continue;
    }
    const operator = binaryOperator(node);
    if (!operator) continue;
    if (logical.has(operator.text)) {
      if (combine) candidates.push(...replacementFor(operator, logical));
      pending.push(node.childForFieldName('left')!, node.childForFieldName('right')!);
    } else if (compare) candidates.push(...replacementFor(operator, comparisons));
  }
  return candidates;
}

function unwrap(node: Node): Node {
  while (node.type === 'parenthesized_expression')
    node = node.namedChildren.find((child) => child && child.type !== 'comment')!;
  return node;
}

function binaryOperator(node: Node): Node | undefined {
  return node.type === 'binary_expression' ? (node.childForFieldName('operator') ?? undefined) : undefined;
}

function replacementFor(operator: Node, choices: ReadonlyMap<string, string>): Candidate[] {
  const replacement = choices.get(operator.text);
  return replacement ? [{ start: operator.startIndex, end: operator.endIndex, replacements: [replacement] }] : [];
}
