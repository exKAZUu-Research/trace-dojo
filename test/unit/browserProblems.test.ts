import { describe, expect, test } from 'vitest';

import { mainEntriesById } from '../../src/problems/courses/mainEntries';
import type { MainGenerationInput } from '../../src/problems/generation/types';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { publicProblems } from '../../src/problems/publicProblems';
import { browserEngines, openBrowserInterpreterPage } from '../helpers/browserInterpreterSession';
import { challengeBases, practiceDefinitions } from '../helpers/courseSources';
import { nodeRunner } from '../helpers/nodeProblems';
import { type ProblemJob, runProblemJob } from '../helpers/problemJobs';

const JOBS_PER_MESSAGE = 100;

describe.each(browserEngines)('%s', (engine) => {
  test('ordinary Java entries use their template, seed and source selectors in the generation worker', async () => {
    const programTemplate = `public class Main {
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
          language: 'java',
          programTemplate,
          seed: `fixture-${format}`,
          selectors: [{ selector: 'call' }],
          format,
        };
        const canonical = await instantiateTemplate(nodeRunner, 'java', programTemplate, request.seed);
        const exercise = await generate(request);
        if (!exercise) throw new Error(`Missing ${format} Java exercise`);
        expect(exercise).toMatchObject({ finalBoard: canonical.finalBoard, finalTurtles: canonical.finalTurtles });
        expect(await generate(request)).toEqual(exercise);
        expect(await generate({ ...request, selectors: [] })).toBeUndefined();
        const grade = (code: string): ReturnType<typeof globalThis.gradeJavaAnswer> =>
          session.page.evaluate(({ target, code }) => globalThis.gradeJavaAnswer(target, code), {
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
      const repair: MainGenerationInput = {
        kind: 'main',
        language: 'java',
        format: 'bugFix',
        selectors: [{ selector: 'logicalOperator' }],
        seed: '1797300000162',
        programTemplate:
          'class Main { public static void main(String[] args) { Turtle t = new Turtle(); if (<1-3> == 1 && t.canMoveForward()) t.forward(); } }',
      };
      expect(await generate(repair)).toBeUndefined();
      const automatic = { ...repair, resampleNumbers: true };
      const recovered = await generate(automatic);
      expect(recovered?.displayProgram).toContain('2 == 1 ||');
      expect(await generate(automatic)).toEqual(recovered);
      const blank: MainGenerationInput = {
        ...automatic,
        format: 'fillInBlank',
        selectors: [{ selector: 'break' }],
        seed: '1797300000971',
        programTemplate:
          'class Main { public static void main(String[] args) { Turtle t = new Turtle(); for (int i = 0; i < 2; i++) { t.forward(); if (i == <0-2>) break; } } }',
      };
      const recoveredBlank = await generate(blank);
      expect(recoveredBlank?.displayProgram).toContain('if (i == 0) 【1】');
    } finally {
      await session.close();
    }
  }, 60_000);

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
          candidates: [challengeBases[0].sourceId],
          seed: 'browser-seed',
        };
        const exercise = await session.page.evaluate((request) => globalThis.generateProblem(request), offer);
        expect(exercise?.snapshot.displayProgram).not.toEqual(challengeBases[0].program);
        const model = await nodeRunner.executeProgram('java', challengeBases[0].program);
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
    ...[...mainEntriesById.values()].map(({ program }) => program),
    ...practiceDefinitions.map(({ program }) => program),
    ...challengeBases.map(({ program }) => program),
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
