import { assert, expect, test } from 'vitest';

import { instantiateMainExercise } from '../../src/problems/generation/instantiate';
import type { ChallengeFormat, GenerationRule } from '../../src/problems/generation/types';

const call = { selector: 'call', context: 'argumentList' } as const;
const comparison = { selector: 'comparisonOperator', context: 'branchCondition' } as const;
const parent = { selector: 'member', context: 'super' } as const;
const draw = `function start(x, y) {
  return new Turtle(x, y);
}
const 亀 = start(1, 3);
亀.前に進む();`;
const turn = `const 亀 = new Turtle(2, 2);
for (let i = 0; i < 2; i++) {
  if (i === 1) 亀.右を向く();
  亀.前に進む();
}`;
const inherit = `class Move {
  constructor(x) {
    this.x = x;
  }
}
class Jump extends Move {
  constructor(x) {
    super(x + 1);
  }
}
const move = new Jump(2);
const 亀 = new Turtle(move.x, 1);`;

test.each([
  { rule: call, source: draw, answer: '1, 3' },
  { rule: comparison, source: turn, answer: '===' },
  { rule: parent, source: inherit, answer: 'super' },
  {
    rule: { selector: 'declarationKeyword', context: 'reassignedVariable' } as const,
    source: 'const x = 1; let y = 2; y++; const 亀 = new Turtle(x, y);',
    answer: 'let',
  },
])('$rule.context narrows blanks without changing the unqualified rule', async ({ rule, source, answer }) => {
  const broad: GenerationRule = { selector: rule.selector };
  const expected = source.replace(answer, '【1】');
  const seen = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const seed = String(i);
    const scoped = await generate(source, [rule], seed);
    expect(scoped?.displayProgram).toBe(expected);
    const original = await generate(source, [broad], seed);
    assert.isDefined(original);
    seen.add(original.displayProgram);
    expect(await generate(source, [rule, broad, rule], seed)).toEqual(original);
    expect(await generate(source, [broad, rule], seed)).toEqual(original);
  }
  expect(seen).toContain(expected);
  expect(seen.size).toBeGreaterThan(1);
});

test('a call repair swaps the function arguments and leaves the movement intact', async () => {
  const unqualified = await generate(draw, [{ selector: 'call' }], '1', 'bugFix');
  expect(unqualified?.displayProgram).toBe(draw.replace('前に進む', '左を向く'));
  const result = await generate(draw, [call], '1', 'bugFix');
  expect(result?.displayProgram).toBe(draw.replace('1, 3', '3, 1'));
});

test('a branch repair leaves the loop bound intact even when changing it would change the drawing', async () => {
  const result = await generate(turn, [comparison], 'repair', 'bugFix');
  expect(result?.displayProgram).toBe(turn.replace('===', '!=='));
  const straight = turn.replace('if (i === 1) 亀.右を向く();', '');
  expect(await generate(straight, [comparison], 'repair', 'bugFix')).toBeUndefined();
});

test('unsupported rules invalidate even a request with other usable sites', async () => {
  const wide = { selector: 'call' } as const;
  const java = 'class Main { public static void main(String[] args) { Turtle t = new Turtle(); t.前に進む(); } }';
  expect(await generate(java, [wide], 'base', 'fillInBlank', 'java')).toBeDefined();
  for (const rule of [call, comparison, parent]) {
    expect(await generate(java, [wide, rule], 'invalid', 'fillInBlank', 'java')).toBeUndefined();
  }
  // @ts-expect-error -- An external catalog can attach a known context to the wrong selector.
  expect(await generate(draw, [wide, { selector: 'call', context: 'super' }], 'invalid')).toBeUndefined();
});

function generate(
  programTemplate: string,
  selectors: readonly GenerationRule[],
  seed: string,
  format: ChallengeFormat = 'fillInBlank',
  language: 'java' | 'javascript' = 'javascript'
): ReturnType<typeof instantiateMainExercise> {
  return instantiateMainExercise({ kind: 'main', language, programTemplate, seed, format, selectors });
}
