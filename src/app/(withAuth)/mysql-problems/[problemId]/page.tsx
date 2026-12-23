import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { SqlProblemView } from '@/components/organisms/SqlProblemView';
import { mysqlProblemSet } from '@/problems/sql/mysql/problemSet';

const MysqlProblemPage: MyAuthorizedNextPageOrLayout<{ problemId: string }> = ({ params: { problemId } }) => (
  <SqlProblemView problemId={problemId} problemSet={mysqlProblemSet} />
);

export default withAuthorizationOnServer(MysqlProblemPage);
