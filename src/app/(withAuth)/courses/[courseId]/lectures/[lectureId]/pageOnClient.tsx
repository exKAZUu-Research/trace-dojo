'use client';

import { useLocalStorage } from '@willbooster/shared-lib-react';
import { useParams } from 'next/navigation';
import { useEffect } from 'react';
import { MdCheckCircle, MdCheckCircleOutline, MdOutlineVerified, MdVerified } from 'react-icons/md';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { useAuthContextSelector } from '@/contexts/AuthContext';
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
  VisuallyHidden,
  VStack,
} from '@/infrastructures/useClient/chakra';
import { mainEntriesById, sourcesById } from '@/problems/courses/mainEntries';
import { type ExerciseFormat, exerciseFormats } from '@/problems/courses/manifest';
import { formatNames, type MainEntry } from '@/problems/courses/resolveCourses';
import type { CourseId } from '@/problems/problemData';
import {
  courseIdToLectureIndexToProblemIds,
  courseIdToName,
  getLecture,
  getLectureTitle,
} from '@/problems/problemData';
import { getLectureStorageKey } from '@/utils/lectureStorage';

import type { ProblemSession, ProblemSubmission } from '../../../../../../../db/schema';
import { ChallengeModeButton } from './ChallengeModeButton';
import { formatIcons } from './formatIcons';
import { PracticeModeButton } from './PracticeModeButton';

const incorrectLabel = '初回の不正解';

const completionLabel = '初回の完了日時';

interface Props {
  learningPeriodStart?: string;
  lectureIndex: number;
  problemSessions: (Pick<ProblemSession, 'problemId' | 'completedAt'> & {
    submissions: Pick<ProblemSubmission, 'isCorrect'>[];
  })[];
  availablePracticeFormats?: readonly ExerciseFormat[];
  availableChallengeFormats?: readonly ExerciseFormat[];
}

export const Lecture: React.FC<Props> = (props) => {
  const params = useParams<{ courseId: CourseId; lectureId: string }>();
  const lecture = getLecture(params.courseId, params.lectureId);
  const availablePracticeFormats =
    props.availablePracticeFormats ?? exerciseFormats.filter((format) => (lecture?.practice[format].length ?? 0) > 0);
  const availableChallengeFormats =
    props.availableChallengeFormats ?? exerciseFormats.filter((format) => (lecture?.challenge[format].length ?? 0) > 0);
  const completedProblemIdSet = new Set(props.problemSessions.filter((s) => s.completedAt).map((s) => s.problemId));

  const lectureProblemIds = courseIdToLectureIndexToProblemIds[params.courseId][props.lectureIndex];
  const completedProblemCount = lectureProblemIds.filter((problemId) => completedProblemIdSet.has(problemId)).length;
  const isLessonCompleted = completedProblemCount >= lectureProblemIds.length;

  const currentUserId = useAuthContextSelector((c) => c.currentUserId);
  const [, setIsOpened] = useLocalStorage(
    getLectureStorageKey(params.courseId, props.lectureIndex, currentUserId, props.learningPeriodStart),
    false
  );
  useEffect(() => {
    setIsOpened(true);
  }, [setIsOpened]);

  return (
    <VStack align="stretch" spacing={6}>
      <Heading as="h1">
        <Link as={NextLinkWithoutPrefetch} href={`/courses/${params.courseId}`}>
          {courseIdToName[params.courseId]}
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
            <Heading size="md">{getLectureTitle(params.courseId, params.lectureId)}</Heading>
          </CardHeader>

          <CardBody align="stretch" as={VStack} pb={2}>
            <Progress
              colorScheme="brand"
              max={lectureProblemIds.length}
              rounded="sm"
              size="sm"
              value={completedProblemCount}
            />

            <PracticeModeButton
              courseId={params.courseId}
              lectureId={params.lectureId}
              formats={availablePracticeFormats}
            />
            <Table
              display={{ base: 'block', md: 'table' }}
              mx={{ base: 0, md: -5 }}
              sx={{
                'td:not(:first-of-type), th:not(:first-of-type)': { ps: { base: 0, md: 1.5 } },
                'tbody td': {
                  py: { base: 0, md: 4 },
                  px: { base: 0, md: 6 },
                  borderBottomWidth: { base: 0, md: '1px' },
                },
                'td:not(:last-of-type), th:not(:last-of-type)': { pe: { base: 0, md: 1.5 } },
              }}
              w="unset"
            >
              <Thead display={{ base: 'none', md: 'table-header-group' }}>
                <Tr whiteSpace="nowrap">
                  <Th w="0" />
                  <Th w="auto" />
                  <Th isNumeric minW="4.5rem" w="0">
                    {incorrectLabel}
                  </Th>
                  <Th isNumeric minW="6rem" w="0">
                    {completionLabel}
                  </Th>
                </Tr>
              </Thead>

              <Tbody display={{ base: 'block', md: 'table-row-group' }}>
                {lectureProblemIds.map((id) => (
                  <ProblemRow
                    key={id}
                    entry={mainEntriesById.get(id)!}
                    lectureId={params.lectureId}
                    isProblemCompleted={completedProblemIdSet.has(id)}
                    sessions={props.problemSessions.filter((session) => session.problemId === id)}
                  />
                ))}
              </Tbody>
            </Table>

            <ChallengeModeButton
              courseId={params.courseId}
              lectureId={params.lectureId}
              formats={availableChallengeFormats}
            />
          </CardBody>
        </Card>
      </SimpleGrid>
    </VStack>
  );
};

interface ProblemRowProps {
  entry: MainEntry;
  lectureId: string;
  isProblemCompleted: boolean;
  sessions: Props['problemSessions'];
}

const ProblemRow: React.FC<ProblemRowProps> = ({ entry, lectureId, isProblemCompleted, sessions }) => {
  const firstSession = sessions[0];
  const hasSuspendedSession = sessions.some((session) => !session.completedAt);
  return (
    <Tr
      display={{ base: 'grid', md: 'table-row' }}
      gridTemplateColumns="auto minmax(0, 1fr)"
      gap={2}
      py={4}
      borderBottomWidth={{ base: '1px', md: 0 }}
    >
      <Td>
        <Icon
          as={isProblemCompleted ? MdCheckCircle : MdCheckCircleOutline}
          color={isProblemCompleted ? 'brand.500' : 'gray.200'}
          fontSize="lg"
          mx="-0.125em"
        />
      </Td>
      <Td textOverflow="ellipsis">
        <VStack align="start" spacing={2}>
          <Link
            overflowWrap="anywhere"
            as={NextLinkWithoutPrefetch}
            href={`${encodeURIComponent(lectureId)}/problems/${encodeURIComponent(entry.id)}`}
          >
            <Icon aria-hidden as={formatIcons[entry.format]} me={1} />
            <VisuallyHidden>{formatNames[entry.format]} </VisuallyHidden>
            {sourcesById.get(entry.sourceId)!.title}
          </Link>
          {hasSuspendedSession &&
            (isProblemCompleted ? (
              <Tag colorScheme="brand" fontWeight="bold" size="sm" variant="outline">
                二回目以降の学習中（成績評価の対象外・不正解による減点なし）
              </Tag>
            ) : (
              <Tag colorScheme="brand" fontWeight="bold" size="sm" variant="solid">
                挑戦中
              </Tag>
            ))}
        </VStack>
      </Td>
      <ProgressCell label={incorrectLabel}>
        {firstSession?.submissions.filter((a) => !a.isCorrect).length ?? 0}
        <Box as="span" fontSize="xs" ms={1}>
          回
        </Box>
      </ProgressCell>
      <ProgressCell label={completionLabel}>{firstSession?.completedAt?.toLocaleString() ?? '未完了'}</ProgressCell>
    </Tr>
  );
};

const ProgressCell: React.FC<React.PropsWithChildren<{ label: string }>> = ({ label, children }) => (
  <Td gridColumn="1 / -1" isNumeric color="gray.600" fontSize={{ base: 'sm', md: 'md' }}>
    <Box as="span" float="left" display={{ base: 'inline', md: 'none' }} me={2}>
      {label}
    </Box>
    {children}
  </Td>
);
