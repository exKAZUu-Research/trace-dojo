import { Random } from '../../app/utils/random';
import { getGenerationTemplate, selectorsFor } from '../courses/generationPolicies';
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
  const template = getGenerationTemplate(problemId);
  if (!template) throw new Error(`Unknown source problem: ${problemId}`);
  return generateJavaTemplate(template, seed, format, selectorsFor(courseId, lectureIndex), placeholderSeed(seed));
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
  selectors: readonly Selector[],
  numberSeed = seed
): ReturnType<typeof generateJavaExercise> {
  const random = new Random(numberSeed);
  const source = template.replaceAll(/<(\d+)-(\d+)>/g, (_, min: string, max: string) =>
    random.getInteger(Number(min), Number(max)).toString()
  );
  return generateJavaExercise({ source, seed, format, selectors });
}

/** The seed of a source's `<min-max>` placeholders, kept apart from the seed that samples its ranges. */
export function placeholderSeed(seed: string): string {
  return `${seed}:numbers`;
}
