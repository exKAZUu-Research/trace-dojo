import { assert, expect, test } from 'vitest';

import { type InstantiatedProblem, instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { getCourseLanguage, getLecture, getMainEntry } from '../../src/problems/problemData';
import { nodeRunner } from '../helpers/nodeProblems';

test('vector insertion and removal affect the observed size and last value', async () => {
  const run = lesson('arrays', 2);
  const original = await run();
  const retained = await run('values.pop_back();', '');
  const shorter = await run('values.push_back(1);', '');
  const untouched = await run('values.pop_back();\n  values.push_back(1);', '');
  expect(untouched.finalTurtles).toMatchObject([{ x: 2, y: 5 }]);
  expect(original.finalVars.values).toEqual([3, 1]);
  expect(original.finalTurtles).toMatchObject([{ x: 2, y: 4 }]);
  expect(retained.finalTurtles).toMatchObject([{ x: 3, y: 4 }]);
  expect(shorter.finalTurtles).toMatchObject([{ x: 1, y: 6 }]);
});

test('rectangular traversal visits the updated cell and jagged traversal follows each row length', async () => {
  const grid = lesson('arrays', 7);
  const rows = lesson('arrays', 8);
  expect(await turtles(grid())).toMatchObject([{ x: 5 }]);
  expect(await turtles(grid('grid[1][0] = 2;', ''))).toMatchObject([{ x: 3 }]);
  const original = await rows();
  const longer = await rows('{2, 1}', '{2, 1, 2}');
  expect(original.finalVars.rows).toEqual([[1], [2, 1]]);
  expect(original.finalTurtles).toMatchObject([{ x: 4 }]);
  expect(longer.finalTurtles).toMatchObject([{ x: 6 }]);
  expect(longer.traceItems.length).toBeGreaterThan(original.traceItems.length);
});

test('each map key has its own tally and a removed entry no longer contributes', async () => {
  const edit = lesson('collections', 2);
  const tally = lesson('collections', 5);
  expect(await turtles(edit())).not.toEqual(await turtles(edit('scores.erase("blue");', '')));
  expect(await turtles(tally())).toMatchObject([{ x: 2, y: 1 }]);
  expect(await turtles(tally('"y", "x"', '"y", "y"'))).toMatchObject([{ x: 1, y: 2 }]);
});

test('a duplicate set element adds no size and erasing a member changes the branch', async () => {
  const run = lesson('collections', 6);
  const original = await run();
  expect(await turtles(run('keys.insert(2);', ''))).toEqual(original.finalTurtles);
  expect(await turtles(run('keys.insert(2);', 'keys.insert(3);'))).toMatchObject([{ x: 2 }]);
  expect(await turtles(run('keys.erase(1);', ''))).toMatchObject([{ x: 2, y: 3 }]);
  expect(original.finalTurtles).toMatchObject([{ x: 1, y: 2 }]);
});

test('a by-value parameter keeps its own changes and a reference changes the caller', async () => {
  const run = lesson('objects', 5);
  expect(await turtles(run())).toMatchObject([{ x: 3, y: 2 }]);
  expect(await turtles(run('Point& point', 'Point point'))).toMatchObject([{ x: 3, y: 1 }]);
  expect(await turtles(run('Point point', 'Point& point'))).toMatchObject([{ x: 3, y: 4 }]);
});

test('reseating a pointer redirects later writes without moving the earlier update', async () => {
  const run = lesson('pointers', 3);
  expect(await turtles(run())).toMatchObject([{ x: 2, y: 4 }]);
  expect(await turtles(run('target = &y;', ''))).toMatchObject([{ x: 4, y: 2 }]);
});

test('a shared counter advances across instances while their assigned numbers persist', async () => {
  const run = lesson('classes', 5);
  expect(await turtles(run())).toMatchObject([{ x: 1, y: 2 }]);
  expect(await turtles(run('inline static int', 'int'))).toMatchObject([{ x: 1, y: 1 }]);
});

test('two implementations of the same abstract operation dispatch through a base reference', async () => {
  const run = lesson('inheritance', 5);
  expect(await turtles(run())).toMatchObject([{ x: 4, y: 3, dir: 'E' }]);
  expect(await turtles(run('apply(gateAction, 亀);', 'apply(trailAction, 亀);'))).toMatchObject([
    { x: 3, y: 5, dir: 'N' },
  ]);
});

test('nested scope exits move before turning, and swapping the lifetimes changes the path', async () => {
  const run = lesson('lifetimes', 4);
  const original = await run();
  const swapped = await run(
    'Gate outer{亀};\n    {\n      Checkpoint inner',
    'Checkpoint outer{亀};\n    {\n      Gate inner'
  );
  expect(original.traceItems.some(({ turtles }) => turtles[0]?.y === 4 && turtles[0].dir === 'N')).toBe(true);
  expect(original.finalTurtles).toMatchObject([{ x: 3, y: 4, dir: 'E' }]);
  expect(swapped.finalTurtles).toMatchObject([{ x: 4, y: 3, dir: 'E' }]);
});

test('choosing a template argument affects division before the coordinate becomes integral', async () => {
  const run = lesson('templates', 2);
  const original = await run();
  expect(original.traceItems.some(({ vars }) => vars.half === 1.5)).toBe(true);
  expect(original.finalTurtles).toMatchObject([{ x: 2, y: 3 }]);
  expect(await turtles(run('std::min<double>', 'std::min<int>'))).toMatchObject([{ x: 2, y: 2 }]);
});

function lesson(chapter: string, number: number): (before?: string, after?: string) => Promise<InstantiatedProblem> {
  const lecture = getLecture('cppBasics', chapter);
  assert.isDefined(lecture, chapter);
  const entry = getMainEntry('cppBasics', chapter, lecture.main[number - 1]!);
  assert.isDefined(entry);
  expect(entry.format).toBe('regular');
  const { program, seed } = entry;
  assert.isDefined(seed);
  return async (before?: string, after = ''): Promise<InstantiatedProblem> => {
    if (before) expect(program).toContain(before);
    const source = before ? program.replace(before, after) : program;
    const trace = await instantiateTemplate(nodeRunner, source, seed, getCourseLanguage('cppBasics'));
    expect(trace.uncaughtException).toBeUndefined();
    return trace;
  };
}

async function turtles(problem: Promise<InstantiatedProblem>): Promise<InstantiatedProblem['finalTurtles']> {
  const trace = await problem;
  return trace.finalTurtles;
}
