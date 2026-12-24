import { interpreter } from '../../../../interpreter/languages/python';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectPythonCandidates, neutralizedPrograms } from './collectCandidates';

export function generatePythonExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('python', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) =>
      collectPythonCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    acceptsRepairFailure: (failure) => failure.kind === 'compileError',
    neutralize: neutralizedPrograms,
  });
}
