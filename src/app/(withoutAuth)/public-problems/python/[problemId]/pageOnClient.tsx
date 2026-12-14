'use client';

import { useState } from 'react';
import { useImmer } from 'use-immer';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { ProblemPreparation } from '@/components/problem/ProblemPreparation';
import { RegularProblemBody } from '@/components/problem/RegularProblemBody';
import { StepModeButton } from '@/components/problem/StepModeButton';
import {
  Alert,
  AlertIcon,
  Button,
  Heading,
  HStack,
  Link,
  Spacer,
  Text,
  VStack,
} from '@/infrastructures/useClient/chakra';
import { useInstantiatedProblem } from '@/problems/useInstantiatedProblem';
import type { ProblemType } from '@/types';

const LIST_PATH = '/public-problems';

interface Props {
  courseName: string;
  lectureNumber: number;
  title: string;
  programTemplate: string;
}

interface Progress {
  problemType: ProblemType;
  traceItemIndex: number;
  incorrectCount: number;
  isCompleted: boolean;
}

export const PublicProblemPageOnClient: React.FC<Props> = ({ courseName, lectureNumber, title, programTemplate }) => {
  const [seed] = useState(() => crypto.randomUUID());
  const instantiation = useInstantiatedProblem('python', { programTemplate, seed });
  const [progress, updateProgress] = useImmer<Progress>({
    problemType: 'executionResult',
    traceItemIndex: 0,
    incorrectCount: 0,
    isCompleted: false,
  });
  const moveToStep = (traceItemIndex: number): void => {
    updateProgress((draft) => {
      draft.problemType = 'step';
      draft.traceItemIndex = traceItemIndex;
      draft.isCompleted = false;
    });
  };

  return (
    <VStack align="stretch" spacing={4}>
      <VStack align="stretch" spacing={1}>
        <HStack spacing={2}>
          <Link as={NextLinkWithoutPrefetch} color="gray.600" fontWeight="bold" href={LIST_PATH}>
            公開問題
          </Link>
          <Text color="gray.600">{'>'}</Text>
          <Text color="gray.600" fontWeight="bold">
            {courseName} 第{lectureNumber}回
          </Text>
        </HStack>
        <HStack justify="space-between" spacing={2}>
          <Heading as="h1">{title}</Heading>
          {instantiation.status === 'ready' && (
            <StepModeButton
              problemType={progress.problemType}
              tooltip="1行ずつ、確実に問題を解けます。"
              onClick={() => {
                moveToStep(1);
              }}
            />
          )}
        </HStack>
      </VStack>

      {progress.isCompleted && (
        <Alert rounded="md" status="success">
          <AlertIcon />
          この問題は完了です。
          <Spacer />
          <Button as={NextLinkWithoutPrefetch} colorScheme="brand" href={LIST_PATH}>
            公開問題の一覧に戻る
          </Button>
        </Alert>
      )}

      {instantiation.status === 'ready' ? (
        <RegularProblemBody
          completionGuide="公開問題の一覧に戻って、次の問題に挑戦してください。"
          countIncorrectSubmissions={() => progress.incorrectCount}
          isCompleted={progress.isCompleted}
          moveToStep={moveToStep}
          problem={instantiation.problem}
          problemType={progress.problemType}
          programmingLanguageId="python"
          recordSubmission={(isCorrect, isCompleted) => {
            updateProgress((draft) => {
              if (!isCorrect) draft.incorrectCount += 1;
              draft.isCompleted = isCompleted;
            });
          }}
          traceItemIndex={progress.traceItemIndex}
        />
      ) : (
        <ProblemPreparation failed={instantiation.status === 'failed'} />
      )}
    </VStack>
  );
};
