import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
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

const PublicCoursePage: MyAuthorizedNextPageOrLayout<{ courseId: string }> = ({ params }) => {
  const course = findCourse(params.courseId);
  return (
    <PublicCoursePageOnClient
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
