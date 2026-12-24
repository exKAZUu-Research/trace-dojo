import { notFound } from 'next/navigation';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { SqlProblemView } from '@/components/organisms/SqlProblemView';
import { locateProblem } from '@/problems/sql/problemSet';
import { sqliteProblemSet } from '@/problems/sql/sqlite/problemSet';

const SqliteProblemPage: MyAuthorizedNextPageOrLayout<{ problemId: string }> = ({ params: { problemId } }) => (
  <SqlProblemView located={locateProblem(sqliteProblemSet, problemId) ?? notFound()} problemSet={sqliteProblemSet} />
);

export default withAuthorizationOnServer(SqliteProblemPage);
