import { readFileSync } from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { z } from 'zod';

import { executeProgram, type ProgrammingLanguage } from '../../src/interpreter/program';

const OSS_DIR = path.join(import.meta.dirname, '..', 'fixtures', 'oss');

const LANGUAGES: Record<string, ProgrammingLanguage> = {
  '.c': 'c',
  '.cc': 'cpp',
  '.cpp': 'cpp',
  '.cs': 'csharp',
  '.dart': 'dart',
  '.go': 'go',
  '.hs': 'haskell',
  '.java': 'java',
  '.js': 'javascript',
  '.kt': 'kotlin',
  '.php': 'php',
  '.py': 'python',
  '.rb': 'ruby',
  '.rs': 'rust',
  '.sh': 'bash',
  '.ts': 'typescript',
  '.zig': 'zig',
};

/** Real-world programs, pinned to a commit and fetched when the test runs instead of being kept in this repository. */
const ossPrograms = z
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

// The interpreters' clock stands still here, so that the program, not the load of the host, decides each one.
beforeEach(() => {
  vi.spyOn(performance, 'now').mockReturnValue(0);
});
afterEach(() => {
  vi.restoreAllMocks();
});

// Each `.out` file holds what the language's reference implementation printed for the program, followed by a line
// `[uncaught] <message>` when an uncaught exception ended it.
test.each(ossPrograms.map((program) => [`${program.repository}/${program.path}`, program] as const))(
  '%s prints what its reference implementation prints',
  { timeout: 60_000 },
  async (name, program) => {
    const language = LANGUAGES[path.extname(program.path)];
    if (!language) throw new Error(`${name}: no interpreter runs ${path.extname(program.path)} files`);
    const execution = executeProgram(language, await fetchProgram(program));
    if (execution.kind !== 'executed') throw new Error(`${name} did not run: ${JSON.stringify(execution)}`);
    const uncaught = execution.uncaughtException ? `[uncaught] ${execution.uncaughtException}\n` : '';
    expect(execution.stdout + uncaught).toBe(readFileSync(path.join(OSS_DIR, `${program.name}.out`), 'utf8'));
  }
);

async function fetchProgram({ repository, commit, path: filePath }: (typeof ossPrograms)[number]): Promise<string> {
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
