import { getExerciseCandidates } from '@/problems/courses/exerciseCandidates';
import type { ExerciseFormat, ExerciseMode } from '@/problems/courses/manifest';

export function availableFormats(courseId: string, lectureId: string, mode: ExerciseMode): ExerciseFormat[] {
  return (['regular', 'fillInBlank', 'bugFix'] as const).filter(
    (format) => getExerciseCandidates(courseId, lectureId, mode, format).length > 0
  );
}
