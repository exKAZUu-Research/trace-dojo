import { notFound } from 'next/navigation';

import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { SqlProblemView } from '@/components/organisms/SqlProblemView';
import { oracleProblemSet } from '@/problems/sql/oracle/problemSet';
import { locateProblem } from '@/problems/sql/problemSet';

const OracleProblemPage: MyAuthorizedNextPageOrLayout<{ problemId: string }> = ({ params: { problemId } }) => (
  <SqlProblemView located={locateProblem(oracleProblemSet, problemId) ?? notFound()} problemSet={oracleProblemSet} />
);

export default withAuthorizationOnServer(OracleProblemPage);
