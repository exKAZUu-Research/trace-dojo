import { expect, test } from 'vitest';

import { mainEntriesById } from '../../src/problems/courses/mainEntries';
import { instantiateProblem } from '../helpers/nodeProblems';

/** Problems that show how an uncaught exception stops a program. */
const problemsEndingWithException = new Set(['exception2', 'exception5']);

// pythonCourses.test.ts, rustCourses.test.ts and typescriptCourses.test.ts run every choice of their programs' random numbers.
const problemIds = [...mainEntriesById.values()]
  .filter(({ language }) => !['python', 'rust', 'typescript'].includes(language))
  .map(({ id }) => id);

test.each(problemIds)('Trace the program of %s', async (problemId) => {
  for (let i = 0; i < 100; i++) {
    const problem = await instantiateProblem(problemId, Date.now().toString());
    expect(problem.uncaughtException !== undefined).toBe(problemsEndingWithException.has(problemId));
  }
});
