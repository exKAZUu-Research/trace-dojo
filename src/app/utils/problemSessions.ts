import { db } from '@/infrastructures/database';
import { logger } from '@/infrastructures/pino';
import { getLearningPeriodFilter } from '@/learningPeriod';
import type { MainEntry } from '@/problems/courses/resolveCourses';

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

/** The learner's unfinished session of the problem in its format and the current learning period, created when there is none. */
export function openProblemSession(
  identity: Learner & { lectureId: string; problemId: string },
  { format, seed }: Pick<MainEntry, 'format' | 'seed'>
): ProblemSession {
  return db.transaction((tx) => {
    const existing = tx.query.problemSessions
      .findFirst({
        where: {
          ...identity,
          ...getLearningPeriodFilter(),
          completedAt: { isNull: true },
          problemType: format === 'regular' ? { in: ['executionResult', 'step'] } : format,
        },
      })
      .sync();
    if (existing) return existing;
    return tx
      .insert(problemSessions)
      .values({
        ...identity,
        problemType: format === 'regular' ? 'executionResult' : format,
        problemVariablesSeed: seed ?? Date.now().toString(),
        traceItemIndex: 0,
      })
      .returning()
      .get()!;
  });
}
