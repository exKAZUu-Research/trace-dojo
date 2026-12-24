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
  operatorTokens,
  replacementsFor,
  type Role,
} from './mutations';
import { isConstruction, isVariableUse } from './sourceFacts';

const parser = await loadParser('@willbooster/tree-sitter-dart/tree-sitter-dart.wasm');

type Emit = RangeEmitter<Role>;
interface Rule extends NodeRule<Emit> {
  selector: Selector;
}

/**
 * The Dart counterpart of the Java rules: headers expose their keywords and parts but never their bodies,
 * calls expose the call, receiver, name and arguments, and operators and literals expose themselves.
 * `return` also exposes the expression after `=>`, `throw` also exposes `rethrow`,
 * and `modifier` exposes the keywords that decide how a member is declared.
 */
const rules: Rule[] = [
  {
    selector: 'for',
    nodeTypes: ['for_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['for']);
      fields(node, emit, ['init', 'condition', 'update', 'name', 'value']);
    },
  },
  {
    selector: 'while',
    nodeTypes: ['while_statement', 'do_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['while', 'do']);
      fields(node, emit, ['condition']);
    },
  },
  {
    selector: 'if',
    nodeTypes: ['if_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['if', 'else']);
      emit(meaningfulChildren(node)[0]);
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['switch_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['switch']);
      fields(node, emit, ['condition']);
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['switch_statement_case', 'switch_statement_default'],
    collect: (node, emit) => {
      keywords(node, emit, ['case', 'default']);
      for (const child of meaningfulChildren(node)) if (child.type === 'constant_pattern') emit(child);
    },
  },
  ...(Object.keys(operatorFamilies) as OperatorSelector[]).map((selector) => ({
    selector,
    nodeTypes: [...OPERATOR_NODES],
    collect: (node: Node, emit: Emit) => {
      // A loop update's operators are no candidates: changing `++` to `--` would make the loop run forever.
      if (node.parent?.type === 'for_statement' && node.parent.childForFieldName('update')?.id === node.id) return;
      for (const token of operatorTokens(node)) if (operatorFamily(token.text) === selector) emit(token, 'operator');
    },
  })),
  {
    selector: 'literal',
    nodeTypes: ['decimal_integer_literal', 'string_literal', 'true', 'false', 'null_literal'],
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
    nodeTypes: ['initialized_variable_definition'],
    collect: (node, emit) => {
      emit(node, 'statement');
      keywords(node, emit, ['var', 'final']);
      for (const child of meaningfulChildren(node)) if (child.type === 'type') emit(child, 'type');
      fields(node, emit, ['value']);
    },
  },
  {
    selector: 'variableDeclaration',
    nodeTypes: ['initialized_identifier', 'static_final_declaration'],
    collect: (node, emit) => {
      const declaration = node.parent?.parent;
      if (declaration) emit(declaration, 'statement');
      fields(node, emit, ['value']);
    },
  },
  {
    selector: 'assignment',
    nodeTypes: ['assignment_expression'],
    collect: (node, emit) => {
      emit(node, 'statement');
      fields(node, emit, ['left', 'right']);
    },
  },
  {
    selector: 'assignment',
    nodeTypes: ['postfix_expression'],
    collect: (node, emit) => {
      emit(node, 'statement');
      fields(node, emit, ['argument']);
    },
  },
  {
    selector: 'assignment',
    nodeTypes: ['field_initializer'],
    collect: (node, emit) => {
      emit(node, 'statement');
      fields(node, emit, ['value']);
    },
  },
  {
    selector: 'call',
    nodeTypes: ['call_expression'],
    collect: (node, emit) => {
      if (isConstruction(node)) return;
      emit(node);
      const callee = node.childForFieldName('function');
      if (callee?.type === 'member_expression') {
        fields(callee, emit, ['object']);
        emit(callee.childForFieldName('property'), 'name');
      } else if (callee?.type === 'identifier') emit(callee, 'name');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'call',
    nodeTypes: ['named_argument'],
    collect: (node, emit) => emit(meaningfulChildren(node).at(-1)),
  },
  {
    selector: 'construction',
    nodeTypes: ['call_expression'],
    collect: (node, emit) => {
      if (!isConstruction(node)) return;
      emit(node);
      emit(node.childForFieldName('function'), 'type');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'member',
    nodeTypes: ['member_expression'],
    collect: (node, emit) => {
      if (node.parent?.type === 'call_expression' && node.parent.childForFieldName('function')?.id === node.id) return;
      emit(node);
      fields(node, emit, ['object', 'property']);
    },
  },
  {
    selector: 'array',
    nodeTypes: ['list_literal'],
    collect: (node, emit) => {
      emit(node);
      for (const child of meaningfulChildren(node)) if (child.type !== 'type_arguments') emit(child);
    },
  },
  {
    selector: 'array',
    nodeTypes: ['index_expression'],
    collect: (node, emit) => {
      emit(node);
      fields(node, emit, ['object', 'index']);
    },
  },
  { selector: 'return', nodeTypes: ['return_statement'], collect: operandStatement },
  {
    selector: 'return',
    nodeTypes: ['function_body'],
    collect: (node, emit) => {
      if (node.children.some((child) => child?.type === '=>')) emit(meaningfulChildren(node).at(-1));
    },
  },
  { selector: 'throw', nodeTypes: ['throw_expression'], collect: operandStatement },
  {
    selector: 'throw',
    nodeTypes: ['rethrow_statement'],
    collect: (node, emit) => keywords(node, emit, ['rethrow']),
  },
  { selector: 'break', nodeTypes: ['break_statement'], collect: (node, emit) => keywords(node, emit, ['break']) },
  {
    selector: 'continue',
    nodeTypes: ['continue_statement'],
    collect: (node, emit) => keywords(node, emit, ['continue']),
  },
  {
    selector: 'modifier',
    nodeTypes: ['declaration', 'method_signature', 'getter_signature', 'setter_signature'],
    collect: (node, emit) => keywords(node, emit, ['static', 'const', 'get', 'set']),
  },
];

/** Parser nodes never escape the lifetime of parseSource. */
export function collectDartCandidates(source: string, selectors: readonly Selector[]): Candidate[] {
  const enabled = rules.filter((rule) => selectors.includes(rule.selector));
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const candidates: Candidate[] = [];
    applyRules(root, enabled, emitter(source, candidates, selectors), (node) =>
      ['comment', 'string_literal', 'import_or_export', 'annotation'].includes(node.type)
    );
    return uniqueCandidates(candidates);
  });
}

/**
 * Records the range of a node, or of a run of its children, with the edits that turn it into a bug.
 * A header's outer parentheses and a statement's semicolon stay visible, as in Java.
 */
function emitter(source: string, candidates: Candidate[], selectors: readonly Selector[]): Emit {
  return (original, role = 'expression', first, last) => {
    if (!original) return;
    const node = original.type === 'parenthesized_expression' ? meaningfulChildren(original)[0] : original;
    let start = first ?? node.startIndex;
    let end = last ?? node.endIndex;
    while (start < end && /\s/.test(source[start])) start++;
    while (end > start && /[\s;]/.test(source[end - 1])) end--;
    if (start >= end) return;
    candidates.push({ start, end, replacements: replacementsFor(node, role, source.slice(start, end), selectors) });
  };
}
