import type { Metadata } from 'next';

import type { ChallengeProblemFormat } from '@/components/challenge/ChallengeSelection';

import { findPublicLectureOrNotFound, type PublicLectureParams, publicLectureParams } from '../../../../lectureParams';
import { PublicChallengePageOnClient } from './pageOnClient';

interface Props {
  params: Promise<PublicLectureParams>;
  searchParams: Promise<{ format?: string | string[] }>;
}

const FORMATS: readonly ChallengeProblemFormat[] = ['regular', 'fillInBlank', 'bugFix'];

export const dynamicParams = false;

export function generateStaticParams(): PublicLectureParams[] {
  return publicLectureParams();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { course, lecture } = findPublicLectureOrNotFound(await params);
  return { title: `${course.name} 第${lecture.index + 1}回 チャレンジモード` };
}

const PublicChallengePage = async ({ params, searchParams }: Props): Promise<React.ReactNode> => {
  const { course, lecture } = findPublicLectureOrNotFound(await params);
  const { format } = await searchParams;
  return (
    <PublicChallengePageOnClient
      key={`${course.courseId}:${lecture.id}`}
      courseId={course.courseId}
      courseName={course.name}
      format={FORMATS.find((candidate) => candidate === format)}
      lectureId={lecture.id}
      lectureIndex={lecture.index}
      problems={lecture.challengeProblems}
    />
  );
};

export default PublicChallengePage;
