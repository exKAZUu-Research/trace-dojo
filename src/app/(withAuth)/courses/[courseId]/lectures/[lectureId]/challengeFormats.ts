import { coursesById, getLecture } from '@/problems/courses/mainEntries';
import type { ExerciseFormat } from '@/problems/courses/manifest';
import type { SessionOnNode } from '@/utils/sessionOnNode';

import { availableFormats } from './exerciseFormats';

export async function challengeFormatsFor(
  courseId: string,
  lectureId: string,
  session: SessionOnNode
): Promise<ExerciseFormat[]> {
  const formats = availableFormats(courseId, lectureId, 'challenge');
  const course = coursesById.get(courseId);
  if (course?.challengeAccess !== 'savedProgramOrSnapshot' || !getLecture(courseId, lectureId)) return formats;
  const missing = (['regular', 'fillInBlank', 'bugFix'] as const).filter(
    (format) =>
      !formats.includes(format) && (format !== 'regular' || course.regularChallengeResume === 'availableProgram')
  );
  if (missing.length === 0) return formats;
  const { hasResumableChallenge } = await import('@/infrastructures/trpcBackend/routers/exercises');
  return [
    ...formats,
    ...missing.filter((format) => hasResumableChallenge(session.superTokensUserId, courseId, lectureId, format)),
  ];
}
