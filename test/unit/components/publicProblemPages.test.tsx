// @vitest-environment jsdom

import { ChakraProvider } from '@chakra-ui/react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';

import { replaceJavaSource } from '../../helpers/javaEditor';

vi.mock('../../../src/problems/browserProblemRunner', async () => {
  const { nodeRunner } = await import('../../helpers/nodeProblems');
  return { getBrowserProblemRunner: () => nodeRunner };
});

vi.mock('../../../src/problems/generation/languages/python/generateInBrowser', async () => {
  const { generatePythonChallenge } = await import('../../../src/problems/generation/languages/python/instantiate');
  return {
    generatePythonInBrowser: (request: Parameters<typeof generatePythonChallenge>[0]) =>
      Promise.resolve(generatePythonChallenge(request)),
  };
});

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { PublicChallengePageOnClient } from '../../../src/app/(publicProblems)/public-problems/python/[courseId]/lectures/[lectureId]/challenge/pageOnClient';
import { PublicLecturePageOnClient } from '../../../src/app/(publicProblems)/public-problems/python/[courseId]/lectures/[lectureId]/pageOnClient';
import { PublicProblemPageOnClient } from '../../../src/app/(publicProblems)/public-problems/python/[courseId]/lectures/[lectureId]/problems/[problemId]/pageOnClient';
import { pythonChallengeBases } from '../../../src/problems/catalog/python/definitions';

const LECTURE = { courseId: 'tuBeginner1', courseName: '初級プログラミングⅠ', lectureId: '1', lectureIndex: 0 };
const LECTURE_PATH = '/public-problems/python/tuBeginner1/lectures/1';

beforeEach(() => {
  localStorage.clear();
  push.mockReset();
});

// No provider of a session or an API client surrounds the pages, so they fail if they start to depend on one.
test('a public problem keeps its progress in the browser and returns to its lecture once solved', async () => {
  const user = userEvent.setup();
  const renderProblem = (): ReturnType<typeof render> =>
    renderInChakra(
      <PublicProblemPageOnClient
        {...LECTURE}
        problemId="variables"
        programTemplate={'x = 1\nx += 1'}
        title="変数の問題"
      />
    );

  const firstPage = renderProblem();
  expect(await submit(user, '9')).toContain('あと2回');
  // Reloading the page resumes the attempt instead of forgetting the mistake.
  firstPage.unmount();
  const reloadedPage = renderProblem();
  expect(await submit(user, '9')).toContain('あと1回');
  expect(await submit(user, '9')).toContain('ステップ実行モードに移ります');
  expect(screen.getByText('ステップ実行モード')).toBeVisible();

  // Full-width digits and surrounding spaces are accepted as in the Java problems.
  expect(await submit(user, ' １ ')).toContain('次のステップに進みます');
  expect(push).not.toHaveBeenCalled();
  expect(await submit(user, '2')).toContain(
    '正解です。この問題は完了です。問題一覧ページに戻りますので、次の問題に挑戦してください。'
  );
  expect(push).toHaveBeenCalledWith(LECTURE_PATH);

  reloadedPage.unmount();
  renderInChakra(
    <PublicLecturePageOnClient
      {...LECTURE}
      problems={[
        { id: 'variables', title: '変数の問題' },
        { id: 'other', title: '別の問題' },
      ]}
    />
  );
  const [solved, unsolved] = screen.getAllByRole('row').slice(1);
  expect(within(solved).getByRole('link', { name: '変数の問題' })).toHaveAttribute(
    'href',
    `${LECTURE_PATH}/problems/variables`
  );
  expect(solved).toHaveTextContent('3回');
  expect(solved).not.toHaveTextContent('未完了');
  expect(unsolved).toHaveTextContent('0回未完了');
}, 30_000);

test('the public challenge mode draws problems in the browser until the learner ends it', async () => {
  const user = userEvent.setup();
  const firstPage = renderChallenge();
  const firstHeading = await screen.findByRole('heading', { level: 1 });
  const firstTitle = firstHeading.textContent;
  firstPage.unmount();
  renderChallenge();
  // Reloading the page resumes the problem that was drawn.
  expect(await screen.findByRole('heading', { level: 1, name: firstTitle ?? '' })).toBeVisible();

  await answer(user, firstTitle === '2になる問題' ? '2' : '5');
  await user.click(await screen.findByRole('button', { name: '次の問題へ' }));
  const secondTitle = firstTitle === '2になる問題' ? '5になる問題' : '2になる問題';
  expect(await screen.findByRole('heading', { level: 1, name: secondTitle })).toBeVisible();

  await answer(user, secondTitle === '2になる問題' ? '2' : '5');
  await user.click(await screen.findByRole('button', { name: '終わる' }));
  expect(push).toHaveBeenCalledWith(LECTURE_PATH);
}, 30_000);

const renderChallenge = (): ReturnType<typeof render> =>
  renderInChakra(
    <PublicChallengePageOnClient
      {...LECTURE}
      format="regular"
      problems={[
        { id: 'two', title: '2になる問題', programTemplate: 'x = 1\nx += 1' },
        { id: 'five', title: '5になる問題', programTemplate: 'x = 5' },
      ]}
    />
  );

test('the public challenge mode also generates fill-in-blank problems that are solved by editing Python', async () => {
  const problems = pythonChallengeBases
    .filter((base) => base.courseId === 'tuBeginner1' && base.lectureIndex === 0)
    .map(({ id, title, python }) => ({ id, title, programTemplate: python }));
  const renderChallenge = (): ReturnType<typeof render> =>
    renderInChakra(<PublicChallengePageOnClient {...LECTURE} format="fillInBlank" problems={problems} />);
  const firstPage = renderChallenge();
  const firstHeading = await screen.findByRole('heading', { level: 1 });
  const firstTitle = firstHeading.textContent ?? '';
  firstPage.unmount();
  renderChallenge();
  // Reloading the page resumes the generated problem instead of drawing another.
  await screen.findByRole('heading', { level: 1, name: firstTitle });

  const editor = await screen.findByRole('textbox', { name: 'Pythonコード' });
  expect(editor).toHaveTextContent('【1】');
  // The first lecture's programs have no random numbers, so the original program is a correct answer.
  await replaceJavaSource(editor, problems.find(({ title }) => title === firstTitle)!.programTemplate);
  await userEvent.setup().click(screen.getByRole('button', { name: '提出' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog).toHaveTextContent('正解です！次の問題へ進めます。');
  await userEvent.setup().click(within(dialog).getByRole('button', { name: '次の問題へ' }));
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).not.toBe(firstTitle));
}, 60_000);

const renderInChakra = (node: React.ReactNode): ReturnType<typeof render> =>
  render(<ChakraProvider>{node}</ChakraProvider>);

async function answer(user: ReturnType<typeof userEvent.setup>, value: string): Promise<void> {
  const input = await screen.findByRole('textbox');
  await user.clear(input);
  await user.type(input, value);
  await user.click(screen.getByRole('button', { name: /提出/ }));
}

async function submit(user: ReturnType<typeof userEvent.setup>, value: string): Promise<string | null> {
  await answer(user, value);
  const dialog = await screen.findByRole('alertdialog');
  const message = dialog.textContent;
  await user.click(within(dialog).getByRole('button', { name: /閉じる/ }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  return message;
}
