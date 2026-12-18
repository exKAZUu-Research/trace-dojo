'use client';

import { MdCheckCircle } from 'react-icons/md';

import { Alert, AlertIcon, HStack, Icon, Text, VStack } from '@/infrastructures/useClient/chakra';
import { POSTGRESQL_PROBLEM_SET_ID } from '@/problems/sql/postgresql/lessons';
import type { SqlSubmission } from '@/problems/sql/submission';
import type { SqlProblem } from '@/problems/sql/types';
import { useSqlProblemRecord } from '@/problems/sql/useSqlProblemRecord';

import { SqlChoiceProblemBody } from './SqlChoiceProblemBody';
import { SqlWritingProblemBody } from './SqlWritingProblemBody';

/** A problem of the PostgreSQL problem set, which records each submission of the learner. */
export const PostgresqlProblemBody: React.FC<{ problem: SqlProblem }> = ({ problem }) => {
  const { solved, record, failed } = useSqlProblemRecord(POSTGRESQL_PROBLEM_SET_ID);
  const onSubmitted = (submission: SqlSubmission): void => record(problem.id, submission);
  return (
    <VStack align="stretch" spacing={6}>
      {solved.has(problem.id) && (
        <HStack color="brand.600" spacing={2}>
          <Icon as={MdCheckCircle} fontSize="xl" />
          <Text>この問題は解きました。</Text>
        </HStack>
      )}
      {failed && (
        <Alert status="warning">
          <AlertIcon />
          回答を記録できませんでした。ページを読み込み直して、もう一度回答してください。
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
