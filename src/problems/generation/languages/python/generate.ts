import { interpreter } from '../../../../interpreter/languages/python';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { findPythonTraceAnnotations } from '../../../../python/parse';
import { generateTurtleExercise } from '../../turtleExercise';
import type { ChallengeTarget, GeneratedExercise, GenerationInput } from '../../types';
import { collectPythonCandidates } from './collectCandidates';

export function generatePythonExercise(
  input: GenerationInput
): (GeneratedExercise<ChallengeTarget> & ChallengeTarget) | undefined {
  return generateTurtleExercise(input, {
    interpreter,
    canonicalize: (source) => removeAnnotations(source, findPythonTraceAnnotations(source)),
    collect: collectPythonCandidates,
  });
}
