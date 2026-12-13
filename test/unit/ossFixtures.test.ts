import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from 'vitest';
import { z } from 'zod';

const OssDir = path.join(import.meta.dirname, '..', 'fixtures', 'oss');
const ManifestName = 'manifest.json';

// Each of these permits keeping a verbatim copy in this repository with its license text beside it.
const VendorableLicenses = new Set([
  '0BSD',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'BSL-1.0',
  'CC0-1.0',
  'ISC',
  'MIT',
  'Unlicense',
  'Zlib',
]);

const manifest = z
  .array(
    z.strictObject({
      file: z.string(),
      // A commit ID, unlike a tag or a branch, always names the same content.
      repository: z.string().regex(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/),
      commit: z.string().regex(/^[\da-f]{40}$/),
      path: z.string(),
      license: z.string(),
      // A license text is a copy too: of the file at `path` in the same commit.
      licenseFiles: z.array(z.strictObject({ file: z.string().regex(/^LICENSES\/[^/]+$/), path: z.string() })).min(1),
    })
  )
  .parse(JSON.parse(readFileSync(path.join(OssDir, ManifestName), 'utf8')));

test('the manifest lists every OSS fixture', () => {
  const files = readdirSync(OssDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== ManifestName)
    .map((entry) => entry.name);
  // Beside each program, `<file>.out` holds what the reference implementation prints for it.
  const listed = manifest.flatMap((entry) => [entry.file, `${entry.file}.out`]);
  expect(listed.toSorted()).toEqual(files.toSorted());
});

test.each(manifest)(
  '$file and its license text are what its origin publishes under a vendorable license',
  { timeout: 60_000 },
  async (entry) => {
    expect(entry.license.split(' OR ').some((license) => VendorableLicenses.has(license))).toBe(true);
    for (const copy of [{ file: entry.file, path: entry.path }, ...entry.licenseFiles]) {
      const published = await fetchPublishedFile(`${entry.repository}/raw/${entry.commit}/${copy.path}`);
      expect(readFileSync(path.join(OssDir, copy.file)).equals(published), copy.file).toBe(true);
    }
  }
);

async function fetchPublishedFile(url: string): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url).catch(() => {});
    if (response?.ok) return Buffer.from(await response.arrayBuffer());
    // A missing file is an answer; only an unreachable or overloaded host is worth another attempt.
    const retryable = !response || response.status === 429 || response.status >= 500;
    if (!retryable || attempt === 5) throw new Error(`${url}: ${response ? response.status : 'unreachable'}`);
    await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
  }
}
