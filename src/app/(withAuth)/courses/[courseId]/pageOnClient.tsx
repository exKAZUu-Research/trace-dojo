'use client';

import { useLocalStorage } from '@willbooster/shared-lib-react';
import { useParams } from 'next/navigation';

import { LectureCard } from '@/components/course/LectureCard';
import { getLectureStorageKey } from '@/utils/lectureStorage';

import { useAuthContextSelector } from '../../../../contexts/AuthContext';
import { Heading, SimpleGrid, VStack } from '../../../../infrastructures/useClient/chakra';
import type { CourseId } from '../../../../problems/problemData';
import {
  courseIdToLectureIds,
  courseIdToLectureIndexToProblemIds,
  courseIdToName,
} from '../../../../problems/problemData';

interface Props {
  learningPeriodStart?: string;
  currentUserCompletedProblemIdSet: ReadonlySet<string>;
  currentUserStartedProblemIdSet: ReadonlySet<string>;
}

export const CoursePageOnClient: React.FC<Props> = (props) => {
  const params = useParams<{ courseId: CourseId }>();
  return (
    <VStack align="stretch" spacing={6}>
      <Heading as="h1">{courseIdToName[params.courseId]}</Heading>

      <SimpleGrid columnGap={4} columns={{ base: 1, lg: 2 }} rowGap={6}>
        {courseIdToLectureIndexToProblemIds[params.courseId].map((problemIds, lectureIndex) => (
          <CourseLectureCard
            key={`${lectureIndex}.${props.learningPeriodStart ?? ''}`}
            courseId={params.courseId}
            currentUserCompletedProblemIdSet={props.currentUserCompletedProblemIdSet}
            currentUserStartedProblemIdSet={props.currentUserStartedProblemIdSet}
            learningPeriodStart={props.learningPeriodStart}
            lectureIndex={lectureIndex}
            problemIds={problemIds}
          />
        ))}
      </SimpleGrid>
    </VStack>
  );
};

interface LectureCardProps {
  learningPeriodStart?: string;
  courseId: CourseId;
  lectureIndex: number;
  problemIds: string[];
  currentUserCompletedProblemIdSet: ReadonlySet<string>;
  currentUserStartedProblemIdSet: ReadonlySet<string>;
}

const CourseLectureCard: React.FC<LectureCardProps> = ({
  courseId,
  currentUserCompletedProblemIdSet,
  currentUserStartedProblemIdSet,
  learningPeriodStart,
  lectureIndex,
  problemIds,
}) => {
  const completedProblemCount = problemIds.filter((problemId) =>
    currentUserCompletedProblemIdSet.has(problemId)
  ).length;

  const currentUserId = useAuthContextSelector((c) => c.currentUserId);
  const [isOpened] = useLocalStorage(
    getLectureStorageKey(courseId, lectureIndex, currentUserId, learningPeriodStart),
    false
  );
  const isDisabled = !isOpened && problemIds.every((problemId) => !currentUserStartedProblemIdSet.has(problemId));

  return (
    <LectureCard
      completedProblemCount={completedProblemCount}
      href={`${courseId}/lectures/${courseIdToLectureIds[courseId][lectureIndex]}`}
      isDisabled={isDisabled}
      lectureIndex={lectureIndex}
      problemCount={problemIds.length}
    />
  );
};
