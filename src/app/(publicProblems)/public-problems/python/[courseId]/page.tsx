import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { findCourseProblemSessions } from '@/app/utils/problemSessions';
import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { pythonSessionCourseId } from '@/problems/publicProblemPaths';
import { type PublicCourse, publicCourses } from '@/problems/publicProblems';

import { PublicCoursePageOnClient } from './pageOnClient';

interface Props {
  params: Promise<{ courseId: string }>;
}

export const dynamicParams = false;

export function generateStaticParams(): { courseId: string }[] {
  return publicCourses.map(({ courseId }) => ({ courseId }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { courseId } = await params;
  return { title: findCourse(courseId).name };
}

const PublicCoursePage: MyAuthorizedNextPageOrLayout<{ courseId: string }> = async ({ params, session }) => {
  const course = findCourse(params.courseId);
  const problemSessions = await findCourseProblemSessions({
    userId: session.superTokensUserId,
    courseId: pythonSessionCourseId(course.courseId),
  });
  return (
    <PublicCoursePageOnClient
      completedProblemIds={[...new Set(problemSessions.filter((s) => s.completedAt).map((s) => s.problemId))]}
      courseId={course.courseId}
      lectures={course.lectures.map(({ id, regularProblems }) => ({
        id,
        problemIds: regularProblems.map((problem) => problem.id),
      }))}
      name={course.name}
    />
  );
};

function findCourse(courseId: string): PublicCourse {
  return publicCourses.find((course) => course.courseId === courseId) ?? notFound();
}

export default withAuthorizationOnServer(PublicCoursePage);
