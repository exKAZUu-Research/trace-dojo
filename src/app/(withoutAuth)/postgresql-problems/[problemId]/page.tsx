import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { SqlProblemBadges } from '@/components/molecules/SqlProblemBadges';
import { PostgresqlProblemBody } from '@/components/organisms/PostgresqlProblemBody';
import { Button, Heading, HStack, Link, Text, VStack } from '@/infrastructures/useClient/chakra';
import { postgresqlLessons, postgresqlProblems } from '@/problems/sql/postgresql/lessons';

interface Props {
  params: Promise<{ problemId: string }>;
}

export const dynamicParams = false;

export function generateStaticParams(): { problemId: string }[] {
  return postgresqlProblems.map(({ problem }) => ({ problemId: problem.id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { problemId } = await params;
  const entry = postgresqlProblems.find(({ problem }) => problem.id === problemId);
  return entry ? { title: entry.problem.title } : {};
}

const PostgresqlProblemPage = async ({ params }: Props): Promise<React.ReactNode> => {
  const { problemId } = await params;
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

export default PostgresqlProblemPage;
