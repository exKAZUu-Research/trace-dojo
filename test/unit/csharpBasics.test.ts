import { assert, expect, test } from 'vitest';

import { getExerciseCandidates } from '../../src/problems/courses/exerciseCandidates';
import { getRegularProgram } from '../../src/problems/courses/mainEntries';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import {
  instantiateGeneratedChallenge,
  instantiateMainExercise,
  placeholderSeed,
} from '../../src/problems/generation/instantiate';
import type { ChallengeFormat, ChallengeTarget } from '../../src/problems/generation/types';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { courseIdToLectureIds, getCourseLanguage, getLecture, getMainEntry } from '../../src/problems/problemData';
import { nodeRunner } from '../helpers/nodeProblems';

const course = 'csharpBasics';
const chapters = {
  movement: 5,
  variables: 6,
  dataTypes: 5,
  branches: 5,
  loops: 6,
  functions: 6,
  arrays: 8,
  collections: 6,
  objects: 6,
  classes: 5,
  inheritance: 5,
  delegates: 5,
};
const edits = ['fillInBlank', 'bugFix'] as const;

test('C# offers lessons in prerequisite order', () => {
  expect(courseIdToLectureIds[course]).toEqual(Object.keys(chapters));
});

test.each(Object.entries(chapters))(
  '%s introduces skills before seeded edits',
  async (chapter, count) => {
    const lecture = getLecture(course, chapter);
    assert.isDefined(lecture);
    expect(getCourseLanguage(course)).toBe('csharp');
    const entries = lecture.main.map((id) => getMainEntry(course, chapter, id)!);
    expect(entries.map(({ format }) => format)).toEqual([
      ...Array.from({ length: count }, () => 'regular'),
      ...edits.flatMap((format) => Array.from({ length: 5 }, () => format)),
    ]);
    for (const { id, program, seed, selectors, format, language, title } of entries) {
      expect(title).toMatch(/[ぁ-んァ-ン一-龯]/);
      expect(title).not.toMatch(/穴埋め|バグ修正|【1】/);
      assert.isDefined(seed, id);
      const model = await checkTrace(program, seed, false);
      if (format === 'regular') continue;
      const input = { kind: 'main', language, programTemplate: program, format, selectors, seed } as const;
      const exercise = await instantiateMainExercise(input);
      assert.isDefined(exercise, id);
      expect(await instantiateMainExercise(input)).toEqual(exercise);
      await checkEdit(exercise, model, chapter, format, false);
      const alternate = await instantiateMainExercise({ ...input, seed: 'alternate' });
      assert.isDefined(alternate, id);
      await checkEdit(alternate, await checkTrace(program, 'alternate', false), chapter, format, false);
    }
  },
  60_000
);

test.each(Object.keys(chapters))(
  '%s has ten independent challenges playable in all formats',
  async (chapter) => {
    const lecture = getLecture(course, chapter);
    assert.isDefined(lecture);
    const assigned = lecture.main.map((id) => getMainEntry(course, chapter, id)!.program);
    const ids = getExerciseCandidates(course, chapter, 'challenge', 'regular');
    expect(ids).toHaveLength(10);
    for (const format of ['regular', ...edits] as const) {
      expect(getExerciseCandidates(course, chapter, 'practice', format)).toEqual([]);
      expect(getExerciseCandidates(course, chapter, 'challenge', format)).toEqual(ids);
    }
    const programs = new Set<string>();
    for (const id of ids) {
      const program = getRegularProgram(id, 'challenge');
      assert.isDefined(program, id);
      expect(assigned).not.toContain(program);
      programs.add(program);
      for (const seed of ['first', 'retry']) {
        const regular = await checkTrace(program, seed, true);
        const model = /<\d+-\d+>/.test(program) ? await checkTrace(program, placeholderSeed(seed), true) : regular;
        for (const format of edits) {
          const exercise = await instantiateGeneratedChallenge(id, seed, format);
          assert.isDefined(exercise, id + ' ' + format);
          expect(exercise.correctProgram).toBe(model);
          const { start, end } = exercise.range;
          expect(exercise.displayProgram.startsWith(model.slice(0, start))).toBe(true);
          expect(exercise.displayProgram.endsWith(model.slice(end))).toBe(true);
          await checkEdit(exercise, model, chapter, format, true);
        }
      }
    }
    expect(programs.size).toBe(10);
  },
  60_000
);

test('struct copies diverge while class aliases expose the same changed fields', async () => {
  const lecture = getLecture(course, 'objects');
  assert.isDefined(lecture);
  for (const index of [2, 3]) {
    const entry = getMainEntry(course, 'objects', lecture.main[index]!)!;
    const model = await instantiateTemplate(nodeRunner, entry.program, entry.seed!, getCourseLanguage(course));
    const { original, copy } = model.traceItems.at(-1)!.referenceVars;
    assert.isDefined(original);
    assert.isDefined(copy);
    if (index === 2) expect(copy).not.toEqual(original);
    else expect(copy).toEqual(original);
    const swapped = entry.program.replace(index === 2 ? 'struct ' : 'class ', index === 2 ? 'class ' : 'struct ');
    const changed = await instantiateTemplate(nodeRunner, swapped, entry.seed!, getCourseLanguage(course));
    expect(changed.uncaughtException).toBeUndefined();
    expect(changed.finalTurtles).not.toEqual(model.finalTurtles);
  }
});

async function checkTrace(program: string, seed: string, challenge: boolean): Promise<string> {
  const model = await instantiateTemplate(nodeRunner, program, seed, getCourseLanguage(course));
  expect(model.uncaughtException, program).toBeUndefined();
  expect(model.finalTurtles.length, program).toBeGreaterThan(0);
  const steps = model.traceItems.slice(1);
  expect(steps.length, program).toBeGreaterThan(0);
  if (challenge) expect(steps.length, program).toBeLessThanOrEqual(15);
  for (const { turtles } of steps) {
    for (const turtle of turtles) expect(turtle.color, program).toBe('#');
  }
  return model.displayProgram;
}

async function checkEdit(
  exercise: ChallengeTarget & { displayProgram: string },
  model: string,
  chapter: string,
  format: ChallengeFormat,
  challenge: boolean
): Promise<void> {
  const { displayProgram } = exercise;
  const grade = (program: string): ReturnType<typeof gradeFillInBlankCode> =>
    gradeFillInBlankCode(nodeRunner, exercise, program, getCourseLanguage(course));
  expect(await grade(model), model).toEqual({ status: 'correct' });
  const lines = model.split('\n');
  const changed = displayProgram.split('\n').filter((line, index) => line !== lines[index]);
  expect(changed, displayProgram).toHaveLength(1);
  if (chapter === 'movement') expect(changed[0]).toMatch(/\.(?:前に進む|後に戻る|右を向く|左を向く|【1】)\(\);$/);
  else expect(changed[0]).not.toMatch(/\.(?:前に進む|後に戻る|右を向く|左を向く)\(\);$/);
  if (format === 'fillInBlank') {
    expect(displayProgram.split('【1】')).toHaveLength(2);
    expect(await grade(displayProgram.replace('【1】', ''))).toMatchObject({ status: 'incorrect' });
  } else {
    await checkTrace(displayProgram, 'repair', challenge);
    expect(await grade(displayProgram), displayProgram).toEqual({
      status: 'incorrect',
      detail: 'The final state differs from the expected one.',
    });
  }
}

test.each([
  ['classes', 4, 'new Gauge(2)', 'new Gauge(4)', 2, 4],
  ['inheritance', 5, 'new DoubleStep()', 'new SingleStep()', 4, 2],
  ['delegates', 2, 'move = Double;', 'move = Single;', 4, 2],
] as const)(
  'C# %s exercise %i changes the drawing when the learner replaces %s',
  async (chapter, ordinal, from, to, x, next) => {
    const lecture = getLecture(course, chapter);
    assert.isDefined(lecture);
    const entry = getMainEntry(course, chapter, lecture.main[ordinal - 1]!)!;
    const trace = (program: string): ReturnType<typeof instantiateTemplate> =>
      instantiateTemplate(nodeRunner, program, entry.seed!, getCourseLanguage(course));
    const model = await trace(entry.program);
    const changed = await trace(entry.program.replace(from, to));
    expect(changed.uncaughtException).toBeUndefined();
    expect(model.finalTurtles).toMatchObject([{ x }]);
    expect(changed.finalTurtles).toMatchObject([{ x: next }]);
  }
);
