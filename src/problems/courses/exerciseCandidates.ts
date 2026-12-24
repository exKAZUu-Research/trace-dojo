import { getLecture } from './mainEntries';
import type { ExerciseFormat, ExerciseMode } from './manifest';

export function getExerciseCandidates(
  courseId: string,
  lectureId: string,
  mode: ExerciseMode,
  format: ExerciseFormat
): string[] {
  return getLecture(courseId, lectureId)?.[mode][format] ?? [];
}
