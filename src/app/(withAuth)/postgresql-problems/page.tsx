import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { SqlProblemSetView } from '@/components/organisms/SqlProblemSetView';
import { postgresqlProblemSet } from '@/problems/sql/postgresql/problemSet';

const PostgresqlProblemsPage: MyAuthorizedNextPageOrLayout = () => (
  <SqlProblemSetView problemSet={postgresqlProblemSet} />
);

export default withAuthorizationOnServer(PostgresqlProblemsPage);
