import { CsThrow, type ExceptionState, ProgramExit, type Runtime } from './runtime';
import type { NamedType } from './types';
import { CsObject, type Value } from './values';

/** An exception that left an `async void` method, or another one that reaches no caller, and ends the process. */
export class UnhandledAsyncException extends Error {
  constructor(
    readonly thrown: CsThrow,
    /** Whether .NET throws it again where it caught it, which splits its stack trace. */
    readonly isRethrown = false
  ) {
    super('An exception left an async void method');
  }
}

/**
 * The end of the process when Main has returned and the work it left waits for a timer or for nothing, which .NET's
 * thread pool does not keep the process alive for.
 */
export class MainEndedError extends Error {}

/**
 * Whether an error ends the process, skipping the finally blocks it passes, as `Environment.Exit` does, or as a
 * deadlock does, whose blocked thread never leaves its wait.
 */
export function endsProcess(error: unknown): boolean {
  return (
    error instanceof ProgramExit ||
    error instanceof UnhandledAsyncException ||
    error instanceof MainEndedError ||
    error instanceof DeadlockError
  );
}

/** The Task object of a task's state, which the state remembers for `WhenAny`. */
export function taskObject(type: NamedType, state: TaskState): CsObject {
  if (state.object) return state.object;
  const object = new CsObject(type, []);
  object.native = state;
  state.object = object;
  return object;
}

/**
 * A wait nested above another that has ended, which .NET's blocked thread would leave, but which the single scheduler
 * can leave only after the nested one ends.
 */
export class BuriedWaitError extends Error {}

/** A wait that no task, queued work, or timer can ever end, which stops the run as a runtime error. */
export class DeadlockError extends Error {
  constructor() {
    super('デッドロックが起きました。すべてのスレッドやタスクが待ったままで、どれも先に進めません。');
    this.name = 'DeadlockError';
  }
}

/** The state of a Task: pending until it completes with a result, faults with exceptions, or is canceled. */
export class TaskState {
  status: 'pending' | 'completed' | 'faulted' | 'canceled' = 'pending';
  /** The `TaskStatus` a pending task shows: `WaitingForActivation`, or `Created`, `WaitingToRun`, `Running` for work. */
  pendingStatus: number = TASK_STATUS.waitingForActivation;
  result: Value;
  /** The exceptions of a faulted task: its own, or for `WhenAll` each faulted task's in the order they faulted. */
  exceptions: CsThrow[] = [];
  /** The OperationCanceledException that canceled the task, which `await` rethrows; without one it makes its own. */
  cancellation: CsThrow | undefined;
  /** The source of the CancellationToken the task was created with or canceled by, if any. */
  token: CsObject | undefined;
  /** The Task object, which `WhenAny` returns. */
  object: CsObject | undefined;
  /** The state object given to the task's work, which `AsyncState` returns. */
  asyncState: Value;
  /**
   * Where the continuations run when the task ends: on the thread that ends it, unless this queues them, as .NET
   * queues those of a `Task.Delay` that its token cancels.
   */
  runContinuation: ((run: () => void) => void) | undefined;
  private continuations: (() => void)[] = [];

  /** The exception that `await` and `GetResult` throw: the first one. */
  get firstThrown(): CsThrow {
    return this.exceptions[0];
  }

  get isDone(): boolean {
    return this.status !== 'pending';
  }

  /** Runs a continuation when the task is done: at once when it is, or when it completes or faults. */
  whenDone(run: () => void): void {
    if (this.isDone) run();
    else this.continuations.push(run);
  }

  complete(result: Value): boolean {
    if (this.isDone) return false;
    this.status = 'completed';
    this.result = result;
    this.runContinuations();
    return true;
  }

  fault(exceptions: CsThrow[]): boolean {
    if (this.isDone) return false;
    this.status = 'faulted';
    this.exceptions = exceptions;
    this.runContinuations();
    return true;
  }

  cancel(token: CsObject | undefined, cancellation?: CsThrow): boolean {
    if (this.isDone) return false;
    this.status = 'canceled';
    this.token = token;
    this.cancellation = cancellation;
    this.runContinuations();
    return true;
  }

  /** Settles the task as another one ended, as a task that wraps or unwraps it does. */
  settleAs(other: TaskState): boolean {
    if (other.status === 'faulted') return this.fault(other.exceptions);
    if (other.status === 'canceled') return this.cancel(other.token, other.cancellation);
    return this.complete(other.result);
  }

  /**
   * Runs the continuations in the order they were registered, on the thread that completes the task, as .NET runs an
   * `await`'s continuation inline when nothing asks it to run asynchronously.
   */
  private runContinuations(): void {
    const continuations = this.continuations;
    this.continuations = [];
    for (const run of continuations) {
      if (this.runContinuation) this.runContinuation(run);
      else run();
    }
  }
}

export const TASK_STATUS = {
  created: 0,
  waitingForActivation: 1,
  waitingToRun: 2,
  running: 3,
  ranToCompletion: 5,
  canceled: 6,
  faulted: 7,
} as const;

/** The state of an OperationCanceledException: the source of its token, and the task of a TaskCanceledException. */
export interface CancellationExceptionState extends ExceptionState {
  token?: CsObject | undefined;
  task?: CsObject | undefined;
}

/** Whether an exception is an OperationCanceledException, which cancels an async method's task instead of faulting it. */
export function isCancellationException(exception: CsObject): boolean {
  for (let type: NamedType | undefined = exception.type; type; type = type.symbol.baseType)
    if (type.symbol.fullName === 'System.OperationCanceledException') return true;
  return false;
}

export function cancellationTokenOf(exception: CsObject): CsObject | undefined {
  return (exception.native as CancellationExceptionState).token;
}

/** A new TaskCanceledException for a canceled task, which `Wait()` wraps and an `await` without a cause throws. */
export function taskCanceledException(runtime: Runtime, state: TaskState): CsThrow {
  const exception = runtime.createException('System.Threading.Tasks.TaskCanceledException', undefined);
  const native = exception.native as CancellationExceptionState;
  native.token = state.token;
  native.task = state.object;
  return new CsThrow(exception);
}

/** What `await` and `GetResult()` throw for a task that did not complete: its first exception, or its cancellation. */
export function awaitedFailure(runtime: Runtime, state: TaskState): CsThrow | undefined {
  if (state.status === 'faulted') return new CsThrow(state.firstThrown.exception);
  if (state.status === 'canceled')
    return state.cancellation ? new CsThrow(state.cancellation.exception) : taskCanceledException(runtime, state);
  return undefined;
}

/** What `Wait()` and `Result` wrap in an AggregateException: a faulted task's exceptions, or a new cancellation. */
export function blockingFailures(runtime: Runtime, state: TaskState): CsThrow[] {
  if (state.status === 'canceled') return [taskCanceledException(runtime, state)];
  return state.exceptions;
}

export interface Timer {
  due: number;
  /** The number of timers set before it, which orders timers due at the same time. */
  order: number;
  run: () => void;
  isCanceled?: true;
}

/**
 * The deterministic scheduler of a run's tasks. .NET runs `Task.Run` work and the continuations after a `Task.Delay`
 * on thread-pool threads at once; here there is one thread, so queued work runs in the order it was queued whenever
 * the running code waits (an `await` of an unfinished task, `Wait()`, `Result`) or ends, and timers fire in the order of
 * a virtual clock, which jumps to the earliest one when nothing else can run. When neither can run, it is a deadlock.
 */
export class TaskScheduler {
  /** The virtual time in milliseconds, which only timers advance. */
  now = 0;
  private readonly ready: (() => void)[] = [];
  /** The timers that have not fired, as a binary heap whose first timer is the one due first, the one set first of ties. */
  private readonly timers: Timer[] = [];
  private timerCount = 0;
  /** Whether Main has returned, after which a wait that needs a timer or never ends ends the process. */
  private isAfterMain = false;
  /** The conditions of the blocking waits in progress, each nested in the ones before it. */
  private readonly waits: (() => boolean)[] = [];
  /**
   * Whether the run has made a task, after which no turtle is collected: what a task's pending work keeps reachable
   * depends on .NET's thread pool and state machines.
   */
  hasMadeTask = false;

  constructor(private readonly spend: () => void) {}

  newTask(): TaskState {
    this.hasMadeTask = true;
    return new TaskState();
  }

  queue(run: () => void): void {
    this.ready.push(run);
  }

  delay(milliseconds: number, run: () => void): Timer {
    const timer: Timer = { due: this.now + milliseconds, order: this.timerCount++, run };
    const { timers } = this;
    let index = timers.length;
    timers.push(timer);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!firesBefore(timer, timers[parent])) break;
      timers[index] = timers[parent];
      index = parent;
    }
    timers[index] = timer;
    return timer;
  }

  /** Cancels a timer that has not fired, so that it neither runs nor moves the clock. */
  cancelTimer(timer: Timer): void {
    timer.isCanceled = true;
  }

  /**
   * The clock that Stopwatch, Environment.TickCount, and DateTime.Now read, in milliseconds: the real time plus the
   * virtual time that timers skipped, so that it advances at least as far as a program waited.
   */
  clock(): number {
    return performance.now() + this.now;
  }

  /**
   * Runs queued work and timers until `isDone` holds, as a thread blocked on a task waits for the others. A wait runs the
   * others on its own stack, so when only timers or nothing remain while a wait it is nested in has ended, the order or
   * the deadlock differs from .NET's, whose blocked thread would go on first (BuriedWaitError).
   */
  runUntil(isDone: () => boolean): void {
    this.waits.push(isDone);
    try {
      this.runWaiting(isDone);
    } finally {
      this.waits.pop();
    }
  }

  // code-gauge-allow functionCognitiveComplexity -- Runs ready work, else reports each way waiting cannot go on (buried wait, main ended, deadlock), else advances to the earliest timer.
  private runWaiting(isDone: () => boolean): void {
    while (!isDone()) {
      this.spend();
      const next = this.ready.shift();
      if (next) {
        next();
        continue;
      }
      if (this.waits.slice(0, -1).some((outer) => outer())) throw new BuriedWaitError();
      if (this.isAfterMain) throw new MainEndedError();
      const timer = this.nextTimer();
      if (!timer) throw new DeadlockError();
      this.now = Math.max(this.now, timer.due);
      timer.run();
    }
  }

  /** Removes and returns the timer due first that is not canceled. */
  private nextTimer(): Timer | undefined {
    for (let first = removeFirst(this.timers); first; first = removeFirst(this.timers)) {
      if (!first.isCanceled) return first;
    }
    return undefined;
  }

  /**
   * Runs the queued work, and the work it queues, as the end of `Main` does, leaving the timers that have not fired: a
   * wait in that work that needs a timer or that nothing ends ends the process instead (MainEndedError).
   */
  runReady(): void {
    this.isAfterMain = true;
    try {
      for (let next = this.ready.shift(); next; next = this.ready.shift()) {
        this.spend();
        next();
      }
    } catch (error) {
      if (!(error instanceof MainEndedError)) throw error;
    }
  }
}

/** Removes the first timer of a heap of timers, keeping the rest a heap. */
function removeFirst(timers: Timer[]): Timer | undefined {
  const first = timers[0];
  const last = timers.pop();
  if (!last || timers.length === 0) return first;
  let index = 0;
  for (let child = 1; child < timers.length; child = 2 * index + 1) {
    if (child + 1 < timers.length && firesBefore(timers[child + 1], timers[child])) child++;
    if (!firesBefore(timers[child], last)) break;
    timers[index] = timers[child];
    index = child;
  }
  timers[index] = last;
  return first;
}

function firesBefore(timer: Timer, other: Timer): boolean {
  return timer.due < other.due || (timer.due === other.due && timer.order < other.order);
}
