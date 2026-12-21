import { type MyAuthorizedNextPageOrLayout, withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { CourseId } from '@/problems/problemData';

import { resolveExerciseRoute } from '../resolveExerciseRoute';
import { PracticePageOnClient } from './pageOnClient';

const PracticePage: MyAuthorizedNextPageOrLayout<
  { courseId: CourseId; lectureId: string },
  { format?: string | string[] }
> = (props) => (
  <PracticePageOnClient
    key={`${props.params.courseId}:${props.params.lectureId}`}
    {...resolveExerciseRoute('practice', props)}
  />
);

export default withAuthorizationOnServer(PracticePage);
