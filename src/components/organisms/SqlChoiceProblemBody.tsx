'use client';

import { type Updater, useImmer } from 'use-immer';

import { SqlOutcomeView } from '@/components/molecules/SqlOutcomeView';
import { SqlSource } from '@/components/molecules/SqlSource';
import { Heading, SimpleGrid, VStack } from '@/infrastructures/useClient/chakra';
import type { SqlChoice, SqlDataset } from '@/problems/sql/run';
import type { SqlChoiceProblem } from '@/problems/sql/types';
import { useSqlChoices, useSqlDatasets } from '@/problems/sql/useSqlProblem';

import { type ChoosingState, SqlChoices, UNANSWERED } from './SqlChoices';
import { SqlProblemPreparation } from './SqlProblemPreparation';
import { SqlStepChoosing } from './sqlSteps/SqlStepChoosing';
import { SqlStepMode } from './sqlSteps/SqlStepMode';

interface Props {
  problem: SqlChoiceProblem;
  /** Called when the correct table is chosen. */
  onSolved?: () => void;
}

export const SqlChoiceProblemBody: React.FC<Props> = ({ problem, onSolved }) => {
  const datasets = useSqlDatasets(problem);
  const choices = useSqlChoices(problem, datasets.data);
  // Kept here because step mode takes the place of `Choosing`, which learners come back to.
  const [state, setState] = useImmer(UNANSWERED);

  if (!datasets.data || !choices.data) return <SqlProblemPreparation error={datasets.error ?? choices.error} />;
  const [dataset] = datasets.data;
  return (
    <SqlStepMode
      datasets={datasets.data}
      problem={problem}
      renderSteps={(plan) => (
        <SqlStepChoosing
          choices={choices.data}
          initialTables={dataset.initialTables}
          plan={plan}
          problem={problem}
          onSolved={onSolved}
        />
      )}
    >
      <Choosing
        choices={choices.data}
        dataset={dataset}
        problem={problem}
        setState={setState}
        state={state}
        onSolved={onSolved}
      />
    </SqlStepMode>
  );
};

interface ChoosingProps extends Props {
  dataset: SqlDataset;
  choices: SqlChoice[];
  state: ChoosingState;
  setState: Updater<ChoosingState>;
}

const Choosing: React.FC<ChoosingProps> = ({ problem, dataset, choices, state, setState, onSolved }) => (
  <VStack align="stretch" spacing={8}>
    <SimpleGrid columns={{ base: 1, lg: 2 }} gap={6}>
      <VStack align="stretch" spacing={3}>
        <Heading as="h2" size="md">
          最初の表
        </Heading>
        <SqlOutcomeView outcome={{ kind: 'tables', tables: dataset.initialTables }} />
      </VStack>
      <VStack align="stretch" spacing={3}>
        <Heading as="h2" size="md">
          実行する SQL
        </Heading>
        <SqlSource sql={problem.answer} />
      </VStack>
    </SimpleGrid>

    <VStack align="stretch" spacing={3}>
      <Heading as="h2" size="md">
        {dataset.target.kind === 'result' ? 'SQL が返す表はどれですか？' : 'SQL を実行した後の表はどれですか？'}
      </Heading>
      <SqlChoices choices={choices} setState={setState} solvedMessage="正解です！" state={state} onSolved={onSolved} />
    </VStack>
  </VStack>
);
