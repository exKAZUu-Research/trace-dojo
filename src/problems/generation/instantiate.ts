import { Random } from '../../app/utils/random';
import { challengeBases } from '../catalog/java/definitions';
import { ordinaryPrograms } from '../catalog/java/regular';
import { selectorsFor } from '../courses/generationPolicies';
import { sourcesById } from '../courses/mainEntries';
import { generateJavaExercise } from './languages/java/generate';
import type { ChallengeFormat } from './types';

export function instantiateGeneratedChallenge(
  problemId: string,
  seed: string,
  format: ChallengeFormat,
  courseId: string,
  lectureIndex: number
): ReturnType<typeof generateJavaExercise> {
  const template =
    sourcesById.get(problemId)?.program ??
    ordinaryPrograms[problemId] ??
    challengeBases.find((base) => base.id === problemId)?.java;
  if (!template) throw new Error(`Unknown source problem: ${problemId}`);
  const random = new Random(placeholderSeed(seed));
  const source = template.replaceAll(/<(\d+)-(\d+)>/g, (_, min: string, max: string) =>
    random.getInteger(Number(min), Number(max)).toString()
  );
  return generateJavaExercise({ source, seed, format, selectors: selectorsFor(courseId, lectureIndex) });
}

/** The seed of a source's `<min-max>` placeholders, kept apart from the seed that samples its ranges. */
export function placeholderSeed(seed: string): string {
  return `${seed}:numbers`;
}
