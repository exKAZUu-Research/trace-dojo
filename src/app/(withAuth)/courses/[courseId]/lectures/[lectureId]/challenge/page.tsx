import { notFound } from 'next/navigation';

import { type MyAuthorizedNextPageOrLayout, withAuthorizationOnServer } from '@/app/utils/withAuth';
import { type CourseId, getLecture } from '@/problems/problemData';

import { ChallengePageOnClient } from './pageOnClient';

const ChallengePage: MyAuthorizedNextPageOrLayout<
  { courseId: CourseId; lectureId: string },
  { format?: string | string[] }
> = ({ params, searchParams }) => {
  if (!getLecture(params.courseId, params.lectureId)) notFound();
  const initialFormat =
    searchParams.format === 'regular' || searchParams.format === 'fillInBlank' || searchParams.format === 'bugFix'
      ? searchParams.format
      : undefined;
  return <ChallengePageOnClient key={`${params.courseId}:${params.lectureId}`} initialFormat={initialFormat} />;
};

export default withAuthorizationOnServer(ChallengePage);
