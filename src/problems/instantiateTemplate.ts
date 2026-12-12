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

export function instantiateNumbers(template: string, seed: string): string {
  const random = new Random(seed);
  return template.replaceAll(randomNumberRegex, (_, min: string, max: string) =>
    random.getInteger(Number(min), Number(max)).toString()
  );
}
