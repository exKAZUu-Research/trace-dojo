'use client';

import { useMemo, useRef, useState } from 'react';
import { useImmer } from 'use-immer';

import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  Button,
  Text,
} from '@/infrastructures/useClient/chakra';
import { practiceIdToDefinition } from '@/problems/practice/definitions';
import type { CourseId, ProblemId } from '@/problems/problemData';
import { getCourseLanguage } from '@/problems/problemData';
import type { RegularExerciseDisplay, RegularExerciseState } from '@/problems/regular/exerciseProblem';
import { useInstantiatedProblem } from '@/problems/useInstantiatedProblem';

import { BoardEditor, type TurtleGraphicsHandle } from './problems/[problemId]/BoardEditor';
import { ProblemPageHeader } from './problems/[problemId]/ProblemPageHeader';
import { ProblemPreparation } from './problems/[problemId]/ProblemPreparation';
import {
  deriveRegularProblemView,
  RegularProblemPresentation,
} from './problems/[problemId]/RegularProblemPresentation';
import { ResultAlertDialog } from './problems/[problemId]/ResultAlertDialog';

export type ExerciseMode = 'challenge' | 'practice';
interface SubmitInput {
  courseId: string;
  lectureId: string;
  sessionId: number;
  requestId: string;
  context: { problemType: 'executionResult' | 'step'; traceItemIndex: number };
  isCorrect: boolean;
  isLastStep: boolean;
}
export interface RegularExerciseTransport {
  submit: (input: SubmitInput) => Promise<RegularExerciseState>;
  switchToStep: (input: { sessionId: number }) => Promise<RegularExerciseState>;
  next: (input: { sessionId: number; problemFormat: 'regular' }) => Promise<RegularExerciseDisplay>;
}
interface Props {
  mode: ExerciseMode;
  courseId: string;
  lectureId: string;
  display: RegularExerciseDisplay;
  transport: RegularExerciseTransport;
  back: (sessionId: number) => void | Promise<void>;
}

export const RegularExerciseBody: React.FC<Props> = (props) => (
  <RegularExerciseSession
    key={`${props.mode}:${props.courseId}:${props.lectureId}:${props.display.sessionId}`}
    {...props}
  />
);

// code-gauge-allow functionCognitiveComplexity -- Keeps the shared session state and its rendering together; splitting it would only relocate complexity.
// code-gauge-allow functionNcss -- Keeps the shared session state and its rendering together; splitting it would only relocate complexity.
const RegularExerciseSession: React.FC<Props> = ({
  mode,
  courseId,
  lectureId,
  display: initialDisplay,
  transport,
  back,
}) => {
  const [display, setDisplay] = useState(initialDisplay);
  const [alert, setAlert] = useState<{ title: string; message: string }>();
  const [switchOpen, setSwitchOpen] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<{ context: string; id: string } | undefined>(undefined);
  const editor = useRef<TurtleGraphicsHandle>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [viewing, setViewing] = useImmer<{ contextKey: string; index: number } | undefined>(undefined);
  const instantiation = useInstantiatedProblem({ ...display, language: getCourseLanguage(courseId) });
  const problem = instantiation.status === 'ready' ? instantiation.problem : undefined;
  // The editor resets its draft whenever the view's variables change identity.
  const view = useMemo(
    () => problem && deriveRegularProblemView(problem, display.problemType, display.traceItemIndex),
    [problem, display.problemType, display.traceItemIndex]
  );
  const header = { mode, courseId, lectureId, problemId: display.problemId };
  if (!problem || !view)
    return (
      <>
        <ExerciseHeader {...header} />
        <ProblemPreparation failed={instantiation.status === 'failed'} />
      </>
    );

  const { currentTraceItemIndex: currentIndex, previousTraceItemIndex: previousIndex } = view;
  const contextKey = `${display.sessionId}:${display.problemId}:${display.seed}:${display.problemType}:${currentIndex}`;
  // A viewing position chosen for an earlier step or problem falls back to the current step's previous trace item.
  const viewingIndex = viewing?.contextKey === contextKey ? viewing.index : previousIndex;
  const setViewingIndex: React.Dispatch<React.SetStateAction<number>> = (action) =>
    setViewing((prev) => {
      const index = prev?.contextKey === contextKey ? prev.index : previousIndex;
      return { contextKey, index: typeof action === 'function' ? action(index) : action };
    });

  const submit = async (): Promise<void> => {
    if (display.completed || alert || switchOpen || !editor.current) return;
    const grading = editor.current.gradeAnswers();
    const isCorrect = grading.status === 'correct';
    const requestKey = `${contextKey}:${isCorrect}`;
    if (request.current?.context !== requestKey) request.current = { context: requestKey, id: crypto.randomUUID() };
    try {
      const result = await transport.submit({
        courseId,
        lectureId,
        sessionId: display.sessionId,
        requestId: request.current.id,
        context: { problemType: display.problemType, traceItemIndex: display.traceItemIndex },
        isCorrect,
        isLastStep: display.traceItemIndex >= problem.traceItems.length - 1,
      });
      request.current = undefined;
      if (!isCorrect) {
        setAlert({
          title: '不正解',
          message: `${grading.incorrectLocations.join('、')}に誤りがあります。もう一度解答してみましょう。${grading.hintText}`,
        });
        return;
      }
      setDisplay({ ...result, programTemplate: display.programTemplate });
      if (!result.completed) setAlert({ title: '正解', message: '正解です。次のステップに進みます。' });
    } catch {
      setAlert({ title: '提出できませんでした', message: '通信に失敗しました。もう一度提出してください。' });
    }
  };
  const switchMode = async (): Promise<void> => {
    if (display.completed) return;
    try {
      const next = await transport.switchToStep({
        sessionId: display.sessionId,
      });
      setDisplay({ ...next, programTemplate: display.programTemplate });
      setSwitchOpen(false);
      setError('');
    } catch {
      setSwitchOpen(false);
      setError('切り替えに失敗しました。下書きは保持されています。');
    }
  };
  const nextProblem = async (): Promise<void> => {
    const next = await transport.next({
      sessionId: display.sessionId,
      problemFormat: 'regular',
    });
    setAlert(undefined);
    setSwitchOpen(false);
    setError('');
    request.current = undefined;
    setDisplay(next);
  };
  return (
    <>
      <ExerciseHeader
        {...header}
        actions={
          display.problemType === 'executionResult' && !display.completed ? (
            <Button colorScheme="blue" variant="outline" onClick={() => setSwitchOpen(true)}>
              ステップ実行モードに移る
            </Button>
          ) : undefined
        }
      />
      {error && (
        <Text role="alert" color="red.600">
          {error}
        </Text>
      )}
      <RegularProblemPresentation
        enableSyntaxHints
        problem={problem}
        view={view}
        viewingTraceItemIndex={viewingIndex}
        setViewingTraceItemIndex={setViewingIndex}
        editor={
          <BoardEditor
            key={contextKey}
            ref={editor}
            currentTraceItemIndex={currentIndex}
            currentVariables={view.currentVariables}
            initialVariables={view.initialVariables}
            previousTraceItemIndex={previousIndex}
            problem={problem}
            problemType={display.problemType}
            isDisabled={display.completed}
            handleSubmit={submit}
          />
        }
      />
      <ResultAlertDialog
        isOpen={Boolean(alert)}
        message={alert?.message ?? ''}
        title={alert?.title ?? ''}
        onClose={() => {
          setAlert(undefined);
        }}
      />
      <ResultAlertDialog
        key={display.sessionId}
        isOpen={display.completed}
        message="正解です！次の問題へ進めます。"
        title="正解"
        actions={[
          { label: '終わる', onClick: () => back(display.sessionId) },
          { label: '次の問題へ', colorScheme: 'brand', onClick: nextProblem },
        ]}
      />
      <AlertDialog isOpen={switchOpen} leastDestructiveRef={cancelRef} onClose={() => setSwitchOpen(false)}>
        <AlertDialogOverlay>
          <AlertDialogContent>
            <AlertDialogHeader>ステップ実行モードへ切り替えますか？</AlertDialogHeader>
            <AlertDialogBody>現在の下書きはリセットされます。</AlertDialogBody>
            <AlertDialogFooter>
              <Button ref={cancelRef} onClick={() => setSwitchOpen(false)}>
                キャンセル
              </Button>
              <Button colorScheme="brand" onClick={() => void switchMode()}>
                切り替える
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </>
  );
};

const ExerciseHeader: React.FC<{
  mode: ExerciseMode;
  courseId: string;
  lectureId: string;
  problemId: string;
  actions?: React.ReactNode;
}> = ({ mode, courseId, lectureId, problemId, actions }) => (
  <ProblemPageHeader
    courseId={courseId as CourseId}
    lectureId={lectureId}
    {...(mode === 'practice' && practiceIdToDefinition[problemId]
      ? { title: practiceIdToDefinition[problemId].title }
      : { problemId: problemId as ProblemId })}
    actions={actions}
  />
);
