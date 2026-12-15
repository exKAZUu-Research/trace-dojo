import { TRPCError } from '@trpc/server';

import { getLearningPeriodFilter } from '@/learningPeriod';
import type { MainEntry } from '@/problems/courses/resolveCourses';
import { generatedProblemSchema, type GeneratedProblemSnapshot } from '@/problems/generation/snapshot';
import type { ChallengeFormat } from '@/problems/generation/types';
import { getMainEntry } from '@/problems/problemData';
import { courseIdOfPythonSession } from '@/problems/publicProblemPaths';
import { findPublicLecture } from '@/problems/publicProblems';
import { isTraceProblemType } from '@/types';

import type { ProblemSession } from '../../../../db/schema';
import type { db } from '../../database';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function ownedOrdinarySession(tx: Transaction, id: number, userId: string, at: Date): ProblemSession {
  const session = tx.query.problemSessions.findFirst({ where: { id, ...getLearningPeriodFilter(at) } }).sync();
  if (!session) throw new TRPCError({ code: 'NOT_FOUND' });
  if (session.userId !== userId) throw new TRPCError({ code: 'UNAUTHORIZED' });
  return session;
}

export function sessionEntry(session: ProblemSession): Pick<MainEntry, 'format'> {
  const { courseId, lectureId, problemId, problemType } = session;
  const entry = getMainEntry(courseId, lectureId, problemId) ?? publicEntry(courseId, lectureId, problemId);
  if (!entry) throw new TRPCError({ code: 'NOT_FOUND' });
  if (!validMode(entry.format, problemType)) throw new TRPCError({ code: 'CONFLICT' });
  return entry;
}

/** A problem of a public Python lecture, all of which are tracing problems. */
function publicEntry(courseId: string, lectureId: string, problemId: string): Pick<MainEntry, 'format'> | undefined {
  const pythonCourseId = courseIdOfPythonSession(courseId);
  const lecture = pythonCourseId === undefined ? undefined : findPublicLecture(pythonCourseId, lectureId)?.lecture;
  return lecture?.regularProblems.some(({ id }) => id === problemId) ? { format: 'regular' } : undefined;
}

export function validMode(format: 'regular' | ChallengeFormat, problemType: string): boolean {
  return format === 'regular' ? isTraceProblemType(problemType) : problemType === format;
}

export function checkGeneratedIdentity(
  session: ProblemSession,
  format: 'regular' | ChallengeFormat,
  input: { problemId: string; problemFormat: ChallengeFormat }
): void {
  if (format === 'regular' || input.problemId !== session.problemId || input.problemFormat !== format) {
    throw new TRPCError({ code: 'BAD_REQUEST' });
  }
}

export function storedSnapshot(session: ProblemSession): GeneratedProblemSnapshot {
  try {
    return generatedProblemSchema.parse(JSON.parse(session.generatedProblem ?? 'null'));
  } catch {
    throw new TRPCError({ code: 'CONFLICT', message: 'This session needs a valid generated exercise.' });
  }
}
