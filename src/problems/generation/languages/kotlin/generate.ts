import { interpreter } from '../../../../interpreter/languages/kotlin';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectKotlinCandidates } from './collectCandidates';
import { neutralizedPrograms } from './neutralize';

// The first run loads Kotlin's standard library, which takes a large part of the time limit that generation starts to
// count later. Every generation in a browser is a first run, since it has a worker of its own.
interpreter.execute('fun main() {}');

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
    neutralize: neutralizedPrograms,
  });
}
