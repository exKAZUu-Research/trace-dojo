import { assert, expect } from 'vitest';

import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateMainExercise } from '../../src/problems/generation/instantiate';
import type { GeneratedProblemSnapshot } from '../../src/problems/generation/snapshot';
import type { ChallengeFormat, Selector } from '../../src/problems/generation/types';
import { nodeRunner } from './nodeProblems';

export function generate(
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

export async function checkBlank(source: string, selector: Selector, expected: string): Promise<void> {
  const blank = await generate(source, selector, 'fillInBlank');
  assert.isDefined(blank);
  expect(blank.displayProgram).toBe(expected);
  expect(await gradeFillInBlankCode(nodeRunner, blank, expected.replace('【1】', ''), 'javascript')).toMatchObject({
    status: 'incorrect',
  });
  expect(await gradeFillInBlankCode(nodeRunner, blank, source, 'javascript')).toEqual({ status: 'correct' });
}

export async function checkRepair(source: string, selector: Selector, expected: string): Promise<void> {
  const repair = await generate(source, selector, 'bugFix');
  assert.isDefined(repair);
  expect(repair.displayProgram).toBe(expected);
  expect(await gradeFillInBlankCode(nodeRunner, repair, repair.displayProgram, 'javascript')).toEqual({
    status: 'incorrect',
    detail: 'The final state differs from the expected one.',
  });
  expect(await gradeFillInBlankCode(nodeRunner, repair, source, 'javascript')).toEqual({ status: 'correct' });
}
