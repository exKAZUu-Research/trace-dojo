import { challengeIds, coursesById, mainSourceIds, sourcesById } from '../../courses/mainEntries';

export const challengeBases = [...challengeIds].flatMap((id) => {
  const { courseId, lectureIndex, title, program } = sourcesById.get(id)!;
  return !mainSourceIds.has(id) && coursesById.get(courseId)?.language === 'java'
    ? [{ id, courseId, lectureIndex, title, java: program }]
    : [];
});
