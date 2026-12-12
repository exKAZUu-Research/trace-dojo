import { describe, expect, test } from 'vitest';

import { challengeBases } from '../../src/problems/catalog/java/definitions';
import type { MainGenerationInput } from '../../src/problems/generation/types';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { practiceDefinitions } from '../../src/problems/practice/definitions';
import { problemIdToProgram } from '../../src/problems/problemData';
import { browserEngines, openBrowserInterpreterPage } from '../helpers/browserInterpreterSession';
import { javascriptSessionCourse } from '../helpers/manifestSessionCourse';
import { nodeRunner } from '../helpers/nodeProblems';
import { type ProblemJob, runProblemJob } from '../helpers/problemJobs';

const JOBS_PER_MESSAGE = 100;

describe.each(browserEngines)('%s', (engine) => {
  test.each(['Java', 'JavaScript'] as const)(
    'ordinary %s entries use their template, seed and lecture selectors in the generation worker',
    async (name) => {
      const language = name === 'Java' ? 'java' : 'javascript';
      const programTemplate =
        language === 'javascript'
          ? javascriptSessionCourse.lectures[0].problems.corner.program.replace('3, 3', '<2-4>, 3')
          : `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(<1-3>, 2);
        t.前に進む();
        t.右を向く();
    }
}`;
      const session = await openBrowserInterpreterPage(
        'test/helpers/browserProblemPage.ts',
        'generateMainProblem',
        engine
      );
      try {
        const generate = (input: MainGenerationInput): ReturnType<typeof globalThis.generateMainProblem> =>
          session.page.evaluate((request) => globalThis.generateMainProblem(request), input);
        for (const format of ['fillInBlank', 'bugFix'] as const) {
          const request: MainGenerationInput = {
            kind: 'main',
            language,
            programTemplate,
            seed: `fixture-${format}`,
            selectors: ['call'],
            format,
          };
          const exercise = await generate(request);
          const canonical = await instantiateTemplate(nodeRunner, programTemplate, request.seed, language);
          if (!exercise) throw new Error(`Missing ${format} ${name} exercise`);
          expect(exercise).toMatchObject({ finalBoard: canonical.finalBoard, finalTurtles: canonical.finalTurtles });
          expect(await generate(request)).toEqual(exercise);
          expect(await generate({ ...request, selectors: [] })).toBeUndefined();
          const grade = (code: string): ReturnType<typeof globalThis.gradeAnswer> =>
            session.page.evaluate(({ target, code, language }) => globalThis.gradeAnswer(target, code, language), {
              language: request.language,
              target: exercise,
              code,
            });
          if (format === 'fillInBlank') {
            const parts = exercise.displayProgram.split('【1】');
            expect(parts).toHaveLength(2);
            expect(canonical.displayProgram.startsWith(parts[0])).toBe(true);
            expect(canonical.displayProgram.endsWith(parts[1])).toBe(true);
          } else {
            await expect(grade(exercise.displayProgram)).resolves.toMatchObject({ status: 'incorrect' });
          }
          await expect(grade(canonical.displayProgram)).resolves.toMatchObject({ status: 'correct' });
        }
      } finally {
        await session.close();
      }
    },
    60_000
  );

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
  const templates = [
    ...Object.values(problemIdToProgram),
    ...practiceDefinitions.map(({ program }) => program),
    ...challengeBases.map(({ java }) => java),
  ];
  const jobs: ProblemJob[] = templates.flatMap((template) =>
    (/<\d+-\d+>/.test(template) ? ['browser-seed-1', 'browser-seed-2'] : ['']).map((seed): ProblemJob => ({
      kind: 'instantiate',
      template,
      seed,
    }))
  );
  return jobs;
}
