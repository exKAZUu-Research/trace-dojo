'use client';

import { ChallengePage } from '@/components/challenge/ChallengePage';
import type { ChallengeProblemFormat } from '@/components/challenge/ChallengeSelection';
import { ProblemPageHeader } from '@/components/problem/ProblemPageHeader';
import { generatePythonInBrowser } from '@/problems/generation/languages/python/generateInBrowser';
import {
  type PublicLectureLocation,
  publicLecturePath,
  publicProblemHeader,
  pythonSessionCourseId,
} from '@/problems/publicProblemPaths';

interface Props {
  location: PublicLectureLocation;
  /** The format the learner chose, which the page's `format` query parameter carries. */
  format?: ChallengeProblemFormat;
  problemIdToTitle: Record<string, string>;
}

export const PublicChallengePageOnClient: React.FC<Props> = ({ location, format, problemIdToTitle }) => {
  const lectureHref = publicLecturePath(location.courseId, location.lectureId);
  return (
    <ChallengePage
      courseId={pythonSessionCourseId(location.courseId)}
      generate={generatePythonInBrowser}
      initialFormat={format}
      lectureHref={lectureHref}
      lectureId={location.lectureId}
      programmingLanguageId="python"
      renderHeader={(problemId, actions) => (
        <ProblemPageHeader actions={actions} {...publicProblemHeader(location, problemIdToTitle[problemId] ?? '')} />
      )}
    />
  );
};
