'use client';

import { LectureCard } from '@/components/course/LectureCard';
import { Heading, SimpleGrid, VStack } from '@/infrastructures/useClient/chakra';
import { publicLecturePath } from '@/problems/publicProblemPaths';
import { usePublicProgress } from '@/problems/publicProgress';

interface Props {
  courseId: string;
  name: string;
  lectures: { id: string; problemIds: string[] }[];
}

export const PublicCoursePageOnClient: React.FC<Props> = ({ courseId, name, lectures }) => {
  const { problems } = usePublicProgress();
  return (
    <VStack align="stretch" spacing={6}>
      <Heading as="h1">{name}</Heading>

      <SimpleGrid columnGap={4} columns={{ base: 1, lg: 2 }} rowGap={6}>
        {lectures.map(({ id, problemIds }, lectureIndex) => (
          <LectureCard
            key={id}
            completedProblemCount={
              problemIds.filter((problemId) => problems[problemId]?.some((attempt) => attempt.completedAt)).length
            }
            href={publicLecturePath(courseId, id)}
            lectureIndex={lectureIndex}
            problemCount={problemIds.length}
          />
        ))}
      </SimpleGrid>
    </VStack>
  );
};
