'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { ProblemPageHeader } from '@/components/problem/ProblemPageHeader';
import { ProblemPreparation } from '@/components/problem/ProblemPreparation';
import { RegularProblemBody } from '@/components/problem/RegularProblemBody';
import { StepModeButton } from '@/components/problem/StepModeButton';
import { VStack } from '@/infrastructures/useClient/chakra';
import { publicCoursePath, publicLecturePath } from '@/problems/publicProblemPaths';
import {
  moveAttemptToStep,
  openAttempt,
  type PublicProblemAttempt,
  recordAttemptSubmission,
  usePublicProgress,
} from '@/problems/publicProgress';
import { useInstantiatedProblem } from '@/problems/useInstantiatedProblem';

interface Props {
  courseId: string;
  courseName: string;
  lectureId: string;
  lectureIndex: number;
  problemId: string;
  title: string;
  programTemplate: string;
}

export const PublicProblemPageOnClient: React.FC<Props> = (props) => {
  const [attemptIndex, setAttemptIndex] = useState<number>();
  const attempt = usePublicProgress().problems[props.problemId]?.[attemptIndex ?? -1];
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the attempt lives in localStorage, which the server cannot read
    setAttemptIndex(openAttempt(props.problemId));
  }, [props.problemId]);

  const lecturePath = publicLecturePath(props.courseId, props.lectureId);
  const renderHeader = (actions?: React.ReactNode): React.ReactNode => (
    <ProblemPageHeader
      actions={actions}
      courseHref={publicCoursePath(props.courseId)}
      courseName={props.courseName}
      lectureHref={lecturePath}
      lectureIndex={props.lectureIndex}
      title={props.title}
    />
  );
  if (attemptIndex === undefined || !attempt)
    return (
      <VStack align="stretch" spacing={4}>
        {renderHeader()}
        <ProblemPreparation failed={false} />
      </VStack>
    );
  return (
    <AttemptBody
      key={attemptIndex}
      attempt={attempt}
      attemptIndex={attemptIndex}
      lecturePath={lecturePath}
      problemId={props.problemId}
      programTemplate={props.programTemplate}
      renderHeader={renderHeader}
    />
  );
};

interface AttemptBodyProps {
  attempt: PublicProblemAttempt;
  attemptIndex: number;
  lecturePath: string;
  problemId: string;
  programTemplate: string;
  renderHeader: (actions?: React.ReactNode) => React.ReactNode;
}

const AttemptBody: React.FC<AttemptBodyProps> = ({ attempt, attemptIndex, lecturePath, renderHeader, ...props }) => {
  const router = useRouter();
  const instantiation = useInstantiatedProblem('python', {
    programTemplate: props.programTemplate,
    seed: attempt.seed,
  });
  const moveToStep = (traceItemIndex: number): void => {
    moveAttemptToStep(props.problemId, attemptIndex, traceItemIndex);
  };

  return (
    <VStack align="stretch" spacing={4}>
      {renderHeader(
        instantiation.status === 'ready' ? (
          <StepModeButton
            problemType={attempt.problemType}
            tooltip="1行ずつ、確実に問題を解けます。"
            onClick={() => {
              moveToStep(1);
            }}
          />
        ) : undefined
      )}

      {instantiation.status === 'ready' ? (
        <RegularProblemBody
          countIncorrectSubmissions={() => attempt.incorrectCount}
          isCompleted={Boolean(attempt.completedAt)}
          moveToStep={moveToStep}
          problem={instantiation.problem}
          problemType={attempt.problemType}
          programmingLanguageId="python"
          recordSubmission={(isCorrect, isCompleted) => {
            recordAttemptSubmission(props.problemId, attemptIndex, isCorrect, isCompleted);
          }}
          traceItemIndex={attempt.traceItemIndex}
          onCompletionClosed={() => {
            router.push(lecturePath);
          }}
        />
      ) : (
        <ProblemPreparation failed={instantiation.status === 'failed'} />
      )}
    </VStack>
  );
};
