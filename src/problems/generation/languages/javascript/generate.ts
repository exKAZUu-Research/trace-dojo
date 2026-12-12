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
  if (!selectors.includes('call')) return [];
  return withJavaScriptSyntaxTree(source, (root) => root.descendantsOfType('call_expression').flatMap(movementCalls));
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
