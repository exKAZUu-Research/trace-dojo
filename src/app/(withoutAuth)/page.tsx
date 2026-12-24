import type { NextPage } from 'next';
import { cookies } from 'next/headers';

import { CourseCardGrid } from '@/components/course/CourseCardGrid';
import { LinkCard } from '@/components/molecules/LinkCard';
import { TryRefreshComponent } from '@/components/molecules/TryRefreshComponent';
import { Box, Heading, SimpleGrid, Text, VStack } from '@/infrastructures/useClient/chakra';
import { courseManifests } from '@/problems/courses/mainEntries';
import { publicProblemSetCourseIds, publicProblemSets } from '@/problems/publicProblemSets';
import { sqlProblemSets } from '@/problems/sql/problemSets';
import { getNullableSessionOnServer } from '@/utils/session';

import { CourseList } from './CourseList';

const HomePage = (async () => {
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

        <CourseList
          courses={courseManifests
            .filter(({ id }) => !publicProblemSetCourseIds.has(id))
            .map(({ id, title, language }) => ({ id, title, language }))}
        />
      </VStack>

      <VStack align="stretch" spacing={6}>
        <Heading as="h2">公開問題</Heading>

        <CourseCardGrid
          courses={publicProblemSets.map(({ id, title }) => ({ href: `/public-problems/${id}`, name: title }))}
        />
      </VStack>

      <VStack align="stretch" spacing={6}>
        <Heading as="h2">問題集</Heading>

        <SimpleGrid columns={{ base: 1, md: 2 }} gap={4}>
          {sqlProblemSets.map(({ id, title, path, lessons }) => (
            <LinkCard key={id} href={path} title={title}>
              <Text color="gray.600" fontSize="sm">
                SQL を初めて学ぶ人向けの {lessons.length} コマの問題集です。
              </Text>
            </LinkCard>
          ))}
        </SimpleGrid>
      </VStack>
    </VStack>
  );
}) satisfies NextPage;

export default HomePage;
