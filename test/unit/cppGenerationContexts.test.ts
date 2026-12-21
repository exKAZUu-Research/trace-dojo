import { expect, test } from 'vitest';

import { instantiateMainExercise } from '../../src/problems/generation/instantiate';
import type { ChallengeFormat, GenerationRule } from '../../src/problems/generation/types';

const calls = { selector: 'call', context: 'argumentList' } as const;
const route = `struct Point {
  int x;
  int y;
};

int distance(int first, int second) {
  return first * 2 + second;
}

int main() {
  Point start{1, 3};
  int y = distance(1, 2);
  Turtle 亀(start.x, y);
  亀.前に進む();
}`;

test('C++ argument lists edit the function call without editing construction or Turtle commands', async () => {
  for (const seed of ['first', 'second', 'alternate', 'catalog-coverage']) {
    const blank = await generate(route, calls, 'fillInBlank', seed);
    const repair = await generate(route, calls, 'bugFix', seed);
    expect(blank?.displayProgram).toBe(route.replace('distance(1, 2)', 'distance(【1】)'));
    expect(repair?.displayProgram).toBe(route.replace('distance(1, 2)', 'distance(2, 1)'));
  }
  const noCall = route.replace('distance(1, 2)', '4');
  expect(await generate(noCall, calls, 'fillInBlank')).toBeUndefined();
  const constructor = await generate(noCall, { selector: 'construction' }, 'bugFix');
  expect(constructor?.displayProgram).toBe(noCall.replace('1, 3', '3, 1'));
  const mixed = await instantiateMainExercise({
    kind: 'main',
    language: 'cpp',
    programTemplate: noCall,
    selectors: [calls, { selector: 'construction' }],
    format: 'bugFix',
    seed: 'first',
  });
  expect(mixed).toEqual(constructor);
});

test('a C++ type edit changes whether an update is visible to the caller', async () => {
  const source = `struct Point {
  int x;
  int y;
};

void advance(Point& p) {
  p.x++;
}

int main() {
  Point start{1, 3};
  advance(start);
  Turtle 亀(start.x, start.y);
}`;
  const result = await generate(source, { selector: 'type' }, 'bugFix');
  expect(result?.displayProgram).toBe(source.replace('Point&', 'Point'));
});

test('a template type argument changes division without editing the called function', async () => {
  const source = `#include <algorithm>

int main() {
  double distance = std::max<double>(3, 1) / 2;
  Turtle 亀(1, distance * 2);
}`;
  const result = await generate(source, { selector: 'typeArgument' }, 'bugFix');
  expect(result?.displayProgram).toBe(source.replace('<double>', '<int>'));
});

test.each(['type', 'typeArgument'] as const)(
  'rejects %s in other languages even beside a valid call rule',
  async (selector) => {
    for (const language of ['java', 'javascript'] as const) {
      const programTemplate =
        language === 'java'
          ? 'class Main { public static void main(String[] args) { Turtle t = new Turtle(); t.前に進む(); } }'
          : 'const t = new Turtle(); t.前に進む();';
      const request = { kind: 'main', language, programTemplate, format: 'fillInBlank', seed: 'scope' } as const;
      const call = { selector: 'call' } as const;
      expect(await instantiateMainExercise({ ...request, selectors: [call] })).toBeDefined();
      expect(await instantiateMainExercise({ ...request, selectors: [call, { selector }] })).toBeUndefined();
    }
  }
);

function generate(
  programTemplate: string,
  rule: GenerationRule,
  format: ChallengeFormat,
  seed = 'first'
): ReturnType<typeof instantiateMainExercise> {
  return instantiateMainExercise({ kind: 'main', language: 'cpp', programTemplate, format, selectors: [rule], seed });
}
