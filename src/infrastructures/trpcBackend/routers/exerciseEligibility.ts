import { and, desc, eq, gte, type SQL } from 'drizzle-orm';

import { getLearningPeriodFilter } from '@/learningPeriod';
import { getExerciseCandidates } from '@/problems/courses/exerciseCandidates';
import { coursesById, getRegularProgram } from '@/problems/courses/mainEntries';
import { type ExerciseFormat, exerciseFormats, type ExerciseMode } from '@/problems/courses/manifest';

import { type ExerciseSession, exerciseSessions } from '../../../../db/schema';
import { db } from '../../database';

export interface ExerciseScope {
  userId: string;
  courseId: string;
  lectureId: string;
  mode: ExerciseMode;
  format: ExerciseFormat;
}

export function getAvailableExerciseFormats(scope: Omit<ExerciseScope, 'format'>, at = new Date()): ExerciseFormat[] {
  const start = periodStart(scope.courseId, at);
  return exerciseFormats.filter((format) => {
    if (getExerciseCandidates(scope.courseId, scope.lectureId, scope.mode, format).length > 0) return true;
    if (scope.mode === 'practice') return false;
    return findResumableSession({ ...scope, format }, start).selected !== undefined;
  });
}

export function findResumableSession(
  scope: ExerciseScope,
  start = periodStart(scope.courseId)
): { selected?: ExerciseSession; latest?: ExerciseSession } {
  const rows = db
    .select()
    .from(exerciseSessions)
    .where(and(...scopeConditions(scope, start)))
    .orderBy(desc(exerciseSessions.id))
    .all();
  const endedIndex = rows.findIndex((row) => row.endedAt !== null);
  const resumable = endedIndex === -1 ? rows : rows.slice(0, endedIndex);
  const eligible = resumable.filter(resumableProblem(scope.courseId, scope.lectureId, scope.format, scope.mode));
  const selected = eligible.find((row) => row.completedAt === null) ?? eligible[0];
  return { selected, latest: rows[0] };
}

export function resumableProblem(
  courseId: string,
  lectureId: string,
  format: ExerciseFormat,
  mode: ExerciseMode
): (row: ExerciseSession) => boolean {
  if (mode === 'practice') {
    const candidates = new Set(getExerciseCandidates(courseId, lectureId, mode, format));
    return (row) => candidates.has(row.problemId) && (format === 'regular' || row.generatedProblem !== null);
  }
  if (format !== 'regular') return (row) => row.generatedProblem !== null;
  if (coursesById.get(courseId)?.regularChallengeResume === 'availableProgram')
    return (row) => getRegularProgram(row.problemId, 'challenge') !== undefined;
  const candidates = new Set(getExerciseCandidates(courseId, lectureId, mode, format));
  return (row) => candidates.has(row.problemId);
}

export function scopeConditions(
  scope: { userId: string; courseId: string; lectureId: string; mode: string; format: string },
  start: Date | undefined
): (SQL | undefined)[] {
  return [
    eq(exerciseSessions.userId, scope.userId),
    eq(exerciseSessions.courseId, scope.courseId),
    eq(exerciseSessions.lectureId, scope.lectureId),
    eq(exerciseSessions.learningMode, scope.mode),
    eq(exerciseSessions.problemFormat, scope.format),
    start ? gte(exerciseSessions.createdAt, start) : undefined,
  ];
}

export function periodStart(courseId: string, at = new Date()): Date | undefined {
  return getLearningPeriodFilter(courseId, at).createdAt?.gte;
}
