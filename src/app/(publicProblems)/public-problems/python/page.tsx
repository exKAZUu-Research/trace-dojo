import type { Metadata } from 'next';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { CourseCardGrid } from '@/components/course/CourseCardGrid';
import { Heading, VStack } from '@/infrastructures/useClient/chakra';
import { publicCoursePath } from '@/problems/publicProblemPaths';
import { publicCourses } from '@/problems/publicProblems';

export const metadata: Metadata = { title: 'Pythonの問題集' };

const PublicPythonPage: MyAuthorizedNextPageOrLayout = () => (
  <VStack align="stretch" spacing={6}>
    <Heading as="h1">Pythonの問題集</Heading>
    <CourseCardGrid courses={publicCourses.map(({ courseId, name }) => ({ href: publicCoursePath(courseId), name }))} />
  </VStack>
);

export default withAuthorizationOnServer(PublicPythonPage);
