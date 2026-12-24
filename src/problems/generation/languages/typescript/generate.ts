import { interpreter } from '../../../../interpreter/languages/typescript';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectTypeScriptCandidates, neutralizedPrograms } from './collectCandidates';

export function generateTypeScriptExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('typescript', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) =>
      collectTypeScriptCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    // A bug that the type checker or the runtime reports names its own line, so it would not make the learner trace.
    acceptsRepairFailure: () => false,
    neutralize: neutralizedPrograms,
  });
}
