import { readFileSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

export const OSS_DIR = path.join(import.meta.dirname, '..', 'fixtures', 'oss');

/** Real-world programs, pinned to a commit and fetched when a test runs instead of being kept in this repository. */
export const ossPrograms = z
  .array(
    z.strictObject({
      name: z.string().regex(/^\w+$/),
      repository: z.string().regex(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/),
      // A commit ID, unlike a tag or a branch, always names the same content.
      commit: z.string().regex(/^[\da-f]{40}$/),
      // A `..` segment would let the URL leave the commit.
      path: z.string().refine((value) => value.split('/').every((segment) => !['', '.', '..'].includes(segment))),
      license: z.string(),
    })
  )
  .parse(JSON.parse(readFileSync(path.join(OSS_DIR, 'manifest.json'), 'utf8')));

export type OssProgram = (typeof ossPrograms)[number];

export async function fetchOssProgram({ repository, commit, path: filePath }: OssProgram): Promise<string> {
  const url = `${repository}/raw/${commit}/${filePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')}`;
  for (let attempt = 1; ; attempt++) {
    // The deadline covers the body too: a stalled download counts as an unreachable host.
    const outcome = await fetch(url, { signal: AbortSignal.timeout(15_000) })
      .then(async (response) => (response.ok ? { text: await response.text() } : response.status))
      .catch(() => 'unreachable' as const);
    if (typeof outcome === 'object') return outcome.text;
    // A missing file is an answer; only an unreachable or overloaded host is worth another attempt.
    const retryable = outcome === 'unreachable' || outcome === 429 || outcome >= 500;
    if (!retryable || attempt === 3) throw new Error(`${url}: ${outcome}`);
    await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
  }
}
