import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from 'vitest';
import { z } from 'zod';

const OssDir = path.join(import.meta.dirname, '..', 'fixtures', 'oss');
const ManifestName = 'manifest.json';
// Holds the license texts and notices of the fixtures, which no check here reads.
const LicenseDir = 'LICENSES';

const manifest = z
  .array(
    z.strictObject({
      file: z.string(),
      repository: z.string().regex(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/),
      // A commit ID, unlike a tag or a branch, always names the same content.
      commit: z.string().regex(/^[\da-f]{40}$/),
      path: z.string(),
      license: z.string(),
    })
  )
  .parse(JSON.parse(readFileSync(path.join(OssDir, ManifestName), 'utf8')));

test('the manifest lists every OSS fixture', () => {
  const files = readdirSync(OssDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => path.relative(OssDir, path.join(entry.parentPath, entry.name)).replaceAll(path.sep, '/'))
    .filter((name) => !name.startsWith(`${LicenseDir}/`) && name !== ManifestName);
  // Beside each program, `<file>.out` holds what the reference implementation prints for it.
  const listed = manifest.flatMap((entry) => [entry.file, `${entry.file}.out`]);
  expect(listed.toSorted()).toEqual(files.toSorted());
});

test.each(manifest)('$file is what its origin publishes', { timeout: 180_000 }, async (entry) => {
  const published = await fetchPublishedFile(entry.repository, entry.commit, entry.path);
  const kept = readFileSync(path.join(OssDir, entry.file));
  expect(withLfLineEndings(kept).equals(withLfLineEndings(published))).toBe(true);
});

// Git stores text files with LF line endings here, so a copy may differ from its origin in line endings alone.
function withLfLineEndings(content: Buffer): Buffer {
  return Buffer.from(content.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');
}

async function fetchPublishedFile(repository: string, commit: string, filePath: string): Promise<Buffer> {
  const url = `${repository}/raw/${commit}/${filePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')}`;
  for (let attempt = 1; ; attempt++) {
    // The deadline covers the body too: a stalled download counts as an unreachable host.
    const outcome = await fetch(url, { signal: AbortSignal.timeout(15_000) })
      .then(async (response) => (response.ok ? Buffer.from(await response.arrayBuffer()) : response.status))
      .catch(() => 'unreachable' as const);
    if (Buffer.isBuffer(outcome)) return outcome;
    // A missing file is an answer; only an unreachable or overloaded host is worth another attempt.
    const retryable = outcome === 'unreachable' || outcome === 429 || outcome >= 500;
    if (!retryable || attempt === 3) throw new Error(`${url}: ${outcome}`);
    await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
  }
}
