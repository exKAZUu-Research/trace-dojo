import { notFound } from 'next/navigation';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { db } from '@/infrastructures/database';
import { getLearningPeriodFilter } from '@/learningPeriod';
import { getMainEntry } from '@/problems/problemData';
import type { CourseId, ProblemId } from '@/problems/problemData';

import { problemSessions } from '../../../../../../../../../db/schema';
import { ProblemPageOnClient } from './pageOnClient';

const ProblemPage: MyAuthorizedNextPageOrLayout<{
  courseId: CourseId;
  lectureId: string;
  problemId: ProblemId;
}> = async ({ params, session }) => {
  const mainEntry = getMainEntry(params.courseId, params.lectureId, params.problemId) ?? notFound();
  const { format } = mainEntry;
  const { courseId, lectureId, problemId } = params;
  const identity = { courseId, lectureId, problemId, userId: session.superTokensUserId };
  const incompleteProblemSession = db.transaction((tx) => {
    const existing = tx.query.problemSessions
      .findFirst({
        where: {
          ...identity,
          ...getLearningPeriodFilter(courseId),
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
        problemVariablesSeed: mainEntry.seed ?? Date.now().toString(),
        traceItemIndex: 0,
      })
      .returning()
      .get()!;
  });
  const lastSubmission =
    mainEntry.format !== 'regular'
      ? await db.query.problemSubmissions.findFirst({
          where: { sessionId: incompleteProblemSession.id },
          columns: { code: true },
          orderBy: { id: 'desc' },
        })
      : undefined;

  return (
    <ProblemPageOnClient
      key={incompleteProblemSession.id}
      initialProblemSession={incompleteProblemSession}
      mainEntry={mainEntry}
      lastSubmittedCode={lastSubmission?.code ?? undefined}
      userId={identity.userId}
    />
  );
};

export default withAuthorizationOnServer(ProblemPage);
