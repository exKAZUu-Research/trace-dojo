import { interpreter } from '../../../../interpreter/languages/java';
import { stripJavaTraceAnnotations } from '../../../fillInBlank/javaSource';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { GenerationInput } from '../../types';
import { collectJavaCandidates } from './collectCandidates';

export function generateJavaExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('java', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: stripJavaTraceAnnotations,
    collect: (source, rules) =>
      collectJavaCandidates(
        source,
        rules.map((rule) => rule.selector)
      ),
    acceptsRepairFailure: (failure) => failure.kind === 'compileError',
  });
}
