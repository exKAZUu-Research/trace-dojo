import { assert, expect, test } from 'vitest';

import { lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateGeneratedChallenge } from '../../src/problems/generation/instantiate';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { getCourseLanguage } from '../../src/problems/problemData';
import { instantiateProblem, nodeRunner } from '../helpers/nodeProblems';
import { programChoices } from '../helpers/programChoices';

const phpCourses = [
  { courseId: 'phpTuBeginner1', javaCourseId: 'tuBeginner1' },
  { courseId: 'phpTuBeginner2', javaCourseId: 'tuBeginner2' },
];
const phpLectures = phpCourses.flatMap(({ courseId, javaCourseId }) =>
  lecturesByCourse.get(javaCourseId)!.map((javaLecture, index) => {
    const lecture = lecturesByCourse.get(courseId)?.[index];
    const name = `${courseId} lecture ${index + 1}`;
    assert.isDefined(lecture, name);
    return { name, courseId, lecture, javaLecture };
  })
);
const phpSources = [...sourcesById.values()].filter(({ courseId }) => courseId.startsWith('php'));
const challengeIds = phpLectures.flatMap(({ lecture }) => lecture.challenge.regular);
/**
 * The share of random choices that the most common final board may take, which is the chance that a copied answer
 * fits. The movement lecture and the class-centred second course have fewer values to vary than the rest.
 */
const boardShareLimits = new Map(
  phpLectures.flatMap(({ courseId, lecture, javaLecture }) =>
    [...lecture.main, ...lecture.challenge.regular].map((id) => [
      id,
      courseId === 'phpTuBeginner1' && javaLecture !== lecturesByCourse.get('tuBeginner1')![0] ? 1 / 3 : 1 / 2,
    ])
  )
);
/** Problems that show how an uncaught exception stops a program, like the Java problems they correspond to. */
const problemsEndingWithException = new Set(['phpException2']);

/** The learning items that PHP teaches under another name, or with other constructs, in place of the Java one. */
const phpItemsOf: Record<string, string[]> = {
  'else if文を使おう': ['elseif文を使おう'],
  switch文を使おう: ['switch文を使おう', 'match式を使おう'],
  メソッドを使おう: ['関数を使おう'],
  静的フィールド: ['静的プロパティ'],
  パッケージ: ['名前空間'],
  オーバーロード: ['デフォルト引数と名前付き引数', '可変長引数', '参照渡し'],
  オーバーロードとオーバーライド: ['引数のあるメソッドのオーバーライド'],
};

test.each(phpLectures)(
  '$name covers every learning item of its Java lecture without outnumbering it',
  ({ courseId, lecture, javaLecture }) => {
    expect(getCourseLanguage(courseId)).toBe('php');
    expect(lecture.main.length).toBeLessThanOrEqual(javaLecture.main.length);
    expect(lecture.challenge.regular.length).toBeLessThanOrEqual(javaLecture.challenge.regular.length);
    // The challenge mode draws from these at random, so too few would repeat the same problem.
    expect(lecture.challenge.regular.length).toBeGreaterThanOrEqual(5);
    const items = learningItems(lecture.main);
    const javaItems = [...learningItems(javaLecture.main).keys()];
    expect([...items.keys()]).toEqual(javaItems.flatMap((item) => phpItemsOf[item] ?? [item]));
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

test.each(phpLectures)(
  '$name has no two problems that differ only in numbers, order or turning side',
  ({ lecture }) => {
    const shapes = [...lecture.main, ...lecture.challenge.regular].map((id) =>
      sourcesById
        .get(id)!
        .program.replaceAll(/<\d+-\d+>/g, 'N')
        .replaceAll(/(?<![\p{L}_\d$])\d+(?![\p{L}_\d])/gu, 'N')
        .replaceAll(/右を向く|左を向く/g, '向きを変える')
        .split('\n')
        .map((line) => line.trim())
        .toSorted()
        .join('\n')
    );
    expect(new Set(shapes).size).toBe(shapes.length);
  }
);

test.each(phpSources.map(({ sourceId, program }) => ({ sourceId, program })))(
  '$sourceId runs to its end, leaves turtles that learners can place and rarely repeats a final board',
  async ({ sourceId, program }) => {
    const choices = programChoices(program);
    const executedLines = new Set<string>();
    const finalBoards = new Map<string, number>();
    for (const choice of choices) {
      const { traceItems, uncaughtException } = await instantiateTemplate(nodeRunner, choice, '', 'php');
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
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.correctProgram, 'php')).toEqual({
          status: 'correct',
        });
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.displayProgram, 'php')).toMatchObject({
          status: 'incorrect',
        });
      }
    }
  },
  120_000
);

test('an answer that reaches the final board only past a PHP warning is incorrect', async () => {
  const exercise = await instantiateGeneratedChallenge('phpChallengeI3StrideCounter', 'seed-1', 'fillInBlank');
  assert.isDefined(exercise);
  const answer = exercise.correctProgram.replace('$i = 0;', '$i = $i;');
  expect(answer).not.toBe(exercise.correctProgram);
  expect(await gradeFillInBlankCode(nodeRunner, exercise, answer, 'php')).toEqual({
    status: 'incorrect',
    detail: 'PHP printed a warning.',
  });
});

// These seeds draw a blank for a value that nothing reads or that changes nothing unless such blanks are rejected.
test.each([
  { id: 'phpChallengeI2ConstructionSnapshot', seed: 'q1', answer: ';' },
  { id: 'phpChallengeI8FirstMatch', seed: 'q12', answer: ';' },
  { id: 'phpChallengeI7LocalShadow', seed: 'q43', answer: '$未定義' },
])('the blank of $id drawn by $seed cannot be solved with $answer', async ({ id, seed, answer }) => {
  const exercise = await instantiateGeneratedChallenge(id, seed, 'fillInBlank');
  assert.isDefined(exercise);
  const program = exercise.displayProgram.replace('【1】', answer);
  expect(await gradeFillInBlankCode(nodeRunner, exercise, program, 'php')).toMatchObject({ status: 'incorrect' });
});
