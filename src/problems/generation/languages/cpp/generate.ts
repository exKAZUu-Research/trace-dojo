import { parseCpp } from '../../../../cpp/parse';
import { fieldOf, type Syntax } from '../../../../cpp/syntax';
import { interpreter } from '../../../../interpreter/languages/cpp';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { Candidate, GenerationInput } from '../../types';

const movements = ['前に進む', '後に戻る', '右を向く', '左を向く'];

export function generateCppExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('cpp', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) =>
      rules.some(({ selector }) => selector === 'call') ? movementCalls(parseCpp(source)) : [],
    acceptsRepairFailure: () => false,
  });
}

function movementCalls(node: Syntax): Candidate[] {
  if (node.type !== 'call_expression') return node.children.flatMap(movementCalls);
  const callee = fieldOf(node, 'function');
  const method = callee && fieldOf(callee, 'field');
  if (!method || !movements.includes(method.text) || fieldOf(node, 'arguments')?.children.length !== 0) return [];
  return [{ start: method.start, end: method.end, replacements: movements }];
}
