import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { chromium } from 'playwright';
import { expect, test } from 'vitest';

import { problems } from '../../src/problems/catalog/java/tuBeginner2/01-references/problems';

test('the production worker traces the first Java references exercise', { timeout: 600_000 }, async () => {
  mkdirSync('.tmp', { recursive: true });
  const directory = mkdtempSync('.tmp/production-worker-');
  try {
    buildWorkerPage(directory);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.route('http://localhost/**', (route) => {
        const { pathname } = new URL(route.request().url());
        return route.fulfill({ path: path.join(directory, 'out', pathname === '/' ? 'index.html' : pathname) });
      });
      await page.goto('http://localhost/');
      await page.waitForFunction(() => 'createRunner' in globalThis);
      const turtles = await page.evaluate(async (source) => {
        const trace = await globalThis.createRunner().traceProgram('java', source, source);
        return trace.finalTurtles;
      }, problems.multiObject1.program);
      expect(turtles).toMatchObject([
        { x: 1, y: 2, dir: 'E' },
        { x: 3, y: 4, dir: 'W' },
      ]);
    } finally {
      await browser.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function buildWorkerPage(directory: string): void {
  mkdirSync(path.join(directory, 'app'));
  writeFileSync(
    path.join(directory, 'next.config.ts'),
    `
import config from '../../next.config';
export default { ...config, output: 'export' };
`
  );
  writeFileSync(
    path.join(directory, 'app/layout.js'),
    `
export default function Layout({ children }) {
  return <html><body>{children}</body></html>;
}
`
  );
  writeFileSync(
    path.join(directory, 'app/page.js'),
    `
'use client';
import { getBrowserProblemRunner } from '../../../src/problems/browserProblemRunner';
globalThis.createRunner = getBrowserProblemRunner;
export default function Page() { return null; }
`
  );
  execFileSync('node', ['node_modules/next/dist/bin/next', 'build', directory], {
    env: { ...process.env, NODE_ENV: 'production' },
    stdio: 'inherit',
  });
}
