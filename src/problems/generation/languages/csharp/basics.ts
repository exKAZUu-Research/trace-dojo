import type { Node } from '@willbooster/web-tree-sitter';

import type { Candidate, Selector } from '../../types';
import { argumentPair, candidate, names } from './candidates';

const comparisons = [
  ['==', '!='],
  ['<', '<='],
  ['>', '>='],
];

export function basicCandidates(
  root: Node,
  selectors: ReadonlySet<Selector>,
  blank: boolean,
  pairs: boolean
): Candidate[] {
  const results = [...operatorCandidates(root, selectors), ...loopCandidates(root, selectors)];
  if (selectors.has('literal')) results.push(...literals(root));
  if (selectors.has('variableReference')) results.push(...references(root));
  if (selectors.has('call') || pairs) results.push(...calls(root, selectors.has('call')));
  if (selectors.has('array')) results.push(...arrayIndices(root));
  if (blank && selectors.has('member')) results.push(...collectionSizes(root));
  if (blank && selectors.has('return')) results.push(...returnKeywords(root));
  return results;
}

function arrayIndices(root: Node): Candidate[] {
  return root.descendantsOfType('element_access_expression').flatMap((access) => {
    const index = access.childForFieldName('subscript')?.lastNamedChild;
    return index && /^\d+$/.test(index.text) ? [neighbors(index)] : [];
  });
}

function collectionSizes(root: Node): Candidate[] {
  return root.descendantsOfType('member_access_expression').flatMap((access) => {
    const name = access.childForFieldName('name');
    return name && ['Length', 'Count'].includes(name.text) ? [candidate(name)] : [];
  });
}

function returnKeywords(root: Node): Candidate[] {
  return root
    .descendantsOfType('return_statement')
    .flatMap((statement) =>
      statement.firstNamedChild && statement.firstChild ? [candidate(statement.firstChild)] : []
    );
}

function operatorCandidates(root: Node, selectors: ReadonlySet<Selector>): Candidate[] {
  const groups: string[][] = [];
  if (selectors.has('arithmeticOperator')) {
    const fractional = root.descendantsOfType('real_literal').length > 0;
    groups.push(['+', '-'], fractional ? ['*', '/'] : ['*', '/', '%']);
  }
  if (selectors.has('comparisonOperator')) groups.push(...comparisons);
  if (selectors.has('logicalOperator')) groups.push(['&&', '||']);
  if (selectors.has('assignmentOperator')) groups.push(['+=', '-=']);
  const results: Candidate[] = [];
  if (groups.length > 0) {
    for (const expression of root.descendantsOfType(['binary_expression', 'assignment_expression'])) {
      const operator = expression.childForFieldName('operator');
      if (!operator) continue;
      const alternatives = groups.find((group) => group.includes(operator.text));
      if (alternatives) results.push(candidate(operator, alternatives));
    }
  }
  return results;
}

function loopCandidates(root: Node, selectors: ReadonlySet<Selector>): Candidate[] {
  const results: Candidate[] = [];
  if (selectors.has('updateOperator')) {
    for (const update of root.descendantsOfType('postfix_unary_expression')) {
      const token = update.lastChild;
      if (update.parent?.parent?.type === 'global_statement' && token && ['++', '--'].includes(token.text))
        results.push(candidate(token, ['++', '--']));
    }
  }
  if (selectors.has('break') || selectors.has('continue')) {
    const keywords = (['break', 'continue'] as const).filter((word) => selectors.has(word));
    for (const statement of root.descendantsOfType(keywords.map((word) => word + '_statement'))) {
      const loop = enclosingLoop(statement);
      if (loop?.type === 'for_statement' && loop.childForFieldName('update') && statement.firstChild)
        results.push(candidate(statement.firstChild, keywords));
    }
  }
  return results;
}

function enclosingLoop(node: Node): Node | undefined {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (
      ['for_statement', 'while_statement', 'do_statement', 'foreach_statement', 'switch_statement'].includes(
        parent.type
      )
    )
      return parent;
  }
  return;
}

function literals(root: Node): Candidate[] {
  const results = root.descendantsOfType('boolean_literal').map((node) => candidate(node, ['true', 'false']));
  for (const loop of root.descendantsOfType(['while_statement', 'for_statement'])) {
    const bound = loop.childForFieldName('condition')?.childForFieldName('right');
    if (bound && /^\d+$/.test(bound.text)) results.push(neighbors(bound));
  }
  const strings = root.descendantsOfType('string_literal');
  const alternatives = [...new Set(strings.map((node) => node.text))];
  for (const node of strings) {
    const parent = node.parent;
    if (parent?.type === 'binary_expression' || parent?.type === 'argument')
      results.push(candidate(node, alternatives));
  }
  return results;
}

function neighbors(node: Node): Candidate {
  const value = Number(node.text);
  return candidate(node, [value - 1, value + 1].filter((n) => n >= 0 && Number.isSafeInteger(n)).map(String));
}

function references(root: Node): Candidate[] {
  const results: Candidate[] = [];
  const declarations = root.descendantsOfType(['parameter', 'variable_declarator']);
  for (const node of root.descendantsOfType('identifier')) {
    const parent = node.parent;
    if (!parent || !isReference(node, parent)) continue;
    const scope = scopeOf(node);
    const visible = declarations
      .filter((item) => item.endIndex <= node.startIndex && scopeOf(item) === scope)
      .flatMap(names);
    const target = parent.type === 'assignment_expression' ? parent.childForFieldName('left')?.text : undefined;
    if (visible.includes(node.text))
      results.push(
        candidate(
          node,
          visible.filter((name) => name !== target)
        )
      );
  }
  return results;
}

function scopeOf(node: Node): number {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === 'local_function_statement') return parent.startIndex;
  }
  return -1;
}

function isReference(node: Node, parent: Node): boolean {
  switch (parent.type) {
    case 'return_statement': {
      return true;
    }
    case 'variable_declarator': {
      return parent.childForFieldName('name')?.startIndex !== node.startIndex;
    }
    case 'assignment_expression': {
      return parent.childForFieldName('right')?.startIndex === node.startIndex;
    }
    case 'binary_expression': {
      return parent.childForFieldName('operator')?.text === '+';
    }
    default: {
      return false;
    }
  }
}

function calls(root: Node, includeNames: boolean): Candidate[] {
  const results: Candidate[] = [];
  const functions = root.descendantsOfType('local_function_statement');
  const parameterless = functions
    .filter((fn) => fn.childForFieldName('parameters')?.namedChildCount === 0)
    .flatMap(names);
  const pairs = new Set(
    functions.filter((fn) => fn.childForFieldName('parameters')?.namedChildCount === 2).flatMap(names)
  );
  for (const call of root.descendantsOfType('invocation_expression')) {
    const fn = call.childForFieldName('function');
    const args = call.childForFieldName('arguments');
    if (!fn || !args) continue;
    const method = fn.childForFieldName('name');
    if (includeNames && method) results.push(...collectionMethod(method));
    if (includeNames && args.namedChildCount === 0 && parameterless.includes(fn.text))
      results.push(candidate(fn, parameterless));
    if (pairs.has(fn.text)) {
      const pair = argumentPair(args);
      if (pair) results.push(pair);
    }
  }
  return results;
}

function collectionMethod(method: Node): Candidate[] {
  if (['Add', 'Remove'].includes(method.text)) return [candidate(method, ['Add', 'Remove'])];
  return ['RemoveAt', 'ContainsKey', 'Contains'].includes(method.text) ? [candidate(method)] : [];
}
