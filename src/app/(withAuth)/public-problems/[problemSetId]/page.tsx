import { notFound } from 'next/navigation';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { CourseCardGrid } from '@/components/course/CourseCardGrid';
import { Heading, VStack } from '@/infrastructures/useClient/chakra';
import { courseIdToName } from '@/problems/problemData';
import { publicProblemSets } from '@/problems/publicProblemSets';

const PublicProblemSetPage: MyAuthorizedNextPageOrLayout<{ problemSetId: string }> = ({ params }) => {
  const problemSet = publicProblemSets.find(({ id }) => id === params.problemSetId);
  if (!problemSet) notFound();

  return (
    <VStack align="stretch" spacing={6}>
      <Heading as="h1">{problemSet.title}</Heading>
      <CourseCardGrid
        courses={problemSet.courseIds.map((id) => ({ href: `/courses/${id}`, name: courseIdToName[id] }))}
      />
    </VStack>
  );
};

export default withAuthorizationOnServer(PublicProblemSetPage);
