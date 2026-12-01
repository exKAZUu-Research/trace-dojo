'use client';

import { notFound, useParams } from 'next/navigation';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useIdleTimer } from 'react-idle-timer';

import { MAX_ACTIVE_DURATION_MS_AFTER_LAST_EVENT, MIN_INTERVAL_MS_OF_ACTIVE_EVENTS } from '@/constants';
import { useAuthContextSelector } from '@/contexts/AuthContext';
import { backendTrpcReact } from '@/infrastructures/trpcBackend/client';
import { Button, HStack, Tooltip, VStack } from '@/infrastructures/useClient/chakra';
import type { CourseId, ProblemId } from '@/problems/problemData';
import { useInstantiatedProblem } from '@/problems/useInstantiatedProblem';
import { isTraceProblemType } from '@/types';
import { isProblemSessionExpired } from '@/utils/problemSessionError';

import type { ProblemSession } from '../../../../../../../../../db/schema';
import { ProblemPageHeader } from './ProblemPageHeader';
import { ProblemPreparation } from './ProblemPreparation';
import { ProblemBody } from './ProblmBody';
import { ReloadNotice } from './ReloadNotice';

interface Props {
  initialProblemSession: ProblemSession;
  userId: string;
  /** The program the session's seed instantiates. */
  programTemplate: string;
}

export const ProblemPageOnClient: React.FC<Props> = (props) => {
  const params = useParams<{ courseId: CourseId; lectureId: string; problemId: ProblemId }>();
  return (
    <ProblemSessionPage
      key={JSON.stringify([
        props.userId,
        params.courseId,
        params.lectureId,
        params.problemId,
        props.initialProblemSession.id,
      ])}
      {...props}
    />
  );
};

const ProblemSessionPage: React.FC<Props> = (props) => {
  const isAdmin = useAuthContextSelector((c) => c.isAdmin);

  const params = useParams<{ courseId: CourseId; lectureId: string; problemId: ProblemId }>();
  const instantiation = useInstantiatedProblem({
    programTemplate: props.programTemplate,
    seed: props.initialProblemSession.problemVariablesSeed,
  });
  const problem = instantiation.status === 'ready' ? instantiation.problem : undefined;

  const [problemSession, setProblemSession] = useState(props.initialProblemSession);

  const lastActionTimeRef = useRef(0);
  const { isSessionExpired, onSessionError } = useSessionExpiry();
  useMonitorUserActivity(props, lastActionTimeRef, onSessionError, isSessionExpired, problem !== undefined);

  const updateProblemSessionMutation = backendTrpcReact.updateProblemSession.useMutation({ onError: onSessionError });
  const createProblemSubmissionMutation = backendTrpcReact.createProblemSubmission.useMutation({
    onError: onSessionError,
  });

  const createSubmissionUpdatingProblemSession = useCallback(
    async (isCorrect: boolean, isCompleted: boolean): Promise<void> => {
      await createProblemSubmissionMutation.mutateAsync({
        sessionId: problemSession.id,
        problemType: problemSession.problemType,
        traceItemIndex: problemSession.traceItemIndex,
        incrementalElapsedMilliseconds: getIncrementalElapsedMilliseconds(lastActionTimeRef),
        isCorrect,
        isCompleted,
      });
    },
    [problemSession, createProblemSubmissionMutation, lastActionTimeRef]
  );

  const updateProblemSession = useCallback(
    async (newProblemType: string, newTraceItemIndex: number): Promise<void> => {
      try {
        const newProblemSession = await updateProblemSessionMutation.mutateAsync({
          id: problemSession.id,
          problemType: newProblemType,
          traceItemIndex: newTraceItemIndex,
        });
        setProblemSession(newProblemSession);
      } catch (error) {
        if (!isProblemSessionExpired(error)) throw error;
      }
    },
    [problemSession.id, updateProblemSessionMutation]
  );

  if (!isTraceProblemType(problemSession.problemType)) notFound();

  if (isSessionExpired) {
    return (
      <ReloadNotice
        message="ページを再読み込みして、現在の学習期間の問題を開いてください。"
        title="学習セッションの有効期限が切れました"
      />
    );
  }

  return (
    <VStack align="stretch" spacing={4}>
      <ProblemPageHeader
        courseId={params.courseId}
        lectureId={params.lectureId}
        problemId={params.problemId}
        actions={
          problem ? (
            <StepModeActions
              isAdmin={isAdmin}
              problemSession={problemSession}
              traceItemCount={problem.traceItems.length}
              updateProblemSession={updateProblemSession}
            />
          ) : undefined
        }
      />

      {!problem ? (
        <ProblemPreparation failed={instantiation.status === 'failed'} />
      ) : (
        <ProblemBody
          createSubmissionUpdatingProblemSession={createSubmissionUpdatingProblemSession}
          problem={problem}
          problemSession={problemSession}
          updateProblemSession={updateProblemSession}
        />
      )}
    </VStack>
  );
};

const StepModeActions: React.FC<{
  isAdmin: boolean;
  problemSession: ProblemSession;
  traceItemCount: number;
  updateProblemSession: (problemType: string, traceItemIndex: number) => Promise<void>;
}> = ({ isAdmin, problemSession, traceItemCount, updateProblemSession }) => {
  const isExecutionResult = problemSession.problemType === 'executionResult';
  return (
    <HStack spacing={2}>
      <Tooltip label={isExecutionResult ? '減点になりますが、確実に問題を解けます。' : undefined}>
        <Button
          colorScheme="blue"
          variant="outline"
          onClick={() => {
            void updateProblemSession('step', 1);
          }}
        >
          {isExecutionResult ? '諦めてステップ実行モードに移る' : 'ステップ実行モードで最初からやり直す'}
        </Button>
      </Tooltip>
      {isAdmin && (
        <Button
          colorScheme="blue"
          variant="outline"
          onClick={() => updateProblemSession('step', Math.min(problemSession.traceItemIndex + 1, traceItemCount))}
        >
          次のステップに進む（管理者のみ）
        </Button>
      )}
    </HStack>
  );
};

function useSessionExpiry(): { isSessionExpired: boolean; onSessionError: (error: unknown) => void } {
  const isCurrentSession = useRef(false);
  useLayoutEffect(() => {
    isCurrentSession.current = true;
    return () => {
      isCurrentSession.current = false;
    };
  }, []);
  const [isSessionExpired, setIsSessionExpired] = useState(false);
  const onSessionError = (error: unknown): void => {
    if (isCurrentSession.current && isProblemSessionExpired(error)) setIsSessionExpired(true);
  };
  return { isSessionExpired, onSessionError };
}

function useMonitorUserActivity(
  props: Props,
  lastActionTimeRef: React.RefObject<number>,
  onSessionError: (error: unknown) => void,
  isSessionExpired: boolean,
  isProblemShown: boolean
): void {
  // The time a learner spends on a problem starts when it is shown, not while the browser prepares it.
  useLayoutEffect(() => {
    if (isProblemShown) lastActionTimeRef.current = Date.now();
  }, [isProblemShown, lastActionTimeRef]);
  const updateProblemSessionMutation = backendTrpcReact.updateProblemSession.useMutation({ onError: onSessionError });
  useIdleTimer({
    disabled: isSessionExpired || !isProblemShown,
    onAction() {
      updateProblemSessionMutation.mutate({
        id: props.initialProblemSession.id,
        incrementalElapsedMilliseconds: getIncrementalElapsedMilliseconds(lastActionTimeRef),
      });
    },
    throttle: MIN_INTERVAL_MS_OF_ACTIVE_EVENTS,
  });
}

function getIncrementalElapsedMilliseconds(lastActionTimeRef: React.RefObject<number>): number {
  const nowTime = Date.now();
  const incrementalElapsedMilliseconds = Math.min(
    nowTime - (lastActionTimeRef.current || nowTime),
    MAX_ACTIVE_DURATION_MS_AFTER_LAST_EVENT
  );
  lastActionTimeRef.current = nowTime;
  return incrementalElapsedMilliseconds;
}
