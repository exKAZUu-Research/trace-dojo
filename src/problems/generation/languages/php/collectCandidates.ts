import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseSource } from '../../../../interpreter/treeSitter';
import { applyRules, type NodeRule } from '../../applyRules';
import { trimmedRange } from '../../candidates';
import type { Candidate, Selector } from '../../types';
import { operatorFamilies, operatorFamily, type OperatorSelector, replacementsFor, type Role } from './mutations';
import { argumentList, constructedClass, foreachTargets, isVariableUse, meaningfulChildren } from './sourceFacts';

const parser = await loadParser('@willbooster/tree-sitter-php/tree-sitter-php.wasm');

type Emit = (node: Node | null | undefined, role?: Role, start?: number, end?: number) => void;
interface Rule extends NodeRule<Emit> {
  selector: Selector;
}

/**
 * Unlike the Java rules, headers do not expose structural keywords such as `if`, and `modifier` exposes nothing: a
 * keyword has no replacement, and another access modifier either changes nothing or stops the program, so
 * `requiresEffectiveBlank` would never offer them.
 * `for` also reads `foreach`, `switch` also reads `match`, and `variableDeclaration` reads an assignment to a
 * plain variable.
 */
const rules: Rule[] = [
  {
    selector: 'for',
    nodeTypes: ['for_statement'],
    collect: (node, emit) => fields(node, emit, ['initialize', 'condition', 'update']),
  },
  {
    selector: 'for',
    nodeTypes: ['foreach_statement'],
    collect: (node, emit) => {
      emit(meaningfulChildren(node)[0]);
      for (const target of foreachTargets(node)) emit(target);
    },
  },
  {
    selector: 'while',
    nodeTypes: ['while_statement'],
    collect: emitCondition,
  },
  {
    selector: 'if',
    nodeTypes: ['if_statement', 'else_if_clause'],
    collect: emitCondition,
  },
  {
    selector: 'switch',
    nodeTypes: ['switch_statement', 'match_expression'],
    collect: emitCondition,
  },
  {
    selector: 'switch',
    nodeTypes: ['case_statement'],
    collect: (node, emit) => fields(node, emit, ['value']),
  },
  {
    selector: 'switch',
    nodeTypes: ['match_conditional_expression', 'match_default_expression'],
    collect: (node, emit) => fields(node, emit, ['conditional_expressions', 'return_expression']),
  },
  ...(Object.keys(operatorFamilies) as OperatorSelector[]).map((selector) => ({
    selector,
    nodeTypes: [
      'binary_expression',
      'unary_op_expression',
      'assignment_expression',
      'augmented_assignment_expression',
      'update_expression',
    ],
    collect: (node: Node, emit: Emit) => {
      for (const child of node.children)
        if ((!child.isNamed || child.type === 'assignment_operator') && operatorFamily(child.text) === selector)
          emit(child, 'operator');
    },
  })),
  {
    selector: 'literal',
    nodeTypes: ['integer', 'boolean', 'string', 'encapsed_string'],
    collect: (node, emit) => {
      // The number after `break` counts loops, and one that is too large does not compile.
      if (node.parent?.type !== 'break_statement' && node.parent?.type !== 'continue_statement') emit(node);
    },
  },
  {
    selector: 'variableReference',
    nodeTypes: ['variable_name'],
    collect: (node, emit) => {
      if (isVariableUse(node)) emit(node);
    },
  },
  {
    selector: 'variableDeclaration',
    nodeTypes: ['assignment_expression'],
    collect: (node, emit) => {
      if (node.childForFieldName('left')?.type !== 'variable_name') return;
      emit(node);
      fields(node, emit, ['right']);
    },
  },
  {
    selector: 'assignment',
    nodeTypes: ['assignment_expression', 'augmented_assignment_expression', 'reference_assignment_expression'],
    collect: (node, emit) => {
      emit(node);
      fields(node, emit, ['left', 'right']);
    },
  },
  {
    selector: 'call',
    nodeTypes: ['member_call_expression', 'function_call_expression', 'scoped_call_expression'],
    collect: (node, emit) => {
      emit(node);
      fields(node, emit, ['object', 'scope']);
      emit(node.childForFieldName('name') ?? node.childForFieldName('function'), 'name');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'construction',
    nodeTypes: ['object_creation_expression'],
    collect: (node, emit) => {
      emit(node);
      emit(constructedClass(node), 'type');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'member',
    nodeTypes: ['member_access_expression', 'scoped_property_access_expression'],
    collect: (node, emit) => emit(node),
  },
  {
    selector: 'array',
    nodeTypes: ['array_creation_expression', 'subscript_expression'],
    collect: (node, emit) => {
      emit(node);
      for (const child of meaningfulChildren(node)) emit(child);
    },
  },
  { selector: 'return', nodeTypes: ['return_statement'], collect: operandStatement },
  { selector: 'throw', nodeTypes: ['throw_expression'], collect: operandStatement },
  { selector: 'break', nodeTypes: ['break_statement'], collect: (node, emit) => keywords(node, emit, ['break']) },
  {
    selector: 'continue',
    nodeTypes: ['continue_statement'],
    collect: (node, emit) => keywords(node, emit, ['continue']),
  },
];

/** Parser nodes never escape the lifetime of parseSource. */
export function collectPhpCandidates(source: string, selectors: readonly Selector[]): Candidate[] {
  const enabled = rules.filter((rule) => selectors.includes(rule.selector));
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const candidates: Candidate[] = [];
    applyRules(root, enabled, emitter(source, candidates, selectors), ({ type }) => type === 'comment');
    return candidates;
  });
}

/** Records the range of a node, or of a run of its children, with the edits that turn it into a bug. */
function emitter(source: string, candidates: Candidate[], selectors: readonly Selector[]): Emit {
  return (node, role = 'expression', start = node?.startIndex, end = node?.endIndex) => {
    if (!node || start === undefined || end === undefined) return;
    const range = trimmedRange(source, start, end);
    if (range.start >= range.end) return;
    const text = source.slice(range.start, range.end);
    candidates.push({ ...range, replacements: replacementsFor(node, role, text, selectors) });
  };
}

function keywords(node: Node, emit: Emit, words: string[]): void {
  for (const child of node.children) if (!child.isNamed && words.includes(child.text)) emit(child, 'keyword');
}

function fields(node: Node, emit: Emit, names: string[]): void {
  for (const name of names) emit(node.childForFieldName(name));
}

/** The grammar keeps the parentheses of a condition, which no blank or bug should replace, in its node. */
function emitCondition(node: Node, emit: Emit): void {
  const condition = node.childForFieldName('condition');
  if (condition) emit(meaningfulChildren(condition)[0]);
}

function operandStatement(node: Node, emit: Emit): void {
  emit(node, 'statement');
  for (const child of meaningfulChildren(node)) emit(child);
}

function emitArguments(node: Node, emit: Emit): void {
  const args = argumentList(node);
  const children = args ? meaningfulChildren(args) : [];
  for (const child of children) emit(child);
  if (children.length > 0) emit(args, 'arguments', children[0].startIndex, children.at(-1)!.endIndex);
}
