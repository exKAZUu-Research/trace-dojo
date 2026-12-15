'use client';

import { LectureCard } from '@/components/course/LectureCard';
import { Heading, SimpleGrid, VStack } from '@/infrastructures/useClient/chakra';
import { publicLecturePath } from '@/problems/publicProblemPaths';

interface Props {
  completedProblemIds: string[];
  courseId: string;
  name: string;
  lectures: { id: string; problemIds: string[] }[];
}

export const PublicCoursePageOnClient: React.FC<Props> = ({ completedProblemIds, courseId, name, lectures }) => {
  return (
    <VStack align="stretch" spacing={6}>
      <Heading as="h1">{name}</Heading>

      <SimpleGrid columnGap={4} columns={{ base: 1, lg: 2 }} rowGap={6}>
        {lectures.map(({ id, problemIds }, lectureIndex) => (
          <LectureCard
            key={id}
            completedProblemCount={problemIds.filter((problemId) => completedProblemIds.includes(problemId)).length}
            href={publicLecturePath(courseId, id)}
            problemCount={problemIds.length}
            title={`第${lectureIndex + 1}回`}
          />
        ))}
      </SimpleGrid>
    </VStack>
  );
};
