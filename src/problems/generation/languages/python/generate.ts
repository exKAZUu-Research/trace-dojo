import type { Interpreter } from '../../../../interpreter/interpreter';
import { interpreter } from '../../../../interpreter/languages/python';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { executePythonProgram } from '../../../../python/run';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { trialBudget } from '../../limits';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectPythonCandidates } from './collectCandidates';

const trialInterpreter: Interpreter = {
  ...interpreter,
  execute: (source, input) => executePythonProgram(source, input, trialBudget()),
};

export function generatePythonExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('python', rule))) return;
  return generateTurtleExercise(input, trialInterpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) =>
      collectPythonCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    acceptsRepairFailure: (failure) => failure.kind === 'compileError',
    requiresEffectiveBlank: true,
  });
}
