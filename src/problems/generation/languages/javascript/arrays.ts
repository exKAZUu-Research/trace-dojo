import type { Node } from '@willbooster/web-tree-sitter';

import type { Candidate, Selector } from '../../types';

export function arrayCandidates(root: Node, selectors: ReadonlySet<Selector>): Candidate[] {
  if (!selectors.has('array') && !selectors.has('member') && !selectors.has('call')) return [];
  const arrays = declaredArrays(root);
  if (arrays.size === 0) return [];
  const candidates = root
    .descendantsOfType('member_expression')
    .flatMap((member) => arrayMember(member, arrays, selectors));
  if (selectors.has('array')) {
    const references = root.descendantsOfType('identifier');
    for (const [name, value] of arrays) candidates.push(...fixedIndices(references, name, value));
  }
  return candidates;
}

function declaredArrays(root: Node): Map<string, Node> {
  const arrays = new Map<string, Node>();
  for (const declaration of root.namedChildren) {
    if (declaration?.type !== 'lexical_declaration') continue;
    for (const variable of declaration.namedChildren) {
      const name = variable?.childForFieldName('name');
      const value = variable?.childForFieldName('value');
      if (name?.type === 'identifier' && value?.type === 'array') arrays.set(name.text, value);
    }
  }
  return arrays;
}

function arrayMember(member: Node, arrays: ReadonlyMap<string, Node>, selectors: ReadonlySet<Selector>): Candidate[] {
  const receiver = member.childForFieldName('object');
  const name = receiver?.type === 'subscript_expression' ? receiver.childForFieldName('object') : receiver;
  const property = member.childForFieldName('property');
  if (name?.type !== 'identifier' || !arrays.has(name.text) || !property) return [];
  const args = member.parent?.childForFieldName('arguments');
  const length = selectors.has('member') && property.text === 'length';
  const method =
    selectors.has('call') &&
    ((property.text === 'push' && args?.namedChildCount === 1) ||
      (property.text === 'pop' && args?.namedChildCount === 0));
  return length || method ? [{ start: property.startIndex, end: property.endIndex, replacements: [] }] : [];
}

// Reading past the end can change a branch without throwing. Require every use to preserve the literal's shape.
function fixedIndices(references: Node[], name: string, value: Node): Candidate[] {
  const declaration = value.parent?.childForFieldName('name');
  const candidates: Candidate[] = [];
  for (const reference of references) {
    if (reference.text !== name || reference.startIndex === declaration?.startIndex) continue;
    const candidate = elementIndex(reference, value);
    if (!candidate) return [];
    candidates.push(candidate);
  }
  return candidates;
}

function elementIndex(receiver: Node, array: Node): Candidate | undefined {
  const access = receiver.parent;
  if (access?.type !== 'subscript_expression' || access.childForFieldName('object')?.startIndex !== receiver.startIndex)
    return;
  const index = access.childForFieldName('index');
  if (index?.type !== 'number' || !/^\d+$/.test(index.text)) return;
  const children = array.children.filter((child) => child?.type !== 'comment');
  if (children.some((child, i) => child?.type === ',' && !children[i - 1]?.isNamed)) return;
  const elements = children.filter((child) => child?.isNamed);
  const position = Number(index.text);
  const item = elements[position];
  if (!item) return;
  if (item.type === 'array') return elementIndex(access, item);
  if (elements.some((element) => element?.type !== 'number')) return;
  const replacements = [position - 1, position + 1]
    .filter((value) => value >= 0 && value < elements.length)
    .map(String);
  return { start: index.startIndex, end: index.endIndex, replacements };
}
