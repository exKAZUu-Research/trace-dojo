import type { Updater } from 'use-immer';

import { SqlOutcomeView } from '@/components/molecules/SqlOutcomeView';
import { SqlSource } from '@/components/molecules/SqlSource';
import {
  Alert,
  AlertIcon,
  Button,
  Card,
  CardBody,
  HStack,
  Radio,
  RadioGroup,
  SimpleGrid,
  Text,
  VStack,
} from '@/infrastructures/useClient/chakra';
import type { SqlChoice } from '@/problems/sql/run';

export interface ChoosingState {
  selected?: number;
  /** The wrong choices that learners answered with. */
  wrongChoices: number[];
  solved: boolean;
}

export const UNANSWERED: ChoosingState = { wrongChoices: [], solved: false };

interface Props {
  choices: readonly SqlChoice[];
  state: ChoosingState;
  setState: Updater<ChoosingState>;
  solvedMessage: string;
  /** Called when the correct table is chosen. */
  onSolved?: () => void;
}

/** The tables to choose from, which learners answer with until they choose the correct one. */
export const SqlChoices: React.FC<Props> = ({ choices, state, setState, solvedMessage, onSolved }) => {
  const { selected, wrongChoices, solved } = state;

  const answer = (): void => {
    if (selected === undefined) return;
    if (choices[selected].correct) {
      setState((draft) => {
        draft.solved = true;
      });
      onSolved?.();
      return;
    }
    setState((draft) => {
      if (!draft.wrongChoices.includes(selected)) draft.wrongChoices.push(selected);
    });
  };

  return (
    <VStack align="stretch" spacing={4}>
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
      <Button alignSelf="flex-start" colorScheme="brand" isDisabled={selected === undefined || solved} onClick={answer}>
        回答する
      </Button>
      <ChoiceFeedback solved={solved} solvedMessage={solvedMessage} wrong={wrongChoices.length > 0} />
    </VStack>
  );
};

interface ChoiceFeedbackProps {
  solved: boolean;
  solvedMessage: string;
  /** Whether learners chose a wrong table before. */
  wrong: boolean;
}

const ChoiceFeedback: React.FC<ChoiceFeedbackProps> = ({ solved, solvedMessage, wrong }) => {
  if (solved) {
    return (
      <Alert status="success">
        <AlertIcon />
        {solvedMessage}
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
