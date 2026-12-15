'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import type { ChallengeProblemFormat } from '@/components/challenge/ChallengeSelection';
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

import { EditingChallenge } from './EditingChallenge';

const FORMAT_NAMES: Record<ChallengeProblemFormat, string> = {
  regular: '通常問題',
  fillInBlank: '穴埋め問題',
  bugFix: 'バグ修正',
};

interface Props {
  courseId: string;
  courseName: string;
  lectureId: string;
  lectureIndex: number;
  /** The format the learner chose, which the page's `format` query parameter carries. */
  format?: ChallengeProblemFormat;
  problems: PublicProblem[];
}

export const PublicChallengePageOnClient: React.FC<Props> = ({
  courseId,
  courseName,
  lectureId,
  lectureIndex,
  format,
  problems,
}) => {
  const router = useRouter();
  const [unavailableFormat, setUnavailableFormat] = useState<ChallengeProblemFormat>();
  const lecturePath = publicLecturePath(courseId, lectureId);
  const lectureKey = `${courseId}/${lectureId}`;
  const renderHeader = (problemId: string, actions?: React.ReactNode): React.ReactNode => (
    <ProblemPageHeader
      actions={actions}
      courseHref={publicCoursePath(courseId)}
      courseName={courseName}
      lectureHref={lecturePath}
      lectureIndex={lectureIndex}
      title={findProblem(problems, problemId).title}
    />
  );

  return (
    <VStack align="stretch" spacing={5}>
      <ChallengeSelectionModal
        isOpen={!format || unavailableFormat !== undefined}
        isPending={false}
        message={
          unavailableFormat && `${FORMAT_NAMES[unavailableFormat]}は現在出題できません。別の形式を選んでください。`
        }
        messageRole="status"
        onClose={() => router.push(lecturePath)}
        onSelect={(selected) => {
          setUnavailableFormat(undefined);
          router.push(`${lecturePath}/challenge?format=${selected}`);
        }}
      />
      {format === 'regular' && (
        <RegularChallenge
          lectureKey={lectureKey}
          lecturePath={lecturePath}
          problems={problems}
          renderHeader={renderHeader}
        />
      )}
      {(format === 'fillInBlank' || format === 'bugFix') && unavailableFormat === undefined && (
        <EditingChallenge
          key={format}
          challengeKey={`${lectureKey}/${format}`}
          courseId={courseId}
          format={format}
          lectureId={lectureId}
          lecturePath={lecturePath}
          problems={problems}
          renderHeader={renderHeader}
          onUnavailable={() => setUnavailableFormat(format)}
        />
      )}
    </VStack>
  );
};

interface RegularChallengeProps {
  lectureKey: string;
  lecturePath: string;
  problems: PublicProblem[];
  renderHeader: (problemId: string, actions?: React.ReactNode) => React.ReactNode;
}

const RegularChallenge: React.FC<RegularChallengeProps> = ({ lectureKey, lecturePath, problems, renderHeader }) => {
  const router = useRouter();
  const [display, setDisplay] = useState<RegularExerciseDisplay>();
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the challenge lives in localStorage, which the server cannot read
    setDisplay(
      toDisplay(
        problems,
        startChallenge(
          lectureKey,
          problems.map(({ id }) => id)
        )
      )
    );
  }, [lectureKey, problems]);

  if (!display)
    return (
      <Center py={10}>
        <Spinner label="問題を準備しています" />
      </Center>
    );
  return (
    <RegularExerciseBody
      key={display.sessionId}
      display={display}
      programmingLanguageId="python"
      back={(sessionId) => {
        endChallenge(lectureKey, sessionId);
        router.push(lecturePath);
      }}
      renderHeader={renderHeader}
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
