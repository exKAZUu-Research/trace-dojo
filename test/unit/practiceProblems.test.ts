import { expect, test } from 'vitest';

import { TURTLE_GRAPHICS_BOARD_COLUMNS, TURTLE_GRAPHICS_BOARD_ROWS } from '../../src/constants';
import { getExerciseCandidates } from '../../src/problems/courses/exerciseCandidates';
import { practiceIds } from '../../src/problems/courses/mainEntries';
import { courseIdToLectureIds, getCourseLanguage, getLecture } from '../../src/problems/problemData';
import { instantiateProblem as instantiatePracticeProblem } from '../helpers/nodeProblems';

for (const [courseId, lectureIds] of Object.entries(courseIdToLectureIds)) {
  if (getCourseLanguage(courseId) !== 'java') continue;
  test.each(lectureIds.filter((id) => id !== undefined))(
    `${courseId} / %s offers nine distinct, deterministic, independently executable practice choices`,
    async (lectureId) => {
      const ids = getExerciseCandidates(courseId, lectureId, 'practice', 'regular');
      expect(new Set(ids).size).toBe(ids.length);
      for (const seed of ['practice-regression-alpha', 'practice-regression-omega']) {
        const sources = new Set<string>();
        for (const id of ids) {
          const problem = await instantiatePracticeProblem(id, seed);
          sources.add(problem.displayProgram);
          expect(await instantiatePracticeProblem(id, seed)).toEqual(problem);
          expect(problem.displayProgram).toContain('public static void main');
          expect(problem.displayProgram).not.toMatch(/<\d+-\d+>|【|\/\/\s*step/);
          expect(problem.blankAnswers).toEqual([]);
          expect(problem.traceItems.length).toBeGreaterThan(1);
          expect(problem.traceItems.length).toBeLessThanOrEqual(30);
          const lines = problem.displayProgram.split('\n');
          for (const item of problem.traceItems) {
            for (const line of [...(item.line === 0 ? [] : [item.line]), ...item.callLines]) {
              expect(lines[line - 1]?.trim(), `${id}: line ${line}`).toBeTruthy();
            }
            const rows = item.board.split('\n');
            expect(rows).toHaveLength(TURTLE_GRAPHICS_BOARD_ROWS);
            for (const row of rows) expect(row).toHaveLength(TURTLE_GRAPHICS_BOARD_COLUMNS);
            for (const turtle of item.turtles) {
              expect(Number.isFinite(turtle.x) && Number.isFinite(turtle.y)).toBe(true);
              expect(turtle.x).toBeGreaterThanOrEqual(0);
              expect(turtle.x).toBeLessThan(TURTLE_GRAPHICS_BOARD_COLUMNS);
              expect(turtle.y).toBeGreaterThanOrEqual(0);
              expect(turtle.y).toBeLessThan(TURTLE_GRAPHICS_BOARD_ROWS);
            }
          }
        }
        expect(sources.size, seed).toBe(9);
      }
      expect(ids).toHaveLength(9);
    }
  );
}

test('all authored templates remain reachable through configured lecture pools', () => {
  const reachable = new Set(
    Object.entries(courseIdToLectureIds).flatMap(([courseId, lectures]) =>
      lectures.flatMap((lectureId) =>
        lectureId ? Object.values(getLecture(courseId, lectureId)!.practice).flat() : []
      )
    )
  );
  for (const id of practiceIds) expect(reachable.has(id), id).toBe(true);
});

test('practice lookup rejects prototype IDs', () => {
  expect(getExerciseCandidates('toString', 'test', 'practice', 'regular')).toEqual([]);
  expect(getExerciseCandidates('test', 'toString', 'practice', 'regular')).toEqual([]);
});

test('helper locals, parameters, and the turtle only they reach end with their call', async () => {
  const local = await instantiatePracticeProblem('practiceEasyV1Beginner1L7LocalHelperV2', 'local-scope');
  expect(local.finalTurtles).toEqual([]);
  expect(
    local.traceItems.some(
      (item) =>
        item.callLines.length === 1 &&
        item.referenceVars.t !== undefined &&
        item.turtles.some((turtle) => turtle.x === 2 && turtle.y === 1 && turtle.dir === 'E')
    )
  ).toBe(true);
  const parameter = await instantiatePracticeProblem(
    'practiceEasyV1Beginner1L7CoordinateParameterV3',
    'parameter-scope'
  );
  expect(parameter.traceItems.some((item) => item.callLines.length === 1 && item.vars.x === 3)).toBe(true);
  expect(parameter.finalVars).not.toHaveProperty('x');
  expect(parameter.finalTurtles).toEqual([]);
});

test('a returned expression becomes the caller variable without leaking the parameter', async () => {
  const problem = await instantiatePracticeProblem('practiceEasyV1Beginner1L7SimpleReturnV2', 'return-scope');
  expect(problem.finalVars).toEqual({ result: 3 });
  expect(problem.finalTurtles).toEqual([{ x: 2, y: 2, dir: 'N', color: '#' }]);
});

test('an indexed replacement is visible in the subsequent scalar read', async () => {
  const problem = await instantiatePracticeProblem('practiceEasyV1Beginner1L8ReplaceCellV3', 'array-read');
  expect(problem.finalVars).toEqual({ values: [0, 3, 0], selected: 3 });
});

test('reassigning an alias moves only its current target and preserves the other turtle', async () => {
  const problem = await instantiatePracticeProblem('practiceEasyV1Beginner2L1ReferenceTargetV2', 'alias-target');
  expect(problem.finalTurtles).toEqual([
    { x: 2, y: 1, dir: 'N', color: '#' },
    { x: 2, y: 2, dir: 'N', color: '#' },
  ]);
  const references = problem.traceItems.at(-1)?.referenceVars;
  expect(references?.b).toBeDefined();
  expect(references?.active).toEqual(references?.b);
  expect(references?.active).not.toEqual(references?.a);
});

test('an integer argument selects the overload and a parent reference dispatches to the child override', async () => {
  const problem = await instantiatePracticeProblem('practiceEasyV1Beginner2L6OverloadDispatchV2', 'dispatch');
  expect(problem.finalVars).toMatchObject({ x: 3 });
  expect(problem.finalVars).not.toHaveProperty('value');
  expect(problem.finalTurtles).toEqual([{ x: 3, y: 0, dir: 'N', color: '#' }]);
});

test('an exception skips forward movement and executes the matching handler turn', async () => {
  const problem = await instantiatePracticeProblem('practiceEasyV1Beginner2L7ExceptionSkipV2', 'exception');
  expect(problem.finalTurtles).toEqual([{ x: 2, y: 1, dir: 'E', color: '#' }]);
  expect(problem.traceItems.every((item) => item.turtles.every((turtle) => turtle.y === 1))).toBe(true);
});

test('a two-dimensional update reaches the indexed constructor argument', async () => {
  const problem = await instantiatePracticeProblem('practiceEasyV1Beginner2L8CellUpdateV3', 'nested-array');
  expect(problem.finalVars).toEqual({
    values: [
      [0, 3],
      [0, 0],
    ],
    x: 3,
  });
  expect(problem.traceItems.at(-1)?.referenceVars.values).toMatchObject({
    kind: 'array',
    entries: [
      [
        '0',
        {
          kind: 'array',
          entries: [
            ['0', { kind: 'value', value: 0 }],
            ['1', { kind: 'value', value: 3 }],
          ],
        },
      ],
      [
        '1',
        {
          kind: 'array',
          entries: [
            ['0', { kind: 'value', value: 0 }],
            ['1', { kind: 'value', value: 0 }],
          ],
        },
      ],
    ],
  });
  expect(problem.finalTurtles).toEqual([{ x: 3, y: 0, dir: 'N', color: '#' }]);
});

test.each([1, 2, 3])(
  'direct expression variant %i reads the unchanged scalar at the expression step',
  async (initial) => {
    const problem = await instantiatePracticeProblem(
      `practiceEasyV1Beginner1L2ReadExpressionV${initial}`,
      'expression'
    );
    const scalarSteps = problem.traceItems.filter((item) => item.vars.value !== undefined);
    expect(scalarSteps.length).toBeGreaterThan(0);
    expect(scalarSteps.every((item) => item.vars.value === initial)).toBe(true);
    expect(scalarSteps.some((item) => item.vars.next === undefined)).toBe(true);
    expect(problem.finalVars).toEqual({ value: initial, next: initial + 1 });
    expect(problem.finalTurtles).toEqual([{ x: initial, y: 1, dir: 'N', color: '#' }]);
    const lines = problem.displayProgram.split('\n');
    const expressionStep = problem.traceItems.find((item) => {
      return lines[item.line - 1]?.includes('int next = value + 1;');
    });
    expect(expressionStep?.vars.value).toBe(initial);
    expect(problem.displayProgram).not.toContain('value++');
  }
);
