import type { Metadata, NextPage } from 'next';

import { CourseCardGrid } from '@/components/course/CourseCardGrid';
import { Heading, Text, VStack } from '@/infrastructures/useClient/chakra';
import { publicCoursePath } from '@/problems/publicProblemPaths';
import { publicCourses } from '@/problems/publicProblems';

export const metadata: Metadata = { title: '公開問題' };

const PublicProblemsPage: NextPage = () => (
  <VStack align="stretch" spacing={6}>
    <VStack align="stretch" spacing={3}>
      <Heading as="h1">公開問題（Python）</Heading>
      <Text>ログインせずに解けます。解答状況はこのブラウザだけに保存され、サーバーには送られません。</Text>
    </VStack>
    <CourseCardGrid courses={publicCourses.map(({ courseId, name }) => ({ href: publicCoursePath(courseId), name }))} />
  </VStack>
);

export default PublicProblemsPage;
