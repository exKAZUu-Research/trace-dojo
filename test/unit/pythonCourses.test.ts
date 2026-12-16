import { assert, expect, test } from 'vitest';

import { lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
import type { CourseLanguage } from '../../src/problems/courses/manifest';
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
/** Problems that show how an uncaught exception stops a program, like the Java problems they correspond to. */
const problemsEndingWithException = new Set(['pythonException2', 'pythonException5']);

test.each(pythonCourses)(
  '$courseId has as many problems as $javaCourseId in each lecture',
  ({ courseId, javaCourseId }) => {
    expect(getCourseLanguage(courseId)).toBe('python');
    expect(problemCounts(courseId)).toEqual(problemCounts(javaCourseId));
  }
);

test('no Python problem gives the answer of a problem in another language', { timeout: 60_000 }, async () => {
  const answers = new Map<string, Set<string>>();
  for (const { sourceId, program, courseId } of sourcesById.values())
    answers.set(sourceId, await finalStates(program, getCourseLanguage(courseId)));
  const shared: string[] = [];
  for (const python of pythonSources) {
    const javaCourseId = pythonCourses.find(({ courseId }) => courseId === python.courseId)?.javaCourseId;
    const own = answers.get(python.sourceId)!;
    for (const other of sourcesById.values()) {
      if (other.courseId.startsWith('python')) continue;
      const theirs = answers.get(other.sourceId)!;
      // Elsewhere, small boards make chance matches unavoidable, so only a match for every choice of random numbers counts.
      const isCounterpart = other.courseId === javaCourseId && other.lectureIndex === python.lectureIndex;
      if (isCounterpart ? [...own].some((state) => theirs.has(state)) : [...own].every((state) => theirs.has(state)))
        shared.push(`${python.sourceId} ${other.sourceId}`);
    }
  }
  expect(shared).toEqual([]);
});

/** The final boards and turtles over every choice of the program's random numbers. */
async function finalStates(template: string, language: CourseLanguage): Promise<Set<string>> {
  let programs = [template];
  while (randomNumber.test(programs[0]))
    programs = programs.flatMap((program) => {
      const [marker, min, max] = randomNumber.exec(program)!;
      return Array.from({ length: Number(max) - Number(min) }, (_, i) =>
        program.replace(marker, String(Number(min) + i))
      );
    });
  const states = new Set<string>();
  for (const program of programs) {
    const { traceItems } = await instantiateTemplate(nodeRunner, program, '', language);
    const { board, turtles } = traceItems.at(-1)!;
    states.add(JSON.stringify([board, turtles.map(({ x, y, dir, color }) => `${x},${y},${dir},${color}`).toSorted()]));
  }
  return states;
}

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
