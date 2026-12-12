import type { NextPage } from 'next';
import { cookies } from 'next/headers';

import { TryRefreshComponent } from '@/components/molecules/TryRefreshComponent';
import { Box, Heading, VStack } from '@/infrastructures/useClient/chakra';
import { courseIds, courseIdToName, getCourseLanguage } from '@/problems/problemData';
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
          courses={courseIds.map((id) => ({ id, title: courseIdToName[id], language: getCourseLanguage(id) }))}
        />
      </VStack>
    </VStack>
  );
}) satisfies NextPage;

export default HomePage;
