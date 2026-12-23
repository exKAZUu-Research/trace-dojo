import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { SqlProblemView } from '@/components/organisms/SqlProblemView';
import { sqliteProblemSet } from '@/problems/sql/sqlite/problemSet';

const SqliteProblemPage: MyAuthorizedNextPageOrLayout<{ problemId: string }> = ({ params: { problemId } }) => (
  <SqlProblemView problemId={problemId} problemSet={sqliteProblemSet} />
);

export default withAuthorizationOnServer(SqliteProblemPage);
