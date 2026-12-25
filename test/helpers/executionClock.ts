import { beforeEach, onTestFinished, vi } from 'vitest';

import { LIMITS } from '../../src/interpreter/limits';

export function useStillExecutionClock(): void {
  beforeEach(stopExecutionClock);
}

/** Keeps the time limit out of a test that the other limits decide, so that a slow machine does not fail it. */
export function stopExecutionClock(): void {
  vi.useFakeTimers({ toFake: ['performance'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
}

/**
 * Makes the time limit follow the speed of the machine in a test that needs it to catch slow algorithms: each run of the
 * test may take `factor` times the CPU time of `reference`, a run in the same language.
 */
export function createRelativeTimeLimit(reference: () => void): (factor: number) => void {
  let referenceMilliseconds: number | undefined;
  return (factor) => {
    const { maxMilliseconds } = LIMITS;
    onTestFinished(() => {
      LIMITS.maxMilliseconds = maxMilliseconds;
    });
    if (referenceMilliseconds === undefined) {
      LIMITS.maxMilliseconds = 25_000;
      // The first run is slower, since the engine has not compiled the interpreter yet.
      reference();
      const start = performance.now();
      reference();
      referenceMilliseconds = performance.now() - start;
    }
    LIMITS.maxMilliseconds = factor * referenceMilliseconds;
  };
}
