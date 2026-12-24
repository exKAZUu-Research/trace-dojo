import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseSource } from '../../../../interpreter/treeSitter';
import { applyRules, type NodeRule } from '../../applyRules';
import { uniqueCandidates } from '../../candidates';
import type { Candidate, Selector } from '../../types';
import { operatorFamilies, operatorFamily, type OperatorSelector, replacementsFor, type Role } from './mutations';
import { callArguments, isConstruction, isVariableUse, meaningfulChildren } from './sourceFacts';

const parser = await loadParser('@willbooster/tree-sitter-zig/tree-sitter-zig.wasm');

type Emit = (node: Node | null | undefined, role?: Role, start?: number, end?: number) => void;
interface Rule extends NodeRule<Emit> {
  selector: Selector;
}

/**
 * The Zig counterpart of the Java rules: headers expose their keywords and parts but never their bodies, calls expose
 * the call, receiver, name and arguments, and operators and literals expose themselves. `variableDeclaration` exposes
 * a `const` or `var` declaration, `assignment` an assignment statement, and `throw` Zig's error handling: `try`,
 * `catch` and the `error.Name` values.
 */
const rules: Rule[] = [
  {
    selector: 'for',
    nodeTypes: ['for_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['for']);
      for (const child of headerParts(node)) emit(child);
    },
  },
  {
    selector: 'while',
    nodeTypes: ['while_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['while']);
      for (const child of headerParts(node)) emit(child);
    },
  },
  {
    selector: 'if',
    nodeTypes: ['if_statement', 'if_expression'],
    collect: (node, emit) => {
      keywords(node, emit, ['if']);
      emit(node.childForFieldName('condition'));
    },
  },
  { selector: 'if', nodeTypes: ['else_clause'], collect: (node, emit) => keywords(node, emit, ['else']) },
  {
    selector: 'switch',
    nodeTypes: ['switch_expression'],
    collect: (node, emit) => {
      keywords(node, emit, ['switch']);
      emit(meaningfulChildren(node).find((child) => child.type !== 'switch_case'));
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['switch_case'],
    collect: (node, emit) => {
      const arrow = node.children.findIndex((child) => child?.type === '=>');
      const patterns = node.children.slice(0, arrow).filter((child): child is Node => !!child && child.type !== ',');
      if (patterns.length > 0) emit(node, 'expression', patterns[0].startIndex, patterns.at(-1)!.endIndex);
    },
  },
  ...(Object.keys(operatorFamilies) as OperatorSelector[]).map((selector) => ({
    selector,
    nodeTypes: ['binary_expression', 'unary_expression', 'assignment_expression', 'variable_declaration'],
    collect: (node: Node, emit: Emit) => {
      if (isDeclaration(node) || isDiscard(node)) return;
      for (const child of node.children)
        if (child && !child.isNamed && operatorFamily(child.text) === selector) emit(child, 'operator');
    },
  })),
  {
    selector: 'literal',
    nodeTypes: ['integer', 'boolean'],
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
    nodeTypes: ['variable_declaration'],
    collect: (node, emit) => {
      if (!isDeclaration(node) || !inFunction(node)) return;
      emit(node, 'statement');
      keywords(node, emit, ['const', 'var']);
      emit(initializer(node));
    },
  },
  {
    selector: 'assignment',
    nodeTypes: ['variable_declaration', 'assignment_expression'],
    collect: (node, emit) => {
      if (isDeclaration(node) || isDiscard(node)) return;
      const parts = meaningfulChildren(node);
      emit(node, 'statement', node.startIndex, parts.at(-1)?.endIndex);
      for (const part of parts) emit(part);
    },
  },
  {
    selector: 'call',
    nodeTypes: ['call_expression'],
    collect: (node, emit) => {
      if (isConstruction(node)) return;
      emit(node);
      const callee = node.childForFieldName('function');
      if (callee?.type === 'field_expression') {
        emitReceiver(callee.childForFieldName('object'), emit);
        emit(callee.childForFieldName('member'), 'name');
      }
      emitArguments(node, emit);
    },
  },
  {
    selector: 'construction',
    nodeTypes: ['call_expression'],
    collect: (node, emit) => {
      if (!isConstruction(node)) return;
      emit(node);
      emit(node.childForFieldName('function')?.childForFieldName('object'), 'type');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'member',
    nodeTypes: ['field_expression'],
    collect: (node, emit) => {
      if (node.parent?.type === 'call_expression' && node.parent.childForFieldName('function')?.id === node.id) return;
      emit(node);
      emitReceiver(node.childForFieldName('object'), emit);
      emit(node.childForFieldName('member'));
    },
  },
  {
    selector: 'array',
    nodeTypes: ['index_expression'],
    collect: (node, emit) => {
      emit(node);
      emit(node.childForFieldName('object'));
      emit(node.childForFieldName('index'));
    },
  },
  {
    selector: 'array',
    nodeTypes: ['initializer_list'],
    collect: (node, emit) => {
      if (meaningfulChildren(node).some((child) => child.type === 'field_initializer')) return;
      for (const child of meaningfulChildren(node)) emit(child);
    },
  },
  { selector: 'return', nodeTypes: ['return_expression'], collect: operandStatement },
  {
    selector: 'throw',
    nodeTypes: ['try_expression', 'catch_expression'],
    collect: (node, emit) => {
      keywords(node, emit, ['try', 'catch']);
      if (node.type === 'catch_expression') emit(meaningfulChildren(node).at(-1));
    },
  },
  { selector: 'throw', nodeTypes: ['error_type'], collect: (node, emit) => emit(node) },
  { selector: 'break', nodeTypes: ['break_expression'], collect: (node, emit) => keywords(node, emit, ['break']) },
  {
    selector: 'continue',
    nodeTypes: ['continue_expression'],
    collect: (node, emit) => keywords(node, emit, ['continue']),
  },
];

/** Parser nodes never escape the lifetime of parseSource. */
export function collectZigCandidates(source: string, selectors: readonly Selector[]): Candidate[] {
  const enabled = rules.filter((rule) => selectors.includes(rule.selector));
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const candidates: Candidate[] = [];
    applyRules(root, enabled, emitter(source, candidates, selectors), (node) =>
      ['comment', 'string', 'builtin_function'].includes(node.type)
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

/** The parts of a loop header between its parentheses: the condition or iterables, and a `while`'s continuation. */
function headerParts(node: Node): Node[] {
  const parts: Node[] = [];
  let depth = 0;
  for (const child of node.children) {
    if (!child) continue;
    if (child.type === '(') depth++;
    else if (child.type === ')') depth--;
    else if (depth > 0 && child.isNamed && child.type !== 'comment') parts.push(child);
  }
  return parts;
}

function isDeclaration(node: Node): boolean {
  return (
    node.type === 'variable_declaration' && node.children.some((child) => ['const', 'var'].includes(child?.type ?? ''))
  );
}

/** `_ = value;` only tells the compiler that a value is used on purpose. */
function isDiscard(node: Node): boolean {
  return node.type === 'variable_declaration' && meaningfulChildren(node)[0]?.text === '_';
}

function inFunction(node: Node): boolean {
  for (let current = node.parent; current; current = current.parent)
    if (current.type === 'function_declaration') return true;
  return false;
}

function initializer(node: Node): Node | undefined {
  const equals = node.children.findIndex((child) => child?.type === '=');
  return equals === -1 ? undefined : (node.children.slice(equals + 1).find((child) => child?.isNamed) ?? undefined);
}

function keywords(node: Node, emit: Emit, words: string[]): void {
  for (const child of node.children) if (child && !child.isNamed && words.includes(child.text)) emit(child, 'keyword');
}

function operandStatement(node: Node, emit: Emit): void {
  emit(node, 'statement');
  for (const child of meaningfulChildren(node)) emit(child);
}

/** `self` is the only name a method's receiver can have, so a blank on it would test nothing. */
function emitReceiver(node: Node | null, emit: Emit): void {
  if (node?.text !== 'self') emit(node);
}

function emitArguments(node: Node, emit: Emit): void {
  const args = callArguments(node);
  for (const child of args) emit(child);
  if (args.length > 0) emit(node, 'arguments', args[0].startIndex, args.at(-1)!.endIndex);
}
