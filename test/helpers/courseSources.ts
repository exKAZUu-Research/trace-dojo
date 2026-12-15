import {
  challengeIds,
  coursesById,
  mainSourceIds,
  practiceIds,
  sourcesById,
} from '../../src/problems/courses/mainEntries';

export const challengeBases = [...challengeIds]
  .map((id) => sourcesById.get(id)!)
  .filter((source) => !mainSourceIds.has(source.sourceId) && coursesById.get(source.courseId)?.language === 'java');
export const practiceDefinitions = [...practiceIds].map((id) => sourcesById.get(id)!);
