import type { Span } from '../ast';
import { Deadlock, isProgramPanic, type RustPanic, UnsupportedAtRun } from '../runtime';
import { type CellBox, ThreadHandle, type Value } from '../values';
import type { NativeContext } from './support';

/**
 * The threads of a run, which run one at a time by a fixed rule, since the interpreter runs one thread of JavaScript:
 * a spawned thread waits until a thread joins it, receives from a channel it may send to, sleeps, or yields, and then
 * the threads waiting run to their ends in the order they were spawned. Threads still waiting when `main` ends never
 * run, as the process ends with `main`.
 */
/** The polls in a row that let nothing run, past which a thread polling above one that could go on is refused. */
const MAX_IDLE_POLLS = 1000;

export class Scheduler {
  private readonly pending = new Map<number, { handle: ThreadHandle; closure: Value; run: () => Value }>();
  private nextId = 2;
  private nextPendingId = this.nextId;
  /** The ids of the threads running, the innermost last; `main` is thread 1. */
  readonly running: number[] = [1];
  /**
   * For each running thread that waits on another below it, whether what it waits for has come: a thread running
   * above one that could go on would, in Rust, let it go on, which threads that run to their ends cannot.
   */
  private readonly waits = new Map<number, () => boolean>();
  /** For each running thread that joins another, the one it joins: the edges of the wait graph a lock's wait reads. */
  private readonly joining = new Map<number, number>();
  /** Whether a thread's panic printed the backtrace note, which a process prints once. */
  panicked = false;
  /** The locks a thread has taken, of which those with holders are held; released ones go when another is taken. */
  private readonly locks = new Set<CellBox>();
  /** The spawned threads that have slept, whose next sleep is a polling loop's. */
  private readonly slept = new Set<number>();
  /** For each thread, its polls in a row that let no thread run while one below it could go on. */
  private readonly idlePolls = new Map<number, number>();

  /** Whether the running thread is a spawned one sleeping for the first time, noting that it has slept. */
  firstSleep(): boolean {
    const current = this.running.at(-1) ?? 1;
    if (current === 1 || this.slept.has(current)) return false;
    this.slept.add(current);
    return true;
  }

  /**
   * Lets the threads waiting run for a sleep or a yield. A thread polling above one that could go on would, in Rust, see
   * that one go on; past a bound on polls that change nothing, it is refused rather than left to spin to the limit.
   */
  poll(ctx: NativeContext): void {
    const current = this.running.at(-1) ?? 1;
    if (this.runAll(ctx) || !this.belowCouldGoOn()) {
      this.idlePolls.delete(current);
      return;
    }
    const idle = (this.idlePolls.get(current) ?? 0) + 1;
    this.idlePolls.set(current, idle);
    if (idle > MAX_IDLE_POLLS) {
      throw new UnsupportedAtRun(
        '途中で待っているスレッドが進むのを sleep や yield_now でくり返し待つことは、この採点環境では使えません。',
        ctx.span
      );
    }
  }

  /** Notes a lock taken, forgetting the released ones, so a lock and what it guards go when their owner drops them. */
  noteLock(cell: CellBox): void {
    for (const held of this.locks) if (held.holders.length === 0) this.locks.delete(held);
    this.locks.add(cell);
  }

  /** Whether the running thread holds a lock, which a thread it started on top of it could only wait for. */
  holdsLock(): boolean {
    const current = this.running.at(-1) ?? 1;
    for (const cell of this.locks) {
      if (cell.holders.length === 0) this.locks.delete(cell);
      else if (cell.holders.includes(current)) return true;
    }
    return false;
  }

  waitUntil(ctx: NativeContext, ready: () => boolean, unsupported: string, blocked: string): void {
    this.waiting(ready, () => {
      while (!ready()) {
        if (this.runNext(ctx)) continue;
        if (this.belowCouldGoOn()) throw new UnsupportedAtRun(unsupported, ctx.span);
        deadlock(ctx, blocked);
      }
    });
  }

  /**
   * Runs `body` as the current thread waiting until `ready`, which the threads it runs meanwhile may make true;
   * `joined` is the thread it waits to end, if it joins one.
   */
  waiting<T>(ready: () => boolean, body: () => T, joined?: number): T {
    const id = this.running.at(-1) ?? 1;
    this.waits.set(id, ready);
    if (joined !== undefined) this.joining.set(id, joined);
    try {
      return body();
    } finally {
      this.waits.delete(id);
      this.joining.delete(id);
    }
  }

  /** Whether `holder` waits, through the threads it joins, for `thread` to end: a cycle no thread can break. */
  waitsFor(holder: number, thread: number): boolean {
    const seen = new Set<number>();
    for (let next = this.joining.get(holder); next !== undefined && !seen.has(next); next = this.joining.get(next)) {
      if (next === thread) return true;
      seen.add(next);
    }
    return false;
  }

  belowCouldGoOn(): boolean {
    return this.running.slice(0, -1).some((id) => this.waits.get(id)?.() === true);
  }

  *pendingClosures(): Iterable<Value> {
    for (const task of this.pending.values()) yield task.closure;
  }

  spawn(closure: Value, run: () => Value, span: Span): ThreadHandle {
    const thread = new ThreadHandle(this.nextId++, span);
    this.pending.set(thread.id, { handle: thread, closure, run });
    return thread;
  }

  /** Runs a thread to its end unless it has run, reporting a panic that ends it as Rust does. */
  run(ctx: NativeContext, thread: ThreadHandle): void {
    if (thread.state === 'running') this.joinRunning(ctx, thread);
    if (thread.state !== 'pending') return;
    const task = this.pending.get(thread.id)!;
    this.pending.delete(thread.id);
    if (this.pending.size === 0) this.nextPendingId = this.nextId;
    thread.state = 'running';
    const caller = this.running.at(-1) ?? 1;
    this.running.push(thread.id);
    try {
      ctx.runtime.withUnwindBoundary(() => {
        try {
          thread.complete('done', task.run());
        } catch (error) {
          if (!isProgramPanic(error)) throw error;
          thread.complete('panicked', error.message);
          ctx.runtime.write('stderr', this.panicText(error, thread.id));
        }
      }, caller);
    } finally {
      this.running.pop();
    }
  }

  /**
   * Joining a thread running below: one that waits, through the threads it joins, for this thread never ends, but one
   * that could go on would end in Rust, which threads that run to their ends cannot let it do.
   */
  private joinRunning(ctx: NativeContext, thread: ThreadHandle): never {
    if (!this.waitsFor(thread.id, this.running.at(-1) ?? 1)) {
      while (!this.belowCouldGoOn() && this.runNext(ctx));
      if (this.belowCouldGoOn()) {
        throw new UnsupportedAtRun(
          '途中で待っているスレッドの終わりを待つことは、この採点環境では使えません。',
          ctx.span
        );
      }
    }
    deadlock(ctx, 'デッドロックしました（実行中のスレッドの終わりを待っています）。');
  }

  /** Runs the thread spawned first among those waiting, telling whether there was one. */
  runNext(ctx: NativeContext): boolean {
    while (this.nextPendingId < this.nextId) {
      ctx.runtime.spend();
      const next = this.pending.get(this.nextPendingId++);
      if (next) {
        this.run(ctx, next.handle);
        return true;
      }
    }
    return false;
  }

  /** Runs every thread waiting, as a thread that sleeps or yields lets them, telling whether one ran. */
  runAll(ctx: NativeContext): boolean {
    return this.waiting(
      () => true,
      () => {
        let ran = false;
        while (this.runNext(ctx)) ran = true;
        return ran;
      }
    );
  }

  runUntilStarted(ctx: NativeContext, thread: ThreadHandle): void {
    while (thread.state === 'pending' && this.runNext(ctx));
  }

  private panicText(error: RustPanic, id: number): string {
    const note = this.panicked ? '' : '\nnote: run with `RUST_BACKTRACE=1` environment variable to display a backtrace';
    this.panicked = true;
    return `\nthread '<unnamed>' (${id}) panicked at ${error.location()}:\n${error.message}${note}\n`;
  }
}

export function deadlock(ctx: NativeContext, message: string): never {
  throw new Deadlock(message, ctx.span);
}
