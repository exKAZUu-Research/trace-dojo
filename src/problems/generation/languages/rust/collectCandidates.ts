import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseSource } from '../../../../interpreter/treeSitter';
import { uniqueCandidates } from '../../candidates';
import type { Candidate, Selector } from '../../types';
import { applyRules, type NodeRule } from '../python/visit';
import {
  OPERATOR_NODES,
  operatorFamilies,
  operatorFamily,
  type OperatorSelector,
  replacementsFor,
  type Role,
} from './mutations';
import { descendants, isConstruction, isVariableUse, meaningfulChildren, resultExpression } from './sourceFacts';

const parser = await loadParser('@willbooster/tree-sitter-rust/tree-sitter-rust.wasm');

type Emit = (node: Node | null | undefined, role?: Role, start?: number, end?: number) => void;
interface Rule extends NodeRule<Emit> {
  selector: Selector;
}

/**
 * The Rust counterpart of the Java rules: headers expose their keywords and parts but never their bodies,
 * calls expose the call, receiver, name and arguments, and operators and literals expose themselves.
 * `while` also exposes `loop`, `switch` a `match`, `return` a function's final expression, `modifier` the `pub` and
 * the `self` parameter of a method, and `throw` the `Err(…)` and `?` that hand an error to the caller.
 */
const rules: Rule[] = [
  {
    selector: 'for',
    nodeTypes: ['for_expression'],
    collect: (node, emit) => {
      keywords(node, emit, ['for']);
      fields(node, emit, ['pattern', 'value']);
      const range = descendants(node.childForFieldName('value') ?? node, 'range_expression')[0];
      if (range) keywords(range, emit, ['..', '..=']);
    },
  },
  {
    selector: 'while',
    nodeTypes: ['while_expression', 'loop_expression'],
    collect: (node, emit) => {
      keywords(node, emit, ['while', 'loop']);
      fields(node, emit, ['condition']);
    },
  },
  {
    selector: 'if',
    nodeTypes: ['if_expression', 'else_clause'],
    collect: (node, emit) => {
      keywords(node, emit, ['if', 'else']);
      fields(node, emit, ['condition']);
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['match_expression'],
    collect: (node, emit) => {
      keywords(node, emit, ['match']);
      fields(node, emit, ['value']);
    },
  },
  { selector: 'switch', nodeTypes: ['match_arm'], collect: (node, emit) => fields(node, emit, ['pattern']) },
  ...(Object.keys(operatorFamilies) as OperatorSelector[]).map((selector) => ({
    selector,
    nodeTypes: [...OPERATOR_NODES],
    collect: (node: Node, emit: Emit) => {
      for (const child of node.children) {
        if (!child || child.isNamed || operatorFamily(child.text) !== selector) continue;
        // A dereference shares its token with a multiplication, which its lecture does not teach.
        if (node.type !== 'unary_expression' || child.text !== '*') emit(child, 'operator');
      }
    },
  })),
  {
    selector: 'literal',
    nodeTypes: ['integer_literal', 'string_literal', 'char_literal', 'boolean_literal'],
    collect: (node, emit) => emit(node),
  },
  {
    selector: 'variableReference',
    nodeTypes: ['identifier'],
    collect: (node, emit) => {
      if (isVariableUse(node) && node.parent?.type !== 'token_tree') emit(node);
    },
  },
  {
    selector: 'variableDeclaration',
    nodeTypes: ['let_declaration', 'const_item'],
    collect: (node, emit) => {
      emit(node, 'statement');
      keywords(node, emit, ['let', 'const']);
      fields(node, emit, ['value']);
    },
  },
  {
    selector: 'assignment',
    nodeTypes: ['assignment_expression', 'compound_assignment_expr'],
    collect: (node, emit) => {
      emit(node, 'statement');
      fields(node, emit, ['left', 'right']);
    },
  },
  {
    selector: 'call',
    nodeTypes: ['call_expression'],
    collect: (node, emit) => {
      if (isConstruction(node) || isError(node)) return;
      emit(node);
      const callee = node.childForFieldName('function');
      if (callee?.type === 'field_expression') {
        fields(callee, emit, ['value']);
        emit(callee.childForFieldName('field'), 'name');
      } else if (callee?.type === 'scoped_identifier') emit(callee.childForFieldName('name'), 'name');
      else emit(callee, 'name');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'construction',
    nodeTypes: ['call_expression', 'struct_expression'],
    collect: (node, emit) => {
      if (!isConstruction(node)) return;
      emit(node);
      if (node.type === 'struct_expression') {
        for (const field of meaningfulChildren(node.childForFieldName('body') ?? node)) emit(field);
        return;
      }
      emit(node.childForFieldName('function')?.childForFieldName('path'), 'type');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'member',
    nodeTypes: ['field_expression'],
    collect: (node, emit) => {
      if (node.parent?.type === 'call_expression' && node.parent.childForFieldName('function')?.id === node.id) return;
      emit(node);
      fields(node, emit, ['value', 'field']);
    },
  },
  {
    selector: 'array',
    nodeTypes: ['array_expression', 'index_expression'],
    collect: (node, emit) => {
      emit(node);
      for (const child of meaningfulChildren(node)) emit(child);
    },
  },
  {
    selector: 'array',
    nodeTypes: ['macro_invocation'],
    collect: (node, emit) => {
      if (node.childForFieldName('macro')?.text === 'vec') emit(node);
    },
  },
  {
    selector: 'return',
    nodeTypes: ['return_expression'],
    collect: (node, emit) => {
      emit(node, 'statement');
      for (const child of meaningfulChildren(node)) emit(child);
    },
  },
  { selector: 'return', nodeTypes: ['function_item'], collect: (node, emit) => emit(resultExpression(node)) },
  {
    selector: 'throw',
    nodeTypes: ['call_expression'],
    collect: (node, emit) => {
      if (!isError(node)) return;
      emit(node);
      emitArguments(node, emit);
    },
  },
  { selector: 'throw', nodeTypes: ['try_expression'], collect: (node, emit) => keywords(node, emit, ['?']) },
  { selector: 'break', nodeTypes: ['break_expression'], collect: jump },
  { selector: 'continue', nodeTypes: ['continue_expression'], collect: jump },
  {
    selector: 'modifier',
    nodeTypes: ['visibility_modifier', 'self_parameter'],
    collect: (node, emit) => emit(node, 'statement'),
  },
];

/** Parser nodes never escape the lifetime of parseSource. */
export function collectRustCandidates(source: string, selectors: readonly Selector[]): Candidate[] {
  const enabled = rules.filter((rule) => selectors.includes(rule.selector));
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const candidates: Candidate[] = [];
    applyRules(root, enabled, emitter(source, candidates, selectors), (node) =>
      ['line_comment', 'string_literal', 'use_declaration'].includes(node.type)
    );
    return uniqueCandidates(candidates);
  });
}

/** Records the range of a node, or of a run of its children, with the edits that turn it into a bug. */
function emitter(source: string, candidates: Candidate[], selectors: readonly Selector[]): Emit {
  return (node, role = 'expression', start = node?.startIndex, end = node?.endIndex) => {
    if (!node || start === undefined || end === undefined) return;
    candidates.push({ start, end, replacements: replacementsFor(node, role, source.slice(start, end), selectors) });
  };
}

function keywords(node: Node, emit: Emit, words: string[]): void {
  for (const child of node.children) if (child && !child.isNamed && words.includes(child.text)) emit(child, 'keyword');
}

function fields(node: Node, emit: Emit, names: string[]): void {
  for (const name of names) emit(node.childForFieldName(name));
}

/** The keyword of a jump, and the label or the value it carries. */
function jump(node: Node, emit: Emit): void {
  keywords(node, emit, ['break', 'continue']);
  for (const child of meaningfulChildren(node)) emit(child);
}

function emitArguments(node: Node, emit: Emit): void {
  const args = node.childForFieldName('arguments');
  if (!args) return;
  const children = meaningfulChildren(args);
  for (const child of children) emit(child);
  if (children.length > 0) emit(args, 'arguments', children[0].startIndex, children.at(-1)!.endIndex);
}

function isError(call: Node): boolean {
  return call.childForFieldName('function')?.text === 'Err';
}
