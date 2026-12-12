import { z } from 'zod';

import type { CourseManifest, ExerciseMode } from './manifest';
import { bindCourses } from './registeredCourses';
import { type MainEntry, resolveCourses, type ResolvedLecture } from './resolveCourses';

const lectureId = z
  .string()
  .nullish()
  .transform((value) => value || undefined);
const configured = z
  .record(z.string(), z.array(lectureId))
  .parse(JSON.parse(process.env.NEXT_PUBLIC_COURSE_ID_TO_LECTURE_IDS_JSON ?? '{}'));
export const courseManifests = bindCourses(configured);
export const { coursesById, lecturesByCourse, sourcesById, mainEntriesById, practiceIds, challengeIds, mainSourceIds } =
  resolveCourses(courseManifests);

export function getCourseLanguage(courseId: string): CourseManifest['language'] {
  return coursesById.get(courseId)?.language ?? 'java';
}

export function getMainEntry(courseId: string, lectureId: string, problemId: string): MainEntry | undefined {
  const entry = mainEntriesById.get(problemId);
  return lectureId && entry?.courseId === courseId && entry.lectureId === lectureId ? entry : undefined;
}

export function getLecture(courseId: string, lectureId: string): ResolvedLecture | undefined {
  return lectureId ? lecturesByCourse.get(courseId)?.find(({ id }) => id === lectureId) : undefined;
}

export function getLectureTitle(courseId: string, lectureId: string): string | undefined {
  return getLecture(courseId, lectureId)?.title;
}

export function getRegularProgram(sourceId: string, mode: ExerciseMode): string | undefined {
  const practice = practiceIds.has(sourceId);
  if (mode === 'practice' ? !practice : practice && !mainSourceIds.has(sourceId) && !challengeIds.has(sourceId))
    return undefined;
  return sourcesById.get(sourceId)?.program;
}
