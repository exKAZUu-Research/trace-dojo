import {
  coursesById,
  lecturesByCourse,
  mainEntriesById,
  practiceIds,
  sourcesById,
} from '../../src/problems/courses/mainEntries';

const mainSourceIds = new Set([...mainEntriesById.values()].map((entry) => entry.sourceId));
const challengeIds = new Set(
  [...lecturesByCourse.values()].flat().flatMap((lecture) => Object.values(lecture.challenge).flat())
);
export const productSourceIds = new Set([...mainSourceIds, ...practiceIds, ...challengeIds]);
export const challengeBases = [...challengeIds]
  .map((id) => sourcesById.get(id)!)
  .filter((source) => !mainSourceIds.has(source.sourceId) && coursesById.get(source.courseId)?.language === 'java');
export const practiceDefinitions = [...practiceIds].map((id) => sourcesById.get(id)!);
