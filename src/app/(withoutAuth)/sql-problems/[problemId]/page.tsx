import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { SqlProblemBadges } from '@/components/molecules/SqlProblemBadges';
import { SqlChoiceProblemBody } from '@/components/organisms/SqlChoiceProblemBody';
import { SqlWritingProblemBody } from '@/components/organisms/SqlWritingProblemBody';
import { Heading, HStack, Link, Text, VStack } from '@/infrastructures/useClient/chakra';
import { sqlProblemIdToProblem, sqlProblems } from '@/problems/sql/definitions';

interface Props {
  params: Promise<{ problemId: string }>;
}

export const dynamicParams = false;

export function generateStaticParams(): { problemId: string }[] {
  return sqlProblems.map(({ id }) => ({ problemId: id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { problemId } = await params;
  const problem = sqlProblemIdToProblem.get(problemId);
  return problem ? { title: problem.title } : {};
}

const SqlProblemPage = async ({ params }: Props): Promise<React.ReactNode> => {
  const { problemId } = await params;
  const problem = sqlProblemIdToProblem.get(problemId) ?? notFound();
  return (
    <VStack align="stretch" spacing={8}>
      <VStack align="stretch" spacing={3}>
        <Link as={NextLinkWithoutPrefetch} color="gray.600" fontSize="sm" href="/sql-problems">
          ← 問題の一覧
        </Link>
        <HStack spacing={3}>
          <Heading as="h1" size="lg">
            {problem.title}
          </Heading>
          <SqlProblemBadges problem={problem} />
        </HStack>
        <Text>{problem.statement}</Text>
      </VStack>
      {problem.kind === 'writeSql' ? (
        <SqlWritingProblemBody problem={problem} />
      ) : (
        <SqlChoiceProblemBody problem={problem} />
      )}
    </VStack>
  );
};

export default SqlProblemPage;
