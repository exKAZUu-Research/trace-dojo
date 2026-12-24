import { notFound, redirect } from 'next/navigation';

import { getAvailableExerciseFormats } from '@/infrastructures/trpcBackend/routers/exerciseEligibility';
import type { ExerciseFormat, ExerciseMode } from '@/problems/courses/manifest';
import { getLecture } from '@/problems/problemData';

interface ExerciseRouteInput {
  params: { courseId: string; lectureId: string };
  searchParams: { format?: string | string[] };
  session: { superTokensUserId: string };
}

export function resolveExerciseRoute(
  mode: ExerciseMode,
  { params: { courseId, lectureId }, searchParams, session }: ExerciseRouteInput
): { availableFormats: ExerciseFormat[]; initialFormat?: ExerciseFormat } {
  if (!getLecture(courseId, lectureId)) notFound();
  const availableFormats = getAvailableExerciseFormats({
    userId: session.superTokensUserId,
    courseId,
    lectureId,
    mode,
  });
  const lecturePath = `/courses/${courseId}/lectures/${lectureId}`;
  if (availableFormats.length === 0) redirect(lecturePath);
  const requestedFormat = parseFormat(searchParams.format);
  if (requestedFormat && !availableFormats.includes(requestedFormat)) redirect(`${lecturePath}/${mode}`);
  const initialFormat =
    requestedFormat ?? (mode === 'practice' && availableFormats.length === 1 ? availableFormats[0] : undefined);
  return { availableFormats, initialFormat };
}

function parseFormat(value: string | string[] | undefined): ExerciseFormat | undefined {
  return value === 'regular' || value === 'fillInBlank' || value === 'bugFix' ? value : undefined;
}
