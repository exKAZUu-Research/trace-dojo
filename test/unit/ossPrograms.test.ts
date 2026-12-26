import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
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
const ossProgramSchema = z.array(
  z.strictObject({
    name: z.string().regex(/^\w+$/),
    repository: z.string().regex(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/),
    // A commit ID, unlike a tag or a branch, always names the same content.
    commit: z.string().regex(/^[\da-f]{40}$/),
    // A `..` segment would let the URL leave the commit.
    path: z.string().refine((value) => value.split('/').every((segment) => !['', '.', '..'].includes(segment))),
    license: z.string(),
    stdin: z.string().optional(),
    stderr: z.string().optional(),
    files: z.record(z.string(), z.string()).optional(),
    finalFiles: z.record(z.string(), z.string()).optional(),
  })
);

type OssProgram = z.infer<typeof ossProgramSchema>[number];

const ossPrograms = readOssManifest(OSS_DIR);

// The interpreters' clock stands still here, so that the program, not the load of the host, decides each one.
beforeEach(() => {
  vi.spyOn(performance, 'now').mockReturnValue(0);
});
afterEach(() => {
  vi.restoreAllMocks();
});

test('every file under test/fixtures/oss is accounted for by manifest.json', () => {
  expect(findUnlistedOssFiles(OSS_DIR)).toEqual([]);
});

test('manifest inventory reports unlisted files and ignores gitignored or deleted ones', () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'oss-fixtures-'));
  try {
    const repoDir = path.join(tempDir, 'repo');
    const fixtureDir = path.join(repoDir, 'fixtures');
    const emptyHome = path.join(tempDir, 'home');
    const emptyFile = path.join(tempDir, 'empty');
    mkdirSync(fixtureDir, { recursive: true });
    mkdirSync(emptyHome);
    writeFileSync(emptyFile, '');
    // Isolate the synthetic repository from all caller Git config, templates, and global ignore files.
    for (const key of Object.keys(process.env)) {
      if (key.startsWith('GIT_') && key !== 'GIT_EXEC_PATH') vi.stubEnv(key, undefined);
    }
    vi.stubEnv('HOME', emptyHome);
    vi.stubEnv('XDG_CONFIG_HOME', emptyHome);
    vi.stubEnv('GIT_CONFIG_GLOBAL', emptyFile);
    vi.stubEnv('GIT_CONFIG_SYSTEM', emptyFile);
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');

    runGit(repoDir, ['init', '-q', '--template=']);
    writeFileSync(path.join(repoDir, '.gitignore'), '.DS_Store\n');

    writeFileSync(path.join(fixtureDir, 'manifest.json'), '[]\n');
    expect(findUnlistedOssFiles(fixtureDir)).toEqual([]);

    writeFileSync(
      path.join(fixtureDir, 'manifest.json'),
      JSON.stringify([
        {
          name: 'sample',
          repository: 'https://github.com/example/repo',
          commit: '0123456789abcdef0123456789abcdef01234567',
          path: 'main.cpp',
          license: 'MIT',
        },
      ])
    );
    writeFileSync(path.join(fixtureDir, 'sample.out'), 'ok\n');
    writeFileSync(path.join(fixtureDir, '.DS_Store'), '');
    writeFileSync(path.join(fixtureDir, 'deleted.out'), '');
    runGit(repoDir, ['add', 'fixtures/manifest.json', 'fixtures/sample.out', 'fixtures/deleted.out']);
    rmSync(path.join(fixtureDir, 'deleted.out'));
    expect(findUnlistedOssFiles(fixtureDir)).toEqual([]);

    writeFileSync(path.join(fixtureDir, 'extra.cpp'), 'int main() {}\n');
    writeFileSync(path.join(fixtureDir, 'orphan.out'), '');
    writeFileSync(path.join(fixtureDir, '.hidden'), '');
    writeFileSync(path.join(fixtureDir, 'テスト.cpp'), 'int main() {}\n');
    symlinkSync(path.join(repoDir, 'missing-target'), path.join(fixtureDir, 'dangling.cpp'));
    symlinkSync(path.join(repoDir, 'missing-target'), path.join(fixtureDir, 'tracked_dangling.cpp'));
    runGit(repoDir, ['add', 'fixtures/tracked_dangling.cpp']);
    mkdirSync(path.join(fixtureDir, 'LICENSES'));
    writeFileSync(path.join(fixtureDir, 'LICENSES', 'MIT.txt'), '');

    expect(findUnlistedOssFiles(fixtureDir)).toEqual(
      [
        '.hidden',
        'LICENSES/MIT.txt',
        'dangling.cpp',
        'extra.cpp',
        'orphan.out',
        'tracked_dangling.cpp',
        'テスト.cpp',
      ].toSorted()
    );
  } finally {
    vi.unstubAllEnvs();
    rmSync(tempDir, { recursive: true, force: true });
  }
});

// Each `.out` file holds what the language's reference implementation printed for the program, followed by a line
// `[uncaught] <message>` when an uncaught exception ended it.
test.each(ossPrograms.map((program) => [`${program.repository}/${program.path}`, program] as const))(
  '%s prints what its reference implementation prints',
  { timeout: 60_000 },
  async (name, program) => {
    const language = LANGUAGES[path.extname(program.path)];
    if (!language) throw new Error(`${name}: no interpreter runs ${path.extname(program.path)} files`);
    const execution = executeProgram(language, await fetchProgram(program), {
      files: program.files,
      stdin: program.stdin,
    });
    if (execution.kind !== 'executed') throw new Error(`${name} did not run: ${JSON.stringify(execution)}`);
    const uncaught = execution.uncaughtException ? `[uncaught] ${execution.uncaughtException}\n` : '';
    expect(execution.stdout + uncaught).toBe(readFileSync(path.join(OSS_DIR, `${program.name}.out`), 'utf8'));
    if (program.stderr !== undefined) expect(execution.stderr).toBe(program.stderr);
    if (program.finalFiles !== undefined) expect(execution.finalFiles).toEqual(program.finalFiles);
  }
);

function findUnlistedOssFiles(ossDir: string): string[] {
  const allowed = new Set(['manifest.json', ...readOssManifest(ossDir).map((program) => `${program.name}.out`)]);
  return listGitFiles(ossDir).filter((file) => !allowed.has(file));
}

function readOssManifest(ossDir: string): OssProgram[] {
  return ossProgramSchema.parse(JSON.parse(readFileSync(path.join(ossDir, 'manifest.json'), 'utf8')));
}

function listGitFiles(dir: string): string[] {
  const present = runGitLsFiles(dir, ['--cached', '--others', '--exclude-standard']);
  // Exclude unstaged working-tree deletions via Git rather than `stat()` so dangling symlinks stay listed.
  const deleted = new Set(runGitLsFiles(dir, ['--deleted']));
  return [...new Set(present)].filter((file) => !deleted.has(file)).toSorted();
}

function runGitLsFiles(dir: string, args: string[]): string[] {
  return runGit(dir, ['ls-files', '-z', ...args, '--', '.'])
    .split('\0')
    .filter(Boolean);
}

function runGit(cwd: string, args: string[]): string {
  // Drop hook-inherited repo pointers so `cwd` always selects the repository.
  const { GIT_COMMON_DIR: _, GIT_DIR: __, GIT_INDEX_FILE: ___, GIT_WORK_TREE: ____, ...env } = process.env;
  return execFileSync('git', args, { cwd, encoding: 'utf8', env });
}

async function fetchProgram({ repository, commit, path: filePath }: OssProgram): Promise<string> {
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
