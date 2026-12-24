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
  operatorTokens,
  replacementsFor,
  type Role,
} from './mutations';
import {
  commandName,
  fieldNodes,
  innerExpression,
  isArithmeticAssignment,
  isCall,
  isConstruction,
  isQuotedAlone,
  isRecord,
  quotedExpansion,
  variableRead,
} from './sourceFacts';

const parser = await loadParser('@willbooster/tree-sitter-bash/tree-sitter-bash.wasm');

type Emit = (node: Node | null | undefined, role?: Role, start?: number, end?: number) => void;
interface Rule extends NodeRule<Emit> {
  selector: Selector;
}

/** The parents under which a word is a value rather than the name of a variable, a function or a command. */
const VALUE_PARENTS = new Set(['command', 'variable_assignment', 'for_statement', 'case_item', 'binary_test', 'array']);

/**
 * The Bash counterpart of the Java rules: headers expose their keywords and parts but never their bodies,
 * commands expose themselves, their name and arguments, and operators and literals expose themselves.
 * `switch` reads as `case`, `variableDeclaration` as an assignment to a plain name, `return` as `return` and the
 * `echo` that gives a function's value, `member` as a field of an associative array such as `robot[speed]`,
 * `modifier` as `local` and `readonly`, and `throw` as `exit` and the exit status `$?`.
 */
const rules: Rule[] = [
  {
    selector: 'for',
    nodeTypes: ['c_style_for_statement'],
    collect: (node, emit) => fields(node, emit, ['initializer', 'condition', 'update']),
  },
  {
    selector: 'for',
    nodeTypes: ['for_statement'],
    collect: (node, emit) => fields(node, emit, ['variable', 'value']),
  },
  { selector: 'while', nodeTypes: ['while_statement'], collect: conditional },
  { selector: 'if', nodeTypes: ['if_statement', 'elif_clause'], collect: conditional },
  { selector: 'if', nodeTypes: ['else_clause'], collect: (node, emit) => keywords(node, emit, ['else']) },
  {
    selector: 'switch',
    nodeTypes: ['case_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['case']);
      fields(node, emit, ['value']);
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['case_item'],
    collect: (node, emit) => {
      for (const pattern of fieldNodes(node, 'pattern')) emit(pattern);
    },
  },
  ...(Object.keys(operatorFamilies) as OperatorSelector[]).map((selector) => ({
    selector,
    nodeTypes: [...OPERATOR_NODES],
    collect: (node: Node, emit: Emit) => {
      for (const token of operatorTokens(node)) if (operatorFamily(token.text) === selector) emit(token, 'operator');
    },
  })),
  {
    selector: 'assignmentOperator',
    nodeTypes: ['variable_assignment'],
    collect: (node, emit) => {
      const value = node.childForFieldName('value');
      if (value) emit(node, 'operator', node.childForFieldName('name')!.endIndex, value.startIndex);
    },
  },
  { selector: 'literal', nodeTypes: ['number'], collect: (node, emit) => emit(node) },
  {
    selector: 'literal',
    nodeTypes: ['word'],
    collect: (node, emit) => {
      const { parent } = node;
      const isIndex = parent?.type === 'subscript' && /^\d+$/.test(node.text);
      if (parent && (isIndex || (VALUE_PARENTS.has(parent.type) && !isConstructedName(node)))) emit(node);
    },
  },
  {
    selector: 'variableReference',
    nodeTypes: ['simple_expansion', 'variable_name'],
    collect: (node, emit) => {
      if (variableRead(node)) emit(isQuotedAlone(node) ? node.parent : node);
    },
  },
  {
    selector: 'variableDeclaration',
    nodeTypes: ['variable_assignment'],
    collect: (node, emit) => {
      if (node.childForFieldName('name')?.type !== 'variable_name') return;
      emit(node);
      fields(node, emit, ['value']);
    },
  },
  {
    selector: 'assignment',
    nodeTypes: ['variable_assignment'],
    collect: (node, emit) => {
      emit(node);
      fields(node, emit, ['name', 'value']);
    },
  },
  {
    selector: 'assignment',
    nodeTypes: ['binary_expression'],
    collect: (node, emit) => {
      if (!isArithmeticAssignment(node)) return;
      emit(node);
      fields(node, emit, ['left', 'right']);
    },
  },
  {
    selector: 'call',
    nodeTypes: ['command'],
    collect: (node, emit) => {
      if (isCall(node)) invocation(node, emit);
    },
  },
  {
    selector: 'construction',
    nodeTypes: ['command'],
    collect: (node, emit) => {
      if (isConstruction(node)) invocation(node, emit);
    },
  },
  {
    selector: 'member',
    nodeTypes: ['subscript'],
    collect: (node, emit) => {
      if (!isRecord(node)) return;
      emit(wholeRead(node));
      fields(node, emit, ['index']);
    },
  },
  {
    selector: 'modifier',
    nodeTypes: ['declaration_command'],
    collect: (node, emit) => {
      const name = node.childForFieldName('name');
      if (name && ['local', 'readonly'].includes(name.text)) emit(name, 'keyword');
    },
  },
  {
    selector: 'array',
    nodeTypes: ['array'],
    collect: (node, emit) => {
      emit(node);
      for (const child of node.namedChildren) emit(child);
    },
  },
  {
    selector: 'array',
    nodeTypes: ['subscript'],
    collect: (node, emit) => {
      emit(wholeRead(node));
      if (node.childForFieldName('index')?.text !== '@') fields(node, emit, ['index']);
    },
  },
  // `${#text}` and `${text:i:1}` read text the way `${values[i]}` reads an array, and the same lecture teaches them.
  {
    selector: 'array',
    nodeTypes: ['expansion'],
    collect: (node, emit) => {
      if (node.childForFieldName('parameter')?.type === 'variable_name') emit(isQuotedAlone(node) ? node.parent : node);
    },
  },
  {
    selector: 'return',
    nodeTypes: ['command'],
    collect: (node, emit) => {
      if (['return', 'echo'].includes(commandName(node) ?? '')) operandStatement(node, emit);
    },
  },
  {
    selector: 'throw',
    nodeTypes: ['command'],
    collect: (node, emit) => {
      if (commandName(node) === 'exit') operandStatement(node, emit);
    },
  },
  {
    selector: 'throw',
    nodeTypes: ['simple_expansion'],
    collect: (node, emit) => {
      if (node.text === '$?') emit(node);
    },
  },
  ...(['break', 'continue'] as const).map((selector) => ({
    selector,
    nodeTypes: ['command'],
    collect: (node: Node, emit: Emit) => {
      if (commandName(node) === selector) emit(node, 'keyword');
    },
  })),
];

/** Parser nodes never escape the lifetime of parseSource. */
export function collectBashCandidates(source: string, selectors: readonly Selector[]): Candidate[] {
  const enabled = rules.filter((rule) => selectors.includes(rule.selector));
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const candidates: Candidate[] = [];
    applyRules(root, enabled, emitter(source, candidates, selectors), (node) => node.type === 'comment');
    return uniqueCandidates(candidates);
  });
}

/** Records the range of a node, or of a run of its children, with the edits that turn it into a bug. */
function emitter(source: string, candidates: Candidate[], selectors: readonly Selector[]): Emit {
  return (node, role = 'expression', start = node?.startIndex, end = node?.endIndex) => {
    if (!node || start === undefined || end === undefined || start >= end) return;
    candidates.push({ start, end, replacements: replacementsFor(node, role, source.slice(start, end), selectors) });
  };
}

function keywords(node: Node, emit: Emit, words: string[]): void {
  for (const child of node.children) if (child && !child.isNamed && words.includes(child.text)) emit(child, 'keyword');
}

function conditional(node: Node, emit: Emit): void {
  keywords(node, emit, ['if', 'elif', 'while']);
  const [condition] = fieldNodes(node, 'condition');
  if (condition) emit(innerExpression(condition));
}

function fields(node: Node, emit: Emit, names: string[]): void {
  for (const name of names) {
    const parts = fieldNodes(node, name);
    if (parts.length > 1) emit(node, 'statement', parts[0].startIndex, parts.at(-1)!.endIndex);
    else emit(parts[0]);
  }
}

function invocation(node: Node, emit: Emit): void {
  emit(node);
  emit(node.childForFieldName('name'), 'name');
  const children = fieldNodes(node, 'argument');
  for (const child of children) emit(child);
  if (children.length > 0) emit(node, 'arguments', children[0].startIndex, children.at(-1)!.endIndex);
}

function operandStatement(node: Node, emit: Emit): void {
  emit(node, 'statement');
  for (const child of fieldNodes(node, 'argument')) emit(child);
}

/** The first argument of `turtle_new`, which names the variable that will hold the turtle. */
function isConstructedName(node: Node): boolean {
  return !!node.parent && isConstruction(node.parent) && fieldNodes(node.parent, 'argument')[0]?.id === node.id;
}

/** The whole of `"${values[i]}"` for the subscript `values[i]` in it, or the subscript itself inside `(( ))`. */
function wholeRead(subscript: Node): Node {
  const { parent } = subscript;
  if (parent?.type !== 'expansion') return subscript;
  return parent.parent && quotedExpansion(parent.parent)?.id === parent.id ? parent.parent : parent;
}
