import { interpreter } from '../../../../interpreter/languages/dart';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectDartCandidates } from './collectCandidates';

export function generateDartExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('dart', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) =>
      collectDartCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    // Dart rejects a mismatched type or an assignment to a final variable before the program runs, which no learner should repair.
    acceptsRepairFailure: () => false,
    requiresEffectiveBlank: true,
  });
}
