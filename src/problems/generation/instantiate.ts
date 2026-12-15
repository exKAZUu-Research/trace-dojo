import { challengeBases } from '../catalog/java/definitions';
import { ordinaryPrograms } from '../catalog/java/regular';
import { selectorsFor } from '../courses/generationPolicies';
import { generateJavaExercise } from './languages/java/generate';
import { fillPlaceholders } from './placeholders';
import type { ChallengeFormat } from './types';

export function instantiateGeneratedChallenge(
  problemId: string,
  seed: string,
  format: ChallengeFormat,
  courseId: string,
  lectureIndex: number
): ReturnType<typeof generateJavaExercise> {
  const template = ordinaryPrograms[problemId] ?? challengeBases.find((base) => base.id === problemId)?.java;
  if (!template) throw new Error(`Unknown source problem: ${problemId}`);
  return generateJavaExercise({
    source: fillPlaceholders(template, seed),
    seed,
    format,
    selectors: selectorsFor(courseId, lectureIndex),
  });
}
