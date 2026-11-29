import { afterEach, expect, test, vi } from 'vitest';

import type { CourseManifest } from '../../src/problems/courses/manifest';
import type * as Registry from '../../src/problems/courses/registeredCourses';
import type * as ProblemData from '../../src/problems/problemData';

const course: CourseManifest = {
  id: 'fixture',
  language: 'java',
  title: 'Drawing',
  lectures: [
    {
      id: 'lines',
      title: 'Lines',
      sources: {
        step: {
          title: 'Step',
          program: 'class Main { public static void main(String[] args) { new Turtle().前に進む(); } }',
        },
      },
      selectors: ['call'],
      main: [
        { sourceId: 'step', format: 'regular' },
        { sourceId: 'step', format: 'fillInBlank' },
      ],
      banks: { challenge: { bugFix: ['step'] }, practice: { regular: ['step'], fillInBlank: ['step'] } },
    },
  ],
};

afterEach(() => {
  vi.doUnmock('../../src/problems/courses/registeredCourses');
  vi.resetModules();
});

test('published entry links keep their source and seed across reordering and an explicit repeat', async () => {
  const catalog = await loadCourse(course);
  const [original] = catalog.courseIdToLectureIndexToProblemIds.fixture;
  const entries = original.map((id) => catalog.getMainEntry('fixture', 'lines', id));
  const lecture = course.lectures[0];
  const changed = await loadCourse({
    ...course,
    lectures: [
      {
        ...lecture,
        main: [{ ...lecture.main[1], seed: 'chosen' }, lecture.main[0], { ...lecture.main[1], id: 'extra' }],
      },
    ],
  });
  const [ids] = changed.courseIdToLectureIndexToProblemIds.fixture;
  expect(ids).toEqual([original[1], original[0], 'fixture-extra']);
  expect(changed.getMainEntry('fixture', 'lines', ids[1])).toEqual(entries[0]);
  expect(changed.getMainEntry('fixture', 'lines', ids[0])).toEqual({ ...entries[1], seed: 'chosen' });
  expect(changed.getMainEntry('fixture', 'lines', ids[2])).toMatchObject({ sourceId: 'fixture-step', seed: ids[2] });
  expect(changed.getMainEntry('test', 'lines', ids[0])).toBeUndefined();
  expect(changed.getProblemProgram(ids[0])).toBe(lecture.sources.step.program);
  const { availableFormats } =
    await import('../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/exerciseFormats');
  expect(availableFormats('fixture', 'lines', 'challenge')).toEqual(['bugFix']);
  expect(availableFormats('fixture', 'lines', 'practice')).toEqual(['regular', 'fillInBlank']);
});

test('rejects duplicate entry identities before they become ambiguous links', async () => {
  const lecture = course.lectures[0];
  await expect(
    loadCourse({ ...course, lectures: [{ ...lecture, main: [...lecture.main, lecture.main[0]] }] })
  ).rejects.toThrow('fixture-step-regular');
});

test('a manifest cannot replace an existing university course', async () => {
  await expect(loadCourse({ ...course, id: 'tuBeginner1' })).rejects.toThrow('Duplicate course ID: tuBeginner1');
});

async function loadCourse(manifest: CourseManifest): Promise<typeof ProblemData> {
  vi.resetModules();
  vi.doMock('../../src/problems/courses/registeredCourses', async (original) => ({
    ...(await original<typeof Registry>()),
    courseManifests: [manifest],
  }));
  return await import('../../src/problems/problemData');
}
