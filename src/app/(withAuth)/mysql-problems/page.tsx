import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { SqlProblemSetView } from '@/components/organisms/SqlProblemSetView';
import { mysqlProblemSet } from '@/problems/sql/mysql/problemSet';

const MysqlProblemsPage: MyAuthorizedNextPageOrLayout = () => <SqlProblemSetView problemSet={mysqlProblemSet} />;

export default withAuthorizationOnServer(MysqlProblemsPage);
