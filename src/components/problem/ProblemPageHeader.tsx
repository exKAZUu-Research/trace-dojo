'use client';

import type { ReactNode } from 'react';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { Heading, HStack, Link, Text, VStack } from '@/infrastructures/useClient/chakra';

interface Props {
  courseName: string;
  courseHref: string;
  lectureTitle: string;
  lectureHref: string;
  title: string;
  actions?: ReactNode;
}

export const ProblemPageHeader: React.FC<Props> = ({
  courseName,
  courseHref,
  lectureTitle,
  lectureHref,
  title,
  actions,
}) => (
  <VStack align="stretch" spacing={1}>
    <HStack spacing={2}>
      <Link as={NextLinkWithoutPrefetch} color="gray.600" fontWeight="bold" href={courseHref}>
        {courseName}
      </Link>
      <Text color="gray.600">{'>'}</Text>
      <Link as={NextLinkWithoutPrefetch} color="gray.600" fontWeight="bold" href={lectureHref}>
        {lectureTitle}
      </Link>
    </HStack>
    <HStack justify="space-between" spacing={2}>
      <Heading as="h1">{title}</Heading>
      {actions}
    </HStack>
  </VStack>
);
