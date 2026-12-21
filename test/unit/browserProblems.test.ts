import { describe, expect, test } from 'vitest';

import { getCourseLanguage, getLecture, getMainEntry, sourcesById } from '../../src/problems/courses/mainEntries';
import type { MainGenerationInput } from '../../src/problems/generation/types';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { browserEngines, openBrowserInterpreterPage } from '../helpers/browserInterpreterSession';
import { challengeBases, productSourceIds } from '../helpers/courseSources';
import { javascriptSessionCourse } from '../helpers/manifestSessionCourse';
import { nodeRunner } from '../helpers/nodeProblems';
import { type ProblemJob, runProblemJob } from '../helpers/problemJobs';

const JOBS_PER_MESSAGE = 100;

describe.each(browserEngines)('%s', (engine) => {
  test('JavaScript declaration repair grades the initial exception and corrected code in browser workers', async () => {
    const entry = getMainEntry('javascriptBasics', 'variables', 'javascriptBasics-decrease-bugFix');
    if (!entry?.seed || entry.format !== 'bugFix') throw new Error('Missing seeded repair');
    const session = await openBrowserInterpreterPage(
      'test/helpers/browserProblemPage.ts',
      'generateMainProblem',
      engine
    );
    try {
      const request: MainGenerationInput = {
        kind: 'main',
        language: entry.language,
        programTemplate: entry.program,
        selectors: entry.selectors,
        format: entry.format,
        seed: entry.seed,
      };
      const verdicts = await session.page.evaluate(async (input) => {
        const exercise = await globalThis.generateMainProblem(input);
        if (!exercise) throw new Error('Missing declaration repair');
        return [
          await globalThis.gradeAnswer(exercise, exercise.displayProgram, input.language),
          await globalThis.gradeAnswer(exercise, input.programTemplate, input.language),
        ];
      }, request);
      expect(verdicts).toEqual([
        { status: 'incorrect', detail: 'The program threw an exception.' },
        { status: 'correct' },
      ]);
    } finally {
      await session.close();
    }
  }, 60_000);

  test.each(['Java', 'JavaScript'] as const)(
    'ordinary %s entries use their template, seed and source rules in the generation worker',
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
            selectors: [{ selector: 'call' }],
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

  test('only session-seeded exercises retry unplayable number draws', async () => {
    const session = await openBrowserInterpreterPage(
      'test/helpers/browserProblemPage.ts',
      'generateMainProblem',
      engine
    );
    try {
      const generate = (input: MainGenerationInput): ReturnType<typeof globalThis.generateMainProblem> =>
        session.page.evaluate((request) => globalThis.generateMainProblem(request), input);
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

function productJobs(): ProblemJob[] {
  return [...productSourceIds].flatMap((id) => {
    const { program, courseId } = sourcesById.get(id)!;
    const seeds = /<\d+-\d+>/.test(program) ? ['browser-seed-1', 'browser-seed-2'] : [''];
    return seeds.map((seed) => ({ template: program, language: getCourseLanguage(courseId), seed }));
  });
}

test.each(browserEngines)(
  '%s grades seeded C++ main and challenge edits in browser workers',
  async (engine) => {
    const courseId = 'cppBasics';
    const chapter = getLecture(courseId, 'movement');
    if (!chapter) throw new Error('Missing C++ movement chapter');
    const session = await openBrowserInterpreterPage(
      'test/helpers/browserProblemPage.ts',
      'generateMainProblem',
      engine
    );
    try {
      for (const format of ['fillInBlank', 'bugFix'] as const) {
        const entry = chapter.main
          .map((id) => getMainEntry(courseId, 'movement', id))
          .find((e) => e?.format === format);
        if (!entry?.seed) throw new Error('Missing seeded C++ entry');
        const source = chapter.challenge[format][0]!;
        const results = await session.page.evaluate(
          async ({ input, source, courseId, model }) => {
            const main = await globalThis.generateMainProblem(input);
            const challenge = await globalThis.generateProblem({
              status: 'generate',
              candidates: [source],
              format: input.format,
              seed: 'browser',
              ticket: 'test',
              predecessor: 0,
              courseId,
              lectureIndex: 0,
            });
            const verdicts = [];
            for (const [target, solution] of [
              [main, input.programTemplate],
              [challenge?.snapshot, model],
            ] as const) {
              if (!target) throw new Error('Missing C++ generated exercise');
              const starter = target.displayProgram.replace('【1】', '');
              const wrong = await globalThis.gradeAnswer(target, starter, input.language);
              const right = await globalThis.gradeAnswer(target, solution, input.language);
              verdicts.push(wrong.status, right.status);
            }
            return verdicts;
          },
          {
            input: {
              kind: 'main',
              language: entry.language,
              programTemplate: entry.program,
              format,
              selectors: entry.selectors,
              seed: entry.seed,
            } satisfies MainGenerationInput,
            source,
            courseId,
            model: sourcesById.get(source)!.program,
          }
        );
        expect(results).toEqual(['incorrect', 'correct', 'incorrect', 'correct']);
      }
    } finally {
      await session.close();
    }
  },
  60_000
);
