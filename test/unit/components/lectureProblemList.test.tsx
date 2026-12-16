// @vitest-environment jsdom

import { ChakraProvider } from '@chakra-ui/react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import { Lecture } from '../../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/pageOnClient';
import { AuthContextProvider } from '../../../src/contexts/AuthContext';
import { courseIdToLectureIds } from '../../../src/problems/problemData';

const route = vi.hoisted(() => ({ courseId: '', lectureId: '' }));
vi.mock('next/navigation', () => ({ useParams: () => route, useRouter: () => ({}) }));
vi.mock(import('../../../src/problems/courses/registeredCourses'), async (original) => {
  const { bindCourses } = await original();
  const { mainItemsFor } = await import('../../../src/problems/courses/manifest');
  const { review } = await import('../../../src/problems/catalog/java/test/01-review/manifest');
  const { regular, fillInBlank, bugFix } = mainItemsFor(review.problems);
  return {
    bindCourses: (config) =>
      bindCourses(config).map((course) =>
        course.id === 'test'
          ? {
              ...course,
              mainDefaults: { ...course.mainDefaults, title: 'withFormat' as const },
              lectures: [
                {
                  ...review,
                  id: 'movement',
                  main: [regular('test1'), fillInBlank('test1'), bugFix('test1'), regular('test2')],
                },
              ],
            }
          : course
      ),
  };
});

test('identifies repeated source titles by format and uses the same icons in challenge choices', async () => {
  const user = userEvent.setup();
  renderLecture('test', 'movement');

  const links = within(screen.getByRole('table')).getAllByRole('link');
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    'movement/problems/test1-regular',
    'movement/problems/test1-fillInBlank',
    'movement/problems/test1-bugFix',
    'movement/problems/test2-regular',
  ]);
  const expectedNames = [
    '通常 ステップ実行のテスト用問題(1)',
    '穴埋め ステップ実行のテスト用問題(1)',
    'バグ修正 ステップ実行のテスト用問題(1)',
    '通常 ステップ実行のテスト用問題(2)',
  ];
  for (const [index, link] of links.entries()) {
    expect(link).toHaveAccessibleName(expectedNames[index]);
    expect(link).not.toHaveTextContent(' · ');
    expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  }

  const rowGlyphs = links.slice(0, 3).map(glyph);
  expect(new Set(rowGlyphs).size).toBe(3);
  await user.click(screen.getByRole('button', { name: 'チャレンジモード（任意）' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'チャレンジ形式を選択' }));
  const choices = [/通常問題/, /穴埋め問題/, /バグ修正/].map((name) => dialog.getByRole('button', { name }));
  expect(choices.map(glyph)).toEqual(rowGlyphs);
});

test('keeps the university lecture list’s original problem links', () => {
  const lectureId = courseIdToLectureIds.tuBeginner1[0]!;
  renderLecture('tuBeginner1', lectureId);
  const first = within(screen.getByRole('table')).getByRole('link', { name: '通常 線を描こう(1)' });
  expect(first).toHaveAttribute('href', lectureId + '/problems/straight');
  expect(first.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
});

function glyph(element: HTMLElement): string {
  const svg = element.querySelector('svg');
  if (!svg?.childElementCount) throw new Error('Expected a visible exercise glyph');
  return svg.innerHTML;
}

function renderLecture(courseId: string, lectureId: string): void {
  Object.assign(route, { courseId, lectureId });
  render(
    <ChakraProvider>
      <AuthContextProvider currentUserId="learner">
        <Lecture
          lectureIndex={0}
          problemSessions={[]}
          availablePracticeFormats={['regular']}
          availableChallengeFormats={['regular', 'fillInBlank', 'bugFix']}
        />
      </AuthContextProvider>
    </ChakraProvider>
  );
}
