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
    const seeds = /<\d+-\d+>/.test(program) ? Array.from({ length: 30 }, (_, i) => `seed-${i}`) : [''];
    for (const seed of seeds) {
      const { traceItems, uncaughtException } = await instantiateTemplate(nodeRunner, program, seed, 'python');
      expect(uncaughtException !== undefined).toBe(problemsEndingWithException.has(sourceId));
      expect(traceItems.at(-1)?.turtles).not.toEqual([]);
      for (const { turtles } of traceItems) {
        // The board editor puts only black turtles, one on each cell.
        expect(turtles.every(({ color }) => color === '#')).toBe(true);
        expect(new Set(turtles.map(({ x, y }) => `${x},${y}`)).size).toBe(turtles.length);
      }
    }
  }
);

test.each(['fillInBlank', 'bugFix'] as const)(
  'every Python challenge problem generates playable %s exercises',
  async (format) => {
    expect(challengeIds).toHaveLength(160);
    for (const id of challengeIds) {
      const exercise = await instantiateGeneratedChallenge(id, 'catalog-coverage', format);
      assert.isDefined(exercise, id);
      expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.correctProgram, 'python'), id).toEqual({
        status: 'correct',
      });
      expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.displayProgram, 'python'), id).toMatchObject({
        status: 'incorrect',
      });
    }
  },
  120_000
);
