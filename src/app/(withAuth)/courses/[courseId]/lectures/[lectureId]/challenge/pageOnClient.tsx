'use client';

import { useParams } from 'next/navigation';

import { ChallengePage } from '@/components/challenge/ChallengePage';
import type { ChallengeProblemFormat } from '@/components/challenge/ChallengeSelection';
import { generateInBrowser } from '@/problems/generation/generateInBrowser';
import type { CourseId, ProblemId } from '@/problems/problemData';

import { ProblemPageHeader } from '../problems/[problemId]/ProblemPageHeader';

// code-gauge-allow duplicateLines -- The Java and Python challenge pages pass the same props of the shared ChallengePage, each from its own lecture.
export const ChallengePageOnClient: React.FC<{ initialFormat?: ChallengeProblemFormat }> = ({ initialFormat }) => {
  const { courseId, lectureId } = useParams<{ courseId: CourseId; lectureId: string }>();
  const lectureHref = `/courses/${courseId}/lectures/${lectureId}`;
  return (
    <ChallengePage
      courseId={courseId}
      generate={generateInBrowser}
      initialFormat={initialFormat}
      lectureHref={lectureHref}
      lectureId={lectureId}
      programmingLanguageId="java"
      renderHeader={(problemId, actions) => (
        <ProblemPageHeader
          actions={actions}
          courseId={courseId}
          lectureId={lectureId}
          problemId={problemId as ProblemId}
        />
      )}
    />
  );
};
