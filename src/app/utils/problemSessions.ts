import { db } from '@/infrastructures/database';
import { logger } from '@/infrastructures/pino';
import { getLearningPeriodFilter } from '@/learningPeriod';

import { type ProblemSession, problemSessions } from '../../../db/schema';

interface Learner {
  userId: string;
  courseId: string;
}

/** The learner's problem sessions of a course in the current learning period, the latest completion first. */
export async function findCourseProblemSessions({
  userId,
  courseId,
}: Learner): Promise<Pick<ProblemSession, 'problemId' | 'completedAt'>[]> {
  const sessions = await db.query.problemSessions.findMany({
    orderBy: { completedAt: 'desc' },
    columns: { problemId: true, completedAt: true },
    where: { ...getLearningPeriodFilter(), userId, courseId },
  });
  logger.trace('currentUserProblemSessions: %o', sessions);
  return sessions;
}

export interface LectureProblemSession extends Pick<ProblemSession, 'problemId' | 'completedAt'> {
  submissions: { isCorrect: boolean }[];
}

/** The learner's problem sessions of a lecture in the current learning period, oldest first. */
export async function findLectureProblemSessions({
  userId,
  courseId,
  lectureId,
}: Learner & { lectureId: string }): Promise<LectureProblemSession[]> {
  return await db.query.problemSessions.findMany({
    orderBy: { createdAt: 'asc' },
    with: { submissions: { columns: { isCorrect: true } } },
    columns: { problemId: true, completedAt: true },
    where: { ...getLearningPeriodFilter(), userId, courseId, lectureId },
  });
}

/** The learner's unfinished session of the problem, which a new one replaces once every earlier one is completed. */
export async function openProblemSession(
  identity: Learner & { lectureId: string; problemId: string }
): Promise<ProblemSession> {
  const session =
    (await db.query.problemSessions.findFirst({
      where: { ...getLearningPeriodFilter(), ...identity, completedAt: { isNull: true } },
    })) ??
    db
      .insert(problemSessions)
      .values({
        ...identity,
        problemVariablesSeed: Date.now().toString(),
        problemType: 'executionResult',
        traceItemIndex: 0,
      })
      .returning()
      .get();
  logger.debug('incompleteProblemSession: %o', session);
  return session;
}
