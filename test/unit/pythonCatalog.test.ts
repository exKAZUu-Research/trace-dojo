import { expect, test } from 'vitest';

import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { problemIdToName } from '../../src/problems/problemData';
import { publicProblems } from '../../src/problems/publicProblems';
import { nodeRunner } from '../helpers/nodeProblems';

test('every Python problem has an ID and a title of its own', () => {
  const ids = publicProblems.map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.filter((id) => Object.hasOwn(problemIdToName, id))).toEqual([]);
  expect(publicProblems.filter(({ title }) => !title)).toEqual([]);
});

test.each(publicProblems)('$id runs to its end and leaves turtles that learners can place', async (problem) => {
  const seeds = /<\d+-\d+>/.test(problem.programTemplate) ? Array.from({ length: 30 }, (_, i) => `seed-${i}`) : [''];
  for (const seed of seeds) {
    const { traceItems, uncaughtException } = await instantiateTemplate(
      nodeRunner,
      'python',
      problem.programTemplate,
      seed
    );
    expect(uncaughtException).toBeUndefined();
    expect(traceItems.at(-1)?.turtles).not.toEqual([]);
    for (const { turtles } of traceItems) {
      // The board editor puts only black turtles, one on each cell.
      expect(turtles.every(({ color }) => color === '#')).toBe(true);
      expect(new Set(turtles.map(({ x, y }) => `${x},${y}`)).size).toBe(turtles.length);
    }
  }
});
