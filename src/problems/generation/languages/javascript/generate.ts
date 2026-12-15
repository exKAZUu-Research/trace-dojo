import type { Node } from '@willbooster/web-tree-sitter';

import { interpreter } from '../../../../interpreter/languages/javascript';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { withJavaScriptSyntaxTree } from '../../../../javascript/parse';
import { javascriptTurtleCommands } from '../../../javascriptTurtleCommands';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { Candidate, GenerationInput, GenerationRule } from '../../types';
import { arrayCandidates } from './arrays';
import { conditionCandidates } from './conditions';
import { functionCandidates } from './functions';
import { loopCandidates } from './loops';
import { referenceCandidates } from './references';

export function generateJavaScriptExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('javascript', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) => collectCandidates(source, rules, input.format === 'fillInBlank'),
    acceptsRepairFailure: (failure, original, replacement) =>
      original === 'let' &&
      replacement === 'const' &&
      failure.uncaughtException === 'TypeError: Assignment to constant variable.',
  });
}

function collectCandidates(source: string, rules: readonly GenerationRule[], blank: boolean): Candidate[] {
  const selectors = new Set(rules.map((rule) => rule.selector));
  return withJavaScriptSyntaxTree(source, (root) => {
    const candidates = [
      ...functionCandidates(root, selectors, blank),
      ...arrayCandidates(root, selectors),
      ...referenceCandidates(root, selectors),
    ];
    if (selectors.has('call')) candidates.push(...root.descendantsOfType('call_expression').flatMap(movementCalls));
    if (selectors.has('arithmeticOperator'))
      candidates.push(...operators(root, 'binary_expression', ['+', '-', '*', '/', '%']));
    if (selectors.has('assignmentOperator'))
      candidates.push(...operators(root, 'augmented_assignment_expression', ['+=', '-=', '*=', '/=', '%=']));
    if (selectors.has('variableReference')) candidates.push(...copies(root));
    candidates.push(...conditionCandidates(root, selectors), ...loopCandidates(root, selectors));
    const declarations = rules.filter((rule) => rule.selector === 'declarationKeyword');
    if (declarations.length > 0) {
      const reassignedOnly = declarations.every((rule) => rule.context === 'reassignedVariable');
      const scopes = [root, ...root.descendantsOfType('statement_block')];
      candidates.push(...scopes.flatMap((scope) => declarationKeywords(scope, reassignedOnly)));
    }
    return candidates;
  });
}

function declarationKeywords(scope: Node, reassignedOnly: boolean): Candidate[] {
  const candidates: Candidate[] = [];
  const writes = new Set<string>();
  for (const statement of scope.namedChildren.toReversed()) {
    if (statement?.type === 'expression_statement') {
      const target = assignmentTarget(statement);
      if (target) writes.add(target);
    }
    if (statement?.type !== 'lexical_declaration') continue;
    const candidate = declarationCandidate(statement, writes, reassignedOnly);
    if (candidate) candidates.push(candidate);
  }
  return candidates;
}

function assignmentTarget(statement: Node): string | undefined {
  const expression = statement.firstNamedChild;
  if (
    !expression ||
    !['assignment_expression', 'augmented_assignment_expression', 'update_expression'].includes(expression.type)
  )
    return;
  const target = expression.childForFieldName(expression.type === 'update_expression' ? 'argument' : 'left');
  return target?.type === 'identifier' ? target.text : undefined;
}

function declarationCandidate(
  statement: Node,
  writes: ReadonlySet<string>,
  reassignedOnly: boolean
): Candidate | undefined {
  const keyword = statement.childForFieldName('kind');
  const variables = statement.namedChildren.filter((node) => node?.type === 'variable_declarator');
  const name = variables[0]?.childForFieldName('name');
  if (!keyword || variables.length !== 1 || name?.type !== 'identifier' || !variables[0]?.childForFieldName('value'))
    return;
  const reassigned = keyword.text === 'let' && writes.has(name.text);
  if (reassignedOnly && !reassigned) return;
  return { start: keyword.startIndex, end: keyword.endIndex, replacements: reassigned ? ['const'] : [] };
}

function movementCalls(call: Node): Candidate[] {
  const callee = call.childForFieldName('function');
  if (callee?.type !== 'member_expression') return [];
  const property = callee.childForFieldName('property');
  if (!property || !javascriptTurtleCommands.some((command) => command === property.text)) return [];
  const args = call.childForFieldName('arguments');
  if (args?.type !== 'arguments' || args.namedChildren.some((arg) => arg && arg.type !== 'comment')) return [];
  return [{ start: property.startIndex, end: property.endIndex, replacements: [...javascriptTurtleCommands] }];
}

function operators(root: Node, type: string, replacements: string[]): Candidate[] {
  return root.descendantsOfType(type).flatMap((expression) => {
    const operator = expression.childForFieldName('operator');
    if (!operator || !replacements.includes(operator.text)) return [];
    return [{ start: operator.startIndex, end: operator.endIndex, replacements }];
  });
}

function copies(root: Node): Candidate[] {
  const candidates: Candidate[] = [];
  const names = new Set<string>();
  for (const node of root.descendantsOfType(['variable_declarator', 'assignment_expression'])) {
    const declaration = node.type === 'variable_declarator';
    const value = node.childForFieldName(declaration ? 'value' : 'right');
    if (value?.type === 'identifier')
      candidates.push({ start: value.startIndex, end: value.endIndex, replacements: [...names] });
    const name = node.childForFieldName('name');
    if (name?.type === 'identifier' && (value?.type === 'number' || value?.type === 'identifier')) names.add(name.text);
  }
  return candidates;
}
