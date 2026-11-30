import { ordinaryPrograms } from './catalog/java/regular';
export * from './courses/definitions';

export const problemIdToProgram = ordinaryPrograms;

export function getProblemProgram(problemId: string): string | undefined {
  return problemIdToProgram[problemId];
}
