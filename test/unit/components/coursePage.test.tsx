// @vitest-environment jsdom

import { ChakraProvider } from '@chakra-ui/react';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useParams: () => ({ courseId: 'tuBeginner2' }) }));
vi.mock('../../../src/contexts/AuthContext', () => ({ useAuthContextSelector: () => 'student' }));

vi.hoisted(() => vi.stubEnv('NEXT_PUBLIC_COURSE_ID_TO_LECTURE_IDS_JSON', JSON.stringify({ tuBeginner2: ['first'] })));
import { CoursePageOnClient } from '../../../src/app/(withAuth)/courses/[courseId]/pageOnClient';

afterEach(() => {
  vi.unstubAllEnvs();
  localStorage.clear();
});

test('only configured lectures unlock on a prior visit or started assignment in this period', async () => {
  localStorage.setItem('trace-dojo.tuBeginner2.0.student.previous', 'true');
  localStorage.setItem('trace-dojo.tuBeginner2.1.student.current', 'true');
  const { rerender } = render(page('current', []));
  const buttons = screen.getAllByRole('button', { name: '課題を解く' });
  expect(buttons[0]).toBeDisabled();
  expect(buttons[1]).toBeDisabled();
  rerender(page('current', ['multiObject1', 'makeClass1']));
  expect(buttons[0]).toBeEnabled();
  expect(buttons[1]).toBeDisabled();
  expect(document.querySelector('a[href*="undefined"]')).toBeNull();
  rerender(page('previous', []));
  await waitFor(() => expect(screen.getAllByRole('button', { name: '課題を解く' })[0]).toBeEnabled());
  expect(screen.getAllByRole('button', { name: '課題を解く' })[0].closest('a')).toHaveAttribute(
    'href',
    'tuBeginner2/lectures/first'
  );
});

const page = (period: string, started: string[]): React.ReactElement => (
  <ChakraProvider>
    <CoursePageOnClient
      currentUserCompletedProblemIdSet={new Set()}
      currentUserStartedProblemIdSet={new Set(started)}
      learningPeriodStart={period}
    />
  </ChakraProvider>
);
