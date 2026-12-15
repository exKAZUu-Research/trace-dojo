import type { Metadata } from 'next';

import { findLectureProblemSessions } from '@/app/utils/problemSessions';
import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { pythonSessionCourseId } from '@/problems/publicProblemPaths';

import { findPublicLectureOrNotFound, type PublicLectureParams, publicLectureParams } from '../../../lectureParams';
import { PublicLecturePageOnClient } from './pageOnClient';

interface Props {
  params: Promise<PublicLectureParams>;
}

export const dynamicParams = false;

export function generateStaticParams(): PublicLectureParams[] {
  return publicLectureParams();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { course, lecture } = findPublicLectureOrNotFound(await params);
  return { title: `${course.name} 第${lecture.index + 1}回` };
}

const PublicLecturePage: MyAuthorizedNextPageOrLayout<PublicLectureParams> = async ({ params, session }) => {
  const { course, lecture, location } = findPublicLectureOrNotFound(params);
  const problemSessions = await findLectureProblemSessions({
    userId: session.superTokensUserId,
    courseId: pythonSessionCourseId(course.courseId),
    lectureId: lecture.id,
  });
  return (
    <PublicLecturePageOnClient
      location={location}
      problemSessions={problemSessions}
      problems={lecture.regularProblems.map(({ id, title }) => ({ id, title }))}
    />
  );
};

export default withAuthorizationOnServer(PublicLecturePage);
