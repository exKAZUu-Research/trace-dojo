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

const course = 'cppBasics';
const chapters = {
  movement: 5,
  variables: 6,
  dataTypes: 5,
  branches: 5,
  loops: 6,
  functions: 6,
  arrays: 8,
  collections: 6,
  objects: 5,
  pointers: 5,
  classes: 5,
  inheritance: 5,
  lifetimes: 5,
  templates: 5,
};
const edits = ['fillInBlank', 'bugFix'] as const;

test('C++ offers lessons in prerequisite order', () => {
  expect(courseIdToLectureIds[course]).toEqual(Object.keys(chapters));
});

test.each(Object.entries(chapters))(
  '%s introduces skills before seeded edits',
  async (chapter, count) => {
    const lecture = getLecture(course, chapter);
    assert.isDefined(lecture);
    expect(getCourseLanguage(course)).toBe('cpp');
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
          if (format === 'fillInBlank') {
            expect(exercise.displayProgram.replace('【1】', model.slice(start, end))).toBe(model);
          }
          expect(exercise.displayProgram.endsWith(model.slice(end))).toBe(true);
          await checkEdit(exercise, model, chapter, format, true);
        }
      }
    }
    expect(programs.size).toBe(10);
  },
  60_000
);

async function checkTrace(program: string, seed: string, challenge: boolean): Promise<string> {
  const model = await instantiateTemplate(nodeRunner, program, seed, getCourseLanguage(course));
  expect(model.uncaughtException, program).toBeUndefined();
  expect(model.finalTurtles.length, program).toBeGreaterThan(0);
  const steps = model.traceItems.slice(1);
  expect(steps.length, program).toBeGreaterThan(0);
  if (challenge) expect(steps.length, program).toBeLessThanOrEqual(15);
  for (const { turtles } of steps) {
    for (const turtle of turtles) {
      expect(turtle.color, program).toBe('#');
      for (const coordinate of [turtle.x, turtle.y]) {
        expect(Number.isInteger(coordinate)).toBe(true);
        expect(coordinate, program).toBeGreaterThanOrEqual(0);
        expect(coordinate, program).toBeLessThanOrEqual(6);
      }
    }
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
  else if (!['functions', 'lifetimes', 'inheritance', 'classes', 'pointers'].includes(chapter))
    expect(changed[0]).not.toMatch(/\.(?:前に進む|後に戻る|右を向く|左を向く)\(\);$/);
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

test('integer and floating-point quotients give different coordinates', async () => {
  const source = regular('dataTypes', 2);
  const result = await trace(source);
  expect(result.finalTurtles).toMatchObject([{ x: 2, y: 5 }]);
  expect(result.traceItems.some(({ vars }) => Object.values(vars).includes(2.5))).toBe(true);
  const changed = await trace(source.replace('5.0 / 2.0', '5 / 2'));
  expect(changed.finalTurtles).toMatchObject([{ x: 2, y: 4 }]);
});

test('numeric addition and text concatenation drive different axes', async () => {
  const source = regular('dataTypes', 5);
  const result = await trace(source);
  expect(Object.values(result.finalVars)).toContain('12');
  expect(result.finalTurtles).toMatchObject([{ x: 3, y: 2 }]);
  const changed = await trace(source.replace('1 + 2', '1 + 3').replace('"2"', '"23"'));
  expect(changed.finalTurtles).toMatchObject([{ x: 4, y: 3 }]);
});

test('a comparison stored as a bool changes whether the turtle moves', async () => {
  const source = regular('branches', 2);
  const result = await trace(source);
  const changed = await trace(source.replace('steps = 3', 'steps = 0'));
  expect(result.finalVars.canMove).toBe(true);
  expect(changed.finalVars.canMove).toBe(false);
  expect(changed.finalTurtles).not.toEqual(result.finalTurtles);
});

test('both logical operators can skip or enter a function with an observable local', async () => {
  const source = regular('functions', 6);
  const result = await trace(source);
  const checked = (model: typeof result): unknown[] =>
    model.traceItems.filter(({ callLines }) => callLines.length > 0).map(({ vars }) => vars.steps);
  expect(checked(result)).toEqual([2, 3]);
  const changed = await trace(source.replace('bool ready = true;', 'bool ready = false;'));
  expect(checked(changed)).toEqual([1, 4]);
  expect(changed.finalTurtles).not.toEqual(result.finalTurtles);
});

function regular(chapter: string, ordinal: number): string {
  const lecture = getLecture(course, chapter);
  assert.isDefined(lecture);
  return getMainEntry(course, chapter, lecture.main[ordinal - 1]!)!.program;
}

function trace(program: string): ReturnType<typeof instantiateTemplate> {
  return instantiateTemplate(nodeRunner, program, 'trace', getCourseLanguage(course));
}
