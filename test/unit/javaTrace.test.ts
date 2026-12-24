import { expect, test } from 'vitest';

import {
  TURTLE_GRAPHICS_BOARD_COLUMNS as GRID_COLUMNS,
  TURTLE_GRAPHICS_BOARD_ROWS as GRID_ROWS,
} from '../../src/constants';
import { traceProgram } from '../../src/interpreter/program';
import { gradeRegularAnswers, parseBoard } from '../../src/problems/regular/grade';
import type { TraceItem, TurtleTrace } from '../../src/problems/trace';
import { instantiateProblem } from '../helpers/nodeProblems';

const defaultBoard = ('.'.repeat(GRID_COLUMNS) + '\n').repeat(GRID_ROWS).trim();
const sx = 0;
const sy = 0;
const defaultTurtle: TurtleTrace = {
  x: sx,
  y: sy,
  color: '#',
  dir: 'N',
};

type TraceItemWithOptionalCallLines = Omit<TraceItem, 'callLines' | 'referenceVars'> & {
  callLines?: number[];
  referenceVars?: TraceItem['referenceVars'];
};

test.each([
  {
    problemId: 'test1',
    expectedDisplayProgram: `
public class Main {
  public static void main(String[] args) {
    Turtle c = new Turtle();
    c.forward();
    c.forward();
    c.forward();
  }
}
`.trim(),
    expectedTrace: [
      { line: 0, turtles: [], vars: {}, board: defaultBoard },
      {
        line: 3,
        turtles: [defaultTurtle],
        vars: {},
        board: getBoard([{ x: sx, y: sy, color: '#' }]),
      },
      {
        line: 4,
        turtles: [{ ...defaultTurtle, y: sy + 1 }],
        vars: {},
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
        ]),
      },
      {
        line: 5,
        turtles: [{ ...defaultTurtle, y: sy + 2 }],
        vars: {},
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
        ]),
      },
      {
        line: 6,
        turtles: [{ ...defaultTurtle, y: sy + 3 }],
        vars: {},
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
          { x: sx, y: sy + 3, color: '#' },
        ]),
      },
    ] as TraceItemWithOptionalCallLines[],
  },
  {
    problemId: 'test2',
    expectedDisplayProgram: `
public class Main {
  public static void main(String[] args) {
    Turtle c = new Turtle();
    for (int i = 0; i < 2; i++) {
      c.forward();
      c.forward();
      c.turnRight();
    }
  }
}
  `.trim(),
    expectedTrace: [
      { line: 0, turtles: [], vars: {}, board: defaultBoard },
      {
        line: 3,
        turtles: [defaultTurtle],
        vars: {},
        board: getBoard([{ x: sx, y: sy, color: '#' }]),
      },
      {
        line: 4,
        turtles: [defaultTurtle],
        vars: { i: 0 },
        board: getBoard([{ x: sx, y: sy, color: '#' }]),
      },
      {
        line: 5,
        turtles: [{ ...defaultTurtle, y: sy + 1 }],
        vars: { i: 0 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
        ]),
      },
      {
        line: 6,
        turtles: [{ ...defaultTurtle, y: sy + 2 }],
        vars: { i: 0 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
        ]),
      },
      {
        line: 7,
        turtles: [{ ...defaultTurtle, y: sy + 2, dir: 'E' }],
        vars: { i: 0 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
        ]),
      },
      {
        line: 4,
        turtles: [{ ...defaultTurtle, y: sy + 2, dir: 'E' }],
        vars: { i: 1 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
        ]),
      },
      {
        line: 5,
        turtles: [{ ...defaultTurtle, x: sx + 1, y: sy + 2, dir: 'E' }],
        vars: { i: 1 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
          { x: sx + 1, y: sy + 2, color: '#' },
        ]),
      },
      {
        line: 6,
        turtles: [{ ...defaultTurtle, x: sx + 2, y: sy + 2, dir: 'E' }],
        vars: { i: 1 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
          { x: sx + 1, y: sy + 2, color: '#' },
          { x: sx + 2, y: sy + 2, color: '#' },
        ]),
      },
      {
        line: 7,
        turtles: [{ ...defaultTurtle, x: sx + 2, y: sy + 2, dir: 'S' }],
        vars: { i: 1 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
          { x: sx + 1, y: sy + 2, color: '#' },
          { x: sx + 2, y: sy + 2, color: '#' },
        ]),
      },
      {
        line: 4,
        turtles: [{ ...defaultTurtle, x: sx + 2, y: sy + 2, dir: 'S' }],
        vars: { i: 2 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
          { x: sx + 1, y: sy + 2, color: '#' },
          { x: sx + 2, y: sy + 2, color: '#' },
        ]),
      },
    ] as TraceItemWithOptionalCallLines[],
  },
  {
    problemId: 'test3',
    expectedDisplayProgram: `
public class Main {
  public static void main(String[] args) {
    int a = 1;
    if (a > 0) {
      int b = 2;
      a = f(a, b);
    }
    int c = a * 2;
  }

  public static int f(int x, int y) {
    int a = x * y;
    return a;
  }
}
  `.trim(),
    expectedTrace: [
      { line: 0, turtles: [], vars: {}, board: defaultBoard },
      { line: 3, turtles: [], vars: { a: 1 }, board: defaultBoard },
      { line: 5, turtles: [], vars: { a: 1, b: 2 }, board: defaultBoard },
      { line: 12, callLines: [6], turtles: [], vars: { a: 2, x: 1, y: 2 }, board: defaultBoard },
      { line: 6, turtles: [], vars: { a: 2, b: 2 }, board: defaultBoard },
      { line: 8, turtles: [], vars: { a: 2, c: 4 }, board: defaultBoard },
    ] as TraceItemWithOptionalCallLines[],
  },
  {
    problemId: 'test4',
    expectedDisplayProgram: `
public class Main {
  public static void main(String[] args) {
    Turtle c1 = new Turtle();
    c1.forward();
    c1.turnRight();
    int i = 0;
    c1.forward();

    Turtle c2 = new Turtle(2, 3, "G");
    c2.forward();
    String foo = "あいうえお";
    int bar = 23;
    i = bar + 1;
    c2.forward();
    c2.forward();
  }
}
  `.trim(),
    expectedTrace: [
      { line: 0, turtles: [], vars: {}, board: defaultBoard },
      {
        line: 3,
        turtles: [defaultTurtle],
        vars: {},
        board: getBoard([{ x: sx, y: sy, color: '#' }]),
      },
      {
        line: 4,
        turtles: [{ ...defaultTurtle, y: sy + 1 }],
        vars: {},
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
        ]),
      },
      {
        line: 5,
        turtles: [{ ...defaultTurtle, y: sy + 1, dir: 'E' }],
        vars: {},
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
        ]),
      },
      {
        line: 6,
        turtles: [{ ...defaultTurtle, y: sy + 1, dir: 'E' }],
        vars: { i: 0 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
        ]),
      },
      {
        line: 7,
        turtles: [{ ...defaultTurtle, x: sx + 1, y: sy + 1, dir: 'E' }],
        vars: { i: 0 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx + 1, y: sy + 1, color: '#' },
        ]),
      },
      {
        line: 9,
        turtles: [
          { ...defaultTurtle, x: sx + 1, y: sy + 1, dir: 'E' },
          { ...defaultTurtle, x: 2, y: 3, color: 'G' },
        ],
        vars: { i: 0 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx + 1, y: sy + 1, color: '#' },
          { x: 2, y: 3, color: 'G' },
        ]),
      },
      {
        line: 10,
        turtles: [
          { ...defaultTurtle, x: sx + 1, y: sy + 1, dir: 'E' },
          { ...defaultTurtle, x: 2, y: 4, color: 'G' },
        ],
        vars: { i: 0 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx + 1, y: sy + 1, color: '#' },
          { x: 2, y: 3, color: 'G' },
          { x: 2, y: 4, color: 'G' },
        ]),
      },
      {
        line: 11,
        turtles: [
          { ...defaultTurtle, x: sx + 1, y: sy + 1, dir: 'E' },
          { ...defaultTurtle, x: 2, y: 4, color: 'G' },
        ],
        vars: { i: 0, foo: 'あいうえお' },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx + 1, y: sy + 1, color: '#' },
          { x: 2, y: 3, color: 'G' },
          { x: 2, y: 4, color: 'G' },
        ]),
      },
      {
        line: 12,
        turtles: [
          { ...defaultTurtle, x: sx + 1, y: sy + 1, dir: 'E' },
          { ...defaultTurtle, x: 2, y: 4, color: 'G' },
        ],
        vars: { i: 0, foo: 'あいうえお', bar: 23 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx + 1, y: sy + 1, color: '#' },
          { x: 2, y: 3, color: 'G' },
          { x: 2, y: 4, color: 'G' },
        ]),
      },
      {
        line: 13,
        turtles: [
          { ...defaultTurtle, x: sx + 1, y: sy + 1, dir: 'E' },
          { ...defaultTurtle, x: 2, y: 4, color: 'G' },
        ],
        vars: { i: 24, foo: 'あいうえお', bar: 23 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx + 1, y: sy + 1, color: '#' },
          { x: 2, y: 3, color: 'G' },
          { x: 2, y: 4, color: 'G' },
        ]),
      },
      {
        line: 14,
        turtles: [
          { ...defaultTurtle, x: sx + 1, y: sy + 1, dir: 'E' },
          { ...defaultTurtle, x: 2, y: 5, color: 'G' },
        ],
        vars: { i: 24, foo: 'あいうえお', bar: 23 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx + 1, y: sy + 1, color: '#' },
          { x: 2, y: 3, color: 'G' },
          { x: 2, y: 4, color: 'G' },
          { x: 2, y: 5, color: 'G' },
        ]),
      },
      {
        line: 15,
        turtles: [
          { ...defaultTurtle, x: sx + 1, y: sy + 1, dir: 'E' },
          { ...defaultTurtle, x: 2, y: 6, color: 'G' },
        ],
        vars: { i: 24, foo: 'あいうえお', bar: 23 },
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx + 1, y: sy + 1, color: '#' },
          { x: 2, y: 3, color: 'G' },
          { x: 2, y: 4, color: 'G' },
          { x: 2, y: 5, color: 'G' },
          { x: 2, y: 6, color: 'G' },
        ]),
      },
    ] as TraceItemWithOptionalCallLines[],
  },
  {
    problemId: 'test5',
    expectedDisplayProgram: `
public class Straight {
  public static void main(String[] args) {
    var c = new Turtle();
    c.前に進む();
    c.前に進む();
    c.右を向く();
    c.前に進む();
    c.前に進む();
    c.前に進む();
    c.前に進む();
  }
}
  `.trim(),
    expectedTrace: [
      { line: 0, turtles: [], vars: {}, board: defaultBoard },
      {
        line: 3,
        turtles: [defaultTurtle],
        vars: {},
        board: getBoard([{ x: sx, y: sy, color: '#' }]),
      },
      {
        line: 4,
        turtles: [{ ...defaultTurtle, y: sy + 1 }],
        vars: {},
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
        ]),
      },
      {
        line: 5,
        turtles: [{ ...defaultTurtle, y: sy + 2 }],
        vars: {},
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
        ]),
      },
      {
        line: 6,
        turtles: [{ ...defaultTurtle, y: sy + 2, dir: 'E' }],
        vars: {},
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
        ]),
      },
      {
        line: 7,
        turtles: [{ ...defaultTurtle, x: sx + 1, y: sy + 2, dir: 'E' }],
        vars: {},
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
          { x: sx + 1, y: sy + 2, color: '#' },
        ]),
      },
      {
        line: 8,
        turtles: [{ ...defaultTurtle, x: sx + 2, y: sy + 2, dir: 'E' }],
        vars: {},
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
          { x: sx + 1, y: sy + 2, color: '#' },
          { x: sx + 2, y: sy + 2, color: '#' },
        ]),
      },
      {
        line: 9,
        turtles: [{ ...defaultTurtle, x: sx + 3, y: sy + 2, dir: 'E' }],
        vars: {},
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
          { x: sx + 1, y: sy + 2, color: '#' },
          { x: sx + 2, y: sy + 2, color: '#' },
          { x: sx + 3, y: sy + 2, color: '#' },
        ]),
      },
      {
        line: 10,
        turtles: [{ ...defaultTurtle, x: sx + 4, y: sy + 2, dir: 'E' }],
        vars: {},
        board: getBoard([
          { x: sx, y: sy, color: '#' },
          { x: sx, y: sy + 1, color: '#' },
          { x: sx, y: sy + 2, color: '#' },
          { x: sx + 1, y: sy + 2, color: '#' },
          { x: sx + 2, y: sy + 2, color: '#' },
          { x: sx + 3, y: sy + 2, color: '#' },
          { x: sx + 4, y: sy + 2, color: '#' },
        ]),
      },
    ] as TraceItemWithOptionalCallLines[],
  },
] as const)('Trace a program', async ({ expectedDisplayProgram, expectedTrace, problemId }) => {
  const problem = await instantiateProblem(problemId, '');

  const { displayProgram, traceItems } = problem;
  expect(displayProgram).toEqual(expectedDisplayProgram);
  expect(normalizeLegacyTrace(traceItems)).toEqual(normalizeLegacyTrace(expectedTrace));
});

function normalizeLegacyTrace(trace: TraceItemWithOptionalCallLines[]): TraceItemWithOptionalCallLines[] {
  return trace.map((item) => {
    const legacyItem = { ...item, vars: { ...item.vars }, callLines: item.callLines ?? [] };
    delete legacyItem.referenceVars;
    return legacyItem;
  });
}

function getBoard(dots: { x: number; y: number; color: string }[]): string {
  const board = defaultBoard
    .split('\n')
    // eslint-disable-next-line @typescript-eslint/no-misused-spread
    .map((row) => [...row]);
  for (const dot of dots) {
    board[dot.y][dot.x] = dot.color;
  }
  return board.map((row) => row.join('')).join('\n');
}

test('earlier array traces preserve values through alias mutation and nested row replacement', () => {
  const program = `class Main {
  public static void main(String[] args) {
    Turtle t = new Turtle();
    int[] values = { 1, 2 };
    int[][] nested = { { 3, 4 }, { 5, 6 } };
    int[] alias = nested[0];
    values[0] = 9;
    nested[0][1] = 8;
    alias[0] = 7;
    nested[1] = new int[] { 10, 11 };
  }
}`;
  const result = traceProgram('java', program, program);
  expect(result.traceItems.map(({ vars }) => vars)).toEqual([
    {},
    {},
    { values: [1, 2] },
    {
      values: [1, 2],
      nested: [
        [3, 4],
        [5, 6],
      ],
    },
    {
      values: [1, 2],
      nested: [
        [3, 4],
        [5, 6],
      ],
      alias: [3, 4],
    },
    {
      values: [9, 2],
      nested: [
        [3, 4],
        [5, 6],
      ],
      alias: [3, 4],
    },
    {
      values: [9, 2],
      nested: [
        [3, 8],
        [5, 6],
      ],
      alias: [3, 8],
    },
    {
      values: [9, 2],
      nested: [
        [7, 8],
        [5, 6],
      ],
      alias: [7, 8],
    },
    {
      values: [9, 2],
      nested: [
        [7, 8],
        [10, 11],
      ],
      alias: [7, 8],
    },
  ]);
});

test('a trace records the statements outside atomic methods, leaving a call to the steps inside it', () => {
  const program = `public class Main {
  static int count = 0;
  public static void main(String[] args) {
    Turtle t = new Turtle();
    walk(t);
    int n = twice(2);
    spin(t);
    Turtle[] ts = { t };
    for (Turtle each : ts) {
      each.前に進む();
    }
  }
  static void walk(Turtle t) {
    t.前に進む();
  }
  static int twice(int a) {
    return a * 2;
  }
  static void spin(Turtle t) { // atomic
    t.右を向く();
    walk(t);
  }
}`;
  const trace = traceProgram('java', program, program);
  expect(trace.displayProgram).toBe(program.replace(' // atomic', ''));
  expect(trace.traceItems.map(({ line, callLines, vars }) => ({ line, callLines, vars }))).toEqual([
    { line: 0, callLines: [], vars: {} },
    { line: 4, callLines: [], vars: { 'Main.count': 0 } },
    { line: 14, callLines: [5], vars: { 'Main.count': 0 } },
    { line: 6, callLines: [], vars: { n: 4, 'Main.count': 0 } },
    { line: 7, callLines: [], vars: { n: 4, 'Main.count': 0 } },
    { line: 8, callLines: [], vars: { n: 4, 'Main.count': 0 } },
    { line: 10, callLines: [], vars: { n: 4, 'Main.count': 0 } },
  ]);
});

test('a call to an atomic method records its step even when its arguments record steps', () => {
  const program = `public class Main {
  public static void main(String[] args) {
    keep(make());
  }
  static int make() {
    int x = 1;
    return x;
  }
  static void keep(int n) { // atomic
    int y = n + 1;
  }
}`;
  expect(traceProgram('java', program, program).traceItems.map(({ line }) => line)).toEqual([0, 6, 3]);
});

test('a turtle operation after steps in its arguments or receiver records its own step', () => {
  const program = `public class Main {
  public static void main(String[] args) {
    Turtle t = new Turtle(position(), 0);
    pick(t).前に進む();
  }
  static int position() {
    int x = 2;
    return x;
  }
  static Turtle pick(Turtle t) {
    Turtle picked = t;
    return picked;
  }
}`;
  const trace = traceProgram('java', program, program);
  expect(trace.traceItems.map(({ line, turtles }) => ({ line, y: turtles[0]?.y }))).toEqual([
    { line: 0, y: undefined },
    { line: 7, y: undefined },
    { line: 3, y: 0 },
    { line: 11, y: 0 },
    { line: 4, y: 1 },
  ]);
});

test('a for-each loop over objects records a binding only when the turtles changed', () => {
  const program = `public class Main {
  public static void main(String[] args) {
    Turtle a = new Turtle();
    for (Turtle t : new Turtle[] { a, new Turtle(2, 2) }) {
    }
  }
}`;
  expect(traceProgram('java', program, program).traceItems.map(({ line }) => line)).toEqual([0, 3, 4]);
});

test('a for-each loop keeps the turtles of an array that no variable holds', () => {
  const program = `public class Main {
  public static void main(String[] args) {
    for (Turtle t : new Turtle[] { new Turtle(0, 0), new Turtle(2, 2) }) {
      t.前に進む();
    }
  }
}`;
  expect(traceProgram('java', program, program).traceItems.map(({ turtles }) => turtles.length)).toEqual([0, 2, 2, 2]);
});

test('a priority queue iterator releases the turtle of an element it removed', () => {
  const program = `import java.util.*;
public class Main {
  public static void main(String[] args) {
    PriorityQueue<Box> q = new PriorityQueue<>((a, b) -> a.n - b.n);
    for (int n : new int[] { 0, 4, 1, 5, 6, 2, 3 }) q.add(new Box(n));
    Iterator<Box> i = q.iterator();
    while (i.hasNext()) { Box b = i.next(); if (b.n == 6 || b.n == 3) i.remove(); }
    int size = q.size();
  }
}
class Box { int n; Turtle t; Box(int n) { this.n = n; if (n == 3) t = new Turtle(); } }`;
  expect(traceProgram('java', program, program).traceItems.at(-1)?.turtles).toEqual([]);
});

test('a call records its step when a return expression updates a variable after the last step', () => {
  const program = `public class Main {
  static int count = 0;
  public static void main(String[] args) {
    bump();
  }
  static int bump() {
    int seen = count;
    return count += 2;
  }
}`;
  const trace = traceProgram('java', program, program);
  expect(trace.traceItems.map(({ line, vars }) => ({ line, count: vars['Main.count'] }))).toEqual([
    { line: 0, count: undefined },
    { line: 7, count: 0 },
    { line: 4, count: 2 },
  ]);
});

test('an atomic annotation outside a method declaration is rejected', () => {
  const program = `public class Main {
  public static void main(String[] args) {
    int i = 0; // atomic
  }
}`;
  expect(() => traceProgram('java', program, program)).toThrow('// atomic は');
});

test('a statement with several parts records one step after the whole statement', () => {
  const program = `public class Main {
  static int a = 1, b = a + 1;
  public static void main(String[] args) {
    int x = 3, y = 4;
    for (x = 0, y = 5; x < 1; x++, y--) {
    }
  }
}`;
  const trace = traceProgram('java', program, program);
  expect(trace.traceItems.map(({ line, vars }) => ({ line, vars }))).toEqual([
    { line: 0, vars: {} },
    { line: 2, vars: { 'Main.a': 1, 'Main.b': 2 } },
    { line: 4, vars: { x: 3, y: 4, 'Main.a': 1, 'Main.b': 2 } },
    { line: 5, vars: { x: 0, y: 5, 'Main.a': 1, 'Main.b': 2 } },
    { line: 5, vars: { x: 1, y: 4, 'Main.a': 1, 'Main.b': 2 } },
  ]);
});

test('a field declaration that only creates objects leaves its step to constructors that record one', () => {
  const program = `public class Main {
  Box first = new Box(true), second = new Box(false);
  public static void main(String[] args) {
    Main m = new Main();
  }
}
class Box {
  int n;
  Box(boolean set) {
    if (set) n = 1;
  }
}`;
  expect(traceProgram('java', program, program).traceItems.map(({ line }) => line)).toEqual([0, 10]);
});

test('a for statement records no step for an absent init or update', () => {
  const program = `public class Main {
  public static void main(String[] args) {
    int i = 0;
    for (; i < 1; i++) {
    }
    for (int j = 0; j < 1;) {
      j++;
    }
  }
}`;
  const trace = traceProgram('java', program, program);
  expect(trace.traceItems.map(({ line, vars }) => ({ line, vars }))).toEqual([
    { line: 0, vars: {} },
    { line: 3, vars: { i: 0 } },
    { line: 4, vars: { i: 1 } },
    { line: 6, vars: { i: 1, j: 0 } },
    { line: 7, vars: { i: 1, j: 1 } },
  ]);
});

test('a trace shows nested sublists whose list changed without running their checks', () => {
  const program = `import java.util.*;
class Main {
  public static void main(String[] args) {
    List<Integer> a = new ArrayList<>(List.of(1, 2, 3));
    List<Integer> b = a.subList(0, 3).subList(1, 2).subList(0, 1);
    a.add(4);
    System.out.println("ok");
  }
}`;
  const result = traceProgram('java', program, program);
  expect(result.stdout).toBe('ok\n');
  expect(result.uncaughtException).toBeUndefined();
  expect(result.traceItems.at(-1)?.referenceVars?.b).toEqual({
    kind: 'array',
    entries: [['0', { kind: 'value', value: 2 }]],
  });
});

test('long values beyond 2^53 stay exact bigints across trace variables, references, and grading', () => {
  const program = `import java.util.*;
class Box {
  long value;
  Box(long value) { this.value = value; }
}
class Main {
  static long total = 1_000_000_007L * 1_000_000_007L;
  public static void main(String[] args) {
    long sq = 1_000_000_007L * 1_000_000_007L;
    long big = 9007199254740992L;
    big++;
    long maxSafe = 9007199254740991L;
    long minSafe = -9007199254740991L;
    long minUnsafe = -9007199254740992L;
    long maxLong = Long.MAX_VALUE;
    long minLong = Long.MIN_VALUE;
    Long boxed = big;
    long[] arr = { big, maxSafe };
    Box box = new Box(sq);
    Map<Long, Long> map = new LinkedHashMap<>();
    map.put(big, sq);
  }
}`;
  const result = traceProgram('java', program, program);
  expect(result.finalVars).toEqual({
    sq: 1_000_000_014_000_000_049n,
    big: 9_007_199_254_740_993n,
    maxSafe: 9_007_199_254_740_991,
    minSafe: -9_007_199_254_740_991,
    minUnsafe: -9_007_199_254_740_992n,
    maxLong: 9_223_372_036_854_775_807n,
    minLong: -9_223_372_036_854_775_808n,
    boxed: 9_007_199_254_740_993n,
    arr: [9_007_199_254_740_993n, 9_007_199_254_740_991],
  });
  const last = result.traceItems.at(-1) as TraceItem;
  expect(result.traceItems.map(({ vars }) => vars.big)).toContain(9_007_199_254_740_992n);
  expect(last.vars['Main.total']).toBe(1_000_000_014_000_000_049n);
  expect(last.referenceVars).toEqual({
    arr: {
      kind: 'array',
      entries: [
        ['0', { kind: 'value', value: 9_007_199_254_740_993n }],
        ['1', { kind: 'value', value: 9_007_199_254_740_991 }],
      ],
    },
    box: {
      kind: 'object',
      entries: [['value', { kind: 'value', value: 1_000_000_014_000_000_049n }]],
    },
    map: {
      kind: 'object',
      entries: [['9007199254740993', { kind: 'value', value: 1_000_000_014_000_000_049n }]],
    },
  });

  const answerBoard = parseBoard(result.finalBoard);
  expect(
    gradeRegularAnswers({
      expectedBoard: result.finalBoard,
      expectedTurtles: result.finalTurtles,
      expectedVariables: result.finalVars,
      answerBoard,
      answerTurtles: result.finalTurtles,
      answerVariables: {
        sq: '1000000014000000049',
        big: '9007199254740993',
        minLong: 'ー9223372036854775808',
      },
      initialVariables: {},
      programmingLanguageId: 'java',
    })
  ).toEqual({ status: 'correct', incorrectLocations: [], hintText: '' });
  expect(
    gradeRegularAnswers({
      expectedBoard: result.finalBoard,
      expectedTurtles: result.finalTurtles,
      expectedVariables: result.finalVars,
      answerBoard,
      answerTurtles: result.finalTurtles,
      answerVariables: { sq: '1000000014000000000', big: '9007199254740992' },
      initialVariables: {},
      programmingLanguageId: 'java',
    })
  ).toMatchObject({ status: 'incorrect', incorrectLocations: ['変数sq', '変数big'] });
});

test('a subclass hiding an inherited field shows only one entry for the visible field', () => {
  const program = `class Base { int n = 1; }
class Child extends Base { int n = 2; }
class Main {
  public static void main(String[] args) {
    Child child = new Child();
    System.out.println(child.n);
  }
}`;
  const result = traceProgram('java', program, program);
  expect(result.stdout).toBe('2\n');
  expect(result.traceItems.at(-1)?.referenceVars.child).toEqual({
    kind: 'object',
    entries: [['n', { kind: 'value', value: 2 }]],
  });
});

test('navigable map and set views trace their live in-range entries in view order without running user comparators', () => {
  const program = `import java.util.*;
class Main {
  static int cmpCount = 0;
  public static void main(String[] args) {
    TreeMap<Integer, String> m = new TreeMap<>();
    m.put(1, "a"); m.put(2, "b"); m.put(3, "c"); m.put(4, "d");
    NavigableMap<Integer, String> sub = m.subMap(2, true, 4, false);
    NavigableMap<Integer, String> desc = sub.descendingMap();
    NavigableSet<Integer> keys = desc.navigableKeySet();
    TreeSet<Integer> s = new TreeSet<>(List.of(10, 20, 30));
    NavigableSet<Integer> sDesc = s.headSet(30, false).descendingSet();
    m.put(2, "B");
    TreeMap<Integer, String> rm = new TreeMap<>(Comparator.reverseOrder());
    rm.put(1, "a"); rm.put(2, "b"); rm.put(3, "c"); rm.put(4, "d");
    SortedMap<Integer, String> rHead = rm.headMap(2);
    rm.put(5, "e");
    TreeSet<Integer> counted = new TreeSet<>((a, b) -> { cmpCount++; return a - b; });
    counted.add(1); counted.add(2); counted.add(3);
    SortedSet<Integer> countedHead = counted.headSet(3);
    counted.add(4);
    List<SortedSet<Integer>> viewList = new ArrayList<>();
    viewList.add(countedHead);
    TreeMap<Integer, String> cm = new TreeMap<>((a, b) -> a - b);
    cm.put(1, "a"); cm.put(2, "b"); cm.put(3, "c");
    Set<Integer> cmKeys = cm.headMap(3, false).keySet();
    NavigableSet<Integer> cmDescKeys = cm.headMap(3, false).descendingKeySet();
    for (int k : cmKeys) {}
    for (int k : cmDescKeys) {}
    int x = 0;
    x++;
    System.out.println(desc + " " + sDesc + " " + cmpCount);
  }
}`;
  const result = traceProgram('java', program, program);
  expect(result.stdout).toBe('{3=c, 2=B} [20, 10] 6\n');
  expect(result.uncaughtException).toBeUndefined();
  const refs = result.traceItems.at(-1)?.referenceVars;
  expect(refs?.sub).toEqual({
    kind: 'object',
    entries: [
      ['2', { kind: 'value', value: 'B' }],
      ['3', { kind: 'value', value: 'c' }],
    ],
  });
  expect(refs?.desc).toEqual({
    kind: 'object',
    entries: [
      ['3', { kind: 'value', value: 'c' }],
      ['2', { kind: 'value', value: 'B' }],
    ],
  });
  expect(refs?.keys).toEqual({
    kind: 'array',
    entries: [
      ['0', { kind: 'value', value: 3 }],
      ['1', { kind: 'value', value: 2 }],
    ],
  });
  expect(refs?.sDesc).toEqual({
    kind: 'array',
    entries: [
      ['0', { kind: 'value', value: 20 }],
      ['1', { kind: 'value', value: 10 }],
    ],
  });
  expect(refs?.rHead).toEqual({
    kind: 'object',
    entries: [
      ['5', { kind: 'value', value: 'e' }],
      ['4', { kind: 'value', value: 'd' }],
      ['3', { kind: 'value', value: 'c' }],
    ],
  });
  expect(refs?.countedHead).toEqual({ kind: 'value', value: '[TreeSet]', verbatim: true });
  expect(refs?.viewList).toEqual({
    kind: 'array',
    entries: [['0', { kind: 'value', value: '[TreeSet]', verbatim: true }]],
  });
  expect(refs?.cmKeys).toEqual({
    kind: 'array',
    entries: [
      ['0', { kind: 'value', value: 1 }],
      ['1', { kind: 'value', value: 2 }],
    ],
  });
  expect(refs?.cmDescKeys).toEqual({
    kind: 'array',
    entries: [
      ['0', { kind: 'value', value: 2 }],
      ['1', { kind: 'value', value: 1 }],
    ],
  });
});
