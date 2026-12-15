// @vitest-environment jsdom

import { ChakraProvider } from '@chakra-ui/react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';

import {
  composeWithoutSubmitting,
  expectJavaSource,
  readRenderedJavaSource,
  replaceJavaSource,
} from '../../helpers/javaEditor';
import { getProgramTemplate } from '../../helpers/nodeProblems';

const transport = vi.hoisted(() => ({
  start: vi.fn(),
  next: vi.fn(),
  end: vi.fn(),
  submitBlank: vi.fn(),
  submitRegular: vi.fn(),
  switchRegular: vi.fn(),
}));
const generate = vi.hoisted(() => vi.fn());
vi.mock('../../../src/problems/generation/generateInBrowser', () => ({ generateInBrowser: generate }));
const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  courseId: 'test',
  lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
}));
vi.mock('../../../src/problems/courses/registeredCourses', async (original) => {
  const { manifestSessionCourse: course } = await import('../../helpers/manifestSessionCourse');
  const { bindCourses } = await original<typeof Registry>();
  return {
    bindCourses: (config: Parameters<typeof bindCourses>[0]) => [
      ...bindCourses(config),
      {
        ...course,
        lectures: course.lectures.map((lecture) => ({
          ...lecture,
          practice: { fillInBlank: ['corner'] },
          challenge: { bugFix: ['straight'] },
        })),
      },
    ],
  };
});
vi.mock('@/app/utils/withAuth', () => ({
  withAuthorizationOnServer:
    (page: React.FC<{ params: object; searchParams: object }>) =>
    async ({ params, searchParams }: { params: Promise<object>; searchParams: Promise<object> }) =>
      page({ params: await params, searchParams: await searchParams }),
}));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`Redirect to ${path}`);
  },
  useParams: () => ({ courseId: navigation.courseId, lectureId: navigation.lectureId }),
  useRouter: () => navigation,
}));
vi.mock('../../../src/infrastructures/trpcBackend/client', () => ({
  backendTrpcReact: {
    startExercise: { useMutation: () => ({ mutateAsync: transport.start }) },
    nextExercise: { useMutation: () => ({ mutateAsync: transport.next }) },
    endExercise: { useMutation: () => ({ mutateAsync: transport.end }) },
    submitExercise: { useMutation: () => ({ mutateAsync: transport.submitBlank }) },
    submitRegularExercise: { useMutation: () => ({ mutateAsync: transport.submitRegular }) },
    switchRegularExerciseToStep: { useMutation: () => ({ mutateAsync: transport.switchRegular }) },
  },
}));
vi.mock('../../../src/problems/browserProblemRunner', async () => {
  const { nodeRunner } = await import('../../helpers/nodeProblems');
  return { getBrowserProblemRunner: () => nodeRunner };
});
vi.mock(import('../../../src/problems/fillInBlank/grade'), async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, gradeFillInBlankCode: vi.fn(original.gradeFillInBlankCode) };
});

import ChallengePage from '../../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/challenge/page';
import { ChallengePageOnClient } from '../../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/challenge/pageOnClient';
import PracticePage from '../../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/practice/page';
import { AuthContextProvider } from '../../../src/contexts/AuthContext';
import type * as Registry from '../../../src/problems/courses/registeredCourses';
import { gradeFillInBlankCode } from '../../../src/problems/fillInBlank/grade';
import { instantiateMainExercise } from '../../../src/problems/generation/instantiate';

const grade = vi.mocked(gradeFillInBlankCode);

const blankDisplay = {
  problemFormat: 'fillInBlank' as const,
  sessionId: 23,
  problemId: 'test2',
  displayProgram: 'class Main { public static void main(String[] args) { int x = 【1】; } }',
  finalBoard: '.......\n.......\n.......\n.......\n.......\n.......\n.......',
  finalTurtles: [],
  blankCount: 1,
  finalVars: { legacyVariable: 3 },
  completed: false,
};
const regularDisplay = {
  problemFormat: 'regular' as const,
  sessionId: 17,
  problemId: 'test3',
  seed: 'component',
  problemType: 'executionResult' as const,
  traceItemIndex: 0,
  completed: false,
  programTemplate: getProgramTemplate('test3'),
};
const page = (
  initialFormat?: 'regular' | 'fillInBlank' | 'bugFix',
  strict = false,
  account = 'user-1'
): React.ReactNode => (
  <ChakraProvider>
    <AuthContextProvider currentUserId={account}>
      {strict ? (
        <StrictMode>
          <ChallengePageOnClient initialFormat={initialFormat} />
        </StrictMode>
      ) : (
        <ChallengePageOnClient initialFormat={initialFormat} />
      )}
    </AuthContextProvider>
  </ChakraProvider>
);
const renderPage = (initialFormat?: 'regular' | 'fillInBlank' | 'bugFix', strict = false): ReturnType<typeof render> =>
  render(page(initialFormat, strict));

beforeEach(() => {
  navigation.courseId = 'test';
  navigation.lectureId = '8d692b48-8c19-4679-8d8f-3f27a051d44d';
  vi.restoreAllMocks();
  vi.clearAllMocks();
  for (const mutation of Object.values(transport)) mutation.mockReset();
  grade.mockReset();
  generate.mockReset();
  transport.end.mockResolvedValue({ status: 'ended' });
  localStorage.clear();
});

test('reloading a withdrawn practice format returns to the available practice choices', async () => {
  const props = {
    params: Promise.resolve({ courseId: 'drawingFixture', lectureId: 'movement', locale: 'ja' }),
    searchParams: Promise.resolve({ format: 'bugFix' }),
  };
  const page = PracticePage as React.FC<typeof props>;
  await expect(page(props)).rejects.toThrow('Redirect to /courses/drawingFixture/lectures/movement/practice');
});

test('configured formats open a Java practice blank and offer only the configured repair on the challenge page', async () => {
  const courseId = 'drawingFixture';
  const lectureId = 'movement';
  navigation.courseId = courseId;
  navigation.lectureId = lectureId;
  const props = { params: Promise.resolve({ courseId, lectureId, locale: 'ja' }), searchParams: Promise.resolve({}) };
  const user = userEvent.setup();
  const renderAuthorized = async (Page: typeof PracticePage): Promise<ReturnType<typeof render>> => {
    const page = Page as React.FC<typeof props>;
    return render(
      <ChakraProvider>
        <AuthContextProvider currentUserId="learner">{await page(props)}</AuthContextProvider>
      </ChakraProvider>
    );
  };
  const sourceId = 'drawingFixture-corner';
  const snapshot = instantiateMainExercise({
    kind: 'main',
    programTemplate: getProgramTemplate(sourceId),
    seed: 'configured',
    language: 'java',
    format: 'fillInBlank',
    selectors: [{ selector: 'call' }],
  });
  transport.start.mockResolvedValue({
    ...snapshot,
    problemFormat: 'fillInBlank',
    sessionId: 23,
    problemId: sourceId,
    completed: false,
  });
  const practice = await renderAuthorized(PracticePage);
  const editor = await screen.findByRole('textbox', { name: 'Javaコード' });
  expect(transport.start).toHaveBeenCalledWith({
    courseId,
    lectureId,
    learningMode: 'practice',
    problemFormat: 'fillInBlank',
    generatesInBrowser: true,
  });
  const code = getProgramTemplate(sourceId).trim();
  await replaceJavaSource(editor, code);
  await user.click(screen.getByRole('button', { name: '提出' }));
  await screen.findByRole('alertdialog');
  expect(transport.submitBlank).toHaveBeenCalledWith(
    expect.objectContaining({ courseId, lectureId, learningMode: 'practice', status: 'correct', code })
  );
  practice.unmount();

  await renderAuthorized(ChallengePage);
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).queryByRole('button', { name: /通常問題|穴埋め問題/ })).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: /バグ修正/ }));
  expect(navigation.push).toHaveBeenCalledWith('/courses/drawingFixture/lectures/movement/challenge?format=bugFix');
});

test('leaving the challenge during generation discards the prepared edit before confirmation', async () => {
  const generation = Promise.withResolvers<object>();
  generate.mockReturnValue(generation.promise);
  transport.start.mockResolvedValue({ status: 'generate' });
  const rendered = renderPage('fillInBlank', true);
  await waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
  rendered.unmount();
  await act(async () => {
    generation.resolve({ snapshot: blankDisplay });
    await generation.promise;
  });
  expect(transport.start).toHaveBeenCalledTimes(1);
});

test('keeps syntax hints disabled in challenge fill-in questions', async () => {
  transport.start.mockResolvedValue(blankDisplay);
  const user = userEvent.setup();
  renderPage('fillInBlank');
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  expect(screen.queryByRole('button', { name: /の説明$/ })).not.toBeInTheDocument();
  await user.hover(within(editor).getAllByText(/\bint\b/)[0]);
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});

test('a valid URL format starts exactly once under StrictMode and renders the exercise', async () => {
  transport.start.mockResolvedValue(blankDisplay);
  renderPage('fillInBlank', true);
  expect(await screen.findByRole('textbox', { name: /Java/ })).toBeVisible();
  expect(transport.start).toHaveBeenCalledTimes(1);
  expect(transport.start).toHaveBeenCalledWith({
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    problemFormat: 'fillInBlank',
    generatesInBrowser: true,
  });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('a URL format shows a loading indicator until the first exercise arrives', async () => {
  let resolve!: (display: typeof blankDisplay) => void;
  transport.start.mockReturnValue(new Promise((_resolve) => (resolve = _resolve)));
  renderPage('fillInBlank');
  expect(await screen.findByText('問題を準備しています')).toBeInTheDocument();
  await act(async () => resolve(blankDisplay));
  expect(await screen.findByRole('textbox', { name: /Java/ })).toBeVisible();
  expect(screen.queryByText('問題を準備しています')).not.toBeInTheDocument();
});

test('a regular URL format starts once and renders the regular exercise', async () => {
  transport.start.mockResolvedValue(regularDisplay);
  renderPage('regular');
  await screen.findAllByRole('textbox');
  expect(transport.start).toHaveBeenCalledTimes(1);
  expect(transport.start).toHaveBeenCalledWith({
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    problemFormat: 'regular',
    tracesInBrowser: true,
  });
  expect(screen.getByRole('link', { name: '動作確認用' })).toBeVisible();
  expect(screen.getByRole('link', { name: '第1回' })).toBeVisible();
  expect(screen.getByRole('heading', { level: 1, name: 'ステップ実行のテスト用問題(3)' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'ステップ実行モードに移る' })).toBeVisible();
});

test('a browser format change starts the new format and ignores the stale previous response', async () => {
  let resolveRegular!: (display: typeof regularDisplay) => void;
  transport.start
    .mockReturnValueOnce(new Promise((resolve) => (resolveRegular = resolve)))
    .mockResolvedValueOnce(blankDisplay);
  const rendered = renderPage('regular');
  await waitFor(() => expect(transport.start).toHaveBeenCalledTimes(1));

  rendered.rerender(page('fillInBlank'));

  expect(await screen.findByRole('textbox', { name: /Java/ })).toBeVisible();
  expect(transport.start).toHaveBeenNthCalledWith(2, {
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    problemFormat: 'fillInBlank',
    generatesInBrowser: true,
  });
  await act(async () => resolveRegular(regularDisplay));
  expect(screen.getByRole('textbox', { name: /Java/ })).toBeVisible();
});

test('returning to the same valid format after a missing format drops the old exercise and starts a fresh request', async () => {
  let resolveSecond!: (display: typeof regularDisplay) => void;
  transport.start
    .mockResolvedValueOnce(regularDisplay)
    .mockReturnValueOnce(new Promise((resolve) => (resolveSecond = resolve)));
  const rendered = renderPage('regular');
  await screen.findAllByRole('textbox');

  rendered.rerender(page());
  const dialog = await screen.findByRole('dialog', { name: 'チャレンジ形式を選択' });
  await waitFor(() => expect(dialog).toBeVisible());
  rendered.rerender(page('regular'));

  await waitFor(() => expect(transport.start).toHaveBeenCalledTimes(2));
  expect(rendered.container.querySelectorAll('input')).toHaveLength(0);
  await act(async () => resolveSecond({ ...regularDisplay, sessionId: 18 }));
  await waitFor(() => expect(rendered.container.querySelectorAll('input').length).toBeGreaterThan(0));
  expect(transport.start).toHaveBeenNthCalledWith(2, {
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    problemFormat: 'regular',
    tracesInBrowser: true,
  });
});

test('removing the URL format hides the exercise and opens the selector without another start', async () => {
  transport.start.mockResolvedValue(regularDisplay);
  const rendered = renderPage('regular');
  await screen.findAllByRole('textbox');

  rendered.rerender(page());

  const dialog = await screen.findByRole('dialog', { name: 'チャレンジ形式を選択' });
  await waitFor(() => expect(dialog).toBeVisible());
  expect(rendered.container.querySelectorAll('input')).toHaveLength(0);
  expect(transport.start).toHaveBeenCalledTimes(1);
});

test('a URL prop update after selecting a format does not duplicate the start request', async () => {
  let resolveBlank!: (display: typeof blankDisplay) => void;
  transport.start.mockReturnValue(new Promise((resolve) => (resolveBlank = resolve)));
  const user = userEvent.setup();
  const rendered = renderPage();
  await user.click(screen.getByRole('button', { name: /穴埋め問題/ }));
  await waitFor(() => expect(transport.start).toHaveBeenCalledTimes(1));

  rendered.rerender(page('fillInBlank'));
  await act(async () => resolveBlank(blankDisplay));

  expect(transport.start).toHaveBeenCalledTimes(1);
  expect(await screen.findByRole('textbox', { name: /Java/ })).toBeVisible();
});

test('a missing format opens the selector without starting and close returns to the lecture', async () => {
  const user = userEvent.setup();
  renderPage();
  const dialog = await screen.findByRole('dialog', { name: 'チャレンジ形式を選択' });
  await waitFor(() => expect(dialog).toBeVisible());
  expect(transport.start).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: /閉じる/ }));
  expect(transport.end).not.toHaveBeenCalled();
  expect(navigation.push).toHaveBeenCalledWith('/courses/test/lectures/8d692b48-8c19-4679-8d8f-3f27a051d44d');
});

test('no-problems feedback stays inside the modal and the same format can be retried', async () => {
  transport.start.mockResolvedValueOnce({ status: 'noProblems' }).mockResolvedValueOnce(blankDisplay);
  const user = userEvent.setup();
  renderPage('fillInBlank');
  const status = await screen.findByRole('status');
  expect(screen.getByRole('dialog')).toContainElement(status);
  expect(status).toHaveTextContent(/穴埋め問題.*出題できません/);
  await user.click(screen.getByRole('button', { name: /穴埋め問題/ }));
  expect(await screen.findByRole('textbox', { name: /Java/ })).toBeVisible();
  expect(transport.start).toHaveBeenCalledTimes(2);
});

test('an empty regular format can recover by choosing fill-in-blank', async () => {
  transport.start.mockResolvedValueOnce({ status: 'noProblems' }).mockResolvedValueOnce(blankDisplay);
  const user = userEvent.setup();
  renderPage('regular');
  expect(await screen.findByRole('status')).toHaveTextContent(/通常問題.*出題できません/);
  await user.click(screen.getByRole('button', { name: /穴埋め問題/ }));
  expect(await screen.findByRole('textbox', { name: /Java/ })).toBeVisible();
  expect(transport.start).toHaveBeenNthCalledWith(2, {
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    problemFormat: 'fillInBlank',
    generatesInBrowser: true,
  });
});

test('a regular submission refused on a stale session state replaces the exercise with a reload notice', async () => {
  transport.start.mockResolvedValue(regularDisplay);
  transport.submitRegular.mockRejectedValue({ data: { code: 'CONFLICT' } });
  const user = userEvent.setup();
  renderPage('regular');
  const inputs = await screen.findAllByRole('textbox');
  for (const [input, value] of inputs.map((input, index) => [input, ['2', '4'][index]] as const)) {
    await user.type(input, value);
  }
  await user.click(screen.getByRole('button', { name: /提出/ }));
  expect(await screen.findByRole('button', { name: 'ページを再読み込み' })).toBeVisible();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
}, 15_000);

test('a fill-in-blank submission in an expired learning period shows a reload notice instead of a retry', async () => {
  transport.start.mockResolvedValue(blankDisplay);
  transport.submitBlank.mockRejectedValue({ data: { code: 'NOT_FOUND' } });
  const user = userEvent.setup();
  renderPage('fillInBlank');
  await replaceJavaSource(
    await screen.findByRole('textbox', { name: /Java/ }),
    'class Main { public static void main(String[] args) {} }'
  );
  await user.click(screen.getByRole('button', { name: /提出/ }));
  expect(await screen.findByRole('button', { name: 'ページを再読み込み' })).toBeVisible();
  expect(screen.queryByText(/もう一度提出してください/)).not.toBeInTheDocument();
});

test('completed fill-in-blank next keeps the active format and renders the returned exercise', async () => {
  transport.start.mockResolvedValue({ ...blankDisplay, completed: true });
  transport.next.mockResolvedValue({ ...blankDisplay, sessionId: 24 });
  const user = userEvent.setup();
  renderPage('fillInBlank');
  const input = await screen.findByRole('textbox', { hidden: true, name: /Java/ });
  expect(input).toHaveAttribute('contenteditable', 'false');
  expect(screen.getByRole('button', { hidden: true, name: 'リセット' })).toBeDisabled();
  expect(screen.getByRole('button', { hidden: true, name: '元に戻す' })).toBeDisabled();
  expect(screen.getByRole('button', { hidden: true, name: 'やり直す' })).toBeDisabled();
  expect(screen.getByText(/プログラムを実行した後の盤面/)).toBeVisible();
  await waitFor(() => expect(screen.getByRole('alertdialog')).toBeVisible());
  await user.keyboard('{Escape}');
  expect(screen.getByRole('alertdialog')).toBeVisible();
  await user.click(screen.getByRole('button', { name: '次の問題へ' }));
  expect(transport.next).toHaveBeenCalledWith({
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    sessionId: 23,
    problemFormat: 'fillInBlank',
    generatesInBrowser: true,
  });
  expect(await screen.findByRole('textbox', { name: /Java/ })).toHaveAttribute('contenteditable', 'true');
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
});

test('a just-completed fill-in-blank keeps its answer, deduplicates Next, and resets for the fresh session', async () => {
  let resolveNext!: (display: typeof blankDisplay) => void;
  transport.start.mockResolvedValue(blankDisplay);
  transport.next.mockReturnValue(new Promise((resolve) => (resolveNext = resolve)));
  const user = userEvent.setup();
  renderPage('fillInBlank');
  const input = await screen.findByRole('textbox', { name: /Java/ });
  const code = 'class Changed { public static void main(String[] args) { int x = 2; } }';
  await replaceJavaSource(input, code);
  await user.click(screen.getByRole('button', { name: '提出' }));
  const dialog = await screen.findByRole('alertdialog');
  expectJavaSource(input, code);
  expect(transport.submitBlank).toHaveBeenCalledWith({
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    sessionId: 23,
    code,
    status: 'correct',
  });
  expect(input).toHaveAttribute('contenteditable', 'false');
  expect(screen.getByRole('button', { hidden: true, name: 'リセット' })).toBeDisabled();
  expect(screen.getByRole('button', { hidden: true, name: '元に戻す' })).toBeDisabled();
  expect(screen.getByRole('button', { hidden: true, name: 'やり直す' })).toBeDisabled();
  expect(screen.getByRole('button', { hidden: true, name: '提出' })).toBeDisabled();
  fireEvent.keyDown(input, { key: 'z', code: 'KeyZ', keyCode: 90, ctrlKey: true });
  expect(readRenderedJavaSource(input)).toBe(code);
  await user.keyboard('{Escape}');
  expect(dialog).toBeInTheDocument();

  await user.dblClick(screen.getByRole('button', { name: '次の問題へ' }));
  expect(transport.next).toHaveBeenCalledTimes(1);
  expect(transport.next).toHaveBeenCalledWith({
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    sessionId: 23,
    problemFormat: 'fillInBlank',
    generatesInBrowser: true,
  });
  const nextStarter = 'class NextProblem {\n  int nextValue = 【1】;\n}\n';
  await act(async () => resolveNext({ ...blankDisplay, sessionId: 24, displayProgram: nextStarter }));
  const freshInput = await screen.findByRole('textbox', { name: /Java/ });
  expect(freshInput).toHaveAttribute('contenteditable', 'true');
  expect(readRenderedJavaSource(freshInput)).toBe(nextStarter);
  expect(screen.getByRole('button', { name: '元に戻す' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'やり直す' })).toBeDisabled();
  fireEvent.keyDown(freshInput, { key: 'z', code: 'KeyZ', keyCode: 90, ctrlKey: true });
  expect(readRenderedJavaSource(freshInput)).toBe(nextStarter);
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  await replaceJavaSource(freshInput, code);
  expect(readRenderedJavaSource(freshInput)).toBe(code);
  expect(readRenderedJavaSource(freshInput)).not.toBe(nextStarter);
  await user.click(screen.getByRole('button', { name: 'リセット' }));
  await user.click(await screen.findByRole('button', { name: 'リセットする' }));
  await waitFor(() => expect(readRenderedJavaSource(freshInput)).toBe(nextStarter));
  expect(transport.start).toHaveBeenCalledTimes(1);
  expect(transport.next).toHaveBeenCalledTimes(1);
  expect(transport.submitBlank).toHaveBeenCalledTimes(1);
});

test('completed fill-in-blank orders Back before Next and reports a failed action without dismissing', async () => {
  transport.start.mockResolvedValue({ ...blankDisplay, completed: true });
  transport.next.mockRejectedValue(new Error('Invalid challenge problem: fillInBlank2'));
  const user = userEvent.setup();
  renderPage('fillInBlank');
  const dialog = await screen.findByRole('alertdialog');
  expect(
    within(dialog)
      .getAllByRole('button')
      .map((button) => button.textContent)
  ).toEqual(['終わる', '次の問題へ']);
  await user.click(screen.getByRole('button', { name: '次の問題へ' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('次の問題を取得できませんでした。');
  expect(dialog).not.toHaveTextContent('Invalid challenge problem');
  expect(dialog).toBeVisible();
});

test('completed fill-in-blank explicit End persists before returning to the lecture', async () => {
  transport.start.mockResolvedValue({ ...blankDisplay, completed: true });
  const user = userEvent.setup();
  renderPage('fillInBlank');
  await user.click(await screen.findByRole('button', { name: '終わる' }));
  expect(transport.end).toHaveBeenCalledWith({
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    problemFormat: 'fillInBlank',
    sessionId: 23,
  });
  expect(navigation.push).toHaveBeenCalledWith('/courses/test/lectures/8d692b48-8c19-4679-8d8f-3f27a051d44d');
});

test('an error stays inside the modal and choosing the other format updates the URL and retries', async () => {
  transport.start.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(blankDisplay);
  const user = userEvent.setup();
  renderPage('regular');
  const alert = await screen.findByRole('alert');
  expect(screen.getByRole('dialog')).toContainElement(alert);
  expect(alert).toHaveTextContent('問題を取得できませんでした。');
  await user.click(screen.getByRole('button', { name: /穴埋め問題/ }));
  expect(navigation.push).toHaveBeenCalledWith(
    '/courses/test/lectures/8d692b48-8c19-4679-8d8f-3f27a051d44d/challenge?format=fillInBlank'
  );
  expect(await screen.findByRole('textbox', { name: /Java/ })).toBeVisible();
  expect(transport.start).toHaveBeenNthCalledWith(2, {
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    problemFormat: 'fillInBlank',
    generatesInBrowser: true,
  });
});

test('disables the format choices while a start is pending so a second selection cannot fire', async () => {
  let resolve!: (display: typeof blankDisplay) => void;
  transport.start.mockReturnValue(new Promise((_resolve) => (resolve = _resolve)));
  const user = userEvent.setup();
  renderPage();
  await user.click(screen.getByRole('button', { name: /通常問題/ }));
  expect(screen.getByRole('button', { name: /通常問題/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: /穴埋め問題/ })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: /穴埋め問題/ }));
  expect(transport.start).toHaveBeenCalledTimes(1);
  expect(navigation.push).toHaveBeenCalledTimes(1);
  await act(async () => resolve(blankDisplay));
});

test('a deferred result from before close does not replace the exercise started afterwards', async () => {
  let resolve!: (display: typeof blankDisplay) => void;
  transport.start
    .mockReturnValueOnce(new Promise((_resolve) => (resolve = _resolve)))
    .mockResolvedValueOnce({ ...blankDisplay, sessionId: 99, problemId: 'test3' });
  const user = userEvent.setup();
  const rendered = renderPage();
  await user.click(screen.getByRole('button', { name: /穴埋め問題/ }));
  await user.click(screen.getByRole('button', { name: /閉じる/ }));
  expect(transport.end).not.toHaveBeenCalled();
  expect(navigation.push).toHaveBeenCalledWith('/courses/test/lectures/8d692b48-8c19-4679-8d8f-3f27a051d44d');
  rendered.rerender(page('fillInBlank'));
  expect(await screen.findByRole('heading', { level: 1, name: 'ステップ実行のテスト用問題(3)' })).toBeVisible();
  await act(async () => resolve(blankDisplay));
  expect(screen.getByRole('heading', { level: 1, name: 'ステップ実行のテスト用問題(3)' })).toBeVisible();
  expect(transport.start).toHaveBeenCalledTimes(2);
});

test('full-source edits, Enter/IME, and zoom do not execute, and pending submission locks editing but permits zoom', async () => {
  let finish!: () => void;
  transport.start.mockResolvedValue(blankDisplay);
  grade.mockResolvedValue({ status: 'incorrect', detail: 'The final state differs from the expected one.' });
  transport.submitBlank.mockReturnValue(
    new Promise<void>((resolve) => {
      finish = resolve;
    })
  );
  const user = userEvent.setup();
  renderPage('fillInBlank');
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  expectJavaSource(editor, blankDisplay.displayProgram);
  expect(editor).toHaveAttribute('aria-multiline', 'true');
  const code = 'class EntirelyChanged {\n  public static void main(String[] args) {}\n}';
  await replaceJavaSource(editor, code);
  await user.keyboard('{End}{Enter}');
  composeWithoutSubmitting(editor);
  expect(transport.submitBlank).not.toHaveBeenCalled();
  await replaceJavaSource(editor, code);
  const zoomOut = screen.getByRole('button', { name: 'コードを縮小' });
  const zoomIn = screen.getByRole('button', { name: 'コードを拡大' });
  await user.click(zoomIn);
  await user.click(zoomOut);
  expect(readRenderedJavaSource(editor)).toBe(code);
  expect(transport.submitBlank).not.toHaveBeenCalled();
  await user.dblClick(screen.getByRole('button', { name: '提出' }));
  await waitFor(() => expect(transport.submitBlank).toHaveBeenCalledTimes(1));
  expect(transport.submitBlank).toHaveBeenCalledWith({
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    sessionId: 23,
    code,
    status: 'incorrect',
  });
  expect(editor).toHaveAttribute('contenteditable', 'false');
  const reset = screen.getByRole('button', { name: 'リセット' });
  expect(reset).toBeDisabled();
  const undo = screen.getByRole('button', { name: '元に戻す' });
  const redo = screen.getByRole('button', { name: 'やり直す' });
  expect(undo).toBeDisabled();
  expect(redo).toBeDisabled();
  expect(zoomIn).toBeEnabled();
  expect(zoomOut).toBeEnabled();
  await user.click(zoomIn);
  await user.click(zoomOut);
  expect(editor).toHaveAttribute('contenteditable', 'false');
  expect(undo).toBeDisabled();
  expect(redo).toBeDisabled();
  expect(reset).toBeDisabled();
  await user.click(undo);
  await user.click(redo);
  fireEvent.keyDown(editor, { key: 'z', code: 'KeyZ', keyCode: 90, ctrlKey: true });
  await user.click(reset);
  expect(readRenderedJavaSource(editor)).toBe(code);
  expect(transport.submitBlank).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('不正解');
  expect(readRenderedJavaSource(editor)).toBe(code);
  expect(screen.getByRole('button', { hidden: true, name: 'リセット' })).toBeDisabled();
  expect(screen.getByRole('button', { hidden: true, name: '元に戻す' })).toBeDisabled();
  expect(screen.getByRole('button', { hidden: true, name: 'やり直す' })).toBeDisabled();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(reset).toBeEnabled();
  expect(undo).toBeEnabled();
  await user.click(undo);
  expect(readRenderedJavaSource(editor)).not.toBe(code);
  await user.click(redo);
  expect(readRenderedJavaSource(editor)).toBe(code);
  await user.click(reset);
  await user.click(await screen.findByRole('button', { name: 'リセットする' }));
  await waitFor(() => expect(readRenderedJavaSource(editor)).toBe(blankDisplay.displayProgram));
  expect(transport.submitBlank).toHaveBeenCalledTimes(1);
  expect(transport.start).toHaveBeenCalledTimes(1);
  expect(transport.next).not.toHaveBeenCalled();
});

test('challenge Reset restores the exact starter without submitting or changing the session', async () => {
  const starter = 'class Challenge {\n  int value = 【1】;\n}\n';
  transport.start.mockResolvedValue({ ...blankDisplay, displayProgram: starter });
  const user = userEvent.setup();
  renderPage('fillInBlank');
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  expect(readRenderedJavaSource(editor)).toBe(starter);
  const edited = 'class Edited {\n  int value = 42;\n}\n';
  await replaceJavaSource(editor, edited);
  expect(readRenderedJavaSource(editor)).toBe(edited);
  expect(readRenderedJavaSource(editor)).not.toBe(starter);
  const reset = screen.getByRole('button', { name: 'リセット' });
  await user.click(reset);
  const cancel = await screen.findByRole('button', { name: 'キャンセル' });
  await waitFor(() => expect(cancel).toHaveFocus());
  expect(readRenderedJavaSource(editor)).toBe(edited);
  await user.click(cancel);
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(readRenderedJavaSource(editor)).toBe(edited);
  await user.click(reset);
  await screen.findByRole('alertdialog');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(readRenderedJavaSource(editor)).toBe(edited);
  await user.click(reset);
  await user.click(await screen.findByRole('button', { name: 'リセットする' }));
  await waitFor(() => expect(readRenderedJavaSource(editor)).toBe(starter));
  expect(transport.submitBlank).not.toHaveBeenCalled();
  expect(navigation.push).not.toHaveBeenCalled();
  expect(transport.next).not.toHaveBeenCalled();
  expect(transport.start).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
});

test('challenge compiler feedback reaches the editor and survives result dismissal', async () => {
  const message = '代入する値の種類を確認してください。';
  transport.start.mockResolvedValue(blankDisplay);
  grade.mockResolvedValue({
    status: 'incorrect',
    detail: 'Compile error.',
    diagnostics: [{ line: 2, message }],
  });
  const user = userEvent.setup();
  renderPage('fillInBlank');
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  await replaceJavaSource(editor, 'class Main {\n public static void main(String[] args) { int x = true; }\n}');
  await user.click(screen.getByRole('button', { name: '提出' }));
  await waitFor(() => expect(screen.getByRole('alertdialog')).toBeVisible());
  expect(within(screen.getByRole('alertdialog')).getByRole('listitem')).toHaveTextContent(message);
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(screen.getByText(message)).toBeVisible();
  await waitFor(() => expect(document.querySelector('.cm-lintRange-error')).toBeInTheDocument());
  await replaceJavaSource(editor, 'class Main {\n public static void main(String[] args) { int x = 1; }\n}');
  expect(document.querySelector('.cm-lintRange-error')).not.toBeInTheDocument();
  const report = screen.getByRole('region', { name: '前回提出したコードの確認結果' });
  expect(report).toHaveTextContent(message);
  expect(within(report).getByRole('status')).toHaveTextContent(/もう一度提出/);
  expect(transport.submitBlank).toHaveBeenCalledTimes(1);
});

test('local challenge draft restores on resume but a completed session bypasses it even when removal fails', async () => {
  transport.start.mockResolvedValue(blankDisplay);
  const rendered = renderPage('fillInBlank');
  const code = 'class ChallengeDraft {\n int value = 4;\n}\n';
  await replaceJavaSource(await screen.findByRole('textbox', { name: /Java/ }), code);
  rendered.unmount();
  const resumed = renderPage('fillInBlank');
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(code);
  expect(transport.submitBlank).not.toHaveBeenCalled();
  resumed.unmount();
  transport.start.mockResolvedValue({ ...blankDisplay, completed: true });
  const removal = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new DOMException('Storage denied', 'SecurityError');
  });
  try {
    renderPage('fillInBlank');
    const completed = await screen.findByRole('textbox', { hidden: true, name: /Java/ });
    expect(readRenderedJavaSource(completed)).toBe(blankDisplay.displayProgram);
    expect(completed).toHaveAttribute('contenteditable', 'false');
    expect(screen.getByRole('button', { hidden: true, name: '提出' })).toBeDisabled();
    expect(screen.getByText(/一時保存の処理に失敗/)).toBeInTheDocument();
  } finally {
    removal.mockRestore();
  }
});

test('local challenge draft ownership follows AuthContext and ignores an old pending exercise response', async () => {
  let resolveOld!: (display: typeof blankDisplay) => void;
  let resolveNew!: (display: typeof blankDisplay) => void;
  transport.start
    .mockResolvedValueOnce(blankDisplay)
    .mockReturnValueOnce(new Promise((resolve) => (resolveOld = resolve)))
    .mockReturnValueOnce(new Promise((resolve) => (resolveNew = resolve)));
  let rendered = renderPage('fillInBlank');
  const firstCode = 'class AccountOneDraft {}';
  await replaceJavaSource(await screen.findByRole('textbox', { name: /Java/ }), firstCode);
  rendered.unmount();
  rendered = renderPage('fillInBlank');
  await waitFor(() => expect(transport.start).toHaveBeenCalledTimes(2));
  rendered.rerender(page('fillInBlank', false, 'user-2'));
  expect(screen.queryByRole('textbox', { name: /Java/ })).not.toBeInTheDocument();
  await waitFor(() => expect(transport.start).toHaveBeenCalledTimes(3));
  await act(async () => resolveOld({ ...blankDisplay, displayProgram: 'class LateOldAccount {}' }));
  expect(screen.queryByRole('textbox', { name: /Java/ })).not.toBeInTheDocument();
  await act(async () => resolveNew(blankDisplay));
  const newEditor = await screen.findByRole('textbox', { name: /Java/ });
  expect(readRenderedJavaSource(newEditor)).toBe(blankDisplay.displayProgram);
  await replaceJavaSource(newEditor, 'class AccountTwoDraft {}');
  transport.start.mockResolvedValue(blankDisplay);
  rendered.rerender(page('fillInBlank', false, 'user-1'));
  expect(newEditor).not.toBeInTheDocument();
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(firstCode);
  expect(transport.submitBlank).not.toHaveBeenCalled();
});

test('local challenge draft baseline changes discard incompatible code and start with fresh history', async () => {
  transport.start.mockResolvedValue(blankDisplay);
  let rendered = renderPage('fillInBlank');
  await replaceJavaSource(await screen.findByRole('textbox', { name: /Java/ }), 'class OldBaselineDraft {}');
  rendered.unmount();
  const changed = 'class RevisedStarter { int value = 【1】; }';
  transport.start.mockResolvedValue({ ...blankDisplay, displayProgram: changed });
  rendered = renderPage('fillInBlank');
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(changed);
  expect(screen.getByRole('button', { name: '元に戻す' })).toBeDisabled();
  await replaceJavaSource(screen.getByRole('textbox', { name: /Java/ }), 'class RevisedDraft {}');
  rendered.unmount();
  renderPage('fillInBlank');
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe('class RevisedDraft {}');
});

test.each(['incorrect', 'ungradable', 'network failure'] as const)(
  'local challenge draft survives %s submission and resumes without feedback',
  async (outcome) => {
    transport.start.mockResolvedValue(blankDisplay);
    if (outcome === 'network failure') transport.submitBlank.mockRejectedValue(new Error('Offline'));
    if (outcome === 'ungradable') grade.mockResolvedValue({ status: outcome, detail: 'Try again.' });
    const user = userEvent.setup();
    const rendered = renderPage('fillInBlank');
    const code = 'class UnfinishedAnswer {}';
    await replaceJavaSource(await screen.findByRole('textbox', { name: /Java/ }), code);
    await user.click(screen.getByRole('button', { name: '提出' }));
    await screen.findByRole('alertdialog');
    rendered.unmount();
    renderPage('fillInBlank');
    expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(code);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(transport.submitBlank).toHaveBeenCalledTimes(outcome === 'ungradable' ? 0 : 1);
  }
);

test('local challenge draft clears after correct grading and Next begins an independent attempt', async () => {
  transport.start.mockResolvedValue(blankDisplay);
  grade.mockResolvedValue({ status: 'correct' });
  transport.next.mockResolvedValue({ ...blankDisplay, sessionId: 24 });
  const user = userEvent.setup();
  let rendered = renderPage('fillInBlank');
  const code = 'class CorrectAnswer {}';
  await replaceJavaSource(await screen.findByRole('textbox', { name: /Java/ }), code);
  rendered.unmount();
  rendered = renderPage('fillInBlank');
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(code);
  await user.click(screen.getByRole('button', { name: '提出' }));
  await screen.findByRole('alertdialog');
  await user.click(screen.getByRole('button', { name: '次の問題へ' }));
  const next = await screen.findByRole('textbox', { name: /Java/ });
  expect(readRenderedJavaSource(next)).toBe(blankDisplay.displayProgram);
  const nextCode = 'class NextAttemptDraft {}';
  await replaceJavaSource(next, nextCode);
  rendered.unmount();
  rendered = renderPage('fillInBlank');
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(
    blankDisplay.displayProgram
  );
  rendered.unmount();
  transport.start.mockResolvedValue({ ...blankDisplay, sessionId: 24 });
  renderPage('fillInBlank');
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(nextCode);
});

const syntaxBugDisplay = {
  ...blankDisplay,
  problemFormat: 'bugFix' as const,
  displayProgram: `class Main {
  public static void main(String[] args) {
    Turtle t = new Turtle();
    for (int i = 0; 3; i++) { t.前に進む(); }
  }
}`,
  finalBoard: '#......\n#......\n#......\n#......\n.......\n.......\n.......',
  finalTurtles: [{ x: 0, y: 3, color: '#', dir: 'N' }],
};

test('bug repair selection supports compiler feedback, full-source repair, completion and Next', async () => {
  transport.start.mockResolvedValue(syntaxBugDisplay);
  const message = '繰り返しの条件を確認してください。';
  grade.mockResolvedValueOnce({
    status: 'incorrect',
    detail: 'Compile error.',
    diagnostics: [{ line: 4, message }],
  });
  transport.next.mockResolvedValue({ ...syntaxBugDisplay, sessionId: 24 });
  const user = userEvent.setup();
  const rendered = renderPage();
  await user.click(await screen.findByRole('button', { name: /バグ修正/ }));
  expect(navigation.push).toHaveBeenCalledWith(
    '/courses/test/lectures/8d692b48-8c19-4679-8d8f-3f27a051d44d/challenge?format=bugFix'
  );
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  expect(readRenderedJavaSource(editor)).toBe(syntaxBugDisplay.displayProgram);
  expect(transport.submitBlank).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '提出' }));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent(message);
  expect(transport.submitBlank).toHaveBeenLastCalledWith({
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    sessionId: 23,
    problemFormat: 'bugFix',
    code: syntaxBugDisplay.displayProgram,
    status: 'incorrect',
  });
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(screen.getByText(message)).toBeVisible();
  const repaired = syntaxBugDisplay.displayProgram.replace('; 3;', '; i < 3;');
  await replaceJavaSource(editor, repaired);
  rendered.unmount();
  const resumed = renderPage('bugFix');
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(repaired);
  await user.click(screen.getByRole('button', { name: '提出' }));
  await screen.findByRole('alertdialog');
  expect(transport.submitBlank).toHaveBeenLastCalledWith(
    expect.objectContaining({ code: repaired, problemFormat: 'bugFix', status: 'correct' })
  );
  await user.click(screen.getByRole('button', { name: '次の問題へ' }));
  expect(transport.next).toHaveBeenCalledWith({
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    sessionId: 23,
    problemFormat: 'bugFix',
    generatesInBrowser: true,
  });
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(
    syntaxBugDisplay.displayProgram
  );
  expect(screen.getByRole('button', { name: '元に戻す' })).toBeDisabled();
  resumed.unmount();
  transport.start.mockResolvedValue({ ...syntaxBugDisplay, sessionId: 24 });
  renderPage('bugFix');
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(
    syntaxBugDisplay.displayProgram
  );
});

test('bug repair Reset and draft resume keep format, user and session identities separate', async () => {
  transport.start.mockResolvedValue(syntaxBugDisplay);
  const user = userEvent.setup();
  let rendered = renderPage('bugFix');
  let editor = await screen.findByRole('textbox', { name: /Java/ });
  await replaceJavaSource(editor, 'class BugDraft {}');
  await user.click(screen.getByRole('button', { name: 'リセット' }));
  await user.click(await screen.findByRole('button', { name: 'リセットする' }));
  await waitFor(() => expect(readRenderedJavaSource(editor)).toBe(syntaxBugDisplay.displayProgram));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  await replaceJavaSource(editor, 'class BugDraft {}');
  rendered.unmount();
  transport.start.mockResolvedValue({ ...syntaxBugDisplay, problemFormat: 'fillInBlank' });
  rendered = renderPage('fillInBlank');
  editor = await screen.findByRole('textbox', { name: /Java/ });
  expect(readRenderedJavaSource(editor)).toBe(syntaxBugDisplay.displayProgram);
  await replaceJavaSource(editor, 'class BlankDraft {}');
  rendered.unmount();
  transport.start.mockResolvedValue({ ...syntaxBugDisplay, sessionId: 24 });
  rendered = renderPage('bugFix');
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(
    syntaxBugDisplay.displayProgram
  );
  rendered.unmount();
  transport.start.mockResolvedValue(syntaxBugDisplay);
  rendered = render(page('bugFix', false, 'user-2'));
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(
    syntaxBugDisplay.displayProgram
  );
  rendered.unmount();
  renderPage('bugFix');
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe('class BugDraft {}');
  expect(transport.submitBlank).not.toHaveBeenCalled();
  expect(transport.next).not.toHaveBeenCalled();
});

test('a delayed bug Next success cannot replace the healthy exercise selected by a later format change', async () => {
  let resolveNext!: (display: typeof syntaxBugDisplay) => void;
  transport.next.mockReturnValue(new Promise((resolve) => (resolveNext = resolve)));
  const healthy = { ...blankDisplay, sessionId: 91, displayProgram: 'class HealthyBlank { int value = 【1】; }' };
  transport.start.mockResolvedValueOnce({ ...syntaxBugDisplay, completed: true }).mockResolvedValueOnce(healthy);
  const user = userEvent.setup();
  const rendered = renderPage('bugFix');
  await user.click(await screen.findByRole('button', { name: '次の問題へ' }));
  await waitFor(() => expect(transport.next).toHaveBeenCalledTimes(1));

  rendered.rerender(page('fillInBlank'));
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  expect(readRenderedJavaSource(editor)).toBe(healthy.displayProgram);
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  await act(async () => resolveNext({ ...syntaxBugDisplay, sessionId: 24 }));

  expect(screen.getByRole('textbox', { name: /Java/ })).toBe(editor);
  expect(readRenderedJavaSource(editor)).toBe(healthy.displayProgram);
  expect(editor).toHaveAttribute('contenteditable', 'true');
  await replaceJavaSource(editor, 'class StillEditable {}');
  expect(screen.getByRole('button', { name: '提出' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'ページを再読み込み' })).not.toBeInTheDocument();
});

test.each(['bug submission', 'bug Next', 'regular submission'] as const)(
  'an obsolete %s stale-session rejection cannot replace a healthy new format with a reload notice',
  async (operation) => {
    let rejectOld!: (error: unknown) => void;
    const oldRequest = new Promise((_resolve, reject) => (rejectOld = reject));
    const mutation =
      operation === 'bug Next'
        ? transport.next
        : operation === 'regular submission'
          ? transport.submitRegular
          : transport.submitBlank;
    mutation.mockReturnValueOnce(oldRequest);
    const healthy = { ...blankDisplay, sessionId: 91, displayProgram: 'class HealthyBlank { int value = 【1】; }' };
    transport.start
      .mockResolvedValueOnce(
        operation === 'regular submission'
          ? regularDisplay
          : { ...syntaxBugDisplay, completed: operation === 'bug Next' }
      )
      .mockResolvedValueOnce(healthy);
    const user = userEvent.setup();
    const rendered = renderPage(operation === 'regular submission' ? 'regular' : 'bugFix');
    if (operation === 'bug Next') {
      await user.click(await screen.findByRole('button', { name: '次の問題へ' }));
    } else {
      if (operation === 'regular submission') {
        const inputs = await screen.findAllByRole('textbox');
        for (const [index, input] of inputs.entries()) await user.type(input, ['2', '4'][index]);
      } else {
        await screen.findByRole('textbox', { name: /Java/ });
      }
      await user.click(screen.getByRole('button', { name: /提出/ }));
    }
    await waitFor(() => expect(mutation).toHaveBeenCalledTimes(1));

    rendered.rerender(page('fillInBlank'));
    const editor = await screen.findByRole('textbox', { name: /Java/ });
    expect(readRenderedJavaSource(editor)).toBe(healthy.displayProgram);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await act(async () => rejectOld({ data: { code: 'CONFLICT' } }));

    expect(screen.queryByRole('button', { name: 'ページを再読み込み' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Java/ })).toBe(editor);
    expect(readRenderedJavaSource(editor)).toBe(healthy.displayProgram);
    expect(editor).toHaveAttribute('contenteditable', 'true');
    await replaceJavaSource(editor, 'class HealthyDraft {}');
    expect(screen.getByRole('button', { name: '提出' })).toBeEnabled();
  },
  15_000
);

test.each([blankDisplay, regularDisplay])(
  '$problemFormat explicit End waits for persistence and prevents duplicate or competing actions',
  async (display) => {
    let acknowledge!: (value: { status: 'ended' }) => void;
    transport.start.mockResolvedValue({ ...display, completed: true });
    transport.end.mockReturnValue(new Promise((resolve) => (acknowledge = resolve)));
    const user = userEvent.setup();
    renderPage(display.problemFormat);
    const dialog = await screen.findByRole('alertdialog');
    await waitFor(() => expect(dialog).toBeVisible());
    expect(transport.end).not.toHaveBeenCalled();
    const end = within(dialog).getByRole('button', { name: '終わる' });
    const next = within(dialog).getByRole('button', { name: '次の問題へ' });

    await user.dblClick(end);

    expect(navigation.push).not.toHaveBeenCalled();
    expect(transport.end).toHaveBeenCalledTimes(1);
    expect(transport.end).toHaveBeenCalledWith({
      courseId: 'test',
      lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
      problemFormat: display.problemFormat,
      sessionId: display.sessionId,
    });
    expect(end).toBeDisabled();
    expect(next).toBeDisabled();
    await user.click(next);
    await user.click(end);
    expect(transport.next).not.toHaveBeenCalled();
    expect(transport.end).toHaveBeenCalledTimes(1);
    expect(dialog).toBeVisible();

    await act(async () => acknowledge({ status: 'ended' }));

    await waitFor(() => expect(navigation.push).toHaveBeenCalledTimes(1));
    expect(navigation.push).toHaveBeenCalledWith('/courses/test/lectures/8d692b48-8c19-4679-8d8f-3f27a051d44d');
  }
);

test.each([blankDisplay, regularDisplay])(
  '$problemFormat explicit End failure retains the completed problem and allows retry',
  async (display) => {
    transport.start.mockResolvedValue({ ...display, completed: true });
    transport.end.mockRejectedValueOnce(new Error('private transport diagnostic'));
    const user = userEvent.setup();
    renderPage(display.problemFormat);
    const dialog = await screen.findByRole('alertdialog');
    await waitFor(() => expect(dialog).toBeVisible());

    await user.click(within(dialog).getByRole('button', { name: '終わる' }));

    expect(navigation.push).not.toHaveBeenCalled();
    const error = await within(dialog).findByRole('alert');
    expect(error).toHaveTextContent(/終了|終わ/);
    expect(error).toHaveTextContent(/再試行|もう一度/);
    expect(error).not.toHaveTextContent('private transport diagnostic');
    expect(dialog).toBeVisible();
    expect(within(dialog).getByRole('button', { name: '終わる' })).toBeEnabled();
    expect(within(dialog).getByRole('button', { name: '次の問題へ' })).toBeEnabled();
    expect(transport.start).toHaveBeenCalledTimes(1);
    expect(transport.next).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: '終わる' }));

    expect(transport.end).toHaveBeenCalledTimes(2);
    expect(transport.end).toHaveBeenNthCalledWith(2, {
      courseId: 'test',
      lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
      problemFormat: display.problemFormat,
      sessionId: display.sessionId,
    });
    await waitFor(() => expect(navigation.push).toHaveBeenCalledTimes(1));
    expect(navigation.push).toHaveBeenCalledWith('/courses/test/lectures/8d692b48-8c19-4679-8d8f-3f27a051d44d');
  }
);

test.each([
  { display: blankDisplay, code: 'CONFLICT' },
  { display: blankDisplay, code: 'UNAUTHORIZED' },
  { display: blankDisplay, code: 'NOT_FOUND' },
  { display: regularDisplay, code: 'CONFLICT' },
  { display: regularDisplay, code: 'UNAUTHORIZED' },
  { display: regularDisplay, code: 'NOT_FOUND' },
])(
  '$display.problemFormat explicit End $code replaces the stale problem with a reload notice',
  async ({ display, code }) => {
    transport.start.mockResolvedValue({ ...display, completed: true });
    transport.end.mockRejectedValueOnce({ data: { code } });
    const user = userEvent.setup();
    renderPage(display.problemFormat);
    const dialog = await screen.findByRole('alertdialog');
    await waitFor(() => expect(dialog).toBeVisible());

    await user.click(within(dialog).getByRole('button', { name: '終わる' }));

    expect(await screen.findByRole('button', { name: 'ページを再読み込み' })).toBeVisible();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(navigation.push).not.toHaveBeenCalled();
    expect(transport.end).toHaveBeenCalledTimes(1);
    expect(transport.start).toHaveBeenCalledTimes(1);
    expect(transport.next).not.toHaveBeenCalled();
  }
);

test('regular explicit End after Next persists the currently displayed successor rather than the initial session', async () => {
  const successor = { ...regularDisplay, sessionId: 18 };
  transport.start.mockResolvedValue({ ...regularDisplay, completed: true });
  transport.next.mockResolvedValue(successor);
  transport.submitRegular.mockResolvedValue({ ...successor, completed: true });
  const user = userEvent.setup();
  renderPage('regular');
  const initialDialog = await screen.findByRole('alertdialog');
  await waitFor(() => expect(initialDialog).toBeVisible());
  await user.click(within(initialDialog).getByRole('button', { name: '次の問題へ' }));
  const inputs = await screen.findAllByRole('textbox');
  expect(transport.end).not.toHaveBeenCalled();
  for (const [index, input] of inputs.entries()) {
    await user.type(input, ['2', '4'][index]);
  }
  await user.click(screen.getByRole('button', { name: /提出/ }));
  const successorDialog = await screen.findByRole('alertdialog');
  await waitFor(() => expect(successorDialog).toBeVisible());
  expect(transport.submitRegular).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 18, isCorrect: true }));

  await user.click(within(successorDialog).getByRole('button', { name: '終わる' }));

  expect(transport.end).toHaveBeenCalledTimes(1);
  expect(transport.end).toHaveBeenCalledWith({
    courseId: 'test',
    lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
    problemFormat: 'regular',
    sessionId: 18,
  });
  expect(navigation.push).toHaveBeenCalledWith('/courses/test/lectures/8d692b48-8c19-4679-8d8f-3f27a051d44d');
}, 15_000);
