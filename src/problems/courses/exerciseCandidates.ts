import { challengeBases } from '../catalog/java/definitions';
import { ordinaryPrograms } from '../catalog/java/regular';
import { getPracticeProblemIds } from '../practice/definitions';
import {
  type CourseId,
  courseIdToLectureIds,
  courseIdToLectureIndexToExerciseProblemIds,
  courseIdToLectureIndexToProblemIds,
} from './definitions';
import { courseProblemId, getLectureManifest } from './mainEntries';
import type { ExerciseFormat, ExerciseMode } from './manifest';

export function getExerciseCandidates(
  courseId: string,
  lectureId: string,
  mode: ExerciseMode,
  format: ExerciseFormat
): string[] {
  if (!Object.hasOwn(courseIdToLectureIds, courseId)) return [];
  const index = courseIdToLectureIds[courseId as CourseId]?.indexOf(lectureId) ?? -1;
  if (index === -1) return [];
  const lecture = getLectureManifest(courseId, lectureId);
  if (lecture) return lecture.banks?.[mode]?.[format]?.map((name) => courseProblemId(courseId, name)) ?? [];
  if (mode === 'practice') return format === 'regular' ? getPracticeProblemIds(courseId, lectureId) : [];
  return legacyChallengeCandidates(courseId as CourseId, lectureId, index, format);
}

function legacyChallengeCandidates(
  courseId: CourseId,
  lectureId: string,
  index: number,
  format: ExerciseFormat
): string[] {
  if (format === 'regular' && (courseId === 'tuBeginner1' || courseId === 'tuBeginner2'))
    return challengeBases
      .filter((base) => base.courseId === courseId && base.lectureIndex === index)
      .map(({ id }) => id);
  const configured =
    format === 'regular' ? courseIdToLectureIndexToProblemIds : courseIdToLectureIndexToExerciseProblemIds;
  const ids = configured[courseId]?.[index];
  if (!ids) throw new Error(`Missing challenge configuration: ${courseId} / ${lectureId}`);
  for (const id of ids) {
    if (!ordinaryPrograms[id] && !challengeBases.some((base) => base.id === id))
      throw new Error(`Unknown challenge source: ${id}`);
  }
  return ids;
}
