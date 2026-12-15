import type { Metadata } from 'next';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { CourseCardGrid } from '@/components/course/CourseCardGrid';
import { Heading, VStack } from '@/infrastructures/useClient/chakra';
import { publicProblemSets } from '@/problems/publicProblemPaths';

export const metadata: Metadata = { title: '公開問題' };

const PublicProblemsPage: MyAuthorizedNextPageOrLayout = () => (
  <VStack align="stretch" spacing={6}>
    <Heading as="h1">公開問題</Heading>
    <CourseCardGrid courses={publicProblemSets} />
  </VStack>
);

export default withAuthorizationOnServer(PublicProblemsPage);
