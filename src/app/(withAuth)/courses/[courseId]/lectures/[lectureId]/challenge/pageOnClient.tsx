'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { useAuthContextSelector } from '@/contexts/AuthContext';
import { backendTrpcReact } from '@/infrastructures/trpcBackend/client';
import { Center, Spinner, VStack } from '@/infrastructures/useClient/chakra';
import type {
  ExerciseDisplay,
  JavaProblemPresentation,
  JavaProblemSource,
} from '@/problems/fillInBlank/exerciseProblem';
import type { FillInBlankVerdict } from '@/problems/fillInBlank/grade';
import { gradeInBrowser } from '@/problems/fillInBlank/gradeInBrowser';
import { generateInBrowser } from '@/problems/generation/generateInBrowser';
import { requestExercise } from '@/problems/generation/offer';
import type { CourseId, ProblemId } from '@/problems/problemData';
import type { RegularExerciseDisplay } from '@/problems/regular/exerciseProblem';
import { useInstantiatedProblem } from '@/problems/useInstantiatedProblem';
import { isChallengeSessionStale } from '@/utils/problemSessionError';

import { FillInBlankBody } from '../problems/[problemId]/FillInBlankBody';
import { ProblemPageHeader } from '../problems/[problemId]/ProblemPageHeader';
import { ProblemPreparation } from '../problems/[problemId]/ProblemPreparation';
import { ReloadNotice } from '../problems/[problemId]/ReloadNotice';
import type { CompletionAction } from '../problems/[problemId]/ResultAlertDialog';
import { RegularExerciseBody } from '../RegularExerciseBody';
import { type ChallengeProblemFormat } from './ChallengeSelection';
import { ChallengeSelectionModal } from './ChallengeSelectionModal';

const modeFields = { practice: { learningMode: 'practice' }, challenge: {} } as const;

type Display = ExerciseDisplay | RegularExerciseDisplay;
interface Props {
  mode?: 'practice' | 'challenge';
  formats?: ChallengeProblemFormat[];
  initialFormat?: ChallengeProblemFormat;
}

export const ChallengePageOnClient: React.FC<Props> = ({ initialFormat, formats, mode = 'challenge' }) => {
  const { courseId, lectureId } = useParams<{ courseId: CourseId; lectureId: string }>();
  const userId = useAuthContextSelector((context) => context.currentUserId);
  if (!userId)
    return (
      <Center py={10}>
        <Spinner label="問題を準備しています" />
      </Center>
    );
  return (
    <ChallengeAttempt
      key={JSON.stringify([userId, courseId, lectureId, mode])}
      mode={mode}
      formats={formats}
      initialFormat={initialFormat}
      userId={userId}
      courseId={courseId}
      lectureId={lectureId}
    />
  );
};

const ChallengeAttempt: React.FC<Props & { userId: string; courseId: CourseId; lectureId: string }> = ({
  initialFormat,
  mode = 'challenge',
  formats,
  userId,
  courseId,
  lectureId,
}) => {
  const router = useRouter();
  const [exercise, setExercise] = useState<Display>();
  const [format, setFormat] = useState<ChallengeProblemFormat | undefined>(initialFormat);
  const [retryGeneration, setRetryGeneration] = useState(0);
  const [message, setMessage] = useState<{ text: string; role: 'alert' | 'status' }>();
  const [isModalOpen, setIsModalOpen] = useState(!initialFormat);
  const [isPending, setIsPending] = useState(false);
  const [isSessionStale, setIsSessionStale] = useState(false);
  const pendingRef = useRef(false);
  const requestRef = useRef<{ key: string; promise: Promise<Display | { status: 'noProblems' }> } | undefined>(
    undefined
  );
  const activeGenerationKey = useRef<string | undefined>(undefined);
  const activeRequestRef = useRef(0);
  const activeSessionRef = useRef<{ sessionId: number; problemFormat: ChallengeProblemFormat } | undefined>(undefined);
  const previousInitialFormatRef = useRef(initialFormat);
  const { mutateAsync: start } = backendTrpcReact.startExercise.useMutation();
  const next = backendTrpcReact.nextExercise.useMutation();
  const end = backendTrpcReact.endExercise.useMutation();
  const submitCode = backendTrpcReact.submitExercise.useMutation();
  const submitRegular = backendTrpcReact.submitRegularExercise.useMutation();
  const switchRegular = backendTrpcReact.switchRegularExerciseToStep.useMutation();
  const back = (): void => router.push(`/courses/${courseId}/lectures/${lectureId}`);

  useEffect(() => {
    if (initialFormat === previousInitialFormatRef.current) return;
    previousInitialFormatRef.current = initialFormat;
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
    setIsModalOpen(!initialFormat);
  }, [format, initialFormat]);

  useEffect(() => {
    if (!format) return;
    let cancelled = false;
    const requestId = ++activeRequestRef.current;
    const key = `${courseId}:${lectureId}:${format}:${retryGeneration}`;
    activeGenerationKey.current = key;
    if (requestRef.current?.key !== key) {
      requestRef.current = {
        key,
        promise: requestExercise(
          (confirmation) =>
            start({
              ...exerciseRequest({ courseId, lectureId, ...modeFields[mode] }, format),
              ...(confirmation && { confirmation }),
            }),
          generateInBrowser,
          () => activeGenerationKey.current === key
        ),
      };
    }
    pendingRef.current = true;
    // oxlint-disable-next-line react/set-state-in-effect -- synchronize UI with the active request
    setIsPending(true);
    const promise = requestRef.current.promise;
    void promise
      .then((display) => {
        if (cancelled || activeRequestRef.current !== requestId) return display;
        if ('status' in display) {
          setMessage({
            text: `${format === 'regular' ? '通常問題' : format === 'bugFix' ? 'バグ修正' : '穴埋め問題'}は現在出題できません。別の形式を選んでください。`,
            role: 'status',
          });
          setIsModalOpen(true);
          return display;
        }
        activeSessionRef.current = { sessionId: display.sessionId, problemFormat: display.problemFormat };
        setExercise(display);
        setIsModalOpen(false);
        return display;
      })
      .catch(() => {
        if (cancelled || activeRequestRef.current !== requestId) return;
        setMessage({ text: '問題を取得できませんでした。', role: 'alert' });
        setIsModalOpen(true);
      })
      .finally(() => {
        if (cancelled || activeRequestRef.current !== requestId) return;
        pendingRef.current = false;
        setIsPending(false);
      });
    return () => {
      cancelled = true;
      activeGenerationKey.current = undefined;
      activeRequestRef.current += 1;
      activeSessionRef.current = undefined;
    };
  }, [courseId, format, lectureId, retryGeneration, mode, start]);

  const select = (selected: ChallengeProblemFormat): void => {
    if (pendingRef.current) return;
    activeRequestRef.current += 1;
    activeSessionRef.current = undefined;
    pendingRef.current = true;
    setIsPending(true);
    setMessage(undefined);
    setIsSessionStale(false);
    setExercise(undefined);
    if (selected !== format) {
      setFormat(selected);
      router.push(`/courses/${courseId}/lectures/${lectureId}/${mode}?format=${selected}`);
    } else setRetryGeneration((generation) => generation + 1);
  };
  const closeSelection = (): void => {
    activeRequestRef.current += 1;
    activeSessionRef.current = undefined;
    requestRef.current = undefined;
    pendingRef.current = false;
    setIsPending(false);
    setIsModalOpen(false);
    setFormat(undefined);
    back();
  };
  const currentAttempt = (sessionId: number, problemFormat: ChallengeProblemFormat): (() => boolean) => {
    const generation = activeRequestRef.current;
    const session = activeSessionRef.current;
    return () =>
      activeRequestRef.current === generation &&
      activeSessionRef.current === session &&
      session?.sessionId === sessionId &&
      session.problemFormat === problemFormat;
  };
  const detectStaleSession = async <T,>(request: Promise<T>, isCurrent: () => boolean): Promise<T> => {
    try {
      return await request;
    } catch (error) {
      if (isCurrent() && isChallengeSessionStale(error)) setIsSessionStale(true);
      throw error;
    }
  };
  const endExercise = async (sessionId: number, problemFormat: ChallengeProblemFormat): Promise<void> => {
    try {
      await detectStaleSession(
        end.mutateAsync({
          courseId,
          lectureId,
          sessionId,
          problemFormat,
          ...modeFields[mode],
        }),
        currentAttempt(sessionId, problemFormat)
      );
    } catch {
      throw new Error('終了できませんでした。もう一度お試しください。');
    }
    back();
  };
  const fetchNext = async (sessionId: number, problemFormat: ChallengeProblemFormat): Promise<Display> => {
    const isCurrent = currentAttempt(sessionId, problemFormat);
    let display: Display | { status: 'noProblems' };
    try {
      display = await detectStaleSession(
        requestExercise(
          (confirmation) =>
            next.mutateAsync({
              ...exerciseRequest({ courseId, lectureId, sessionId, ...modeFields[mode] }, problemFormat),
              ...(confirmation && { confirmation }),
            }),
          generateInBrowser,
          isCurrent
        ),
        isCurrent
      );
    } catch {
      throw new Error('次の問題を取得できませんでした。');
    }
    if (!isCurrent()) throw new Error('Exercise request is no longer active');
    if ('status' in display) throw new Error('この授業回には現在出題できる問題がありません。');
    return display;
  };
  const nextCodeExercise = async (): Promise<void> => {
    if (!exercise || exercise.problemFormat === 'regular') throw new Error('次の問題を取得できませんでした。');
    const display = await fetchNext(exercise.sessionId, exercise.problemFormat);
    activeSessionRef.current = { sessionId: display.sessionId, problemFormat: display.problemFormat };
    setExercise(display);
  };
  const actions: CompletionAction[] = [
    {
      label: '終わる',
      onClick: async () => {
        if (!exercise || exercise.problemFormat === 'regular')
          throw new Error('終了できませんでした。ページを再読み込みしてください。');
        await endExercise(exercise.sessionId, exercise.problemFormat);
      },
    },
    { label: '次の問題へ', colorScheme: 'brand', onClick: nextCodeExercise },
  ];
  const gradeCode = async (problem: JavaProblemPresentation, code: string): Promise<FillInBlankVerdict> => {
    if (!exercise || exercise.problemFormat === 'regular') throw new Error('No active code exercise');
    const isCurrent = currentAttempt(exercise.sessionId, exercise.problemFormat);
    return await gradeInBrowser(problem, code, (status) =>
      detectStaleSession(
        submitCode.mutateAsync({
          ...modeFields[mode],
          courseId,
          lectureId,
          sessionId: exercise.sessionId,
          code,
          status,
          ...(exercise.problemFormat === 'bugFix' ? { problemFormat: 'bugFix' as const } : {}),
        }),
        isCurrent
      )
    );
  };

  if (isSessionStale) {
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
        formats={formats}
        mode={mode}
        isOpen={isModalOpen}
        isPending={isPending}
        message={message?.text}
        messageRole={message?.role}
        onClose={closeSelection}
        onSelect={select}
      />
      {!isModalOpen && !exercise && isPending && (
        <Center py={10}>
          <Spinner label="問題を準備しています" />
        </Center>
      )}
      {exercise?.problemFormat === 'regular' && format === 'regular' && (
        <RegularExerciseBody
          key={exercise.sessionId}
          courseId={courseId}
          lectureId={lectureId}
          display={exercise}
          mode={mode}
          back={async (sessionId) => await endExercise(sessionId, 'regular')}
          transport={{
            submit: async (input) =>
              await detectStaleSession(
                submitRegular.mutateAsync({ ...input, ...modeFields[mode] }),
                currentAttempt(input.sessionId, 'regular')
              ),
            switchToStep: async ({ sessionId }) =>
              await detectStaleSession(
                switchRegular.mutateAsync({
                  courseId,
                  lectureId,
                  sessionId,
                  ...modeFields[mode],
                }),
                currentAttempt(sessionId, 'regular')
              ),
            next: async ({ sessionId, problemFormat }) => {
              const value = await fetchNext(sessionId, problemFormat);
              if (value.problemFormat !== 'regular') throw new Error('次の問題を取得できませんでした。');
              activeSessionRef.current = { sessionId: value.sessionId, problemFormat: value.problemFormat };
              return value;
            },
          }}
        />
      )}
      {exercise && exercise.problemFormat !== 'regular' && exercise.problemFormat === format && (
        <VStack key={`${exercise.problemFormat}:${exercise.sessionId}`} align="stretch" spacing={4}>
          <ProblemPageHeader courseId={courseId} lectureId={lectureId} problemId={exercise.problemId as ProblemId} />
          <CodeProblem source={exercise}>
            {(problem) => (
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
                problem={{ ...problem, problemFormat: exercise.problemFormat }}
                gradeCode={async (code) => await gradeCode(problem, code)}
                completionActions={actions}
                completionMessage="正解です！次の問題へ進めます。"
                isCompleted={exercise.completed}
              />
            )}
          </CodeProblem>
        </VStack>
      )}
    </VStack>
  );
};

const exerciseRequest = <T extends object>(
  request: T,
  problemFormat: ChallengeProblemFormat
): T & ({ problemFormat: 'regular'; tracesInBrowser: true } | { problemFormat: 'fillInBlank' | 'bugFix' }) =>
  problemFormat === 'regular' ? { ...request, problemFormat, tracesInBrowser: true } : { ...request, problemFormat };

const CodeProblem: React.FC<{
  source: JavaProblemSource;
  children: (problem: JavaProblemPresentation) => React.ReactNode;
}> = ({ source, children }) => {
  const instantiation = useInstantiatedProblem('programTemplate' in source ? source : undefined);
  if ('displayProgram' in source) return children(source);
  return instantiation.status === 'ready' ? (
    children(instantiation.problem)
  ) : (
    <ProblemPreparation failed={instantiation.status === 'failed'} />
  );
};
