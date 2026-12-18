import { useImmer } from 'use-immer';

import { backendTrpcReact } from '@/infrastructures/trpcBackend/client';

import { clipAnswer, solvesProblem, type SqlSubmission } from './submission';

export interface SqlProblemRecord {
  solved: ReadonlySet<string>;
  /** Whether the solved problems could not be read, so that `solved` may lack some. */
  loadFailed: boolean;
  record: (problemId: string, submission: SqlSubmission) => void;
  /** How many submissions are not recorded yet after failing to be, which `resend` sends again. */
  unsentCount: number;
  resend: () => void;
  resending: boolean;
}

interface Report {
  problemId: string;
  submission: SqlSubmission;
}

/** The record of a learner's submissions to the problems of a problem set, kept in the database. */
export function useSqlProblemRecord(problemSetId: string): SqlProblemRecord {
  const utils = backendTrpcReact.useUtils();
  const solved = backendTrpcReact.solvedSqlProblemIds.useQuery({ problemSetId });
  const [unsent, setUnsent] = useImmer<Report[]>([]);
  const submit = backendTrpcReact.submitSqlProblem.useMutation({
    // A request that the server refused, such as an invalid one, fails again however often it is sent.
    retry: (failureCount, error) => failureCount < 3 && (error.data?.httpStatus ?? 500) >= 500,
    onSuccess: async (_, { submission }) => {
      if (solvesProblem(submission)) await utils.solvedSqlProblemIds.invalidate({ problemSetId });
    },
    onError: (_, { problemId, submission }) =>
      setUnsent((draft) => {
        draft.push({ problemId, submission });
      }),
  });
  const record = (problemId: string, submission: SqlSubmission): void =>
    submit.mutate({ problemSetId, problemId, submission: clipAnswer(submission) });
  return {
    solved: new Set(solved.data),
    loadFailed: solved.isError,
    record,
    unsentCount: unsent.length,
    resend: () => {
      setUnsent([]);
      for (const { problemId, submission } of unsent) record(problemId, submission);
    },
    resending: submit.isPending,
  };
}
