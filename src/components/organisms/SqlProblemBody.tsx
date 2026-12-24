'use client';

import { MdCheckCircle } from 'react-icons/md';

import { Alert, AlertIcon, Button, HStack, Icon, Text, VStack } from '@/infrastructures/useClient/chakra';
import type { SqlSubmission } from '@/problems/sql/submission';
import type { SqlProblem } from '@/problems/sql/types';
import { useSqlProblemRecord } from '@/problems/sql/useSqlProblemRecord';

import { SqlChoiceProblemBody } from './SqlChoiceProblemBody';
import { SqlProblemRecordLoadAlert } from './SqlProblemRecordLoadAlert';
import { SqlWritingProblemBody } from './SqlWritingProblemBody';

interface Props {
  problemSetId: string;
  problem: SqlProblem;
}

/** A problem of a problem set, which records each submission of the learner. */
export const SqlProblemBody: React.FC<Props> = ({ problemSetId, problem }) => {
  const { solved, loadFailed, record, unsentCount, resend, resending } = useSqlProblemRecord(problemSetId);
  const onSubmitted = (submission: SqlSubmission): void => record(problem.id, submission);
  return (
    <VStack align="stretch" spacing={6}>
      {solved.has(problem.id) && (
        <HStack color="brand.600" spacing={2}>
          <Icon as={MdCheckCircle} fontSize="xl" />
          <Text>この問題は解きました。</Text>
        </HStack>
      )}
      {loadFailed && <SqlProblemRecordLoadAlert />}
      {unsentCount > 0 && (
        <Alert gap={4} status="warning">
          <AlertIcon />
          <Text flex={1}>回答を {unsentCount} 件、記録できませんでした。</Text>
          <Button colorScheme="orange" isLoading={resending} size="sm" onClick={resend}>
            記録し直す
          </Button>
        </Alert>
      )}
      {problem.kind === 'writeSql' ? (
        <SqlWritingProblemBody problem={problem} onSubmitted={onSubmitted} />
      ) : (
        <SqlChoiceProblemBody problem={problem} onSubmitted={onSubmitted} />
      )}
    </VStack>
  );
};
