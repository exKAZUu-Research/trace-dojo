import { interpreter } from '../../../../interpreter/languages/go';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectGoCandidates } from './collectCandidates';

export function generateGoExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('go', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) =>
      collectGoCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    // Go rejects an unused variable or a mismatched type before the program runs, which no learner should repair.
    acceptsRepairFailure: () => false,
  });
}
