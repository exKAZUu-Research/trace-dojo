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
      fields(node, emit, ['initializer', 'condition', 'increment']);
    },
  },
  {
    selector: 'for',
    nodeTypes: ['for_in_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['for']);
      fields(node, emit, ['left', 'right']);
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
// code-gauge-allow duplicateLines -- The Java collector walks its own grammar's tree the same way; a shared walk would also change the Python generator, which keeps its own copy.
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

const STATEMENT_PARENTS = new Set(['program', 'statement_block', 'switch_case', 'switch_default']);
const COMPOUND_STATEMENTS = new Set([
  'if_statement',
  'for_statement',
  'for_in_statement',
  'while_statement',
  'do_statement',
  'switch_statement',
  'try_statement',
  'labeled_statement',
  'statement_block',
  'function_declaration',
  'class_declaration',
  'abstract_class_declaration',
]);
/** A call that type-checks wherever a value is expected and throws only when it runs. */
const NEVER_EVALUATED = 'neverEvaluated()';
/** A value that type-checks wherever a value is expected and that a program which reads it can rarely use. */
const UNREAD_VALUE = '(undefined as any)';
const NEVER_EVALUATED_DECLARATION = '\nfunction neverEvaluated(): never {\n  throw new Error();\n}\n';

/**
 * Programs that behave alike only when the range does not matter. In place of the range or of an expression around it,
 * a call that throws finds code that never runs, and an unusable value finds a value that is never read. Removing the
 * simple statement around the range finds a statement without effect, and the range's own wrong alternatives find a
 * value that they equal in effect. For a keyword, a call that throws where its branch or loop body starts finds a body
 * that never runs and so accepts another keyword or condition.
 */
export function neutralizedPrograms(source: string, { start, end, replacements }: Candidate): string[] {
  const replaced = (from: number, to: number, text: string): string =>
    source.slice(0, from) + text + source.slice(to) + NEVER_EVALUATED_DECLARATION;
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const programs = new Set([
      replaced(start, end, NEVER_EVALUATED),
      replaced(start, end, UNREAD_VALUE),
      ...replacements.map((replacement) => replaced(start, end, replacement)),
    ]);
    let node = root.descendantForIndex(start, end - 1);
    const body = node && !node.isNamed ? bodyStart(node) : undefined;
    if (body) programs.add(replaced(body.index, body.index, body.probe));
    for (; node && !STATEMENT_PARENTS.has(node.parent?.type ?? 'program'); node = node.parent)
      for (const value of [NEVER_EVALUATED, UNREAD_VALUE])
        programs.add(replaced(node.startIndex, node.endIndex, value));
    if (node && node.type !== 'program' && !COMPOUND_STATEMENTS.has(node.type))
      programs.add(replaced(node.startIndex, node.endIndex, ';'));
    return [...programs];
  });
}

/** Where to stop the program when it enters what a branch or loop keyword introduces, and the text that does so. */
function bodyStart(keyword: Node): { index: number; probe: string } | undefined {
  const parent = keyword.parent;
  // `void` keeps the checker from treating the rest of the body as unreachable.
  const probe = `void ${NEVER_EVALUATED};`;
  if (parent?.type === 'switch_case' || parent?.type === 'switch_default') {
    const colon = parent.children.find((child) => child?.type === ':');
    return colon ? { index: colon.endIndex, probe } : undefined;
  }
  if (parent?.type === 'else_clause' && meaningfulChildren(parent)[0]?.type === 'if_statement')
    return { index: keyword.endIndex, probe: ` if (${NEVER_EVALUATED}) {} else` };
  const body =
    parent?.type === 'else_clause'
      ? meaningfulChildren(parent)[0]
      : (parent?.childForFieldName('consequence') ?? parent?.childForFieldName('body'));
  return body?.type === 'statement_block' ? { index: body.startIndex + 1, probe } : undefined;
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
