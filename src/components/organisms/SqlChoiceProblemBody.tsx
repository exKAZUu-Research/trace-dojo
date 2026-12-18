'use client';

import { type Updater, useImmer } from 'use-immer';

import { SqlOutcomeView } from '@/components/molecules/SqlOutcomeView';
import { SqlSource } from '@/components/molecules/SqlSource';
import {
  Alert,
  AlertIcon,
  Button,
  Card,
  CardBody,
  Heading,
  HStack,
  Radio,
  RadioGroup,
  SimpleGrid,
  Text,
  VStack,
} from '@/infrastructures/useClient/chakra';
import type { SqlChoice, SqlDataset } from '@/problems/sql/run';
import type { SqlSubmission } from '@/problems/sql/submission';
import type { SqlChoiceProblem } from '@/problems/sql/types';
import { useSqlChoices, useSqlDatasets } from '@/problems/sql/useSqlProblem';

import { SqlProblemPreparation } from './SqlProblemPreparation';
import { SqlStepChoosing } from './sqlSteps/SqlStepChoosing';
import { SqlStepMode } from './sqlSteps/SqlStepMode';

interface ChoosingState {
  selected?: number;
  /** The wrong choices that learners answered with. */
  wrongChoices: number[];
  solved: boolean;
}

interface Props {
  problem: SqlChoiceProblem;
  /** Called with each answer, in either mode. */
  onSubmitted?: (submission: SqlSubmission) => void;
}

export const SqlChoiceProblemBody: React.FC<Props> = ({ problem, onSubmitted }) => {
  const datasets = useSqlDatasets(problem);
  const choices = useSqlChoices(problem, datasets.data);
  // Kept here because step mode takes the place of `Choosing`, which learners come back to.
  const [state, setState] = useImmer<ChoosingState>({ wrongChoices: [], solved: false });

  if (!datasets.data || !choices.data) return <SqlProblemPreparation error={datasets.error ?? choices.error} />;
  const [dataset] = datasets.data;
  return (
    <SqlStepMode
      datasets={datasets.data}
      problem={problem}
      renderSteps={(plan) => (
        <SqlStepChoosing
          initialTables={dataset.initialTables}
          plan={plan}
          problem={problem}
          onSubmitted={onSubmitted}
        />
      )}
    >
      <Choosing
        choices={choices.data}
        dataset={dataset}
        problem={problem}
        setState={setState}
        state={state}
        onSubmitted={onSubmitted}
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

const Choosing: React.FC<ChoosingProps> = ({ problem, dataset, choices, state, setState, onSubmitted }) => {
  const { selected, wrongChoices, solved } = state;

  const answer = (): void => {
    if (selected === undefined) return;
    const { sql, correct } = choices[selected];
    onSubmitted?.({ mode: 'answer', answer: sql, verdict: correct ? 'correct' : 'incorrect' });
    if (correct) {
      setState((draft) => {
        draft.solved = true;
      });
      return;
    }
    setState((draft) => {
      if (!draft.wrongChoices.includes(selected)) draft.wrongChoices.push(selected);
    });
  };

  return (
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
        <RadioGroup
          isDisabled={solved}
          value={selected === undefined ? '' : String(selected)}
          onChange={(value) =>
            setState((draft) => {
              draft.selected = Number(value);
            })
          }
        >
          <SimpleGrid columns={{ base: 1, lg: 2 }} gap={4}>
            {choices.map((choice, index) => (
              <ChoiceCard
                key={index}
                choice={choice}
                index={index}
                solved={solved}
                wrong={wrongChoices.includes(index)}
              />
            ))}
          </SimpleGrid>
        </RadioGroup>
        <Button
          alignSelf="flex-start"
          colorScheme="brand"
          isDisabled={selected === undefined || solved}
          onClick={answer}
        >
          回答する
        </Button>
      </VStack>

      <ChoiceFeedback solved={solved} wrong={wrongChoices.length > 0} />
    </VStack>
  );
};

interface ChoiceFeedbackProps {
  solved: boolean;
  /** Whether learners chose a wrong table before. */
  wrong: boolean;
}

const ChoiceFeedback: React.FC<ChoiceFeedbackProps> = ({ solved, wrong }) => {
  if (solved) {
    return (
      <Alert status="success">
        <AlertIcon />
        正解です！
      </Alert>
    );
  }
  if (!wrong) return;
  return (
    <Alert status="error">
      <AlertIcon />
      不正解です。もう一度考えて、選び直しましょう。
    </Alert>
  );
};

interface ChoiceCardProps {
  choice: SqlChoice;
  index: number;
  /** Whether learners chose it and it was wrong. */
  wrong: boolean;
  solved: boolean;
}

const ChoiceCard: React.FC<ChoiceCardProps> = ({ choice, index, wrong, solved }) => (
  <Card borderColor={borderColorOf(solved, choice.correct, wrong)} borderWidth={2} variant="outline">
    <CardBody as={VStack} alignItems="stretch" gap={3}>
      <HStack justify="space-between">
        <Radio value={String(index)}>選択肢 {String.fromCodePoint(65 + index)}</Radio>
        {solved && choice.correct && (
          <Text color="green.600" fontWeight="bold">
            正解
          </Text>
        )}
        {wrong && (
          <Text color="red.600" fontWeight="bold">
            不正解
          </Text>
        )}
      </HStack>
      <SqlOutcomeView outcome={choice.outcome} />
      {solved && !choice.correct && (
        <VStack align="stretch" spacing={1}>
          <Text color="gray.600" fontSize="sm">
            この表になる SQL:
          </Text>
          <SqlSource sql={choice.sql} />
        </VStack>
      )}
    </CardBody>
  </Card>
);

function borderColorOf(solved: boolean, correct: boolean, wrong: boolean): string {
  if (wrong) return 'red.400';
  return solved && correct ? 'green.400' : 'gray.200';
}
