import { notFound } from 'next/navigation';

import { findCourseProblemSessions } from '@/app/utils/problemSessions';
import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { getLearningPeriodFilter } from '@/learningPeriod';
import type { CourseId } from '@/problems/problemData';
import { courseIdToLectureIds } from '@/problems/problemData';

import { CoursePageOnClient } from './pageOnClient';

const CoursePage: MyAuthorizedNextPageOrLayout<{ courseId: CourseId }> = async ({ params, session }) => {
  if (!Object.hasOwn(courseIdToLectureIds, params.courseId) || !courseIdToLectureIds[params.courseId].some(Boolean))
    notFound();

  const periodFilter = getLearningPeriodFilter();
  const currentUserProblemSessions = await findCourseProblemSessions({
    userId: session.superTokensUserId,
    courseId: params.courseId,
  });

  return (
    <CoursePageOnClient
      learningPeriodStart={periodFilter.createdAt?.gte.toISOString()}
      currentUserCompletedProblemIdSet={
        new Set(currentUserProblemSessions.filter((s) => s.completedAt).map((s) => s.problemId))
      }
      currentUserStartedProblemIdSet={new Set(currentUserProblemSessions.map((s) => s.problemId))}
    />
  );
};

export default withAuthorizationOnServer(CoursePage);
