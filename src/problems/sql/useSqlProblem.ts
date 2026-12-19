import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { executeSqlInBrowser } from './executeSqlInBrowser';
import { prepareChoices, prepareDatasets, type SqlChoice, type SqlDataset } from './run';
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

export function useSqlChoices(
  problem: SqlChoiceProblem,
  datasets: SqlDataset[] | undefined,
  datasetIndex: number
): UseQueryResult<SqlChoice[]> {
  return useQuery({
    queryKey: ['sqlChoices', problem.id, datasetIndex],
    queryFn: () => prepareChoices(executeSqlInBrowser, problem, datasets ?? [], datasetIndex),
    enabled: datasets !== undefined,
    ...ONCE,
  });
}
