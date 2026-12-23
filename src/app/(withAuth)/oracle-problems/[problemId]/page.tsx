import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { SqlProblemView } from '@/components/organisms/SqlProblemView';
import { oracleProblemSet } from '@/problems/sql/oracle/problemSet';

const OracleProblemPage: MyAuthorizedNextPageOrLayout<{ problemId: string }> = ({ params: { problemId } }) => (
  <SqlProblemView problemId={problemId} problemSet={oracleProblemSet} />
);

export default withAuthorizationOnServer(OracleProblemPage);
