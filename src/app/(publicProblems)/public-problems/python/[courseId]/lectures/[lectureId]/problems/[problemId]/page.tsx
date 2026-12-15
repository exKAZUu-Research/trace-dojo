import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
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

const PublicProblemPage: MyAuthorizedNextPageOrLayout<Params> = ({ params }) => {
  const { course, lectureIndex, problem } = findProblem(params);
  return (
    <PublicProblemPageOnClient
      key={problem.id}
      courseId={course.courseId}
      courseName={course.name}
      lectureId={params.lectureId}
      lectureIndex={lectureIndex}
      problemId={problem.id}
      programTemplate={problem.programTemplate}
      title={problem.title}
    />
  );
};

function findProblem(params: Params): {
  course: { courseId: string; name: string };
  lectureIndex: number;
  problem: PublicProblem;
} {
  const { course, lecture } = findPublicLectureOrNotFound(params);
  const problem = lecture.regularProblems.find(({ id }) => id === params.problemId) ?? notFound();
  return { course, lectureIndex: lecture.index, problem };
}

export default withAuthorizationOnServer(PublicProblemPage);
