'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { ChallengeSelectionModal } from '@/components/challenge/ChallengeSelectionModal';
import { ProblemPageHeader } from '@/components/problem/ProblemPageHeader';
import { RegularExerciseBody } from '@/components/problem/RegularExerciseBody';
import { Center, Spinner, VStack } from '@/infrastructures/useClient/chakra';
import { publicCoursePath, publicLecturePath } from '@/problems/publicProblemPaths';
import type { PublicProblem } from '@/problems/publicProblems';
import {
  endChallenge,
  nextChallenge,
  startChallenge,
  submitChallenge,
  switchChallengeToStep,
} from '@/problems/publicProgress';
import type { RegularExerciseDisplay, RegularExerciseState } from '@/problems/regular/exerciseProblem';

interface Props {
  courseId: string;
  courseName: string;
  lectureId: string;
  lectureIndex: number;
  /** Whether the learner has chosen the format, which is always the regular one for Python. */
  isFormatChosen: boolean;
  problems: PublicProblem[];
}

export const PublicChallengePageOnClient: React.FC<Props> = ({
  courseId,
  courseName,
  lectureId,
  lectureIndex,
  isFormatChosen,
  problems,
}) => {
  const router = useRouter();
  const [display, setDisplay] = useState<RegularExerciseDisplay>();
  const lecturePath = publicLecturePath(courseId, lectureId);
  const lectureKey = `${courseId}/${lectureId}`;

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the challenge lives in localStorage, which the server cannot read
    if (isFormatChosen)
      setDisplay(
        toDisplay(
          problems,
          startChallenge(
            lectureKey,
            problems.map(({ id }) => id)
          )
        )
      );
  }, [isFormatChosen, lectureKey, problems]);

  return (
    <VStack align="stretch" spacing={5}>
      <ChallengeSelectionModal
        formats={['regular']}
        isOpen={!isFormatChosen}
        isPending={false}
        onClose={() => router.push(lecturePath)}
        onSelect={() => router.push(`${lecturePath}/challenge?format=regular`)}
      />
      {isFormatChosen && !display && (
        <Center py={10}>
          <Spinner label="問題を準備しています" />
        </Center>
      )}
      {isFormatChosen && display && (
        <RegularExerciseBody
          key={display.sessionId}
          display={display}
          programmingLanguageId="python"
          back={(sessionId) => {
            endChallenge(lectureKey, sessionId);
            router.push(lecturePath);
          }}
          renderHeader={(problemId, actions) => (
            <ProblemPageHeader
              actions={actions}
              courseHref={publicCoursePath(courseId)}
              courseName={courseName}
              lectureHref={lecturePath}
              lectureIndex={lectureIndex}
              title={findProblem(problems, problemId).title}
            />
          )}
          transport={{
            submit: async (input) => submitChallenge(lectureKey, input),
            switchToStep: async ({ sessionId }) => switchChallengeToStep(lectureKey, sessionId),
            next: async ({ sessionId }) =>
              toDisplay(
                problems,
                nextChallenge(
                  lectureKey,
                  sessionId,
                  problems.map(({ id }) => id)
                )
              ),
          }}
        />
      )}
    </VStack>
  );
};

const toDisplay = (problems: PublicProblem[], state: RegularExerciseState): RegularExerciseDisplay => ({
  ...state,
  programTemplate: findProblem(problems, state.problemId).programTemplate,
});

const findProblem = (problems: PublicProblem[], problemId: string): PublicProblem => {
  const problem = problems.find(({ id }) => id === problemId);
  if (!problem) throw new Error(`${problemId} is not a challenge of this lecture`);
  return problem;
};
