import { type MyAuthorizedNextPageOrLayout, withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { CourseId } from '@/problems/problemData';

import { resolveExerciseRoute } from '../resolveExerciseRoute';
import { ChallengePageOnClient } from './pageOnClient';

const ChallengePage: MyAuthorizedNextPageOrLayout<
  { courseId: CourseId; lectureId: string },
  { format?: string | string[] }
> = (props) => (
  <ChallengePageOnClient
    key={`${props.params.courseId}:${props.params.lectureId}`}
    {...resolveExerciseRoute('challenge', props)}
  />
);

export default withAuthorizationOnServer(ChallengePage);
