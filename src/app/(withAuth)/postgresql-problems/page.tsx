import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { PostgresqlLessonList } from '@/components/organisms/PostgresqlLessonList';
import { Heading, Text, VStack } from '@/infrastructures/useClient/chakra';

const PostgresqlProblemsPage: MyAuthorizedNextPageOrLayout = () => (
  <VStack align="stretch" spacing={8}>
    <VStack align="stretch" spacing={2}>
      <Heading as="h1">PostgreSQL の問題集</Heading>
      <Text color="gray.600">
        SQL を初めて学ぶ人向けに、1 コマ 5 問ずつ、学ぶ順に並べています。SQL はこのブラウザの中で実行されます。
        解いた問題は、アカウントごとに記録されます。
      </Text>
    </VStack>
    <PostgresqlLessonList />
  </VStack>
);

export default withAuthorizationOnServer(PostgresqlProblemsPage);
