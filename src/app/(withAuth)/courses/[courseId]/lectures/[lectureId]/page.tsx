import { notFound } from 'next/navigation';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { db } from '@/infrastructures/database';
import { getLearningPeriodFilter } from '@/learningPeriod';
import type { CourseId } from '@/problems/problemData';
import { getLecture } from '@/problems/problemData';

import { Lecture } from './pageOnClient';

const LecturePage: MyAuthorizedNextPageOrLayout<{ courseId: CourseId; lectureId: string }> = async ({
  params,
  session,
}) => {
  const { index: lectureIndex } = getLecture(params.courseId, params.lectureId) ?? notFound();

  const periodFilter = getLearningPeriodFilter();
  const currentUserProblemSessions = await db.query.problemSessions.findMany({
    orderBy: { createdAt: 'asc' },
    with: { submissions: { columns: { isCorrect: true } } },
    columns: {
      problemId: true,
      completedAt: true,
    },
    where: {
      ...periodFilter,
      userId: session.superTokensUserId,
      courseId: params.courseId,
      lectureId: params.lectureId,
    },
  });

  return (
    <Lecture
      key={periodFilter.createdAt?.gte.toISOString()}
      learningPeriodStart={periodFilter.createdAt?.gte.toISOString()}
      lectureIndex={lectureIndex}
      problemSessions={currentUserProblemSessions}
    />
  );
};

export default withAuthorizationOnServer(LecturePage);
