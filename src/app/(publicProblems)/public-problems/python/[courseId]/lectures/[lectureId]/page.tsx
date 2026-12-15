import type { Metadata } from 'next';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';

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

const PublicLecturePage: MyAuthorizedNextPageOrLayout<PublicLectureParams> = ({ params }) => {
  const { course, lecture } = findPublicLectureOrNotFound(params);
  return (
    <PublicLecturePageOnClient
      courseId={course.courseId}
      courseName={course.name}
      lectureId={lecture.id}
      lectureIndex={lecture.index}
      problems={lecture.regularProblems.map(({ id, title }) => ({ id, title }))}
    />
  );
};

export default withAuthorizationOnServer(PublicLecturePage);
