import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { SqlClause } from '../../sql/execute';
import { executeSqlInBrowser } from './executeSqlInBrowser';
import { prepareChoices, prepareDatasets, type SqlChoice, type SqlDataset } from './run';
import type { SqlSource } from './steps/columns';
import type { SqlStepPlan } from './steps/plan';
import { prepareSteps, runStep, type SqlStepAttempt } from './steps/run';
import type { SqlChoiceProblem, SqlProblem } from './types';

/** A problem's SQL always gives the same tables, so a page runs it once. */
const ONCE = {
  staleTime: Infinity,
  gcTime: Infinity,
  retry: false,
  refetchOnWindowFocus: false,
} as const;

export function useSqlDatasets(problem: SqlProblem): UseQueryResult<SqlDataset[]> {
  return useQuery({
    queryKey: ['sqlDatasets', problem.id],
    queryFn: () => prepareDatasets(executeSqlInBrowser, problem),
    ...ONCE,
  });
}

/** The choices on the dataset that learners see. */
export function useSqlChoices(
  problem: SqlChoiceProblem,
  datasets: SqlDataset[] | undefined
): UseQueryResult<SqlChoice[]> {
  return useQuery({
    queryKey: ['sqlChoices', problem.id],
    queryFn: () => prepareChoices(executeSqlInBrowser, problem, datasets ?? [], 0),
    enabled: datasets !== undefined,
    ...ONCE,
  });
}

/** The steps of a problem, `undefined` inside the data for a problem without steps. */
export function useSqlSteps(
  problem: SqlProblem,
  datasets: SqlDataset[] | undefined
): UseQueryResult<{ plan: SqlStepPlan | undefined }> {
  return useQuery({
    queryKey: ['sqlSteps', problem.id],
    queryFn: async () => ({
      plan: await prepareSteps(executeSqlInBrowser, problem, datasets ?? []),
    }),
    enabled: datasets !== undefined,
    ...ONCE,
  });
}

/** The table that the assembled SQL gives up to a clause; `query` is `undefined` while the SQL lacks a part. */
export function useSqlStepPreview(
  problem: SqlProblem,
  query: string | undefined,
  clause: SqlClause,
  sources: readonly SqlSource[]
): UseQueryResult<SqlStepAttempt> {
  return useQuery({
    queryKey: ['sqlStepPreview', problem.id, clause, query],
    queryFn: () => runStep(executeSqlInBrowser, problem, query ?? '', clause, sources),
    enabled: query !== undefined,
    ...ONCE,
  });
}
