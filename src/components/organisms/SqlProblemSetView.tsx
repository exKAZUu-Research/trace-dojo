import { Heading, Text, VStack } from '@/infrastructures/useClient/chakra';
import type { SqlProblemSet } from '@/problems/sql/problemSet';

import { SqlLessonList } from './SqlLessonList';

/** The page that lists the problems of a problem set, for signed-in learners. */
export const SqlProblemSetView: React.FC<{ problemSet: SqlProblemSet }> = ({ problemSet }) => (
  <VStack align="stretch" spacing={8}>
    <VStack align="stretch" spacing={2}>
      <Heading as="h1">{problemSet.title}</Heading>
      <Text color="gray.600">
        SQL を初めて学ぶ人向けに、1 コマ 5 問ずつ、学ぶ順に並べています。SQL はこのブラウザの中で実行されます。
        解いた問題は、アカウントごとに記録されます。
      </Text>
    </VStack>
    <SqlLessonList
      lessons={problemSet.lessons.map((lesson) => ({
        ...lesson,
        problems: lesson.problems.map(({ id, title, kind, dialect }) => ({ id, title, kind, dialect })),
      }))}
      path={problemSet.path}
      problemSetId={problemSet.id}
    />
  </VStack>
);
