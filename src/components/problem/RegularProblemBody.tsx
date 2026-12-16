'use client';

import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { MAX_CHALLENGE_COUNT } from '@/constants';
import { useDisclosure } from '@/infrastructures/useClient/chakra';
import type { BrowserReadyLanguage } from '@/interpreter/browserReadyInterpreters';
import type { InstantiatedProblem } from '@/problems/instantiateTemplate';
import type { RegularGradingResult } from '@/problems/regular/grade';
import type { ProblemType } from '@/types';

import type { TurtleGraphicsHandle } from './BoardEditor';
import { BoardEditor } from './BoardEditor';
import { deriveRegularProblemView, RegularProblemPresentation } from './RegularProblemPresentation';
import { ResultAlertDialog } from './ResultAlertDialog';

interface Props {
  problem: InstantiatedProblem;
  programmingLanguageId: BrowserReadyLanguage;
  problemType: ProblemType;
  traceItemIndex: number;
  adminPreviousIndex?: boolean;
  isCompleted?: boolean;
  /** Counts the incorrect submissions before the current one. */
  countIncorrectSubmissions: () => number | Promise<number>;
  recordSubmission: (isCorrect: boolean, isCompleted: boolean) => void | Promise<void>;
  moveToStep: (traceItemIndex: number) => void | Promise<void>;
  /** Called when the learner closes the dialog that tells the problem is solved; it must open the problem list. */
  onCompletionClosed: () => void;
}

const COMPLETION_GUIDE = '問題一覧ページに戻りますので、次の問題に挑戦してください。';

// code-gauge-allow functionCognitiveComplexity -- Each mode's submission reads top to bottom; splitting it further would only pass the same props around.
// code-gauge-allow functionNcss -- Each mode's submission reads top to bottom; splitting it further would only pass the same props around.
/** A tracing problem that a learner answers as a whole first and then, after too many mistakes, step by step. */
export const RegularProblemBody: React.FC<Props> = ({
  problem,
  programmingLanguageId,
  problemType,
  traceItemIndex,
  adminPreviousIndex,
  isCompleted: isAlreadyCompleted = false,
  countIncorrectSubmissions,
  recordSubmission,
  moveToStep,
  onCompletionClosed,
}) => {
  const view = useMemo(
    () => deriveRegularProblemView(problem, problemType, traceItemIndex, adminPreviousIndex),
    [problem, problemType, traceItemIndex, adminPreviousIndex]
  );
  const { currentTraceItemIndex, previousTraceItemIndex, currentVariables, initialVariables } = view;

  const [viewingTraceItemIndex, setViewingTraceItemIndex] = useState(previousTraceItemIndex);
  useEffect(() => {
    setViewingTraceItemIndex(previousTraceItemIndex);
  }, [previousTraceItemIndex]);

  const turtleGraphicsRef = useRef<TurtleGraphicsHandle>(null);

  const { isAlertOpen, openAlertDialog, alertDialogProps } = useResultAlert();

  const handleSubmit = async (): Promise<void> => {
    if (isAlreadyCompleted || isAlertOpen || !turtleGraphicsRef.current) return;

    const gradingResult = turtleGraphicsRef.current.gradeAnswers();
    await (problemType === 'executionResult' ? submitExecutionResult(gradingResult) : submitStep(gradingResult));
  };

  const submitExecutionResult = async ({ status, incorrectLocations }: RegularGradingResult): Promise<void> => {
    const previousIncorrectCount = await countIncorrectSubmissions();
    if (status === 'correct') {
      await recordSubmission(true, true);
      const praise = previousIncorrectCount === 0 ? '一発正解です！' : '正解です。';
      openAlertDialog('正解', `${praise}この問題は完了です。${COMPLETION_GUIDE}`, onCompletionClosed);
      return;
    }

    const incorrectCount = previousIncorrectCount + 1;
    await recordSubmission(false, false);
    const mistakeText = `${incorrectLocations.join('、')}に誤りがあります。`;
    if (incorrectCount < MAX_CHALLENGE_COUNT) {
      openAlertDialog(
        '不正解',
        `${mistakeText}あと${MAX_CHALLENGE_COUNT - incorrectCount}回間違えたら、ステップ実行モードに移ります。一発正解を目指しましょう！`
      );
      return;
    }
    await moveToStep(1);
    openAlertDialog(
      '不正解',
      `${mistakeText}${MAX_CHALLENGE_COUNT}回間違えたので、ステップ実行モードに移ります。ステップごとに問題を解いてください。`
    );
  };

  const submitStep = async ({ status, incorrectLocations, hintText }: RegularGradingResult): Promise<void> => {
    const isCorrect = status === 'correct';
    const isLastStep = currentTraceItemIndex === problem.traceItems.length - 1;
    await recordSubmission(isCorrect, isCorrect && isLastStep);
    if (!isCorrect) {
      openAlertDialog(
        '不正解',
        `${incorrectLocations.join('、')}に誤りがあります。もう一度解答してみましょう。${hintText}`
      );
      setViewingTraceItemIndex(previousTraceItemIndex);
    } else if (isLastStep) {
      openAlertDialog('正解', `正解です。この問題は完了です。${COMPLETION_GUIDE}`, onCompletionClosed);
    } else {
      await moveToStep(currentTraceItemIndex + 1);
      openAlertDialog('正解', '正解です。次のステップに進みます。');
    }
  };

  return (
    <>
      <RegularProblemPresentation
        problem={problem}
        programmingLanguageId={programmingLanguageId}
        view={view}
        viewingTraceItemIndex={viewingTraceItemIndex}
        setViewingTraceItemIndex={setViewingTraceItemIndex}
        editor={
          <BoardEditor
            ref={turtleGraphicsRef}
            currentTraceItemIndex={currentTraceItemIndex}
            currentVariables={currentVariables}
            handleSubmit={async () => {
              try {
                await handleSubmit();
              } catch (error) {
                console.error(error);
                openAlertDialog(
                  '提出できませんでした',
                  '通信に失敗しました。ネットワークの状態を確認して、もう一度提出してください。'
                );
              }
            }}
            initialVariables={initialVariables}
            previousTraceItemIndex={previousTraceItemIndex}
            isDisabled={isAlreadyCompleted}
            problem={problem}
            programmingLanguageId={programmingLanguageId}
            problemType={problemType}
          />
        }
      />
      <ResultAlertDialog {...alertDialogProps} />
    </>
  );
};

function useResultAlert(): {
  isAlertOpen: boolean;
  openAlertDialog: (title: string, message: string, postAlertAction?: () => void) => void;
  alertDialogProps: { isOpen: boolean; title: string; message: string; onClose: () => void };
} {
  const { isOpen, onClose, onOpen } = useDisclosure();
  const [alert, setAlert] = useState<{ title: string; message: string; postAlertAction?: () => void }>({
    title: '',
    message: '',
  });
  return {
    isAlertOpen: isOpen,
    openAlertDialog: (title, message, postAlertAction) => {
      setAlert({ title, message, postAlertAction });
      onOpen();
    },
    alertDialogProps: {
      isOpen,
      title: alert.title,
      message: alert.message,
      onClose: () => {
        alert.postAlertAction?.();
        onClose();
      },
    },
  };
}
