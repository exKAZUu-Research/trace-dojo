import { notFound, redirect } from 'next/navigation';

import { type MyAuthorizedNextPageOrLayout, withAuthorizationOnServer } from '@/app/utils/withAuth';
import { type CourseId, getLecture } from '@/problems/problemData';

import { ChallengePageOnClient } from '../challenge/pageOnClient';
import { availableFormats } from '../exerciseFormats';
import { PracticePageOnClient } from './pageOnClient';

const PracticePage: MyAuthorizedNextPageOrLayout<
  { courseId: CourseId; lectureId: string },
  { format?: string | string[] }
> = ({ params, searchParams }) => {
  const { courseId, lectureId } = params;
  const { format } = searchParams;
  if (!getLecture(courseId, lectureId)) notFound();
  if (format !== undefined && format !== 'regular' && format !== 'fillInBlank' && format !== 'bugFix') notFound();
  const formats = availableFormats(courseId, lectureId, 'practice');
  const lecturePath = `/courses/${courseId}/lectures/${lectureId}`;
  if (formats.length === 0) redirect(lecturePath);
  if (format && !formats.includes(format)) redirect(`${lecturePath}/practice`);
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
