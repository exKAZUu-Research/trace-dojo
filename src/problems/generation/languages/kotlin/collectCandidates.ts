import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseSource } from '../../../../interpreter/treeSitter';
import { applyRules, type NodeRule } from '../../applyRules';
import type { Candidate, Selector } from '../../types';
import { operatorFamilies, operatorFamily, type OperatorSelector } from '../java/operators';
import { argumentsOf, isArrayFactory, replacementsFor, type Role } from './mutations';
import { calleeOf, isConstruction, isVariableUse, meaningfulChildren } from './sourceFacts';

const parser = await loadParser('@willbooster/tree-sitter-kotlin/tree-sitter-kotlin.wasm');

const COMPOUND_STATEMENTS = new Set([
  'if_expression',
  'when_expression',
  'for_statement',
  'while_statement',
  'do_while_statement',
  'try_expression',
]);

type Emit = (node: Node | null | undefined, role?: Role, start?: number, end?: number) => void;
interface Rule extends NodeRule<Emit> {
  selector: Selector;
}

/**
 * The Kotlin counterpart of the Java rules: headers expose their keywords and parts but never their bodies,
 * calls expose the call, receiver, name and arguments, and operators and literals expose themselves.
 * The generator reads `switch` as `when`, and `array` as indexing and the calls that build arrays and lists.
 */
const rules: Rule[] = [
  {
    selector: 'for',
    nodeTypes: ['for_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['for']);
      const [variable, iterable] = meaningfulChildren(node);
      emit(variable);
      emit(iterable);
      if (iterable) rangeOperators(iterable, emit);
    },
  },
  {
    selector: 'while',
    nodeTypes: ['while_statement', 'do_while_statement'],
    collect: (node, emit) => {
      keywords(node, emit, ['while', 'do']);
      emit(node.childForFieldName('condition'));
    },
  },
  {
    selector: 'if',
    nodeTypes: ['if_expression'],
    collect: (node, emit) => {
      keywords(node, emit, ['if', 'else']);
      emit(node.childForFieldName('condition'));
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['when_expression'],
    collect: (node, emit) => {
      keywords(node, emit, ['when']);
      const subject = meaningfulChildren(node).find((child) => child.type === 'when_subject');
      if (subject) emit(meaningfulChildren(subject)[0]);
    },
  },
  {
    selector: 'switch',
    nodeTypes: ['when_entry'],
    collect: (node, emit) => {
      keywords(node, emit, ['else']);
      for (const condition of node.childrenForFieldName('condition')) emit(condition);
    },
  },
  ...(Object.keys(operatorFamilies) as OperatorSelector[]).map((selector) => ({
    selector,
    nodeTypes: ['binary_expression', 'unary_expression', 'assignment'],
    collect: (node: Node, emit: Emit) => {
      for (const child of node.children)
        if (child && !child.isNamed && operatorFamily(child.text) === selector) emit(child, 'operator');
    },
  })),
  {
    selector: 'literal',
    nodeTypes: ['number_literal', 'string_literal', 'character_literal'],
    collect: (node, emit) => emit(node),
  },
  {
    selector: 'literal',
    nodeTypes: ['identifier'],
    collect: (node, emit) => {
      if (['true', 'false'].includes(node.text)) emit(node);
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
    nodeTypes: ['property_declaration'],
    collect: (node, emit) => {
      emit(node);
      const declaration = meaningfulChildren(node).find((child) => child.type === 'variable_declaration');
      emit(
        declaration?.namedChildren.find((child) => child?.type.endsWith('type')),
        'type'
      );
      emit(initializerOf(node));
    },
  },
  {
    selector: 'assignment',
    nodeTypes: ['assignment'],
    collect: (node, emit) => {
      emit(node);
      emit(node.childForFieldName('left'));
      emit(node.childForFieldName('right'));
    },
  },
  {
    selector: 'assignment',
    nodeTypes: ['unary_expression'],
    collect: (node, emit) => {
      if (!['++', '--'].includes(node.childForFieldName('operator')?.text ?? '')) return;
      emit(node);
      emit(node.childForFieldName('argument'));
    },
  },
  {
    selector: 'call',
    nodeTypes: ['call_expression'],
    collect: (node, emit) => {
      if (isConstruction(node) || isArrayFactory(node)) return;
      emit(node);
      const callee = calleeOf(node);
      if (callee?.type === 'navigation_expression') {
        const [receiver, name] = meaningfulChildren(callee);
        emit(receiver);
        emit(name, 'name');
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
      emit(calleeOf(node), 'type');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'member',
    nodeTypes: ['navigation_expression'],
    collect: (node, emit) => {
      if (node.parent?.type === 'call_expression' && calleeOf(node.parent)?.id === node.id) return;
      emit(node);
      for (const child of meaningfulChildren(node)) emit(child);
    },
  },
  {
    selector: 'array',
    nodeTypes: ['call_expression'],
    collect: (node, emit) => {
      if (!isArrayFactory(node)) return;
      emit(node);
      emitArguments(node, emit);
    },
  },
  {
    selector: 'array',
    nodeTypes: ['index_expression'],
    collect: (node, emit) => {
      emit(node);
      for (const child of meaningfulChildren(node)) emit(child);
    },
  },
  { selector: 'return', nodeTypes: ['return_expression'], collect: operandStatement },
  { selector: 'throw', nodeTypes: ['throw_expression'], collect: operandStatement },
  { selector: 'break', nodeTypes: ['break_expression'], collect: (node, emit) => keywords(node, emit, ['break']) },
  {
    selector: 'continue',
    nodeTypes: ['continue_expression'],
    collect: (node, emit) => keywords(node, emit, ['continue']),
  },
  {
    selector: 'modifier',
    nodeTypes: ['visibility_modifier', 'inheritance_modifier', 'member_modifier'],
    collect: (node, emit) => emit(node, 'modifier'),
  },
];

/** Parser nodes never escape the lifetime of parseSource. */
export function collectKotlinCandidates(source: string, selectors: readonly Selector[]): Candidate[] {
  const enabled = rules.filter((rule) => selectors.includes(rule.selector));
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const candidates: Candidate[] = [];
    applyRules(root, enabled, emitter(source, candidates, selectors), (node) =>
      ['line_comment', 'block_comment', 'string_literal', 'character_literal'].includes(node.type)
    );
    return candidates;
  });
}

/**
 * The programs with `Unit` in the range, which works for an unused loop variable, with `;`, which works for an `else`
 * whose branch never runs, with an error in place of an expression or statement around the range, which works where
 * Kotlin never evaluates it, and without the simple statement around the range, which also finds a statement that runs
 * without mattering. An `Error` passes the handlers of the course programs, which catch exceptions.
 */
export function neutralizedPrograms(source: string, { start, end }: Candidate): string[] {
  const replaced = (from: number, to: number, text: string): string => source.slice(0, from) + text + source.slice(to);
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const programs = new Set([replaced(start, end, 'Unit'), replaced(start, end, ';')]);
    for (let node = root.descendantForIndex(start, end - 1); node; node = node.parent) {
      programs.add(replaced(node.startIndex, node.endIndex, '(throw Error())'));
      if (!isStatement(node)) continue;
      if (!COMPOUND_STATEMENTS.has(node.type)) programs.add(replaced(node.startIndex, node.endIndex, 'Unit'));
      break;
    }
    return [...programs];
  });
}

/** Whether a node is a statement of a block, or the only one of a branch or loop without braces. */
function isStatement(node: Node): boolean {
  const { parent } = node;
  if (!parent || !node.isNamed || node.type === 'block') return false;
  if (parent.type === 'block') return true;
  if (parent.type === 'if_expression') return parent.childForFieldName('condition')?.id !== node.id;
  return (
    ['when_entry', 'for_statement', 'while_statement'].includes(parent.type) &&
    meaningfulChildren(parent).at(-1)?.id === node.id
  );
}

/** Records the range of a node, or of a run of its children, with the edits that turn it into a bug. */
function emitter(source: string, candidates: Candidate[], selectors: readonly Selector[]): Emit {
  return (node, role = 'expression', start = node?.startIndex, end = node?.endIndex) => {
    if (!node || start === undefined || end === undefined) return;
    while (start < end && /\s/.test(source[start])) start++;
    while (end > start && /\s/.test(source[end - 1])) end--;
    if (start >= end) return;
    const text = source.slice(start, end);
    candidates.push({ start, end, replacements: replacementsFor(node, role, text, selectors) });
  };
}

function keywords(node: Node, emit: Emit, words: string[]): void {
  for (const child of node.children) if (child && !child.isNamed && words.includes(child.text)) emit(child, 'keyword');
}

/** The `..` of `1..n` and the `until` of `0 until n`, which a header's range can swap for each other. */
function rangeOperators(iterable: Node, emit: Emit): void {
  for (let node: Node | undefined = iterable; node; node = meaningfulChildren(node)[0]) {
    if (node.type === 'range_expression')
      emit(
        node.children.find((child) => child?.text === '..'),
        'range'
      );
    else if (node.type === 'infix_expression') {
      const name = meaningfulChildren(node)[1];
      if (name?.text === 'until') emit(name, 'range');
    } else return;
  }
}

/** The expression after `=` in a property declaration. */
function initializerOf(declaration: Node): Node | undefined {
  const children = declaration.children;
  const equals = children.findIndex((child) => child?.type === '=');
  return equals === -1 ? undefined : (children.slice(equals + 1).find((child) => child?.isNamed) ?? undefined);
}

function operandStatement(node: Node, emit: Emit): void {
  emit(node, 'statement');
  for (const child of meaningfulChildren(node)) emit(child);
}

function emitArguments(node: Node, emit: Emit): void {
  const args = argumentsOf(node);
  if (!args) return;
  const children = meaningfulChildren(args);
  for (const child of children) emit(child);
  if (children.length > 0) emit(args, 'arguments', children[0].startIndex, children.at(-1)!.endIndex);
}
