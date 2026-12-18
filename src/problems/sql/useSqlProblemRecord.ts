import { backendTrpcReact } from '@/infrastructures/trpcBackend/client';

import { solvesProblem, type SqlSubmission } from './submission';

export interface SqlProblemRecord {
  solved: ReadonlySet<string>;
  record: (problemId: string, submission: SqlSubmission) => void;
  /** Whether the last submission failed to be recorded. */
  failed: boolean;
}

/** The record of a learner's submissions to the problems of a problem set, kept in the database. */
export function useSqlProblemRecord(problemSetId: string): SqlProblemRecord {
  const utils = backendTrpcReact.useUtils();
  const solved = backendTrpcReact.solvedSqlProblemIds.useQuery({ problemSetId });
  const submit = backendTrpcReact.submitSqlProblem.useMutation({
    onSuccess: async (_, { submission }) => {
      if (solvesProblem(submission)) await utils.solvedSqlProblemIds.invalidate({ problemSetId });
    },
  });
  return {
    solved: new Set(solved.data),
    record: (problemId, submission) => submit.mutate({ problemSetId, problemId, submission }),
    failed: submit.isError,
  };
}
