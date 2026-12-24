import { notFound } from 'next/navigation';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { SqlProblemView } from '@/components/organisms/SqlProblemView';
import { mysqlProblemSet } from '@/problems/sql/mysql/problemSet';
import { locateProblem } from '@/problems/sql/problemSet';

const MysqlProblemPage: MyAuthorizedNextPageOrLayout<{ problemId: string }> = ({ params: { problemId } }) => (
  <SqlProblemView located={locateProblem(mysqlProblemSet, problemId) ?? notFound()} problemSet={mysqlProblemSet} />
);

export default withAuthorizationOnServer(MysqlProblemPage);
