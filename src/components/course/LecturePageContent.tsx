'use client';

import type { ReactNode } from 'react';
import { MdCheckCircle, MdCheckCircleOutline, MdOutlineVerified, MdVerified } from 'react-icons/md';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import {
  Box,
  Card,
  CardBody,
  CardHeader,
  Heading,
  HStack,
  Icon,
  Link,
  Progress,
  SimpleGrid,
  Table,
  Tag,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  VStack,
} from '@/infrastructures/useClient/chakra';

export interface LectureProblemRow {
  id: string;
  name: string;
  href: string;
  isCompleted: boolean;
  /** Whether an attempt is left unfinished. */
  isSuspended: boolean;
  firstIncorrectCount: number;
  firstCompletedAt?: Date;
}

/** The rows of a lecture's problems, from the learner's problem sessions of the lecture, oldest first. */
export function lectureProblemRows(
  problems: readonly { id: string; name: string; href: string }[],
  sessions: readonly { problemId: string; completedAt: Date | null; submissions: { isCorrect: boolean }[] }[]
): LectureProblemRow[] {
  return problems.map(({ id, name, href }) => {
    const problemSessions = sessions.filter((session) => session.problemId === id);
    const firstSession = problemSessions[0];
    return {
      id,
      name,
      href,
      isCompleted: problemSessions.some((session) => session.completedAt),
      isSuspended: problemSessions.some((session) => !session.completedAt),
      firstIncorrectCount: firstSession?.submissions.filter((submission) => !submission.isCorrect).length ?? 0,
      firstCompletedAt: firstSession?.completedAt ?? undefined,
    };
  });
}

interface Props {
  courseName: string;
  courseHref: string;
  lectureIndex: number;
  problems: LectureProblemRow[];
  /** The tag on a problem that is solved and being solved again. */
  relearningLabel: string;
  /** Shown above the table of problems. */
  header?: ReactNode;
  /** Shown below the table of problems. */
  footer?: ReactNode;
}

/** A lecture page: the problems of a lecture and how far the learner has solved them. */
export const LecturePageContent: React.FC<Props> = ({
  courseName,
  courseHref,
  lectureIndex,
  problems,
  relearningLabel,
  header,
  footer,
}) => {
  const completedProblemCount = problems.filter((problem) => problem.isCompleted).length;
  const isLessonCompleted = completedProblemCount >= problems.length;

  return (
    <VStack align="stretch" spacing={6}>
      <Heading as="h1">
        <Link as={NextLinkWithoutPrefetch} href={courseHref}>
          {courseName}
        </Link>
      </Heading>

      <SimpleGrid columnGap={4} mx="auto" rowGap={6} w={{ base: '100%', lg: '80%' }}>
        <Card>
          <CardHeader as={HStack} gap={6} pb={0}>
            <Icon
              as={isLessonCompleted ? MdVerified : MdOutlineVerified}
              color={isLessonCompleted ? 'brand.500' : 'gray.200'}
              fontSize="3xl"
              mx="-0.125em"
            />
            <Heading size="md">第{lectureIndex + 1}回</Heading>
          </CardHeader>

          <CardBody align="stretch" as={VStack} pb={2}>
            <Progress colorScheme="brand" max={problems.length} rounded="sm" size="sm" value={completedProblemCount} />

            {header}
            <Table
              mx={-5}
              sx={{
                'td:not(:first-of-type), th:not(:first-of-type)': { ps: 1.5 },
                'td:not(:last-of-type), th:not(:last-of-type)': { pe: 1.5 },
              }}
              w="unset"
            >
              <Thead>
                <Tr whiteSpace="nowrap">
                  <Th w="0" />
                  <Th w="0" />
                  <Th isNumeric w="0">
                    初回の不正解
                  </Th>
                  <Th isNumeric w="0">
                    初回の完了日時
                  </Th>
                </Tr>
              </Thead>

              <Tbody>
                {problems.map((problem) => (
                  <Tr key={problem.id}>
                    <Td>
                      <Icon
                        as={problem.isCompleted ? MdCheckCircle : MdCheckCircleOutline}
                        color={problem.isCompleted ? 'brand.500' : 'gray.200'}
                        fontSize="lg"
                        mx="-0.125em"
                      />
                    </Td>
                    <Td textOverflow="ellipsis" whiteSpace="nowrap">
                      <VStack align="start" spacing={2}>
                        {problem.isSuspended &&
                          (problem.isCompleted ? (
                            <Tag colorScheme="brand" fontWeight="bold" size="sm" variant="outline">
                              {relearningLabel}
                            </Tag>
                          ) : (
                            <Tag colorScheme="brand" fontWeight="bold" size="sm" variant="solid">
                              挑戦中
                            </Tag>
                          ))}
                        <Link as={NextLinkWithoutPrefetch} href={problem.href}>
                          {problem.name}
                        </Link>
                      </VStack>
                    </Td>
                    <Td isNumeric color="gray.600">
                      {problem.firstIncorrectCount}
                      <Box as="span" fontSize="xs" ms={1}>
                        回
                      </Box>
                    </Td>
                    <Td isNumeric color="gray.600">
                      {problem.firstCompletedAt?.toLocaleString() ?? '未完了'}
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>

            {footer}
          </CardBody>
        </Card>
      </SimpleGrid>
    </VStack>
  );
};
