'use client';

import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { MAX_CHALLENGE_COUNT } from '@/constants';
import { useDisclosure } from '@/infrastructures/useClient/chakra';
import type { BrowserReadyLanguage } from '@/interpreter/browserReadyInterpreters';
import type { InstantiatedProblem } from '@/problems/instantiateTemplate';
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
  /** What the learner is told to do after solving the problem. */
  completionGuide: string;
  /** Counts the incorrect submissions before the current one. */
  countIncorrectSubmissions: () => number | Promise<number>;
  recordSubmission: (isCorrect: boolean, isCompleted: boolean) => void | Promise<void>;
  moveToStep: (traceItemIndex: number) => void | Promise<void>;
  /** Called when the learner closes the dialog that tells the problem is solved. */
  onCompletionClosed?: () => void;
}

/** A tracing problem that a learner answers as a whole first and then, after too many mistakes, step by step. */
export const RegularProblemBody: React.FC<Props> = ({
  problem,
  programmingLanguageId,
  problemType,
  traceItemIndex,
  adminPreviousIndex,
  isCompleted: isAlreadyCompleted = false,
  completionGuide,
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

  const { isOpen: isAlertOpen, onClose: onAlertClose, onOpen: onAlertOpen } = useDisclosure();
  const turtleGraphicsRef = useRef<TurtleGraphicsHandle>(null);

  const [alertTitle, setAlertTitle] = useState('');
  const [alertMessage, setAlertMessage] = useState('');
  const [postAlertAction, setPostAlertAction] = useState<() => void>();

  const openAlertDialog = useCallback(
    (title: string, message: string, action?: () => void): void => {
      setAlertTitle(title);
      setAlertMessage(message);
      setPostAlertAction(() => action);
      onAlertOpen();
    },
    [onAlertOpen]
  );

  const handleSubmit = async (): Promise<void> => {
    if (isAlreadyCompleted || isAlertOpen || !turtleGraphicsRef.current) return;

    const gradingResult = turtleGraphicsRef.current.gradeAnswers();
    const isCorrect = gradingResult.status === 'correct';
    const incorrectLocationText = gradingResult.incorrectLocations.join('、');

    switch (problemType) {
      case 'executionResult': {
        if (!isCorrect) {
          const incorrectCount = (await countIncorrectSubmissions()) + 1;
          await recordSubmission(false, false);
          if (incorrectCount < MAX_CHALLENGE_COUNT) {
            openAlertDialog(
              '不正解',
              `${incorrectLocationText}に誤りがあります。あと${MAX_CHALLENGE_COUNT - incorrectCount}回間違えたら、ステップ実行モードに移ります。一発正解を目指しましょう！`
            );
          } else {
            await moveToStep(1);
            openAlertDialog(
              '不正解',
              `${incorrectLocationText}に誤りがあります。${MAX_CHALLENGE_COUNT}回間違えたので、ステップ実行モードに移ります。ステップごとに問題を解いてください。`
            );
          }
        } else {
          await recordSubmission(true, true);
          openAlertDialog('正解', `一発正解です！この問題は完了です。${completionGuide}`, onCompletionClosed);
        }
        break;
      }
      case 'step': {
        const isLastStep = currentTraceItemIndex === problem.traceItems.length - 1;
        await recordSubmission(isCorrect, isCorrect && isLastStep);
        if (!isCorrect) {
          openAlertDialog(
            '不正解',
            `${incorrectLocationText}に誤りがあります。もう一度解答してみましょう。${gradingResult.hintText}`
          );
          setViewingTraceItemIndex(previousTraceItemIndex);
        } else if (isLastStep) {
          openAlertDialog('正解', `正解です。この問題は完了です。${completionGuide}`, onCompletionClosed);
        } else {
          await moveToStep(currentTraceItemIndex + 1);
          openAlertDialog('正解', '正解です。次のステップに進みます。');
        }
        break;
      }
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
      <ResultAlertDialog
        isOpen={isAlertOpen}
        title={alertTitle}
        message={alertMessage}
        onClose={() => {
          postAlertAction?.();
          onAlertClose();
        }}
      />
    </>
  );
};
