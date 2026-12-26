import { usePathname } from 'next/navigation';
import { renderToReadableStream } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import AuthPage from '../../src/app/auth/[[...path]]/page';
import { Providers } from '../../src/components/organisms/Providers';

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(),
  useRouter: () => ({}),
}));

test.each(['/auth', '/auth/reset-password'])('a direct visit to %s renders without a server error', async (path) => {
  vi.mocked(usePathname).mockReturnValue(path);
  const errors: unknown[] = [];
  const stream = await renderToReadableStream(
    <Providers>
      <AuthPage />
    </Providers>,
    {
      onError(error) {
        errors.push(error);
      },
    }
  );
  await new Response(stream).text();
  expect(errors).toEqual([]);
});
