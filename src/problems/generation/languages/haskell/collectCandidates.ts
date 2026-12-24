import type { Node } from '@willbooster/web-tree-sitter';

import { loadParser, parseSource } from '../../../../interpreter/treeSitter';
import { applyRules, type NodeRule } from '../../applyRules';
import { trimmedRange } from '../../candidates';
import type { Candidate, Selector } from '../../types';
import { operatorFamilies, operatorFamily, type OperatorSelector, replacementsFor, type Role } from './mutations';
import {
  applicationArguments,
  applicationHead,
  isConstruction,
  isInRecursiveFunction,
  isOutermostApplication,
  isVariableUse,
  meaningfulChildren,
  recordFields,
} from './sourceFacts';

const parser = await loadParser('@willbooster/tree-sitter-haskell/tree-sitter-haskell_ghc2021.wasm');

type Emit = (node: Node | null | undefined, role?: Role) => void;
interface Rule extends NodeRule<Emit> {
  selector: Selector;
}

const LOOP_FUNCTIONS = new Set(['forM_', 'mapM_', 'forM', 'mapM']);
const CONDITIONAL_FUNCTIONS = new Set(['when', 'unless']);
const RETURN_FUNCTIONS = new Set(['return', 'pure']);
const THROW_FUNCTIONS = new Set(['throwIO', 'throw']);
const FAILURE_CONSTRUCTORS = new Set(['Nothing', 'Just', 'Left', 'Right']);
/** Declarations whose names are types, kinds or module names, where no edit of a learner's program belongs. */
const OPAQUE_NODES = new Set([
  'comment',
  'string',
  'char',
  'signature',
  'imports',
  'data_type',
  'newtype',
  'type_synomym',
  'type_params',
  'type_patterns',
  'deriving',
  'pragma',
]);

/**
 * The Haskell counterpart of the Java rules. Haskell repeats with recursion and `forM_` and has no statements that
 * reassign, so `for` exposes the list of a `forM_` or `mapM_`, `while` the conditions of a function that calls itself,
 * `if` every condition (`if`, guards, `when` and `unless`), `switch` a `case`, `variableDeclaration` a `let` or `<-`
 * binding, `member` a record field, `return` a `return`, and `throw` a `throwIO` and the constructors of `Maybe` and
 * `Either`. There is no counterpart of `assignment`, `assignmentOperator`, `updateOperator`, `break`, `continue`, or
 * `modifier`.
 */
const rules: Rule[] = [
  {
    selector: 'for',
    nodeTypes: ['apply'],
    collect: (node, emit) => {
      if (!isOutermostApplication(node) || !LOOP_FUNCTIONS.has(applicationHead(node)?.text ?? '')) return;
      const list = applicationArguments(node).find((arg) => arg.type !== 'lambda' && arg.type !== 'parens');
      emit(list);
      if (list?.type === 'arithmetic_sequence') fields(list, emit, ['from', 'to']);
    },
  },
  {
    selector: 'while',
    nodeTypes: ['conditional', 'guards', 'apply'],
    collect: (node, emit) => {
      if (isInRecursiveFunction(node)) conditions(node, emit);
    },
  },
  { selector: 'if', nodeTypes: ['conditional', 'guards', 'apply'], collect: conditions },
  {
    selector: 'switch',
    nodeTypes: ['case'],
    collect: (node, emit) => {
      const [subject] = meaningfulChildren(node);
      if (subject?.type !== 'alternatives') emit(subject);
      for (const alternative of node.childForFieldName('alternatives')?.namedChildren ?? [])
        emit(alternative?.childForFieldName('pattern'));
    },
  },
  ...(Object.keys(operatorFamilies) as OperatorSelector[]).map((selector) => ({
    selector,
    nodeTypes: ['operator', 'infix_id'],
    collect: (node: Node, emit: Emit) => {
      if (node.parent?.type === 'operator_chain' && operatorFamily(node.text) === selector) emit(node, 'operator');
    },
  })),
  {
    selector: 'literal',
    nodeTypes: ['literal', 'constructor'],
    collect: (node, emit) => {
      if (node.type === 'literal' || ['True', 'False'].includes(node.text)) emit(node);
    },
  },
  {
    selector: 'variableReference',
    nodeTypes: ['variable'],
    collect: (node, emit) => {
      if (isVariableUse(node)) emit(node);
    },
  },
  {
    selector: 'variableDeclaration',
    nodeTypes: ['let', 'bind'],
    collect: (node, emit) => {
      if (node.type === 'let') {
        for (const bind of node.descendantsOfType('bind')) {
          if (!bind?.childForFieldName('name')) continue;
          emit(bind, 'statement');
          emit(bind.childForFieldName('match')?.childForFieldName('expression'));
        }
      } else if (node.parent?.type === 'do') emit(node.childForFieldName('expression'));
    },
  },
  {
    selector: 'call',
    nodeTypes: ['apply'],
    collect: (node, emit) => {
      if (!isOutermostApplication(node) || isConstruction(node)) return;
      const head = applicationHead(node);
      if (head?.type !== 'variable' || isRecordField(head)) return;
      emit(node);
      emit(head, 'name');
      for (const arg of applicationArguments(node)) emit(arg);
    },
  },
  {
    selector: 'construction',
    nodeTypes: ['variable'],
    collect: (node, emit) => {
      // A turtle made without coordinates is a construction of its own, with nothing to apply.
      if (node.text === 'newTurtle' && node.parent?.type !== 'apply') emit(node);
    },
  },
  {
    selector: 'construction',
    nodeTypes: ['constructor'],
    collect: (node, emit) => {
      if (isConstructorUse(node) && !FAILURE_CONSTRUCTORS.has(node.text) && !['True', 'False'].includes(node.text))
        emit(node, 'type');
    },
  },
  {
    selector: 'construction',
    nodeTypes: ['record'],
    collect: (node, emit) => {
      if (node.childForFieldName('expression')?.type !== 'constructor') return;
      emit(node);
      for (const field of node.childrenForFieldName('field')) emit(field?.childForFieldName('expression'));
    },
  },
  {
    selector: 'construction',
    nodeTypes: ['apply'],
    collect: (node, emit) => {
      if (!isOutermostApplication(node) || !isConstruction(node)) return;
      emit(node);
      for (const arg of applicationArguments(node)) emit(arg);
    },
  },
  {
    selector: 'member',
    nodeTypes: ['apply', 'record'],
    collect: (node, emit) => {
      if (node.type === 'record') {
        for (const field of node.childrenForFieldName('field')) {
          emit(field?.childForFieldName('field'), 'field');
          emit(field?.childForFieldName('expression'));
        }
        return;
      }
      const head = node.childForFieldName('function');
      if (head?.type !== 'variable' || !isRecordField(head)) return;
      emit(node);
      emit(head, 'field');
    },
  },
  {
    selector: 'array',
    nodeTypes: ['list', 'operator_chain'],
    collect: (node, emit) => {
      if (node.type === 'list') {
        emit(node);
        for (const child of meaningfulChildren(node)) emit(child);
        return;
      }
      const operands = node.childrenForFieldName('operand');
      for (const [index, operator] of node.childrenForFieldName('operator').entries())
        if (operator?.text === '!!') emit(operands[index + 1]);
      emit(node);
    },
  },
  {
    selector: 'return',
    nodeTypes: ['apply'],
    collect: (node, emit) => {
      if (!RETURN_FUNCTIONS.has(node.childForFieldName('function')?.text ?? '')) return;
      emit(node, 'statement');
      emit(node.childForFieldName('argument'));
    },
  },
  {
    selector: 'throw',
    nodeTypes: ['apply', 'constructor'],
    collect: (node, emit) => {
      if (node.type === 'constructor') {
        if (FAILURE_CONSTRUCTORS.has(node.text) && isConstructorUse(node)) emit(node, 'type');
        return;
      }
      if (!THROW_FUNCTIONS.has(node.childForFieldName('function')?.text ?? '')) return;
      emit(node, 'statement');
      emit(node.childForFieldName('argument'));
    },
  },
];

/** Parser nodes never escape the lifetime of parseSource. */
export function collectHaskellCandidates(source: string, selectors: readonly Selector[]): Candidate[] {
  const enabled = rules.filter((rule) => selectors.includes(rule.selector));
  return parseSource(parser, source, { variable: '名前' }, (root) => {
    const candidates: Candidate[] = [];
    applyRules(root, enabled, emitter(source, candidates, selectors), (node) => OPAQUE_NODES.has(node.type));
    return candidates;
  });
}

/**
 * Records the range of a node with the edits that turn it into a bug. A range never spans lines: Haskell reads a
 * block's layout from where its lines start, which a blank or an edit over several lines would shift.
 */
function emitter(source: string, candidates: Candidate[], selectors: readonly Selector[]): Emit {
  return (original, role = 'expression') => {
    if (!original) return;
    // Parentheses around a whole argument stay visible, as Java keeps those around a condition.
    const node =
      role === 'expression' && original.type === 'parens'
        ? (original.childForFieldName('expression') ?? original)
        : original;
    const range = trimmedRange(source, node.startIndex, node.endIndex);
    const text = source.slice(range.start, range.end);
    if (text === '' || text.includes('\n')) return;
    candidates.push({ ...range, replacements: replacementsFor(node, role, text, selectors) });
  };
}

/** Conditions of `if`, guards, and `when` or `unless`, with the function name of the latter two. */
function conditions(node: Node, emit: Emit): void {
  if (node.type === 'conditional') emit(node.childForFieldName('if'));
  else if (node.type === 'guards') {
    for (const guard of node.childrenForFieldName('guard'))
      if (guard && guard.text !== 'otherwise') emit(guard.namedChildren[0] ?? guard);
  } else if (isOutermostApplication(node) && CONDITIONAL_FUNCTIONS.has(applicationHead(node)?.text ?? '')) {
    const [condition] = applicationArguments(node);
    emit(applicationHead(node), 'keyword');
    emit(condition);
  }
}

function fields(node: Node, emit: Emit, names: string[]): void {
  for (const name of names) emit(node.childForFieldName(name));
}

function isRecordField(variable: Node): boolean {
  return recordFields(variable).some((names) => names.includes(variable.text));
}

/** Whether a constructor builds a value in an expression, rather than matching one in a pattern. */
function isConstructorUse(node: Node): boolean {
  for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
    if ([parent.childForFieldName('pattern')?.id, parent.childForFieldName('patterns')?.id].includes(child.id))
      return false;
    if (['match', 'do', 'declarations'].includes(parent.type)) return true;
  }
  return true;
}
