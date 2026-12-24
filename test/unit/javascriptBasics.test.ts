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
const chapters = [
  'movement',
  'variables',
  'dataTypes',
  'branches',
  'loops',
  'functions',
  'arrays',
  'collections',
  'objects',
  'higherOrderFunctions',
  'closures',
  'classes',
  'inheritance',
];
const formats = ['regular', 'fillInBlank', 'bugFix'] as const;
const seed = 'catalog-coverage';

test.each(chapters)('%s teaches each skill before asking for edits', async (lectureId) => {
  const lecture = getLecture(courseId, lectureId);
  assert.isDefined(lecture);
  const language = getCourseLanguage(courseId);
  expect(language).toBe('javascript');
  const main = lecture.main.map((id) => getMainEntry(courseId, lectureId, id)!);
  const editCount = lectureId === 'variables' ? 6 : 5;
  const regularCount = ['functions', 'arrays'].includes(lectureId)
    ? 7
    : ['loops', 'collections', 'higherOrderFunctions'].includes(lectureId)
      ? 6
      : editCount;
  expect(main.map(({ format }) => format)).toEqual(
    formats.flatMap((format) => Array.from({ length: format === 'regular' ? regularCount : editCount }, () => format))
  );
  const solvedWithEquality: string[] = [];
  for (const entry of main) {
    const { program, selectors, format, id } = entry;
    const attempt = entry.seed ?? seed;
    const model = await checkTrace(program, attempt, lectureId, 'main', entry.sourceId);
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
    if (entry.sourceId === 'javascriptBasics-remember')
      expect(exercise.displayProgram).toBe(model.replace('let y', '【1】 y'));
    const repairDeclaration = entry.sourceId === 'javascriptBasics-decrease';
    if (repairDeclaration) expect(exercise.displayProgram.replace('const ', 'let ')).toBe(model);
    await checkEdit(exercise, model, format, lectureId, 'main', repairDeclaration);
    if (entry.sourceId === 'javascriptBasics-passLengths') {
      const grade = (args: string): ReturnType<typeof gradeFillInBlankCode> =>
        gradeFillInBlankCode(nodeRunner, exercise, exercise.displayProgram.replace('【1】', args), language);
      expect(await grade('3, 2')).toEqual({ status: 'correct' });
      expect(await grade('2, 3')).toMatchObject({ status: 'incorrect' });
    }
    if (lectureId === 'variables' && entry === main.findLast((item) => item.format === format))
      await checkUpdateDirection(exercise, format);
    if (lectureId === 'loops' && format === 'fillInBlank') {
      const answer = exercise.displayProgram.replace('【1】', '===');
      const verdict = await gradeFillInBlankCode(nodeRunner, exercise, answer, language);
      if (verdict.status === 'correct') solvedWithEquality.push(id);
    }
  }
  if (lectureId === 'loops') expect(solvedWithEquality.length, solvedWithEquality.join(', ')).toBeLessThanOrEqual(1);
});

test('fractional values appear in the trace and affect an integer turtle coordinate', async () => {
  const program = chapterProgram('dataTypes', 2);
  const model = await trace(program);
  const changed = await trace(program.replace('5 / 2', '3 / 2'));
  expect(changed.uncaughtException).toBeUndefined();
  expect(model.traceItems.some(({ vars }) => Object.values(vars).includes(2.5))).toBe(true);
  expect(changed.traceItems.some(({ vars }) => Object.values(vars).includes(1.5))).toBe(true);
  expect(changed.finalTurtles).not.toEqual(model.finalTurtles);
});

test('addition and concatenation both affect the turtle in the same exercise', async () => {
  const program = chapterProgram('dataTypes', 5);
  const model = await trace(program);
  const changed = await trace(program.replace('1 + 2', '1 + 3').replace("'1' + '2'", "'1' + '23'"));
  expect(changed.uncaughtException).toBeUndefined();
  expect(Object.values(model.finalVars)).toContain('12');
  expect(Object.values(changed.finalVars)).toContain('123');
  expect(model.finalTurtles).toMatchObject([{ x: 3, y: 2 }]);
  expect(changed.finalTurtles).toMatchObject([{ x: 4, y: 3 }]);
});

test('the second branch exercise stores a comparison that controls movement', async () => {
  const lecture = getLecture(courseId, 'branches');
  assert.isDefined(lecture);
  const entry = getMainEntry(courseId, 'branches', lecture.main[1]!);
  assert.isDefined(entry);
  const original = await instantiateTemplate(nodeRunner, entry.program, seed, entry.language);
  const fewerSteps = entry.program.replace('steps = 3', 'steps = 0');
  const changed = await instantiateTemplate(nodeRunner, fewerSteps, seed, entry.language);
  expect(original.uncaughtException).toBeUndefined();
  expect(changed.uncaughtException).toBeUndefined();
  expect(original.finalVars.shouldMove).toBe(true);
  expect(changed.finalVars.shouldMove).toBe(false);
  expect(original.finalTurtles).toMatchObject([{ x: 0, y: 1 }]);
  expect(changed.finalTurtles).toMatchObject([{ x: 0, y: 0 }]);
});

test('one argument controls the step count before two arguments set the loop bounds', async () => {
  const move = chapterProgram('functions', 2);
  const between = chapterProgram('functions', 3);
  const single = await trace(move);
  const pair = await trace(between);
  expect(single.traceItems.some((step) => step.vars.steps === 2)).toBe(true);
  expect(pair.traceItems.some((step) => step.vars.start === 1 && step.vars.end === 4)).toBe(true);
  expect(single.finalTurtles).not.toEqual(pair.finalTurtles);
  const extraStep = await trace(move.replace('move(2)', 'move(3)'));
  expect(extraStep.uncaughtException).toBeUndefined();
  expect(extraStep.finalTurtles).toEqual(pair.finalTurtles);
  for (const call of ['moveBetween(2, 4)', 'moveBetween(1, 3)']) {
    const changed = await trace(between.replace('moveBetween(1, 4)', call));
    expect(changed.uncaughtException).toBeUndefined();
    expect(changed.finalTurtles).toEqual(single.finalTurtles);
  }
});

test('each inner loop draws one leg before the turtle turns', async () => {
  const model = await trace(chapterProgram('loops', 6));
  expect(visitedCells(model)).toEqual(['0,0', '0,1', '0,2', '1,2', '2,2']);
  expect(model.finalTurtles).toMatchObject([{ dir: 'S' }]);
});

test('nested calls return through both frames before the result controls the distance', async () => {
  const program = chapterProgram('functions', 6);
  const model = await instantiateTemplate(nodeRunner, program, seed, 'javascript');
  const depths = model.traceItems.map(({ callLines }) => callLines.length);
  const inner = depths.indexOf(2);
  expect(inner).toBeGreaterThan(0);
  expect(depths.slice(inner)).toContain(1);
  expect(depths.at(-1)).toBe(0);
  const shorter = await trace(program.replace('endpoint(1, 2)', 'endpoint(1, 1)'));
  expect(shorter.uncaughtException).toBeUndefined();
  expect(visitedCells(model).length).toBe(visitedCells(shorter).length + 2);
});

test('the short-circuit exercise skips the first call and shows later calls', async () => {
  const program = chapterProgram('functions', 7);
  const original = await instantiateTemplate(nodeRunner, program, seed, 'javascript');
  const changed = await instantiateTemplate(nodeRunner, program.replace('i > 0', 'i >= 0'), seed, 'javascript');
  expect(changed.uncaughtException).toBeUndefined();
  const argumentsSeen = (model: typeof original): Set<unknown> =>
    new Set(model.traceItems.filter((step) => step.callLines.length > 0).map((step) => step.vars.value));
  expect(argumentsSeen(original)).toEqual(new Set([1, 2]));
  expect(argumentsSeen(changed)).toEqual(new Set([0, 1, 2]));
  expect(changed.finalTurtles).not.toEqual(original.finalTurtles);
});

test('removing and appending an array element both affect the final position', async () => {
  const program = chapterProgram('arrays', 2);
  const original = await instantiateTemplate(nodeRunner, program, seed, 'javascript');
  const lengths = original.traceItems.flatMap(({ referenceVars }) => {
    const array = referenceVars.values;
    return array?.kind === 'array' ? [Object.keys(array.entries).length] : [];
  });
  expect(lengths).toContain(1);
  expect(lengths.at(-1)).toBe(2);
  for (const changed of [program.replace('values.pop();', ''), program.replace('values.push(1)', 'values.push(2)')]) {
    const variant = await instantiateTemplate(nodeRunner, changed, seed, 'javascript');
    expect(variant.uncaughtException).toBeUndefined();
    expect(variant.finalTurtles).not.toEqual(original.finalTurtles);
  }
});

test('changing the order of array entries changes how far the turtle searches', async () => {
  const program = chapterProgram('arrays', 4);
  const original = await trace(program);
  const earlier = await trace(program.replace('[4, 1, 3, 2]', '[4, 3, 1, 2]'));
  expect(earlier.uncaughtException).toBeUndefined();
  expect(visitedCells(earlier).length).toBeGreaterThan(1);
  expect(visitedCells(original).length).toBe(visitedCells(earlier).length + 1);
});

test('the jagged traversal visits extra elements of the longer row', async () => {
  const program = chapterProgram('arrays', 7);
  const original = await instantiateTemplate(nodeRunner, program, seed, 'javascript');
  const extended = await instantiateTemplate(nodeRunner, program.replace('[2, 1]', '[2, 1, 1]'), seed, 'javascript');
  expect(extended.uncaughtException).toBeUndefined();
  expect(extended.traceItems.length).toBeGreaterThan(original.traceItems.length);
  expect(extended.finalTurtles).not.toEqual(original.finalTurtles);
});

test('the map traversal draws the legs in insertion order and includes a new key', async () => {
  const program = chapterProgram('collections', 4);
  const original = await trace(program);
  const reversed = await trace(
    program.replace("turns.set('park', 0);\nturns.set('lake', 1);", "turns.set('lake', 1);\nturns.set('park', 0);")
  );
  const extended = await trace(program.replace('for (const key', "turns.set('bridge', 0);\nfor (const key"));
  expect(reversed.uncaughtException).toBeUndefined();
  expect(reversed.finalBoard).not.toEqual(original.finalBoard);
  expect(extended.uncaughtException).toBeUndefined();
  expect(extended.traceItems.some((item) => item.vars.key === 'bridge')).toBe(true);
  expect(visitedCells(extended).length).toBe(visitedCells(original).length + 1);
});

test('changing one occurrence transfers its count between the two map keys', async () => {
  const program = chapterProgram('collections', 5);
  const original = await trace(program);
  const changed = await trace(program.replace("['x', 'y', 'x']", "['x', 'y', 'y']"));
  expect(changed.uncaughtException).toBeUndefined();
  expect(changed.traceItems.at(-1)?.referenceVars.counts).not.toEqual(original.traceItems.at(-1)?.referenceVars.counts);
  expect(changed.finalTurtles[0]!.x).toBe(original.finalTurtles[0]!.x - 1);
  expect(changed.finalTurtles[0]!.y).toBe(original.finalTurtles[0]!.y + 1);
});

test('a duplicate set entry leaves the size unchanged while a new entry moves the turtle', async () => {
  const program = chapterProgram('collections', 6);
  const original = await trace(program);
  const once = await trace(program.replace('values.add(2);', ''));
  const distinct = await trace(program.replace('values.add(2);', 'values.add(3);'));
  expect(once.finalTurtles).toEqual(original.finalTurtles);
  expect(distinct.finalTurtles[0]!.x).toBe(original.finalTurtles[0]!.x + 1);
  const sizes = original.traceItems.flatMap(({ referenceVars }) => {
    const set = referenceVars.values;
    return set?.kind === 'array' ? [Object.keys(set.entries).length] : [];
  });
  expect(Math.max(...sizes)).toBe(2);
  expect(sizes.at(-1)).toBe(1);
});

test('the same update changes the original point only when the two variables share it', async () => {
  const copied = await trace(chapterProgram('objects', 3));
  const shared = await trace(chapterProgram('objects', 4));
  const independent = copied.traceItems.at(-1)!.referenceVars;
  const linked = shared.traceItems.at(-1)!.referenceVars;
  expect(independent.point).not.toEqual(independent.next);
  expect(linked.point).toEqual(linked.next);
  expect(linked.next).toEqual(independent.next);
  expect(shared.finalTurtles).not.toEqual(copied.finalTurtles);
});

test('the function updates the caller’s point unless it receives a copy', async () => {
  const program = chapterProgram('objects', 10);
  const shared = await trace(program);
  const copied = await trace(program.replace('move(left, right);', 'move({ ...left }, right);'));
  const inside = shared.traceItems.find((item) => item.callLines.length > 0);
  assert.isDefined(inside);
  assert.isDefined(inside.referenceVars.point);
  expect(inside.referenceVars.point).toEqual(inside.referenceVars.left);
  expect(shared.traceItems.at(-1)?.referenceVars.left).toEqual(inside.referenceVars.point);
  expect(copied.uncaughtException).toBeUndefined();
  expect(copied.finalTurtles).not.toEqual(shared.finalTurtles);
});

test('turning a turtle through a parameter changes the next move in the caller', async () => {
  const program = chapterProgram('objects', 5);
  const turned = await trace(program);
  const straight = await trace(program.replace('turn(亀);', ''));
  expect(straight.uncaughtException).toBeUndefined();
  expect(turned.finalTurtles).toHaveLength(1);
  expect(visitedCells(turned)).not.toEqual(visitedCells(straight));
});

test('applying a callback twice passes the first result into the second call', async () => {
  const program = chapterProgram('higherOrderFunctions', 2);
  const original = await trace(program);
  const changed = await trace(program.replace('value + 1', 'value + 2'));
  expect(changed.uncaughtException).toBeUndefined();
  const calls = original.traceItems.filter((step) => step.callLines.length === 2);
  expect(calls).toHaveLength(2);
  expect(calls[0]!.vars.result).toEqual(expect.any(Number));
  expect(calls[1]!.vars.value).toBe(calls[0]!.vars.result);
  expect(original.finalTurtles).not.toEqual(changed.finalTurtles);
});

test('map transforms values while filter keeps the matching inputs', async () => {
  const mapped = await trace(chapterProgram('higherOrderFunctions', 4));
  const filtered = await trace(chapterProgram('higherOrderFunctions', 5));
  expect(mapped.finalVars.values).toEqual([1, 2]);
  expect(mapped.finalVars.doubled).toEqual([2, 4]);
  expect(mapped.finalTurtles).toMatchObject([{ x: 2, y: 4 }]);
  expect(filtered.finalVars.values).toEqual([1, 3, 4]);
  expect(filtered.finalVars.selected).toEqual([3, 4]);
  expect(filtered.finalTurtles).toMatchObject([{ x: 3, y: 2 }]);
});

test('reduce starts with the supplied value and exposes each running total', async () => {
  const program = chapterProgram('higherOrderFunctions', 6);
  const original = await trace(program);
  const changed = await trace(program.replace('}, 2);', '}, 1);'));
  expect(changed.uncaughtException).toBeUndefined();
  const totals = original.traceItems.filter((step) => step.callLines.length > 0).map((step) => step.vars.total);
  expect(totals).toEqual([2, 3]);
  expect(original.finalTurtles).not.toEqual(changed.finalTurtles);
});

test('a returned counter retains its state while separately created counters advance independently', async () => {
  const repeated = await trace(chapterProgram('closures', 4));
  const program = chapterProgram('closures', 5);
  const independent = await trace(program);
  const changed = await trace(program.replace('makeCounter(3)', 'makeCounter(4)'));
  expect(changed.uncaughtException).toBeUndefined();
  expect(repeated.traceItems.filter(({ vars }) => vars.count !== undefined).map(({ vars }) => vars.count)).toEqual([
    1, 2, 3,
  ]);
  expect(repeated.finalTurtles).toMatchObject([{ x: 2, y: 3 }]);
  expect(visitedCells(independent)).toHaveLength(2);
  expect(visitedCells(changed)).not.toEqual(visitedCells(independent));
  expect(changed.finalTurtles[0]!.dir).not.toBe(independent.finalTurtles[0]!.dir);
  expect(independent.finalVars).toMatchObject({ first: 4, second: 4 });
  expect(changed.finalVars).toMatchObject({ first: 4, second: 5 });
});

test('a compound assignment can turn a let declaration into a repair', async () => {
  const programTemplate = 'let x = 4; x -= 1; const 亀 = new Turtle(x, 1);';
  const exercise = await instantiateMainExercise({
    kind: 'main',
    language: 'javascript',
    programTemplate,
    format: 'bugFix',
    selectors: [{ selector: 'declarationKeyword', context: 'reassignedVariable' }],
    seed,
  });
  expect(exercise?.displayProgram).toBe('const x = 4; x -= 1; const 亀 = new Turtle(x, 1);');
});

test.each([
  'let x = 1; function move(x) { x = 2; } move(3);',
  'let point = { x: 1 }; point.x = 2;',
  'let x = 1, y = 2; x = 3;',
])('a declaration blank requires a single reassigned binding in %s', async (source) => {
  const programTemplate = `${source}\nconst 亀 = new Turtle();`;
  expect(await nodeRunner.executeProgram('javascript', programTemplate)).toMatchObject({
    kind: 'executed',
    finalTurtles: [{ x: 0, y: 0 }],
  });
  expect(
    await instantiateMainExercise({
      kind: 'main',
      language: 'javascript',
      programTemplate,
      format: 'fillInBlank',
      selectors: [{ selector: 'declarationKeyword', context: 'reassignedVariable' }],
      seed,
    })
  ).toBeUndefined();
});

test.each([
  'const x = 18 - 13; const 亀 = new Turtle(x, 1);',
  'const x = 18 - 13; if (x !== 5) { const y = 1; y = 2; } const 亀 = new Turtle();',
])(
  'arithmetic repairs reject runtime errors including unrelated constant assignments in %s',
  async (programTemplate) => {
    expect(
      await instantiateMainExercise({
        kind: 'main',
        language: 'javascript',
        programTemplate,
        format: 'bugFix',
        selectors: [{ selector: 'arithmeticOperator' }],
        seed,
      })
    ).toBeUndefined();
  }
);

test.each(chapters)('%s offers playable extra challenges in every format', async (lectureId) => {
  const lecture = getLecture(courseId, lectureId);
  assert.isDefined(lecture);
  const assigned = lecture.main.map((id) => getMainEntry(courseId, lectureId, id)!.program);
  const bank = new Set(lecture.challenge.regular.map((id) => getRegularProgram(id, 'challenge')));
  expect(bank.size).toBe(10);
  for (const format of formats) {
    expect(getExerciseCandidates(courseId, lectureId, 'practice', format)).toEqual([]);
    const ids = getExerciseCandidates(courseId, lectureId, 'challenge', format);
    expect(ids).toHaveLength(10);
    const programs = new Set<string>();
    for (const id of ids) {
      const program = getRegularProgram(id, 'challenge');
      assert.isDefined(program, id);
      expect(assigned).not.toContain(program);
      programs.add(program);
      const model = await checkTrace(
        program,
        format === 'regular' ? seed : placeholderSeed(seed),
        lectureId,
        'challenge',
        id
      );
      if (format === 'regular') continue;
      const exercise = await instantiateGeneratedChallenge(id, seed, format);
      assert.isDefined(exercise, id);
      await checkEdit(exercise, model, format, lectureId, 'challenge', id === 'javascriptBasics-savedValue');
    }
    expect(programs).toEqual(bank);
  }
});

function visitedCells(model: Awaited<ReturnType<typeof trace>>): string[] {
  return [...new Set(model.traceItems.flatMap((step) => step.turtles.map(({ x, y }) => `${x},${y}`)))];
}

function trace(program: string): ReturnType<typeof instantiateTemplate> {
  return instantiateTemplate(nodeRunner, program, seed, 'javascript');
}

function chapterProgram(lectureId: string, ordinal: number): string {
  const lecture = getLecture(courseId, lectureId);
  assert.isDefined(lecture);
  const entry = getMainEntry(courseId, lectureId, lecture.main[ordinal - 1]!);
  assert.isDefined(entry);
  return entry.program;
}

async function checkUpdateDirection(
  exercise: ChallengeTarget & { displayProgram: string },
  format: ChallengeFormat
): Promise<void> {
  const { displayProgram } = exercise;
  const grade = (code: string): ReturnType<typeof gradeFillInBlankCode> =>
    gradeFillInBlankCode(nodeRunner, exercise, code, 'javascript');
  if (format === 'fillInBlank') {
    expect(await grade(displayProgram.replace('【1】', '++'))).toEqual({ status: 'correct' });
    expect(await grade(displayProgram.replace('【1】', '--'))).toMatchObject({ status: 'incorrect' });
  } else expect(await grade(displayProgram.replace('++', '--'))).toEqual({ status: 'correct' });
}

async function checkTrace(
  program: string,
  attempt: string,
  lectureId: string,
  mode: 'main' | 'challenge',
  sourceId: string
): Promise<string> {
  const model = await instantiateTemplate(nodeRunner, program, attempt, getCourseLanguage(courseId));
  expect(model.uncaughtException, program).toBeUndefined();
  const steps = model.traceItems.slice(1);
  if (mode === 'main') {
    expect(model.finalTurtles, program).toHaveLength(sourceId === 'javascriptBasics-classCounters' ? 2 : 1);
    expect(steps.length, program).toBeGreaterThan(1);
  } else {
    expect(model.finalTurtles.length, program).toBeGreaterThan(0);
    expect(steps.length, program).toBeLessThanOrEqual(15);
  }
  for (const { turtles } of steps) {
    for (const turtle of turtles) expect(turtle.color, program).toBe('#');
  }
  const lines = new Set(steps.map(({ line }) => line));
  if (lectureId === 'loops') expect(lines.size, program).toBeLessThan(steps.length);
  else if (['functions', 'higherOrderFunctions', 'closures'].includes(lectureId))
    expect(
      steps.some((step) => step.callLines.length > 0),
      program
    ).toBe(true);
  else if (lectureId === 'arrays') {
    expect(
      steps.some((step) => Object.values(step.referenceVars).some((node) => node.kind === 'array')),
      program
    ).toBe(true);
  } else if (['collections', 'objects', 'classes', 'inheritance'].includes(lectureId)) {
    expect(
      steps.some((step) => Object.keys(step.referenceVars).some((name) => !name.startsWith('亀'))),
      program
    ).toBe(true);
  } else expect(lines.size, program).toBe(steps.length);
  if (lectureId === 'variables') {
    const values = Object.values(model.finalVars);
    expect(values.length, program).toBeGreaterThan(0);
    expect(values.every(Number.isInteger), program).toBe(true);
  } else if (mode === 'main') {
    const final = { board: model.finalBoard, turtles: model.finalTurtles };
    expect(
      steps.some((step) => !isSameTurtleState(step, final)),
      program
    ).toBe(true);
  }
  return model.displayProgram;
}

async function checkEdit(
  exercise: ChallengeTarget & { displayProgram: string },
  model: string,
  format: ChallengeFormat,
  lectureId: string,
  mode: 'main' | 'challenge',
  repairDeclaration = false
): Promise<void> {
  const { displayProgram } = exercise;
  const grade = (program: string): ReturnType<typeof gradeFillInBlankCode> =>
    gradeFillInBlankCode(nodeRunner, exercise, program, 'javascript');
  expect(await grade(model), model).toEqual({ status: 'correct' });
  const lines = model.split('\n');
  const changes = displayProgram.split('\n').filter((line, index) => line !== lines[index]);
  expect(changes, displayProgram).toHaveLength(1);
  if (lectureId === 'movement') expect(changes[0]).toMatch(/\.(?:前に進む|後に戻る|右を向く|左を向く|【1】)\(\);$/);
  else if (lectureId === 'variables') expect(changes[0]).not.toMatch(/new Turtle|\.\S+\(\)/);
  else if (lectureId === 'branches') expect(changes[0]).toMatch(/\b(?:if|while|for)\s*\(/);
  else if (lectureId === 'loops')
    expect(changes[0]).toMatch(/\b(?:if|while|for)\s*\(|^\s*(?:break|continue|\w*【1】);$/);
  else {
    expect(changes[0]).not.toMatch(/\*=|\/=|%=/);
    expect(displayProgram.match(/new Turtle\(/g)).toEqual(model.match(/new Turtle\(/g));
  }
  if (format === 'fillInBlank') {
    expect(displayProgram.split('【1】')).toHaveLength(2);
    expect(await grade(displayProgram.replace('【1】', ''))).toMatchObject({ status: 'incorrect' });
  } else {
    const starter = await nodeRunner.traceProgram('javascript', displayProgram, displayProgram);
    if (mode === 'challenge') expect(starter.traceItems.slice(1).length, displayProgram).toBeLessThanOrEqual(15);
    expect(starter.uncaughtException, displayProgram).toBe(
      repairDeclaration ? 'TypeError: Assignment to constant variable.' : undefined
    );
    expect(await grade(displayProgram), displayProgram).toMatchObject({ status: 'incorrect' });
  }
}
