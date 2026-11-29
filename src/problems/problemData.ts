import { extractBlanks } from './fillInBlank/blanks';
export * from './courses/definitions';
export { getCourseLanguage, getLectureTitle, getMainEntry, isManifestCourse } from './courses/mainEntries';
import { ordinaryPrograms } from './catalog/java/regular';
import { mainEntriesById, sourcesById } from './courses/mainEntries';

export const problemIdToProgram = ordinaryPrograms;

export function getProblemProgram(problemId: string): string | undefined {
  return (
    mainEntriesById.get(problemId)?.program ?? sourcesById.get(problemId)?.program ?? problemIdToProgram[problemId]
  );
}

export function isFillInBlankProblem(id: string): boolean {
  return extractBlanks(getProblemProgram(id) ?? '').answers.length > 0;
}
