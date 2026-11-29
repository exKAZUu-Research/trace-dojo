import { notFound } from 'next/navigation';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { db } from '@/infrastructures/database';
import { getLearningPeriodFilter } from '@/learningPeriod';
import {
  courseIdToLectureIds,
  courseIdToLectureIndexToProblemIds,
  getMainEntry,
  getProblemProgram,
  isFillInBlankProblem,
} from '@/problems/problemData';
import type { CourseId, ProblemId } from '@/problems/problemData';

import { problemSessions } from '../../../../../../../../../db/schema';
import { ProblemPageOnClient } from './pageOnClient';

const ProblemPage: MyAuthorizedNextPageOrLayout<{
  courseId: CourseId;
  lectureId: string;
  problemId: ProblemId;
}> = async ({ params, session }) => {
  if (
    !Object.hasOwn(courseIdToLectureIds, params.courseId) ||
    !Object.hasOwn(courseIdToLectureIndexToProblemIds, params.courseId)
  )
    notFound();
  const lectureIndex = courseIdToLectureIds[params.courseId]?.indexOf(params.lectureId);
  if (
    lectureIndex === undefined ||
    lectureIndex < 0 ||
    !courseIdToLectureIndexToProblemIds[params.courseId]?.[lectureIndex]?.includes(params.problemId)
  )
    notFound();
  const programTemplate = getProblemProgram(params.problemId) ?? notFound();
  const mainEntry = getMainEntry(params.courseId, params.lectureId, params.problemId);
  const userId = session.superTokensUserId;
  const incompleteProblemSession = db.transaction((tx) => {
    const existing = tx.query.problemSessions
      .findFirst({
        where: { ...params, userId, ...getLearningPeriodFilter(), completedAt: { isNull: true } },
      })
      .sync();
    if (existing) return existing;
    const format = mainEntry?.format ?? (isFillInBlankProblem(params.problemId) ? 'fillInBlank' : 'regular');
    return tx
      .insert(problemSessions)
      .values({
        ...params,
        userId,
        problemType: format === 'regular' ? 'executionResult' : format,
        problemVariablesSeed: mainEntry?.seed ?? Date.now().toString(),
        traceItemIndex: 0,
      })
      .returning()
      .get()!;
  });
  const lastSubmission =
    mainEntry && mainEntry.format !== 'regular'
      ? await db.query.problemSubmissions.findFirst({
          where: { sessionId: incompleteProblemSession.id },
          columns: { code: true },
          orderBy: { id: 'desc' },
        })
      : undefined;

  return (
    <ProblemPageOnClient
      key={incompleteProblemSession.id}
      programTemplate={programTemplate}
      initialProblemSession={incompleteProblemSession}
      mainEntry={mainEntry}
      lastSubmittedCode={lastSubmission?.code ?? undefined}
      userId={userId}
    />
  );
};

export default withAuthorizationOnServer(ProblemPage);
