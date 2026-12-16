import { useRef } from 'react';

import {
  Box,
  Button,
  ListItem,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  OrderedList,
  Text,
  VStack,
} from '@/infrastructures/useClient/chakra';
import type { SqlStepPlan } from '@/problems/sql/steps/plan';
import type { SqlProblem } from '@/problems/sql/types';

import { stepLabelsOf } from './clauseTexts';

const GUIDES: Record<SqlProblem['kind'], { goal: string; work: string }> = {
  chooseTable: {
    goal: 'SQL のとおりに表を変えていき、最後に、SQL が返す表を選びます。',
    work: 'SQL の赤い枠の句を読み、太字の指示のとおりに表を操作して、「提出」を押します。',
  },
  writeSql: {
    goal: '部品を選んで句を 1 つずつ作り、最後に、1 つの SQL を組み立てます。',
    work: '太字の指示のとおりに部品を選ぶと、赤い枠の中に SQL ができます。「この句の後の表」を確かめて、「提出」を押します。',
  },
};

interface Props {
  kind: SqlProblem['kind'];
  plan: SqlStepPlan;
  isOpen: boolean;
  onClose: () => void;
}

/** Tells learners what they make in the end and how to read the screen of step mode. */
export const StepModeGuide: React.FC<Props> = ({ kind, plan, isOpen, onClose }) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const { goal, work } = GUIDES[kind];
  return (
    <Modal initialFocusRef={closeRef} isOpen={isOpen} scrollBehavior="inside" size="xl" onClose={onClose}>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>ステップ実行モードの説明</ModalHeader>
        <ModalBody as={VStack} align="stretch" spacing={5}>
          <Box bg="blue.50" borderColor="blue.400" borderLeftWidth={4} px={4} py={3}>
            <Text color="blue.700" fontSize="sm" fontWeight="bold">
              ゴール
            </Text>
            <Text fontSize="lg" fontWeight="bold">
              {goal}
            </Text>
          </Box>
          <VStack align="stretch" spacing={1}>
            <Text fontWeight="bold">この問題のステップ</Text>
            <Text fontFamily="mono">{stepLabelsOf(plan, kind).join(' → ')}</Text>
          </VStack>
          <VStack align="stretch" spacing={1}>
            <Text fontWeight="bold">画面の見方</Text>
            <OrderedList spacing={2}>
              <ListItem>上に並ぶ番号は、解く順番です。赤い枠が、今のステップです。</ListItem>
              <ListItem>{work}</ListItem>
              <ListItem>正解すると、次のステップに進みます。終わったステップは、番号を押すと見直せます。</ListItem>
            </OrderedList>
          </VStack>
        </ModalBody>
        <ModalFooter>
          <Button ref={closeRef} colorScheme="brand" onClick={onClose}>
            閉じて解く
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};
