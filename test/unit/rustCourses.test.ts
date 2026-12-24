import { assert, expect, test } from 'vitest';

import {
  getRegularProgram,
  lecturesByCourse,
  mainEntriesById,
  sourcesById,
} from '../../src/problems/courses/mainEntries';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateGeneratedChallenge } from '../../src/problems/generation/instantiate';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { getCourseLanguage } from '../../src/problems/problemData';
import { nodeRunner } from '../helpers/nodeProblems';
import { programChoices } from '../helpers/programChoices';

const rustCourses = [
  { courseId: 'rustTuBeginner1', javaCourseId: 'tuBeginner1' },
  { courseId: 'rustTuBeginner2', javaCourseId: 'tuBeginner2' },
];
const lectures = rustCourses.flatMap(({ courseId, javaCourseId }) =>
  lecturesByCourse.get(javaCourseId)!.map((java, index) => ({
    courseId,
    // A missing lecture fails here rather than leaving its checks out.
    lecture: lecturesByCourse.get(courseId)![index]!,
    java,
    // The movement lecture and the ownership- and struct-centred second course have fewer values to vary than the rest.
    limit: courseId === 'rustTuBeginner1' && index > 0 ? 1 / 3 : 1 / 2,
  }))
);
const problems = lectures.flatMap(({ lecture, limit }) =>
  [...lecture.main, ...lecture.challenge.regular].map((id) => ({ id, program: sourcesById.get(id)!.program, limit }))
);
const challengeIds = lectures.flatMap(({ lecture }) => lecture.challenge.regular);
// Each seed also draws the source's random numbers, so several seeds cover several of its programs.
const seeds = ['catalog-coverage', 'seed-1', 'seed-2', 'seed-3'];

test.each(lectures.map(({ courseId, lecture, java }) => ({ courseId, id: lecture.id, lecture, java })))(
  '$courseId $id practises every topic of its Java lecture without exceeding its problem counts',
  ({ courseId, lecture, java }) => {
    expect(getCourseLanguage(courseId)).toBe('rust');
    const topics = topicCounts(lecture.main);
    expect([...topics.keys()].toSorted()).toHaveLength(topicCounts(java.main).size);
    for (const [topic, count] of topics) expect(count, topic).toBeGreaterThanOrEqual(2);
    // A title numbers its problem within its topic, in the order the lecture lists them.
    const numbered = [...topics].flatMap(([topic, count]) =>
      Array.from({ length: count }, (_, i) => `${topic}(${i + 1})`)
    );
    expect(lecture.main.map((id) => mainEntriesById.get(id)!.title)).toEqual(numbered);
    expect(lecture.main.length).toBeLessThanOrEqual(java.main.length);
    // Challenge mode draws from the lecture's sources, so too few of them would repeat the same problem.
    expect(lecture.challenge.regular.length).toBeGreaterThanOrEqual(5);
    expect(lecture.challenge.regular.length).toBeLessThanOrEqual(java.challenge.regular.length);
  }
);

/** The number of ordinary problems of each topic, which a title names before its number, as in `while文を使おう(2)`. */
function topicCounts(ids: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const id of ids) {
    const topic = mainEntriesById.get(id)!.title.replace(/\(\d+\)$/, '');
    counts.set(topic, (counts.get(topic) ?? 0) + 1);
  }
  return counts;
}

test.each(lectures.map(({ lecture }) => ({ id: lecture.id, lecture })))(
  '$id has no two programs that differ only in their numbers, their turning direction or their statement order',
  ({ lecture }) => {
    const ids = [...lecture.main, ...lecture.challenge.regular];
    const shapes = new Map<string, string>();
    for (const id of ids) {
      const shape = sourcesById
        .get(id)!
        .program.replaceAll(/<\d+-\d+>|\d+/g, '#')
        .replaceAll(/[右左]を向く/g, 'turn')
        .split('\n')
        .map((line) => line.trim())
        .toSorted()
        .join('\n');
      expect(shapes.get(shape), id).toBeUndefined();
      shapes.set(shape, id);
    }
  }
);

test.each(problems)(
  '$id runs every random choice to its end on the same lines and gives one final board to at most $limit of them',
  async ({ program, limit }) => {
    const choices = programChoices(program);
    const executedLines = new Set<string>();
    const answers = new Map<string, number>();
    for (const choice of choices) {
      const { traceItems, uncaughtException } = await instantiateTemplate(nodeRunner, choice, '', 'rust');
      expect(uncaughtException, choice).toBeUndefined();
      for (const { turtles } of traceItems) {
        // The board editor puts only black turtles, one on each cell.
        expect(turtles.every(({ color }) => color === '#')).toBe(true);
        expect(new Set(turtles.map(({ x, y }) => `${x},${y}`)).size).toBe(turtles.length);
      }
      executedLines.add(JSON.stringify([...new Set(traceItems.map(({ line }) => line))].toSorted((a, b) => a - b)));
      const { board, turtles } = traceItems.at(-1)!;
      expect(turtles).not.toEqual([]);
      const answer = JSON.stringify([board, turtles.map(({ x, y, dir }) => `${x},${y},${dir}`).toSorted()]);
      answers.set(answer, (answers.get(answer) ?? 0) + 1);
    }
    // A random number must not skip the construct the problem teaches, such as an else branch.
    expect(executedLines.size).toBe(1);
    expect(Math.max(...answers.values()) / choices.length).toBeLessThanOrEqual(limit);
  }
);

test.each(challengeIds)('%s generates playable regular exercises', async (id) => {
  const template = getRegularProgram(id, 'challenge');
  assert.isDefined(template);
  const programs = new Set<string>();
  for (const seed of seeds) {
    const { displayProgram, traceItems, uncaughtException } = await instantiateTemplate(
      nodeRunner,
      template,
      seed,
      'rust'
    );
    expect(uncaughtException, seed).toBeUndefined();
    expect(traceItems.length, seed).toBeGreaterThan(1);
    programs.add(displayProgram);
  }
  expect(programs.size).toBeGreaterThan(1);
});

test.each(challengeIds.flatMap((id) => (['fillInBlank', 'bugFix'] as const).map((format) => ({ id, format }))))(
  '$id generates playable $format exercises',
  async ({ id, format }) => {
    for (const seed of seeds) {
      const exercise = await instantiateGeneratedChallenge(id, seed, format);
      assert.isDefined(exercise, `${id} ${seed}`);
      expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.correctProgram, 'rust')).toEqual({
        status: 'correct',
      });
      expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.displayProgram, 'rust')).toMatchObject({
        status: 'incorrect',
        // A bug has to leave a program that runs, so that the learner can trace it.
        ...(format === 'bugFix' && { detail: 'The final state differs from the expected one.' }),
      });
    }
  },
  60_000
);

// These seeds draw a blank in code that never runs or for a value that nothing reads unless such blanks are rejected.
test.each([
  { id: 'rustChallengeI5OverlappingRanges', seed: 'probe-4', answers: ['前に進む', '右を向く', '左を向く'] },
  { id: 'rustChallengeII2DelayedRequest', seed: 'probe-52', answers: ['0', '3', '7'] },
])('the blank of $id drawn by $seed takes none of $answers', async ({ id, seed, answers }) => {
  const exercise = await instantiateGeneratedChallenge(id, seed, 'fillInBlank');
  assert.isDefined(exercise);
  for (const answer of answers.filter((text) => text !== exercise.answer)) {
    const program = exercise.displayProgram.replace('【1】', answer);
    expect(await gradeFillInBlankCode(nodeRunner, exercise, program, 'rust'), answer).toMatchObject({
      status: 'incorrect',
    });
  }
});
