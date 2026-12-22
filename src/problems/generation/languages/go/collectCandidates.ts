import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseSource } from '../../../../interpreter/treeSitter';
import { applyRules, type NodeRule } from '../../applyRules';
import { uniqueCandidates } from '../../candidates';
import {
  emitArguments,
  fields,
  keywords,
  meaningfulChildren,
  operandStatement,
  type RangeEmitter,
} from '../../syntaxRanges';
import type { Candidate, Selector } from '../../types';
import {
  OPERATOR_NODES,
  operatorFamilies,
  operatorFamily,
  type OperatorSelector,
  replacementsFor,
  type Role,
} from './mutations';
import { isConstruction, isVariableUse } from './sourceFacts';

const parser = await loadParser('@willbooster/tree-sitter-go/tree-sitter-go.wasm');

type Emit = RangeEmitter<Role>;
interface Rule extends NodeRule<Emit> {
  selector: Selector;
}

/**
 * The Go counterpart of the Java rules: headers expose their keywords and parts but never their bodies,
 * calls expose the call, receiver, name and arguments, and operators and literals expose themselves.
 * Go writes Java's `while` as a `for` with a condition alone, so `while` exposes that form and `for` the others.
 * `variableDeclaration` exposes `:=` and `var` declarations, `throw` the calls of `panic` and `errors.New`,
 * and `modifier` the `*` of a pointer receiver, which decides whether a method changes its receiver.
 */
const rules: Rule[] = [
  {
    selector: 'for',
    nodeTypes: ['for_statement'],
    collect: (node, emit) => {
      if (isConditionLoop(node)) return;
      keywords(node, emit, ['for']);
      for (const clause of meaningfulChildren(node)) {
        if (clause.type === 'for_clause') fields(clause, emit, ['initializer', 'condition', 'update']);
        if (clause.type === 'range_clause') fields(clause, emit, ['left', 'right']);
      }
    },
  },
  {
    selector: 'while',
    nodeTypes: ['for_statement'],
    collect: (node, emit) => {
      if (!isConditionLoop(node)) return;
      keywords(node, emit, ['for']);
      emit(meaningfulChildren(node)[0]);
    },
  },
  {
    selector: 'if',
    nodeTypes: ['if_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['if', 'else']);
      fields(node, emit, ['initializer', 'condition']);
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['expression_switch_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['switch']);
      fields(node, emit, ['value']);
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['expression_case', 'default_case'],
    collect: (node, emit) => {
      keywords(node, emit, ['case', 'default']);
      fields(node, emit, ['value']);
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['fallthrough_statement'],
    collect: (node, emit) => keywords(node, emit, ['fallthrough']),
  },
  ...(Object.keys(operatorFamilies) as OperatorSelector[]).map((selector) => ({
    selector,
    nodeTypes: [...OPERATOR_NODES],
    collect: (node: Node, emit: Emit) => {
      // A loop update's operators are no candidates: changing `++` to `--` would make the loop run forever.
      if (node.parent?.type === 'for_clause' && node.parent.childForFieldName('update')?.id === node.id) return;
      for (const child of node.children)
        if (child && !child.isNamed && operatorFamily(child.text) === selector) emit(child, 'operator');
    },
  })),
  {
    selector: 'literal',
    nodeTypes: ['int_literal', 'interpreted_string_literal', 'true', 'false'],
    collect: (node, emit) => {
      if (node.parent?.type !== 'import_spec') emit(node);
    },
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
    nodeTypes: ['short_var_declaration'],
    collect: (node, emit) => {
      emit(node, 'statement');
      keywords(node, emit, [':=']);
      fields(node, emit, ['right']);
    },
  },
  {
    selector: 'variableDeclaration',
    nodeTypes: ['var_spec'],
    collect: (node, emit) => {
      keywords(node.parent, emit, ['var']);
      fields(node, emit, ['type', 'value']);
    },
  },
  {
    selector: 'assignment',
    nodeTypes: ['assignment_statement'],
    collect: (node, emit) => {
      emit(node, 'statement');
      fields(node, emit, ['left', 'right']);
    },
  },
  {
    selector: 'call',
    nodeTypes: ['call_expression'],
    collect: (node, emit) => {
      if (isConstruction(node) || isPanic(node) || isErrorsNew(node)) return;
      emit(node);
      const callee = node.childForFieldName('function');
      if (callee?.type === 'selector_expression') {
        fields(callee, emit, ['operand']);
        emit(callee.childForFieldName('field'), 'name');
      } else if (callee?.type === 'identifier') emit(callee, 'name');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'construction',
    nodeTypes: ['call_expression', 'composite_literal'],
    collect: (node, emit) => {
      if (!isConstruction(node)) return;
      emit(node);
      emit(node.childForFieldName(node.type === 'call_expression' ? 'function' : 'type'), 'type');
      if (node.type === 'call_expression') emitArguments(node, emit);
      else for (const element of meaningfulChildren(node.childForFieldName('body') ?? node)) emit(element);
    },
  },
  {
    selector: 'member',
    nodeTypes: ['selector_expression'],
    collect: (node, emit) => {
      if (node.parent?.type === 'call_expression' && node.parent.childForFieldName('function')?.id === node.id) return;
      const operand = node.childForFieldName('operand');
      if (operand?.type === 'identifier' && !isVariableUse(operand)) return;
      emit(node);
      fields(node, emit, ['operand', 'field']);
    },
  },
  {
    selector: 'array',
    nodeTypes: ['composite_literal'],
    collect: (node, emit) => {
      if (!['slice_type', 'array_type'].includes(node.childForFieldName('type')?.type ?? '')) return;
      emit(node);
      for (const element of meaningfulChildren(node.childForFieldName('body') ?? node)) emit(element);
    },
  },
  {
    selector: 'array',
    nodeTypes: ['index_expression'],
    collect: (node, emit) => {
      emit(node);
      fields(node, emit, ['operand', 'index']);
    },
  },
  { selector: 'return', nodeTypes: ['return_statement'], collect: operandStatement },
  {
    selector: 'throw',
    nodeTypes: ['call_expression'],
    collect: (node, emit) => {
      if (!isPanic(node) && !isErrorsNew(node)) return;
      emit(node, 'statement');
      emitArguments(node, emit);
    },
  },
  { selector: 'break', nodeTypes: ['break_statement'], collect: (node, emit) => keywords(node, emit, ['break']) },
  {
    selector: 'continue',
    nodeTypes: ['continue_statement'],
    collect: (node, emit) => keywords(node, emit, ['continue']),
  },
  {
    selector: 'modifier',
    nodeTypes: ['method_declaration'],
    collect: (node, emit) => {
      const receiver = meaningfulChildren(node.childForFieldName('receiver') ?? node)[0];
      const type = receiver?.childForFieldName('type');
      if (type?.type === 'pointer_type') keywords(type, emit, ['*']);
    },
  },
];

/** Parser nodes never escape the lifetime of parseSource. */
export function collectGoCandidates(source: string, selectors: readonly Selector[]): Candidate[] {
  const enabled = rules.filter((rule) => selectors.includes(rule.selector));
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const candidates: Candidate[] = [];
    applyRules(
      root,
      enabled,
      emitter(source, candidates, selectors),
      (node) =>
        node.type === 'comment' || node.type === 'interpreted_string_literal' || node.type === 'import_declaration'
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
    const target =
      node.type === 'expression_list' && meaningfulChildren(node).length === 1 ? meaningfulChildren(node)[0] : node;
    candidates.push({ start, end, replacements: replacementsFor(target, role, source.slice(start, end), selectors) });
  };
}

/** A `for` with a condition alone, which Go writes where Java writes `while`. */
function isConditionLoop(node: Node): boolean {
  const parts = meaningfulChildren(node).filter((child) => child.id !== node.childForFieldName('body')?.id);
  return parts.length === 1 && !['for_clause', 'range_clause'].includes(parts[0].type);
}

function isPanic(node: Node): boolean {
  return node.childForFieldName('function')?.text === 'panic';
}

function isErrorsNew(node: Node): boolean {
  return node.childForFieldName('function')?.text === 'errors.New';
}
