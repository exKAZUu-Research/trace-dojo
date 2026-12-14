'use client';

import { useState } from 'react';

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
import type { SqlChoiceProblem } from '@/problems/sql/types';
import { useSqlChoices, useSqlDatasets } from '@/problems/sql/useSqlProblem';

import { SqlProblemPreparation } from './SqlProblemPreparation';

interface Props {
  problem: SqlChoiceProblem;
  /** Called when the correct table is chosen. */
  onSolved?: () => void;
}

export const SqlChoiceProblemBody: React.FC<Props> = ({ problem, onSolved }) => {
  const datasets = useSqlDatasets(problem);
  const [datasetIndex, setDatasetIndex] = useState(0);
  const choices = useSqlChoices(problem, datasets.data, datasetIndex);
  const [selected, setSelected] = useState<number>();
  const [answered, setAnswered] = useState(false);

  if (!datasets.data || !choices.data) return <SqlProblemPreparation error={datasets.error ?? choices.error} />;
  const dataset = datasets.data[datasetIndex];
  const datasetCount = datasets.data.length;
  const correct = selected !== undefined && choices.data[selected]?.correct;

  const answer = (): void => {
    setAnswered(true);
    if (correct) onSolved?.();
  };
  const retry = (): void => {
    setDatasetIndex((index) => (index + 1) % datasetCount);
    setSelected(undefined);
    setAnswered(false);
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
          isDisabled={answered}
          value={selected === undefined ? '' : String(selected)}
          onChange={(value) => setSelected(Number(value))}
        >
          <SimpleGrid columns={{ base: 1, lg: 2 }} gap={4}>
            {choices.data.map((choice, index) => (
              <Card
                key={index}
                borderColor={borderColorOf(answered, choice.correct, index === selected)}
                borderWidth={2}
                variant="outline"
              >
                <CardBody as={VStack} alignItems="stretch" gap={3}>
                  <HStack justify="space-between">
                    <Radio value={String(index)}>選択肢 {String.fromCodePoint(65 + index)}</Radio>
                    {answered && choice.correct && (
                      <Text color="green.600" fontWeight="bold">
                        正解
                      </Text>
                    )}
                  </HStack>
                  <SqlOutcomeView outcome={choice.outcome} />
                  {answered && !choice.correct && (
                    <VStack align="stretch" spacing={1}>
                      <Text color="gray.600" fontSize="sm">
                        この表になる SQL:
                      </Text>
                      <SqlSource sql={choice.sql} />
                    </VStack>
                  )}
                </CardBody>
              </Card>
            ))}
          </SimpleGrid>
        </RadioGroup>
        <HStack spacing={3}>
          <Button colorScheme="brand" isDisabled={selected === undefined || answered} onClick={answer}>
            回答する
          </Button>
          {datasetCount > 1 && (
            <Button isDisabled={!answered} onClick={retry}>
              数値を変えてもう一度
            </Button>
          )}
        </HStack>
      </VStack>

      {answered && (
        <Alert status={correct ? 'success' : 'error'}>
          <AlertIcon />
          {correct
            ? '正解です！'
            : '不正解です。緑の枠が正解です。選んだ表がどの SQL を実行したときの表かも確かめましょう。'}
        </Alert>
      )}
    </VStack>
  );
};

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

function borderColorOf(answered: boolean, correct: boolean, selected: boolean): string {
  if (!answered) return 'gray.200';
  if (correct) return 'green.400';
  return selected ? 'red.400' : 'gray.200';
}
