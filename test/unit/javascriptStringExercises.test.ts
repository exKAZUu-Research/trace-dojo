import { expect, test } from 'vitest';

import { checkBlank, checkRepair, generate } from '../helpers/javascriptExercises';

test.each(["'青'", 'prefix', 'prefix + suffix'])('blanks length on a string initialized with %s', async (value) => {
  const source = `const prefix = '赤';
const suffix = 'いろ';
const label = ${value};
const 亀 = new Turtle(label.length, 1);`;
  await checkBlank(source, 'member', source.replace('length', '【1】'));
  expect(await generate(source, 'member', 'bugFix')).toBeUndefined();
});

test('a string copy can be mistaken for a different string in scope', async () => {
  const source = `const short = 'go';
const long = 'walk';
const label = short;
const 亀 = new Turtle(label.length, 1);`;
  await checkRepair(source, 'variableReference', source.replace('= short;', '= long;'));
});

test('a string copy cannot use a number, a closed block or a later declaration', async () => {
  const source = `const start = 3;
{ const inside = 'walk'; }
const word = 'go';
const label = word;
const later = 'run';
const 亀 = new Turtle(label.length, start);`;
  expect(await generate(source, 'variableReference', 'bugFix')).toBeUndefined();
});

test.each(['short + long', 'long + short'])(
  'repairs one operand of %s while keeping the position on the board',
  async (expression) => {
    const source = `const short = 'a';
const long = 'walk';
const label = ${expression};
const 亀 = new Turtle(label.length, 1);`;
    await checkRepair(source, 'variableReference', source.replace(expression, 'short + short'));
    const equalLengths = `const number = 12;\n${source.replace("'walk'", "'b'")}`;
    expect(await generate(equalLengths, 'variableReference', 'bugFix')).toBeUndefined();
  }
);
