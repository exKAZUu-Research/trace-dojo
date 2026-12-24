import type { Node } from '@willbooster/web-tree-sitter';

import type { Candidate, Selector } from '../../types';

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

export function conditionCandidates(
  root: Node,
  selectors: ReadonlySet<Selector>,
  branchCondition: boolean
): Candidate[] {
  const candidates: Candidate[] = [];
  const compareLoops = selectors.has('comparisonOperator');
  const compare = compareLoops || branchCondition;
  const combine = selectors.has('logicalOperator');
  const references = selectors.has('variableReference');
  const literals = selectors.has('literal');
  if (!compare && !combine && !references && !literals) return [];
  for (const node of root.descendantsOfType(['if_statement', 'while_statement', 'for_clause'])) {
    const condition = node.childForFieldName('condition');
    if (!condition) continue;
    const expression = unwrap(condition);
    if (node.type === 'if_statement') {
      candidates.push(...branchCandidates(expression, compare, combine));
      if (references) candidates.push(...comparisonReferences(expression));
    } else candidates.push(...loopConditionCandidates(expression, compareLoops, literals));
  }
  return candidates;
}

function loopConditionCandidates(expression: Node, compare: boolean, literals: boolean): Candidate[] {
  const operator = binaryOperator(expression);
  if (!operator || !bounds.has(operator.text)) return [];
  const candidates = compare ? replacementFor(operator, bounds) : [];
  if (literals) candidates.push(...loopBounds(expression));
  return candidates;
}

function loopBounds(expression: Node): Candidate[] {
  const right = expression.childForFieldName('right');
  if (
    expression.childForFieldName('left')?.type !== 'identifier' ||
    right?.type !== 'number' ||
    !/^\d+$/.test(right.text)
  )
    return [];
  const value = Number(right.text);
  if (!Number.isSafeInteger(value)) return [];
  const replacements = [value - 1, value + 1].filter((n) => n >= 0 && Number.isSafeInteger(n)).map(String);
  return [{ start: right.startIndex, end: right.endIndex, replacements }];
}

function comparisonReferences(expression: Node): Candidate[] {
  const operator = binaryOperator(expression);
  const left = expression.childForFieldName('left');
  if (
    !operator ||
    !comparisons.has(operator.text) ||
    left?.type !== 'identifier' ||
    expression.childForFieldName('right')?.type !== 'number'
  )
    return [];
  const names = visibleNumericNames(left);
  if (!names.delete(left.text)) return [];
  return [{ start: left.startIndex, end: left.endIndex, replacements: [...names] }];
}

function visibleNumericNames(reference: Node): Set<string> {
  const bindings = new Map<string, boolean>();
  for (let scope = reference.parent; scope; scope = scope.parent) {
    if (scope.type.includes('function')) break;
    for (const declaration of scopeDeclarations(scope)) {
      if (declaration?.type !== 'lexical_declaration') continue;
      recordBindings(declaration, reference.startIndex, bindings);
    }
  }
  return new Set([...bindings].filter(([, numeric]) => numeric).map(([name]) => name));
}

function scopeDeclarations(scope: Node): (Node | null | undefined)[] {
  if (scope.type === 'for_statement') return [scope.childForFieldName('header')?.childForFieldName('initializer')];
  if (scope.type === 'statement_block' || scope.type === 'program') return scope.namedChildren;
  return [];
}

function recordBindings(declaration: Node, position: number, bindings: Map<string, boolean>): void {
  for (const variable of declaration.namedChildren) {
    const name = variable?.childForFieldName('name');
    if (name?.type !== 'identifier' || bindings.has(name.text)) continue;
    bindings.set(
      name.text,
      declaration.endIndex <= position && variable?.childForFieldName('value')?.type === 'number'
    );
  }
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
