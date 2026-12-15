import { notFound } from 'next/navigation';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { SqlProblemBadges } from '@/components/molecules/SqlProblemBadges';
import { PostgresqlProblemBody } from '@/components/organisms/PostgresqlProblemBody';
import { Button, Heading, HStack, Link, Text, VStack } from '@/infrastructures/useClient/chakra';
import { postgresqlLessons, postgresqlProblems } from '@/problems/sql/postgresql/lessons';

const PostgresqlProblemPage: MyAuthorizedNextPageOrLayout<{ problemId: string }> = ({ params: { problemId } }) => {
  const index = postgresqlProblems.findIndex(({ problem }) => problem.id === problemId);
  if (index === -1) notFound();
  const { lessonNumber, problem } = postgresqlProblems[index];
  const previous = postgresqlProblems[index - 1];
  const next = postgresqlProblems[index + 1];
  return (
    <VStack align="stretch" spacing={8}>
      <VStack align="stretch" spacing={3}>
        <Link as={NextLinkWithoutPrefetch} color="gray.600" fontSize="sm" href="/postgresql-problems">
          ← PostgreSQL の問題集
        </Link>
        <Text color="gray.600">
          コマ {lessonNumber}　{postgresqlLessons[lessonNumber - 1].title}
        </Text>
        <HStack spacing={3}>
          <Heading as="h1" size="lg">
            {problem.title}
          </Heading>
          <SqlProblemBadges problem={problem} />
        </HStack>
        <Text>{problem.statement}</Text>
      </VStack>
      <PostgresqlProblemBody problem={problem} />
      <HStack justify="space-between">
        {previous ? (
          <Button as={NextLinkWithoutPrefetch} href={`/postgresql-problems/${previous.problem.id}`} variant="outline">
            ← 前の問題
          </Button>
        ) : (
          <span />
        )}
        {next && (
          <Button as={NextLinkWithoutPrefetch} href={`/postgresql-problems/${next.problem.id}`} variant="outline">
            次の問題 →
          </Button>
        )}
      </HStack>
    </VStack>
  );
};

export default withAuthorizationOnServer(PostgresqlProblemPage);
