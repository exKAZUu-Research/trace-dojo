import { interpreter } from '../../../../interpreter/languages/java';
import { stripJavaTraceAnnotations } from '../../../fillInBlank/javaSource';
import { generateTurtleExercise } from '../../turtleExercise';
import type { ChallengeTarget, GeneratedExercise, GenerationInput } from '../../types';
import { collectJavaCandidates } from './collectCandidates';

export function generateJavaExercise(
  input: GenerationInput
): (GeneratedExercise<ChallengeTarget> & ChallengeTarget) | undefined {
  return generateTurtleExercise(input, {
    interpreter,
    canonicalize: stripJavaTraceAnnotations,
    collect: collectJavaCandidates,
  });
}
