import { assert, expect, test } from 'vitest';

import { getRegularProgram, lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateGeneratedChallenge } from '../../src/problems/generation/instantiate';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { getCourseLanguage } from '../../src/problems/problemData';
import { nodeRunner } from '../helpers/nodeProblems';

const typescriptCourses = [
  { courseId: 'typescriptTuBeginner1', javaCourseId: 'tuBeginner1' },
  { courseId: 'typescriptTuBeginner2', javaCourseId: 'tuBeginner2' },
];
/** The Java topics whose TypeScript counterparts teach another construct under another name. */
const javaTopicOf: Record<string, string> = {
  関数を使おう: 'メソッドを使おう',
  静的プロパティ: '静的フィールド',
  組み込みオブジェクト: 'パッケージ',
  引数の渡し方: 'オーバーロード',
  デフォルト引数とオーバーライド: 'オーバーロードとオーバーライド',
};
const lectures = typescriptCourses.flatMap(({ courseId, javaCourseId }) => {
  const javaLectures = lecturesByCourse.get(javaCourseId) ?? [];
  return (lecturesByCourse.get(courseId) ?? []).map((lecture, index) => ({
    name: `${courseId} ${lecture.id}`,
    courseId,
    lecture,
    java: javaLectures[index],
    /**
     * The share of random choices that the most common final board may take, which is the chance that a copied answer
     * fits. The movement lecture and the class-centred second course have fewer values to vary than the rest.
     */
    limit: courseId === 'typescriptTuBeginner1' && index > 0 ? 1 / 3 : 1 / 2,
  }));
});
const randomNumber = /<(\d+)-(\d+)>/;
/** Each seed also draws a source's random numbers, so several seeds cover several of its programs. */
const challengeSeeds = ['catalog-coverage', 'seed-1', 'seed-2', 'seed-3'];
/** Problems that show how an uncaught exception stops a program, like the Java problems they correspond to. */
const problemsEndingWithException = new Set(['typescriptException2', 'typescriptException4']);

test.each(lectures)(
  '$name has no fewer problems than it needs and no more than its Java lecture',
  ({ courseId, lecture, java }) => {
    expect(getCourseLanguage(courseId)).toBe('typescript');
    expect(lecture.main.length).toBeLessThanOrEqual(java.main.length);
    for (const format of ['regular', 'fillInBlank', 'bugFix'] as const) {
      expect(lecture.challenge[format].length).toBeLessThanOrEqual(java.challenge[format].length);
      // The challenge mode draws from the list of the chosen format, which must be enough to vary.
      expect(lecture.challenge[format].length).toBeGreaterThanOrEqual(5);
    }
    // Every Java topic keeps at least two ordinary problems, or its only one.
    const counts = topicCounts(lecture.main);
    const javaCounts = topicCounts(java.main);
    expect([...counts.keys()].map((topic) => javaTopicOf[topic] ?? topic)).toEqual([...javaCounts.keys()]);
    for (const [topic, count] of counts)
      expect(count, topic).toBeGreaterThanOrEqual(Math.min(2, javaCounts.get(javaTopicOf[topic] ?? topic)!));
  }
);

/** The number of ordinary problems on each topic, in the order the lecture teaches them. */
function topicCounts(ids: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const id of ids) {
    const topic = topicOf(sourcesById.get(id)!.title);
    counts.set(topic, (counts.get(topic) ?? 0) + 1);
  }
  return counts;
}

function topicOf(title: string): string {
  return title.replace(/\(\d+\)$/, '');
}

test.each(lectures)('$name numbers the problems of each topic in the order it lists them', ({ lecture }) => {
  const titles = lecture.main.map((id) => sourcesById.get(id)!.title);
  const numbered = new Map<string, number>();
  for (const title of titles) {
    const topic = topicOf(title);
    const number = (numbered.get(topic) ?? 0) + 1;
    numbered.set(topic, number);
    expect(title).toBe(`${topic}(${number})`);
  }
});

test.each(lectures)('$name has no two problems that differ only in numbers, order, or turning side', ({ lecture }) => {
  const ids = [...lecture.main, ...lecture.challenge.regular];
  const shapes = new Map<string, string>();
  for (const id of ids) {
    const lines = sourcesById
      .get(id)!
      .program.replaceAll(/<\d+-\d+>|\d+/g, '#')
      .replaceAll(/右を向く|左を向く/g, '向きを変える')
      .split('\n')
      .map((line) => line.trim());
    for (const shape of new Set([lines.join('\n'), lines.toSorted().join('\n')])) {
      expect(shapes.get(shape), id).toBeUndefined();
      shapes.set(shape, id);
    }
  }
});

test.each(
  lectures.flatMap(({ lecture, limit }) => [...lecture.main, ...lecture.challenge.regular].map((id) => ({ id, limit })))
)('$id runs to its end, leaves turtles that learners can place, and varies its final board', async ({ id, limit }) => {
  const choices = programChoices(sourcesById.get(id)!.program);
  const executedLines = new Set<string>();
  const boardCounts = new Map<string, number>();
  for (const choice of choices) {
    const { traceItems, uncaughtException } = await instantiateTemplate(nodeRunner, choice, '', 'typescript');
    executedLines.add(JSON.stringify([...new Set(traceItems.map(({ line }) => line))].toSorted((a, b) => a - b)));
    expect(uncaughtException !== undefined, uncaughtException).toBe(problemsEndingWithException.has(id));
    expect(traceItems.at(-1)?.turtles).not.toEqual([]);
    for (const { turtles } of traceItems) {
      // The board editor puts only black turtles, one on each cell.
      expect(turtles.every(({ color }) => color === '#')).toBe(true);
      expect(new Set(turtles.map(({ x, y }) => `${x},${y}`)).size).toBe(turtles.length);
    }
    const { board, turtles } = traceItems.at(-1)!;
    const answer = JSON.stringify([board, turtles.map(({ x, y, dir }) => `${x},${y},${dir}`).toSorted()]);
    boardCounts.set(answer, (boardCounts.get(answer) ?? 0) + 1);
  }
  // A random number must not skip the construct the problem teaches, such as an else branch.
  expect(executedLines.size).toBe(1);
  expect(Math.max(...boardCounts.values()) / choices.length).toBeLessThanOrEqual(limit);
});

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

test.each(
  (['fillInBlank', 'bugFix'] as const).flatMap((format) =>
    lectures.flatMap(({ lecture }) => lecture.challenge[format].map((id) => ({ id, format })))
  )
)(
  '$id generates playable $format exercises',
  async ({ id, format }) => {
    for (const seed of challengeSeeds) {
      const exercise = await instantiateGeneratedChallenge(id, seed, format);
      assert.isDefined(exercise, seed);
      expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.correctProgram, 'typescript')).toEqual({
        status: 'correct',
      });
      expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.displayProgram, 'typescript')).toMatchObject({
        status: 'incorrect',
        // A bug has to leave a program that runs, so that the learner can trace it.
        ...(format === 'bugFix' && { detail: 'The final state differs from the expected one.' }),
      });
    }
  },
  60_000
);

test.each(lectures.flatMap(({ lecture }) => lecture.challenge.regular))(
  '%s runs as a regular challenge',
  async (id) => {
    const program = getRegularProgram(id, 'challenge');
    assert.isDefined(program);
    for (const seed of challengeSeeds) {
      const { traceItems, uncaughtException } = await instantiateTemplate(nodeRunner, program, seed, 'typescript');
      expect(uncaughtException, seed).toBeUndefined();
      expect(traceItems.at(-1)?.turtles, seed).not.toEqual([]);
    }
  }
);

// These seeds draw a blank in code that never runs or for a value that nothing reads unless such blanks are rejected.
test.each([
  { id: 'typescriptChallengeI5SkippedElseIf', seed: 'probe-15', answers: ['===', '!==', '<', '>'] },
  { id: 'typescriptChallengeI5SkippedElseIf', seed: 'probe-23', answers: ['else if (false)'] },
  { id: 'typescriptChallengeI2HeightFirst', seed: 'probe-67', answers: ['0', '50'] },
  { id: 'typescriptChallengeI8DifferentLabel', seed: 'probe-1', answers: ['0', '50'] },
])('the blank of $id drawn by $seed takes none of $answers', async ({ id, seed, answers }) => {
  const exercise = await instantiateGeneratedChallenge(id, seed, 'fillInBlank');
  assert.isDefined(exercise);
  for (const answer of answers.filter((text) => text !== exercise.answer)) {
    const program = exercise.displayProgram.replace('【1】', answer);
    expect(await gradeFillInBlankCode(nodeRunner, exercise, program, 'typescript'), answer).toMatchObject({
      status: 'incorrect',
    });
  }
});
