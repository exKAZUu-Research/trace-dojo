import { useState } from 'react';

import { Button, Heading, HStack, Text, VStack } from '@/infrastructures/useClient/chakra';
import type { SqlDataset } from '@/problems/sql/run';
import type { SqlStepPlan } from '@/problems/sql/steps/plan';
import type { SqlProblem } from '@/problems/sql/types';
import { useSqlSteps } from '@/problems/sql/useSqlProblem';

import { StepModeGuide } from './StepModeGuide';

interface Props {
  problem: SqlProblem;
  datasets: SqlDataset[];
  renderSteps: (plan: SqlStepPlan) => React.ReactNode;
  /** The usual way to answer, which step mode takes the place of. */
  children: React.ReactNode;
}

/** Lets learners switch between the usual way to answer and step mode, when the problem has steps. */
export const SqlStepMode: React.FC<Props> = ({ problem, datasets, renderSteps, children }) => {
  const plan = useSqlSteps(problem, datasets).data?.plan;
  // Counts the starts of step mode, each of which begins at the first step; `undefined` in the usual mode.
  const [round, setRound] = useState<number>();
  const [isGuideOpen, setIsGuideOpen] = useState(false);

  if (!plan || round === undefined) {
    return (
      <>
        {plan && (
          <HStack flexWrap="wrap" spacing={3}>
            <Button
              colorScheme="brand"
              variant="outline"
              onClick={() => {
                setRound(0);
                setIsGuideOpen(true);
              }}
            >
              ステップ実行モード
            </Button>
            <Text color="gray.600" fontSize="sm">
              SQL の句を 1 つずつ、順番に解くこともできます。
            </Text>
          </HStack>
        )}
        {children}
      </>
    );
  }
  return (
    <VStack align="stretch" spacing={5}>
      <StepModeGuide isOpen={isGuideOpen} kind={problem.kind} plan={plan} onClose={() => setIsGuideOpen(false)} />
      <HStack flexWrap="wrap" justify="space-between">
        <Heading as="h2" size="md">
          ステップ実行モード
        </Heading>
        <HStack flexWrap="wrap" spacing={3}>
          <Button size="sm" variant="outline" onClick={() => setIsGuideOpen(true)}>
            画面の説明
          </Button>
          <Button size="sm" variant="outline" onClick={() => setRound(round + 1)}>
            最初からやり直す
          </Button>
          <Button size="sm" variant="outline" onClick={() => setRound(undefined)}>
            通常の回答に戻る
          </Button>
        </HStack>
      </HStack>
      <VStack key={round} align="stretch">
        {renderSteps(plan)}
      </VStack>
    </VStack>
  );
};
