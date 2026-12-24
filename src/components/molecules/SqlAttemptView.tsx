import { Alert, AlertDescription, AlertIcon, AlertTitle, Box, Text } from '@/infrastructures/useClient/chakra';
import type { ExecutionLimitError } from '@/interpreter/limits';
import type { SqlOutcome } from '@/problems/sql/outcome';
import type { SqlAttempt } from '@/problems/sql/run';
import type { SqlExecution } from '@/sql/execute';

import { SqlOutcomeView } from './SqlOutcomeView';

const LIMIT_MESSAGES: Record<ExecutionLimitError['limit'], string> = {
  operations: '処理の回数が、この採点環境の上限を超えました。',
  time: '実行に時間がかかりすぎたため、止めました。',
  output: '出力が、この採点環境の上限を超えました。',
  storage: '表に入れたデータが、この採点環境の上限を超えました。',
  trace: '処理の回数が、この採点環境の上限を超えました。',
};

interface Props {
  attempt: SqlAttempt;
  target: SqlOutcome;
}

export const SqlAttemptView: React.FC<Props> = ({ attempt, target }) => {
  if (attempt.kind !== 'executed') return <SqlFailureAlert failure={attempt} />;
  if (attempt.outcome) return <SqlOutcomeView expected={target} outcome={attempt.outcome} />;
  return (
    <Text color="red.600">
      結果の表がありません。最後に実行した文が、表を返す SELECT 文になっているか確かめましょう。
    </Text>
  );
};

/** Shown when the runner in the browser itself stopped, so that SQL could not be run at all. */
export const SqlRunnerFailedAlert: React.FC = () => (
  <Alert status="error">
    <AlertIcon />
    この採点環境で SQL を実行できませんでした。ページを再読み込みしてから、もう一度試してください。
  </Alert>
);

/** Why SQL did not run to its end. */
export const SqlFailureAlert: React.FC<{
  failure: Exclude<SqlExecution, { kind: 'executed' }>;
}> = ({ failure }) => {
  switch (failure.kind) {
    case 'error': {
      const { part, statement, row, column, message } = failure.error;
      return (
        <Alert alignItems="flex-start" flexDirection="column" status="error">
          <AlertTitle display="flex">
            <AlertIcon />
            {part === 'query'
              ? `エラー（${row + 1} 行目の ${column + 1} 文字目、${statement} 文目）`
              : '問題の準備のエラー'}
          </AlertTitle>
          <AlertDescription>
            <Box as="span" whiteSpace="pre-wrap">
              {message}
            </Box>
          </AlertDescription>
        </Alert>
      );
    }
    case 'limitExceeded': {
      return (
        <Alert status="error">
          <AlertIcon />
          {LIMIT_MESSAGES[failure.limit]}
        </Alert>
      );
    }
  }
};
