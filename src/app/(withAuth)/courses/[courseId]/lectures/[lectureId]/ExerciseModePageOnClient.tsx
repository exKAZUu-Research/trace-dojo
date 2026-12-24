'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useImmer } from 'use-immer';

import { useAuthContextSelector } from '@/contexts/AuthContext';
import { backendTrpcReact } from '@/infrastructures/trpcBackend/client';
import { Center, Spinner, VStack } from '@/infrastructures/useClient/chakra';
import { sourcesById } from '@/problems/courses/mainEntries';
import type { ExerciseFormat, ExerciseMode } from '@/problems/courses/manifest';
import type { ExerciseDisplay, JavaProblemPresentation } from '@/problems/fillInBlank/exerciseProblem';
import type { FillInBlankVerdict } from '@/problems/fillInBlank/grade';
import { gradeInBrowser } from '@/problems/fillInBlank/gradeInBrowser';
import { generateInBrowser } from '@/problems/generation/generateInBrowser';
import { type Confirmation, requestExercise } from '@/problems/generation/offer';
import { type CourseId, getCourseLanguage, type ProblemId } from '@/problems/problemData';
import type { RegularExerciseDisplay } from '@/problems/regular/exerciseProblem';
import { isChallengeSessionStale } from '@/utils/problemSessionError';

import { visibleExerciseFormats } from './challenge/ChallengeSelection';
import { ChallengeSelectionModal } from './challenge/ChallengeSelectionModal';
import { FillInBlankBody } from './problems/[problemId]/FillInBlankBody';
import { ProblemPageHeader } from './problems/[problemId]/ProblemPageHeader';
import { ReloadNotice, reloadPage } from './problems/[problemId]/ReloadNotice';
import type { CompletionAction } from './problems/[problemId]/ResultAlertDialog';
import { RegularExerciseBody, type RegularExerciseTransport } from './RegularExerciseBody';

type Display = ExerciseDisplay | RegularExerciseDisplay;
type StartResult = Display | { status: 'noProblems' } | undefined;
interface ActiveSession {
  sessionId: number;
  problemFormat: ExerciseFormat;
}
interface StatusMessage {
  text: string;
  role: 'alert' | 'status';
}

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

  if (state.isSessionStale) {
    return (
      <ReloadNotice
        message="学習期間が切り替わったか、別の画面で問題が進みました。ページを再読み込みして続きから解いてください。"
        title="問題の進み具合が画面と一致しません"
      />
    );
  }

  return (
    <VStack align="stretch" spacing={5}>
      <ChallengeSelectionModal
        title={mode === 'practice' ? '練習形式を選択' : 'チャレンジ形式を選択'}
        formats={props.availableFormats}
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
  requestRef: React.RefObject<{ key: string; promise: Promise<StartResult> } | undefined>;
  activeGenerationKey: React.RefObject<string | undefined>;
  activeRequestRef: React.RefObject<number>;
  activeSessionRef: React.RefObject<ActiveSession | undefined>;
}

interface AttemptSetters {
  setExercise: (display: Display | undefined) => void;
  setFormat: (format: ExerciseFormat | undefined) => void;
  setMessage: (message: StatusMessage | undefined) => void;
  setIsModalOpen: (open: boolean) => void;
  setIsPending: (pending: boolean) => void;
  setIsSessionStale: (stale: boolean) => void;
}

interface AttemptState
  extends
    Pick<AttemptSetters, 'setExercise' | 'setIsSessionStale'>,
    Pick<AttemptRefs, 'activeRequestRef' | 'activeSessionRef'> {
  exercise: Display | undefined;
  format: ExerciseFormat | undefined;
  message: StatusMessage | undefined;
  isModalOpen: boolean;
  isPending: boolean;
  isSessionStale: boolean;
  select: (selected: ExerciseFormat) => void;
  closeSelection: () => void;
}

// code-gauge-allow functionNcss -- Coordinates the attempt's React state, refs, and selection callbacks; splitting further would only pass state setters around.
function useExerciseAttemptState(props: AttemptProps, lecturePath: string): AttemptState {
  const { mode, initialFormat, availableFormats } = props;
  const router = useRouter();
  const [exercise, setExercise] = useImmer<Display | undefined>(undefined);
  const [format, setFormat] = useState<ExerciseFormat | undefined>(initialFormat);
  const [retryGeneration, setRetryGeneration] = useState(0);
  const [message, setMessage] = useImmer<StatusMessage | undefined>(undefined);
  const [isModalOpen, setIsModalOpen] = useState(!initialFormat && availableFormats.length > 0);
  const [isPending, setIsPending] = useState(false);
  const [isSessionStale, setIsSessionStale] = useState(false);
  const refs: AttemptRefs = {
    pendingRef: useRef(false),
    requestRef: useRef<{ key: string; promise: Promise<StartResult> } | undefined>(undefined),
    activeGenerationKey: useRef<string | undefined>(undefined),
    activeRequestRef: useRef(0),
    activeSessionRef: useRef<ActiveSession | undefined>(undefined),
  };

  const setters: AttemptSetters = {
    setExercise,
    setFormat,
    setMessage,
    setIsModalOpen,
    setIsPending,
    setIsSessionStale,
  };
  useSyncInitialFormat(initialFormat, format, availableFormats.length > 0, refs, setters);
  useStartExerciseEffect(props, format, retryGeneration, refs, setters);

  const select = (selected: ExerciseFormat): void => {
    if (refs.pendingRef.current) return;
    refs.activeRequestRef.current += 1;
    refs.activeSessionRef.current = undefined;
    refs.pendingRef.current = true;
    setIsPending(true);
    setMessage(undefined);
    setIsSessionStale(false);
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
    exercise,
    setExercise,
    format,
    message,
    isModalOpen,
    isPending,
    isSessionStale,
    setIsSessionStale,
    activeRequestRef: refs.activeRequestRef,
    activeSessionRef: refs.activeSessionRef,
    select,
    closeSelection,
  };
}

function useSyncInitialFormat(
  initialFormat: ExerciseFormat | undefined,
  format: ExerciseFormat | undefined,
  hasFormats: boolean,
  refs: AttemptRefs,
  setters: AttemptSetters
): void {
  const previousRef = useRef(initialFormat);
  const { activeRequestRef, activeSessionRef, pendingRef, requestRef } = refs;
  const { setExercise, setFormat, setIsModalOpen, setIsPending, setIsSessionStale, setMessage } = setters;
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
    setIsSessionStale(false);
    setExercise(undefined);
    setFormat(initialFormat);
    setIsModalOpen(!initialFormat && hasFormats);
  }, [
    activeRequestRef,
    activeSessionRef,
    format,
    hasFormats,
    initialFormat,
    pendingRef,
    requestRef,
    setExercise,
    setFormat,
    setIsModalOpen,
    setIsPending,
    setIsSessionStale,
    setMessage,
  ]);
}

// code-gauge-allow functionNcss -- Keeps the start-request deduplication, cancellation token, and cleanup together in one effect.
function useStartExerciseEffect(
  { mode, courseId, lectureId }: AttemptProps,
  format: ExerciseFormat | undefined,
  retryGeneration: number,
  refs: AttemptRefs,
  setters: AttemptSetters
): void {
  const { mutateAsync: start } = backendTrpcReact.startExercise.useMutation();
  const { activeGenerationKey, activeRequestRef, activeSessionRef, pendingRef, requestRef } = refs;
  const { setExercise, setIsModalOpen, setIsPending, setMessage } = setters;

  useEffect(() => {
    if (!format) return;
    let cancelled = false;
    let reloading = false;
    const requestId = ++activeRequestRef.current;
    const key = `${mode}:${courseId}:${lectureId}:${format}:${retryGeneration}`;
    activeGenerationKey.current = key;
    if (requestRef.current?.key !== key) {
      requestRef.current = {
        key,
        promise: requestStartExercise(
          start,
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
      .then((display) => {
        if (!isCurrent()) return display;
        reloading = applyStartResult(display, mode, format, {
          accept: (loaded) => {
            activeSessionRef.current = { sessionId: loaded.sessionId, problemFormat: loaded.problemFormat };
            setExercise(loaded);
            setIsModalOpen(false);
          },
          exhausted: (text) => {
            setMessage({ text, role: 'status' });
            setIsModalOpen(true);
          },
          unavailable: () => {
            setIsModalOpen(false);
            reloadPage();
          },
        });
        return display;
      })
      .catch(() => {
        if (!isCurrent()) return;
        setMessage({ text: '問題を取得できませんでした。', role: 'alert' });
        setIsModalOpen(true);
      })
      .finally(() => {
        if (!isCurrent() || reloading) return;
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
    format,
    lectureId,
    mode,
    pendingRef,
    requestRef,
    retryGeneration,
    setExercise,
    setIsModalOpen,
    setIsPending,
    setMessage,
    start,
  ]);
}

interface ExerciseActions {
  endExercise: (sessionId: number, problemFormat: ExerciseFormat) => Promise<void>;
  regularTransport: RegularExerciseTransport;
  completionActions: CompletionAction[];
  gradeCode: (problem: JavaProblemPresentation, code: string) => Promise<FillInBlankVerdict>;
}

function useExerciseActions(props: AttemptProps, state: AttemptState, back: () => void): ExerciseActions {
  const { mode, courseId, lectureId } = props;
  const { exercise, setExercise, setIsSessionStale, activeRequestRef, activeSessionRef } = state;
  const next = backendTrpcReact.nextExercise.useMutation();
  const end = backendTrpcReact.endExercise.useMutation();
  const submitCode = backendTrpcReact.submitExercise.useMutation();
  const submitRegular = backendTrpcReact.submitRegularExercise.useMutation();
  const switchRegular = backendTrpcReact.switchRegularExerciseToStep.useMutation();
  const isCurrentAttempt = (sessionId: number, problemFormat: ExerciseFormat): (() => boolean) =>
    createAttemptGuard(activeRequestRef, activeSessionRef, sessionId, problemFormat);
  const guardStale = <T,>(request: Promise<T>, isCurrent: () => boolean): Promise<T> =>
    detectStaleSession(request, isCurrent, () => setIsSessionStale(true));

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
      onStale: () => setIsSessionStale(true),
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
    completionActions: buildCompletionActions({
      exercise,
      endExercise,
      fetchNext,
      onNext: (display) => {
        activeSessionRef.current = { sessionId: display.sessionId, problemFormat: display.problemFormat };
        setExercise(display);
      },
    }),
    gradeCode: async (problem, code) => {
      if (!exercise || exercise.problemFormat === 'regular') throw new Error('No active code exercise');
      return await gradeInBrowser(problem, code, getCourseLanguage(courseId), (status) =>
        guardStale(
          submitCode.mutateAsync(
            buildCodeSubmissionInput(
              mode,
              { courseId, lectureId, sessionId: exercise.sessionId, code, status },
              exercise.problemFormat
            )
          ),
          isCurrentAttempt(exercise.sessionId, exercise.problemFormat)
        )
      );
    },
  };
}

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
        language={getCourseLanguage(courseId)}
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
        gradeCode={async (code) => await actions.gradeCode(exercise, code)}
        completionActions={actions.completionActions}
        completionMessage="正解です！次の問題へ進めます。"
        isCompleted={exercise.completed}
      />
    </VStack>
  );
};

async function requestStartExercise(
  start: ReturnType<typeof backendTrpcReact.startExercise.useMutation>['mutateAsync'],
  location: { courseId: string; lectureId: string; mode: ExerciseMode; format: ExerciseFormat },
  isCurrent: () => boolean
): Promise<StartResult> {
  return await requestExercise(
    (confirmation?: Confirmation) =>
      start({
        ...exerciseRequest(
          { courseId: location.courseId, lectureId: location.lectureId, ...modePayload(location.mode) },
          location.format
        ),
        ...(confirmation && { confirmation }),
      }),
    generateInBrowser,
    isCurrent
  );
}

function applyStartResult(
  display: StartResult,
  mode: ExerciseMode,
  format: ExerciseFormat,
  handlers: { accept: (display: Display) => void; exhausted: (message: string) => void; unavailable: () => void }
): boolean {
  if (!display) {
    handlers.exhausted(unavailableFormatMessage(format, mode));
    return false;
  }
  if ('status' in display) {
    handlers.unavailable();
    return true;
  }
  handlers.accept(display);
  return false;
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
  let display: StartResult;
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
  if (!display || 'status' in display) throw new Error('この授業回には現在出題できる問題がありません。');
  return display;
}

function buildCompletionActions({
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

const buildCodeSubmissionInput = (
  mode: ExerciseMode,
  base: { courseId: string; lectureId: string; sessionId: number; code: string; status: 'correct' | 'incorrect' },
  problemFormat: 'fillInBlank' | 'bugFix'
): Parameters<ReturnType<typeof backendTrpcReact.submitExercise.useMutation>['mutateAsync']>[0] =>
  mode === 'practice'
    ? { ...base, learningMode: 'practice', problemFormat }
    : { ...base, ...(problemFormat === 'bugFix' ? { problemFormat: 'bugFix' as const } : {}) };

const modePayload = (mode: ExerciseMode): { learningMode: 'practice' } | Record<string, never> =>
  mode === 'practice' ? { learningMode: 'practice' } : {};

const unavailableFormatMessage = (format: ExerciseFormat, mode: ExerciseMode): string => {
  const label = format === 'regular' ? '通常問題' : format === 'bugFix' ? 'バグ修正' : '穴埋め問題';
  const verb = mode === 'practice' ? '練習' : '出題';
  return `${label}は現在${verb}できません。もう一度お試しください。`;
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
