import { afterEach, expect, test, vi } from 'vitest';

import { type CourseManifest, defineCourse, defineLecture, mainItemsFor } from '../../src/problems/courses/manifest';
import type * as ProblemData from '../../src/problems/problemData';

const problems = {
  'first-step': {
    title: 'Step',
    program: 'class Main { public static void main(String[] args) { new Turtle().前に進む(); } }',
  },
};
const { regular, fillInBlank } = mainItemsFor(problems);
const lines = defineLecture({
  id: 'lines',
  title: 'Lines',
  problems,
  selectors: ['call'],
  main: [regular('first-step'), fillInBlank('first-step')],
  challenge: { bugFix: ['first-step'] },
  practice: { regular: ['first-step'], fillInBlank: ['first-step'] },
});
const course = defineCourse({
  id: 'fixture',
  language: 'java',
  title: 'Drawing',
  problemIdPrefix: 'drawing-',
  mainDefaults: { title: 'withFormat', seed: 'exerciseId' },
  linkAvailability: 'always',
  challengeAccess: 'currentList',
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
  expect(changed.getProblemProgram(ids[0])).toBe(problems['first-step'].program);
  const { availableFormats } =
    await import('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/exerciseFormats');
  expect(availableFormats('fixture', 'lines', 'challenge')).toEqual(['bugFix']);
  expect(availableFormats('fixture', 'lines', 'practice')).toEqual(['regular', 'fillInBlank']);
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
  const other = { ...lines, problems: { another: problems['first-step'] }, main: [], practice: {}, challenge: {} };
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

test('a key must resolve in its own lecture and regular practice must be traceable', async () => {
  for (const invalid of [{ main: [regular('first-step')] }, { challenge: { bugFix: ['first-step'] } }]) {
    await expect(
      loadCourse({ ...course, lectures: [lines, { id: 'more', problems: {}, main: [], selectors: [], ...invalid }] })
    ).rejects.toThrow('first-step');
  }
  await expect(
    loadCourse({
      ...course,
      lectures: [{ ...lines, problems: { 'first-step': { title: 'Incomplete', program: 'int x = @[1]@;' } } }],
    })
  ).rejects.toThrow('first-step');
});

async function loadCourse(...courses: CourseManifest[]): Promise<typeof ProblemData> {
  vi.resetModules();
  vi.doMock('../../src/problems/courses/registeredCourses', () => ({ bindCourses: () => courses }));
  return await import('../../src/problems/problemData');
}
