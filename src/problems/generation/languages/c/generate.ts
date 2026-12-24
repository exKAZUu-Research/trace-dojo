import { interpreter } from '../../../../interpreter/languages/c';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectCCandidates } from './collectCandidates';

export function generateCExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('c', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) =>
      collectCCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    // A repair of a type error or of an invalid memory access would teach the compiler's rules, not the lecture's.
    acceptsRepairFailure: () => false,
    requiresEffectiveBlank: true,
  });
}
