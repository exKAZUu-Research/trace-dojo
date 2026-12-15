import { pythonChallengeBases } from '../../../catalog/python/definitions';
import { selectorsFor } from '../../../courses/generationPolicies';
import { drawConfirmation } from '../../drawConfirmation';
import type { Confirmation, GenerationOffer } from '../../offer';
import { fillPlaceholders } from '../../placeholders';
import type { ChallengeFormat } from '../../types';
import { generatePythonExercise } from './generate';

/** Generates a fill-in-blank or bug-fix exercise from a Python challenge problem, or nothing when none can be made. */
export function instantiatePythonChallenge(
  problemId: string,
  seed: string,
  format: ChallengeFormat
): ReturnType<typeof generatePythonExercise> {
  const base = pythonChallengeBases.find(({ id }) => id === problemId);
  if (!base) throw new Error(`Unknown Python challenge problem: ${problemId}`);
  return generatePythonExercise({
    source: fillPlaceholders(base.python, seed),
    seed,
    format,
    selectors: selectorsFor(base.courseId, base.lectureIndex),
  });
}

/** Generates the offered challenge in Python, from the base problems the offer lists. */
export function generatePythonConfirmation(offer: GenerationOffer): Confirmation | undefined {
  return drawConfirmation(offer, (problemId) => instantiatePythonChallenge(problemId, offer.seed, offer.format));
}
