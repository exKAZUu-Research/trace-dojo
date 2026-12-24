'use client';

import { useParams, useRouter } from 'next/navigation';
import type React from 'react';
import { Suspense, useEffect, useId, useRef, useState } from 'react';
import { MdRedo, MdUndo } from 'react-icons/md';
import { useImmer } from 'use-immer';

import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  Box,
  Button,
  Card,
  Center,
  Flex,
  Heading,
  HStack,
  IconButton,
  VStack,
} from '@/infrastructures/useClient/chakra';
import { type CourseLanguage, languageNames } from '@/problems/courses/manifest';
import { type FillInBlankVerdict, INTERPRETER_FAILURE_DETAIL } from '@/problems/fillInBlank/grade';
import { type JavaDiagnostic, javaFeedbackSummary, readJavaDiagnostics } from '@/problems/fillInBlank/javaDiagnostics';
import {
  type JavaDraftContext,
  javaDraftKey,
  type JavaDraftRestoration,
  removeJavaDraft,
  restoreJavaDraft,
  saveJavaDraft,
} from '@/problems/fillInBlank/javaDraft';
import type { CourseId, ProblemId } from '@/problems/problemData';
import type { TurtleTrace } from '@/problems/trace';

import { BoardViewer } from './BoardViewer';
import { CodeEditor, type CodeEditorHandle, type EditorHistoryAvailability } from './CodeEditor';
import { JavaDiagnosticList } from './JavaDiagnosticList';
import { type CompletionAction, ResultAlertDialog } from './ResultAlertDialog';

interface Props {
  language: CourseLanguage;
  lastSubmittedCode?: string;
  draftContext: JavaDraftContext;
  problem: {
    problemFormat?: 'fillInBlank' | 'bugFix';
    displayProgram: string;
    finalBoard: string;
    finalTurtles: TurtleTrace[];
  };
  gradeCode: (code: string) => Promise<FillInBlankVerdict>;
  completionActions?: CompletionAction[];
  completionMessage?: string;
  isCompleted?: boolean;
}

export const FillInBlankBody: React.FC<Props> = (props) => {
  const baseline = props.problem.displayProgram.replaceAll(/\r\n?/g, '\n');
  const draftKey = javaDraftKey(props.draftContext);
  return (
    <DraftRestoration
      key={JSON.stringify([props.language, draftKey, baseline, Boolean(props.isCompleted)])}
      {...props}
      baseline={baseline}
      draftKey={draftKey}
    />
  );
};

const DraftRestoration: React.FC<Props & { baseline: string; draftKey: string }> = (props) => {
  const [restored, setRestored] = useImmer<JavaDraftRestoration | undefined>(undefined);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Browser storage is read only after hydration, before the editor mounts.
    setRestored(restoreJavaDraft(props.draftKey, props.baseline, Boolean(props.isCompleted), props.lastSubmittedCode));
  }, [props.baseline, props.draftKey, props.isCompleted, props.lastSubmittedCode, setRestored]);
  const pending = <Box as="output">コードを準備しています</Box>;
  if (!restored) return pending;
  return (
    <Suspense fallback={pending}>
      <EditingBody {...props} restored={restored} />
    </Suspense>
  );
};

const EditingBody: React.FC<Props & { baseline: string; draftKey: string; restored: JavaDraftRestoration }> = (
  props
) => {
  const params = useParams<{ courseId: CourseId; lectureId: string; problemId: ProblemId }>();
  const router = useRouter();
  const [code, setCode] = useState(props.restored.code);
  const [saveFailed, setSaveFailed] = useState(props.restored.failed);
  const completedRef = useRef(Boolean(props.isCompleted));
  const lastSubmittedCode = useRef(props.lastSubmittedCode);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [alert, setAlert] = useImmer<
    { title: string; message: string; isCompleted: boolean; diagnostics?: JavaDiagnostic[] } | undefined
  >(undefined);
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [history, setHistory] = useImmer<EditorHistoryAvailability>({ canUndo: false, canRedo: false });
  const [feedback, setFeedback] = useImmer<{ diagnostics: JavaDiagnostic[]; isStale: boolean } | undefined>(undefined);
  const feedbackHeadingId = useId();
  const revision = useRef(0);
  const request = useRef(0);
  useEffect(
    () => () => {
      request.current += 1;
    },
    []
  );
  const invalidate = (): void => {
    revision.current += 1;
    request.current += 1;
    setIsSubmitting(false);
    setFeedback((draft) => {
      if (draft) draft.isStale = true;
    });
  };
  const editor = useRef<CodeEditorHandle>(null);
  const cancelReset = useRef<HTMLButtonElement>(null);
  const resetButton = useRef<HTMLButtonElement>(null);
  const isIncomplete = code.trim() === '';
  const isCompleted = props.isCompleted || alert?.isCompleted === true;

  const isLocked = isSubmitting || isCompleted || Boolean(alert);
  const isEditorLocked = isLocked || isResetOpen;

  const handleSubmit = async (): Promise<void> => {
    if (isEditorLocked || isIncomplete) return;
    if (editor.current?.hasIncompletePlaceholders()) {
      setAlert({
        title: 'コードが未完成です',
        message: `【1】などの空欄を${languageNames[props.language]}のコードに書き換えてから提出してください。`,
        isCompleted: false,
      });
      return;
    }
    setFeedback(undefined);
    const token = ++request.current;
    const submittedRevision = revision.current;
    const isCurrent = (): boolean => token === request.current && submittedRevision === revision.current;
    setIsSubmitting(true);
    try {
      let result: FillInBlankVerdict;
      try {
        result = await props.gradeCode(code);
      } catch (error) {
        if (!isCurrent()) return;
        console.error(error);
        setAlert({
          title: '提出できませんでした',
          message: '通信に失敗しました。ネットワークの状態を確認して、もう一度提出してください。',
          isCompleted: false,
        });
        return;
      }
      if (!isCurrent()) return;
      switch (result.status) {
        case 'correct': {
          completedRef.current = true;
          setSaveFailed(!removeJavaDraft(props.draftKey));
          setAlert({
            title: '正解',
            message:
              props.completionMessage ??
              '正解です！この問題は完了です。問題一覧ページに戻りますので、次の問題に挑戦してください。',
            isCompleted: true,
          });
          break;
        }
        case 'incorrect': {
          if (props.draftContext.mode === 'ordinary') lastSubmittedCode.current = code;
          const diagnostics = result.detail.startsWith('Compile error')
            ? readJavaDiagnostics(result.diagnostics, code.split('\n').length)
            : undefined;
          if (diagnostics) setFeedback({ diagnostics, isStale: false });
          setAlert({
            title: '不正解',
            message: toIncorrectMessage(result.detail, props.language),
            diagnostics,
            isCompleted: false,
          });
          break;
        }
        case 'ungradable': {
          setAlert({
            title: '採点できませんでした',
            message: toUngradableMessage(result.detail),
            isCompleted: false,
          });
          break;
        }
      }
    } finally {
      if (isCurrent()) setIsSubmitting(false);
    }
  };

  return (
    <>
      <Flex alignItems="stretch" direction={{ base: 'column', lg: 'row' }} gap={6}>
        <VStack align="stretch" flexBasis={0} flexGrow={1} minW={0} spacing={4}>
          <VStack align="stretch" as={Card} overflow="hidden" spacing={0}>
            <VStack align="stretch" borderBottomWidth="1px" p={5}>
              <Heading size="md">問題</Heading>
              <Box>
                プログラムを実行した後の盤面と亀の位置・向きが「実行後の盤面」と一致するように、
                {languageNames[props.language]}
                のコードを編集して提出してください。
                {props.problem.problemFormat === 'bugFix'
                  ? 'プログラムには誤りが1か所あります。授業で学んだ構文や処理を確認して修正してください。プログラム全体を書き換えられます。'
                  : '【1】などの空欄を含め、プログラム全体を書き換えられます。'}
              </Box>
            </VStack>
          </VStack>

          <CodeEditor
            language={props.language}
            ref={editor}
            initialValue={props.restored.code}
            disabled={isEditorLocked}
            onChange={(value) => {
              invalidate();
              setCode(value);
              if (!completedRef.current)
                setSaveFailed(!saveJavaDraft(props.draftContext, props.baseline, value, lastSubmittedCode.current));
            }}
            onInvalidate={invalidate}
            diagnostics={feedback?.isStale ? undefined : feedback?.diagnostics}
            onHistoryChange={(availability) =>
              setHistory((draft) => {
                draft.canUndo = availability.canUndo;
                draft.canRedo = availability.canRedo;
              })
            }
          />
          {saveFailed && (
            <Box as="output">一時保存の処理に失敗しました。再読み込み前に必要なコードを控えてください。</Box>
          )}
          {feedback && (
            <Box as="section" aria-labelledby={feedbackHeadingId}>
              <Heading id={feedbackHeadingId} size="sm" mb={3}>
                {feedback.isStale ? '前回提出したコードの確認結果' : '提出したコードの確認結果'}
              </Heading>
              <Box as="output" display="block" aria-live="polite" mb={feedback.isStale ? 3 : 0}>
                {feedback.isStale &&
                  'これは前回提出したコードの確認結果です。修正を確認するには、もう一度提出してください。'}
              </Box>
              <JavaDiagnosticList diagnostics={feedback.diagnostics} />
            </Box>
          )}
          <VStack align="stretch" as={Card} p={5} spacing={3}>
            <HStack justify="flex-end" spacing={3}>
              <IconButton
                type="button"
                variant="outline"
                aria-label="元に戻す"
                title="元に戻す"
                icon={<MdUndo size={24} />}
                isDisabled={isEditorLocked || !history.canUndo}
                onClick={() => {
                  if (!isEditorLocked) editor.current?.undo();
                }}
              />
              <IconButton
                type="button"
                variant="outline"
                aria-label="やり直す"
                title="やり直す"
                icon={<MdRedo size={24} />}
                isDisabled={isEditorLocked || !history.canRedo}
                onClick={() => {
                  if (!isEditorLocked) editor.current?.redo();
                }}
              />
              <Button
                type="button"
                variant="outline"
                ref={resetButton}
                isDisabled={isEditorLocked}
                onClick={() => {
                  if (!isEditorLocked) setIsResetOpen(true);
                }}
              >
                リセット
              </Button>
              <Button
                colorScheme="brand"
                isDisabled={isIncomplete || isEditorLocked}
                isLoading={isSubmitting}
                onClick={() => void handleSubmit()}
              >
                提出
              </Button>
            </HStack>
          </VStack>
        </VStack>

        <VStack align="stretch" bgColor="gray.50" flexBasis={0} flexGrow={1} p={5} rounded="md" spacing={4}>
          <Heading size="md">実行後の盤面</Heading>
          <Center overflowX="auto" justifyContent="safe center">
            <BoardViewer board={props.problem.finalBoard} turtles={props.problem.finalTurtles} />
          </Center>
        </VStack>
      </Flex>

      <AlertDialog
        isOpen={isResetOpen}
        leastDestructiveRef={cancelReset}
        finalFocusRef={resetButton}
        onClose={() => setIsResetOpen(false)}
      >
        <AlertDialogOverlay>
          <AlertDialogContent>
            <AlertDialogHeader>コードをリセットしますか？</AlertDialogHeader>
            <AlertDialogBody>編集内容を問題の初期コードに戻します。</AlertDialogBody>
            <AlertDialogFooter>
              <Button ref={cancelReset} type="button" onClick={() => setIsResetOpen(false)}>
                キャンセル
              </Button>
              <Button
                type="button"
                colorScheme="red"
                ml={3}
                isDisabled={isLocked}
                onClick={() => {
                  if (isLocked) return;
                  invalidate();
                  setSaveFailed(
                    !saveJavaDraft(props.draftContext, props.baseline, props.baseline, lastSubmittedCode.current)
                  );
                  editor.current?.replace(props.baseline);
                  setIsResetOpen(false);
                }}
              >
                リセットする
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>

      <ResultAlertDialog
        {...(isCompleted && props.completionActions
          ? { actions: props.completionActions }
          : {
              onClose: () => {
                if (isCompleted) router.push(`/courses/${params.courseId}/lectures/${params.lectureId}`);
                else setAlert(undefined);
              },
            })}
        isOpen={Boolean(alert) || Boolean(props.isCompleted)}
        message={
          alert?.diagnostics ? (
            <Box whiteSpace="normal" maxH="60dvh" overflowY="auto">
              <Box as="p" mb={4}>
                {javaFeedbackSummary}
              </Box>
              <JavaDiagnosticList diagnostics={alert.diagnostics} />
              <Box as="p" mt={4}>
                閉じてコードを修正し、もう一度提出してください。
              </Box>
            </Box>
          ) : (
            (alert?.message ?? (props.isCompleted ? (props.completionMessage ?? '正解です！次の問題へ進めます。') : ''))
          )
        }
        title={alert?.title ?? (props.isCompleted ? '正解' : '')}
      />
    </>
  );
};

function toUngradableMessage(detail: string): string {
  return detail === INTERPRETER_FAILURE_DETAIL
    ? 'プログラムを実行する環境を読み込めませんでした。ページを再読み込みしてから、もう一度提出してください。'
    : '問題が切り替わったため、採点しませんでした。ページを再読み込みしてから、もう一度提出してください。';
}

function toIncorrectMessage(detail: string, language: CourseLanguage): string {
  if (detail.startsWith('Compile error')) return `${javaFeedbackSummary}入力したコードを見直してください。`;
  if (detail.startsWith('Time limit'))
    return 'プログラムが終了しませんでした。無限ループになっていないか確認してください。';
  if (detail.startsWith('The program threw an exception')) {
    return language === 'java'
      ? 'プログラムが実行中にエラーで停止しました。亀が盤面の外に出ていないか確認してください。'
      : 'プログラムが実行中にエラーで停止しました。変数や関数の使い方と、亀が盤面の外に出ていないかを確認してください。';
  }
  if (detail.startsWith('PHP printed a warning')) {
    return 'PHPの警告が出ました。宣言や代入をしていない変数やプロパティ、配列にない添字、整数が必要なところの小数などがないか確認してください。';
  }
  if (detail.startsWith('Bash reported an error')) {
    return '実行中にBashのエラーが出ました。コマンドや関数の名前、値を入れていない変数、計算式、引用符の書き方を確認してください。';
  }
  if (detail.includes('too much output')) {
    return 'プログラムを最後まで実行できませんでした。出力の量を減らしてください。';
  }
  return '実行結果が期待した盤面と異なります。もう一度考えてみましょう。';
}
