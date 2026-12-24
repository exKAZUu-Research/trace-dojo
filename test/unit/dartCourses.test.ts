import { assert, expect, test } from 'vitest';

import { lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateGeneratedChallenge } from '../../src/problems/generation/instantiate';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { nodeRunner } from '../helpers/nodeProblems';
import { programChoices } from '../helpers/programChoices';

const dartCourses = [
  { courseId: 'dartTuBeginner1', javaCourseId: 'tuBeginner1' },
  { courseId: 'dartTuBeginner2', javaCourseId: 'tuBeginner2' },
];
const lectures = dartCourses.flatMap(({ courseId, javaCourseId }) => {
  const javaLectures = lecturesByCourse.get(javaCourseId) ?? [];
  return (lecturesByCourse.get(courseId) ?? []).map((lecture, index) => ({
    lecture: `${courseId} ${index + 1}`,
    dart: lecture,
    java: javaLectures[index],
    /**
     * The share of random choices that the most common final board may take, which is the chance that a copied
     * answer fits. The movement lecture and the class-centred second course have fewer values to vary than the rest.
     */
    limit: courseId === 'dartTuBeginner1' && index > 0 ? 1 / 3 : 1 / 2,
  }));
});
/** Problems that show how an uncaught exception stops a program. */
const problemsEndingWithException = new Set<string>(['dartException2']);

test.each(dartCourses)('$courseId has a counterpart of each lecture of $javaCourseId', ({ courseId, javaCourseId }) => {
  expect(lecturesByCourse.get(courseId)).toHaveLength(lecturesByCourse.get(javaCourseId)!.length);
});

test.each(lectures)('$lecture keeps its problem counts within those the requirements allow', ({ dart, java }) => {
  expect(dart.main.length).toBeLessThanOrEqual(java.main.length);
  expect(dart.challenge.regular.length).toBeLessThanOrEqual(java.challenge.regular.length);
  // A challenge draws its problem at random from the lecture's list, which must not keep repeating one problem.
  expect(dart.challenge.regular.length).toBeGreaterThanOrEqual(5);
  for (const format of ['fillInBlank', 'bugFix'] as const)
    expect(dart.challenge[format]).toEqual(dart.challenge.regular);

  const dartTopics = topicsOf(dart.main);
  // Every topic of the Java lecture keeps a Dart counterpart with at least two problems, numbered in display order.
  expect(dartTopics.size).toBe(topicsOf(java.main).size);
  for (const numbers of dartTopics.values()) {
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

test.each(lectures)('$lecture has no two programs that differ only in their numbers', ({ dart }) => {
  const ids = [...dart.main, ...dart.challenge.regular];
  const shapes = ids.map((id) => sourcesById.get(id)!.program.replaceAll(/<\d+-\d+>|\d+/g, '#'));
  expect(new Set(shapes).size).toBe(ids.length);
});

test.each(
  lectures.flatMap(({ dart, limit }) => [...dart.main, ...dart.challenge.regular].map((id) => ({ id, limit })))
)(
  '$id runs to its end, leaves turtles that learners can place and rarely repeats a final board',
  async ({ id, limit }) => {
    const choices = programChoices(sourcesById.get(id)!.program);
    const executedLines = new Set<string>();
    const finalBoards = new Map<string, number>();
    for (const choice of choices) {
      const { traceItems, uncaughtException } = await instantiateTemplate(nodeRunner, choice, '', 'dart');
      executedLines.add(JSON.stringify([...new Set(traceItems.map(({ line }) => line))].toSorted((a, b) => a - b)));
      expect(uncaughtException !== undefined, `${uncaughtException}\n${choice}`).toBe(
        problemsEndingWithException.has(id)
      );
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
    expect(Math.max(...finalBoards.values()) / choices.length).toBeLessThanOrEqual(limit);
  }
);

test.each(lectures.flatMap(({ dart }) => dart.challenge.regular.map((id) => ({ id }))))(
  '$id generates playable blank and repair exercises',
  async ({ id }) => {
    // Each seed also draws the source's random numbers, so several seeds cover several of its programs.
    for (const format of ['fillInBlank', 'bugFix'] as const)
      for (const seed of ['catalog-coverage', 'seed-1', 'seed-2', 'seed-3']) {
        const exercise = await instantiateGeneratedChallenge(id, seed, format);
        assert.isDefined(exercise, `${id} ${format} ${seed}`);
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.correctProgram, 'dart'), id).toEqual({
          status: 'correct',
        });
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.displayProgram, 'dart'), id).toMatchObject({
          status: 'incorrect',
        });
      }
  }
);

// These seeds draw a blank for a value that nothing reads or that is overwritten unless such blanks are rejected.
test.each([
  { id: 'dartChallengeI2OverwrittenCandidate', seed: 'seed-6', answer: ';' },
  { id: 'dartChallengeI7LocalShadow', seed: 'seed-4', answer: ';' },
  { id: 'dartChallengeI8FirstMatch', seed: 'seed-19', answer: '99' },
])('the blank of $id drawn by $seed cannot be solved with $answer', async ({ id, seed, answer }) => {
  const exercise = await instantiateGeneratedChallenge(id, seed, 'fillInBlank');
  assert.isDefined(exercise);
  const program = exercise.displayProgram.replace('【1】', answer);
  expect(await gradeFillInBlankCode(nodeRunner, exercise, program, 'dart')).toMatchObject({ status: 'incorrect' });
});
