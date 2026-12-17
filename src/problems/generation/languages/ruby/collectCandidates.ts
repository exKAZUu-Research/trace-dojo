import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseSource } from '../../../../interpreter/treeSitter';
import { uniqueCandidates } from '../../candidates';
import type { Candidate, Selector } from '../../types';
import { applyRules, type NodeRule } from '../python/visit';
import { operatorFamilies, operatorFamily, type OperatorSelector, replacementsFor, type Role } from './mutations';
import { isConstruction, isIteration, isVariableUse, meaningfulChildren } from './sourceFacts';

const parser = await loadParser('@willbooster/tree-sitter-ruby/tree-sitter-ruby.wasm');

type Emit = (node: Node | null | undefined, role?: Role, start?: number, end?: number) => void;
interface Rule extends NodeRule<Emit> {
  selector: Selector;
}

/** Calls that declare rather than compute; the `modifier` and `throw` rules expose them instead of `call`. */
const DECLARING_CALLS = new Set([
  'attr_reader',
  'attr_writer',
  'attr_accessor',
  'private',
  'public',
  'include',
  'raise',
]);

/**
 * The Ruby counterpart of the Java rules: headers expose their keywords and parts but never their bodies,
 * calls expose the call, receiver, name and arguments, and operators and literals expose themselves.
 * A call with a block such as `3.times do` heads a loop, so the `for` rule exposes it in place of `call`;
 * `switch` reads as `case`, `continue` as `next`, and `variableDeclaration` as an assignment to a plain name.
 */
const rules: Rule[] = [
  {
    selector: 'for',
    nodeTypes: ['call'],
    collect: (node, emit) => {
      if (!isIteration(node)) return;
      emit(node.childForFieldName('receiver'));
      emit(node.childForFieldName('method'), 'name');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'for',
    nodeTypes: ['for'],
    collect: (node, emit) => fields(node, emit, ['pattern', 'value']),
  },
  {
    selector: 'while',
    nodeTypes: ['while', 'until', 'while_modifier', 'until_modifier'],
    collect: (node, emit) => {
      keywords(node, emit, ['while', 'until']);
      fields(node, emit, ['condition']);
    },
  },
  {
    selector: 'if',
    nodeTypes: ['if', 'elsif', 'unless', 'if_modifier', 'unless_modifier'],
    collect: (node, emit) => {
      keywords(node, emit, ['if', 'elsif', 'unless']);
      fields(node, emit, ['condition']);
    },
  },
  { selector: 'if', nodeTypes: ['else'], collect: (node, emit) => keywords(node, emit, ['else']) },
  {
    selector: 'switch',
    nodeTypes: ['case'],
    collect: (node, emit) => {
      keywords(node, emit, ['case']);
      fields(node, emit, ['value']);
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['when'],
    collect: (node, emit) => {
      keywords(node, emit, ['when']);
      for (const pattern of node.childrenForFieldName('pattern')) emit(pattern);
    },
  },
  ...(Object.keys(operatorFamilies) as OperatorSelector[]).map((selector) => ({
    selector,
    nodeTypes: ['binary', 'unary', 'assignment', 'operator_assignment'],
    collect: (node: Node, emit: Emit) => {
      for (const child of node.children)
        if (child && !child.isNamed && operatorFamily(child.text) === selector) emit(child, 'operator');
    },
  })),
  {
    selector: 'literal',
    nodeTypes: ['integer', 'string', 'true', 'false'],
    collect: (node, emit) => emit(node),
  },
  {
    selector: 'variableReference',
    nodeTypes: ['identifier'],
    collect: (node, emit) => {
      if (isVariableUse(node)) emit(node);
    },
  },
  {
    selector: 'variableDeclaration',
    nodeTypes: ['assignment'],
    collect: (node, emit) => {
      if (node.childForFieldName('left')?.type !== 'identifier') return;
      emit(node);
      fields(node, emit, ['right']);
    },
  },
  {
    selector: 'assignment',
    nodeTypes: ['assignment', 'operator_assignment'],
    collect: (node, emit) => {
      emit(node);
      fields(node, emit, ['left', 'right']);
    },
  },
  {
    selector: 'call',
    nodeTypes: ['call'],
    collect: (node, emit) => {
      const name = node.childForFieldName('method');
      if (isConstruction(node) || isIteration(node) || DECLARING_CALLS.has(name?.text ?? '')) return;
      if (!node.childForFieldName('block')) emit(node);
      emit(node.childForFieldName('receiver'));
      emit(name, 'name');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'construction',
    nodeTypes: ['call'],
    collect: (node, emit) => {
      if (!isConstruction(node)) return;
      emit(node);
      emit(node.childForFieldName('receiver'), 'type');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'member',
    nodeTypes: ['instance_variable', 'class_variable'],
    collect: (node, emit) => emit(node),
  },
  {
    selector: 'modifier',
    nodeTypes: ['call', 'identifier'],
    collect: (node, emit) => {
      const name = node.type === 'call' ? node.childForFieldName('method') : node;
      if (['attr_reader', 'attr_writer', 'attr_accessor'].includes(name?.text ?? '')) emit(name, 'name');
      else if (node.type === 'identifier' && ['private', 'public'].includes(node.text) && !isVariableUse(node))
        emit(node, 'keyword');
    },
  },
  {
    selector: 'array',
    nodeTypes: ['array'],
    collect: (node, emit) => {
      emit(node);
      for (const child of meaningfulChildren(node)) emit(child);
    },
  },
  {
    selector: 'array',
    nodeTypes: ['element_reference'],
    collect: (node, emit) => {
      emit(node);
      for (const child of meaningfulChildren(node)) emit(child);
    },
  },
  { selector: 'return', nodeTypes: ['return'], collect: operandStatement },
  {
    selector: 'throw',
    nodeTypes: ['call'],
    collect: (node, emit) => {
      if (node.childForFieldName('receiver') || node.childForFieldName('method')?.text !== 'raise') return;
      emit(node, 'statement');
      const args = node.childForFieldName('arguments');
      for (const child of args ? meaningfulChildren(args) : []) emit(child);
    },
  },
  { selector: 'break', nodeTypes: ['break'], collect: (node, emit) => keywords(node, emit, ['break']) },
  { selector: 'continue', nodeTypes: ['next'], collect: (node, emit) => keywords(node, emit, ['next']) },
];

/** Parser nodes never escape the lifetime of parseSource. */
export function collectRubyCandidates(source: string, selectors: readonly Selector[]): Candidate[] {
  const enabled = rules.filter((rule) => selectors.includes(rule.selector));
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const candidates: Candidate[] = [];
    applyRules(
      root,
      enabled,
      emitter(source, candidates, selectors),
      (node) => node.type === 'comment' || node.type === 'string'
    );
    return uniqueCandidates(candidates);
  });
}

/** Records the range of a node, or of a run of its children, with the edits that turn it into a bug. */
function emitter(source: string, candidates: Candidate[], selectors: readonly Selector[]): Emit {
  return (node, role = 'expression', start = node?.startIndex, end = node?.endIndex) => {
    if (!node || start === undefined || end === undefined) return;
    while (start < end && /\s/.test(source[start])) start++;
    while (end > start && /\s/.test(source[end - 1])) end--;
    if (start >= end) return;
    candidates.push({ start, end, replacements: replacementsFor(node, role, source.slice(start, end), selectors) });
  };
}

function keywords(node: Node, emit: Emit, words: string[]): void {
  for (const child of node.children) if (child && !child.isNamed && words.includes(child.text)) emit(child, 'keyword');
}

function fields(node: Node, emit: Emit, names: string[]): void {
  for (const name of names) {
    const parts = node.childrenForFieldName(name);
    if (parts.length > 1) emit(node, 'expression', parts[0].startIndex, parts.at(-1)!.endIndex);
    else emit(parts[0]);
  }
}

function operandStatement(node: Node, emit: Emit): void {
  emit(node, 'statement');
  for (const child of meaningfulChildren(node))
    for (const operand of child.type === 'argument_list' ? meaningfulChildren(child) : [child]) emit(operand);
}

function emitArguments(node: Node, emit: Emit): void {
  const args = node.childForFieldName('arguments');
  if (!args) return;
  const children = meaningfulChildren(args);
  for (const child of children) emit(child);
  if (children.length > 0) emit(args, 'arguments', children[0].startIndex, children.at(-1)!.endIndex);
}
