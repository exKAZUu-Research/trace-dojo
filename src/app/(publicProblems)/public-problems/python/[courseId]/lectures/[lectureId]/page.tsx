import type { Metadata } from 'next';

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

const PublicLecturePage = async ({ params }: Props): Promise<React.ReactNode> => {
  const { course, lecture } = findPublicLectureOrNotFound(await params);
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

export default PublicLecturePage;
