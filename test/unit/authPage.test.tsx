import { renderToReadableStream } from 'react-dom/server';
import { expect, test } from 'vitest';

import AuthPage from '../../src/app/auth/[[...path]]/page';

test('a direct visit to the auth page renders without a server error', async () => {
  const errors: unknown[] = [];
  const stream = await renderToReadableStream(<AuthPage />, {
    onError(error) {
      errors.push(error);
    },
  });
  await new Response(stream).text();
  expect(errors).toEqual([]);
});
