import { interpreter } from '../../../../interpreter/languages/zig';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectZigCandidates } from './collectCandidates';

export function generateZigExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('zig', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) =>
      collectZigCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    // Zig rejects an unused variable, a never-mutated `var` and a mismatched type, so a repair that only restores
    // compilation would teach the compiler's rules rather than the lecture's.
    acceptsRepairFailure: () => false,
  });
}
