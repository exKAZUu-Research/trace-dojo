import { Random } from '../../app/utils/random';
import { getGenerationTemplate } from '../courses/generationPolicies';
import { generateJavaExercise } from './languages/java/generate';
import { GenerationTimeoutError } from './limits';
import { type GeneratedProblemSnapshot, snapshotOf } from './snapshot';
import type { ChallengeFormat, GenerationRule, MainGenerationInput } from './types';

export function instantiateGeneratedChallenge(
  problemId: string,
  seed: string,
  format: ChallengeFormat
): ReturnType<typeof generateJavaExercise> {
  const { program, selectors } = getGenerationTemplate(problemId, format);
  try {
    return generateJavaTemplate(program, seed, format, selectors, placeholderSeed(seed));
  } catch (error) {
    if (error instanceof GenerationTimeoutError) return undefined;
    throw error;
  }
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
  for (let draw = 0; draw < draws; draw++) {
    const random = new Random(numberSeed);
    let remaining = draw;
    const source = template.replaceAll(/<(\d+)-(\d+)>/g, (_, min: string, max: string) => {
      const start = Number(min);
      const width = Number(max) - start;
      const first = random.getInteger(start, Number(max));
      if (width <= 1) return first.toString();
      // Each placeholder consumes one mixed-radix digit, starting at its seeded value.
      const offset = remaining % width;
      remaining = Math.floor(remaining / width);
      return (start + ((first - start + offset) % width)).toString();
    });
    if (remaining > 0) break;
    const exercise = generateJavaExercise({ source, seed, format, selectors });
    if (exercise) return exercise;
  }
  return undefined;
}

/** The seed of a source's `<min-max>` placeholders, kept apart from the seed that samples its ranges. */
export function placeholderSeed(seed: string): string {
  return `${seed}:numbers`;
}
