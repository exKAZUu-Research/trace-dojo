'use client';

import type { Dispatch, ReactNode, SetStateAction } from 'react';

import { Box, Card, Flex, Heading, HStack, Tag, VStack } from '@/infrastructures/useClient/chakra';
import { formatTraceValue } from '@/problems/formatTraceValue';
import type { InstantiatedProblem } from '@/problems/instantiateTemplate';
import type { TraceItemVariable } from '@/problems/trace';
import type { ProblemType } from '@/types';

import { SyntaxHighlighter } from './SyntaxHighlighter';
import { TraceViewer } from './TraceViewer';

export interface RegularProblemView {
  problemType: ProblemType;
  currentTraceItemIndex: number;
  previousTraceItemIndex: number;
  currentVariables: TraceItemVariable;
  initialVariables: Record<string, string>;
}

interface Props {
  problem: InstantiatedProblem;
  view: RegularProblemView;
  viewingTraceItemIndex: number;
  setViewingTraceItemIndex: Dispatch<SetStateAction<number>>;
  editor: ReactNode;
  enableSyntaxHints?: boolean;
}

export const RegularProblemPresentation: React.FC<Props> = ({
  problem,
  view,
  viewingTraceItemIndex,
  setViewingTraceItemIndex,
  editor,
  enableSyntaxHints = false,
}) => (
  <>
    <Flex alignItems="stretch" gap={6}>
      <VStack align="stretch" flexBasis={0} flexGrow={1} minW={0} spacing={4}>
        <VStack align="stretch" as={Card} overflow="hidden" spacing={0}>
          <VStack align="stretch" borderBottomWidth="1px" p={5}>
            <HStack justifyContent="space-between">
              <Heading size="md">問題</Heading>
              {view.problemType === 'step' && (
                <Tag colorScheme="brand" fontWeight="bold" size="sm" variant="solid">
                  ステップ実行モード
                </Tag>
              )}
            </HStack>
            <Box>
              {view.problemType === 'step' && view.previousTraceItemIndex >= 1 && (
                <>
                  画面下部にある
                  <Box as="span" bgColor="orange.100" px={0.5} rounded="sm">
                    {problem.traceItems[view.previousTraceItemIndex].line}行目
                  </Box>
                  を実行した後の盤面と変数の一覧表を参考に、
                </>
              )}
              <Box as="span" fontWeight="bold">
                {view.problemType === 'executionResult' ? (
                  'プログラムを実行した後'
                ) : (
                  <>
                    <Box as="span" border="2px solid #f56565" px={0.5} rounded="sm">
                      {problem.traceItems[view.currentTraceItemIndex].line}行目
                    </Box>
                    を実行した後
                  </>
                )}
              </Box>
              の盤面{Object.keys(view.initialVariables).length > 0 ? 'と、変数に記録されている値の一覧表' : ''}
              を作成し、提出ボタンを押してください。
            </Box>
          </VStack>
        </VStack>
        <SyntaxHighlighter
          code={problem.displayProgram}
          enableSyntaxHints={enableSyntaxHints}
          programmingLanguageId={problem.language}
          callerLines={
            view.problemType === 'step' ? problem.traceItems[view.currentTraceItemIndex].callLines : undefined
          }
          currentFocusLine={
            view.problemType === 'step' ? problem.traceItems[view.currentTraceItemIndex].line : undefined
          }
          previousFocusLine={view.problemType === 'step' ? problem.traceItems[viewingTraceItemIndex].line : undefined}
        />
      </VStack>
      <VStack align="stretch" bgColor="gray.50" flexBasis={0} flexGrow={1} spacing="4">
        {editor}
      </VStack>
    </Flex>
    {view.problemType === 'step' && view.previousTraceItemIndex >= 1 && (
      <TraceViewer
        currentTraceItemIndex={view.currentTraceItemIndex}
        previousTraceItemIndex={view.previousTraceItemIndex}
        problem={problem}
        setViewingTraceItemIndex={setViewingTraceItemIndex}
        viewingTraceItemIndex={viewingTraceItemIndex}
      />
    )}
  </>
);

const commonAnswerTypes = ['number', 'bigint', 'string'];

export const deriveRegularProblemView = (
  problem: InstantiatedProblem,
  problemType: ProblemType,
  traceItemIndex: number,
  adminPreviousIndex = false
): RegularProblemView => {
  if (problem.traceItems.length === 0) throw new Error('問題の実行トレースがありません。');
  const currentTraceItemIndex =
    problemType === 'executionResult'
      ? problem.traceItems.length - 1
      : // The definition may have changed after the session stored this index.
        Math.min(traceItemIndex, problem.traceItems.length - 1);
  const previousTraceItemIndex =
    problemType === 'executionResult'
      ? 0
      : adminPreviousIndex
        ? Math.min(traceItemIndex - 1, problem.traceItems.length - 1)
        : currentTraceItemIndex - 1;
  if (previousTraceItemIndex < 0) throw new Error('ステップ問題の実行トレースが不足しています。');
  const currentVariables =
    problemType === 'executionResult' ? problem.finalVars : problem.traceItems[currentTraceItemIndex].vars;
  return {
    problemType,
    currentTraceItemIndex,
    previousTraceItemIndex,
    currentVariables,
    initialVariables: getInitialVariables(
      problemType,
      problem,
      previousTraceItemIndex,
      currentTraceItemIndex,
      currentVariables
    ),
  };
};

const getInitialVariables = (
  problemType: ProblemType,
  { language, traceItems }: InstantiatedProblem,
  previousIndex: number,
  currentIndex: number,
  current: TraceItemVariable
): Record<string, string> => {
  const answerTypes = language === 'java' ? commonAnswerTypes : [...commonAnswerTypes, 'boolean'];
  const previousValue = (index: number, key: string): string =>
    formatTraceValue(traceItems[index].vars[key] ?? '', language);
  // A local of the other function may have the global's name.
  const isSharedGlobal = (key: string): boolean =>
    [previousIndex, currentIndex].every((index) => traceItems[index].globalNames?.includes(key));
  let adjustedPreviousIndex = previousIndex;
  let emptyNonGlobals = false;
  if (problemType === 'step') {
    const depth = traceItems[currentIndex].callLines.length;
    while (adjustedPreviousIndex > 0 && depth !== traceItems[adjustedPreviousIndex].callLines.length) {
      if (depth > traceItems[adjustedPreviousIndex].callLines.length) {
        emptyNonGlobals = true;
        break;
      }
      adjustedPreviousIndex -= 1;
    }
    emptyNonGlobals ||=
      traceItems[currentIndex].callLines.at(-1) !== traceItems[adjustedPreviousIndex].callLines.at(-1);
  }
  return Object.fromEntries(
    Object.entries(current)
      .filter(([, value]) => answerTypes.includes(typeof value))
      .map(([key]) => {
        const first = key.slice(0, 1);
        const isClassVariable = first === first.toUpperCase() && first !== first.toLowerCase();
        if (isClassVariable || isSharedGlobal(key)) return [key, previousValue(previousIndex, key)];
        if (emptyNonGlobals) return [key, ''];
        return [key, previousValue(adjustedPreviousIndex, key)];
      })
  );
};
