import { assert, expect, test } from 'vitest';

import { type InstantiatedProblem, instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { getLecture, getMainEntry } from '../../src/problems/problemData';
import { nodeRunner } from '../helpers/nodeProblems';

test('reassignment moves only the coordinate that did not keep a copy', async () => {
  const program = lesson('variables', 1);
  const original = await trace(program);
  const changed = await trace(program.replace('x = 4;', 'x = 5;'));
  expect(original.finalTurtles).toMatchObject([{ x: 4, y: 2 }]);
  expect(changed.finalTurtles).toMatchObject([{ x: 5, y: 2 }]);
});

test('fractional division preserves the half unit until the distance is doubled', async () => {
  const program = lesson('dataTypes', 2);
  const original = await trace(program);
  const truncated = await trace(program.replace('5.0 / 2', '5 / 2'));
  expect(original.traceItems.some(({ vars }) => vars.half === 2.5)).toBe(true);
  expect(original.finalTurtles).toMatchObject([{ x: 2, y: 5 }]);
  expect(truncated.finalTurtles).toMatchObject([{ x: 2, y: 4 }]);
});

test('a stored comparison determines whether the turtle advances', async () => {
  const program = lesson('branches', 2);
  const original = await trace(program);
  const empty = await trace(program.replace('steps = 3', 'steps = 0'));
  expect(original.finalVars.canMove).toBe(true);
  expect(empty.finalVars.canMove).toBe(false);
  expect(empty.finalTurtles).not.toEqual(original.finalTurtles);
});

test('skipping an iteration preserves later moves that stopping the loop would lose', async () => {
  const program = lesson('loops', 5);
  const skipped = await trace(program);
  const stopped = await trace(program.replace('continue;', 'break;'));
  expect(skipped.finalTurtles).toMatchObject([{ y: 3 }]);
  expect(stopped.finalTurtles).toMatchObject([{ y: 1 }]);
});

test('short circuiting skips the first AND call and the last OR call', async () => {
  const program = lesson('functions', 6);
  const original = await trace(program);
  const calls = original.traceItems.filter(({ callLines }) => callLines.length > 0);
  expect(calls.map(({ vars }) => vars.value)).toEqual([0, 1, 1, 2]);
  const changed = await trace(program.replace('i > 0', 'i >= 0'));
  expect(changed.traceItems.filter(({ callLines }) => callLines.length > 0)).toHaveLength(5);
  expect(changed.finalTurtles).not.toEqual(original.finalTurtles);
});

test('the rectangular traversal uses the updated cell and every column', async () => {
  const program = lesson('arrays', 7);
  const original = await trace(program);
  const unchanged = await trace(program.replace('grid[1, 0] = 2;', ''));
  expect(original.finalVars.grid).toEqual([
    [1, 0],
    [2, 1],
  ]);
  expect(original.finalTurtles).toMatchObject([{ x: 4 }]);
  expect(unchanged.finalTurtles).toMatchObject([{ x: 2 }]);
});

test('the jagged traversal reaches the extra element of a longer row', async () => {
  const program = lesson('arrays', 8);
  const original = await trace(program);
  const extended = await trace(program.replace('{ 2, 1 }', '{ 2, 1, 1 }'));
  expect(original.finalVars.rows).toEqual([[1], [2, 1]]);
  expect(extended.traceItems.length).toBeGreaterThan(original.traceItems.length);
  expect(extended.finalTurtles).toMatchObject([{ x: 5 }]);
  expect(original.finalTurtles).toMatchObject([{ x: 4 }]);
});

test('changing an input transfers its count between dictionary keys', async () => {
  const program = lesson('collections', 5);
  const original = await trace(program);
  const changed = await trace(program.replace('"y", "x"', '"y", "y"'));
  expect(original.finalTurtles).toMatchObject([{ x: 2, y: 1 }]);
  expect(changed.finalTurtles).toMatchObject([{ x: 1, y: 2 }]);
});

test('a duplicate set entry leaves the count unchanged and removal affects membership', async () => {
  const program = lesson('collections', 6);
  const original = await trace(program);
  const once = await trace(program.replace('values.Add(2);', ''));
  const distinct = await trace(program.replace('values.Add(2);', 'values.Add(3);'));
  const retained = await trace(program.replace('values.Remove(1);', ''));
  expect(once.finalTurtles).toEqual(original.finalTurtles);
  expect(original.finalTurtles).toMatchObject([{ x: 1, y: 0 }]);
  expect(distinct.finalTurtles).toMatchObject([{ x: 2, y: 0 }]);
  expect(retained.finalTurtles).toMatchObject([{ x: 2, y: 1 }]);
});

function lesson(chapter: string, number: number): string {
  const lecture = getLecture('csharpBasics', chapter);
  assert.isDefined(lecture, chapter);
  const entry = getMainEntry('csharpBasics', chapter, lecture.main[number - 1]!);
  assert.isDefined(entry);
  expect(entry.format).toBe('regular');
  return entry.program;
}

async function trace(program: string): Promise<InstantiatedProblem> {
  const result = await instantiateTemplate(nodeRunner, program, 'concepts', 'csharp');
  expect(result.uncaughtException).toBeUndefined();
  return result;
}
