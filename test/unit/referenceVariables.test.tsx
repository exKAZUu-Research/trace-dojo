import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import { z } from 'zod';

import { TraceViewer } from '../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/problems/[problemId]/TraceViewer';
import { Variables } from '../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/problems/[problemId]/Variables';
import { traceProgram } from '../../src/interpreter/program';
import type { InstantiatedProblem } from '../../src/problems/instantiateTemplate';
import { instantiateProblem } from '../helpers/blankProblem';

const problem = async (id: string): Promise<InstantiatedProblem> => await instantiateProblem(id, 'turtle-variables');

const referenceVars = (item: unknown): Record<string, unknown> =>
  z.object({ referenceVars: z.record(z.string(), z.unknown()) }).parse(item).referenceVars;

const scalar = (value: number | string | boolean | null): { kind: 'value'; value: typeof value } => ({
  kind: 'value',
  value,
});
const object = (entries: Record<string, unknown>): { kind: 'object'; entries: [string, unknown][] } => ({
  kind: 'object',
  entries: Object.entries(entries),
});
const array = (entries: Record<string, unknown>): { kind: 'array'; entries: [string, unknown][] } => ({
  kind: 'array',
  entries: Object.entries(entries),
});

const renderViewer = (
  instantiated: InstantiatedProblem,
  viewingTraceItemIndex: number,
  currentTraceItemIndex: number
): string =>
  renderToStaticMarkup(
    createElement(TraceViewer, {
      currentTraceItemIndex,
      previousTraceItemIndex: viewingTraceItemIndex,
      viewingTraceItemIndex,
      problem: instantiated,
      setViewingTraceItemIndex: vi.fn(),
    })
  );

test('Java turtle names show their selected-step coordinates apart from answer variables', async () => {
  const instantiated = await problem('variable3');
  const beforeCreation = instantiated.traceItems.find((item) => item.line === 5);
  const afterCreation = instantiated.traceItems.find((item) => item.line === 6);
  const afterMoving = instantiated.traceItems.find((item) => item.line === 7);

  expect(referenceVars(instantiated.traceItems[0])).toEqual({});
  expect(referenceVars(beforeCreation)).toEqual({});
  expect(referenceVars(afterCreation)).toEqual({ 亀: object({ x: scalar(2), y: scalar(3) }) });
  expect(referenceVars(afterMoving)).toMatchObject({ 亀: object({ x: scalar(2), y: scalar(4) }) });
  expect(afterMoving!.vars).toEqual({ x: 2, y: 3 });
  expect(instantiated.finalVars).toEqual(afterMoving!.vars);

  const viewingTraceItemIndex = instantiated.traceItems.indexOf(afterCreation!);
  const html = renderViewer(instantiated, viewingTraceItemIndex, viewingTraceItemIndex + 1);
  expect(html).toContain('x=2, y=3');
  expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>[\s\S]*?亀[\s\S]*?<\/button>/);
  expect(html).not.toContain('亀.x');
  expect(html).not.toContain('亀.y');
  expect(html).not.toContain('亀.color');
  expect(html).not.toContain('亀.dir');
  expect(html).not.toContain('t.x');
  expect(html).toContain('>x<');
  expect(html).toContain('>y<');
  expect(html.match(/<table\b/g)).toHaveLength(1);
  expect(html.match(/<thead\b/g)).toHaveLength(1);
});

test('multiple turtles and arrays retain Java reference paths', async () => {
  const multiple = await problem('multiObject1');
  expect(referenceVars(multiple.traceItems.find((item) => item.line === 4))).toMatchObject({
    t1: object({ x: scalar(1), y: scalar(1) }),
    t2: object({ x: scalar(3), y: scalar(3) }),
  });

  const indexed = await problem('multiObject6');
  const afterThreeCreations = indexed.traceItems.find((item) => item.turtles.length === 3);
  expect(referenceVars(afterThreeCreations)).toEqual({
    turtles: array({
      '0': object({ x: scalar(1), y: scalar(0) }),
      '1': object({ x: scalar(3), y: scalar(0) }),
      '2': object({ x: scalar(5), y: scalar(0) }),
    }),
  });

  const unassigned = await problem('garbageCollection4');
  expect(referenceVars(unassigned.traceItems.find((item) => item.line === 4))).toEqual({
    // oxlint-disable-next-line unicorn/no-null -- Snapshots represent unassigned Java array slots as null.
    turtles: array(Object.fromEntries(Array.from({ length: 5 }, (_, i) => [String(i), scalar(null)]))),
  });
});

test('alias assignment and removal update reference values at their Java steps', async () => {
  const assigned = await problem('garbageCollection1');
  expect(referenceVars(assigned.traceItems.find((item) => item.line === 9))).toMatchObject({
    t1: object({ x: scalar(1), y: scalar(2) }),
    t2: object({ x: scalar(1), y: scalar(2) }),
  });
  expect(referenceVars(assigned.traceItems.find((item) => item.line === 10))).toMatchObject({
    t1: object({ x: scalar(2), y: scalar(2) }),
    t2: object({ x: scalar(2), y: scalar(2) }),
  });

  const removed = await problem('garbageCollection4');
  const firstRemoval = removed.traceItems.find((item) => item.line === 11 && item.turtles.length === 4);
  const insideLoop = removed.traceItems.find((item) => item.line === 15 && item.turtles.length === 4);
  const secondRemoval = removed.traceItems.find((item) => item.line === 11 && item.turtles.length === 3);
  // oxlint-disable-next-line unicorn/no-null -- Java null is an observable array entry.
  const nullEntry = scalar(null);
  expect(referenceVars(firstRemoval)).toMatchObject({
    turtles: { kind: 'array', entries: expect.arrayContaining([['0', nullEntry]]) },
  });
  expect(referenceVars(insideLoop)).toHaveProperty('t');
  expect(referenceVars(secondRemoval)).toMatchObject({
    turtles: {
      kind: 'array',
      entries: expect.arrayContaining([
        ['0', nullEntry],
        ['1', nullEntry],
      ]),
    },
  });
  expect(referenceVars(secondRemoval)).not.toHaveProperty('t');
});

test('method argument references follow the active call scope and leave no stale reference', async () => {
  const instantiated = await problem('method1');
  const insideMethod = instantiated.traceItems.find((item) => item.callLines.length === 1);
  const afterReturn = instantiated.traceItems.find((item) => item.callLines.length === 0 && item.line === 5);

  expect(referenceVars(insideMethod)).toMatchObject({ t: object({ x: scalar(0), y: scalar(1) }) });
  expect(insideMethod!.callLines).toEqual([4]);
  expect(referenceVars(afterReturn)).toMatchObject({ t: object({ x: scalar(0), y: scalar(2) }) });
  expect(afterReturn!.callLines).toEqual([]);
});

test('class fields are captured in the active scope with immutable past values', async () => {
  const instantiated = await problem('makeClass1');
  const insideConstructor = instantiated.traceItems.find((item) => item.line === 12 && item.callLines.length === 1);
  const insideMethod = instantiated.traceItems.find((item) => item.line === 16 && item.callLines.length === 1);
  const inMain = instantiated.traceItems.find((item) => item.line === 5 && item.callLines.length === 0);

  expect(referenceVars(insideConstructor)).toEqual({
    this: object({ t: object({ x: scalar(0), y: scalar(0) }), speed: scalar(2) }),
  });
  expect(insideConstructor!.turtles[0]).toHaveProperty('color');
  expect(insideConstructor!.turtles[0]).toHaveProperty('dir');
  expect(referenceVars(insideMethod)).toMatchObject({
    this: object({ t: object({ x: scalar(0), y: scalar(1) }), speed: scalar(2) }),
  });
  expect(referenceVars(insideMethod)).not.toHaveProperty('t');
  expect(referenceVars(inMain)).toMatchObject({
    t: object({ t: object({ x: scalar(0), y: scalar(2) }), speed: scalar(1) }),
  });
  expect(referenceVars(inMain)).not.toHaveProperty('this');
  expect(insideMethod!.vars['this.speed']).toBe(2);
  expect(inMain!.vars).toEqual({});
});

test('replacement and alias assignment update fields inside a wrapper instance', async () => {
  const instantiated = await problem('constructor4');
  const afterReplacement = instantiated.traceItems.find((item) => item.callLines.length === 0 && item.line === 7);
  const afterAlias = instantiated.traceItems.find((item) => item.callLines.length === 0 && item.line === 9);
  expect(referenceVars(afterReplacement)).toMatchObject({
    mover: object({ t: object({ x: scalar(3), y: scalar(1) }) }),
  });
  expect(referenceVars(afterAlias)).toMatchObject({
    mover: object({ t: object({ x: scalar(0), y: scalar(0) }) }),
    t2: object({ x: scalar(0), y: scalar(0) }),
  });
});

test('viewer opens this, folds other instances, and keeps all direct fields in a readable summary', async () => {
  const instantiated = await problem('makeClass1');
  const inMethodIndex = instantiated.traceItems.findIndex((item) => item.line === 16 && item.callLines.length === 1);
  const inMainIndex = instantiated.traceItems.findIndex((item) => item.line === 5 && item.callLines.length === 0);
  const methodHtml = renderViewer(instantiated, inMethodIndex, inMethodIndex + 1);
  const mainHtml = renderViewer(instantiated, inMainIndex, inMainIndex);

  expect(methodHtml).toMatch(/<button[^>]*aria-expanded="true"[^>]*>[\s\S]*?this[\s\S]*?speed=2[\s\S]*?<\/button>/);
  expect(methodHtml).toContain('this.speed');
  expect(methodHtml).toMatch(
    /<button[^>]*aria-expanded="false"[^>]*>[\s\S]*?this\.t[\s\S]*?x=0, y=1[\s\S]*?<\/button>/
  );
  expect(methodHtml).not.toContain('this.t.x');
  expect(methodHtml).not.toContain('this.t.color');
  expect(methodHtml).not.toContain('this.t.dir');
  expect(methodHtml.match(/<table\b/g)).toHaveLength(1);
  const rows = [...methodHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((match) => match[1]);
  const localRow = rows.find((row) => />i<\/td>/.test(row));
  const fieldRow = rows.find((row) => row.includes('this.speed'));
  expect(localRow?.match(/<td\b/g)).toHaveLength(2);
  expect(fieldRow?.match(/<td\b/g)).toHaveLength(2);
  expect(localRow).toContain('data-is-numeric="true"');
  expect(fieldRow).toContain('data-is-numeric="true"');
  expect(mainHtml).toMatch(/<button[^>]*aria-expanded="false"[^>]*>[\s\S]*?t[\s\S]*?speed=1[\s\S]*?<\/button>/);
  expect(mainHtml).not.toContain('t.t.x');
});

test('nested turtle instances have their own closed row inside the open this instance', async () => {
  const instantiated = await problem('makeClass1');
  const inMethodIndex = instantiated.traceItems.findIndex((item) => item.line === 16 && item.callLines.length === 1);
  const html = renderViewer(instantiated, inMethodIndex, inMethodIndex + 1);
  const buttons = [...html.matchAll(/<button[^>]*aria-expanded="(true|false)"[^>]*>/g)];

  expect(buttons).toHaveLength(2);
  expect(buttons[0][1]).toBe('true');
  expect(buttons[1][1]).toBe('false');
  expect(html.match(/<table\b/g)).toHaveLength(1);
  const nestedRow = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].find((match) => match[1].includes('this.t'));
  expect(nestedRow?.[1]).toMatch(/<td[^>]*colspan="2"/i);
  expect(nestedRow?.[1]).toMatch(/<button(?=[^>]*type="button")(?=[^>]*aria-expanded="false")[^>]*>/);
  expect(html).not.toContain('this.t.x');
});

test('a class field appears once inside its instance without answer annotations', async () => {
  const instantiated = await problem('makeClass1');
  const viewingTraceItemIndex = instantiated.traceItems.findIndex(
    (item) => item.line === 16 && item.callLines.length === 1
  );
  const html = renderViewer(instantiated, viewingTraceItemIndex, viewingTraceItemIndex + 1);

  expect(html.match(/>this\.speed</g)).toHaveLength(1);
  expect(html).toMatch(/<button[^>]*>[\s\S]*?speed=2[\s\S]*?<\/button>/);
});

test('the viewed past instance remains unchanged when the current step is elsewhere', async () => {
  const instantiated = await problem('makeClass1');
  const pastMethodIndex = instantiated.traceItems.findIndex((item) => item.line === 16 && item.callLines.length === 1);
  const currentMainIndex = instantiated.traceItems.findIndex((item) => item.line === 5 && item.callLines.length === 0);
  const pastHtml = renderViewer(instantiated, pastMethodIndex, currentMainIndex);
  const mainHtml = renderViewer(instantiated, currentMainIndex, currentMainIndex);

  expect(pastHtml).toContain('this.speed');
  expect(pastHtml).toMatch(/<button[^>]*>[\s\S]*?speed=2[\s\S]*?<\/button>/);
  expect(mainHtml).toMatch(/<button[^>]*>[\s\S]*?speed=1[\s\S]*?<\/button>/);
  expect(mainHtml).not.toContain('t.speed');
});

test('fill in blank grading variables remain separate from references', async () => {
  const instantiated = await problem('fillInBlank1');
  expect(referenceVars(instantiated.traceItems.find((item) => item.line === 3))).toMatchObject({
    t: object({ x: scalar(0), y: scalar(0) }),
  });
  expect(instantiated.finalVars).toEqual({});
  expect(instantiated.blankAnswers).toEqual(['i < 4']);
});

test('a class without turtles shows its own fields while skipping cycles', () => {
  const program = `
public class Main {
  public static void main(String[] args) {
    Counter counter = new Counter();
    counter.count = 2;
  }
}
class Empty {
}
class Counter {
  Counter() { // atomic
  }
  int count = 1;
  String label = "a full label with all of its text";
  String numericString = "2";
  boolean active = true;
  String color = "ordinary color";
  String dir = "ordinary direction";
  String missing = null;
  String[] values = { "1", null, "last" };
  Empty empty = new Empty();
  int[] emptyValues = {};
  Counter self = this;
}
`;
  const traced = traceProgram('java', program, program);
  const first = referenceVars(traced.traceItems.find((item) => item.line === 4));
  const second = referenceVars(traced.traceItems.find((item) => item.line === 5));

  expect(first).toMatchObject({
    counter: object({
      count: scalar(1),
      label: scalar('a full label with all of its text'),
      numericString: scalar('2'),
      active: scalar(true),
      color: scalar('ordinary color'),
      dir: scalar('ordinary direction'),
      // oxlint-disable-next-line unicorn/no-null -- Java null is displayed as a scalar field.
      missing: scalar(null),
      // oxlint-disable-next-line unicorn/no-null -- Java null is displayed as a scalar element.
      values: array({ '0': scalar('1'), '1': scalar(null), '2': scalar('last') }),
      empty: object({}),
      emptyValues: array({}),
    }),
  });
  expect(second).toMatchObject({
    counter: { kind: 'object', entries: expect.arrayContaining([['count', scalar(2)]]) },
  });
  expect(first).toMatchObject({ counter: { kind: 'object', entries: expect.any(Array) } });
  expect((first.counter as { entries: [string, unknown][] }).entries.some(([key]) => key === 'self')).toBe(false);
  expect(traced.traceItems[1].vars).toEqual({});
  expect(traced.finalVars).toEqual({});

  const html = renderToStaticMarkup(
    createElement(Variables, { traceItemVars: {}, referenceVars: traced.traceItems[1].referenceVars })
  );
  const summaries = [...html.matchAll(/<button[^>]*aria-expanded="false"[^>]*>([\s\S]*?)<\/button>/g)];
  expect(summaries.some((match) => match[1].includes('a full label with all of its text'))).toBe(true);
  expect(
    summaries.some((match) => /label=(?:&quot;|")a full label with all of its text(?:&quot;|")/.test(match[1]))
  ).toBe(true);
  expect(summaries.some((match) => /numericString=(?:&quot;|")2(?:&quot;|")/.test(match[1]))).toBe(true);
  expect(summaries.some((match) => match[1].includes('count=1'))).toBe(true);
  expect(summaries.some((match) => match[1].includes('missing=null'))).toBe(true);
  expect(summaries.some((match) => match[1].includes('color=&quot;ordinary color&quot;'))).toBe(true);
  expect(summaries.some((match) => match[1].includes('dir=&quot;ordinary direction&quot;'))).toBe(true);
  expect(summaries.some((match) => match[1].includes('empty={}'))).toBe(true);
  expect(summaries.some((match) => match[1].includes('emptyValues=[]'))).toBe(true);
  expect(html).not.toContain('counter.values');
  expect(html).not.toContain('counter.empty');
  expect(html.match(/<table\b/g)).toHaveLength(1);
});

test('nested class objects render once inside this', () => {
  const program = `
public class Main {
  public static void main(String[] args) {
    Counter counter = new Counter();
    counter.tick();
  }
}
class Inner {
  String label = "nested";
}
class Counter {
  Inner inner = new Inner();
  int count = 1;
  void tick() {
    this.count++;
  }
}
`;
  const traced = traceProgram('java', program, program);
  const snapshot = traced.traceItems.find((item) => item.line === 15);
  expect(snapshot).toBeDefined();
  expect(snapshot!.vars).toEqual({ 'this.count': 2 });
  const html = renderToStaticMarkup(
    createElement(Variables, { traceItemVars: snapshot!.vars, referenceVars: snapshot!.referenceVars })
  );
  expect(html).toContain('this.inner');
  expect(html).toContain('label=&quot;nested&quot;');
  expect(html).not.toContain('this.inner.label');
  expect(html.match(/>this\.inner</g)).toHaveLength(1);
  expect(html.match(/>this\.count</g)).toHaveLength(1);
  expect(html.match(/<table\b/g)).toHaveLength(1);
  expect(html.match(/変数\/式/g)).toHaveLength(1);
});

test('the variable table appears for references alone and disappears when the snapshot is empty', async () => {
  const instantiated = await problem('makeClass1');
  const constructorItem = instantiated.traceItems.find((item) => item.line === 12 && item.callLines.length === 1);
  const referenceOnlyHtml = renderToStaticMarkup(
    createElement(Variables, { traceItemVars: {}, referenceVars: constructorItem!.referenceVars })
  );
  const emptyHtml = renderToStaticMarkup(createElement(Variables, { traceItemVars: {} }));

  expect(referenceOnlyHtml.match(/<table\b/g)).toHaveLength(1);
  expect(referenceOnlyHtml.match(/<thead\b/g)).toHaveLength(1);
  expect(referenceOnlyHtml).toMatch(/<button(?=[^>]*type="button")(?=[^>]*aria-expanded="true")[^>]*>/);
  expect(emptyHtml).not.toContain('<table');
});

test('long variables beyond 2^53 render as unquoted exact numbers in scalar rows and reference summaries', () => {
  const program = `
public class Main {
  public static void main(String[] args) {
    long sq = 1_000_000_007L * 1_000_000_007L;
    Box box = new Box(sq);
  }
}
class Box {
  long value;
  Box(long value) { // atomic
    this.value = value;
  }
}
`;
  const traced = traceProgram('java', program, program);
  const last = traced.traceItems.at(-1)!;
  const html = renderToStaticMarkup(
    createElement(Variables, { traceItemVars: last.vars, referenceVars: last.referenceVars })
  );
  expect(html).toContain('>1000000014000000049<');
  expect(html).toContain('value=1000000014000000049');
  expect(html).not.toContain('&quot;1000000014000000049&quot;');
  expect(html).not.toContain('1000000014000000049n');
});

test('maps and dicts with integer keys render in insertion order rather than numeric order', () => {
  const javaProgram = `
import java.util.*;
public class Main {
  public static void main(String[] args) {
    Map<Integer, String> m = new LinkedHashMap<>();
    m.put(2, "two");
    m.put(1, "one");
  }
}
`;
  const javaTraced = traceProgram('java', javaProgram, javaProgram);
  const javaLast = javaTraced.traceItems.at(-1)!;
  expect(javaLast.referenceVars.m).toEqual({
    kind: 'object',
    entries: [
      ['2', scalar('two')],
      ['1', scalar('one')],
    ],
  });
  const javaHtml = renderToStaticMarkup(
    createElement(Variables, { traceItemVars: javaLast.vars, referenceVars: javaLast.referenceVars })
  );
  expect(javaHtml).toContain('2=&quot;two&quot;, 1=&quot;one&quot;');

  const pythonProgram = 'd = {2: "two", 1: "one"}\n';
  const pythonTraced = traceProgram('python', pythonProgram, pythonProgram);
  const pythonLast = pythonTraced.traceItems.at(-1)!;
  expect(pythonLast.referenceVars.d).toEqual({
    kind: 'object',
    entries: [
      ['2', scalar('two')],
      ['1', scalar('one')],
    ],
  });
  const pythonHtml = renderToStaticMarkup(
    createElement(Variables, { traceItemVars: pythonLast.vars, referenceVars: pythonLast.referenceVars })
  );
  expect(pythonHtml).toContain('2=&quot;two&quot;, 1=&quot;one&quot;');
});

test('large ordered maps keep a bounded collapsed summary', () => {
  const entries = Array.from({ length: 100 }, (_, i) => [99 - i, i]);
  const source = `const m = new Map(${JSON.stringify(entries)});`;
  const last = traceProgram('javascript', source, source).traceItems.at(-1)!;
  const html = renderToStaticMarkup(
    createElement(Variables, { traceItemVars: last.vars, referenceVars: last.referenceVars })
  );
  expect(html).toContain('99=0, 98=1');
  expect(html).toContain(', …');
  expect(html).not.toContain('0=99');

  const longValueSource = `const m = new Map([[4, "ok"], [3, "ok"], [2, "ok"], [1, ${JSON.stringify('log '.repeat(500))}]]);`;
  const longLast = traceProgram('javascript', longValueSource, longValueSource).traceItems.at(-1)!;
  const longHtml = renderToStaticMarkup(
    createElement(Variables, { traceItemVars: longLast.vars, referenceVars: longLast.referenceVars })
  );
  expect(longHtml).toContain('4=&quot;ok&quot;, 3=&quot;ok&quot;, 2=&quot;ok&quot;, …');
  expect(longHtml.length).toBeLessThan(2000);

  const emojiSource = `const m = new Map([[9, ${JSON.stringify('🟩'.repeat(130))}], [8, "done"]]);`;
  const emojiLast = traceProgram('javascript', emojiSource, emojiSource).traceItems.at(-1)!;
  const emojiHtml = renderToStaticMarkup(
    createElement(Variables, { traceItemVars: emojiLast.vars, referenceVars: emojiLast.referenceVars })
  );
  expect(emojiHtml.isWellFormed()).toBe(true);
  expect(emojiHtml).toContain('>…<');
  expect(emojiHtml).not.toContain('🟩');
});

test('dotted and bracketed map keys render with bracket notation distinct from nested paths', () => {
  const html = renderToStaticMarkup(
    createElement(Variables, {
      traceItemVars: {},
      referenceVars: {
        this: {
          kind: 'object',
          entries: [
            ['a', { kind: 'object', entries: [['b', { kind: 'object', entries: [['x', scalar(1)]] }]] }],
            ['a.b', { kind: 'object', entries: [['y', scalar(2)]] }],
            ['a[0]', scalar(3)],
          ],
        },
      },
    })
  );
  expect(html).toContain('>this.a<');
  expect(html).toContain('>this[&quot;a.b&quot;]<');
  expect(html).toContain('>this[&quot;a[0]&quot;]<');
  expect(html).not.toContain('>this.a.b<');

  const receiverProgram =
    'class Item {\n check() {\n  const value = this["a.b"];\n  console.log(value);\n }\n}\nconst item = new Item();\nitem["a.b"] = 7;\nitem["a[0]"] = 9;\nitem.check();';
  const step = traceProgram('javascript', receiverProgram, receiverProgram).traceItems.find((item) => item.line === 3)!;
  expect(step.vars['this.a.b']).toBe(7);
  expect(step.vars['this.a[0]']).toBe(9);
  const receiverHtml = renderToStaticMarkup(
    createElement(Variables, { traceItemVars: step.vars, referenceVars: step.referenceVars })
  );
  expect(receiverHtml).toContain('>this[&quot;a.b&quot;]<');
  expect(receiverHtml).toContain('>this[&quot;a[0]&quot;]<');
  expect(receiverHtml).not.toContain('>this.a.b<');
  expect(receiverHtml).not.toContain('>this.a[0]<');
});
