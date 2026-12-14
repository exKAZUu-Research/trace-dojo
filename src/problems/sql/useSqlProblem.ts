import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { SqlClauseTable } from '../../sql/execute';
import { executeSqlInBrowser } from './executeSqlInBrowser';
import { prepareChoices, prepareDatasets, prepareTrace, type SqlChoice, type SqlDataset } from './run';
import type { SqlChoiceProblem, SqlProblem } from './types';

/** A problem's SQL always gives the same tables, so a page runs it once. */
const ONCE = { staleTime: Infinity, gcTime: Infinity, retry: false, refetchOnWindowFocus: false } as const;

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

export function useSqlTrace(problem: SqlChoiceProblem): UseQueryResult<SqlClauseTable[]> {
  return useQuery({
    queryKey: ['sqlTrace', problem.id],
    queryFn: () => prepareTrace(executeSqlInBrowser, problem),
    ...ONCE,
  });
}
