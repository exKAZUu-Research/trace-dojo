'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useIdleTimer } from 'react-idle-timer';
import { useImmer } from 'use-immer';

import { FillInBlankBody } from '@/components/problem/FillInBlankBody';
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
import type { EditingProblemLanguage } from '@/problems/fillInBlank/editingSource';
import type { FillInBlankVerdict } from '@/problems/fillInBlank/grade';
import { gradeInBrowser } from '@/problems/fillInBlank/gradeInBrowser';
import { type JavaDraftContext, javaDraftKey, removeJavaDraft } from '@/problems/fillInBlank/javaDraft';
import type { GeneratedProblemSnapshot } from '@/problems/generation/snapshot';
import type { ChallengeFormat } from '@/problems/generation/types';
import { useInstantiatedProblem } from '@/problems/useInstantiatedProblem';
import type { ProblemType } from '@/types';
import { isProblemSessionStale } from '@/utils/problemSessionError';

import type { ProblemSession } from '../../../db/schema';

interface Props {
  initialProblemSession: ProblemSession;
  /** The program the session's seed instantiates, which a tracing problem traces. */
  programTemplate: string;
  programmingLanguageId: BrowserReadyLanguage;
  header: Omit<React.ComponentProps<typeof ProblemPageHeader>, 'actions'>;
  stepModeTooltip: string;
  /** The fill-in-blank or bug-fix problem the session stores, which the learner edits instead of tracing. */
  generated?: GeneratedSessionProblem;
}

export interface GeneratedSessionProblem {
  format: ChallengeFormat;
  problemId: string;
  programmingLanguageId: EditingProblemLanguage;
  snapshot: GeneratedProblemSnapshot;
  draftContext: JavaDraftContext;
  lastSubmittedCode?: string;
}

/** A lecture problem, whose progress the problem session records on the server. */
// code-gauge-allow functionCognitiveComplexity -- Session updates and grading share the active session guard and elapsed-time tracker.
// code-gauge-allow functionNcss -- Session updates and grading share the active session guard and elapsed-time tracker.
export const ProblemSessionPage: React.FC<Props> = (props) => {
  const isAdmin = useAuthContextSelector((c) => c.isAdmin);
  const router = useRouter();

  const instantiation = useInstantiatedProblem(
    props.programmingLanguageId,
    props.generated
      ? undefined
      : { programTemplate: props.programTemplate, seed: props.initialProblemSession.problemVariablesSeed }
  );
  const problem = props.generated?.snapshot ?? (instantiation.status === 'ready' ? instantiation.problem : undefined);

  const [problemSession, setProblemSession] = useImmer(props.initialProblemSession);

  const lastActionTimeRef = useRef(0);
  const { isSessionStale, onSessionError, isCurrentSession } = useSessionStaleness();
  useMonitorUserActivity(props, lastActionTimeRef, onSessionError, isSessionStale, problem !== undefined);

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

  const createFillInBlankSubmissionMutation = backendTrpcReact.createFillInBlankSubmission.useMutation({
    onError: onSessionError,
  });
  const gradeCode = async (generated: GeneratedSessionProblem, code: string): Promise<FillInBlankVerdict> => {
    const newProblemSession = await updateProblemSessionMutation.mutateAsync({
      id: problemSession.id,
      incrementalElapsedMilliseconds: getIncrementalElapsedMilliseconds(lastActionTimeRef),
    });
    if (!isCurrentSession.current) return { status: 'ungradable', detail: 'The problem session changed.' };
    return await gradeInBrowser(
      generated.snapshot,
      code,
      async (status) => {
        if (!isCurrentSession.current) return;
        await createFillInBlankSubmissionMutation.mutateAsync({
          sessionId: problemSession.id,
          code,
          elapsedMilliseconds: newProblemSession.elapsedMilliseconds,
          problemId: generated.problemId,
          problemFormat: generated.format,
          isCorrect: status === 'correct',
        });
        removeJavaDraft(javaDraftKey(generated.draftContext), code);
      },
      generated.programmingLanguageId
    );
  };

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
        if (!isProblemSessionStale(error)) throw error;
      }
    },
    [problemSession.id, setProblemSession, updateProblemSessionMutation]
  );

  if (isSessionStale) {
    return (
      <ReloadNotice
        message="ページを再読み込みして、現在の学習期間の問題を開いてください。"
        title="この学習セッションは終了しました"
      />
    );
  }

  const { generated } = props;

  return (
    <VStack align="stretch" spacing={4}>
      <ProblemPageHeader
        {...props.header}
        actions={
          problem && 'traceItems' in problem ? (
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
      ) : generated ? (
        <FillInBlankBody
          key={`${problemSession.id}:${generated.snapshot.displayProgram}`}
          draftContext={generated.draftContext}
          gradeCode={(code) => gradeCode(generated, code)}
          lastSubmittedCode={generated.lastSubmittedCode}
          onCompletionClosed={() => {
            router.push(props.header.lectureHref);
          }}
          problem={{
            problemFormat: generated.format,
            displayProgram: generated.snapshot.displayProgram,
            finalBoard: generated.snapshot.finalBoard,
            finalTurtles: generated.snapshot.finalTurtles,
          }}
          programmingLanguageId={generated.programmingLanguageId}
        />
      ) : 'traceItems' in problem ? (
        <ProblemSessionBody
          createSubmissionUpdatingProblemSession={createSubmissionUpdatingProblemSession}
          lectureHref={props.header.lectureHref}
          problem={problem}
          programmingLanguageId={props.programmingLanguageId}
          problemSession={problemSession}
          updateProblemSession={updateProblemSession}
        />
      ) : undefined}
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

function useSessionStaleness(): {
  isSessionStale: boolean;
  onSessionError: (error: unknown) => void;
  isCurrentSession: React.RefObject<boolean>;
} {
  const isCurrentSession = useRef(false);
  useLayoutEffect(() => {
    isCurrentSession.current = true;
    return () => {
      isCurrentSession.current = false;
    };
  }, []);
  const [isSessionStale, setIsSessionStale] = useState(false);
  const onSessionError = (error: unknown): void => {
    if (isCurrentSession.current && isProblemSessionStale(error)) setIsSessionStale(true);
  };
  return { isSessionStale, onSessionError, isCurrentSession };
}

function useMonitorUserActivity(
  props: Props,
  lastActionTimeRef: React.RefObject<number>,
  onSessionError: (error: unknown) => void,
  isSessionStale: boolean,
  isProblemShown: boolean
): void {
  // The time a learner spends on a problem starts when it is shown, not while the browser prepares it.
  useLayoutEffect(() => {
    if (isProblemShown) lastActionTimeRef.current = Date.now();
  }, [isProblemShown, lastActionTimeRef]);
  const updateProblemSessionMutation = backendTrpcReact.updateProblemSession.useMutation({ onError: onSessionError });
  useIdleTimer({
    disabled: isSessionStale || !isProblemShown,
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
