import { getLecture } from './mainEntries';
import type { ExerciseFormat, ExerciseMode } from './manifest';

export function getExerciseCandidates(
  courseId: string,
  lectureId: string,
  mode: ExerciseMode,
  format: ExerciseFormat
): string[] {
  const lecture = getLecture(courseId, lectureId);
  if (!lecture) return [];
  return mode === 'practice' ? lecture.practice : lecture.challenge[format];
}
