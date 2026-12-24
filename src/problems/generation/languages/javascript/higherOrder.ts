import type { Node } from '@willbooster/web-tree-sitter';

import type { Candidate, Selector } from '../../types';
import { topLevelConstants } from './references';

export function higherOrderCandidates(root: Node, selectors: ReadonlySet<Selector>): Candidate[] {
  if (!selectors.has('variableReference') && !selectors.has('call')) return [];
  const functions = root.namedChildren.filter((node): node is Node => node?.type === 'function_declaration');
  if (functions.length === 0) return [];
  const calls = topLevelCalls(root);
  const candidates: Candidate[] = [];
  if (selectors.has('variableReference')) candidates.push(...callbacks(functions, calls));
  if (selectors.has('call')) candidates.push(...closureCalls(functions, calls, topLevelConstants(root)));
  return candidates;
}

export function topLevelCalls(root: Node): Node[] {
  return root.descendantsOfType('call_expression').filter((call) => {
    for (let scope = call.parent; scope; scope = scope.parent) {
      if (scope.type.includes('function') || scope.type === 'method_definition' || scope.type === 'statement_block')
        return false;
    }
    return true;
  });
}

function callbacks(functions: Node[], calls: Node[]): Candidate[] {
  const names = new Set<string>();
  const arities = new Map<string, number>();
  for (const fn of functions) {
    const name = fn.childForFieldName('name')!.text;
    names.add(name);
    if (
      fn.descendantsOfType('call_expression').some((call) => call.childForFieldName('function')?.type === 'identifier')
    )
      continue;
    const parameters = fn.childForFieldName('parameters')!;
    if (parameters.namedChildren.every((param) => param?.type === 'identifier'))
      arities.set(name, parameters.namedChildCount);
  }
  return calls.flatMap((call) => {
    const callee = call.childForFieldName('function');
    const args = call.childForFieldName('arguments');
    if (!callee || !args || !acceptsCallback(callee, names)) return [];
    return args.namedChildren.flatMap((argument) => {
      if (argument?.type !== 'identifier' || !arities.has(argument.text)) return [];
      const replacements = [...arities]
        .filter(([name, count]) => name !== callee.text && count === arities.get(argument.text))
        .map(([name]) => name);
      return [{ start: argument.startIndex, end: argument.endIndex, replacements }];
    });
  });
}

function acceptsCallback(callee: Node, names: ReadonlySet<string>): boolean {
  if (callee.type === 'identifier') return names.has(callee.text);
  const method = callee.childForFieldName('property');
  return method?.text === 'map' || method?.text === 'filter';
}

function closureCalls(functions: Node[], calls: Node[], constants: ReadonlyMap<string, Node>): Candidate[] {
  const factories = new Set(functions.filter(returnsClosure).map((fn) => fn.childForFieldName('name')!.text));
  if (factories.size === 0) return [];
  const owners = new Map<string, string>();
  for (const [name, value] of constants) {
    const callee = value.childForFieldName('function');
    if (callee?.type === 'identifier' && factories.has(callee.text)) owners.set(name, callee.text);
  }
  return calls.flatMap((call) => {
    const callee = call.childForFieldName('function');
    if (!callee || !owners.has(callee.text) || call.childForFieldName('arguments')?.namedChildCount !== 0) return [];
    const replacements = [...owners].filter(([, owner]) => owner === owners.get(callee.text)).map(([name]) => name);
    return [{ start: callee.startIndex, end: callee.endIndex, replacements }];
  });
}

function returnsClosure(fn: Node): boolean {
  const statements = fn.childForFieldName('body')!.namedChildren;
  const result = statements.find((node) => node?.type === 'return_statement')?.firstNamedChild;
  return (
    result?.type === 'identifier' &&
    statements.some(
      (node) => node?.type === 'function_declaration' && node.childForFieldName('name')?.text === result.text
    )
  );
}
