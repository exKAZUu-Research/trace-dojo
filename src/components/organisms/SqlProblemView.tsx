import { notFound } from 'next/navigation';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { SqlProblemBadges } from '@/components/molecules/SqlProblemBadges';
import { Button, Heading, HStack, Link, Text, VStack } from '@/infrastructures/useClient/chakra';
import { numberedProblems, type SqlProblemSet } from '@/problems/sql/problemSet';

import { SqlProblemBody } from './SqlProblemBody';

interface Props {
  problemSet: SqlProblemSet;
  problemId: string;
}

/** The page of a problem of a problem set, for signed-in learners. */
export const SqlProblemView: React.FC<Props> = ({ problemSet, problemId }) => {
  const { id: problemSetId, title, path, lessons } = problemSet;
  const problems = numberedProblems(problemSet);
  const index = problems.findIndex(({ problem }) => problem.id === problemId);
  if (index === -1) notFound();
  const { lessonNumber, problem } = problems[index];
  const previous = problems[index - 1];
  const next = problems[index + 1];
  return (
    <VStack align="stretch" spacing={8}>
      <VStack align="stretch" spacing={3}>
        <Link as={NextLinkWithoutPrefetch} color="gray.600" fontSize="sm" href={path}>
          ← {title}
        </Link>
        <Text color="gray.600">
          コマ {lessonNumber}　{lessons[lessonNumber - 1].title}
        </Text>
        <HStack spacing={3}>
          <Heading as="h1" size="lg">
            {problem.title}
          </Heading>
          <SqlProblemBadges problem={problem} />
        </HStack>
        <Text>{problem.statement}</Text>
      </VStack>
      <SqlProblemBody problemSetId={problemSetId} problem={problem} />
      <HStack justify="space-between">
        {previous ? (
          <Button as={NextLinkWithoutPrefetch} href={`${path}/${previous.problem.id}`} variant="outline">
            ← 前の問題
          </Button>
        ) : (
          <span />
        )}
        {next && (
          <Button as={NextLinkWithoutPrefetch} href={`${path}/${next.problem.id}`} variant="outline">
            次の問題 →
          </Button>
        )}
      </HStack>
    </VStack>
  );
};
