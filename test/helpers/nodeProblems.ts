import { executeProgram, traceProgram } from '../../src/interpreter/program';
import { getCourseLanguage, mainEntriesById, sourcesById } from '../../src/problems/courses/mainEntries';
import { type InstantiatedProblem, instantiateTemplate } from '../../src/problems/instantiateTemplate';
import type { ProblemRunner } from '../../src/problems/problemRunner';

/** Runs programs in this process as the interpreter worker runs them in a browser. */
export const nodeRunner: ProblemRunner = {
  // oxlint-disable-next-line typescript/require-await -- The worker's runner is asynchronous.
  traceProgram: async (language, program, displayProgram, input) =>
    traceProgram(language, program, displayProgram, input),
  // oxlint-disable-next-line typescript/require-await -- The worker's runner is asynchronous.
  executeProgram: async (language, source, input) => executeProgram(language, source, input),
};

/** Instantiates a problem as a browser does from the template the server sends for it. */
export async function instantiateProblem(problemId: string, variableSeed: string): Promise<InstantiatedProblem> {
  const entry = getProblem(problemId);
  return await instantiateTemplate(nodeRunner, entry.program, variableSeed, getCourseLanguage(entry.courseId));
}

export function getProgramTemplate(problemId: string): string {
  return getProblem(problemId).program;
}

function getProblem(problemId: string): { program: string; courseId: string } {
  const entry = mainEntriesById.get(problemId) ?? sourcesById.get(problemId);
  if (!entry) throw new Error(`Unknown problem: ${problemId}`);
  return entry;
}
