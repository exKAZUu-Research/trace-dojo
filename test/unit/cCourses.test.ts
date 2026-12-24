import { assert, expect, test } from 'vitest';

import { lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateGeneratedChallenge } from '../../src/problems/generation/instantiate';
import { collectCCandidates } from '../../src/problems/generation/languages/c/collectCandidates';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { nodeRunner } from '../helpers/nodeProblems';
import { programChoices } from '../helpers/programChoices';

const cCourses = [
  { courseId: 'cTuBeginner1', javaCourseId: 'tuBeginner1' },
  { courseId: 'cTuBeginner2', javaCourseId: 'tuBeginner2' },
];
const lectures = cCourses.flatMap(({ courseId, javaCourseId }) => {
  const javaLectures = lecturesByCourse.get(javaCourseId) ?? [];
  return (lecturesByCourse.get(courseId) ?? []).map((lecture, index) => ({
    lecture: `${courseId} ${index + 1}`,
    c: lecture,
    java: javaLectures[index],
    ids: [...lecture.main, ...lecture.challenge.regular],
    /**
     * The share of random choices that the most common final board may take, which is the chance that a copied
     * answer fits. The movement lecture and the second course, built around structs and pointers, have fewer values to vary than the rest.
     */
    limit: courseId === 'cTuBeginner1' && index > 0 ? 1 / 3 : 1 / 2,
  }));
});
const boardShareLimits = new Map(lectures.flatMap(({ ids, limit }) => ids.map((id) => [id, limit] as const)));
const cSources = [...sourcesById.values()].filter(({ courseId }) => courseId.startsWith('cTu'));

test.each(cCourses)('$courseId has a counterpart of each lecture of $javaCourseId', ({ courseId, javaCourseId }) => {
  expect(lecturesByCourse.get(courseId)).toHaveLength(lecturesByCourse.get(javaCourseId)!.length);
});

test.each(lectures)('$lecture keeps its problem counts within those the requirements allow', ({ c, java }) => {
  expect(c.main.length).toBeLessThanOrEqual(java.main.length);
  expect(c.challenge.regular.length).toBeLessThanOrEqual(java.challenge.regular.length);
  // A challenge draws its problem at random from the lecture's list, which must not keep repeating one problem.
  expect(c.challenge.regular.length).toBeGreaterThanOrEqual(5);
  for (const format of ['fillInBlank', 'bugFix'] as const) expect(c.challenge[format]).toEqual(c.challenge.regular);

  const cTopics = topicsOf(c.main);
  // Every topic of the Java lecture keeps a C counterpart with at least two problems, numbered in display order.
  expect(cTopics.size).toBe(topicsOf(java.main).size);
  for (const numbers of cTopics.values()) {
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

test.each(lectures)('$lecture has no two programs that differ only in their numbers', ({ ids }) => {
  const shapes = ids.map((id) => sourcesById.get(id)!.program.replaceAll(/<\d+-\d+>|\d+/g, '#'));
  expect(new Set(shapes).size).toBe(ids.length);
});

test.each(cSources.map(({ sourceId, program }) => ({ sourceId, program })))(
  '$sourceId runs to its end, leaves turtles that learners can place and rarely repeats a final board',
  async ({ sourceId, program }) => {
    const choices = programChoices(program);
    const executedLines = new Set<string>();
    const finalBoards = new Map<string, number>();
    for (const choice of choices) {
      const { traceItems, uncaughtException } = await instantiateTemplate(nodeRunner, choice, '', 'c');
      assert.isAbove(traceItems.length, 1, `${sourceId} does not run:\n${choice}`);
      executedLines.add(JSON.stringify([...new Set(traceItems.map(({ line }) => line))].toSorted((a, b) => a - b)));
      expect(uncaughtException, choice).toBeUndefined();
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

test.each(lectures.flatMap(({ c }) => c.challenge.regular.map((id) => ({ id }))))(
  '$id generates playable blank and repair exercises',
  async ({ id }) => {
    // Each seed also draws the source's random numbers, so several seeds cover several of its programs.
    for (const format of ['fillInBlank', 'bugFix'] as const)
      for (const seed of ['catalog-coverage', 'seed-1', 'seed-2', 'seed-3']) {
        const exercise = await instantiateGeneratedChallenge(id, seed, format);
        assert.isDefined(exercise, `${id} ${format} ${seed}`);
        if (format === 'fillInBlank') expect(exercise.answer, id).not.toMatch(/;$/);
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.correctProgram, 'c'), id).toEqual({
          status: 'correct',
        });
        expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.displayProgram, 'c'), id).toMatchObject({
          status: 'incorrect',
        });
      }
  },
  120_000
);

// These seeds draw a blank in code that never runs, for an unused value, or in an assignment that could change nothing.
test.each([
  { id: 'cChallengeI5OverlappingRanges', seed: 'q53', answer: 'new_turtle(0, 0)' },
  { id: 'cChallengeII3PairedUpdate', seed: 'q55', answer: ';' },
  { id: 'cChallengeII8AliasedRow', seed: 'q26', answer: '7' },
])('the blank of $id cannot be solved with $answer', async ({ id, seed, answer }) => {
  const exercise = await instantiateGeneratedChallenge(id, seed, 'fillInBlank');
  assert.isDefined(exercise);
  const program = exercise.displayProgram.replace('【1】', answer);
  expect(await gradeFillInBlankCode(nodeRunner, exercise, program, 'c')).toMatchObject({ status: 'incorrect' });
});

test('a function or a pointer to one is replaced only by one that takes the same parameters', () => {
  const text = `void corner(Turtle *t) {}
void step(Turtle *t) {}
void walk(Turtle *t, int n) {}
void run(Turtle *t, void (*callback)(Turtle *), void (*step)(Turtle *, int)) {
  void (*saved)(Turtle *) = callback;
  void (*counted)(Turtle *, int) = walk;
  void (*chosen)(Turtle *) = saved;
  callback(t);
  step(t, 2);
}
int main(void) {
  run(t, corner, walk);
}`;
  const candidates = collectCCandidates(text, ['variableReference', 'call', 'return']);
  const replacements = (before: string): string[] | undefined => {
    const start = text.indexOf(before) + before.length;
    return candidates.find((c) => c.start === start && /^\w+$/.test(text.slice(c.start, c.end)))?.replacements;
  };
  expect(replacements('(*chosen)(Turtle *) = ')).toEqual(['corner', 'callback']);
  expect(replacements('= saved;\n  ')).toEqual(['corner', 'saved', 'chosen']);
  expect(replacements('callback(t);\n  ')).toEqual(['walk', 'counted']);
  expect(replacements('run(t, ')).toEqual(['step']);
});
