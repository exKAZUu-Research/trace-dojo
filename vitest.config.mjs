import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

import { SlowFirstSequencer } from './test/helpers/slowFirstSequencer.mts';

export default defineConfig({
  test: {
    setupFiles: ['./test/helpers/setup.ts'],
    // Interpreter tests are CPU-bound, and the same test takes up to 4 times as long on a GitHub-hosted runner as on a
    // developer machine, with a 1.8-fold spread between runners, so a deadline near a test's usual duration fails it at
    // random.
    testTimeout: 120_000,
    // A developer machine runs other work too, while a CI runner has nothing else to do.
    maxWorkers: process.env.CI ? '100%' : '50%',
    sequence: { sequencer: SlowFirstSequencer },
    // The interpreters recurse as deeply as the programs they run, up to their own call depth limit.
    execArgv: ['--stack-size=4000'],
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('src', import.meta.url)) },
  },
});
