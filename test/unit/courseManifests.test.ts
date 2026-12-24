import { afterEach, expect, test, vi } from 'vitest';

import { type CourseManifest, defineCourse, defineLecture, mainItemsFor } from '../../src/problems/courses/manifest';
import type * as ProblemData from '../../src/problems/problemData';

const problems = {
  'first-step': {
    title: 'Step',
    program:
      'class Main { public static void main(String[] args) { Turtle t = new Turtle(2 + 1, 0); if (true && false) t.forward(); } }',
    generation: {
      fillInBlank: [{ selector: 'arithmeticOperator' }],
      bugFix: [{ selector: 'logicalOperator' }],
    },
  },
} as const;
const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const lines = defineLecture({
  id: 'lines',
  title: 'Lines',
  problems,
  main: [regular('first-step'), fillInBlank('first-step')],
  challenge: { fillInBlank: ['first-step'], bugFix: ['first-step'] },
});
const course = defineCourse({
  id: 'fixture',
  language: 'java',
  title: 'Drawing',
  problemIdPrefix: 'drawing-',
  mainDefaults: { title: 'withFormat', seed: 'exerciseId' },
  linkAvailability: 'always',
  regularChallengeResume: 'currentList',
  lectures: [lines],
});

afterEach(() => {
  vi.doUnmock('../../src/problems/courses/registeredCourses');
  vi.resetModules();
});

test('published links retain their source and seed after reordering and adding a fixed-seed repeat', async () => {
  const catalog = await loadCourse(course);
  const [original] = catalog.courseIdToLectureIndexToProblemIds.fixture;
  const entries = original.map((id) => catalog.getMainEntry('fixture', 'lines', id));
  expect(entries[0]).toMatchObject({ sourceId: 'drawing-first-step', seed: 'drawing-first-step-regular' });
  const changed = await loadCourse({
    ...course,
    lectures: [
      {
        ...lines,
        main: [lines.main[1], lines.main[0], fillInBlank('first-step', { id: 'extra-review', seed: 'chosen' })],
      },
    ],
  });
  const [ids] = changed.courseIdToLectureIndexToProblemIds.fixture;
  expect(ids).toEqual([original[1], original[0], 'extra-review']);
  expect(changed.getMainEntry('fixture', 'lines', ids[1])).toEqual(entries[0]);
  expect(changed.getMainEntry('fixture', 'lines', ids[0])).toEqual(entries[1]);
  expect(changed.getMainEntry('fixture', 'lines', ids[2])).toMatchObject({
    sourceId: 'drawing-first-step',
    seed: 'chosen',
  });
  expect(changed.getMainEntry('test', 'lines', ids[0])).toBeUndefined();
  expect(changed.getMainEntry('fixture', 'lines', ids[0])?.program).toBe(problems['first-step'].program);
});

test('only a regular item can publish its own source ID', async () => {
  const id = 'drawing-first-step';
  const catalog = await loadCourse({ ...course, lectures: [{ ...lines, main: [regular('first-step', { id })] }] });
  expect(catalog.getMainEntry('fixture', 'lines', id)?.program).toBe(problems['first-step'].program);
  await expect(
    loadCourse({ ...course, lectures: [{ ...lines, main: [fillInBlank('first-step', { id })] }] })
  ).rejects.toThrow(id);
});

test('registration rejects ambiguous course, lecture, source and main identities', async () => {
  await expect(
    loadCourse({ ...course, lectures: [{ ...lines, main: [bugFix('first-step', { id: 'reviewRepair#1' })] }] })
  ).rejects.toThrow('reviewRepair#1');
  await expect(loadCourse({ ...course, problemIdPrefix: 'section/' })).rejects.toThrow('section/first-step-regular');
  const other = { ...lines, problems: { another: problems['first-step'] }, main: [], challenge: {} };
  await expect(loadCourse(course, { ...course, lectures: [] })).rejects.toThrow('fixture');
  await expect(loadCourse({ ...course, lectures: [lines, other] })).rejects.toThrow('lines');
  await expect(loadCourse({ ...course, lectures: [lines, { ...lines, id: 'more' }] })).rejects.toThrow(
    'drawing-first-step'
  );
  await expect(
    loadCourse({ ...course, lectures: [{ ...lines, main: [...lines.main, lines.main[0]] }] })
  ).rejects.toThrow('drawing-first-step-regular');
  await expect(
    loadCourse({
      ...course,
      lectures: [
        { ...lines, main: [regular('first-step', { id: 'drawing-another' })] },
        { ...other, id: 'more' },
      ],
    })
  ).rejects.toThrow('drawing-another');
});

test('a key must resolve in its own lecture', async () => {
  for (const invalid of [{ main: [regular('first-step')] }, { challenge: { bugFix: ['first-step'] } }]) {
    await expect(
      loadCourse({ ...course, lectures: [lines, { id: 'more', problems: {}, main: [], ...invalid }] })
    ).rejects.toThrow('first-step');
  }
});

test.each([
  { main: [regular('first-step', { id: 'alias' })], challenge: {}, practice: { regular: ['first-step'] } },
  { main: [], challenge: { bugFix: ['first-step'] }, practice: { regular: ['first-step'] } },
  { main: [regular('first-step', { id: 'alias' })], challenge: {}, practice: { fillInBlank: ['first-step'] } },
  { main: [], challenge: { fillInBlank: ['first-step'] }, practice: { bugFix: ['first-step'] } },
])('practice sources cannot also supply graded work or challenges', async (publication) => {
  await expect(loadCourse({ ...course, lectures: [{ ...lines, ...publication }] })).rejects.toThrow(
    'Reserved practice source'
  );
});

test('a dedicated practice source can publish tracing, blank and repair practice together', async () => {
  const catalog = await loadCourse({
    ...course,
    lectures: [
      {
        ...lines,
        main: [],
        challenge: {},
        practice: { regular: ['first-step'], fillInBlank: ['first-step'], bugFix: ['first-step'] },
      },
    ],
  });
  const lecture = catalog.getLecture('fixture', 'lines')!;
  expect(lecture.practice).toEqual({
    regular: ['drawing-first-step'],
    fillInBlank: ['drawing-first-step'],
    bugFix: ['drawing-first-step'],
  });
});

test.each(['int x = @[1]@;', '  '])('catalog sources require complete programs (%s)', async (program) => {
  await expect(
    loadCourse({
      ...course,
      lectures: [
        {
          ...lines,

          challenge: {},
          main: [bugFix('first-step')],
          problems: { 'first-step': { ...problems['first-step'], title: 'Incomplete', program } },
        },
      ],
    })
  ).rejects.toThrow('first-step');
});

test('main and optional exercises use the same source policy for each format', async () => {
  const catalog = await loadCourse({
    ...course,
    lectures: [{ ...lines, main: [fillInBlank('first-step'), bugFix('first-step')] }],
  });
  const { instantiateGeneratedChallenge, instantiateMainExercise } =
    await import('../../src/problems/generation/instantiate');
  const lecture = catalog.getLecture('fixture', 'lines')!;
  for (const id of lecture.main) {
    const entry = catalog.getMainEntry('fixture', 'lines', id)!;
    const { language, program, format, selectors } = entry;
    if (format === 'regular') throw new Error('Expected a generated assignment');
    const seed = 'same-source';
    const main = await instantiateMainExercise({
      kind: 'main',
      language,
      programTemplate: program,
      format,
      selectors,
      seed,
    });
    const [sourceId] = lecture.challenge[format];
    const extra = await instantiateGeneratedChallenge(sourceId, seed, format);
    const expected = format === 'fillInBlank' ? program.replace('+', '【1】') : program.replace('&&', '||');
    expect(main?.displayProgram).toBe(expected);
    expect(extra?.displayProgram).toBe(expected);
  }
});

test.each(['main', 'practice', 'challenge'] as const)('%s rejects an incomplete generation policy', async (mode) => {
  const selected = {
    ...lines,
    main: mode === 'main' ? [bugFix('first-step')] : [],
    practice: mode === 'practice' ? { bugFix: ['first-step'] } : {},
    challenge: mode === 'challenge' ? { bugFix: ['first-step'] } : {},
  };
  for (const generation of [undefined, { fillInBlank: [{ selector: 'call' }] }, { bugFix: [] }] as const) {
    const problem = { ...problems['first-step'], generation };
    const lecture = { ...selected, problems: { 'first-step': problem } };
    // @ts-expect-error -- A malformed catalog can supply an empty rule list at runtime.
    await expect(loadCourse({ ...course, lectures: [lecture] })).rejects.toThrow(/fixture.*lines.*first-step.*bugFix/);
  }
});

test.each(['variableDeclaration', 'declarationKeyword'] as const)(
  'a Java source cannot silently drop an unsupported %s context',
  async (selector) => {
    const problem = {
      ...problems['first-step'],
      generation: {
        ...problems['first-step'].generation,
        bugFix: [{ selector, context: 'reassignedVariable' }],
      },
    } as const;
    await expect(
      loadCourse({
        ...course,
        // @ts-expect-error -- A malformed catalog can pair a context with an unsupported selector.
        lectures: [{ ...lines, problems: { 'first-step': problem } }],
      })
    ).rejects.toThrow(/reassignedVariable/);
  }
);

test.each([
  { language: 'java', rule: { selector: 'call', context: 'argumentList' } },
  { language: 'javascript', rule: { selector: 'call', context: 'super' } },
  { language: 'java', rule: { selector: 'member', context: 'super' } },
] as const)('rejects unsupported $language rules in the catalog: $rule', async ({ language, rule }) => {
  const original = problems['first-step'];
  const problem = { ...original, generation: { ...original.generation, bugFix: [rule] } } as const;
  await expect(
    loadCourse({
      ...course,
      language,
      // @ts-expect-error -- This includes a deliberately mismatched selector and context.
      lectures: [{ ...lines, problems: { 'first-step': problem } }],
    })
  ).rejects.toThrow(/Unsupported rule/);
});

async function loadCourse(...courses: CourseManifest[]): Promise<typeof ProblemData> {
  vi.resetModules();
  vi.doMock('../../src/problems/courses/registeredCourses', () => ({ bindCourses: () => courses }));
  return await import('../../src/problems/problemData');
}
