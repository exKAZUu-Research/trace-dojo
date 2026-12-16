'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useImmer } from 'use-immer';

import { useAuthContextSelector } from '@/contexts/AuthContext';
import { backendTrpcReact } from '@/infrastructures/trpcBackend/client';
import { Button, Center, Heading, HStack, Spinner, Text, VStack } from '@/infrastructures/useClient/chakra';
import { sourcesById } from '@/problems/courses/mainEntries';
import type { ExerciseFormat, ExerciseMode } from '@/problems/courses/manifest';
import type { ExerciseDisplay, JavaProblemPresentation } from '@/problems/fillInBlank/exerciseProblem';
import type { FillInBlankVerdict } from '@/problems/fillInBlank/grade';
import { gradeInBrowser } from '@/problems/fillInBlank/gradeInBrowser';
import { generateInBrowser } from '@/problems/generation/generateInBrowser';
import { type Confirmation, requestExercise } from '@/problems/generation/offer';
import type { CourseId, ProblemId } from '@/problems/problemData';
import type { RegularExerciseDisplay } from '@/problems/regular/exerciseProblem';
import { isChallengeSessionStale } from '@/utils/problemSessionError';

import { visibleExerciseFormats } from './challenge/ChallengeSelection';
import { ChallengeSelectionModal } from './challenge/ChallengeSelectionModal';
import { FillInBlankBody } from './problems/[problemId]/FillInBlankBody';
import { ProblemPageHeader } from './problems/[problemId]/ProblemPageHeader';
import { ReloadNotice } from './problems/[problemId]/ReloadNotice';
import type { CompletionAction } from './problems/[problemId]/ResultAlertDialog';
import { RegularExerciseBody, type RegularExerciseTransport } from './RegularExerciseBody';

type Display = ExerciseDisplay | RegularExerciseDisplay;
interface LoadOutcome {
  display: Display | { status: 'noProblems' };
  serverUnavailable: boolean;
  availableFormats?: ExerciseFormat[];
}
interface ActiveSession {
  sessionId: number;
  problemFormat: ExerciseFormat;
}
interface StatusMessage {
  text: string;
  role: 'alert' | 'status';
}
type BlockingNotice = 'staleSession' | 'refreshFailed';
type RefreshFormats = (options?: {
  throwOnError?: boolean;
}) => Promise<{ data?: ExerciseFormat[]; isError?: boolean; error?: unknown; status?: string }>;

export interface ExerciseModePageProps {
  mode: ExerciseMode;
  initialFormat?: ExerciseFormat;
  availableFormats: readonly ExerciseFormat[];
}

export const ExerciseModePageOnClient: React.FC<ExerciseModePageProps> = ({
  mode,
  initialFormat,
  availableFormats,
}) => {
  const { courseId, lectureId } = useParams<{ courseId: CourseId; lectureId: string }>();
  const userId = useAuthContextSelector((context) => context.currentUserId);
  if (!userId)
    return (
      <Center py={10}>
        <Spinner label="問題を準備しています" />
      </Center>
    );
  return (
    <ExerciseAttempt
      key={JSON.stringify([mode, userId, courseId, lectureId])}
      mode={mode}
      initialFormat={initialFormat}
      availableFormats={visibleExerciseFormats(availableFormats)}
      userId={userId}
      courseId={courseId}
      lectureId={lectureId}
    />
  );
};

interface AttemptProps {
  mode: ExerciseMode;
  initialFormat?: ExerciseFormat;
  availableFormats: readonly ExerciseFormat[];
  userId: string;
  courseId: CourseId;
  lectureId: string;
}

const ExerciseAttempt: React.FC<AttemptProps> = (props) => {
  const { mode, userId, courseId, lectureId } = props;
  const router = useRouter();
  const lecturePath = `/courses/${courseId}/lectures/${lectureId}`;
  const state = useExerciseAttemptState(props, lecturePath);
  const actions = useExerciseActions(props, state, () => router.push(lecturePath));

  if (state.blockingNotice === 'staleSession') {
    return (
      <ReloadNotice
        message="学習期間が切り替わったか、別の画面で問題が進みました。ページを再読み込みして続きから解いてください。"
        title="問題の進み具合が画面と一致しません"
      />
    );
  }
  if (state.blockingNotice === 'refreshFailed') {
    return (
      <AvailabilityRefreshError
        isPending={state.isPending}
        onRetry={() => {
          if (state.format) state.select(state.format);
        }}
        onBack={() => router.push(lecturePath)}
      />
    );
  }

  return (
    <VStack align="stretch" spacing={5}>
      <ChallengeSelectionModal
        title={mode === 'practice' ? '練習形式を選択' : 'チャレンジ形式を選択'}
        formats={state.visibleFormats}
        isOpen={state.isModalOpen}
        isPending={state.isPending}
        message={state.message?.text}
        messageRole={state.message?.role}
        onClose={() => {
          state.closeSelection();
          router.push(lecturePath);
        }}
        onSelect={state.select}
      />
      {!state.isModalOpen && !state.exercise && state.isPending && (
        <Center py={10}>
          <Spinner label="問題を準備しています" />
        </Center>
      )}
      {state.exercise && state.exercise.problemFormat === state.format && (
        <ExerciseBody
          mode={mode}
          userId={userId}
          courseId={courseId}
          lectureId={lectureId}
          exercise={state.exercise}
          actions={actions}
        />
      )}
    </VStack>
  );
};

interface AttemptRefs {
  pendingRef: React.RefObject<boolean>;
  requestRef: React.RefObject<{ key: string; promise: Promise<LoadOutcome> } | undefined>;
  activeGenerationKey: React.RefObject<string | undefined>;
  activeRequestRef: React.RefObject<number>;
  activeSessionRef: React.RefObject<ActiveSession | undefined>;
  visibleFormatsRef: React.RefObject<readonly ExerciseFormat[]>;
}

interface AttemptState {
  visibleFormats: readonly ExerciseFormat[];
  exercise: Display | undefined;
  setExercise: (display: Display | undefined) => void;
  format: ExerciseFormat | undefined;
  message: StatusMessage | undefined;
  isModalOpen: boolean;
  isPending: boolean;
  blockingNotice: BlockingNotice | undefined;
  setBlockingNotice: (notice: BlockingNotice | undefined) => void;
  activeRequestRef: React.RefObject<number>;
  activeSessionRef: React.RefObject<ActiveSession | undefined>;
  select: (selected: ExerciseFormat) => void;
  closeSelection: () => void;
}

// code-gauge-allow functionNcss -- Coordinates the attempt's React state, refs, and selection callbacks; splitting further would only pass state setters around.
function useExerciseAttemptState(props: AttemptProps, lecturePath: string): AttemptState {
  const { mode, initialFormat, availableFormats } = props;
  const router = useRouter();
  const [refreshedFormats, setRefreshedFormats] = useImmer<ExerciseFormat[] | undefined>(undefined);
  const [exercise, setExercise] = useImmer<Display | undefined>(undefined);
  const [format, setFormat] = useState<ExerciseFormat | undefined>(initialFormat);
  const [retryGeneration, setRetryGeneration] = useState(0);
  const [message, setMessage] = useImmer<StatusMessage | undefined>(undefined);
  const [isModalOpen, setIsModalOpen] = useState(!initialFormat && availableFormats.length > 0);
  const [isPending, setIsPending] = useState(false);
  const [blockingNotice, setBlockingNotice] = useState<BlockingNotice | undefined>(undefined);
  const visibleFormats = refreshedFormats ?? availableFormats;
  const refs: AttemptRefs = {
    pendingRef: useRef(false),
    requestRef: useRef<{ key: string; promise: Promise<LoadOutcome> } | undefined>(undefined),
    activeGenerationKey: useRef<string | undefined>(undefined),
    activeRequestRef: useRef(0),
    activeSessionRef: useRef<ActiveSession | undefined>(undefined),
    visibleFormatsRef: useRef(visibleFormats),
  };

  useEffect(() => {
    refs.visibleFormatsRef.current = visibleFormats;
  }, [refs.visibleFormatsRef, visibleFormats]);

  useEffect(() => {
    if (visibleFormats.length === 0 && !format && !exercise) router.replace(lecturePath);
  }, [exercise, format, lecturePath, router, visibleFormats.length]);

  useSyncInitialFormat({
    initialFormat,
    format,
    refs,
    setIsPending,
    setMessage,
    setBlockingNotice,
    setExercise,
    setFormat,
    setIsModalOpen,
  });

  useStartExerciseEffect({
    props,
    format,
    retryGeneration,
    lecturePath,
    refs,
    setExercise,
    setMessage,
    setIsModalOpen,
    setIsPending,
    setRefreshedFormats,
    setBlockingNotice,
  });

  const select = (selected: ExerciseFormat): void => {
    if (refs.pendingRef.current) return;
    refs.activeRequestRef.current += 1;
    refs.activeSessionRef.current = undefined;
    refs.pendingRef.current = true;
    setIsPending(true);
    setMessage(undefined);
    setBlockingNotice(undefined);
    setExercise(undefined);
    if (selected !== format) {
      setFormat(selected);
      router.push(`${lecturePath}/${mode}?format=${selected}`);
    } else setRetryGeneration((generation) => generation + 1);
  };
  const closeSelection = (): void => {
    refs.activeRequestRef.current += 1;
    refs.activeSessionRef.current = undefined;
    refs.requestRef.current = undefined;
    refs.pendingRef.current = false;
    setIsPending(false);
    setIsModalOpen(false);
    setFormat(undefined);
  };

  return {
    visibleFormats,
    exercise,
    setExercise,
    format,
    message,
    isModalOpen,
    isPending,
    blockingNotice,
    setBlockingNotice,
    activeRequestRef: refs.activeRequestRef,
    activeSessionRef: refs.activeSessionRef,
    select,
    closeSelection,
  };
}

function useSyncInitialFormat({
  initialFormat,
  format,
  refs,
  setIsPending,
  setMessage,
  setBlockingNotice,
  setExercise,
  setFormat,
  setIsModalOpen,
}: {
  initialFormat?: ExerciseFormat;
  format?: ExerciseFormat;
  refs: AttemptRefs;
  setIsPending: (pending: boolean) => void;
  setMessage: (message: StatusMessage | undefined) => void;
  setBlockingNotice: (notice: BlockingNotice | undefined) => void;
  setExercise: (display: Display | undefined) => void;
  setFormat: (format: ExerciseFormat | undefined) => void;
  setIsModalOpen: (open: boolean) => void;
}): void {
  const previousRef = useRef(initialFormat);
  const { activeRequestRef, activeSessionRef, pendingRef, requestRef, visibleFormatsRef } = refs;
  useEffect(() => {
    if (initialFormat === previousRef.current) return;
    previousRef.current = initialFormat;
    if (initialFormat === format) return;
    activeRequestRef.current += 1;
    activeSessionRef.current = undefined;
    requestRef.current = undefined;
    pendingRef.current = false;
    // oxlint-disable-next-line react/set-state-in-effect -- synchronize client state with server search params
    setIsPending(false);
    setMessage(undefined);
    setBlockingNotice(undefined);
    setExercise(undefined);
    setFormat(initialFormat);
    setIsModalOpen(!initialFormat && visibleFormatsRef.current.length > 0);
  }, [
    activeRequestRef,
    activeSessionRef,
    format,
    initialFormat,
    pendingRef,
    requestRef,
    setBlockingNotice,
    setExercise,
    setFormat,
    setIsModalOpen,
    setIsPending,
    setMessage,
    visibleFormatsRef,
  ]);
}

// code-gauge-allow functionNcss -- Keeps the start-request deduplication, cancellation token, and cleanup together in one effect.
function useStartExerciseEffect({
  props: { mode, courseId, lectureId },
  format,
  retryGeneration,
  lecturePath,
  refs,
  setExercise,
  setMessage,
  setIsModalOpen,
  setIsPending,
  setRefreshedFormats,
  setBlockingNotice,
}: {
  props: AttemptProps;
  format?: ExerciseFormat;
  retryGeneration: number;
  lecturePath: string;
  refs: AttemptRefs;
  setExercise: (display: Display | undefined) => void;
  setMessage: (message: StatusMessage | undefined) => void;
  setIsModalOpen: (open: boolean) => void;
  setIsPending: (pending: boolean) => void;
  setRefreshedFormats: (formats: ExerciseFormat[]) => void;
  setBlockingNotice: (notice: BlockingNotice | undefined) => void;
}): void {
  const router = useRouter();
  const { mutateAsync: start } = backendTrpcReact.startExercise.useMutation();
  const { refetch: fetchAvailableFormats } = backendTrpcReact.availableExerciseFormats.useQuery(
    { courseId, lectureId, learningMode: mode },
    { enabled: false }
  );
  const { activeGenerationKey, activeRequestRef, activeSessionRef, pendingRef, requestRef, visibleFormatsRef } = refs;

  useEffect(() => {
    if (!format) return;
    let cancelled = false;
    const requestId = ++activeRequestRef.current;
    const key = `${mode}:${courseId}:${lectureId}:${format}:${retryGeneration}`;
    activeGenerationKey.current = key;
    if (requestRef.current?.key !== key) {
      requestRef.current = {
        key,
        promise: loadExercise(
          start,
          fetchAvailableFormats,
          { courseId, lectureId, mode, format },
          () => activeGenerationKey.current === key
        ),
      };
    }
    pendingRef.current = true;
    // oxlint-disable-next-line react/set-state-in-effect -- synchronize UI with the active request
    setIsPending(true);
    const isCurrent = (): boolean => !cancelled && activeRequestRef.current === requestId;
    void requestRef.current.promise
      .then((outcome) => {
        if (!isCurrent()) return outcome;
        applyLoadOutcome(outcome, {
          mode,
          format,
          currentFormats: visibleFormatsRef.current,
          accept: (display) => {
            activeSessionRef.current = { sessionId: display.sessionId, problemFormat: display.problemFormat };
            setExercise(display);
            setIsModalOpen(false);
          },
          redirectToLecture: () => router.replace(lecturePath),
          setFormats: setRefreshedFormats,
          showSelection: (text) => {
            setMessage({ text, role: 'status' });
            setIsModalOpen(true);
          },
          failRefresh: () => {
            setIsModalOpen(false);
            setBlockingNotice('refreshFailed');
          },
        });
        return outcome;
      })
      .catch(() => {
        if (!isCurrent()) return;
        setMessage({ text: '問題を取得できませんでした。', role: 'alert' });
        setIsModalOpen(true);
      })
      .finally(() => {
        if (!isCurrent()) return;
        pendingRef.current = false;
        setIsPending(false);
      });
    return () => {
      cancelled = true;
      activeGenerationKey.current = undefined;
      activeRequestRef.current += 1;
      activeSessionRef.current = undefined;
    };
  }, [
    activeGenerationKey,
    activeRequestRef,
    activeSessionRef,
    courseId,
    fetchAvailableFormats,
    format,
    lectureId,
    lecturePath,
    mode,
    pendingRef,
    requestRef,
    retryGeneration,
    router,
    setBlockingNotice,
    setExercise,
    setIsModalOpen,
    setIsPending,
    setMessage,
    setRefreshedFormats,
    start,
    visibleFormatsRef,
  ]);
}

interface ExerciseActions {
  endExercise: (sessionId: number, problemFormat: ExerciseFormat) => Promise<void>;
  regularTransport: RegularExerciseTransport;
  javaCompletionActions: CompletionAction[];
  gradeJava: (problem: JavaProblemPresentation, code: string) => Promise<FillInBlankVerdict>;
}

function useExerciseActions(props: AttemptProps, state: AttemptState, back: () => void): ExerciseActions {
  const { mode, courseId, lectureId } = props;
  const { exercise, setExercise, setBlockingNotice, activeRequestRef, activeSessionRef } = state;
  const next = backendTrpcReact.nextExercise.useMutation();
  const end = backendTrpcReact.endExercise.useMutation();
  const submitJava = backendTrpcReact.submitExercise.useMutation();
  const submitRegular = backendTrpcReact.submitRegularExercise.useMutation();
  const switchRegular = backendTrpcReact.switchRegularExerciseToStep.useMutation();
  const isCurrentAttempt = (sessionId: number, problemFormat: ExerciseFormat): (() => boolean) =>
    createAttemptGuard(activeRequestRef, activeSessionRef, sessionId, problemFormat);
  const guardStale = <T,>(request: Promise<T>, isCurrent: () => boolean): Promise<T> =>
    detectStaleSession(request, isCurrent, () => setBlockingNotice('staleSession'));

  const endExercise = async (sessionId: number, problemFormat: ExerciseFormat): Promise<void> => {
    try {
      await guardStale(
        end.mutateAsync({ courseId, lectureId, ...modePayload(mode), sessionId, problemFormat }),
        isCurrentAttempt(sessionId, problemFormat)
      );
    } catch {
      throw new Error('終了できませんでした。もう一度お試しください。');
    }
    back();
  };
  const fetchNext = (sessionId: number, problemFormat: ExerciseFormat): Promise<Display> =>
    requestNextExercise({
      mutate: next.mutateAsync,
      location: { courseId, lectureId, mode },
      sessionId,
      problemFormat,
      isCurrent: isCurrentAttempt(sessionId, problemFormat),
      onStale: () => setBlockingNotice('staleSession'),
    });

  return {
    endExercise,
    regularTransport: {
      submit: async (input) =>
        await guardStale(
          submitRegular.mutateAsync({ ...input, ...modePayload(mode) }),
          isCurrentAttempt(input.sessionId, 'regular')
        ),
      switchToStep: async ({ sessionId }) =>
        await guardStale(
          switchRegular.mutateAsync({ courseId, lectureId, ...modePayload(mode), sessionId }),
          isCurrentAttempt(sessionId, 'regular')
        ),
      next: async ({ sessionId, problemFormat }) => {
        const value = await fetchNext(sessionId, problemFormat);
        if (value.problemFormat !== 'regular') throw new Error('次の問題を取得できませんでした。');
        activeSessionRef.current = { sessionId: value.sessionId, problemFormat: value.problemFormat };
        return value;
      },
    },
    javaCompletionActions: buildJavaCompletionActions({
      exercise,
      endExercise,
      fetchNext,
      onNext: (display) => {
        activeSessionRef.current = { sessionId: display.sessionId, problemFormat: display.problemFormat };
        setExercise(display);
      },
    }),
    gradeJava: async (problem, code) => {
      if (!exercise || exercise.problemFormat === 'regular') throw new Error('No active Java exercise');
      return await gradeInBrowser(problem, code, (status) =>
        guardStale(
          submitJava.mutateAsync(
            buildJavaSubmissionInput(
              mode,
              courseId,
              lectureId,
              exercise.sessionId,
              exercise.problemFormat,
              code,
              status
            )
          ),
          isCurrentAttempt(exercise.sessionId, exercise.problemFormat)
        )
      );
    },
  };
}

const AvailabilityRefreshError: React.FC<{ isPending: boolean; onRetry: () => void; onBack: () => void }> = ({
  isPending,
  onRetry,
  onBack,
}) => (
  <VStack align="stretch" role="alert" spacing={4}>
    <Heading size="md">利用可能な形式を確認できませんでした</Heading>
    <Text>選択できる形式の最新状態を取得できませんでした。再試行するか、授業回に戻ってください。</Text>
    <HStack spacing={3}>
      <Button colorScheme="brand" isDisabled={isPending} onClick={onRetry}>
        再試行
      </Button>
      <Button variant="outline" onClick={onBack}>
        授業回に戻る
      </Button>
    </HStack>
  </VStack>
);

const ExerciseBody: React.FC<{
  mode: ExerciseMode;
  userId: string;
  courseId: CourseId;
  lectureId: string;
  exercise: Display;
  actions: ExerciseActions;
}> = ({ mode, userId, courseId, lectureId, exercise, actions }) => {
  if (exercise.problemFormat === 'regular') {
    return (
      <RegularExerciseBody
        mode={mode}
        key={exercise.sessionId}
        courseId={courseId}
        lectureId={lectureId}
        display={exercise}
        back={async (sessionId) => await actions.endExercise(sessionId, 'regular')}
        transport={actions.regularTransport}
      />
    );
  }
  return (
    <VStack key={`${exercise.problemFormat}:${exercise.sessionId}`} align="stretch" spacing={4}>
      <ProblemPageHeader
        courseId={courseId}
        lectureId={lectureId}
        {...(mode === 'practice' && sourcesById.has(exercise.problemId)
          ? { title: sourcesById.get(exercise.problemId)!.title }
          : { problemId: exercise.problemId as ProblemId })}
      />
      <FillInBlankBody
        draftContext={{
          userId,
          mode,
          ...(exercise.problemFormat === 'bugFix' ? { problemFormat: 'bugFix' as const } : {}),
          courseId,
          lectureId,
          problemId: exercise.problemId,
          sessionId: exercise.sessionId,
        }}
        problem={exercise}
        gradeCode={async (code) => await actions.gradeJava(exercise, code)}
        completionActions={actions.javaCompletionActions}
        completionMessage="正解です！次の問題へ進めます。"
        isCompleted={exercise.completed}
      />
    </VStack>
  );
};

async function loadExercise(
  start: ReturnType<typeof backendTrpcReact.startExercise.useMutation>['mutateAsync'],
  fetchAvailableFormats: RefreshFormats,
  location: { courseId: string; lectureId: string; mode: ExerciseMode; format: ExerciseFormat },
  isCurrent: () => boolean
): Promise<LoadOutcome> {
  let serverUnavailable = false;
  const display = await requestExercise(
    async (confirmation?: Confirmation) => {
      const result = await start({
        ...exerciseRequest(
          { courseId: location.courseId, lectureId: location.lectureId, ...modePayload(location.mode) },
          location.format
        ),
        ...(confirmation && { confirmation }),
      });
      if ('status' in result && result.status === 'noProblems') serverUnavailable = true;
      return result;
    },
    generateInBrowser,
    isCurrent
  );
  if (!serverUnavailable || !isCurrent()) return { display, serverUnavailable };
  return { display, serverUnavailable, availableFormats: await refreshAvailableFormats(fetchAvailableFormats) };
}

async function refreshAvailableFormats(fetchAvailableFormats: RefreshFormats): Promise<ExerciseFormat[] | undefined> {
  try {
    const result = await fetchAvailableFormats({ throwOnError: true });
    if (result.isError || result.error || result.status === 'error' || !Array.isArray(result.data)) return undefined;
    return visibleExerciseFormats(result.data);
  } catch {
    return undefined;
  }
}

function applyLoadOutcome(
  outcome: LoadOutcome,
  callbacks: {
    mode: ExerciseMode;
    format: ExerciseFormat;
    currentFormats: readonly ExerciseFormat[];
    accept: (display: Display) => void;
    redirectToLecture: () => void;
    setFormats: (formats: ExerciseFormat[]) => void;
    showSelection: (message: string) => void;
    failRefresh: () => void;
  }
): void {
  if (!('status' in outcome.display)) {
    callbacks.accept(outcome.display);
    return;
  }
  if (outcome.serverUnavailable) {
    if (!outcome.availableFormats) {
      callbacks.failRefresh();
      return;
    }
    if (outcome.availableFormats.length === 0) {
      callbacks.redirectToLecture();
      return;
    }
    callbacks.setFormats(outcome.availableFormats);
    callbacks.showSelection(
      unavailableFormatMessage(
        callbacks.format,
        callbacks.mode,
        outcome.availableFormats.includes(callbacks.format),
        outcome.availableFormats.length
      )
    );
    return;
  }
  callbacks.showSelection(
    unavailableFormatMessage(callbacks.format, callbacks.mode, true, callbacks.currentFormats.length)
  );
}

async function requestNextExercise({
  mutate,
  location: { courseId, lectureId, mode },
  sessionId,
  problemFormat,
  isCurrent,
  onStale,
}: {
  mutate: ReturnType<typeof backendTrpcReact.nextExercise.useMutation>['mutateAsync'];
  location: { courseId: string; lectureId: string; mode: ExerciseMode };
  sessionId: number;
  problemFormat: ExerciseFormat;
  isCurrent: () => boolean;
  onStale: () => void;
}): Promise<Display> {
  let display: Display | { status: 'noProblems' };
  try {
    display = await detectStaleSession(
      requestExercise(
        (confirmation) =>
          mutate({
            ...exerciseRequest({ courseId, lectureId, ...modePayload(mode), sessionId }, problemFormat),
            ...(confirmation && { confirmation }),
          }),
        generateInBrowser,
        isCurrent
      ),
      isCurrent,
      onStale
    );
  } catch {
    throw new Error('次の問題を取得できませんでした。');
  }
  if (!isCurrent()) throw new Error('Exercise request is no longer active');
  if ('status' in display) throw new Error('この授業回には現在出題できる問題がありません。');
  return display;
}

function buildJavaCompletionActions({
  exercise,
  endExercise,
  fetchNext,
  onNext,
}: {
  exercise: Display | undefined;
  endExercise: (sessionId: number, problemFormat: ExerciseFormat) => Promise<void>;
  fetchNext: (sessionId: number, problemFormat: ExerciseFormat) => Promise<Display>;
  onNext: (display: Display) => void;
}): CompletionAction[] {
  return [
    {
      label: '終わる',
      onClick: async () => {
        if (!exercise || exercise.problemFormat === 'regular')
          throw new Error('終了できませんでした。ページを再読み込みしてください。');
        await endExercise(exercise.sessionId, exercise.problemFormat);
      },
    },
    {
      label: '次の問題へ',
      colorScheme: 'brand',
      onClick: async () => {
        if (!exercise || exercise.problemFormat === 'regular') throw new Error('次の問題を取得できませんでした。');
        onNext(await fetchNext(exercise.sessionId, exercise.problemFormat));
      },
    },
  ];
}

function createAttemptGuard(
  activeRequestRef: React.RefObject<number>,
  activeSessionRef: React.RefObject<ActiveSession | undefined>,
  sessionId: number,
  problemFormat: ExerciseFormat
): () => boolean {
  const generation = activeRequestRef.current;
  const session = activeSessionRef.current;
  return () =>
    activeRequestRef.current === generation &&
    activeSessionRef.current === session &&
    session?.sessionId === sessionId &&
    session.problemFormat === problemFormat;
}

async function detectStaleSession<T>(request: Promise<T>, isCurrent: () => boolean, onStale: () => void): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (isCurrent() && isChallengeSessionStale(error)) onStale();
    throw error;
  }
}

// code-gauge-allow functionParameterCount -- Encapsulates the discriminated tRPC payload fields so practice and challenge branches stay type-checked.
function buildJavaSubmissionInput(
  mode: ExerciseMode,
  courseId: string,
  lectureId: string,
  sessionId: number,
  problemFormat: 'fillInBlank' | 'bugFix',
  code: string,
  status: 'correct' | 'incorrect'
): Parameters<ReturnType<typeof backendTrpcReact.submitExercise.useMutation>['mutateAsync']>[0] {
  if (mode === 'practice') {
    return { courseId, lectureId, learningMode: 'practice', sessionId, problemFormat, code, status };
  }
  return {
    courseId,
    lectureId,
    sessionId,
    code,
    status,
    ...(problemFormat === 'bugFix' ? { problemFormat: 'bugFix' as const } : {}),
  };
}

const modePayload = (mode: ExerciseMode): { learningMode: 'practice' } | Record<string, never> =>
  mode === 'practice' ? { learningMode: 'practice' } : {};

const unavailableFormatMessage = (
  format: ExerciseFormat,
  mode: ExerciseMode,
  canRetry: boolean,
  visibleCount: number
): string => {
  const label = format === 'regular' ? '通常問題' : format === 'bugFix' ? 'バグ修正' : '穴埋め問題';
  const verb = mode === 'practice' ? '練習' : '出題';
  if (!canRetry) return `${label}は現在${verb}できません。別の形式を選んでください。`;
  return visibleCount <= 1
    ? `${label}は現在${verb}できません。もう一度お試しください。`
    : `${label}は現在${verb}できません。もう一度お試しいただくか、別の形式を選んでください。`;
};

/** This page says it traces a regular exercise's template and generates a blank or bug repair exercise itself. */
const exerciseRequest = <T extends object>(
  request: T,
  problemFormat: ExerciseFormat
): T &
  (
    | { problemFormat: 'regular'; tracesInBrowser: true }
    | { problemFormat: 'fillInBlank' | 'bugFix'; generatesInBrowser: true }
  ) =>
  problemFormat === 'regular'
    ? { ...request, problemFormat, tracesInBrowser: true }
    : { ...request, problemFormat, generatesInBrowser: true };
