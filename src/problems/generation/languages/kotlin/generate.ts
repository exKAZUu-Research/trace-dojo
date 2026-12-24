import { interpreter } from '../../../../interpreter/languages/kotlin';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectKotlinCandidates } from './collectCandidates';

// `Unit` also stands for a loop variable that the body never reads, and `;` splits an assignment that changes nothing.
const FILLERS_WITHOUT_EFFECT = ['Unit', ';'];

export function generateKotlinExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('kotlin', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) =>
      collectKotlinCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    // A bug that does not compile, such as a type mismatch or an assignment to a val, or that throws, is not one to fix by tracing.
    acceptsRepairFailure: () => false,
    neutralize: (source, { start, end }) =>
      FILLERS_WITHOUT_EFFECT.map((filler) => source.slice(0, start) + filler + source.slice(end)),
  });
}
