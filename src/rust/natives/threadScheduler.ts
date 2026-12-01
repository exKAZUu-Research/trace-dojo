import type { Span } from '../ast';
import { Deadlock, isProgramPanic, type Runtime, type RustPanic, UnsupportedAtRun } from '../runtime';
import { type CellBox, type ChannelEnd, ThreadHandle, type Value } from '../values';
import type { NativeContext } from './support';

interface DeferredSend {
  channel: ChannelEnd;
  requiredReceives: number;
  span: Span;
  previous?: DeferredSend;
}

/**
 * The threads of a run, which run one at a time by a fixed rule, since the interpreter runs one thread of JavaScript:
 * a spawned thread waits until a thread joins it, receives from a channel it may send to, sleeps, or yields, and then
 * the threads waiting run to their ends in the order they were spawned. Threads still waiting when `main` ends never
 * run, as the process ends with `main`.
 */
export class Scheduler {
  private readonly pending = new Map<number, ThreadHandle>();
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
  /** The locks a thread has taken, of which those with holders are held. */
  readonly locks = new Set<CellBox>();
  /**
   * The threads that sent past a channel's bound while its receiver waited below, each with that send's place: in Rust
   * the send waits for the receive, so subsequent I/O can expose an order this scheduler cannot preserve.
   */
  private readonly sentAhead = new Map<number, DeferredSend>();

  /** The spawned threads that have slept, whose next sleep is a polling loop's. */
  private readonly slept = new Set<number>();

  constructor(private readonly runtime: Runtime) {}

  /** Notes that the running thread sent past a channel's bound, at `span`. */
  sendAhead(channel: ChannelEnd, bound: number, span: Span): void {
    const current = this.running.at(-1) ?? 1;
    const previous = this.sentAhead.get(current);
    this.sentAhead.set(current, {
      channel,
      requiredReceives: channel.received + channel.queue.length + 1 - bound,
      span,
      previous: previous?.channel === channel ? previous.previous : previous,
    });
  }

  /** Checks observable I/O after a send whose order against the receiver cannot be preserved. */
  checkIoOrder(operation: '出力' | 'ファイルを操作'): void {
    const current = this.running.at(-1) ?? 1;
    let send = this.sentAhead.get(current);
    while (send && send.channel.received >= send.requiredReceives) {
      this.runtime.spend();
      send = send.previous;
    }
    if (send) {
      this.sentAhead.set(current, send);
      throw new UnsupportedAtRun(
        `上限を超えて送ったスレッドが、受け取られる前に${operation}することは、この採点環境では使えません。`,
        send.span
      );
    }
    this.sentAhead.delete(current);
  }

  /** Whether the running thread is a spawned one sleeping for the first time, noting that it has slept. */
  firstSleep(): boolean {
    const current = this.running.at(-1) ?? 1;
    if (current === 1 || this.slept.has(current)) return false;
    this.slept.add(current);
    return true;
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

  spawn(run: () => Value): ThreadHandle {
    const thread = new ThreadHandle(this.nextId++, run);
    const send = this.sentAhead.get(this.running.at(-1) ?? 1);
    if (send) this.sentAhead.set(thread.id, send);
    this.pending.set(thread.id, thread);
    return thread;
  }

  /** Runs a thread to its end unless it has run, reporting a panic that ends it as Rust does. */
  run(ctx: NativeContext, thread: ThreadHandle): void {
    if (thread.state === 'running') this.joinRunning(ctx, thread);
    if (thread.state !== 'pending') return;
    this.pending.delete(thread.id);
    if (this.pending.size === 0) this.nextPendingId = this.nextId;
    thread.state = 'running';
    this.running.push(thread.id);
    const parentUnwinding = ctx.runtime.unwinding;
    ctx.runtime.unwinding = undefined;
    try {
      thread.complete('done', thread.run());
    } catch (error) {
      if (!isProgramPanic(error)) throw error;
      thread.complete('panicked', error.message);
      ctx.runtime.write('stderr', this.panicText(error, thread.id));
    } finally {
      this.sentAhead.delete(thread.id);
      ctx.runtime.unwinding = parentUnwinding;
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
        this.run(ctx, next);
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
