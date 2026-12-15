import { notFound } from 'next/navigation';

import { openProblemSession } from '@/app/utils/problemSessions';
import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { db } from '@/infrastructures/database';
import { getMainEntry } from '@/problems/problemData';
import type { CourseId, ProblemId } from '@/problems/problemData';

import { ProblemPageOnClient } from './pageOnClient';

const ProblemPage: MyAuthorizedNextPageOrLayout<{
  courseId: CourseId;
  lectureId: string;
  problemId: ProblemId;
}> = async ({ params, session }) => {
  const mainEntry = getMainEntry(params.courseId, params.lectureId, params.problemId) ?? notFound();
  const { courseId, lectureId, problemId } = params;
  const identity = { courseId, lectureId, problemId, userId: session.superTokensUserId };
  const incompleteProblemSession = openProblemSession(identity, mainEntry);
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
