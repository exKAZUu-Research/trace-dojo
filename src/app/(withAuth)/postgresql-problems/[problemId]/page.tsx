import { notFound } from 'next/navigation';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { SqlProblemView } from '@/components/organisms/SqlProblemView';
import { postgresqlProblemSet } from '@/problems/sql/postgresql/problemSet';
import { locateProblem } from '@/problems/sql/problemSet';

const PostgresqlProblemPage: MyAuthorizedNextPageOrLayout<{ problemId: string }> = ({ params: { problemId } }) => (
  <SqlProblemView
    located={locateProblem(postgresqlProblemSet, problemId) ?? notFound()}
    problemSet={postgresqlProblemSet}
  />
);

export default withAuthorizationOnServer(PostgresqlProblemPage);
