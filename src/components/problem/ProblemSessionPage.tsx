'use client';

import { notFound } from 'next/navigation';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useIdleTimer } from 'react-idle-timer';

import { ProblemPageHeader } from '@/components/problem/ProblemPageHeader';
import { ProblemPreparation } from '@/components/problem/ProblemPreparation';
import { ProblemSessionBody } from '@/components/problem/ProblemSessionBody';
import { ReloadNotice } from '@/components/problem/ReloadNotice';
import { StepModeButton } from '@/components/problem/StepModeButton';
import { MAX_ACTIVE_DURATION_MS_AFTER_LAST_EVENT, MIN_INTERVAL_MS_OF_ACTIVE_EVENTS } from '@/constants';
import { useAuthContextSelector } from '@/contexts/AuthContext';
import { backendTrpcReact } from '@/infrastructures/trpcBackend/client';
import { Button, HStack, VStack } from '@/infrastructures/useClient/chakra';
import type { BrowserReadyLanguage } from '@/interpreter/browserReadyInterpreters';
import { useInstantiatedProblem } from '@/problems/useInstantiatedProblem';
import { isTraceProblemType, type ProblemType } from '@/types';
import { isProblemSessionExpired } from '@/utils/problemSessionError';

import type { ProblemSession } from '../../../db/schema';

interface Props {
  initialProblemSession: ProblemSession;
  /** The program the session's seed instantiates. */
  programTemplate: string;
  programmingLanguageId: BrowserReadyLanguage;
  header: Omit<React.ComponentProps<typeof ProblemPageHeader>, 'actions'>;
  stepModeTooltip: string;
}

/** A lecture problem, whose progress the problem session records on the server. */
export const ProblemSessionPage: React.FC<Props> = (props) => {
  const isAdmin = useAuthContextSelector((c) => c.isAdmin);

  const instantiation = useInstantiatedProblem(props.programmingLanguageId, {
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
        {...props.header}
        actions={
          problem ? (
            <StepModeActions
              isAdmin={isAdmin}
              problemSession={problemSession}
              stepModeTooltip={props.stepModeTooltip}
              traceItemCount={problem.traceItems.length}
              updateProblemSession={updateProblemSession}
            />
          ) : undefined
        }
      />

      {!problem ? (
        <ProblemPreparation failed={instantiation.status === 'failed'} />
      ) : (
        <ProblemSessionBody
          createSubmissionUpdatingProblemSession={createSubmissionUpdatingProblemSession}
          lectureHref={props.header.lectureHref}
          problem={problem}
          programmingLanguageId={props.programmingLanguageId}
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
  stepModeTooltip: string;
  traceItemCount: number;
  updateProblemSession: (problemType: string, traceItemIndex: number) => Promise<void>;
}> = ({ isAdmin, problemSession, stepModeTooltip, traceItemCount, updateProblemSession }) => {
  return (
    <HStack spacing={2}>
      <StepModeButton
        problemType={problemSession.problemType as ProblemType}
        tooltip={stepModeTooltip}
        onClick={() => {
          void updateProblemSession('step', 1);
        }}
      />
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
