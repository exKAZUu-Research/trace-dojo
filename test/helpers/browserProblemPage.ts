import { createInterpreterRunner } from '../../src/interpreter/worker/interpreterRunner';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { generateInBrowser, generateMainInBrowser } from '../../src/problems/generation/generateInBrowser';
import type { GenerationOffer } from '../../src/problems/generation/offer';
import type { ChallengeTarget, MainGenerationInput } from '../../src/problems/generation/types';
import { type ProblemJob, runProblemJob } from './problemJobs';

declare global {
  var generateMainProblem: (input: MainGenerationInput) => ReturnType<typeof generateMainInBrowser>;
  var gradeAnswer: (
    target: ChallengeTarget,
    code: string,
    language: MainGenerationInput['language']
  ) => ReturnType<typeof gradeFillInBlankCode>;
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

globalThis.generateProblem = (offer) => generateInBrowser(offer, createGenerationWorker);
globalThis.generateMainProblem = (input) => generateMainInBrowser(input, createGenerationWorker);
globalThis.gradeAnswer = (target, code, language) => gradeFillInBlankCode(runner, target, code, language);

function createGenerationWorker(): Worker {
  return new Worker('/src/problems/generation/generationWorker.js', { type: 'module' });
}
