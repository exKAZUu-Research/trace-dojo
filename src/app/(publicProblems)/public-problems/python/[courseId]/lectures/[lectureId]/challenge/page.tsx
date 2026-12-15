import type { Metadata } from 'next';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import type { ChallengeProblemFormat } from '@/components/challenge/ChallengeSelection';

import { findPublicLectureOrNotFound, type PublicLectureParams, publicLectureParams } from '../../../../lectureParams';
import { PublicChallengePageOnClient } from './pageOnClient';

interface Props {
  params: Promise<PublicLectureParams>;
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

const PublicChallengePage: MyAuthorizedNextPageOrLayout<PublicLectureParams, { format?: string | string[] }> = ({
  params,
  searchParams,
}) => {
  const { course, lecture } = findPublicLectureOrNotFound(params);
  return (
    <PublicChallengePageOnClient
      key={`${course.courseId}:${lecture.id}`}
      courseId={course.courseId}
      courseName={course.name}
      format={FORMATS.find((candidate) => candidate === searchParams.format)}
      lectureId={lecture.id}
      lectureIndex={lecture.index}
      problems={lecture.challengeProblems}
    />
  );
};

export default withAuthorizationOnServer(PublicChallengePage);
