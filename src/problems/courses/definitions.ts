import { courseManifests, lecturesByCourse, mainEntriesById, sourcesById } from './mainEntries';

export type { CourseId } from './registeredCourses';
export type ProblemId = string;
export const courseIds = courseManifests.map(({ id }) => id);
export const courseIdToName = Object.fromEntries(courseManifests.map(({ id, title }) => [id, title]));
export const problemIdToName: Record<string, string> = Object.fromEntries([
  ...[...sourcesById].map(([id, source]) => [id, source.title]),
  ...[...mainEntriesById].map(([id, entry]) => [id, entry.title]),
]);

export const courseIdToLectureIndexToProblemIds = Object.fromEntries(
  [...lecturesByCourse].map(([id, lectures]) => [id, lectures.map((lecture) => lecture.main)])
);

export const courseIdToLectureIds = Object.fromEntries(
  [...lecturesByCourse].map(([id, lectures]) => [id, lectures.map((lecture) => lecture.id)])
);
