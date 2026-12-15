import { assert, expect, test } from 'vitest';

import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateMainExercise } from '../../src/problems/generation/instantiate';
import type { GeneratedProblemSnapshot } from '../../src/problems/generation/snapshot';
import type { ChallengeFormat, Selector } from '../../src/problems/generation/types';
import { nodeRunner } from '../helpers/nodeProblems';

test('swaps a pair of arguments at the call site only when the result changes', async () => {
  const source = `function place(x, y) {
  return new Turtle(x, y);
}
const 亀 = place(2, 4);`;
  await checkBlank(source, 'call', source.replace('2, 4', '【1】'));
  await checkRepair(source, 'call', source.replace('2, 4', '4, 2'));
  const symmetric = source.replace('new Turtle(x, y)', 'new Turtle(x + y, 1)');
  expect(await generate(symmetric, 'call', 'bugFix')).toBeUndefined();
});

test('blanks return and replaces its result with a parameter from the same function', async () => {
  const source = `const outside = 4;
function next(value) {
  const result = value + 1;
  return result;
}
const 亀 = new Turtle(next(2), outside);`;
  await checkBlank(source, 'return', source.replace('return', '【1】'));
  await checkRepair(source, 'return', source.replace('return result', 'return value'));
});

test('a return cannot borrow names from another function, a closed block or the global scope', async () => {
  const source = `const other = 5;
function unused(other) {}
function position() {
  const result = 2;
  if (result > 0) { const other = 3; }
  return result;
}
const 亀 = new Turtle(position(), 1);`;
  expect(await generate(source, 'return', 'bugFix')).toBeUndefined();
});

test.each([
  { selector: 'call', token: 'push', change: 'values.push(3);' },
  { selector: 'call', token: 'pop', change: 'values.pop();' },
  { selector: 'member', token: 'length', change: 'values.push(3);' },
] as const)(
  'blanks the array member $token without changing method arity for repairs',
  async ({ selector, token, change }) => {
    const source = `const values = [1, 2];
${change}
const 亀 = new Turtle(values.length, 1);`;
    await checkBlank(source, selector, source.replace(token, '【1】'));
    expect(await generate(source, selector, 'bugFix')).toBeUndefined();
  }
);

test.each(['[2, 4]', '[2, 4,]'])('a fixed index can move to an adjacent existing element of %s', async (values) => {
  const source = `const values = ${values};
const 亀 = new Turtle(values[0], 1);`;
  await checkBlank(source, 'array', source.replace('[0]', '[【1】]'));
  await checkRepair(source, 'array', source.replace('[0]', '[1]'));
});

test.each(['[[1], [2, 3]]', '[[1,], [2, 3,],]'])(
  'a jagged array repair stays within the selected row of %s',
  async (rows) => {
    const source = `const rows = ${rows};
const 亀 = new Turtle();
if (rows[1][1] === 3) 亀.前に進む();`;
    await checkRepair(source, 'array', source.replace('[1][1]', '[1][0]'));
    expect(await generate(source.replace('2, 3', '3, 3'), 'array', 'bugFix')).toBeUndefined();
  }
);

test('a missing array element cannot serve as an adjacent index', async () => {
  const source = `const values = [2, , 4];
const 亀 = new Turtle();
if (values[0] === 2) 亀.前に進む();`;
  expect(await generate(source, 'array', 'fillInBlank')).toBeUndefined();
  expect(await generate(source, 'array', 'bugFix')).toBeUndefined();
});

test('a shortened row cannot supply its original index range', async () => {
  const source = `const rows = [[1], [2, 3]];
rows[1].pop();
const 亀 = new Turtle();
if (rows[1][0] === 2) 亀.前に進む();`;
  expect(await generate(source, 'array', 'bugFix')).toBeUndefined();
});

test.each(['const values = [2];', 'const values = [2, 3]; values.pop();', 'const values = [2, 3]; values.length = 1;'])(
  'does not turn an out-of-range read into a playable mistake after %s',
  async (setup) => {
    const source = `${setup}
const 亀 = new Turtle();
if (values[0] === 2) 亀.前に進む();`;
    const outOfBounds = source.replace('[0]', '[1]');
    expect(await nodeRunner.executeProgram('javascript', outOfBounds)).toMatchObject({
      kind: 'executed',
      finalTurtles: [{ x: 0, y: 0 }],
    });
    expect(await generate(source, 'array', 'bugFix')).toBeUndefined();
  }
);

function generate(
  programTemplate: string,
  selector: Selector,
  format: ChallengeFormat
): Promise<GeneratedProblemSnapshot | undefined> {
  return instantiateMainExercise({
    kind: 'main',
    language: 'javascript',
    programTemplate,
    selectors: [{ selector }],
    seed: 'functions-and-arrays',
    format,
  });
}

async function checkBlank(source: string, selector: Selector, expected: string): Promise<void> {
  const blank = await generate(source, selector, 'fillInBlank');
  assert.isDefined(blank);
  expect(blank.displayProgram).toBe(expected);
  expect(await gradeFillInBlankCode(nodeRunner, blank, expected.replace('【1】', ''), 'javascript')).toMatchObject({
    status: 'incorrect',
  });
  expect(await gradeFillInBlankCode(nodeRunner, blank, source, 'javascript')).toEqual({ status: 'correct' });
}

async function checkRepair(source: string, selector: Selector, expected: string): Promise<void> {
  const repair = await generate(source, selector, 'bugFix');
  assert.isDefined(repair);
  expect(repair.displayProgram).toBe(expected);
  expect(await gradeFillInBlankCode(nodeRunner, repair, repair.displayProgram, 'javascript')).toEqual({
    status: 'incorrect',
    detail: 'The final state differs from the expected one.',
  });
  expect(await gradeFillInBlankCode(nodeRunner, repair, source, 'javascript')).toEqual({ status: 'correct' });
}
