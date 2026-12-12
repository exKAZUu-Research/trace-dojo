import { mainEntriesById } from './courses/mainEntries';

export * from './courses/definitions';
export { getCourseLanguage, getLecture, getLectureTitle, getMainEntry } from './courses/mainEntries';

export const problemIdToProgram = Object.fromEntries([...mainEntriesById].map(([id, entry]) => [id, entry.program]));

export function getProblemProgram(problemId: string): string | undefined {
  return mainEntriesById.get(problemId)?.program;
}
