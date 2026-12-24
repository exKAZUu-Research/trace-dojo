import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseSource } from '../../../../interpreter/treeSitter';
import { trimmedRange } from '../../candidates';
import type { Candidate, Selector } from '../../types';
import {
  OPERATOR_NODES,
  operatorFamilies,
  operatorFamily,
  type OperatorSelector,
  replacementsFor,
  type Role,
} from './mutations';
import { isOpaque, isVariableUse, meaningfulChildren } from './sourceFacts';

const parser = await loadParser('@willbooster/tree-sitter-typescript/tree-sitter-typescript.wasm');

type Emit = (node: Node | null | undefined, role?: Role, start?: number, end?: number) => void;
interface Rule {
  selector: Selector;
  nodeTypes: string[];
  collect: (node: Node, emit: Emit) => void;
}

/**
 * The TypeScript counterpart of the Java rules: headers expose their keywords and parts but never their bodies, calls
 * expose the call, receiver, name and arguments, and operators and literals expose themselves. Type annotations expose
 * nothing, since an edit there only makes a type error.
 */
const rules: Rule[] = [
  {
    selector: 'for',
    nodeTypes: ['for_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['for']);
      const header = node.childForFieldName('header');
      if (header) fields(header, emit, ['initializer', 'condition', 'increment']);
    },
  },
  {
    selector: 'for',
    nodeTypes: ['for_in_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['for']);
      const header = node.childForFieldName('header');
      if (header) fields(header, emit, ['left', 'right']);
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
      keywords(node, emit, ['if']);
      fields(node, emit, ['condition']);
    },
  },
  { selector: 'if', nodeTypes: ['else_clause'], collect: (node, emit) => keywords(node, emit, ['else']) },
  {
    selector: 'switch',
    nodeTypes: ['switch_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['switch']);
      fields(node, emit, ['value']);
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['switch_case', 'switch_default'],
    collect: (node, emit) => {
      keywords(node, emit, ['case', 'default']);
      fields(node, emit, ['value']);
    },
  },
  ...(Object.keys(operatorFamilies) as OperatorSelector[]).map((selector) => ({
    selector,
    nodeTypes: [...OPERATOR_NODES],
    collect: (node: Node, emit: Emit) => {
      for (const child of node.children)
        if (child && !child.isNamed && operatorFamily(child.text) === selector) emit(child, 'operator');
    },
  })),
  {
    selector: 'literal',
    nodeTypes: ['number', 'string', 'true', 'false', 'null'],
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
    nodeTypes: ['lexical_declaration'],
    collect: (node, emit) => {
      emit(node);
      for (const declarator of meaningfulChildren(node))
        if (declarator.type === 'variable_declarator') fields(declarator, emit, ['value']);
    },
  },
  {
    selector: 'variableDeclaration',
    nodeTypes: ['field_definition'],
    collect: (node, emit) => fields(node, emit, ['value']),
  },
  {
    selector: 'assignment',
    nodeTypes: ['assignment_expression', 'augmented_assignment_expression'],
    collect: (node, emit) => {
      emit(node);
      fields(node, emit, ['left', 'right']);
    },
  },
  {
    selector: 'assignment',
    nodeTypes: ['update_expression'],
    collect: (node, emit) => {
      emit(node);
      fields(node, emit, ['argument']);
    },
  },
  {
    selector: 'call',
    nodeTypes: ['call_expression'],
    collect: (node, emit) => {
      emit(node);
      const callee = node.childForFieldName('function');
      if (callee?.type === 'member_expression') {
        fields(callee, emit, ['object']);
        emit(callee.childForFieldName('property'), 'name');
      }
      emitArguments(node, emit);
    },
  },
  {
    selector: 'construction',
    nodeTypes: ['new_expression'],
    collect: (node, emit) => {
      emit(node);
      keywords(node, emit, ['new']);
      emit(node.childForFieldName('constructor'), 'type');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'member',
    nodeTypes: ['member_expression'],
    collect: (node, emit) => {
      const parent = node.parent;
      if (parent?.type === 'call_expression' && parent.childForFieldName('function')?.id === node.id) return;
      emit(node);
      fields(node, emit, ['object', 'property']);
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
    nodeTypes: ['subscript_expression'],
    collect: (node, emit) => {
      emit(node);
      fields(node, emit, ['object', 'index']);
    },
  },
  { selector: 'return', nodeTypes: ['return_statement'], collect: operandStatement },
  { selector: 'throw', nodeTypes: ['throw_statement'], collect: operandStatement },
  { selector: 'break', nodeTypes: ['break_statement'], collect: (node, emit) => keywords(node, emit, ['break']) },
  {
    selector: 'continue',
    nodeTypes: ['continue_statement'],
    collect: (node, emit) => keywords(node, emit, ['continue']),
  },
  {
    selector: 'modifier',
    nodeTypes: ['field_definition', 'method_definition', 'required_parameter'],
    collect: (node, emit) => {
      for (const child of node.children) {
        if (child?.type === 'accessibility_modifier') emit(child, 'modifier');
        else if (child && !child.isNamed && ['static', 'readonly'].includes(child.text)) emit(child, 'modifier');
      }
    },
  },
];

/** DFS visits nested constructs even when their ancestors are disabled. Parser nodes never escape the lifetime of parseSource. */
// code-gauge-allow functionCognitiveComplexity -- The DFS stack and enabled-rule dispatch share one traversal lifetime, as in the Java collector.
// code-gauge-allow duplicateLines -- The Java collector walks its own grammar's tree the same way; a shared walk would change the Python generator too, which this course leaves to its own pull request.
export function collectTypeScriptCandidates(source: string, selectors: readonly Selector[]): Candidate[] {
  const enabled = rules.filter((rule) => selectors.includes(rule.selector));
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const candidates: Candidate[] = [];
    const emit = emitter(source, candidates, selectors);
    const stack = [root];
    while (stack.length > 0) {
      const node = stack.pop()!;
      for (const rule of enabled) if (rule.nodeTypes.includes(node.type)) rule.collect(node, emit);
      if (isOpaque(node)) continue;
      for (const child of node.children.toReversed()) if (child) stack.push(child);
    }
    return candidates;
  });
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
    const range = trimmedRange(source, start, end, true);
    if (range.start >= range.end) return;
    const text = source.slice(range.start, range.end);
    candidates.push({ ...range, replacements: replacementsFor(node, role, text, selectors) });
  };
}

/** Parentheses around a whole header condition stay visible, as they do in Java. */
function unwrapHeader(node: Node, start: number, end: number): Node {
  const parent = node.parent;
  const isHeader =
    parent &&
    ['if_statement', 'while_statement', 'do_statement', 'switch_statement'].includes(parent.type) &&
    (parent.childForFieldName('condition') ?? parent.childForFieldName('value'))?.id === node.id;
  return isHeader && node.type === 'parenthesized_expression' && start === node.startIndex && end === node.endIndex
    ? (meaningfulChildren(node)[0] ?? node)
    : node;
}

function keywords(node: Node, emit: Emit, words: string[]): void {
  for (const child of node.children) if (child && !child.isNamed && words.includes(child.text)) emit(child, 'keyword');
}

/** Only named parts count, since tree-sitter gives the `;` closing a `for` condition the condition's field. */
function fields(node: Node, emit: Emit, names: string[]): void {
  for (const name of names) {
    const parts = node.childrenForFieldName(name).filter((part) => part.isNamed);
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
  if (args?.type !== 'arguments') return;
  const children = meaningfulChildren(args);
  for (const child of children) emit(child);
  if (children.length > 0) emit(args, 'arguments', children[0].startIndex, children.at(-1)!.endIndex);
}
