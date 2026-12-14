import { describe, expect, test } from 'vitest';

import { challengeBases } from '../../src/problems/catalog/java/definitions';
import { practiceDefinitions } from '../../src/problems/practice/definitions';
import { problemIdToProgram } from '../../src/problems/problemData';
import { publicProblems } from '../../src/problems/publicProblems';
import { browserEngines, openBrowserInterpreterPage } from '../helpers/browserInterpreterSession';
import { nodeRunner } from '../helpers/nodeProblems';
import { type ProblemJob, runProblemJob } from '../helpers/problemJobs';

const JOBS_PER_MESSAGE = 100;

describe.each(browserEngines)('%s', (engine) => {
  test('generates every problem and runs every model program as Node.js does', async () => {
    const jobs = productJobs();
    const expected = [];
    for (const job of jobs) expected.push(await runProblemJob(nodeRunner, job));

    const session = await openBrowserInterpreterPage('test/helpers/browserProblemPage.ts', 'runProblemJobs', engine);
    try {
      for (const format of ['fillInBlank', 'bugFix'] as const) {
        const offer = {
          status: 'generate' as const,
          format,
          courseId: 'tuBeginner1',
          lectureIndex: 0,
          ticket: 'browser-test',
          predecessor: 0,
          candidates: [challengeBases[0].id],
          seed: 'browser-seed',
        };
        const exercise = await session.page.evaluate((request) => globalThis.generateProblem(request), offer);
        expect(exercise?.snapshot.displayProgram).not.toEqual(challengeBases[0].java);
        const model = await nodeRunner.executeProgram('java', challengeBases[0].java);
        expect(model).toMatchObject({
          kind: 'executed',
          finalBoard: exercise?.snapshot.finalBoard,
          finalTurtles: exercise?.snapshot.finalTurtles,
        });
      }
      for (let start = 0; start < jobs.length; start += JOBS_PER_MESSAGE) {
        const actual = await session.page.evaluate(
          (chunk) => globalThis.runProblemJobs(chunk),
          jobs.slice(start, start + JOBS_PER_MESSAGE)
        );
        for (const [index, result] of actual.entries())
          expect(result, JSON.stringify(jobs[start + index])).toEqual(expected[start + index]);
      }
    } finally {
      await session.close();
    }
  }, 600_000);
});

/** What the pages ask of the interpreter for the problems the product serves, with two seeds for random numbers. */
function productJobs(): ProblemJob[] {
  const javaTemplates = [
    ...Object.values(problemIdToProgram),
    ...practiceDefinitions.map(({ program }) => program),
    ...challengeBases.map(({ java }) => java),
  ];
  const programs = [
    ...javaTemplates.map((template) => ({ language: 'java' as const, template })),
    ...publicProblems.map(({ programTemplate }) => ({ language: 'python' as const, template: programTemplate })),
  ];
  const jobs: ProblemJob[] = programs.flatMap(({ language, template }) =>
    (/<\d+-\d+>/.test(template) ? ['browser-seed-1', 'browser-seed-2'] : ['']).map((seed): ProblemJob => ({
      kind: 'instantiate',
      language,
      template,
      seed,
    }))
  );
  return jobs;
}
