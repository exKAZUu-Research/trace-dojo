import type { Node } from '@willbooster/web-tree-sitter';

import { interpreter } from '../../../../interpreter/languages/javascript';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { withJavaScriptSyntaxTree } from '../../../../javascript/parse';
import { javascriptTurtleCommands } from '../../../javascriptTurtleCommands';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import type { Candidate, GenerationInput, Selector } from '../../types';

export function generateJavaScriptExercise(input: GenerationInput): TurtleExercise | undefined {
  return generateTurtleExercise({ ...input, bugKind: 'logical' }, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: collectCandidates,
  });
}

function collectCandidates(source: string, selectors: readonly Selector[]): Candidate[] {
  return withJavaScriptSyntaxTree(source, (root) => {
    const candidates: Candidate[] = [];
    if (selectors.includes('call'))
      candidates.push(...root.descendantsOfType('call_expression').flatMap(movementCalls));
    if (selectors.includes('arithmeticOperator'))
      candidates.push(...operators(root, 'binary_expression', ['+', '-', '*', '/', '%']));
    if (selectors.includes('assignmentOperator'))
      candidates.push(...operators(root, 'augmented_assignment_expression', ['+=', '-=', '*=', '/=', '%=']));
    if (selectors.includes('variableReference')) candidates.push(...copies(root));
    return candidates;
  });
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
