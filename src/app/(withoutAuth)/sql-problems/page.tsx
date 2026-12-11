import type { NextPage } from 'next';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { SqlProblemBadges } from '@/components/molecules/SqlProblemBadges';
import { Card, Heading, HStack, LinkBox, LinkOverlay, Text, VStack } from '@/infrastructures/useClient/chakra';
import { sqlProblems } from '@/problems/sql/definitions';

const SqlProblemsPage: NextPage = () => (
  <VStack align="stretch" spacing={8}>
    <VStack align="stretch" spacing={2}>
      <Heading as="h1">SQL の問題</Heading>
      <Text color="gray.600">
        SQL はこのブラウザの中で実行されます。ログインせずに解けますが、結果は記録されません。
      </Text>
    </VStack>
    <VStack align="stretch" spacing={4}>
      {sqlProblems.map((problem, index) => (
        <LinkBox
          key={problem.id}
          _hover={{ shadow: 'md' }}
          as={Card}
          p={5}
          transitionDuration="normal"
          transitionProperty="box-shadow"
        >
          <HStack justify="space-between" spacing={4}>
            <Heading as="h2" size="md">
              <LinkOverlay passHref as={NextLinkWithoutPrefetch} href={`/sql-problems/${problem.id}`}>
                {index + 1}. {problem.title}
              </LinkOverlay>
            </Heading>
            <SqlProblemBadges problem={problem} />
          </HStack>
        </LinkBox>
      ))}
    </VStack>
  </VStack>
);

export default SqlProblemsPage;
