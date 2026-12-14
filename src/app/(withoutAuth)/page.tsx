import type { NextPage } from 'next';
import { cookies } from 'next/headers';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { TryRefreshComponent } from '@/components/molecules/TryRefreshComponent';
import { Box, Card, Heading, LinkBox, LinkOverlay, SimpleGrid, Text, VStack } from '@/infrastructures/useClient/chakra';
import { courseIds, courseIdToName } from '@/problems/problemData';
import { getNullableSessionOnServer } from '@/utils/session';

/** Problem sets that anyone can solve without logging in, unlike the courses. */
const problemSets = [
  {
    href: '/postgresql-problems',
    name: 'PostgreSQL の問題集',
    description: 'SQL を初めて学ぶ人向けの 16 コマの問題集です。ログインせずに解けます。',
  },
];

const HomePage: NextPage = async () => {
  const requestCookies = await cookies();
  const { hasToken, session } = await getNullableSessionOnServer(requestCookies);
  if (!session && hasToken) {
    // eslint-disable-next-line react-hooks/purity
    return <TryRefreshComponent key={Date.now()} hasToken />;
  }

  return (
    <VStack align="stretch" spacing={16}>
      <Heading as="div" lineHeight={1.25} py={16} size="4xl">
        <Box as="span" color="red.500">
          トレーシング力
        </Box>
        を<br />
        鍛えよう
      </Heading>

      <VStack align="stretch" spacing={6}>
        <Heading as="h2">コース</Heading>

        <SimpleGrid columns={{ base: 1, md: 2 }} gap={4}>
          {courseIds.map((id) => (
            <LinkCard key={id} href={`/courses/${id}`} name={courseIdToName[id]} />
          ))}
        </SimpleGrid>
      </VStack>

      <VStack align="stretch" spacing={6}>
        <Heading as="h2">問題集</Heading>

        <SimpleGrid columns={{ base: 1, md: 2 }} gap={4}>
          {problemSets.map((problemSet) => (
            <LinkCard key={problemSet.href} {...problemSet} />
          ))}
        </SimpleGrid>
      </VStack>
    </VStack>
  );
};

const LinkCard: React.FC<{ href: string; name: string; description?: string }> = ({ href, name, description }) => (
  <LinkBox _hover={{ shadow: 'md' }} as={Card} p={6} transitionDuration="normal" transitionProperty="box-shadow">
    <VStack align="stretch" spacing={2}>
      <Heading as="h3" size="md">
        <LinkOverlay passHref as={NextLinkWithoutPrefetch} href={href}>
          {name}
        </LinkOverlay>
      </Heading>
      {description && (
        <Text color="gray.600" fontSize="sm">
          {description}
        </Text>
      )}
    </VStack>
  </LinkBox>
);

export default HomePage;
