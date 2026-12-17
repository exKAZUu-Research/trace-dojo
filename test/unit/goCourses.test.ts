import { assert, expect, test } from 'vitest';

import { lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateGeneratedChallenge } from '../../src/problems/generation/instantiate';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { nodeRunner } from '../helpers/nodeProblems';

const goCourses = [
  { courseId: 'goTuBeginner1', javaCourseId: 'tuBeginner1' },
  { courseId: 'goTuBeginner2', javaCourseId: 'tuBeginner2' },
];
const lectures = goCourses.flatMap(({ courseId, javaCourseId }) => {
  const javaLectures = lecturesByCourse.get(javaCourseId) ?? [];
  return (lecturesByCourse.get(courseId) ?? []).map((lecture, index) => ({
    lecture: `${courseId} ${index + 1}`,
    go: lecture,
    java: javaLectures[index],
    /**
     * The share of random choices that the most common final board may take, which is the chance that a copied
     * answer fits. The movement lecture and the struct-centred second course have fewer values to vary than the rest.
     */
    limit: courseId === 'goTuBeginner1' && index > 0 ? 1 / 3 : 1 / 2,
  }));
});
const goSources = [...sourcesById.values()].filter(({ courseId }) => courseId.startsWith('go'));
const randomNumber = /<(\d+)-(\d+)>/;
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
  expect(goTopics.size).toBe(topicsOf(java.main).size);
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

test.each(lectures)('$lecture has no two programs that differ only in their numbers', ({ go }) => {
  const ids = [...go.main, ...go.challenge.regular];
  const shapes = ids.map((id) => sourcesById.get(id)!.program.replaceAll(/<\d+-\d+>|\d+/g, '#'));
  expect(new Set(shapes).size).toBe(ids.length);
});

test.each(goSources.map(({ sourceId, program }) => ({ sourceId, program })))(
  '$sourceId runs to its end and leaves turtles that learners can place',
  async ({ sourceId, program }) => {
    const executedLines = new Set<string>();
    for (const choice of programChoices(program)) {
      const { traceItems, uncaughtException } = await instantiateTemplate(nodeRunner, choice, '', 'go');
      assert.isAbove(traceItems.length, 1, `${sourceId} does not run:\n${choice}`);
      executedLines.add(JSON.stringify([...new Set(traceItems.map(({ line }) => line))].toSorted((a, b) => a - b)));
      expect(uncaughtException !== undefined, `${uncaughtException}\n${choice}`).toBe(
        problemsEndingWithPanic.has(sourceId)
      );
      expect(traceItems.at(-1)?.turtles).not.toEqual([]);
      for (const { turtles } of traceItems) {
        // The board editor puts only black turtles, one on each cell.
        expect(turtles.every(({ color }) => color === '#')).toBe(true);
        expect(new Set(turtles.map(({ x, y }) => `${x},${y}`)).size).toBe(turtles.length);
      }
    }
    // A random number must not skip the construct the problem teaches, such as an else branch.
    expect(executedLines.size).toBe(1);
  }
);

test.each(lectures.flatMap(({ go, limit }) => [...go.main, ...go.challenge.regular].map((id) => ({ id, limit }))))(
  '$id gives one final board to at most $limit of its random choices',
  async ({ id, limit }) => {
    const choices = programChoices(sourcesById.get(id)!.program);
    const counts = new Map<string, number>();
    for (const choice of choices) {
      const { traceItems } = await instantiateTemplate(nodeRunner, choice, '', 'go');
      const { board, turtles } = traceItems.at(-1)!;
      const answer = JSON.stringify([board, turtles.map(({ x, y, dir }) => `${x},${y},${dir}`).toSorted()]);
      counts.set(answer, (counts.get(answer) ?? 0) + 1);
    }
    expect(Math.max(...counts.values()) / choices.length).toBeLessThanOrEqual(limit);
  }
);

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
