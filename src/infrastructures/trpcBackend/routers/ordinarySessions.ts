import { TRPCError } from '@trpc/server';

import { getLearningPeriodFilter } from '@/learningPeriod';
import { generatedProblemSchema, type GeneratedProblemSnapshot } from '@/problems/generation/snapshot';
import type { ChallengeFormat } from '@/problems/generation/types';
import { getMainEntry, isManifestCourse, problemIdToProgram } from '@/problems/problemData';

import type { ProblemSession } from '../../../../db/schema';
import type { db } from '../../database';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function ownedOrdinarySession(tx: Transaction, id: number, userId: string, at: Date): ProblemSession {
  const session = tx.query.problemSessions.findFirst({ where: { id, ...getLearningPeriodFilter(at) } }).sync();
  if (!session) throw new TRPCError({ code: 'NOT_FOUND' });
  if (session.userId !== userId) throw new TRPCError({ code: 'UNAUTHORIZED' });
  return session;
}

export function sessionEntry(session: ProblemSession): ReturnType<typeof getMainEntry> {
  const { courseId, lectureId, problemId, problemType } = session;
  const entry = getMainEntry(courseId, lectureId, problemId);
  if (entry) {
    if (!validMode(entry.format, problemType)) throw new TRPCError({ code: 'BAD_REQUEST' });
  } else if (isManifestCourse(courseId) || !Object.hasOwn(problemIdToProgram, problemId) || problemType === 'bugFix') {
    throw new TRPCError({ code: 'BAD_REQUEST' });
  }
  return entry;
}

export function validMode(format: 'regular' | ChallengeFormat, problemType: string): boolean {
  return format === 'regular' ? problemType === 'executionResult' || problemType === 'step' : problemType === format;
}

export function checkGeneratedIdentity(
  session: ProblemSession,
  format: 'regular' | ChallengeFormat | undefined,
  input: { problemId?: string; problemFormat?: ChallengeFormat }
): void {
  if (!format || format === 'regular' || input.problemId !== session.problemId || input.problemFormat !== format) {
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
