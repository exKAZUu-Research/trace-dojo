'use client';

import { notFound, useParams } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useIdleTimer } from 'react-idle-timer';
import { useImmer } from 'use-immer';

import { MAX_ACTIVE_DURATION_MS_AFTER_LAST_EVENT, MIN_INTERVAL_MS_OF_ACTIVE_EVENTS } from '@/constants';
import { useAuthContextSelector } from '@/contexts/AuthContext';
import { backendTrpcReact } from '@/infrastructures/trpcBackend/client';
import { Button, HStack, Tooltip, VStack } from '@/infrastructures/useClient/chakra';
import type { FillInBlankVerdict } from '@/problems/fillInBlank/grade';
import { gradeInBrowser } from '@/problems/fillInBlank/gradeInBrowser';
import { generateMainInBrowser } from '@/problems/generation/generateInBrowser';
import { generatedProblemSchema, type GeneratedProblemSnapshot } from '@/problems/generation/snapshot';
import type { ChallengeTarget } from '@/problems/generation/types';
import type { CourseId, getMainEntry, ProblemId } from '@/problems/problemData';
import { useInstantiatedProblem } from '@/problems/useInstantiatedProblem';
import type { OrdinaryJavaProblemData } from '@/types';
import { isProblemSessionExpired } from '@/utils/problemSessionError';

import type { ProblemSession } from '../../../../../../../../../db/schema';
import { FillInBlankBody } from './FillInBlankBody';
import { ProblemPageHeader } from './ProblemPageHeader';
import { ProblemPreparation } from './ProblemPreparation';
import { ProblemBody } from './ProblmBody';
import { ReloadNotice } from './ReloadNotice';

interface Props {
  initialProblemSession: ProblemSession;
  userId: string;
  javaProblem?: OrdinaryJavaProblemData;
  lastSubmittedCode?: string;
  mainEntry?: ReturnType<typeof getMainEntry>;
  programTemplate?: string;
}

interface GeneratedProps extends Props {
  entry: NonNullable<Props['mainEntry']>;
  format: 'fillInBlank' | 'bugFix';
}

interface PreparedProps extends Props {
  readyProblem?: GeneratedProblemSnapshot | OrdinaryJavaProblemData;
  editorFormat?: 'bugFix' | 'fillInBlank';
  generatedIdentity?: { problemId: string; problemFormat: 'fillInBlank' | 'bugFix' };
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
  if (entry && entry.format !== 'regular') {
    const identity = { problemId: entry.id, problemFormat: entry.format };
    const stored = props.initialProblemSession.generatedProblem;
    if (!stored) return <GeneratedSession key={key} {...props} entry={entry} format={entry.format} />;
    let snapshot: GeneratedProblemSnapshot;
    try {
      snapshot = generatedProblemSchema.parse(JSON.parse(stored));
    } catch {
      return <ProblemPreparation failed />;
    }
    return (
      <ProblemSessionPage
        key={key}
        {...props}
        readyProblem={snapshot}
        editorFormat={entry.format}
        generatedIdentity={identity}
      />
    );
  }
  return (
    <ProblemSessionPage
      key={key}
      {...props}
      readyProblem={props.javaProblem}
      editorFormat={props.javaProblem?.problemFormat}
    />
  );
};

const GeneratedSession: React.FC<GeneratedProps> = ({ entry, format, ...props }) => {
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
  return (
    <ProblemSessionPage
      {...props}
      readyProblem={result.snapshot}
      editorFormat={format}
      generatedIdentity={{ problemId: entry.id, problemFormat: format }}
    />
  );
};

// code-gauge-allow functionCognitiveComplexity -- Session updates and grading share the active session guard and elapsed-time tracker.
// code-gauge-allow functionNcss -- Session updates and grading share the active session guard and elapsed-time tracker.
const ProblemSessionPage: React.FC<PreparedProps> = (props) => {
  const isAdmin = useAuthContextSelector((c) => c.isAdmin);

  const params = useParams<{ courseId: CourseId; lectureId: string; problemId: ProblemId }>();
  const instantiation = useInstantiatedProblem(
    props.readyProblem || props.programTemplate === undefined
      ? undefined
      : {
          programTemplate: props.programTemplate,
          seed: props.initialProblemSession.problemVariablesSeed,
        }
  );
  const problem = props.readyProblem ?? (instantiation.status === 'ready' ? instantiation.problem : undefined);

  const [problemSession, setProblemSession] = useImmer(props.initialProblemSession);

  const lastActionTimeRef = useRef(0);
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

  const createFillInBlankSubmissionMutation = backendTrpcReact.createFillInBlankSubmission.useMutation({
    onError: onSessionError,
  });
  const gradeCode = async (problem: ChallengeTarget, code: string): Promise<FillInBlankVerdict> => {
    const newProblemSession = await updateProblemSessionMutation.mutateAsync({
      id: problemSession.id,
      incrementalElapsedMilliseconds: getIncrementalElapsedMilliseconds(lastActionTimeRef),
    });
    if (!isCurrentSession.current) return { status: 'ungradable', detail: 'The problem session changed.' };
    return await gradeInBrowser(problem, code, async (status) => {
      if (!isCurrentSession.current) return;
      await createFillInBlankSubmissionMutation.mutateAsync({
        sessionId: problemSession.id,
        code,
        elapsedMilliseconds: newProblemSession.elapsedMilliseconds,
        ...props.generatedIdentity,
        isCorrect: status === 'correct',
      });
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
        if (!isProblemSessionExpired(error)) throw error;
      }
    },
    [problemSession.id, setProblemSession, updateProblemSessionMutation]
  );

  if (instantiation.status === 'absent' && !props.readyProblem) notFound();

  if (isSessionExpired) {
    return (
      <ReloadNotice
        message="ページを再読み込みして、現在の学習期間の問題を開いてください。"
        title="学習セッションの有効期限が切れました"
      />
    );
  }

  const isCodeEditor = problemSession.problemType === 'fillInBlank' || problemSession.problemType === 'bugFix';

  return (
    <VStack align="stretch" spacing={4}>
      <ProblemPageHeader
        courseId={params.courseId}
        lectureId={params.lectureId}
        problemId={params.problemId}
        actions={
          !isCodeEditor && problem && 'traceItems' in problem ? (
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
      ) : isCodeEditor ? (
        <FillInBlankBody
          key={`${problemSession.id}:${problem.displayProgram}`}
          draftContext={{
            userId: props.userId,
            mode: 'ordinary',
            problemFormat: props.editorFormat,
            courseId: params.courseId,
            lectureId: params.lectureId,
            problemId: params.problemId,
            sessionId: problemSession.id,
            seed: props.initialProblemSession.problemVariablesSeed,
          }}
          lastSubmittedCode={props.lastSubmittedCode}
          gradeCode={(code) => gradeCode(problem, code)}
          problem={{
            problemFormat: props.editorFormat,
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

const matchesRoute = (
  props: Props,
  { courseId, lectureId, problemId }: { courseId: string; lectureId: string; problemId: string }
): boolean => {
  const { problemType } = props.initialProblemSession;
  if (props.mainEntry) {
    const entry = props.mainEntry;
    return (
      entry.courseId === courseId &&
      entry.lectureId === lectureId &&
      entry.id === problemId &&
      props.initialProblemSession.problemId === problemId &&
      (entry.format === 'regular'
        ? problemType === 'executionResult' || problemType === 'step'
        : entry.format === problemType)
    );
  }
  if (!props.javaProblem) return problemType !== 'bugFix';
  return (
    props.javaProblem.problemId === problemId &&
    props.initialProblemSession.problemId === problemId &&
    problemType === props.javaProblem.problemFormat
  );
};
