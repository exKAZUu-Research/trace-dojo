import { expect, test } from 'vitest';

import { challengeBases } from '../../src/problems/catalog/java/definitions';
import { pythonChallengeBases } from '../../src/problems/catalog/python/definitions';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiatePythonChallenge } from '../../src/problems/generation/languages/python/instantiate';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { courseIdToLectureIndexToProblemIds, problemIdToName } from '../../src/problems/problemData';
import { publicCourses, publicProblems } from '../../src/problems/publicProblems';
import { nodeRunner } from '../helpers/nodeProblems';

/** Problems that show how an uncaught exception stops a program, like the Java problems they correspond to. */
const problemsEndingWithException = new Set(['pythonException2', 'pythonException5']);

test.each(publicCourses)('$courseId has as many Python problems as Java ones in each lecture', (course) => {
  const javaCounts = courseIdToLectureIndexToProblemIds[course.courseId].map((ids, lectureIndex) => ({
    regular: ids.length,
    challenge: challengeBases.filter((base) => base.courseId === course.courseId && base.lectureIndex === lectureIndex)
      .length,
  }));
  expect(
    course.lectures.map(({ regularProblems, challengeProblems }) => ({
      regular: regularProblems.length,
      challenge: challengeProblems.length,
    }))
  ).toEqual(javaCounts);
});

test('every Python problem has an ID and a title of its own', () => {
  const ids = publicProblems.map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.filter((id) => Object.hasOwn(problemIdToName, id))).toEqual([]);
  expect(publicProblems.filter(({ title }) => !title)).toEqual([]);
});

test.each(publicProblems)('$id runs to its end and leaves turtles that learners can place', async (problem) => {
  const seeds = /<\d+-\d+>/.test(problem.programTemplate) ? Array.from({ length: 30 }, (_, i) => `seed-${i}`) : [''];
  for (const seed of seeds) {
    const { traceItems, uncaughtException } = await instantiateTemplate(
      nodeRunner,
      'python',
      problem.programTemplate,
      seed
    );
    expect(uncaughtException !== undefined).toBe(problemsEndingWithException.has(problem.id));
    expect(traceItems.at(-1)?.turtles).not.toEqual([]);
    for (const { turtles } of traceItems) {
      // The board editor puts only black turtles, one on each cell.
      expect(turtles.every(({ color }) => color === '#')).toBe(true);
      expect(new Set(turtles.map(({ x, y }) => `${x},${y}`)).size).toBe(turtles.length);
    }
  }
});

test.each(['fillInBlank', 'bugFix'] as const)(
  'every Python challenge problem generates playable %s exercises',
  async (format) => {
    for (const base of pythonChallengeBases) {
      const result = instantiatePythonChallenge(base.id, 'catalog-coverage', format);
      expect(result, base.id).toBeDefined();
      if (!result) continue;
      expect(await gradeFillInBlankCode(nodeRunner, result, result.correctProgram, 'python'), base.id).toEqual({
        status: 'correct',
      });
      expect(await gradeFillInBlankCode(nodeRunner, result, result.displayProgram, 'python'), base.id).toMatchObject({
        status: 'incorrect',
      });
    }
  }
);
