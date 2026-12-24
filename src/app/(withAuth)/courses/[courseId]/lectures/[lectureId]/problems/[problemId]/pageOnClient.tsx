'use client';

import { notFound, useParams } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useIdleTimer } from 'react-idle-timer';
import { useImmer } from 'use-immer';

import { MAX_ACTIVE_DURATION_MS_AFTER_LAST_EVENT, MIN_INTERVAL_MS_OF_ACTIVE_EVENTS } from '@/constants';
import { useAuthContextSelector } from '@/contexts/AuthContext';
import { backendTrpcReact } from '@/infrastructures/trpcBackend/client';
import { Button, HStack, Tooltip, VStack } from '@/infrastructures/useClient/chakra';
import type { MainEntry } from '@/problems/courses/resolveCourses';
import type { FillInBlankVerdict } from '@/problems/fillInBlank/grade';
import { gradeInBrowser } from '@/problems/fillInBlank/gradeInBrowser';
import { type JavaDraftContext, javaDraftKey, removeJavaDraft } from '@/problems/fillInBlank/javaDraft';
import { generateMainInBrowser } from '@/problems/generation/generateInBrowser';
import { generatedProblemSchema, type GeneratedProblemSnapshot } from '@/problems/generation/snapshot';
import type { ChallengeTarget } from '@/problems/generation/types';
import type { CourseId, ProblemId } from '@/problems/problemData';
import { useInstantiatedProblem } from '@/problems/useInstantiatedProblem';
import { isTraceProblemType } from '@/types';
import { isProblemSessionStale } from '@/utils/problemSessionError';

import type { ProblemSession } from '../../../../../../../../../db/schema';
import { FillInBlankBody } from './FillInBlankBody';
import { ProblemPageHeader } from './ProblemPageHeader';
import { ProblemPreparation } from './ProblemPreparation';
import { ProblemBody, type SubmissionOutcome } from './ProblmBody';
import { ReloadNotice } from './ReloadNotice';

interface Props {
  initialProblemSession: ProblemSession;
  userId: string;
  lastSubmittedCode?: string;
  mainEntry: MainEntry;
}

interface GeneratedProps extends Props {
  format: 'fillInBlank' | 'bugFix';
}

interface PreparedProps extends Props {
  readyProblem?: GeneratedProblemSnapshot;
}

export const ProblemPageOnClient: React.FC<Props> = (props) => {
  const params = useParams<{ courseId: CourseId; lectureId: string; problemId: ProblemId }>();
  const key = JSON.stringify([
    props.userId,
    params.courseId,
    params.lectureId,
    params.problemId,
    props.initialProblemSession.id,
  ]);
  const entry = props.mainEntry;
  if (!matchesRoute(props, params)) notFound();
  if (entry.format !== 'regular') {
    const stored = props.initialProblemSession.generatedProblem;
    if (!stored) return <GeneratedSession key={key} {...props} format={entry.format} />;
    let snapshot: GeneratedProblemSnapshot;
    try {
      snapshot = generatedProblemSchema.parse(JSON.parse(stored));
    } catch {
      return <ProblemPreparation failed />;
    }
    return <ProblemSessionPage key={key} {...props} readyProblem={snapshot} />;
  }
  return <ProblemSessionPage key={key} {...props} />;
};

const GeneratedSession: React.FC<GeneratedProps> = ({ format, ...props }) => {
  const entry = props.mainEntry;
  const { mutateAsync: admit } = backendTrpcReact.admitGeneratedProblem.useMutation();
  const { problemVariablesSeed: seed, id: sessionId } = props.initialProblemSession;
  const [result, setResult] = useImmer<{ snapshot?: GeneratedProblemSnapshot } | undefined>(undefined);
  useEffect(() => {
    let active = true;
    void (async () => {
      let snapshot: GeneratedProblemSnapshot | undefined;
      try {
        const candidate = await generateMainInBrowser({
          kind: 'main',
          resampleNumbers: entry.seed === undefined,
          programTemplate: entry.program,
          language: entry.language,
          seed,
          selectors: entry.selectors,
          format,
        });
        if (active && candidate)
          snapshot = await admit({ sessionId, problemId: entry.id, problemFormat: format, snapshot: candidate });
      } catch (error) {
        console.error(error);
      } finally {
        if (active) setResult({ snapshot });
      }
    })();
    return () => {
      active = false;
    };
  }, [admit, entry, format, seed, sessionId, setResult]);
  if (!result?.snapshot) return <ProblemPreparation failed={Boolean(result)} />;
  return <ProblemSessionPage {...props} readyProblem={result.snapshot} />;
};

// code-gauge-allow functionCognitiveComplexity -- Session updates and grading share the active session guard and elapsed-time tracker.
// code-gauge-allow functionNcss -- Session updates and grading share the active session guard and elapsed-time tracker.
const ProblemSessionPage: React.FC<PreparedProps> = (props) => {
  const isAdmin = useAuthContextSelector((c) => c.isAdmin);

  const params = useParams<{ courseId: CourseId; lectureId: string; problemId: ProblemId }>();
  const instantiation = useInstantiatedProblem(
    props.readyProblem
      ? undefined
      : {
          language: props.mainEntry.language,
          programTemplate: props.mainEntry.program,
          seed: props.initialProblemSession.problemVariablesSeed,
        }
  );
  const problem = props.readyProblem ?? (instantiation.status === 'ready' ? instantiation.problem : undefined);

  const [problemSession, setProblemSession] = useImmer(props.initialProblemSession);

  const lastActionTimeRef = useRef(0);
  const { isSessionStale, onSessionError, isCurrentSession } = useSessionStaleness();
  useMonitorUserActivity(props, lastActionTimeRef, onSessionError, isSessionStale, problem !== undefined);

  const updateProblemSessionMutation = backendTrpcReact.updateProblemSession.useMutation({ onError: onSessionError });
  const createProblemSubmissionMutation = backendTrpcReact.createProblemSubmission.useMutation({
    onError: onSessionError,
  });

  const createSubmissionUpdatingProblemSession = useCallback(
    (isCorrect: boolean, isCompleted: boolean): Promise<SubmissionOutcome> =>
      createProblemSubmissionMutation.mutateAsync({
        sessionId: problemSession.id,
        problemType: problemSession.problemType,
        traceItemIndex: problemSession.traceItemIndex,
        incrementalElapsedMilliseconds: getIncrementalElapsedMilliseconds(lastActionTimeRef),
        isCorrect,
        isCompleted,
      }),
    [problemSession, createProblemSubmissionMutation, lastActionTimeRef]
  );

  const createFillInBlankSubmissionMutation = backendTrpcReact.createFillInBlankSubmission.useMutation({
    onError: onSessionError,
  });
  const draftContext = (format: GeneratedProps['format']): JavaDraftContext => ({
    userId: props.userId,
    mode: 'ordinary',
    problemFormat: format,
    courseId: params.courseId,
    lectureId: params.lectureId,
    problemId: params.problemId,
    sessionId: problemSession.id,
    seed: props.initialProblemSession.problemVariablesSeed,
  });

  const gradeCode = async (
    problem: ChallengeTarget,
    problemFormat: GeneratedProps['format'],
    code: string
  ): Promise<FillInBlankVerdict> => {
    const newProblemSession = await updateProblemSessionMutation.mutateAsync({
      id: problemSession.id,
      incrementalElapsedMilliseconds: getIncrementalElapsedMilliseconds(lastActionTimeRef),
    });
    if (!isCurrentSession.current) return { status: 'ungradable', detail: 'The problem session changed.' };
    return await gradeInBrowser(problem, code, props.mainEntry.language, async (status) => {
      if (!isCurrentSession.current) return;
      await createFillInBlankSubmissionMutation.mutateAsync({
        sessionId: problemSession.id,
        code,
        elapsedMilliseconds: newProblemSession.elapsedMilliseconds,
        problemId: props.mainEntry.id,
        problemFormat,
        isCorrect: status === 'correct',
      });
      removeJavaDraft(javaDraftKey(draftContext(problemFormat)), code);
    });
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

  const { format } = props.mainEntry;

  return (
    <VStack align="stretch" spacing={4}>
      <ProblemPageHeader
        courseId={params.courseId}
        lectureId={params.lectureId}
        problemId={params.problemId}
        actions={
          problem && 'traceItems' in problem ? (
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
      ) : format !== 'regular' ? (
        <FillInBlankBody
          language={props.mainEntry.language}
          key={`${problemSession.id}:${problem.displayProgram}`}
          draftContext={draftContext(format)}
          lastSubmittedCode={props.lastSubmittedCode}
          gradeCode={(code) => gradeCode(problem, format, code)}
          problem={{
            problemFormat: format,
            displayProgram: problem.displayProgram,
            finalBoard: problem.finalBoard,
            finalTurtles: problem.finalTurtles,
          }}
        />
      ) : 'traceItems' in problem ? (
        <ProblemBody
          createSubmissionUpdatingProblemSession={createSubmissionUpdatingProblemSession}
          problem={problem}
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

const matchesRoute = (
  props: Props,
  { courseId, lectureId, problemId }: { courseId: string; lectureId: string; problemId: string }
): boolean => {
  const { problemType } = props.initialProblemSession;
  const entry = props.mainEntry;
  return (
    entry.courseId === courseId &&
    entry.lectureId === lectureId &&
    entry.id === problemId &&
    props.initialProblemSession.problemId === problemId &&
    (entry.format === 'regular' ? isTraceProblemType(problemType) : entry.format === problemType)
  );
};
