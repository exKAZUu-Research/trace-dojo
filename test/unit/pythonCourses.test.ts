import { assert, expect, test } from 'vitest';

import { lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateGeneratedChallenge } from '../../src/problems/generation/instantiate';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { getCourseLanguage } from '../../src/problems/problemData';
import { nodeRunner } from '../helpers/nodeProblems';

const pythonCourses = [
  { courseId: 'pythonTuBeginner1', javaCourseId: 'tuBeginner1' },
  { courseId: 'pythonTuBeginner2', javaCourseId: 'tuBeginner2' },
];
const pythonSources = [...sourcesById.values()].filter(({ courseId }) => courseId.startsWith('python'));
const challengeIds = pythonCourses.flatMap(({ courseId }) =>
  (lecturesByCourse.get(courseId) ?? []).flatMap(({ challenge }) => challenge.regular)
);
const randomNumber = /<(\d+)-(\d+)>/;
/**
 * The share of random choices that the most common final board may take, which is the chance that a copied answer
 * fits. The movement lecture and the class-centred second course have fewer values to vary than the rest.
 */
const answeredProblems = pythonCourses.flatMap(({ courseId }) =>
  (lecturesByCourse.get(courseId) ?? []).flatMap(({ main, challenge }, lectureIndex) =>
    [...main, ...challenge.regular].map((id) => ({
      id,
      limit: courseId === 'pythonTuBeginner1' && lectureIndex > 0 ? 1 / 3 : 1 / 2,
    }))
  )
);
/** Problems that show how an uncaught exception stops a program, like the Java problems they correspond to. */
const problemsEndingWithException = new Set(['pythonException2', 'pythonException5']);

test.each(pythonCourses)(
  '$courseId has as many problems as $javaCourseId in each lecture',
  ({ courseId, javaCourseId }) => {
    expect(getCourseLanguage(courseId)).toBe('python');
    expect(problemCounts(courseId)).toEqual(problemCounts(javaCourseId));
  }
);

function problemCounts(courseId: string): { main: number; challenge: number }[] | undefined {
  return lecturesByCourse.get(courseId)?.map(({ main, challenge }) => ({
    main: main.length,
    challenge: challenge.regular.length,
  }));
}

test.each(pythonSources.map(({ sourceId, program }) => ({ sourceId, program })))(
  '$sourceId runs to its end and leaves turtles that learners can place',
  async ({ sourceId, program }) => {
    const executedLines = new Set<string>();
    for (const choice of programChoices(program)) {
      const { traceItems, uncaughtException } = await instantiateTemplate(nodeRunner, choice, '', 'python');
      executedLines.add(JSON.stringify([...new Set(traceItems.map(({ line }) => line))].toSorted((a, b) => a - b)));
      expect(uncaughtException !== undefined).toBe(problemsEndingWithException.has(sourceId));
      expect(traceItems.at(-1)?.turtles).not.toEqual([]);
      for (const { turtles } of traceItems) {
        // The board editor puts only black turtles, one on each cell.
        expect(turtles.every(({ color }) => color === '#')).toBe(true);
        expect(new Set(turtles.map(({ x, y }) => `${x},${y}`)).size).toBe(turtles.length);
      }
    }
    // A random number must not skip the construct the problem teaches, such as an else branch.
    expect(executedLines.size).toBe(1);
  }
);

test.each(answeredProblems)(
  '$id gives one final board to at most $limit of its random choices',
  async ({ id, limit }) => {
    const choices = programChoices(sourcesById.get(id)!.program);
    const counts = new Map<string, number>();
    for (const choice of choices) {
      const { traceItems } = await instantiateTemplate(nodeRunner, choice, '', 'python');
      const { board, turtles } = traceItems.at(-1)!;
      const answer = JSON.stringify([board, turtles.map(({ x, y, dir }) => `${x},${y},${dir}`).toSorted()]);
      counts.set(answer, (counts.get(answer) ?? 0) + 1);
    }
    expect(Math.max(...counts.values()) / choices.length).toBeLessThanOrEqual(limit);
  }
);

/** Every program a template can become, one for each choice of its random numbers. */
function programChoices(template: string): string[] {
  let programs = [template];
  while (randomNumber.test(programs[0]))
    programs = programs.flatMap((program) => {
      const [marker, min, max] = randomNumber.exec(program)!;
      return Array.from({ length: Number(max) - Number(min) }, (_, i) =>
        program.replace(marker, String(Number(min) + i))
      );
    });
  return programs;
}

test.each(['fillInBlank', 'bugFix'] as const)(
  'every Python challenge problem generates playable %s exercises',
  async (format) => {
    expect(challengeIds).toHaveLength(160);
    // Each seed also draws the source's random numbers, so several seeds cover several of its programs.
    for (const id of challengeIds)
      for (const seed of ['catalog-coverage', 'seed-1', 'seed-2', 'seed-3']) {
        const exercise = await instantiateGeneratedChallenge(id, seed, format);
        assert.isDefined(exercise, `${id} ${seed}`);
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.correctProgram, 'python'), id).toEqual({
          status: 'correct',
        });
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.displayProgram, 'python'), id).toMatchObject({
          status: 'incorrect',
        });
      }
  },
  600_000
);

// These seeds draw a blank in code that never runs or for an unused name or value unless such blanks are rejected.
test.each([
  { id: 'pythonChallengeII8CornerCheck', seed: '23500000-9876-4edc-abcd-000000000145', answer: 'pass' },
  { id: 'pythonChallengeI3EmptyRange', seed: 'q5', answer: 'unknown' },
  { id: 'pythonChallengeI3OddCounter', seed: 'q7', answer: 'unknown' },
  { id: 'pythonChallengeI5SkippedElif', seed: 'q83', answer: '!=' },
  {
    id: 'pythonChallengeI5SkippedElif',
    seed: '23500000-9876-4edc-abcd-000000000025',
    answer: 'elif unknown_name',
  },
  {
    id: 'pythonChallengeI5SkippedElif',
    seed: '23500000-9876-4edc-abcd-000000000027',
    answer: 'elif unknown_name and',
  },
  {
    id: 'pythonChallengeI8OverwriteElement',
    seed: '23500000-9876-4edc-abcd-000000000037',
    answer: 'object()',
  },
  {
    id: 'pythonChallengeI8ElementCopy',
    seed: '23500000-9876-4edc-abcd-000000000071',
    answer: 'object()',
  },
  { id: 'pythonChallengeI5FallbackState', seed: 'q4', answer: 'object()' },
  { id: 'pythonChallengeII6AnyOrder', seed: 'q30', answer: 'object()' },
])('the blank of $id cannot be solved with $answer', async ({ id, seed, answer }) => {
  const exercise = await instantiateGeneratedChallenge(id, seed, 'fillInBlank');
  assert.isDefined(exercise);
  const program = exercise.displayProgram.replace('【1】', answer);
  expect(await gradeFillInBlankCode(nodeRunner, exercise, program, 'python')).toMatchObject({ status: 'incorrect' });
});
