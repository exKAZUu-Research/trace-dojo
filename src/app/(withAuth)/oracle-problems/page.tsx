import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { SqlProblemSetView } from '@/components/organisms/SqlProblemSetView';
import { oracleProblemSet } from '@/problems/sql/oracle/problemSet';

const OracleProblemsPage: MyAuthorizedNextPageOrLayout = () => <SqlProblemSetView problemSet={oracleProblemSet} />;

export default withAuthorizationOnServer(OracleProblemsPage);
