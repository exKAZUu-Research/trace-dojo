import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseSource } from '../../../../interpreter/treeSitter';
import { applyRules, type NodeRule } from '../../applyRules';
import { trimmedRange } from '../../candidates';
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
import { isConstruction, isVariableUse, meaningfulChildren } from './sourceFacts';

const parser = await loadParser('@willbooster/tree-sitter-dart/tree-sitter-dart.wasm');

/** Records a node, or the run of its children from `start` to `end`, in the given role. */
type Emit = (node: Node | null | undefined, role?: Role, start?: number, end?: number) => void;
interface Rule extends NodeRule<Emit> {
  selector: Selector;
}

/**
 * The Dart counterpart of the Java rules: headers expose their parts but never their bodies, nor keywords such as `if`,
 * `static` and `rethrow`, which have no replacement, so `requiresEffectiveBlank` would never offer them on their own;
 * calls expose the call, receiver, name and arguments, and operators and literals expose themselves.
 * `return` also exposes the expression after `=>`.
 */
const rules: Rule[] = [
  {
    selector: 'for',
    nodeTypes: ['for_statement'],
    collect: (node, emit) => {
      fields(node, emit, ['init', 'condition', 'update', 'name', 'value']);
    },
  },
  {
    selector: 'while',
    nodeTypes: ['while_statement', 'do_statement'],
    collect: (node, emit) => {
      fields(node, emit, ['condition']);
    },
  },
  {
    selector: 'if',
    nodeTypes: ['if_statement'],
    collect: (node, emit) => {
      emit(meaningfulChildren(node)[0]);
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['switch_statement'],
    collect: (node, emit) => {
      fields(node, emit, ['condition']);
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['switch_statement_case'],
    collect: (node, emit) => {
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
  { selector: 'break', nodeTypes: ['break_statement'], collect: jumpKeyword },
  {
    selector: 'continue',
    nodeTypes: ['continue_statement'],
    collect: jumpKeyword,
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
    return candidates;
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
    const { start, end } = trimmedRange(source, first ?? node.startIndex, last ?? node.endIndex);
    if (start >= end) return;
    candidates.push({ start, end, replacements: replacementsFor(node, role, source.slice(start, end), selectors) });
  };
}

function jumpKeyword(node: Node, emit: Emit): void {
  emit(
    node.children.find((child) => child && !child.isNamed),
    'keyword'
  );
}

// code-gauge-allow duplicateLines -- The Python collector reads the same field names from its own grammar's nodes; sharing them would also change the Python generator, which keeps its own copy.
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
