// @vitest-environment jsdom

import { ChakraProvider } from '@chakra-ui/react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';

import { courseIdToLectureIds } from '../../../src/problems/problemData';

const navigation = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useParams: () => ({ courseId: 'test', lectureId: courseIdToLectureIds.test[0] }),
  useRouter: () => navigation,
}));
vi.mock('@willbooster/shared-lib-react', () => ({ useLocalStorage: () => [false, vi.fn()] }));
vi.mock('../../../src/contexts/AuthContext', () => ({ useAuthContextSelector: () => 'user-1' }));

import { ChallengeSelectionModal } from '../../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/challenge/ChallengeSelectionModal';
import { ChallengeModeButton } from '../../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/ChallengeModeButton';
import { Lecture } from '../../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/pageOnClient';

const allFormats = ['regular', 'fillInBlank', 'bugFix'] as const;
const regularOnly = ['regular'] as const;
const renderInChakra = (node: React.ReactNode): ReturnType<typeof render> =>
  render(<ChakraProvider>{node}</ChakraProvider>);

beforeEach(() => {
  localStorage.clear();
});

test('the lecture offers practice immediately before the graded assignments and challenge after them', () => {
  renderInChakra(
    <Lecture
      lectureIndex={0}
      problemSessions={[]}
      availablePracticeFormats={regularOnly}
      availableChallengeFormats={allFormats}
    />
  );
  const practice = screen.getByRole('link', { name: '練習する（成績に影響しません）' });
  expect(practice).toBeVisible();
  expect(practice).toHaveAttribute('href', `/courses/test/lectures/${courseIdToLectureIds.test[0]}/practice`);
  const assignments = screen.getByRole('table');
  const firstAssignment = within(assignments).getAllByRole('link')[0];
  expect(firstAssignment).toBeVisible();
  const content = assignments.parentElement;
  if (!content) throw new Error('Assignments must have a content container');
  const blocks = [...content.children].filter((element) => element.tagName !== 'STYLE');
  expect(blocks[blocks.indexOf(assignments) - 1]).toBe(practice);
  expect(practice.compareDocumentPosition(firstAssignment) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const challenge = screen.getByRole('button', { name: 'チャレンジモード（任意）' });
  expect(assignments.compareDocumentPosition(challenge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('the lecture trigger opens a labelled dialog, focuses the regular native card, and Enter navigates', async () => {
  navigation.push.mockReset();
  const user = userEvent.setup();
  renderInChakra(
    <Lecture
      lectureIndex={0}
      problemSessions={[]}
      availablePracticeFormats={regularOnly}
      availableChallengeFormats={allFormats}
    />
  );
  await user.click(screen.getByRole('button', { name: 'チャレンジモード（任意）' }));
  const dialog = await screen.findByRole('dialog', { name: 'チャレンジ形式を選択' });
  await waitFor(() => expect(dialog).toBeVisible());
  const regular = screen.getByRole('button', { name: /通常問題/ });
  const blank = screen.getByRole('button', { name: /穴埋め問題/ });
  await waitFor(() => expect(regular).toHaveFocus());
  expect(regular.querySelector('button')).toBeNull();
  expect(blank.querySelector('button')).toBeNull();
  await user.keyboard('{Enter}');
  expect(navigation.push).toHaveBeenCalledWith(
    `/courses/test/lectures/${courseIdToLectureIds.test[0]}/challenge?format=regular`
  );
});

test.each([
  [
    'close button',
    async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: /閉じる/ })),
  ],
  ['Escape', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
])('%s cancels without navigation and returns focus to the lecture trigger', async (_label, close) => {
  navigation.push.mockReset();
  const user = userEvent.setup();
  renderInChakra(<ChallengeModeButton courseId="test-course" lectureId="lecture-1" formats={allFormats} />);
  const trigger = screen.getByRole('button', { name: 'チャレンジモード（任意）' });
  await user.click(trigger);
  await close(user);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(navigation.push).not.toHaveBeenCalled();
  expect(trigger).toHaveFocus();
});

test('fill-in-blank card navigates with its format', async () => {
  navigation.push.mockReset();
  const user = userEvent.setup();
  renderInChakra(<ChallengeModeButton courseId="test-course" lectureId="lecture-1" formats={allFormats} />);
  await user.click(screen.getByRole('button', { name: 'チャレンジモード（任意）' }));
  await user.click(screen.getByRole('button', { name: /穴埋め問題/ }));
  expect(navigation.push).toHaveBeenCalledWith('/courses/test-course/lectures/lecture-1/challenge?format=fillInBlank');
});

test('suppresses two format activations in the same event turn', async () => {
  navigation.push.mockReset();
  const user = userEvent.setup();
  renderInChakra(<ChallengeModeButton courseId="test-course" lectureId="lecture-1" formats={allFormats} />);
  await user.click(screen.getByRole('button', { name: 'チャレンジモード（任意）' }));
  const regular = await screen.findByRole('button', { name: /通常問題/ });
  const blank = screen.getByRole('button', { name: /穴埋め問題/ });

  act(() => {
    fireEvent.click(regular);
    fireEvent.click(blank);
  });

  expect(navigation.push).toHaveBeenCalledTimes(1);
  expect(navigation.push).toHaveBeenCalledWith('/courses/test-course/lectures/lecture-1/challenge?format=regular');
});

test('shows recovery feedback inside the modal while preserving both choices', async () => {
  renderInChakra(
    <ChallengeSelectionModal
      formats={allFormats}
      isOpen={true}
      isPending={false}
      message="問題を取得できませんでした。"
      onClose={vi.fn()}
      onSelect={vi.fn()}
    />
  );
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toContainElement(screen.getByRole('alert'));
  expect(screen.getByRole('button', { name: /通常問題/ })).toBeEnabled();
  expect(screen.getByRole('button', { name: /穴埋め問題/ })).toBeEnabled();
});

test('bug repair can be selected from the lecture', async () => {
  navigation.push.mockReset();
  const user = userEvent.setup();
  renderInChakra(
    <Lecture
      lectureIndex={0}
      problemSessions={[]}
      availablePracticeFormats={regularOnly}
      availableChallengeFormats={allFormats}
    />
  );
  await user.click(screen.getByRole('button', { name: 'チャレンジモード（任意）' }));
  await user.click(screen.getByRole('button', { name: /バグ修正/ }));
  expect(navigation.push).toHaveBeenCalledWith(
    `/courses/test/lectures/${courseIdToLectureIds.test[0]}/challenge?format=bugFix`
  );
});

test('hides practice and challenge triggers when their banks are empty', () => {
  renderInChakra(
    <Lecture lectureIndex={0} problemSessions={[]} availablePracticeFormats={[]} availableChallengeFormats={[]} />
  );
  expect(screen.queryByText('練習する（成績に影響しません）')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'チャレンジモード（任意）' })).not.toBeInTheDocument();
});

test.each([
  {
    formats: ['fillInBlank', 'bugFix'] as const,
    firstName: /穴埋め問題/,
    hiddenName: /通常問題/,
    expected: 'fillInBlank',
  },
  { formats: ['bugFix'] as const, firstName: /バグ修正/, hiddenName: /穴埋め問題/, expected: 'bugFix' },
])(
  'shows only available challenge formats, focuses the first visible choice, and Enter opens $expected',
  async ({ formats, firstName, hiddenName, expected }) => {
    navigation.push.mockReset();
    const user = userEvent.setup();
    renderInChakra(
      <Lecture
        lectureIndex={0}
        problemSessions={[]}
        availablePracticeFormats={regularOnly}
        availableChallengeFormats={[...formats]}
      />
    );
    await user.click(screen.getByRole('button', { name: 'チャレンジモード（任意）' }));
    const dialog = await screen.findByRole('dialog', { name: 'チャレンジ形式を選択' });
    await waitFor(() => expect(dialog).toBeVisible());
    expect(within(dialog).queryByRole('button', { name: hiddenName })).not.toBeInTheDocument();
    const first = within(dialog).getByRole('button', { name: firstName });
    await waitFor(() => expect(first).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(navigation.push).toHaveBeenCalledWith(
      `/courses/test/lectures/${courseIdToLectureIds.test[0]}/challenge?format=${expected}`
    );
  }
);

test('mixed practice formats open a practice dialog, focus the first visible choice, and Enter navigates', async () => {
  navigation.push.mockReset();
  const user = userEvent.setup();
  renderInChakra(
    <Lecture
      lectureIndex={0}
      problemSessions={[]}
      availablePracticeFormats={['fillInBlank', 'bugFix']}
      availableChallengeFormats={allFormats}
    />
  );
  await user.click(screen.getByRole('button', { name: '練習する（成績に影響しません）' }));
  const dialog = await screen.findByRole('dialog', { name: '練習形式を選択' });
  await waitFor(() => expect(dialog).toBeVisible());
  expect(within(dialog).queryByRole('button', { name: /通常問題/ })).not.toBeInTheDocument();
  const blank = within(dialog).getByRole('button', { name: /穴埋め問題/ });
  expect(within(dialog).getByRole('button', { name: /バグ修正/ })).toBeVisible();
  await waitFor(() => expect(blank).toHaveFocus());
  await user.keyboard('{Enter}');
  expect(navigation.push).toHaveBeenCalledWith(
    `/courses/test/lectures/${courseIdToLectureIds.test[0]}/practice?format=fillInBlank`
  );
});
