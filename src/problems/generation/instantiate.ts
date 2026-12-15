import { Random } from '../../app/utils/random';
import { getGenerationTemplate } from '../courses/generationPolicies';
import { generateJavaExercise } from './languages/java/generate';
import { type GeneratedProblemSnapshot, snapshotOf } from './snapshot';
import type { ChallengeFormat, GenerationRule, MainGenerationInput } from './types';

export function instantiateGeneratedChallenge(
  problemId: string,
  seed: string,
  format: ChallengeFormat
): ReturnType<typeof generateJavaExercise> {
  const { program, selectors } = getGenerationTemplate(problemId, format);
  return generateJavaTemplate(program, seed, format, selectors, placeholderSeed(seed));
}

export function instantiateMainExercise(input: MainGenerationInput): GeneratedProblemSnapshot | undefined {
  if (input.language !== 'java') throw new Error(`Unsupported generation language: ${input.language}`);
  const exercise = generateJavaTemplate(
    input.programTemplate,
    input.seed,
    input.format,
    input.selectors,
    input.seed,
    input.resampleNumbers ? 8 : 1
  );
  return exercise && snapshotOf(exercise);
}

function generateJavaTemplate(
  template: string,
  seed: string,
  format: ChallengeFormat,
  selectors: readonly GenerationRule[],
  numberSeed: string,
  draws = 1
): ReturnType<typeof generateJavaExercise> {
  const random = new Random(numberSeed);
  const tried = new Set<string>();
  for (let draw = 0; draw < draws; draw++) {
    const source = template.replaceAll(/<(\d+)-(\d+)>/g, (_, min: string, max: string) =>
      random.getInteger(Number(min), Number(max)).toString()
    );
    if (tried.has(source)) continue;
    tried.add(source);
    const exercise = generateJavaExercise({ source, seed, format, selectors });
    if (exercise || source === template) return exercise;
  }
  return undefined;
}

/** The seed of a source's `<min-max>` placeholders, kept apart from the seed that samples its ranges. */
export function placeholderSeed(seed: string): string {
  return `${seed}:numbers`;
}
