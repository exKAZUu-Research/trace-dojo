import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { openProblemSession } from '@/app/utils/problemSessions';
import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { type PublicLectureLocation, pythonSessionCourseId } from '@/problems/publicProblemPaths';
import type { PublicProblem } from '@/problems/publicProblems';

import {
  findPublicLectureOrNotFound,
  type PublicLectureParams,
  publicLectureParams,
} from '../../../../../lectureParams';
import { PublicProblemPageOnClient } from './pageOnClient';

type Params = PublicLectureParams & { problemId: string };
interface Props {
  params: Promise<Params>;
}

export const dynamicParams = false;

export function generateStaticParams(): Params[] {
  return publicLectureParams().flatMap((params) =>
    findPublicLectureOrNotFound(params).lecture.regularProblems.map(({ id }) => ({ ...params, problemId: id }))
  );
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: findProblem(await params).problem.title };
}

const PublicProblemPage: MyAuthorizedNextPageOrLayout<Params> = ({ params, session }) => {
  const { location, problem } = findProblem(params);
  const problemSession = openProblemSession(
    {
      userId: session.superTokensUserId,
      courseId: pythonSessionCourseId(location.courseId),
      lectureId: location.lectureId,
      problemId: problem.id,
    },
    { format: 'regular' }
  );
  return (
    <PublicProblemPageOnClient
      key={problemSession.id}
      initialProblemSession={problemSession}
      location={location}
      programTemplate={problem.programTemplate}
      title={problem.title}
    />
  );
};

function findProblem(params: Params): { location: PublicLectureLocation; problem: PublicProblem } {
  const { lecture, location } = findPublicLectureOrNotFound(params);
  const problem = lecture.regularProblems.find(({ id }) => id === params.problemId) ?? notFound();
  return { location, problem };
}

export default withAuthorizationOnServer(PublicProblemPage);
