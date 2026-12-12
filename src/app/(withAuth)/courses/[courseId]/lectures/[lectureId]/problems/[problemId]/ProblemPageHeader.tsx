'use client';

import type { ReactNode } from 'react';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { Heading, HStack, Link, Text, VStack } from '@/infrastructures/useClient/chakra';
import type { CourseId, ProblemId } from '@/problems/problemData';
import { courseIdToName, getLectureTitle, problemIdToName } from '@/problems/problemData';

type Props = {
  courseId: CourseId;
  lectureId: string;
  actions?: ReactNode;
} & ({ problemId: ProblemId; title?: never } | { title: string; problemId?: never });

export const ProblemPageHeader: React.FC<Props> = ({ courseId, lectureId, problemId, title, actions }) => {
  return (
    <VStack align="stretch" spacing={1}>
      <HStack spacing={2}>
        <Link as={NextLinkWithoutPrefetch} color="gray.600" fontWeight="bold" href={`/courses/${courseId}`}>
          {courseIdToName[courseId]}
        </Link>
        <Text color="gray.600">{'>'}</Text>
        <Link
          as={NextLinkWithoutPrefetch}
          color="gray.600"
          fontWeight="bold"
          href={`/courses/${courseId}/lectures/${lectureId}`}
        >
          {getLectureTitle(courseId, lectureId)}
        </Link>
      </HStack>
      <HStack justify="space-between" spacing={2}>
        <Heading as="h1">{title ?? problemIdToName[problemId!]}</Heading>
        {actions}
      </HStack>
    </VStack>
  );
};
