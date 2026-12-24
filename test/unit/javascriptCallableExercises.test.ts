import { assert, expect, test } from 'vitest';

import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { checkBlank, checkRepair, generate } from '../helpers/javascriptExercises';
import { nodeRunner } from '../helpers/nodeProblems';

test('changes the callback without moving it into the data argument', async () => {
  const source = `function add(n) { return n + 1; }
function double(n) { return n * 2; }
function apply(fn, n) { return fn(n); }
const x = apply(add, 2);
const 亀 = new Turtle(x, 1);`;
  await checkBlank(source, 'variableReference', source.replace('apply(add', 'apply(【1】'));
  await checkRepair(source, 'variableReference', source.replace('apply(add', 'apply(double'));
});

test.each([
  { method: 'map', result: 'n + 1', alternative: 'n * 2', read: 'values[0]' },
  { method: 'filter', result: 'n > 1', alternative: 'n > 2', read: 'values.length' },
])(
  'chooses another function for $method with the same parameter count',
  async ({ method, result, alternative, read }) => {
    const source = `function first(n) { return ${result}; }
function second(n) { return ${alternative}; }
const numbers = [2, 3];
const values = numbers.${method}(first);
const 亀 = new Turtle(${read}, 1);`;
    await checkRepair(source, 'variableReference', source.replace('(first)', '(second)'));
  }
);

test('does not use the higher-order function itself, a different arity or an enclosing function as a callback', async () => {
  const source = `function add(n) { return n + 1; }
function other(x, y) { return 1; }
function apply(fn) { return fn(2); }
function run(n) { return apply(add); }
const 亀 = new Turtle(run(1), 1);`;
  expect(await generate(source, 'variableReference', 'bugFix')).toBeUndefined();
});

test('calls the other closure returned by the same factory', async () => {
  const source = `function counter(n) {
  function next() { n++; return n; }
  return next;
}
const low = counter(1);
const high = counter(3);
const 亀 = new Turtle(low(), 2);`;
  await checkBlank(source, 'call', source.replace('low()', '【1】()'));
  await checkRepair(source, 'call', source.replace('low()', 'high()'));
});

test('a user class can supply new and a constructor argument repair without targeting Turtle', async () => {
  const source = `class Point {
  constructor(x, y) { this.x = x; this.y = y; }
}
const point = new Point(2, 3);
const 亀 = new Turtle(point.x, point.y);`;
  await checkBlank(source, 'construction', source.replace('new Point', '【1】 Point'));
  await checkRepair(source, 'construction', source.replace('2, 3', '3, 2'));
  expect(await generate('const 亀 = new Turtle(1, 2);', 'construction', 'fillInBlank')).toBeUndefined();
});

test.each([
  { word: 'this', selector: 'member', code: 'class Step { size = 2; read() { return this.size; } }' },
  { word: 'static', selector: 'modifier', code: 'class Step { static size = 3; read() { return Step.size; } }' },
  { word: 'extends', selector: 'modifier', code: 'class Step extends Base {}' },
  { word: 'super', selector: 'member', code: 'class Step extends Base { read() { return super.read() + 1; } }' },
] as const)('blanks $word at the class operation', async ({ word, selector, code }) => {
  const source = `class Base { read() { return 1; } }
${code}
const step = new Step();
const 亀 = new Turtle(step.read(), 1);`;
  await checkBlank(source, selector, source.replace(word, '【1】'));
});

test('blanks the shared prototype on a declared class', async () => {
  const source = `class Step {}
Step.prototype.size = 2;
const step = new Step();
const 亀 = new Turtle(step.size, 1);`;
  await checkBlank(source, 'member', source.replace('prototype', '【1】'));
});

test('switching a method receiver selects the other implementation', async () => {
  const source = `class Move { steps() { return 1; } }
class Jump extends Move { steps() { return 3; } }
const move = new Move();
const jump = new Jump();
const 亀 = new Turtle(move.steps(), jump.steps());`;
  const repair = await generate(source, 'call', 'bugFix');
  assert.isDefined(repair);
  expect([source.replace('move.steps', 'jump.steps'), source.replace('jump.steps', 'move.steps')]).toContain(
    repair.displayProgram
  );
  expect(await gradeFillInBlankCode(nodeRunner, repair, repair.displayProgram, 'javascript')).toMatchObject({
    status: 'incorrect',
    detail: 'The final state differs from the expected one.',
  });
});
