import { assert, expect, test } from 'vitest';

import { getExerciseCandidates } from '../../src/problems/courses/exerciseCandidates';
import { getRegularProgram } from '../../src/problems/courses/mainEntries';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { isSameTurtleState } from '../../src/problems/fillInBlank/javaProgram';
import {
  instantiateGeneratedChallenge,
  instantiateMainExercise,
  placeholderSeed,
} from '../../src/problems/generation/instantiate';
import type { ChallengeFormat, ChallengeTarget } from '../../src/problems/generation/types';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { getCourseLanguage, getLecture, getMainEntry } from '../../src/problems/problemData';
import { nodeRunner } from '../helpers/nodeProblems';

const courseId = 'javascriptBasics';
const formats = ['regular', 'fillInBlank', 'bugFix'] as const;
const seed = 'catalog-coverage';

test.each(['movement', 'variables'])('%s teaches each skill before asking for edits', async (lectureId) => {
  const lecture = getLecture(courseId, lectureId);
  assert.isDefined(lecture);
  const language = getCourseLanguage(courseId);
  expect(language).toBe('javascript');
  const main = lecture.main.map((id) => getMainEntry(courseId, lectureId, id)!);
  expect(main.map(({ format }) => format)).toEqual(
    formats.flatMap((format) => Array.from({ length: 5 }, () => format))
  );
  for (const entry of main) {
    const { program, selectors, format, id } = entry;
    const attempt = entry.seed ?? seed;
    const model = await checkTrace(program, attempt, lectureId);
    if (format === 'regular') continue;
    const exercise = await instantiateMainExercise({
      kind: 'main',
      language: entry.language,
      programTemplate: program,
      seed: attempt,
      selectors,
      format,
    });
    assert.isDefined(exercise, id);
    await checkEdit(exercise, model, format, lectureId);
  }
});

test.each(['movement', 'variables'])('%s offers playable extra challenges in every format', async (lectureId) => {
  const lecture = getLecture(courseId, lectureId);
  assert.isDefined(lecture);
  const assigned = lecture.main.map((id) => getMainEntry(courseId, lectureId, id)!.program);
  const bank = new Set(lecture.challenge.regular.map((id) => getRegularProgram(id, 'challenge')));
  expect(bank.size).toBe(5);
  for (const format of formats) {
    expect(getExerciseCandidates(courseId, lectureId, 'practice', format)).toEqual([]);
    const ids = getExerciseCandidates(courseId, lectureId, 'challenge', format);
    expect(ids).toHaveLength(5);
    const programs = new Set<string>();
    for (const id of ids) {
      const program = getRegularProgram(id, 'challenge');
      assert.isDefined(program, id);
      expect(assigned).not.toContain(program);
      programs.add(program);
      const model = await checkTrace(program, placeholderSeed(seed), lectureId);
      if (format === 'regular') continue;
      const exercise = await instantiateGeneratedChallenge(id, seed, format, courseId, lecture.index);
      assert.isDefined(exercise, id);
      await checkEdit(exercise, model, format, lectureId);
    }
    expect(programs).toEqual(bank);
  }
});

async function checkTrace(program: string, attempt: string, lectureId: string): Promise<string> {
  const model = await instantiateTemplate(nodeRunner, program, attempt, getCourseLanguage(courseId));
  expect(model.uncaughtException, program).toBeUndefined();
  expect(model.finalTurtles, program).toMatchObject([{ color: '#' }]);
  const steps = model.traceItems.slice(1);
  expect(steps.length, program).toBeGreaterThan(1);
  expect(new Set(steps.map(({ line }) => line)).size, program).toBe(steps.length);
  if (lectureId === 'movement') {
    const final = { board: model.finalBoard, turtles: model.finalTurtles };
    expect(
      steps.some((step) => !isSameTurtleState(step, final)),
      program
    ).toBe(true);
  } else {
    const values = Object.values(model.finalVars);
    expect(values.length, program).toBeGreaterThan(0);
    expect(values.every(Number.isInteger), program).toBe(true);
  }
  return model.displayProgram;
}

async function checkEdit(
  exercise: ChallengeTarget & { displayProgram: string },
  model: string,
  format: ChallengeFormat,
  lectureId: string
): Promise<void> {
  const { displayProgram } = exercise;
  const grade = (program: string): ReturnType<typeof gradeFillInBlankCode> =>
    gradeFillInBlankCode(nodeRunner, exercise, program, 'javascript');
  expect(await grade(model), model).toEqual({ status: 'correct' });
  const lines = model.split('\n');
  const changes = displayProgram.split('\n').filter((line, index) => line !== lines[index]);
  expect(changes, displayProgram).toHaveLength(1);
  if (lectureId === 'movement') expect(changes[0]).toMatch(/\.(?:前に進む|後に戻る|右を向く|左を向く|【1】)\(\);$/);
  else expect(changes[0]).not.toMatch(/new Turtle|\.\S+\(\)/);
  if (format === 'fillInBlank') {
    expect(displayProgram.split('【1】')).toHaveLength(2);
    expect(await grade(displayProgram.replace('【1】', ''))).toMatchObject({ status: 'incorrect' });
  } else {
    const starter = await nodeRunner.traceProgram('javascript', displayProgram, displayProgram);
    expect(starter.uncaughtException, displayProgram).toBeUndefined();
    expect(await grade(displayProgram), displayProgram).toMatchObject({ status: 'incorrect' });
  }
}
