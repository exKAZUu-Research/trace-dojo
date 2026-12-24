import type { Node } from '@willbooster/web-tree-sitter';

import type { Candidate, Selector } from '../../types';
import { argumentPair } from './functions';
import { topLevelCalls } from './higherOrder';
import { topLevelConstants } from './references';

export function classCandidates(
  root: Node,
  selectors: ReadonlySet<Selector>,
  blank: boolean,
  includeSuper: boolean
): Candidate[] {
  const classes = root.namedChildren.filter((node): node is Node => node?.type === 'class_declaration');
  if (classes.length === 0) return [];
  const names = new Set(classes.map((node) => node.childForFieldName('name')!.text));
  const candidates: Candidate[] = [];
  if (selectors.has('construction')) candidates.push(...constructions(root, names, blank));
  if (blank && selectors.has('modifier'))
    candidates.push(...classes.flatMap((node) => node.descendantsOfType(['static', 'extends']).map(keyword)));
  if (blank && selectors.has('member')) {
    candidates.push(...classes.flatMap((node) => node.descendantsOfType(['this', 'super']).map(keyword)));
    candidates.push(...root.descendantsOfType('member_expression').flatMap((node) => prototypeAccess(node, names)));
  } else if (blank && includeSuper) {
    candidates.push(...classes.flatMap((node) => node.descendantsOfType('super').map(keyword)));
  }
  if (selectors.has('call')) candidates.push(...receivers(root, names));
  return candidates;
}

function constructions(root: Node, classes: ReadonlySet<string>, blank: boolean): Candidate[] {
  return root
    .descendantsOfType('new_expression')
    .filter((expression) => constructsClass(expression, classes))
    .flatMap((expression) => (blank ? [keyword(expression.firstChild!)] : argumentPair(expression, classes)));
}

function constructsClass(expression: Node, classes: ReadonlySet<string>): boolean {
  const name = expression.childForFieldName('constructor');
  return name?.type === 'identifier' && classes.has(name.text);
}

function keyword(token: Node): Candidate {
  return { start: token.startIndex, end: token.endIndex, replacements: [] };
}

function prototypeAccess(member: Node, classes: ReadonlySet<string>): Candidate[] {
  const receiver = member.childForFieldName('object');
  const property = member.childForFieldName('property');
  if (receiver?.type !== 'identifier' || !classes.has(receiver.text) || property?.text !== 'prototype') return [];
  return [keyword(property)];
}

function receivers(root: Node, classes: ReadonlySet<string>): Candidate[] {
  const instances = new Set<string>();
  for (const [name, value] of topLevelConstants(root)) {
    if (constructsClass(value, classes)) instances.add(name);
  }
  const groups = new Map<string, Node[]>();
  for (const call of topLevelCalls(root)) {
    const method = call.childForFieldName('function');
    const object = method?.childForFieldName('object');
    const property = method?.childForFieldName('property');
    if (
      !object ||
      !property ||
      !instances.has(object.text) ||
      call.childForFieldName('arguments')?.namedChildCount !== 0
    )
      continue;
    const group = groups.get(property.text) ?? [];
    group.push(object);
    groups.set(property.text, group);
  }
  return [...groups.values()].flatMap((group) => {
    const replacements = [...new Set(group.map((receiver) => receiver.text))];
    if (replacements.length < 2) return [];
    return group.map((receiver) => ({ start: receiver.startIndex, end: receiver.endIndex, replacements }));
  });
}
