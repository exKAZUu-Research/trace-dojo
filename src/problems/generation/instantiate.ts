import { getGenerationTemplate } from '../courses/generationPolicies';
import { instantiateNumbers } from '../instantiateTemplate';
import type { TurtleExercise } from './generateTurtleExercise';
import { GenerationTimeoutError } from './limits';
import { type GeneratedProblemSnapshot, snapshotOf } from './snapshot';
import type { ChallengeFormat, GenerationInput, MainGenerationInput } from './types';

export async function instantiateGeneratedChallenge(
  problemId: string,
  seed: string,
  format: ChallengeFormat
): Promise<TurtleExercise | undefined> {
  const template = getGenerationTemplate(problemId, format);
  try {
    return await generateTemplate({ ...template, seed, format }, placeholderSeed(seed));
  } catch (error) {
    if (error instanceof GenerationTimeoutError) return undefined;
    throw error;
  }
}

export async function instantiateMainExercise(
  input: MainGenerationInput
): Promise<GeneratedProblemSnapshot | undefined> {
  const exercise = await generateTemplate(input, input.seed);
  return exercise && snapshotOf(exercise);
}

async function generateTemplate(
  { language, programTemplate, seed, format, selectors, resampleNumbers }: Omit<MainGenerationInput, 'kind'>,
  numberSeed: string
): Promise<TurtleExercise | undefined> {
  const generate = await loadGenerator(language);
  const draws = resampleNumbers ? 8 : 1;
  for (let draw = 0; draw < draws; draw++) {
    const source = instantiateNumbers(programTemplate, numberSeed, draw);
    if (source === undefined) break;
    const exercise = generate({ source, seed, format, selectors });
    if (exercise) return exercise;
  }
  return undefined;
}

// code-gauge-allow functionNcss -- One flat branch per language keeps each generator a separately loaded chunk.
async function loadGenerator(
  language: MainGenerationInput['language']
): Promise<(input: GenerationInput) => TurtleExercise | undefined> {
  if (language === 'javascript') {
    const { generateJavaScriptExercise } = await import('./languages/javascript/generate');
    return generateJavaScriptExercise;
  }
  if (language === 'c') {
    const { generateCExercise } = await import('./languages/c/generate');
    return generateCExercise;
  }
  if (language === 'python') {
    const { generatePythonExercise } = await import('./languages/python/generate');
    return generatePythonExercise;
  }
  if (language === 'rust') {
    const { generateRustExercise } = await import('./languages/rust/generate');
    return generateRustExercise;
  }
  if (language === 'typescript') {
    const { generateTypeScriptExercise } = await import('./languages/typescript/generate');
    return generateTypeScriptExercise;
  }
  if (language === 'kotlin') {
    const { generateKotlinExercise } = await import('./languages/kotlin/generate');
    return generateKotlinExercise;
  }
  if (language === 'php') {
    const { generatePhpExercise } = await import('./languages/php/generate');
    return generatePhpExercise;
  }
  if (language === 'haskell') {
    const { generateHaskellExercise } = await import('./languages/haskell/generate');
    return generateHaskellExercise;
  }
  if (language === 'bash') {
    const { generateBashExercise } = await import('./languages/bash/generate');
    return generateBashExercise;
  }
  if (language === 'ruby') {
    const { generateRubyExercise } = await import('./languages/ruby/generate');
    return generateRubyExercise;
  }
  if (language === 'dart') {
    const { generateDartExercise } = await import('./languages/dart/generate');
    return generateDartExercise;
  }
  if (language === 'zig') {
    const { generateZigExercise } = await import('./languages/zig/generate');
    return generateZigExercise;
  }
  if (language === 'go') {
    const { generateGoExercise } = await import('./languages/go/generate');
    return generateGoExercise;
  }
  const { generateJavaExercise } = await import('./languages/java/generate');
  return generateJavaExercise;
}

/** The seed of a source's `<min-max>` placeholders, kept apart from the seed that samples its ranges. */
export function placeholderSeed(seed: string): string {
  return `${seed}:numbers`;
}
