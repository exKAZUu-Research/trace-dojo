// @vitest-environment jsdom

import { ChakraProvider } from '@chakra-ui/react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

vi.mock('../../../src/problems/browserProblemRunner', async () => {
  const { nodeRunner } = await import('../../helpers/nodeProblems');
  return { getBrowserProblemRunner: () => nodeRunner };
});

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { PublicProblemPageOnClient } from '../../../src/app/(withoutAuth)/public-problems/python/[problemId]/pageOnClient';

// No provider of a session or an API client surrounds the page, so it fails if it starts to depend on one.
test('a public problem falls back to step mode after three mistakes and returns to the list once solved', async () => {
  const user = userEvent.setup();
  render(
    <ChakraProvider>
      <PublicProblemPageOnClient
        courseName="初級プログラミングⅠ"
        lectureNumber={1}
        programTemplate={'x = 1\nx += 1'}
        title="変数の問題"
      />
    </ChakraProvider>
  );
  const submit = async (answer: string): Promise<string | null> => {
    const input = await screen.findByRole('textbox');
    await user.clear(input);
    await user.type(input, answer);
    await user.click(screen.getByRole('button', { name: /提出/ }));
    const dialog = await screen.findByRole('alertdialog');
    const message = dialog.textContent;
    await user.click(screen.getByRole('button', { name: /閉じる/ }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    return message;
  };

  expect(await submit('9')).toContain('あと2回');
  expect(await submit('9')).toContain('あと1回');
  expect(await submit('9')).toContain('ステップ実行モードに移ります');
  expect(screen.getByText('ステップ実行モード')).toBeVisible();

  // Full-width digits and surrounding spaces are accepted as in the Java problems.
  expect(await submit(' １ ')).toContain('次のステップに進みます');
  expect(push).not.toHaveBeenCalled();
  expect(await submit('2')).toContain('この問題は完了です。問題一覧ページに戻りますので');
  expect(push).toHaveBeenCalledWith('/public-problems');
}, 30_000);
