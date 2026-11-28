import { createInterpreterRunner } from '../../src/interpreter/worker/interpreterRunner';
import { generateInBrowser } from '../../src/problems/generation/generateInBrowser';
import type { GenerationOffer } from '../../src/problems/generation/offer';
import { type ProblemJob, runProblemJob } from './problemJobs';

declare global {
  var generateProblem: (offer: GenerationOffer) => ReturnType<typeof generateInBrowser>;
  var runProblemJobs: (jobs: ProblemJob[]) => Promise<unknown[]>;
}

const runner = createInterpreterRunner(
  () => new Worker('/src/interpreter/worker/interpreterWorker.js', { type: 'module' })
);

globalThis.runProblemJobs = async (jobs) => {
  const results: unknown[] = [];
  for (const job of jobs) results.push(await runProblemJob(runner, job));
  return results;
};

globalThis.generateProblem = (offer) =>
  generateInBrowser(offer, () => new Worker('/src/problems/generation/generationWorker.js', { type: 'module' }));
