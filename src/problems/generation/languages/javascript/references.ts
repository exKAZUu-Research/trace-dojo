import type { Node } from '@willbooster/web-tree-sitter';

import type { Candidate, Selector } from '../../types';
import { collectionCandidates } from './collections';
import { stringConstants, variableCandidates } from './variables';

export function referenceCandidates(root: Node, selectors: ReadonlySet<Selector>): Candidate[] {
  if (
    !selectors.has('variableReference') &&
    !selectors.has('call') &&
    !selectors.has('literal') &&
    !selectors.has('member') &&
    !selectors.has('assignment')
  )
    return [];
  const constants = topLevelConstants(root);
  const strings = stringConstants(constants);
  const candidates = selectors.has('variableReference') ? variableCandidates(root, strings) : [];
  const objects = new Map<string, string[]>();
  const collections = new Map<string, 'Map' | 'Set'>();
  for (const [name, value] of constants) {
    const ctor = value.childForFieldName('constructor')?.text;
    if ((ctor === 'Map' || ctor === 'Set') && value.childForFieldName('arguments')?.namedChildCount === 0) {
      collections.set(name, ctor);
      continue;
    }
    const names = numericFields(value);
    if (names) objects.set(name, names);
    else if (selectors.has('assignment')) candidates.push(...copyCandidates(value, objects));
  }
  if (objects.size === 0 && collections.size === 0 && strings.size === 0) return candidates;
  const members = root.descendantsOfType('member_expression').filter(visibleReceiver);
  if (selectors.has('member')) candidates.push(...members.flatMap((member) => fields(member, objects, strings)));
  for (const [name, kind] of collections) {
    const uses = members.filter((member) => member.childForFieldName('object')?.text === name);
    candidates.push(...collectionCandidates(kind, uses, selectors));
  }
  return candidates;
}

export function topLevelConstants(root: Node): Map<string, Node> {
  const constants = new Map<string, Node>();
  for (const variable of root.descendantsOfType('variable_declarator')) {
    const declaration = variable.parent;
    if (declaration?.parent?.type !== 'program' || declaration.childForFieldName('kind')?.text !== 'const') continue;
    const name = variable.childForFieldName('name');
    const value = variable.childForFieldName('value');
    if (name?.type === 'identifier' && value) constants.set(name.text, value);
  }
  return constants;
}

function numericFields(value: Node): string[] | undefined {
  if (value.type !== 'object' || value.namedChildCount === 0) return;
  const names: string[] = [];
  for (const pair of value.namedChildren) {
    const key = pair?.childForFieldName('key');
    if (key?.type !== 'property_identifier' || pair?.childForFieldName('value')?.type !== 'number') return;
    names.push(key.text);
  }
  return names;
}

function copyCandidates(value: Node, objects: ReadonlyMap<string, string[]>): Candidate[] {
  const first = value.firstNamedChild;
  const spread = value.type === 'object' && value.namedChildCount === 1 && first?.type === 'spread_element';
  const source = spread ? first.firstNamedChild : value;
  if (source?.type !== 'identifier' || !objects.has(source.text)) return [];
  const replacement = spread ? source.text : `{ ...${source.text} }`;
  return [{ start: value.startIndex, end: value.endIndex, replacements: [replacement] }];
}

function visibleReceiver(member: Node): boolean {
  const object = member.childForFieldName('object');
  if (object?.type !== 'identifier') return false;
  for (let scope = member.parent; scope; scope = scope.parent) {
    if (scope.type.includes('function') || scope.type === 'catch_clause') return false;
    if (scope.type === 'statement_block' && scope.namedChildren.some((node) => declares(node, object.text)))
      return false;
    const header = scope.childForFieldName('header');
    if (
      header?.childForFieldName('left')?.text === object.text ||
      declares(header?.childForFieldName('initializer'), object.text)
    )
      return false;
  }
  return true;
}

function declares(node: Node | null | undefined, name: string): boolean {
  return (
    node?.type === 'lexical_declaration' &&
    node.namedChildren.some((variable) => variable?.childForFieldName('name')?.text === name)
  );
}

function fields(member: Node, objects: ReadonlyMap<string, string[]>, strings: ReadonlyMap<string, Node>): Candidate[] {
  const receiver = member.childForFieldName('object');
  const property = member.childForFieldName('property');
  if (!receiver || !property) return [];
  if (strings.has(receiver.text) && property.text === 'length')
    return [{ start: property.startIndex, end: property.endIndex, replacements: [] }];
  const names = objects.get(receiver.text);
  if (!names?.includes(property.text)) return [];
  return [{ start: property.startIndex, end: property.endIndex, replacements: names }];
}
