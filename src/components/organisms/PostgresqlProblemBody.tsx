'use client';

import { MdCheckCircle } from 'react-icons/md';

import { HStack, Icon, Text, VStack } from '@/infrastructures/useClient/chakra';
import { POSTGRESQL_PROBLEM_SET_ID } from '@/problems/sql/postgresql/lessons';
import type { SqlProblem } from '@/problems/sql/types';
import { useSolvedProblemIds } from '@/problems/sql/useSolvedProblemIds';

import { SqlChoiceProblemBody } from './SqlChoiceProblemBody';
import { SqlWritingProblemBody } from './SqlWritingProblemBody';

/** A problem of the PostgreSQL problem set, which records in the browser that it was solved. */
export const PostgresqlProblemBody: React.FC<{ problem: SqlProblem }> = ({ problem }) => {
  const [solved, markSolved] = useSolvedProblemIds(POSTGRESQL_PROBLEM_SET_ID);
  const onSolved = (): void => markSolved(problem.id);
  return (
    <VStack align="stretch" spacing={6}>
      {solved.has(problem.id) && (
        <HStack color="brand.600" spacing={2}>
          <Icon as={MdCheckCircle} fontSize="xl" />
          <Text>この問題は解きました。</Text>
        </HStack>
      )}
      {problem.kind === 'writeSql' ? (
        <SqlWritingProblemBody problem={problem} onSolved={onSolved} />
      ) : (
        <SqlChoiceProblemBody problem={problem} onSolved={onSolved} />
      )}
    </VStack>
  );
};
