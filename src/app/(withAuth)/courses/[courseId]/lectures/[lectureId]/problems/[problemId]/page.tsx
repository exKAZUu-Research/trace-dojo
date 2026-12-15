import { notFound } from 'next/navigation';

import { openProblemSession } from '@/app/utils/problemSessions';
import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { courseIdToLectureIds, courseIdToLectureIndexToProblemIds, getProblemProgram } from '@/problems/problemData';
import type { CourseId, ProblemId } from '@/problems/problemData';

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
    !courseIdToLectureIndexToProblemIds[params.courseId]?.[lectureIndex]?.includes(params.problemId) ||
    !getProblemProgram(params.problemId)
  )
    notFound();
  const programTemplate = getProblemProgram(params.problemId) ?? notFound();
  const incompleteProblemSession = await openProblemSession({
    userId: session.superTokensUserId,
    courseId: params.courseId,
    lectureId: params.lectureId,
    problemId: params.problemId,
  });

  return (
    <ProblemPageOnClient
      key={incompleteProblemSession.id}
      programTemplate={programTemplate}
      initialProblemSession={incompleteProblemSession}
      userId={session.superTokensUserId}
    />
  );
};

export default withAuthorizationOnServer(ProblemPage);
