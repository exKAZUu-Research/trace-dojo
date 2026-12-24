import type { Node } from '@willbooster/web-tree-sitter';

import type { Candidate } from '../../types';

export function stringConstants(constants: ReadonlyMap<string, Node>): Map<string, Node> {
  const strings = new Map<string, Node>();
  for (const [name, value] of constants) {
    if (stringValue(value, strings)) strings.set(name, value);
  }
  return strings;
}

function stringValue(value: Node | null, strings: ReadonlyMap<string, Node>): boolean {
  if (value?.type === 'string') return true;
  if (value?.type === 'identifier') return strings.has(value.text);
  if (value?.type !== 'binary_expression' || value.childForFieldName('operator')?.text !== '+') return false;
  return (
    stringValue(value.childForFieldName('left'), strings) && stringValue(value.childForFieldName('right'), strings)
  );
}

export function variableCandidates(root: Node, strings: ReadonlyMap<string, Node>): Candidate[] {
  const candidates: Candidate[] = [];
  const names = new Set<string>();
  const priorStrings: string[] = [];
  for (const node of root.descendantsOfType(['variable_declarator', 'assignment_expression'])) {
    const declaration = node.type === 'variable_declarator';
    const value = node.childForFieldName(declaration ? 'value' : 'right');
    const name = node.childForFieldName('name');
    if (name && value && strings.get(name.text)?.startIndex === value.startIndex) {
      candidates.push(...stringReferences(value, priorStrings));
      priorStrings.push(name.text);
      continue;
    }
    if (value?.type === 'identifier')
      candidates.push({ start: value.startIndex, end: value.endIndex, replacements: [...names] });
    if (name?.type === 'identifier' && (value?.type === 'number' || value?.type === 'identifier')) names.add(name.text);
  }
  return candidates;
}

function stringReferences(value: Node, names: string[]): Candidate[] {
  if (value.type === 'identifier') return [{ start: value.startIndex, end: value.endIndex, replacements: [...names] }];
  const left = value.childForFieldName('left');
  const right = value.childForFieldName('right');
  if (left?.type !== 'identifier' || right?.type !== 'identifier') return [];
  return [
    { start: left.startIndex, end: left.endIndex, replacements: [right.text] },
    { start: right.startIndex, end: right.endIndex, replacements: [left.text] },
  ];
}
