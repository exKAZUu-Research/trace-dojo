// @vitest-environment jsdom

import { ChakraProvider } from '@chakra-ui/react';
import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';

import { Lecture } from '../../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/pageOnClient';
import { courseIdToLectureIds } from '../../../src/problems/problemData';

const lectureId = courseIdToLectureIds.test[0];
vi.mock('next/navigation', () => ({
  useParams: () => ({ courseId: 'test', lectureId }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('../../../src/contexts/AuthContext', () => ({
  useAuthContextSelector: (selector: (context: { isAdmin: boolean; currentUserId: string }) => unknown) =>
    selector({ isAdmin: true, currentUserId: 'demo-ui-user' }),
}));

test.each(['testTurnBug', 'testForConditionBug'])('checking list omits the retired fixed problem %s', (problemId) => {
  render(
    <ChakraProvider>
      <Lecture lectureIndex={0} problemSessions={[]} />
    </ChakraProvider>
  );
  const hrefs = screen.getAllByRole('link').map((item) => item.getAttribute('href'));
  expect(hrefs).not.toContain(`${lectureId}/problems/${problemId}`);
  expect(hrefs.some((href) => href?.endsWith('/problems/fillInBlank1'))).toBe(false);
});
