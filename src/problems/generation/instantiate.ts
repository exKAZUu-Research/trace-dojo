import { Random } from '../../app/utils/random';
import { challengeBases } from '../catalog/java/definitions';
import { ordinaryPrograms } from '../catalog/java/regular';
import { selectorsFor } from '../courses/generationPolicies';
import { sourcesById } from '../courses/mainEntries';
import { generateJavaExercise } from './languages/java/generate';
import { type GeneratedProblemSnapshot, snapshotOf } from './snapshot';
import type { ChallengeFormat, MainGenerationInput, Selector } from './types';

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
  return generateJavaTemplate(template, seed, format, selectorsFor(courseId, lectureIndex));
}

export function instantiateMainExercise(input: MainGenerationInput): GeneratedProblemSnapshot | undefined {
  if (input.language !== 'java') throw new Error(`Unsupported generation language: ${input.language}`);
  const exercise = generateJavaTemplate(input.programTemplate, input.seed, input.format, input.selectors);
  return exercise && snapshotOf(exercise);
}

function generateJavaTemplate(
  template: string,
  seed: string,
  format: ChallengeFormat,
  selectors: readonly Selector[]
): ReturnType<typeof generateJavaExercise> {
  const random = new Random(seed);
  const source = template.replaceAll(/<(\d+)-(\d+)>/g, (_, min: string, max: string) =>
    random.getInteger(Number(min), Number(max)).toString()
  );
  return generateJavaExercise({ source, seed, format, selectors });
}
