import { notFound } from 'next/navigation';

import { type MyAuthorizedNextPageOrLayout, withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { CourseId } from '@/problems/problemData';

import { ChallengePageOnClient } from '../challenge/pageOnClient';
import { availableFormats } from '../exerciseFormats';
import { PracticePageOnClient } from './pageOnClient';

const PracticePage: MyAuthorizedNextPageOrLayout<
  { courseId: CourseId; lectureId: string },
  { format?: string | string[] }
> = ({ params, searchParams }) => {
  const formats = availableFormats(params.courseId, params.lectureId, 'practice');
  if (formats.length === 0) notFound();
  const format = formats.find((item) => item === searchParams.format);
  if (searchParams.format !== undefined && !format) notFound();
  if (formats.length === 1 && formats[0] === 'regular')
    return <PracticePageOnClient key={`${params.courseId}:${params.lectureId}`} />;
  return (
    <ChallengePageOnClient
      mode="practice"
      formats={formats}
      initialFormat={format ?? (formats.length === 1 ? formats[0] : undefined)}
    />
  );
};

export default withAuthorizationOnServer(PracticePage);
