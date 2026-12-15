import { Random } from '../../../../app/utils/random';
import { pythonChallengeBases } from '../../../catalog/python/definitions';
import { selectorsFor } from '../../../courses/generationPolicies';
import { fillPlaceholders } from '../../placeholders';
import { type GeneratedProblemSnapshot, snapshotOf } from '../../snapshot';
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

export interface PythonGenerationRequest {
  problemIds: string[];
  seed: string;
  format: ChallengeFormat;
}

/** The first of the shuffled problems that yields an exercise, as the course pages' challenge generation chooses. */
export function generatePythonChallenge({
  problemIds,
  seed,
  format,
}: PythonGenerationRequest): { problemId: string; snapshot: GeneratedProblemSnapshot } | undefined {
  // Each draw restarts its own Random, so sharing `seed` would tie the chosen source to the range drawn from it.
  for (const problemId of new Random(`${seed}:source`).shuffle([...problemIds])) {
    const problem = instantiatePythonChallenge(problemId, seed, format);
    if (problem) return { problemId, snapshot: snapshotOf(problem) };
  }
  return;
}
