import { assert, expect, test } from 'vitest';

import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateMainExercise } from '../../src/problems/generation/instantiate';
import { nodeRunner } from '../helpers/nodeProblems';

const comparison = { selector: 'comparisonOperator' } as const;
const logical = { selector: 'logicalOperator' } as const;
const ascending = `const 亀 = new Turtle();
for (let i = 0; i < 3; i++) {
  if (i === 1) continue;
  亀.前に進む();
}`;
const alternative = `const 亀 = new Turtle();
const x = 2;
if (false) 亀.左を向く();
else if (!((x < 2) && true)) 亀.右を向く();`;

test.each([
  { name: 'for bound', source: ascending, rule: comparison, operator: '<', replacement: '<=' },
  { name: 'continue guard', seed: 'guard', source: ascending, rule: comparison, operator: '===', replacement: '!==' },
  { name: 'nested comparison in else if', source: alternative, rule: comparison, operator: '<', replacement: '<=' },
  { name: 'logical expression under negation', source: alternative, rule: logical, operator: '&&', replacement: '||' },
  {
    name: 'descending while bound',
    source: 'const 亀 = new Turtle(); let i = 3; while (i >= 1) { 亀.前に進む(); i--; }',
    rule: comparison,
    operator: '>=',
    replacement: '>',
  },
  {
    name: 'break guard',
    seed: 'guard',
    source: 'const 亀 = new Turtle(); let i = 0; while (i < 4) { i++; if (i > 2) break; 亀.前に進む(); }',
    rule: comparison,
    operator: '>',
    replacement: '>=',
  },
])('only edits the $name and preserves a playable repair', async ({ source, rule, operator, replacement, seed }) => {
  const input = {
    kind: 'main',
    language: 'javascript',
    seed: seed ?? 'conditions',
    programTemplate: source,
    selectors: [rule],
  } as const;
  const blank = await instantiateMainExercise({ ...input, format: 'fillInBlank' });
  expect(blank?.displayProgram).toBe(source.replace(operator, '【1】'));
  const repair = await instantiateMainExercise({ ...input, format: 'bugFix' });
  assert.isDefined(repair);
  expect(repair.displayProgram).toBe(source.replace(operator, replacement));
  expect(await gradeFillInBlankCode(nodeRunner, repair, repair.displayProgram, 'javascript')).toEqual({
    status: 'incorrect',
    detail: 'The final state differs from the expected one.',
  });
  expect(await gradeFillInBlankCode(nodeRunner, repair, source, 'javascript')).toEqual({ status: 'correct' });
});

test('condition blanks exclude call arguments, unrelated expressions, loop setup, updates and equality bounds', async () => {
  const programTemplate = `const 亀 = new Turtle();
const flag = 1 < 2 && true;
if (Boolean(2 > 1 || flag)) 亀.右を向く();
for (let i = 2 < 3 ? 0 : 1; i !== 2; i += i < 2 ? 1 : 0) 亀.前に進む();`;
  expect(await nodeRunner.executeProgram('javascript', programTemplate)).toMatchObject({
    kind: 'executed',
    finalTurtles: [{ x: 2, y: 0 }],
  });
  expect(
    await instantiateMainExercise({
      kind: 'main',
      language: 'javascript',
      format: 'fillInBlank',
      programTemplate,
      selectors: [comparison, logical],
      seed: 'excluded',
    })
  ).toBeUndefined();
});

test('Java rejects JavaScript declaration rules without losing its own comparison exercises', async () => {
  const request = {
    kind: 'main',
    language: 'java',
    format: 'fillInBlank',
    seed: 'java',
    programTemplate:
      'class Main { public static void main(String[] args) { Turtle t = new Turtle(); if (1 < 2) t.forward(); } }',
  } as const;
  expect(await instantiateMainExercise({ ...request, selectors: [comparison] })).toBeDefined();
  expect(
    await instantiateMainExercise({
      ...request,
      selectors: [comparison, { selector: 'declarationKeyword', context: 'reassignedVariable' }],
    })
  ).toBeUndefined();
});
