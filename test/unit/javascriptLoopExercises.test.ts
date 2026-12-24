import { assert, expect, test } from 'vitest';

import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateMainExercise } from '../../src/problems/generation/instantiate';
import type { GeneratedProblemSnapshot } from '../../src/problems/generation/snapshot';
import type { ChallengeFormat, Selector } from '../../src/problems/generation/types';
import { nodeRunner } from '../helpers/nodeProblems';

const postfix = ['++', '--'].map((operator) => ({
  operator,
  source: `let x = 3;
x${operator};
const 亀 = new Turtle(x, 1);`,
}));

test.each(postfix)('blanks a standalone top-level postfix $operator', async ({ source, operator }) => {
  const blank = await generate(source, 'fillInBlank', 'updateOperator');
  assert.isDefined(blank);
  expect(blank.displayProgram).toBe(source.replace(operator, '【1】'));
  await checkGrading(blank, source, source.replace(operator, ''));
});

test.each(postfix)('reverses a standalone top-level postfix $operator for repair', async ({ source, operator }) => {
  const repair = await generate(source, 'bugFix', 'updateOperator');
  assert.isDefined(repair);
  expect(repair.displayProgram).toBe(source.replace(operator, operator === '++' ? '--' : '++'));
  await checkGrading(repair, source, repair.displayProgram);
});

test('excludes prefix, embedded, property, function and conditional updates from both formats', async () => {
  const source = `let x = 3;
++x;
const previous = x--;
const point = { y: 2 };
point.y++;
function step() { x++; }
step();
if (previous > 0) x--;
const 亀 = new Turtle(x, point.y);`;
  expect(await nodeRunner.executeProgram('javascript', source)).toMatchObject({
    kind: 'executed',
    finalTurtles: [{ x: 3, y: 3 }],
  });
  expect(await generate(source, 'fillInBlank', 'updateOperator')).toBeUndefined();
  expect(await generate(source, 'bugFix', 'updateOperator')).toBeUndefined();
});

test('a standalone decrement can be blanked without dropping the for loop update or reversing progress', async () => {
  const source = `let x = 3;
for (let i = 0; i < 2; i++) { x--; }
const 亀 = new Turtle(x, 1);`;
  const blank = await generate(source, 'fillInBlank', 'updateOperator');
  assert.isDefined(blank);
  expect(blank.displayProgram).toBe(source.replace('--', '【1】'));
  await checkGrading(blank, source, source.replace('--', ''));
  expect(await generate(source, 'bugFix', 'updateOperator')).toBeUndefined();
});

test.each([
  { keyword: 'break', guard: 'if (i === 1) break;' },
  { keyword: 'continue', guard: 'if (i !== 1) 亀.右を向く(); else continue;' },
] as const)('blanks $keyword and swaps it only when both keywords are enabled', async ({ keyword, guard }) => {
  const source = `const 亀 = new Turtle(3, 3);
for (let i = 0; i < 3; i++) {
  ${guard}
  亀.前に進む();
}`;
  const blank = await generate(source, 'fillInBlank', keyword);
  expect(blank?.displayProgram).toBe(source.replace(keyword, '【1】'));
  expect(await generate(source, 'bugFix', keyword)).toBeUndefined();
  const repair = await generate(source, 'bugFix', 'break', 'continue');
  assert.isDefined(repair);
  expect(repair.displayProgram).toBe(source.replace(keyword, keyword === 'break' ? 'continue' : 'break'));
  await checkGrading(repair, source, repair.displayProgram);
});

test('edits only the loop bound and never lowers zero to a negative value', async () => {
  const source = `const 亀 = new Turtle(1, 1);
let i = 3;
while (i > 0) {
  if (i === 2) 亀.右を向く();
  亀.前に進む();
  i--;
}`;
  const blank = await generate(source, 'fillInBlank', 'literal');
  expect(blank?.displayProgram).toBe(source.replace('0', '【1】'));
  const repair = await generate(source, 'bugFix', 'literal');
  assert.isDefined(repair);
  expect(repair.displayProgram).toBe(source.replace('0', '1'));
  await checkGrading(repair, source, repair.displayProgram);
});

test('compares the inner index against a number and offers the visible outer index as a repair mistake', async () => {
  const source = `const 亀 = new Turtle(2, 2);
for (let i = 0; i < 2; i++) {
  for (let j = 0; j < 2; j++) {
    if (j === 0) 亀.前に進む();
  }
  亀.右を向く();
}`;
  const blank = await generate(source, 'fillInBlank', 'variableReference');
  expect(blank?.displayProgram).toBe(source.replace('j ===', '【1】 ==='));
  const repair = await generate(source, 'bugFix', 'variableReference');
  assert.isDefined(repair);
  expect(repair.displayProgram).toBe(source.replace('j ===', 'i ==='));
  await checkGrading(repair, source, repair.displayProgram);
});

test('a shadowed numeric binding cannot supply a replacement through a boolean declaration', async () => {
  const source = `const 亀 = new Turtle();
const x = 1;
for (let i = 0; i < 2; i++) {
  const x = false;
  if (i === 0) 亀.前に進む();
}`;
  expect(await generate(source, 'fillInBlank', 'variableReference')).toBeDefined();
  expect(await generate(source, 'bugFix', 'variableReference')).toBeUndefined();
});

test.each([
  'for (let i = 0; i < 2; i++) { for (let j = 0; j < 1; j++) { i++; 亀.前に進む(); } }',
  'for (let i = 0; i < 2; i++) { while (true) { 亀.前に進む(); break; } }',
  'for (let i = 0; i < 2; i++) { switch (i) { case 0: break; default: 亀.前に進む(); } }',
  'outer: for (let i = 0; i < 2; i++) { if (i === 0) continue outer; 亀.前に進む(); }',
  'for (let i = 0; i < 2; i++) { if (i === 1) break; 亀.前に進む(); i = 0; }',
  'for (let i = 0; ; i++) { if (i === 1) break; 亀.前に進む(); }',
  'let i = 0; while (i < 2) { i++; 亀.前に進む(); }',
])('protects control flow in %s', async (loop) => {
  const source = `const 亀 = new Turtle(); ${loop}`;
  expect(await nodeRunner.executeProgram('javascript', source)).toMatchObject({ kind: 'executed' });
  expect(await generate(source, 'fillInBlank', 'updateOperator', 'break', 'continue')).toBeUndefined();
});

function generate(
  programTemplate: string,
  format: ChallengeFormat,
  ...selectors: Selector[]
): Promise<GeneratedProblemSnapshot | undefined> {
  return instantiateMainExercise({
    kind: 'main',
    language: 'javascript',
    programTemplate,
    seed: 'loops',
    format,
    selectors: selectors.map((selector) => ({ selector })),
  });
}

async function checkGrading(exercise: GeneratedProblemSnapshot, source: string, wrong: string): Promise<void> {
  expect(await gradeFillInBlankCode(nodeRunner, exercise, wrong, 'javascript')).toEqual({
    status: 'incorrect',
    detail: 'The final state differs from the expected one.',
  });
  expect(await gradeFillInBlankCode(nodeRunner, exercise, source, 'javascript')).toEqual({ status: 'correct' });
}
