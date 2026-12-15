import { notFound } from 'next/navigation';

import { type MyAuthorizedNextPageOrLayout, withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { CourseId } from '@/problems/problemData';

import { challengeFormatsFor } from '../challengeFormats';
import { ChallengePageOnClient } from './pageOnClient';

const ChallengePage: MyAuthorizedNextPageOrLayout<
  { courseId: CourseId; lectureId: string },
  { format?: string | string[] }
> = async ({ params, searchParams, session }) => {
  const initialFormat =
    searchParams.format === 'regular' || searchParams.format === 'fillInBlank' || searchParams.format === 'bugFix'
      ? searchParams.format
      : undefined;
  const formats = await challengeFormatsFor(params.courseId, params.lectureId, session);
  if (formats.length === 0 || (initialFormat && !formats.includes(initialFormat))) notFound();
  return (
    <ChallengePageOnClient
      formats={formats}
      key={`${params.courseId}:${params.lectureId}`}
      initialFormat={initialFormat}
    />
  );
};

export default withAuthorizationOnServer(ChallengePage);
