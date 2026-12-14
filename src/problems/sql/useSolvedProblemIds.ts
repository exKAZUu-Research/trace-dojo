import { useLocalStorage } from '@willbooster/shared-lib-react';
import { z } from 'zod';

const solvedProblemIdsSchema = z.array(z.string());
const NONE: string[] = [];

/**
 * The problems of a problem set that were solved in this browser. Problem sets need no account, so the browser keeps
 * the record instead of the server.
 */
export function useSolvedProblemIds(problemSetId: string): [ReadonlySet<string>, (problemId: string) => void] {
  const [problemIds, setProblemIds] = useLocalStorage(`solvedProblemIds/${problemSetId}`, NONE, {
    parseAfterJsonParse: (value) => solvedProblemIdsSchema.safeParse(value).data ?? NONE,
  });
  const markSolved = (problemId: string): void => {
    setProblemIds((solved) => (solved.includes(problemId) ? solved : [...solved, problemId]));
  };
  return [new Set(problemIds), markSolved];
}
