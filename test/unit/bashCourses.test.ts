import { assert, expect, test } from 'vitest';

import { lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateGeneratedChallenge } from '../../src/problems/generation/instantiate';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { getCourseLanguage } from '../../src/problems/problemData';
import { instantiateProblem, nodeRunner } from '../helpers/nodeProblems';
import { programChoices } from '../helpers/programChoices';

const bashCourses = [
  { courseId: 'bashTuBeginner1', javaCourseId: 'tuBeginner1' },
  { courseId: 'bashTuBeginner2', javaCourseId: 'tuBeginner2' },
];
const bashLectures = bashCourses.flatMap(({ courseId, javaCourseId }) =>
  lecturesByCourse.get(javaCourseId)!.map((javaLecture, index) => {
    const lecture = lecturesByCourse.get(courseId)?.[index];
    const name = `${courseId} lecture ${index + 1}`;
    assert.isDefined(lecture, name);
    return { name, courseId, lecture, javaLecture };
  })
);
const bashSources = [...sourcesById.values()].filter(({ courseId }) => courseId.startsWith('bash'));
const challengeIds = bashLectures.flatMap(({ lecture }) => lecture.challenge.regular);
/**
 * The share of random choices that the most common final board may take, which is the chance that a copied answer
 * fits. The movement lecture and the class-centred second course have fewer values to vary than the rest.
 */
const boardShareLimits = new Map(
  bashLectures.flatMap(({ courseId, lecture, javaLecture }) =>
    [...lecture.main, ...lecture.challenge.regular].map((id) => [
      id,
      courseId === 'bashTuBeginner1' && javaLecture !== lecturesByCourse.get('tuBeginner1')![0] ? 1 / 3 : 1 / 2,
    ])
  )
);

test.each(bashCourses)('$courseId has as many lectures as $javaCourseId', ({ courseId, javaCourseId }) => {
  expect(lecturesByCourse.get(courseId)).toHaveLength(lecturesByCourse.get(javaCourseId)!.length);
});

test.each(bashLectures)(
  '$name has at least as many learning items as its Java lecture, enough problems of each, and no more problems in total',
  ({ courseId, lecture, javaLecture }) => {
    expect(getCourseLanguage(courseId)).toBe('bash');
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

test.each(bashLectures)('$name has no two problems that differ only in numbers, turns or line order', ({ lecture }) => {
  const shapes = [...lecture.main, ...lecture.challenge.regular].map((id) =>
    sourcesById
      .get(id)!
      .program.replaceAll(/<\d+-\d+>|(?<![\w$])\d+(?!\w)/g, 'N')
      .replaceAll(/[右左]を向く/g, 'を向く')
      .split('\n')
      .toSorted()
      .join('\n')
  );
  expect(new Set(shapes).size).toBe(shapes.length);
});

test.each(bashSources.map(({ sourceId, program }) => ({ sourceId, program })))(
  '$sourceId runs to its end, leaves turtles that learners can place and rarely repeats a final board',
  async ({ sourceId, program }) => {
    const choices = programChoices(program);
    const executedLines = new Set<string>();
    const finalBoards = new Map<string, number>();
    for (const choice of choices) {
      const { traceItems, uncaughtException, stderr } = await instantiateTemplate(nodeRunner, choice, '', 'bash');
      executedLines.add(JSON.stringify([...new Set(traceItems.map(({ line }) => line))].toSorted((a, b) => a - b)));
      expect(uncaughtException).toBeUndefined();
      // Bash reports an error such as a misspelled command and runs on.
      expect(stderr).toBe('');
      const { board, turtles: finalTurtles } = traceItems.at(-1)!;
      expect(finalTurtles).not.toEqual([]);
      const answer = JSON.stringify([board, finalTurtles.map(({ x, y, dir }) => `${x},${y},${dir}`).toSorted()]);
      finalBoards.set(answer, (finalBoards.get(answer) ?? 0) + 1);
      for (const { turtles, vars } of traceItems) {
        // An answer with an empty variable cannot be submitted.
        expect(Object.values(vars)).not.toContain('');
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
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.correctProgram, 'bash')).toEqual({
          status: 'correct',
        });
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.displayProgram, 'bash')).toMatchObject({
          status: 'incorrect',
        });
      }
    }
  },
  120_000
);

test('rejects an answer that draws the right board after an error Bash only reports', async () => {
  const problem = await instantiateTemplate(nodeRunner, 'turtle_new t 2 2\n前に進む "$t"', '', 'bash');
  const grade = (code: string): ReturnType<typeof gradeFillInBlankCode> =>
    gradeFillInBlankCode(nodeRunner, problem, code, 'bash');
  expect(await grade('turtle_new t 2 2\n前に進む "$t"')).toEqual({ status: 'correct' });
  expect(await grade('turtle_new t 2 2\n前へ進む "$t"\n前に進む "$t"')).toMatchObject({ status: 'incorrect' });
  // Bash reads a variable without a value as 0.
  expect(await grade('turtle_new t "$(( 2 + unknown ))" 2\n前に進む "$t"')).toMatchObject({
    status: 'incorrect',
  });
});

// This seed draws a blank for a `case` pattern that no run reaches unless such blanks are rejected.
test('a blank cannot be solved with an arbitrary value', async () => {
  const exercise = await instantiateGeneratedChallenge('bashChallengeII7TranslatedException', 'q30', 'fillInBlank');
  assert.isDefined(exercise);
  const program = exercise.displayProgram.replace('【1】', '9');
  expect(await gradeFillInBlankCode(nodeRunner, exercise, program, 'bash')).toMatchObject({ status: 'incorrect' });
});
