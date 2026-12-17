import type { NextPage } from 'next';
import { cookies } from 'next/headers';

import { CourseCardGrid } from '@/components/course/CourseCardGrid';
import { TryRefreshComponent } from '@/components/molecules/TryRefreshComponent';
import { Box, Heading, VStack } from '@/infrastructures/useClient/chakra';
import { courseIds, courseIdToName } from '@/problems/problemData';
import { publicProblemSetCourseIds, publicProblemSets } from '@/problems/publicProblemSets';
import { getNullableSessionOnServer } from '@/utils/session';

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

        <CourseCardGrid
          courses={courseIds
            .filter((id) => !publicProblemSetCourseIds.has(id))
            .map((id) => ({ href: `/courses/${id}`, name: courseIdToName[id] }))}
        />
      </VStack>

      <VStack align="stretch" spacing={6}>
        <Heading as="h2">公開問題</Heading>

        <CourseCardGrid
          courses={publicProblemSets.map(({ id, title }) => ({ href: `/public-problems/${id}`, name: title }))}
        />
      </VStack>
    </VStack>
  );
};

export default HomePage;
