import { interpreter } from '../../../../interpreter/languages/java';
import { stripJavaTraceAnnotations } from '../../../fillInBlank/javaSource';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import type { GenerationInput } from '../../types';
import { collectJavaCandidates } from './collectCandidates';

export function generateJavaExercise(input: GenerationInput): TurtleExercise | undefined {
  return generateTurtleExercise(input, interpreter, {
    canonicalize: stripJavaTraceAnnotations,
    collect: collectJavaCandidates,
  });
}
