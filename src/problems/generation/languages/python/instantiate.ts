import { pythonChallengeBases } from '../../../catalog/python/definitions';
import { pythonLectureGeneration } from '../../../catalog/python/generation';
import { drawConfirmation } from '../../drawConfirmation';
import { GenerationTimeoutError } from '../../limits';
import type { Confirmation, GenerationOffer } from '../../offer';
import { fillPlaceholders, placeholderSeed } from '../../placeholders';
import type { ChallengeFormat } from '../../types';
import { generatePythonExercise } from './generate';

/** Generates the offered challenge in Python, from the base problems the offer lists. */
export function generatePythonConfirmation(offer: GenerationOffer): Confirmation | undefined {
  return drawConfirmation(offer, (problemId) => instantiatePythonChallenge(problemId, offer.seed, offer.format));
}

/** Generates a fill-in-blank or bug-fix exercise from a Python challenge problem, or nothing when none can be made. */
export function instantiatePythonChallenge(
  problemId: string,
  seed: string,
  format: ChallengeFormat
): ReturnType<typeof generatePythonExercise> {
  const base = pythonChallengeBases.find(({ id }) => id === problemId);
  if (!base) throw new Error(`Unknown Python challenge problem: ${problemId}`);
  const source = fillPlaceholders(base.python, placeholderSeed(seed));
  if (source === undefined) return;
  const selectors = pythonLectureGeneration[base.courseId][base.lectureIndex]?.[format];
  if (!selectors) throw new Error(`Python challenge problem without a lecture: ${problemId}`);
  try {
    return generatePythonExercise({ source, seed, format, selectors });
  } catch (error) {
    if (error instanceof GenerationTimeoutError) return;
    throw error;
  }
}
