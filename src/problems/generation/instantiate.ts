import { getGenerationTemplate } from '../courses/generationPolicies';
import { generateJavaExercise } from './languages/java/generate';
import { GenerationTimeoutError } from './limits';
import { fillPlaceholders, placeholderSeed } from './placeholders';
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
    const source = fillPlaceholders(template, numberSeed, draw);
    if (source === undefined) break;
    const exercise = generateJavaExercise({ source, seed, format, selectors });
    if (exercise) return exercise;
  }
  return undefined;
}
