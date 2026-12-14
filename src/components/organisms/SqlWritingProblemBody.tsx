'use client';

import { useState } from 'react';
import { useImmer } from 'use-immer';

import { SqlAttemptView } from '@/components/molecules/SqlAttemptView';
import { SqlClauseTrace } from '@/components/molecules/SqlClauseTrace';
import { SqlEditor } from '@/components/molecules/SqlEditor';
import { SqlOutcomeView } from '@/components/molecules/SqlOutcomeView';
import {
  Alert,
  AlertIcon,
  Button,
  Heading,
  HStack,
  SimpleGrid,
  Text,
  VStack,
} from '@/infrastructures/useClient/chakra';
import { executeSqlInBrowser } from '@/problems/sql/executeSqlInBrowser';
import { outcomesMatch, type SqlOutcome } from '@/problems/sql/outcome';
import { gradeAnswer, runAnswer, type SqlAttempt, type SqlGrade } from '@/problems/sql/run';
import type { SqlWritingProblem } from '@/problems/sql/types';
import { useSqlDatasets } from '@/problems/sql/useSqlProblem';

import { SqlProblemPreparation } from './SqlProblemPreparation';

interface Feedback {
  /** The SQL that was run, which the editor may have changed since. */
  query: string;
  /** Counts the runs, so that the trace of a new run starts from its first clause. */
  run: number;
  attempt: SqlAttempt;
  /** Present when the SQL was submitted for grading rather than only run. */
  verdict?: SqlGrade['verdict'];
}

interface Props {
  problem: SqlWritingProblem;
  /** Called when submitted SQL passes. */
  onSolved?: () => void;
}

export const SqlWritingProblemBody: React.FC<Props> = ({ problem, onSolved }) => {
  const datasets = useSqlDatasets(problem);
  const [query, setQuery] = useState('');
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useImmer<Feedback | undefined>(undefined);

  if (!datasets.data) return <SqlProblemPreparation error={datasets.error} />;
  const [shown] = datasets.data;
  const loaded = datasets.data;

  const run = async (grade: boolean): Promise<void> => {
    if (running) return;
    setRunning(true);
    try {
      const ran = { query, run: (feedback?.run ?? 0) + 1 };
      if (grade) {
        const { shown, verdict } = await gradeAnswer(executeSqlInBrowser, problem, loaded, query);
        setFeedback({ ...ran, attempt: shown, verdict });
        if (verdict === 'correct') onSolved?.();
      } else {
        setFeedback({ ...ran, attempt: await runAnswer(executeSqlInBrowser, problem, loaded, query) });
      }
    } finally {
      setRunning(false);
    }
  };
  const error =
    feedback?.attempt.kind === 'error' && feedback.attempt.error.part === 'query' ? feedback.attempt.error : undefined;

  return (
    <VStack align="stretch" spacing={8}>
      <SimpleGrid columns={{ base: 1, lg: 2 }} gap={6}>
        <VStack align="stretch" spacing={3}>
          <Heading as="h2" size="md">
            最初の表
          </Heading>
          <SqlOutcomeView outcome={{ kind: 'tables', tables: shown.initialTables }} />
        </VStack>
        <VStack align="stretch" spacing={3}>
          <Heading as="h2" size="md">
            {shown.target.kind === 'result' ? '目標の表（SQL が返す表）' : '目標の表（SQL を実行した後の表）'}
          </Heading>
          <SqlOutcomeView outcome={shown.target} />
          <Text color="gray.600" fontSize="sm">
            {orderNote(shown.target)}
          </Text>
        </VStack>
      </SimpleGrid>

      <VStack align="stretch" spacing={3}>
        <Heading as="h2" size="md">
          SQL
        </Heading>
        <SqlEditor
          dialect={problem.dialect}
          disabled={running}
          error={error}
          initialValue=""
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
          を試します。「提出」は数値を変えたほかの表でも試して、すべてで目標と同じ結果になれば合格です。
        </Text>
      </VStack>

      {feedback && (
        <VStack align="stretch" spacing={3}>
          <Heading as="h2" size="md">
            実行の結果
          </Heading>
          <FeedbackAlert feedback={feedback} target={shown.target} />
          <SqlAttemptView attempt={feedback.attempt} target={shown.target} />
        </VStack>
      )}

      {feedback?.attempt.kind === 'executed' && (
        <VStack align="stretch" spacing={3}>
          <Heading as="h2" size="md">
            句ごとの表
          </Heading>
          {feedback.attempt.clauses ? (
            <SqlClauseTrace key={feedback.run} clauses={feedback.attempt.clauses} query={feedback.query} />
          ) : (
            <Text color="gray.600">
              句ごとの表は、最後に実行した文が 1 つの SELECT 文のときに表示します。UNION などで SELECT
              文をつないだときや、INSERT・UPDATE・DELETE などのときは表示しません。
            </Text>
          )}
        </VStack>
      )}
    </VStack>
  );
};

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
          不合格です。この表では目標と同じ結果になりましたが、数値を変えたほかの表では違う結果になりました。見えている値だけに合わせた条件や並べ方になっていないか、確かめましょう。
        </Alert>
      );
    }
    case 'incorrect': {
      return (
        <Alert status="error">
          <AlertIcon />
          {attempt.kind === 'executed'
            ? '不合格です。目標の表と違う所を赤で示しています。'
            : '不合格です。SQL を最後まで実行できませんでした。'}
        </Alert>
      );
    }
  }
};

function orderNote(target: SqlOutcome): string {
  return target.kind === 'result' && target.table.ordered
    ? '行の順番も、この表と同じにしてください。'
    : '行の順番は問いません。';
}
