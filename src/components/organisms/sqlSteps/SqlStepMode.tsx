import { useState } from 'react';

import { Button, Heading, HStack, Text, VStack } from '@/infrastructures/useClient/chakra';
import type { SqlDataset } from '@/problems/sql/run';
import type { SqlStepPlan, SqlStepsAbsence } from '@/problems/sql/steps/plan';
import type { SqlProblem } from '@/problems/sql/types';
import { useSqlSteps } from '@/problems/sql/useSqlProblem';

/** What learners do in step mode, which its screen tells them first. */
const DESCRIPTIONS: Record<SqlProblem['kind'], string> = {
  chooseTable: 'SQL を 1 ステップずつ実行し、表がどう変化していくかを選択しましょう。',
  writeSql: 'やりたいことを 1 ステップずつ、SQL として組み立てましょう。',
};

const ABSENCE_TEXTS: Record<SqlStepsAbsence, string> = {
  noTables: '途中の表がないため、ステップ実行対象外です。',
  oneStep: 'この問題は 1 ステップで解けるため、ステップ実行は不要です。',
  unsupported: 'この問題は、ステップ実行モードの対象外です。',
};

interface Props {
  problem: SqlProblem;
  datasets: SqlDataset[];
  renderSteps: (plan: SqlStepPlan) => React.ReactNode;
  /** The usual way to answer, which step mode takes the place of. */
  children: React.ReactNode;
}

/** Lets learners switch between the usual way to answer and step mode, or tells them that the problem has no steps. */
export const SqlStepMode: React.FC<Props> = ({ problem, datasets, renderSteps, children }) => {
  const { data } = useSqlSteps(problem, datasets);
  const plan = typeof data === 'object' ? data : undefined;
  // Counts the starts of step mode, each of which begins at the first step; `undefined` in the usual mode.
  const [round, setRound] = useState<number>();

  if (!plan || round === undefined) {
    return (
      <>
        {plan && (
          <HStack flexWrap="wrap" spacing={3}>
            <Button colorScheme="brand" variant="outline" onClick={() => setRound(0)}>
              ステップ実行モード
            </Button>
            <Text color="gray.600" fontSize="sm">
              SQL の句を 1 つずつ、順番に解くこともできます。
            </Text>
          </HStack>
        )}
        {typeof data === 'string' && (
          <Text color="gray.600" fontSize="sm">
            {ABSENCE_TEXTS[data]}
          </Text>
        )}
        {children}
      </>
    );
  }
  return (
    <VStack align="stretch" spacing={5}>
      <VStack align="stretch" spacing={2}>
        <HStack flexWrap="wrap" justify="space-between">
          <Heading as="h2" size="md">
            ステップ実行モード
          </Heading>
          <HStack spacing={3}>
            <Button size="sm" variant="outline" onClick={() => setRound(round + 1)}>
              最初からやり直す
            </Button>
            <Button size="sm" variant="outline" onClick={() => setRound(undefined)}>
              通常の回答に戻る
            </Button>
          </HStack>
        </HStack>
        <Text>{DESCRIPTIONS[problem.kind]}</Text>
      </VStack>
      <VStack key={round} align="stretch">
        {renderSteps(plan)}
      </VStack>
    </VStack>
  );
};
