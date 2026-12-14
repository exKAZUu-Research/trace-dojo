'use client';

import { useState } from 'react';
import { useImmer } from 'use-immer';

import { SqlClauseTrace } from '@/components/molecules/SqlClauseTrace';
import { SqlOutcomeView } from '@/components/molecules/SqlOutcomeView';
import {
  Alert,
  AlertIcon,
  Box,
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
import type { SqlChoiceProblem } from '@/problems/sql/types';
import { useSqlChoices, useSqlDatasets, useSqlTrace } from '@/problems/sql/useSqlProblem';
import type { SqlClauseTable } from '@/sql/execute';

import { SqlProblemPreparation } from './SqlProblemPreparation';

interface Props {
  problem: SqlChoiceProblem;
  /** Called when the correct table is chosen. */
  onSolved?: () => void;
}

export const SqlChoiceProblemBody: React.FC<Props> = ({ problem, onSolved }) => {
  const datasets = useSqlDatasets(problem);
  const choices = useSqlChoices(problem, datasets.data);
  const trace = useSqlTrace(problem);

  if (!datasets.data || !choices.data || !trace.data) {
    return <SqlProblemPreparation error={datasets.error ?? choices.error ?? trace.error} />;
  }
  return (
    <Choosing
      choices={choices.data}
      clauses={trace.data}
      dataset={datasets.data[0]}
      problem={problem}
      onSolved={onSolved}
    />
  );
};

interface ChoosingProps extends Props {
  dataset: SqlDataset;
  choices: SqlChoice[];
  /** The tables that the clauses of the answer leave, which learners see once they choose a wrong table. */
  clauses: SqlClauseTable[];
}

const Choosing: React.FC<ChoosingProps> = ({ problem, dataset, choices, clauses, onSolved }) => {
  const [selected, setSelected] = useState<number>();
  const [wrongChoices, setWrongChoices] = useImmer<number[]>([]);
  const [solved, setSolved] = useState(false);
  const showsTrace = wrongChoices.length > 0 && clauses.length > 0;

  const answer = (): void => {
    if (selected === undefined) return;
    if (choices[selected].correct) {
      setSolved(true);
      onSolved?.();
      return;
    }
    setWrongChoices((draft) => {
      if (!draft.includes(selected)) draft.push(selected);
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
          onChange={(value) => setSelected(Number(value))}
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

      <ChoiceFeedback showsTrace={showsTrace} solved={solved} wrong={wrongChoices.length > 0} />

      {showsTrace && (
        <VStack align="stretch" spacing={3}>
          <Heading as="h2" size="md">
            句ごとの表
          </Heading>
          <SqlClauseTrace clauses={clauses} query={problem.answer} />
        </VStack>
      )}
    </VStack>
  );
};

interface ChoiceFeedbackProps {
  solved: boolean;
  /** Whether learners chose a wrong table before. */
  wrong: boolean;
  showsTrace: boolean;
}

const ChoiceFeedback: React.FC<ChoiceFeedbackProps> = ({ solved, wrong, showsTrace }) => {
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
      {showsTrace
        ? '不正解です。下の「句ごとの表」で、SQL が表をどう変えていくかを確かめてから、選び直しましょう。'
        : '不正解です。もう一度考えて、選び直しましょう。'}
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

const SqlSource: React.FC<{ sql: string }> = ({ sql }) => (
  <Box
    as="pre"
    bg="gray.50"
    borderColor="gray.200"
    borderRadius="md"
    borderWidth={1}
    fontFamily="mono"
    fontSize="sm"
    overflowX="auto"
    px={4}
    py={3}
    whiteSpace="pre-wrap"
  >
    {sql}
  </Box>
);

function borderColorOf(solved: boolean, correct: boolean, wrong: boolean): string {
  if (wrong) return 'red.400';
  return solved && correct ? 'green.400' : 'gray.200';
}
