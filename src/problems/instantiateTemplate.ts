import { Random } from '../app/utils/random';
import type { ProgramTrace } from '../interpreter/interpreter';
import type { CourseLanguage } from './courses/manifest';
import { extractBlanks, removeBlankMarkers } from './fillInBlank/blanks';
import type { ProblemRunner } from './problemRunner';

export interface InstantiatedProblem extends ProgramTrace {
  language: CourseLanguage;
  /**
   * The model answers of blanks. Empty for problems without blanks.
   */
  blankAnswers: string[];

  /**
   * The program whose blanks are kept as `@[...]@` markers and whose random numbers are instantiated.
   */
  displayProgramTemplate: string;
}

const randomNumberRegex = /<(\d+)-(\d+)>/g;

/** @param variableSeed Decides the random numbers, so a session shows the same program whenever it is opened. */
export async function instantiateTemplate(
  runner: ProblemRunner,
  template: string,
  variableSeed: string,
  language: CourseLanguage = 'java'
): Promise<InstantiatedProblem> {
  const displayProgramTemplate = instantiateNumbers(template, variableSeed);
  const displayBlanks = extractBlanks(displayProgramTemplate);
  return {
    ...(await runner.traceProgram(
      language,
      removeBlankMarkers(displayProgramTemplate),
      displayBlanks.programWithPlaceholders
    )),
    language,
    blankAnswers: displayBlanks.answers,
    displayProgramTemplate,
  };
}

export function instantiateNumbers(template: string, seed: string): string;
export function instantiateNumbers(template: string, seed: string, draw: number): string | undefined;
export function instantiateNumbers(template: string, seed: string, draw = 0): string | undefined {
  const random = new Random(seed);
  let remaining = draw;
  const source = template.replaceAll(randomNumberRegex, (_, min: string, max: string) => {
    const start = Number(min);
    const width = Number(max) - start;
    const first = random.getInteger(start, Number(max));
    if (width <= 1) return first.toString();
    // Each placeholder consumes one mixed-radix digit, starting at its seeded value.
    const offset = remaining % width;
    remaining = Math.floor(remaining / width);
    return (start + ((first - start + offset) % width)).toString();
  });
  return remaining > 0 ? undefined : source;
}
