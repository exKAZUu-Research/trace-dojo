import { getGenerationTemplate } from '../courses/generationPolicies';
import { instantiateNumbers } from '../instantiateTemplate';
import type { TurtleExercise } from './generateTurtleExercise';
import { type GeneratedProblemSnapshot, snapshotOf } from './snapshot';
import type { ChallengeFormat, MainGenerationInput } from './types';

export async function instantiateGeneratedChallenge(
  problemId: string,
  seed: string,
  format: ChallengeFormat
): Promise<TurtleExercise | undefined> {
  const template = getGenerationTemplate(problemId, format);
  return await generateTemplate({ ...template, seed, format }, placeholderSeed(seed));
}

export async function instantiateMainExercise(
  input: MainGenerationInput
): Promise<GeneratedProblemSnapshot | undefined> {
  const exercise = await generateTemplate(input, input.seed);
  return exercise && snapshotOf(exercise);
}

async function generateTemplate(
  { language, programTemplate, seed, format, selectors }: Omit<MainGenerationInput, 'kind'>,
  numberSeed: string
): Promise<TurtleExercise | undefined> {
  const input = { source: instantiateNumbers(programTemplate, numberSeed), seed, format, selectors };
  if (language === 'python') {
    const { generatePythonExercise } = await import('./languages/python/generate');
    return generatePythonExercise(input);
  }
  if (language === 'typescript') {
    const { generateTypeScriptExercise } = await import('./languages/typescript/generate');
    return generateTypeScriptExercise(input);
  }
  if (language === 'javascript') {
    const { generateJavaScriptExercise } = await import('./languages/javascript/generate');
    return generateJavaScriptExercise(input);
  }
  const { generateJavaExercise } = await import('./languages/java/generate');
  return generateJavaExercise(input);
}

/** The seed of a source's `<min-max>` placeholders, kept apart from the seed that samples its ranges. */
export function placeholderSeed(seed: string): string {
  return `${seed}:numbers`;
}
