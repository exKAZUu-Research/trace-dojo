import { assert, expect, test } from 'vitest';

import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { getLecture, getMainEntry } from '../../src/problems/problemData';
import { nodeRunner } from '../helpers/nodeProblems';

test('a private field update is visible before the public method supplies the turtle position', async () => {
  const model = await trace(program('classes', 4));
  const changes = model.traceItems.flatMap(({ vars }) =>
    Object.entries(vars)
      .filter(([name]) => name.startsWith('this.#'))
      .map(([, value]) => value)
  );
  expect(changes).toContain(model.finalTurtles[0]?.x);
  expect(new Set(changes).size).toBeGreaterThan(1);
});

test('creating the second instance changes the shared count without changing the first number', async () => {
  const source = program('classes', 5);
  const model = await trace(source);
  const changed = await trace(source.replace('const second = new Ticket();', 'const second = first;'));
  expect(changed.uncaughtException).toBeUndefined();
  expect(changed.finalTurtles[0]?.x).toBe(model.finalTurtles[0]?.x);
  expect(changed.finalTurtles[0]?.y).not.toBe(model.finalTurtles[0]?.y);
});

test('the same caller uses different implementations for two instances', async () => {
  const source = program('inheritance', 4);
  const model = await trace(source);
  const changed = await trace(source.replace('new Jump()', 'new Move()'));
  expect(changed.uncaughtException).toBeUndefined();
  expect(model.finalTurtles[0]?.x).not.toBe(model.finalTurtles[0]?.y);
  expect(changed.finalTurtles[0]?.y).toBe(model.finalTurtles[0]?.x);
});

test('only the instance without its own field follows the changed prototype', async () => {
  const source = program('inheritance', 5);
  const model = await trace(source);
  const changed = await trace(source.replace('Walk.prototype.steps = 3;', 'Walk.prototype.steps = 1;'));
  expect(changed.uncaughtException).toBeUndefined();
  expect(model.finalVars.before).toBe(2);
  expect(changed.finalTurtles[0]?.x).toBe(model.finalTurtles[0]?.x);
  expect(changed.finalTurtles[0]?.y).not.toBe(model.finalTurtles[0]?.y);
});

function program(lectureId: string, ordinal: number): string {
  const lecture = getLecture('javascriptBasics', lectureId);
  assert.isDefined(lecture);
  const entry = getMainEntry('javascriptBasics', lectureId, lecture.main[ordinal - 1]!);
  assert.isDefined(entry);
  return entry.program;
}

function trace(source: string): ReturnType<typeof instantiateTemplate> {
  return instantiateTemplate(nodeRunner, source, 'classes', 'javascript');
}
