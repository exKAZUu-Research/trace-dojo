import type { NextPage } from 'next';

import { PostgresqlLessonList } from '@/components/organisms/PostgresqlLessonList';
import { Heading, Text, VStack } from '@/infrastructures/useClient/chakra';

const PostgresqlProblemsPage: NextPage = () => (
  <VStack align="stretch" spacing={8}>
    <VStack align="stretch" spacing={2}>
      <Heading as="h1">PostgreSQL の問題集</Heading>
      <Text color="gray.600">
        SQL を初めて学ぶ人向けに、1 コマ 5 問ずつ、学ぶ順に並べています。SQL はこのブラウザの中で実行されます。
        ログインせずに解けて、解いた問題はこのブラウザに記録されます。
      </Text>
    </VStack>
    <PostgresqlLessonList />
  </VStack>
);

export default PostgresqlProblemsPage;
