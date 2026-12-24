import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { SqlProblemSetView } from '@/components/organisms/SqlProblemSetView';
import { sqliteProblemSet } from '@/problems/sql/sqlite/problemSet';

const SqliteProblemsPage: MyAuthorizedNextPageOrLayout = () => <SqlProblemSetView problemSet={sqliteProblemSet} />;

export default withAuthorizationOnServer(SqliteProblemsPage);
