'use client';

import { MdCheckCircle, MdRadioButtonUnchecked } from 'react-icons/md';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { SqlProblemBadges } from '@/components/molecules/SqlProblemBadges';
import {
  Card,
  CardBody,
  CardHeader,
  Heading,
  HStack,
  Icon,
  Link,
  Text,
  VStack,
} from '@/infrastructures/useClient/chakra';
import type { SqlLesson } from '@/problems/sql/lesson';
import type { SqlProblemSet } from '@/problems/sql/problemSet';
import type { SqlProblem } from '@/problems/sql/types';
import { useSqlProblemRecord } from '@/problems/sql/useSqlProblemRecord';

import { SqlProblemRecordLoadAlert } from './SqlProblemRecordLoadAlert';

type ListedProblem = Pick<SqlProblem, 'id' | 'title' | 'kind' | 'dialect'>;

interface Props {
  problemSetId: SqlProblemSet['id'];
  path: SqlProblemSet['path'];
  /** Every page load carries these props, so the server passes only what the list shows of each problem. */
  lessons: (Omit<SqlLesson, 'problems'> & { problems: ListedProblem[] })[];
}

export const SqlLessonList: React.FC<Props> = ({ problemSetId, path, lessons }) => {
  const { solved, loadFailed } = useSqlProblemRecord(problemSetId);
  return (
    <VStack align="stretch" spacing={6}>
      {loadFailed && <SqlProblemRecordLoadAlert />}
      {lessons.map((lesson, index) => {
        const solvedCount = lesson.problems.filter(({ id }) => solved.has(id)).length;
        return (
          <Card key={lesson.title} variant="outline">
            <CardHeader as={HStack} justify="space-between" pb={2} spacing={4}>
              <VStack align="stretch" spacing={1}>
                <Heading as="h2" size="md">
                  コマ {index + 1}　{lesson.title}
                </Heading>
                <Text color="gray.600" fontSize="sm">
                  {lesson.topics}
                </Text>
              </VStack>
              <Text color={solvedCount === lesson.problems.length ? 'brand.600' : 'gray.600'} flexShrink={0}>
                {solvedCount} / {lesson.problems.length} 問
              </Text>
            </CardHeader>
            <CardBody as={VStack} alignItems="stretch" pt={2} spacing={2}>
              {lesson.problems.map((problem, problemIndex) => (
                <HStack key={problem.id} justify="space-between" spacing={3}>
                  <HStack spacing={2}>
                    <Icon
                      aria-label={solved.has(problem.id) ? '解いた問題' : '解いていない問題'}
                      as={solved.has(problem.id) ? MdCheckCircle : MdRadioButtonUnchecked}
                      color={solved.has(problem.id) ? 'brand.500' : 'gray.300'}
                      fontSize="xl"
                    />
                    <Link as={NextLinkWithoutPrefetch} href={`${path}/${problem.id}`}>
                      {index + 1}-{problemIndex + 1}. {problem.title}
                    </Link>
                  </HStack>
                  <SqlProblemBadges problem={problem} />
                </HStack>
              ))}
            </CardBody>
          </Card>
        );
      })}
    </VStack>
  );
};
