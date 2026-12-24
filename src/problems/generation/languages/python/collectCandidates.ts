import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseSource } from '../../../../interpreter/treeSitter';
import type { Candidate, Selector } from '../../types';
import { operatorFamilies, operatorFamily, type OperatorSelector, replacementsFor, type Role } from './mutations';
import { isConstruction, isVariableUse, meaningfulChildren } from './sourceFacts';
import { applyRules, type NodeRule } from './visit';

const parser = await loadParser('@willbooster/tree-sitter-python/tree-sitter-python.wasm');
const COMPOUND_STATEMENTS = new Set(['if_statement', 'for_statement', 'while_statement', 'match_statement']);
/** Headers that keep the clause chain valid and evaluate an unknown name wherever Python reaches the clause. */
const CLAUSE_PROBES = new Map([
  ['elif', 'elif unknown_name and'],
  ['else', 'elif unknown_name'],
  ['case', 'case _ if unknown_name and'],
]);

type Emit = (node: Node | null | undefined, role?: Role, start?: number, end?: number) => void;
interface Rule extends NodeRule<Emit> {
  selector: Selector;
}

/**
 * The Python counterpart of the Java rules: headers expose their keywords and parts but never their bodies,
 * calls expose the call, receiver, name and arguments, and operators and literals expose themselves.
 * Python has no declarations, so `variableDeclaration` exposes an assignment that binds a plain name.
 */
const rules: Rule[] = [
  {
    selector: 'for',
    nodeTypes: ['for_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['for']);
      fields(node, emit, ['left', 'right']);
    },
  },
  {
    selector: 'while',
    nodeTypes: ['while_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['while']);
      fields(node, emit, ['condition']);
    },
  },
  {
    selector: 'if',
    nodeTypes: ['if_statement', 'elif_clause'],
    collect: (node, emit) => {
      keywords(node, emit, ['if', 'elif']);
      fields(node, emit, ['condition']);
    },
  },
  { selector: 'if', nodeTypes: ['else_clause'], collect: (node, emit) => keywords(node, emit, ['else']) },
  {
    selector: 'switch',
    nodeTypes: ['match_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['match']);
      fields(node, emit, ['subject']);
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['case_clause'],
    collect: (node, emit) => {
      keywords(node, emit, ['case']);
      for (const child of meaningfulChildren(node)) if (child.type === 'case_pattern') emit(child);
    },
  },
  ...(Object.keys(operatorFamilies) as OperatorSelector[]).map((selector) => ({
    selector,
    nodeTypes: [
      'binary_operator',
      'comparison_operator',
      'boolean_operator',
      'not_operator',
      'unary_operator',
      'assignment',
      'augmented_assignment',
    ],
    collect: (node: Node, emit: Emit) => {
      for (const child of node.children)
        if (child && !child.isNamed && operatorFamily(child.text) === selector) emit(child, 'operator');
    },
  })),
  {
    selector: 'literal',
    nodeTypes: ['integer', 'float', 'string', 'true', 'false', 'none'],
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
    nodeTypes: ['assignment', 'augmented_assignment'],
    collect: (node, emit) => {
      emit(node);
      fields(node, emit, ['left', 'right']);
    },
  },
  {
    selector: 'call',
    nodeTypes: ['call'],
    collect: (node, emit) => {
      if (isConstruction(node)) return;
      emit(node);
      const callee = node.childForFieldName('function');
      if (callee?.type === 'attribute') {
        fields(callee, emit, ['object']);
        emit(callee.childForFieldName('attribute'), 'name');
      }
      emitArguments(node, emit);
    },
  },
  {
    selector: 'construction',
    nodeTypes: ['call'],
    collect: (node, emit) => {
      if (!isConstruction(node)) return;
      emit(node);
      emit(node.childForFieldName('function'), 'type');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'member',
    nodeTypes: ['attribute'],
    collect: (node, emit) => {
      if (node.parent?.type === 'call' && node.parent.childForFieldName('function')?.id === node.id) return;
      emit(node);
      fields(node, emit, ['object', 'attribute']);
    },
  },
  {
    selector: 'array',
    nodeTypes: ['list'],
    collect: (node, emit) => {
      emit(node);
      for (const child of meaningfulChildren(node)) emit(child);
    },
  },
  {
    selector: 'array',
    nodeTypes: ['subscript'],
    collect: (node, emit) => {
      emit(node);
      fields(node, emit, ['value', 'subscript']);
    },
  },
  { selector: 'return', nodeTypes: ['return_statement'], collect: operandStatement },
  { selector: 'throw', nodeTypes: ['raise_statement'], collect: operandStatement },
  { selector: 'break', nodeTypes: ['break_statement'], collect: (node, emit) => keywords(node, emit, ['break']) },
  {
    selector: 'continue',
    nodeTypes: ['continue_statement'],
    collect: (node, emit) => keywords(node, emit, ['continue']),
  },
];

/** Parser nodes never escape the lifetime of parseSource. */
export function collectPythonCandidates(source: string, selectors: readonly Selector[]): Candidate[] {
  const enabled = rules.filter((rule) => selectors.includes(rule.selector));
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const candidates: Candidate[] = [];
    applyRules(
      root,
      enabled,
      emitter(source, candidates, selectors),
      (node) => node.type === 'comment' || node.type === 'string'
    );
    return candidates;
  });
}

/**
 * The programs that lose the meaning of the range: with an unknown name in place of it, of an expression or the
 * statement around it, or in the header of the clause it introduces, which fail wherever Python evaluates that name;
 * with an arbitrary value in place of a value around it, which find one that nothing uses; and without the simple
 * statement around it, which also finds a statement that runs without mattering.
 */
export function neutralizedPrograms(source: string, { start, end }: Candidate): string[] {
  const text = source.slice(start, end);
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const programs = new Set<string>();
    const replaceWith = (from: number, to: number, replacements: string[]): void => {
      for (const replacement of replacements) programs.add(source.slice(0, from) + replacement + source.slice(to));
    };
    const clauseProbe = CLAUSE_PROBES.get(text);
    replaceWith(start, end, clauseProbe ? ['unknown_name', clauseProbe] : ['unknown_name']);
    let node = root.descendantForIndex(start, end - 1);
    for (; node && !isStatement(node); node = node.parent)
      replaceWith(node.startIndex, node.endIndex, ['unknown_name', ...arbitraryValues(node)]);
    if (node)
      replaceWith(
        node.startIndex,
        node.endIndex,
        COMPOUND_STATEMENTS.has(node.type) ? ['unknown_name'] : ['unknown_name', 'pass']
      );
    return [...programs];
  });
}

/** `object()` is as truthy as `True`, so only a falsy value shows whether a `True` is read. */
function arbitraryValues(node: Node): string[] {
  const parent = node.parent;
  const isStoredOrPassed =
    parent &&
    (['list', 'argument_list'].includes(parent.type) ||
      (parent.type === 'assignment' && parent.childForFieldName('right')?.id === node.id) ||
      (parent.type === 'default_parameter' && parent.childForFieldName('value')?.id === node.id));
  if (!isStoredOrPassed) return [];
  return [node.type === 'true' ? 'None' : 'object()'];
}

function isStatement(node: Node): boolean {
  return ['module', 'block'].includes(node.parent?.type ?? '') && node.type !== 'case_clause';
}

/** Records the range of a node, or of a run of its children, with the edits that turn it into a bug. */
function emitter(source: string, candidates: Candidate[], selectors: readonly Selector[]): Emit {
  return (original, role = 'expression', start = original?.startIndex, end = original?.endIndex) => {
    if (!original || start === undefined || end === undefined) return;
    const node = unwrapHeader(original, start, end);
    if (node !== original) {
      start = node.startIndex;
      end = node.endIndex;
    }
    while (start < end && /\s/.test(source[start])) start++;
    while (end > start && /\s/.test(source[end - 1])) end--;
    if (start >= end) return;
    candidates.push({ start, end, replacements: replacementsFor(node, role, source.slice(start, end), selectors) });
  };
}

/** Parentheses around a whole header condition stay visible, as they do in Java. */
function unwrapHeader(node: Node, start: number, end: number): Node {
  const parent = node.parent;
  const isCondition =
    parent &&
    ['if_statement', 'elif_clause', 'while_statement'].includes(parent.type) &&
    parent.childForFieldName('condition')?.id === node.id;
  return isCondition && node.type === 'parenthesized_expression' && start === node.startIndex && end === node.endIndex
    ? (meaningfulChildren(node)[0] ?? node)
    : node;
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
  for (const child of meaningfulChildren(node)) emit(child);
}

function emitArguments(node: Node, emit: Emit): void {
  const args = node.childForFieldName('arguments');
  if (!args) return;
  const children = meaningfulChildren(args);
  for (const child of children) emit(child);
  if (children.length > 0) emit(args, 'arguments', children[0].startIndex, children.at(-1)!.endIndex);
}
