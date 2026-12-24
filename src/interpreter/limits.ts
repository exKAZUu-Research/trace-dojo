/** Stops a program that exceeds a limit the learner cannot catch. */
export class ExecutionLimitError extends Error {
  constructor(readonly limit: 'operations' | 'time' | 'output' | 'storage' | 'trace') {
    super(`Execution limit exceeded: ${limit}`);
    this.name = 'ExecutionLimitError';
  }
}

/**
 * Whether the host JavaScript engine ran out of call stack, which recursive interpreters can hit in a browser worker
 * before reaching {@link LIMITS.maxCallDepth}. V8 and JavaScriptCore throw a `RangeError` mentioning the call stack,
 * while SpiderMonkey throws `InternalError: too much recursion`.
 */
export function isHostStackOverflow(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  try {
    if (error instanceof RangeError) return /call stack/i.test(error.message);
    return error.name === 'InternalError' && /too much recursion/i.test(error.message);
  } catch {
    // Reading the error's properties overflowed again, so the stack is exhausted.
    return true;
  }
}

/** Bounds every run, since a learner's program must not hang the page that grades it. */
export const LIMITS = {
  maxOperations: 1_000_000,
  maxMilliseconds: 2000,
  /**
   * Upper bound on call depth; recursive interpreters on a browser worker's smaller host stack may hit
   * {@link isHostStackOverflow} earlier and report the language's stack-overflow error.
   */
  maxCallDepth: 512,
  /** The total number of array elements and object fields allocated while running. */
  maxSlots: 1_000_000,
  /** The cumulative cost of the trace nodes and text of a C++ or Rust model program, and of one C# snapshot. */
  maxTraceSize: 12_000_000,
  /**
   * The cumulative size budget for Dart trace entries and text, which lets a 500-element list change its value and
   * reference views at each of {@link MAX_TRACE_ITEMS} steps.
   */
  maxDartTraceSize: 100_000_000,
  /**
   * The cumulative cost of a C# model program's trace nodes, whose items show each array as both values and references:
   * it lets a 10x10 array change at each of {@link MAX_TRACE_ITEMS} steps.
   */
  maxCSharpTraceSize: 300_000_000,
  /** The length of one string built while running; building strings also costs operations, which bounds the rest. */
  maxStringLength: 1_000_000,
  /** The total length of what a run writes to standard output and standard error. */
  maxOutputLength: 100_000,
  /** The total length of what a run writes to files, including its input files. */
  maxStoredLength: 1_000_000,
  /**
   * The total bcrypt work (the sum of 2^cost) of a PHP run: six hashes at PHP's default cost 12. bcrypt is slow by
   * design (about 0.2 seconds or more per cost-12 hash), so its time counts against this budget instead of
   * `maxMilliseconds`, which keeps the number of hashes a run may do the same on every machine.
   */
  maxBcryptWork: 6 * 2 ** 12,
};
// An operation may stand for a slow native call (e.g., a search of a long list), so a larger interval lets a program
// of such calls run seconds past the deadline.
const OPERATIONS_PER_CLOCK_CHECK = 16;

/** Counts the operations of one run against {@link LIMITS}. */
export class ExecutionBudget {
  private operations = 0;

  /** The operations charged so far. */
  get spent(): number {
    return this.operations;
  }

  private nextClockCheck = OPERATIONS_PER_CLOCK_CHECK;
  private deadline: number;

  constructor(
    maxMilliseconds = LIMITS.maxMilliseconds,
    private readonly maxOperations = LIMITS.maxOperations
  ) {
    this.deadline = performance.now() + maxMilliseconds;
  }

  get remainingMilliseconds(): number {
    return Math.max(0, Math.ceil(this.deadline - performance.now()));
  }

  spend(cost = 1): void {
    if (!Number.isFinite(cost)) throw new ExecutionLimitError('operations');
    // A negative charge (such as a scan over an empty range computed backward) must never refill the budget.
    this.operations += Math.max(cost, 0);
    if (this.operations > this.maxOperations) throw new ExecutionLimitError('operations');
    // A charge for many operations at once (e.g., scanning a long string) may stand for slow native work, so it
    // checks the clock at once; single operations check it periodically.
    if (cost === 1 && this.operations < this.nextClockCheck) return;
    this.nextClockCheck = this.operations + OPERATIONS_PER_CLOCK_CHECK;
    this.checkClock();
  }

  /** Stops the run if its time is up, after native work that may take long without charging operations. */
  checkClock(): void {
    if (performance.now() > this.deadline) throw new ExecutionLimitError('time');
  }

  /** Runs `work` within at most `milliseconds` more, a part of the run with a time limit of its own. */
  withinMilliseconds<T>(milliseconds: number, work: () => T): T {
    const saved = this.deadline;
    this.deadline = Math.min(saved, performance.now() + milliseconds);
    try {
      return work();
    } finally {
      this.deadline = saved;
    }
  }

  /**
   * Runs `work`, which the grader does for itself rather than for the program (such as parsing a library's source once
   * per process), so that its time does not count against the program's.
   */
  excludingTime<T>(work: () => T): T {
    const start = performance.now();
    try {
      return work();
    } finally {
      this.deadline += performance.now() - start;
    }
  }
}

/** Model programs are trusted but must not hang a page through an accidental unbounded loop. */
export const MAX_TRACE_ITEMS = 10_000;
