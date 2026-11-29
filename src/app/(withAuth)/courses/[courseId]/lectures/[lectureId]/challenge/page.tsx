import { notFound } from 'next/navigation';

import { type MyAuthorizedNextPageOrLayout, withAuthorizationOnServer } from '@/app/utils/withAuth';
import { isManifestCourse } from '@/problems/courses/mainEntries';
import { type CourseId, courseIdToLectureIds } from '@/problems/problemData';

import { availableFormats } from '../exerciseFormats';
import { ChallengePageOnClient } from './pageOnClient';

const ChallengePage: MyAuthorizedNextPageOrLayout<
  { courseId: CourseId; lectureId: string },
  { format?: string | string[] }
> = ({ params, searchParams }) => {
  if (!(params.courseId in courseIdToLectureIds) || !courseIdToLectureIds[params.courseId]?.includes(params.lectureId))
    notFound();
  const initialFormat =
    searchParams.format === 'regular' || searchParams.format === 'fillInBlank' || searchParams.format === 'bugFix'
      ? searchParams.format
      : undefined;
  const formats = isManifestCourse(params.courseId)
    ? availableFormats(params.courseId, params.lectureId, 'challenge')
    : undefined;
  if (
    formats &&
    (formats.length === 0 ||
      (searchParams.format !== undefined && (!initialFormat || !formats.includes(initialFormat))))
  )
    notFound();
  return (
    <ChallengePageOnClient
      formats={formats}
      key={`${params.courseId}:${params.lectureId}`}
      initialFormat={initialFormat}
    />
  );
};

export default withAuthorizationOnServer(ChallengePage);
