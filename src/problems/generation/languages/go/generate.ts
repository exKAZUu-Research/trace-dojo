import { executeGoProgram } from '../../../../go/execute';
import type { Interpreter } from '../../../../interpreter/interpreter';
import { interpreter } from '../../../../interpreter/languages/go';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { trialBudget } from '../../limits';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectGoCandidates } from './collectCandidates';

const trialInterpreter: Interpreter = {
  ...interpreter,
  execute: (source, input) => executeGoProgram(source, input, trialBudget()),
};

export function generateGoExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('go', rule))) return;
  return generateTurtleExercise(input, trialInterpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) =>
      collectGoCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    // Go rejects an unused variable or a mismatched type before the program runs, which no learner should repair.
    acceptsRepairFailure: () => false,
    requiresEffectiveBlank: true,
  });
}
