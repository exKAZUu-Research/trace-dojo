import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseSource } from '../../../../interpreter/treeSitter';
import { applyRules, type NodeRule } from '../../applyRules';
import { trimmedRange } from '../../candidates';
import {
  emitArguments,
  everyNode,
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
import { initializedKind, isConstruction, isExitStatus, isVariableUse } from './sourceFacts';

const parser = await loadParser('@willbooster/tree-sitter-c/tree-sitter-c.wasm');

type Emit = RangeEmitter<Role>;
interface Rule extends NodeRule<Emit> {
  selector: Selector;
}

/**
 * Unlike the Java rules, headers do not expose structural keywords such as `if`: they have no replacement, so
 * `requiresEffectiveBlank` would never offer them.
 * C has no classes, so `construction` exposes `new_turtle`, the functions that return a struct and the initializers of
 * structs, `member` the members and the `*` and `&` of pointers, and `modifier` the `static` that makes a variable
 * outlive a call. `throw` exposes nothing: C reports an error by `return`.
 */
const rules: Rule[] = [
  {
    selector: 'for',
    nodeTypes: ['for_statement'],
    collect: (node, emit) => {
      if (movesTurtle(node.childForFieldName('body'))) fields(node, emit, ['condition', 'update']);
      const initializer = node.childForFieldName('initializer');
      emit(initializer, initializer?.type === 'declaration' ? 'statement' : 'expression');
    },
  },
  {
    selector: 'while',
    nodeTypes: ['while_statement', 'do_statement'],
    collect: (node, emit) => emit(conditionOf(node)),
  },
  {
    selector: 'if',
    nodeTypes: ['if_statement'],
    collect: (node, emit) => emit(conditionOf(node)),
  },
  {
    selector: 'switch',
    nodeTypes: ['switch_statement', 'case_statement'],
    collect: (node, emit) => {
      emit(conditionOf(node));
      fields(node, emit, ['value']);
    },
  },
  ...(Object.keys(operatorFamilies) as OperatorSelector[]).map((selector) => ({
    selector,
    nodeTypes: [...OPERATOR_NODES],
    collect: (node: Node, emit: Emit) => {
      // A loop update's operators are no candidates: changing `++` to `--` would make the loop run forever.
      if (node.parent?.type === 'for_statement' && node.parent.childForFieldName('update')?.id === node.id) return;
      for (const child of node.children)
        if (child && !child.isNamed && operatorFamily(child.text) === selector) emit(child, 'operator');
    },
  })),
  {
    selector: 'literal',
    nodeTypes: ['number_literal', 'string_literal', 'char_literal', 'true', 'false', 'null'],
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
    nodeTypes: ['declaration'],
    collect: (node, emit) => {
      if (!node.childrenForFieldName('declarator').some((declarator) => declarator.type === 'init_declarator')) return;
      emit(node, 'statement');
      fields(node, emit, ['type']);
      for (const declarator of node.childrenForFieldName('declarator')) fields(declarator, emit, ['value']);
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
    selector: 'call',
    nodeTypes: ['call_expression'],
    collect: (node, emit) => {
      if (isConstruction(node)) return;
      emit(node);
      const callee = node.childForFieldName('function');
      emit(callee?.type === 'field_expression' ? callee.childForFieldName('field') : callee, 'name');
      emitArguments(node, emit);
    },
  },
  {
    selector: 'construction',
    nodeTypes: ['call_expression'],
    collect: (node, emit) => {
      if (!isConstruction(node)) return;
      emit(node);
      fields(node, emit, ['function']);
      emitArguments(node, emit);
    },
  },
  ...(['construction', 'array'] as const).map((selector) => ({
    selector,
    nodeTypes: ['initializer_list'],
    collect: (node: Node, emit: Emit) => {
      if (initializedKind(node) !== (selector === 'array' ? 'array' : 'struct')) return;
      emit(node);
      for (const element of meaningfulChildren(node)) emit(element);
    },
  })),
  {
    selector: 'member',
    nodeTypes: ['field_expression', 'pointer_expression'],
    collect: (node, emit) => {
      if (node.parent?.type === 'call_expression' && node.parent.childForFieldName('function')?.id === node.id) return;
      emit(node);
      fields(node, emit, ['argument', 'field']);
    },
  },
  {
    selector: 'array',
    nodeTypes: ['subscript_expression'],
    collect: (node, emit) => {
      emit(node);
      fields(node, emit, ['argument', 'index']);
    },
  },
  {
    selector: 'return',
    nodeTypes: ['return_statement'],
    collect: (node, emit) => {
      if (!isExitStatus(node)) operandStatement(node, emit);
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
    nodeTypes: ['storage_class_specifier'],
    collect: (node, emit) => keywords(node, emit, ['static']),
  },
];

/** Parser nodes never escape the lifetime of parseSource. */
// code-gauge-allow duplicateLines -- Each language adapter walks its own grammar through this entry point and skips other nodes.
export function collectCCandidates(source: string, selectors: readonly Selector[]): Candidate[] {
  const enabled = rules.filter((rule) => selectors.includes(rule.selector));
  return parseSource(parser, source, { identifier: '名前' }, (root) => {
    const candidates: Candidate[] = [];
    applyRules(
      root,
      enabled,
      emitter(source, candidates, selectors),
      (node) =>
        node.type === 'comment' ||
        node.type.endsWith('_literal') ||
        node.type.startsWith('preproc_') ||
        isExitStatus(node)
    );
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

/**
 * Whether a loop's body itself moves a turtle, which soon leaves the board when the loop never ends. Another loop would
 * instead run up to the operation limit once its condition or update is deleted, long enough on a slow device for the
 * generation to time out: one that only computes, or one whose functions may turn the turtle or stop it at the edge.
 */
function movesTurtle(body: Node | null): boolean {
  return (
    !!body &&
    !everyNode(
      body,
      (node) => !/^(?:前に進む|後に戻る)$/.test(node.childForFieldName('function')?.text ?? ''),
      () => false
    )
  );
}

/** The condition of a header without its parentheses, which stay visible as they do in Java. */
function conditionOf(node: Node): Node | undefined {
  const condition = node.childForFieldName('condition');
  return condition ? meaningfulChildren(condition)[0] : undefined;
}
