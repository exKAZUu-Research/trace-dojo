import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';

import { z } from 'zod';

import { type ReplayInput, restoreSessions } from './restoreSessions';

const { values } = parseArgs({
  options: {
    database: { type: 'string' },
    checkout: { type: 'string' },
    revision: { type: 'string' },
    from: { type: 'string' },
    until: { type: 'string' },
    apply: { type: 'boolean', default: false },
  },
});
const options = z
  .object({
    database: z.string().min(1),
    checkout: z.string().min(1),
    revision: z.string().regex(/^[0-9a-f]{40}$/),
    from: z.iso.datetime({ offset: true }),
    until: z.iso.datetime({ offset: true }),
    apply: z.boolean(),
  })
  .parse(values);
const window = { from: Date.parse(options.from), until: Date.parse(options.until) };
if (window.from >= window.until) throw new Error('Expected from < until');
const checkout = realpathSync(options.checkout);
function git(...args: string[]): string {
  return execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
}
if (
  git('rev-parse', '--show-toplevel') !== checkout ||
  git('rev-parse', 'HEAD') !== options.revision ||
  git('status', '--porcelain')
)
  throw new Error('Expected a clean checkout of the supplied deployment revision');
const db = new DatabaseSync(realpathSync(options.database), { readOnly: !options.apply });
try {
  const rows = await restoreSessions(db, window, options.apply, replay);
  console.log(
    JSON.stringify({ revision: options.revision, from: options.from, until: options.until, apply: options.apply, rows })
  );
  if (rows.some((r) => r.status === 'conflict' || r.status === 'unresolved')) process.exitCode = 2;
} finally {
  db.close();
}

async function replay(rows: ReplayInput[]): Promise<unknown[]> {
  const child = Bun.spawn([process.execPath, resolve(import.meta.dir, 'replay.ts')], {
    cwd: checkout,
    stdin: new Blob([JSON.stringify(rows)]),
    stdout: 'pipe',
    stderr: 'inherit',
  });
  const [body, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  if (code !== 0) throw new Error('Legacy replay worker failed');
  return z.array(z.unknown()).parse(JSON.parse(body));
}
