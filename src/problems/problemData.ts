import { extractBlanks } from './fillInBlank/blanks';
export * from './courses/definitions';
import { ordinaryPrograms } from './catalog/java/regular';

export const problemIdToProgram = ordinaryPrograms;

export function getProblemProgram(problemId: string): string | undefined {
  return problemIdToProgram[problemId];
}

export function isFillInBlankProblem(id: string): boolean {
  return extractBlanks(getProblemProgram(id) ?? '').answers.length > 0;
}
