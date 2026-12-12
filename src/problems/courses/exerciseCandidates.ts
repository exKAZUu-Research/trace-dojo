import { getLecture, sourcesById } from './mainEntries';
import type { ExerciseFormat, ExerciseMode } from './manifest';

export function getExerciseCandidates(
  courseId: string,
  lectureId: string,
  mode: ExerciseMode,
  format: ExerciseFormat
): string[] {
  const ids = getLecture(courseId, lectureId)?.[mode][format] ?? [];
  for (const id of ids) {
    if (!sourcesById.get(id)?.program) throw new Error(`Missing exercise program: ${id}`);
  }
  return ids;
}
