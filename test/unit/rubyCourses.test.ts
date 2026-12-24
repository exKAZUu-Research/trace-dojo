import { assert, expect, test } from 'vitest';

import { lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateGeneratedChallenge } from '../../src/problems/generation/instantiate';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { getCourseLanguage } from '../../src/problems/problemData';
import { instantiateProblem, nodeRunner } from '../helpers/nodeProblems';
import { programChoices } from '../helpers/programChoices';

const rubyCourses = [
  { courseId: 'rubyTuBeginner1', javaCourseId: 'tuBeginner1' },
  { courseId: 'rubyTuBeginner2', javaCourseId: 'tuBeginner2' },
];
const rubyLectures = rubyCourses.flatMap(({ courseId, javaCourseId }) =>
  lecturesByCourse.get(javaCourseId)!.map((javaLecture, index) => {
    const lecture = lecturesByCourse.get(courseId)?.[index];
    const name = `${courseId} lecture ${index + 1}`;
    assert.isDefined(lecture, name);
    return { name, courseId, lecture, javaLecture };
  })
);
const rubySources = [...sourcesById.values()].filter(({ courseId }) => courseId.startsWith('ruby'));
const challengeIds = rubyLectures.flatMap(({ lecture }) => lecture.challenge.regular);
/**
 * The share of random choices that the most common final board may take, which is the chance that a copied answer
 * fits. The movement lecture and the class-centred second course have fewer values to vary than the rest.
 */
const boardShareLimits = new Map(
  rubyLectures.flatMap(({ courseId, lecture, javaLecture }) =>
    [...lecture.main, ...lecture.challenge.regular].map((id) => [
      id,
      courseId === 'rubyTuBeginner1' && javaLecture !== lecturesByCourse.get('tuBeginner1')![0] ? 1 / 3 : 1 / 2,
    ])
  )
);
/** Problems that show how an uncaught exception stops a program, like the Java problems they correspond to. */
const problemsEndingWithException = new Set(['rubyException3']);

test.each(rubyLectures)(
  '$name covers every learning item of its Java lecture without outnumbering it',
  ({ courseId, lecture, javaLecture }) => {
    expect(getCourseLanguage(courseId)).toBe('ruby');
    expect(lecture.main.length).toBeLessThanOrEqual(javaLecture.main.length);
    expect(lecture.challenge.regular.length).toBeLessThanOrEqual(javaLecture.challenge.regular.length);
    // The challenge mode draws from these at random, so too few would repeat the same problem.
    expect(lecture.challenge.regular.length).toBeGreaterThanOrEqual(5);
    const items = learningItems(lecture.main);
    expect(items.size).toBeGreaterThanOrEqual(learningItems(javaLecture.main).size);
    for (const [item, count] of items) expect(count, item).toBeGreaterThanOrEqual(2);
  }
);

/** The number of problems of each learning item, which a title names before its number, as in `if文を使おう(2)`. */
function learningItems(ids: readonly string[]): Map<string, number> {
  const items = new Map<string, number>();
  for (const id of ids) {
    const item = sourcesById.get(id)!.title.replace(/\(\d+\)$/, '');
    items.set(item, (items.get(item) ?? 0) + 1);
  }
  return items;
}

test.each(rubyLectures)(
  '$name has no two problems that differ only in numbers, order or turning side',
  ({ lecture }) => {
    const shapes = [...lecture.main, ...lecture.challenge.regular].map((id) =>
      sourcesById
        .get(id)!
        .program.replaceAll(/<\d+-\d+>/g, 'N')
        .replaceAll(/(?<![\p{L}_\d@])\d+(?![\p{L}_\d])/gu, 'N')
        .replaceAll(/右を向く|左を向く/g, '向きを変える')
        .split('\n')
        .map((line) => line.trim())
        .toSorted()
        .join('\n')
    );
    expect(new Set(shapes).size).toBe(shapes.length);
  }
);

test.each(rubySources.map(({ sourceId, program }) => ({ sourceId, program })))(
  '$sourceId runs to its end, leaves turtles that learners can place and rarely repeats a final board',
  async ({ sourceId, program }) => {
    const choices = programChoices(program);
    const executedLines = new Set<string>();
    const finalBoards = new Map<string, number>();
    for (const choice of choices) {
      const { traceItems, uncaughtException } = await instantiateTemplate(nodeRunner, choice, '', 'ruby');
      executedLines.add(JSON.stringify([...new Set(traceItems.map(({ line }) => line))].toSorted((a, b) => a - b)));
      expect(uncaughtException !== undefined, uncaughtException).toBe(problemsEndingWithException.has(sourceId));
      const { board, turtles: finalTurtles } = traceItems.at(-1)!;
      expect(finalTurtles).not.toEqual([]);
      const answer = JSON.stringify([board, finalTurtles.map(({ x, y, dir }) => `${x},${y},${dir}`).toSorted()]);
      finalBoards.set(answer, (finalBoards.get(answer) ?? 0) + 1);
      for (const { turtles } of traceItems) {
        // The board editor puts only black turtles, one on each cell.
        expect(turtles.every(({ color }) => color === '#')).toBe(true);
        expect(new Set(turtles.map(({ x, y }) => `${x},${y}`)).size).toBe(turtles.length);
      }
    }
    // A random number must not skip the construct the problem teaches, such as an else branch.
    expect(executedLines.size).toBe(1);
    const limit = boardShareLimits.get(sourceId);
    assert.isDefined(limit, 'every source is published');
    expect(Math.max(...finalBoards.values()) / choices.length).toBeLessThanOrEqual(limit);
  }
);

const seeds = ['catalog-coverage', 'seed-1', 'seed-2', 'seed-3'];

test.each(challengeIds)(
  '%s gives a regular, a fill-in-blank and a bug-fix challenge for every seed',
  async (id) => {
    for (const seed of seeds) {
      const { traceItems } = await instantiateProblem(id, seed);
      expect(traceItems.at(-1)?.turtles).not.toEqual([]);
      for (const format of ['fillInBlank', 'bugFix'] as const) {
        // Each seed also draws the source's random numbers, so several seeds cover several of its programs.
        const exercise = await instantiateGeneratedChallenge(id, seed, format);
        assert.isDefined(exercise, `${format} ${seed}`);
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.correctProgram, 'ruby')).toEqual({
          status: 'correct',
        });
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.displayProgram, 'ruby')).toMatchObject({
          status: 'incorrect',
        });
      }
    }
  },
  120_000
);

// `;` leaves a condition such as `if n ; 0`, which is always true, and an assignment such as `n ; 3`, which does nothing.
test.each([
  { id: 'rubyChallengeI4TwoIfs', seed: 's12' },
  { id: 'rubyChallengeI5CaseThenIf', seed: 's3' },
  { id: 'rubyChallengeII2SameNameParam', seed: 's32' },
  { id: 'rubyChallengeII5SharedCounter', seed: 's52' },
  { id: 'rubyChallengeII8DiagonalCompare', seed: 's66' },
])('the blank of $id drawn by $seed cannot be solved with a semicolon', async ({ id, seed }) => {
  const exercise = await instantiateGeneratedChallenge(id, seed, 'fillInBlank');
  assert.isDefined(exercise);
  const program = exercise.displayProgram.replace('【1】', ';');
  expect(await gradeFillInBlankCode(nodeRunner, exercise, program, 'ruby')).toMatchObject({ status: 'incorrect' });
});
