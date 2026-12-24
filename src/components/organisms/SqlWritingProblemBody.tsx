'use client';

import { useState } from 'react';
import { useImmer } from 'use-immer';

import { SqlAttemptView, SqlRunnerFailedAlert } from '@/components/molecules/SqlAttemptView';
import { SqlEditor } from '@/components/molecules/SqlEditor';
import { SqlOutcomeView } from '@/components/molecules/SqlOutcomeView';
import {
  Alert,
  AlertIcon,
  Box,
  Button,
  Heading,
  HStack,
  SimpleGrid,
  Text,
  VStack,
} from '@/infrastructures/useClient/chakra';
import { executeSqlInBrowser } from '@/problems/sql/executeSqlInBrowser';
import { outcomesMatch, type SqlOutcome } from '@/problems/sql/outcome';
import { gradeAnswer, runAnswer, type SqlAttempt, type SqlDataset, type SqlGrade } from '@/problems/sql/run';
import type { SqlSubmission } from '@/problems/sql/submission';
import type { SqlWritingProblem } from '@/problems/sql/types';
import { useSqlDatasets } from '@/problems/sql/useSqlProblem';

import { SqlProblemPreparation } from './SqlProblemPreparation';
import { SqlStepMode } from './sqlSteps/SqlStepMode';
import { SqlStepWriting } from './sqlSteps/SqlStepWriting';

interface Feedback {
  attempt: SqlAttempt;
  /** Present when the SQL was submitted for grading rather than only run. */
  verdict?: SqlGrade['verdict'];
  hiddenFailure?: SqlGrade['hiddenFailure'];
  accepted?: SqlGrade['accepted'];
  differing?: SqlGrade['differing'];
  missing?: SqlGrade['missing'];
}

interface Props {
  problem: SqlWritingProblem;
  /** Called with each graded submission, in either mode. */
  onSubmitted: (submission: SqlSubmission) => void;
}

export const SqlWritingProblemBody: React.FC<Props> = ({ problem, onSubmitted }) => {
  const datasets = useSqlDatasets(problem);
  const [query, setQuery] = useState('');
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useImmer<Feedback | 'runnerFailed' | undefined>(undefined);

  if (!datasets.data) return <SqlProblemPreparation error={datasets.error} />;
  const [shown] = datasets.data;
  const loaded = datasets.data;

  const run = async (grade: boolean): Promise<void> => {
    if (running) return;
    setRunning(true);
    try {
      if (grade) {
        const { shown, ...graded } = await gradeAnswer(executeSqlInBrowser, problem, loaded, query);
        setFeedback({ attempt: shown, ...graded });
        onSubmitted({ mode: 'answer', answer: query, verdict: graded.verdict });
      } else {
        setFeedback({ attempt: await runAnswer(executeSqlInBrowser, problem, loaded, query) });
      }
    } catch (error) {
      console.error(error);
      setFeedback('runnerFailed');
    } finally {
      setRunning(false);
    }
  };
  const failure = typeof feedback === 'object' ? (feedback.hiddenFailure ?? feedback.attempt) : undefined;
  const error = failure?.kind === 'error' && failure.error.part === 'query' ? failure.error : undefined;

  return (
    <SqlStepMode
      datasets={loaded}
      problem={problem}
      renderSteps={(plan) => (
        <VStack align="stretch" spacing={8}>
          <InitialAndTargetTables dataset={shown} />
          <SqlStepWriting initialTables={shown.initialTables} plan={plan} problem={problem} onSubmitted={onSubmitted} />
        </VStack>
      )}
    >
      <VStack align="stretch" spacing={8}>
        <InitialAndTargetTables dataset={shown} />

        <VStack align="stretch" spacing={3}>
          <Heading as="h2" size="md">
            SQL
          </Heading>
          <SqlEditor
            dialect={problem.dialect}
            disabled={running}
            error={error}
            initialValue={query}
            onChange={setQuery}
            onRun={() => void run(false)}
          />
          <HStack spacing={3}>
            <Button isDisabled={!query.trim()} isLoading={running} onClick={() => void run(false)}>
              実行
            </Button>
            <Button colorScheme="brand" isDisabled={!query.trim()} isLoading={running} onClick={() => void run(true)}>
              提出
            </Button>
          </HStack>
          <Text color="gray.600" fontSize="sm">
            「実行」（Ctrl+Enter、Mac では ⌘+Enter）は上の表で SQL
            を試します。「提出」は数値を変えたほかの表でも試して、すべてで目標と同じ結果になり、問題文の求める書き方や制約も満たしていれば合格です。
          </Text>
        </VStack>

        {feedback && (
          <VStack align="stretch" spacing={3}>
            <Heading as="h2" size="md">
              実行の結果
            </Heading>
            {feedback === 'runnerFailed' ? (
              <SqlRunnerFailedAlert />
            ) : (
              <>
                <FeedbackAlert feedback={feedback} target={shown.target} />
                <SqlAttemptView attempt={feedback.attempt} target={shown.target} />
                {feedback.hiddenFailure && <SqlAttemptView attempt={feedback.hiddenFailure} target={shown.target} />}
              </>
            )}
          </VStack>
        )}
      </VStack>
    </SqlStepMode>
  );
};

const InitialAndTargetTables: React.FC<{ dataset: SqlDataset }> = ({ dataset }) => (
  <SimpleGrid columns={{ base: 1, lg: 2 }} gap={6}>
    <VStack align="stretch" spacing={3}>
      <Heading as="h2" size="md">
        最初の表
      </Heading>
      <SqlOutcomeView outcome={{ kind: 'tables', tables: dataset.initialTables }} />
    </VStack>
    <VStack align="stretch" spacing={3}>
      <Heading as="h2" size="md">
        {dataset.target.kind === 'result' ? '目標の表（SQL が返す表）' : '目標の表（SQL を実行した後の表）'}
      </Heading>
      <SqlOutcomeView outcome={dataset.target} />
      <Text color="gray.600" fontSize="sm">
        {orderNote(dataset.target)}
      </Text>
    </VStack>
  </SimpleGrid>
);

const FeedbackAlert: React.FC<{ feedback: Feedback; target: SqlOutcome }> = ({ feedback, target }) => {
  const { attempt, verdict } = feedback;
  const matches = attempt.kind === 'executed' && outcomesMatch(target, attempt.outcome);
  switch (verdict) {
    case undefined: {
      if (!matches) return;
      return (
        <Alert status="info">
          <AlertIcon />
          目標の表と同じ結果になりました。「提出」で採点しましょう。
        </Alert>
      );
    }
    case 'correct': {
      return (
        <Alert status="success">
          <AlertIcon />
          合格です！数値を変えたほかの表でも、目標と同じ結果になりました。
        </Alert>
      );
    }
    case 'incorrectOnHidden': {
      return (
        <Alert status="warning">
          <AlertIcon />
          {feedback.hiddenFailure
            ? '不合格です。この表では目標と同じ結果になりましたが、数値を変えたほかの表では SQL を最後まで実行できませんでした。下のメッセージを確かめましょう。'
            : '不合格です。この表では目標と同じ結果になりましたが、数値を変えたほかの表では違う結果になりました。見えている値だけに合わせた条件や並べ方になっていないか、確かめましょう。'}
        </Alert>
      );
    }
    case 'incorrect': {
      return (
        <Alert status="error">
          <AlertIcon />
          <Box as="span" whiteSpace="pre-wrap">
            {incorrectMessage(feedback)}
          </Box>
        </Alert>
      );
    }
  }
};

function incorrectMessage({ attempt, accepted, differing, missing }: Feedback): string {
  if (missing !== undefined)
    return `不合格です。表の中身は目標と同じですが、問題文の求める書き方（${missing}）になっていません。`;
  if (accepted !== undefined)
    return `不合格です。表の中身は目標と同じですが、問題文の求める制約が足りません。次の SQL が、エラーにならずに実行できてしまいます。\n${accepted}`;
  if (differing !== undefined)
    return `不合格です。表の中身は目標と同じですが、問題文の求めることが足りません。続けて次の SQL を実行すると、模範解答とは違う結果になります。\n${differing}`;
  if (attempt.kind !== 'executed') return '不合格です。SQL を最後まで実行できませんでした。';
  return attempt.outcome ? '不合格です。目標の表と違う所を赤で示しています。' : '不合格です。';
}

function orderNote(target: SqlOutcome): string {
  return target.kind === 'result' && target.table.ordered
    ? '行の順番も、この表と同じにしてください。'
    : '行の順番は問いません。';
}
