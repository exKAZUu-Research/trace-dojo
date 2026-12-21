import { expect, test } from 'vitest';

import { instantiateMainExercise } from '../../src/problems/generation/instantiate';
import type { ChallengeFormat, GenerationRule } from '../../src/problems/generation/types';

const calls = { selector: 'call', context: 'argumentList' } as const;

test.each(['local function', 'delegate'])(
  'C# argument lists select a %s call even next to a Turtle command',
  async (kind) => {
    const delegated = kind === 'delegate';
    const source = `${delegated ? 'Calculate run = Distance;\n' : ''}int y = ${delegated ? 'run' : 'Distance'}(1, 2);
Turtle 亀 = new Turtle(2, y);
亀.前に進む();

int Distance(int start, int width)
{
    return start * 2 + width;
}${delegated ? '\n\ndelegate int Calculate(int start, int width);' : ''}`;
    for (const seed of ['first', 'second', 'alternate', 'catalog-coverage']) {
      const blank = await generate(source, calls, 'fillInBlank', seed);
      const repair = await generate(source, calls, 'bugFix', seed);
      expect(blank?.displayProgram).toBe(source.replace('1, 2', '【1】'));
      expect(repair?.displayProgram).toBe(source.replace('1, 2', '2, 1'));
    }
  }
);

test('a Turtle command alone cannot supply the argument list', async () => {
  const source = 'Turtle 亀 = new Turtle(2, 3);\n亀.前に進む();';
  expect(await generate(source, calls, 'fillInBlank')).toBeUndefined();
  const unrestricted = await generate(source, { selector: 'call' }, 'fillInBlank');
  expect(unrestricted?.displayProgram).toBe(source.replace('前に進む', '【1】'));
});

test('a C# declaration keyword changes copying to sharing without editing a delegate binding', async () => {
  const source = `Point original = new Point { X = 1 };
Point copy = original;
Calculate run = Advance;
copy.X = run(copy.X);
Turtle 亀 = new Turtle(original.X, copy.X);

int Advance(int x) { return x + 1; }
int Retreat(int x) { return x - 1; }
delegate int Calculate(int x);
struct Point { public int X; }`;
  const rule = { selector: 'typeDeclarationKeyword' } as const;
  const blank = await generate(source, rule, 'fillInBlank');
  const repair = await generate(source, rule, 'bugFix');
  expect(blank?.displayProgram).toBe(source.replace('struct', '【1】'));
  expect(repair?.displayProgram).toBe(source.replace('struct', 'class'));
});

test.each(['typeDeclarationKeyword'] as const)(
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
  return instantiateMainExercise({
    kind: 'main',
    language: 'csharp',
    programTemplate,
    format,
    selectors: [rule],
    seed,
  });
}
