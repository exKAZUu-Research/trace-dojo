import type { Node } from '@willbooster/web-tree-sitter';

import type { Candidate, Selector } from '../../types';

interface RegisteredKey {
  node: Node;
  present: boolean;
}

export function collectionCandidates(
  kind: 'Map' | 'Set',
  members: Node[],
  selectors: ReadonlySet<Selector>
): Candidate[] {
  const candidates = selectors.has('member') ? members.flatMap(sizeBlank) : [];
  const keys = new Map<string, RegisteredKey>();
  const lastGet = members.findLast((member) => member.childForFieldName('property')?.text === 'get');
  for (const member of members) {
    const property = member.childForFieldName('property');
    if (!property) continue;
    const call = member.parent;
    if (call?.type !== 'call_expression') continue;
    if (property.text === 'clear') keys.clear();
    const args = methodArguments(call, kind, property.text);
    if (!args) continue;
    const standalone = call.parent?.type === 'expression_statement' && call.parent.parent?.type === 'program';
    if (selectors.has('call')) candidates.push(methodCandidate(property, kind, standalone));
    if (selectors.has('literal'))
      candidates.push(...keyCandidates(property, args.firstNamedChild, keys, lastGet, standalone));
  }
  return candidates;
}

function sizeBlank(member: Node): Candidate[] {
  const property = member.childForFieldName('property');
  if (property?.text !== 'size') return [];
  return [{ start: property.startIndex, end: property.endIndex, replacements: [] }];
}

function methodArguments(call: Node, kind: 'Map' | 'Set', method: string): Node | undefined {
  const args = call.childForFieldName('arguments');
  if (method === 'set' && kind === 'Map' && args?.namedChildCount === 2) return args;
  if (args?.namedChildCount !== 1) return;
  if (method === 'has' || method === 'delete' || method === (kind === 'Map' ? 'get' : 'add')) return args;
}

function methodCandidate(property: Node, kind: string, standalone: boolean): Candidate {
  const swap = kind === 'Set' && standalone && (property.text === 'add' || property.text === 'delete');
  const replacements = swap ? [property.text === 'add' ? 'delete' : 'add'] : [];
  return { start: property.startIndex, end: property.endIndex, replacements };
}

function keyCandidates(
  property: Node,
  key: Node | null,
  keys: Map<string, RegisteredKey>,
  lastGet: Node | undefined,
  standalone: boolean
): Candidate[] {
  const method = property.text;
  const id = key ? literalKey(key) : undefined;
  if (!key || id === undefined) {
    if (method === 'delete') keys.clear();
    return [];
  }
  if (method === 'set' || method === 'add') {
    if (standalone) keys.set(id, { node: key, present: true });
    return [];
  }
  const current = keys.get(id);
  if (method !== 'has' && !current?.present) return [];
  if (method === 'delete' && current) current.present = false;
  const unsafe = method === 'delete' && lastGet && lastGet.startIndex > property.startIndex;
  const replacements = unsafe ? [] : replacementKeys(keys, key.type, method === 'has');
  return [{ start: key.startIndex, end: key.endIndex, replacements }];
}

function replacementKeys(keys: ReadonlyMap<string, RegisteredKey>, type: string, includeDeleted: boolean): string[] {
  return [...keys.values()]
    .filter(({ node, present }) => (present || includeDeleted) && node.type === type)
    .map(({ node }) => node.text);
}

function literalKey(key: Node): string | undefined {
  if (key.type === 'string' && !key.text.includes('\\')) return `string:${key.text.slice(1, -1)}`;
  if (key.type === 'number' && /^\d+$/.test(key.text)) return key.text;
}
