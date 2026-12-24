import { assert, expect, test } from 'vitest';

import { lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateGeneratedChallenge } from '../../src/problems/generation/instantiate';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { nodeRunner } from '../helpers/nodeProblems';
import { programChoices } from '../helpers/programChoices';

const goCourses = [
  { courseId: 'goTuBeginner1', javaCourseId: 'tuBeginner1' },
  { courseId: 'goTuBeginner2', javaCourseId: 'tuBeginner2' },
];
/** The Java topics whose Go counterparts teach another construct or go by another name. */
const goTopicOf: Record<string, string | string[]> = {
  while文を使おう: '条件だけのfor文を使おう',
  メソッドを使おう: '関数を使おう',
  配列を使おう: 'スライスを使おう',
  複数のオブジェクトを使おう: 'ポインタを使おう',
  クラスを作ろう: '構造体を作ろう',
  コンストラクタ: 'コンストラクタ関数',
  カプセル化: 'フィールドを直接変えよう',
  カプセル化なし: 'フィールドを直接変えよう',
  カプセル化あり: ['ゲッターとセッター', '範囲を確かめるメソッド'],
  静的メソッド: 'パッケージレベルの関数',
  静的フィールド: 'パッケージレベルの変数',
  継承: '構造体の埋め込み',
  オーバーライド: '同名のメソッド',
  ポリモルフィズム: 'インタフェース',
  パッケージ: '標準パッケージ',
  オーバーロード: '可変長引数',
  オーバーロードとオーバーライド: '関数値',
  例外: 'エラー処理',
  独自に定義した例外: '独自のエラー型',
  二次元配列: '二次元スライス',
  三次元配列: '三次元スライス',
};
const lectures = goCourses.flatMap(({ courseId, javaCourseId }) =>
  lecturesByCourse.get(javaCourseId)!.map((java, index) => ({
    lecture: `${courseId} ${index + 1}`,
    go: lecturesByCourse.get(courseId)![index],
    java,
    /**
     * The share of random choices that the most common final board may take, which is the chance that a copied
     * answer fits. The movement lecture and the struct-centred second course have fewer values to vary than the rest.
     */
    limit: courseId === 'goTuBeginner1' && index > 0 ? 1 / 3 : 1 / 2,
  }))
);
/** Problems that show how an unrecovered panic stops a program, like the Java problems on uncaught exceptions. */
const problemsEndingWithPanic = new Set<string>(['goException2', 'goException5']);

test.each(lectures)('$lecture keeps its problem counts within those the requirements allow', ({ go, java }) => {
  expect(go.main.length).toBeLessThanOrEqual(java.main.length);
  expect(go.challenge.regular.length).toBeLessThanOrEqual(java.challenge.regular.length);
  // A challenge draws its problem at random from the lecture's list, which must not keep repeating one problem.
  expect(go.challenge.regular.length).toBeGreaterThanOrEqual(5);
  for (const format of ['fillInBlank', 'bugFix'] as const) expect(go.challenge[format]).toEqual(go.challenge.regular);

  const goTopics = topicsOf(go.main);
  // Every topic of the Java lecture keeps a Go counterpart with at least two problems, numbered in display order.
  const expectedTopics = [...topicsOf(java.main).keys()].flatMap((topic) => goTopicOf[topic] ?? topic);
  expect([...goTopics.keys()]).toEqual([...new Set(expectedTopics)]);
  for (const numbers of goTopics.values()) {
    expect(numbers.length).toBeGreaterThanOrEqual(2);
    expect(numbers).toEqual(numbers.map((_, index) => index + 1));
  }
});

/** The display numbers of the main problems by the topic their titles name, as in `if文を使おう(2)`. */
function topicsOf(ids: readonly string[]): Map<string, number[]> {
  const topics = new Map<string, number[]>();
  for (const id of ids) {
    const [, topic, number] = /^(.*?)(?:\((\d+)\))?$/.exec(sourcesById.get(id)!.title)!;
    topics.set(topic, [...(topics.get(topic) ?? []), Number(number ?? 1)]);
  }
  return topics;
}

test.each(lectures)('$lecture has no two programs that differ only in numbers, order or turning side', ({ go }) => {
  const shapes = [...go.main, ...go.challenge.regular].map((id) =>
    sourcesById
      .get(id)!
      .program.replaceAll(/<\d+-\d+>/g, 'N')
      .replaceAll(/(?<![\p{L}_\d])\d+(?![\p{L}_\d])/gu, 'N')
      .replaceAll(/右を向く|左を向く/g, '向きを変える')
      .split('\n')
      .map((line) => line.trim())
      .toSorted()
      .join('\n')
  );
  expect(new Set(shapes).size).toBe(shapes.length);
});

test.each(
  lectures.flatMap(({ go, limit }) =>
    [...go.main, ...go.challenge.regular].map((id) => ({ id, limit, program: sourcesById.get(id)!.program }))
  )
)(
  '$id runs to its end, leaves turtles that learners can place and rarely repeats a final board',
  async ({ id, limit, program }) => {
    const choices = programChoices(program);
    const executedLines = new Set<string>();
    const finalBoards = new Map<string, number>();
    for (const choice of choices) {
      const { traceItems, uncaughtException } = await instantiateTemplate(nodeRunner, choice, '', 'go');
      assert.isAbove(traceItems.length, 1, `${id} does not run:\n${choice}`);
      executedLines.add(JSON.stringify([...new Set(traceItems.map(({ line }) => line))].toSorted((a, b) => a - b)));
      expect(uncaughtException !== undefined, `${uncaughtException}\n${choice}`).toBe(problemsEndingWithPanic.has(id));
      for (const { turtles } of traceItems) {
        // The board editor puts only black turtles, one on each cell.
        expect(turtles.every(({ color }) => color === '#')).toBe(true);
        expect(new Set(turtles.map(({ x, y }) => `${x},${y}`)).size).toBe(turtles.length);
      }
      const { board, turtles } = traceItems.at(-1)!;
      expect(turtles).not.toEqual([]);
      const answer = JSON.stringify([board, turtles.map(({ x, y, dir }) => `${x},${y},${dir}`).toSorted()]);
      finalBoards.set(answer, (finalBoards.get(answer) ?? 0) + 1);
    }
    // A random number must not skip the construct the problem teaches, such as an else branch.
    expect(executedLines.size).toBe(1);
    expect(Math.max(...finalBoards.values()) / choices.length).toBeLessThanOrEqual(limit);
  }
);

test.each(lectures.flatMap(({ go }) => go.challenge.regular.map((id) => ({ id }))))(
  '$id generates playable blank and repair exercises',
  async ({ id }) => {
    // Each seed also draws the source's random numbers, so several seeds cover several of its programs.
    for (const format of ['fillInBlank', 'bugFix'] as const)
      for (const seed of ['catalog-coverage', 'seed-1', 'seed-2', 'seed-3']) {
        const exercise = await instantiateGeneratedChallenge(id, seed, format);
        assert.isDefined(exercise, `${id} ${format} ${seed}`);
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.correctProgram, 'go'), id).toEqual({
          status: 'correct',
        });
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.displayProgram, 'go'), id).toMatchObject({
          status: 'incorrect',
        });
      }
  },
  120_000
);
