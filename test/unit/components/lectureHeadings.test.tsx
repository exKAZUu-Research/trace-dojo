// @vitest-environment jsdom

import { ChakraProvider } from '@chakra-ui/react';
import { render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { Lecture } from '../../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/pageOnClient';
import { CoursePageOnClient } from '../../../src/app/(withAuth)/courses/[courseId]/pageOnClient';
import { AuthContextProvider } from '../../../src/contexts/AuthContext';

const route = vi.hoisted(() => ({ courseId: 'tuBeginner1', lectureId: 'variables' }));
vi.mock('next/navigation', () => ({
  useParams: () => route,
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock(import('../../../src/problems/catalog/java/tuBeginner1/manifest'), async (importOriginal) => {
  const { bindTuBeginner1 } = await importOriginal();
  const course = bindTuBeginner1({ tuBeginner1: ['movement', 'variables'] });
  const [movement, variables] = course.lectures;
  return {
    bindTuBeginner1: () => ({
      ...course,
      linkAvailability: 'always' as const,
      lectures: [
        { ...movement, title: 'タートルの移動と回転' },
        { ...variables, title: '変数と計算' },
      ],
    }),
  };
});

const Providers: React.FC<React.PropsWithChildren> = ({ children }) => (
  <ChakraProvider>
    <AuthContextProvider currentUserId="learner">{children}</AuthContextProvider>
  </ChakraProvider>
);

afterEach(() => {
  localStorage.clear();
});

test('numbers course card headings in manifest order and uses the same title on the linked lecture', () => {
  route.courseId = 'tuBeginner1';
  const { rerender } = render(
    <CoursePageOnClient currentUserCompletedProblemIdSet={new Set()} currentUserStartedProblemIdSet={new Set()} />,
    { wrapper: Providers }
  );
  expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
    '第1回 タートルの移動と回転',
    '第2回 変数と計算',
  ]);
  const lectureLinks = screen.getAllByRole('link', { name: '課題を解く' });
  expect(lectureLinks[0]).toHaveAttribute('href', 'tuBeginner1/lectures/movement');
  expect(lectureLinks[1]).toHaveAttribute('href', 'tuBeginner1/lectures/variables');

  rerender(
    <Lecture
      lectureIndex={1}
      problemSessions={[]}
      availablePracticeFormats={['regular']}
      availableChallengeFormats={['regular', 'fillInBlank', 'bugFix']}
    />
  );
  expect(screen.getByRole('heading', { name: '第2回 変数と計算' })).toBeVisible();
});

test('shows the ordinal alone on untitled university lecture cards', () => {
  route.courseId = 'tuBeginner2';
  render(
    <CoursePageOnClient currentUserCompletedProblemIdSet={new Set()} currentUserStartedProblemIdSet={new Set()} />,
    { wrapper: Providers }
  );
  expect(screen.getByRole('heading', { name: '第1回' })).toBeVisible();
});
