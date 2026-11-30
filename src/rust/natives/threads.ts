import type { Span } from '../ast';
import { exactCapacity } from '../capacity';
import { Deadlock, ProcessExit, RustPanic, UnsupportedAtRun } from '../runtime';
import {
  BorrowGuard,
  CellBox,
  ChannelEnd,
  DONE,
  DurationValue,
  EnumValue,
  FnValue,
  IterValue,
  MAX_DURATION,
  SharedBox,
  StructValue,
  textOf,
  ThreadHandle,
  UNIT_VALUE,
  type Value,
} from '../values';
import {
  call,
  define,
  deref,
  err,
  type NativeContext,
  none,
  ok,
  panic,
  placeOf,
  some,
  unsupportedAtRun,
} from './support';

/**
 * The threads of a run, which run one at a time by a fixed rule, since the interpreter runs one thread of JavaScript:
 * a spawned thread waits until a thread joins it, receives from a channel it may send to, sleeps, or yields, and then
 * the threads waiting run to their ends in the order they were spawned. Threads still waiting when `main` ends never
 * run, as the process ends with `main`.
 */
export class Scheduler {
  private readonly threads: ThreadHandle[] = [];
  private nextId = 2;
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
   * the send waits for the receive, so what the thread prints afterwards would come in an order this cannot keep.
   */
  private readonly sentAhead = new Map<number, Span>();
  /** The spawned threads that have slept, whose next sleep is a polling loop's. */
  private readonly slept = new Set<number>();

  /** Notes that the running thread sent past a channel's bound, at `span`. */
  sendAhead(span: Span): void {
    const current = this.running.at(-1) ?? 1;
    if (!this.sentAhead.has(current)) this.sentAhead.set(current, span);
  }

  /** Refuses output from a thread that sent past a channel's bound, whose order against the receiver's is lost. */
  checkOutput(): void {
    const span = this.sentAhead.get(this.running.at(-1) ?? 1);
    if (span) {
      throw new UnsupportedAtRun(
        '上限を超えて送ったスレッドが、受け取られる前に出力することは、この採点環境では使えません。',
        span
      );
    }
  }

  /**
   * The spawned threads whose ends depend on time this scheduler does not keep: one that slept, and one that waited
   * for such a thread (a join, a lock it held while it slept, a message it sent after it slept, a scope's threads).
   */
  private readonly timed = new Set<number>();
  /** The locks held, and the channels sent into, by a thread whose end depends on time. */
  private readonly timedObjects = new WeakSet<object>();

  /** Notes that the running thread slept, holding the locks it holds. */
  noteSleep(): void {
    const current = this.running.at(-1) ?? 1;
    if (current === 1) return;
    this.timed.add(current);
    for (const cell of this.locks) if (cell.holders.includes(current)) this.timedObjects.add(cell);
  }

  /** Notes that the running thread waited for `source` (a thread's id, a lock or a channel). */
  noteWaitedFor(source: number | object): void {
    const current = this.running.at(-1) ?? 1;
    const timed = typeof source === 'number' ? this.timed.has(source) : this.timedObjects.has(source);
    if (current !== 1 && timed) this.timed.add(current);
  }

  /** Notes that the running thread sent into a channel, which a receiver then waits for. */
  noteSent(channel: object): void {
    if (this.timed.has(this.running.at(-1) ?? 1)) this.timedObjects.add(channel);
  }

  /** Whether a thread's end depends on a sleep, its own or one of a thread it waited for. */
  endsInTime(id: number): boolean {
    return this.timed.has(id);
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

  spawnedSince(count: number): readonly ThreadHandle[] {
    return this.threads.slice(count);
  }

  get spawnedCount(): number {
    return this.threads.length;
  }

  spawn(run: () => Value): ThreadHandle {
    const thread = new ThreadHandle(this.nextId++, run);
    this.threads.push(thread);
    return thread;
  }

  /** Runs a thread to its end unless it has run, reporting a panic that ends it as Rust does. */
  run(ctx: NativeContext, thread: ThreadHandle): void {
    if (thread.state === 'running') this.joinRunning(ctx, thread);
    if (thread.state !== 'pending') return;
    thread.state = 'running';
    this.running.push(thread.id);
    try {
      thread.result = thread.run();
      thread.state = 'done';
    } catch (error) {
      if (!(error instanceof RustPanic) || error instanceof UnsupportedAtRun || error instanceof Deadlock) throw error;
      ctx.runtime.unwinding = false;
      thread.state = 'panicked';
      thread.result = error.message;
      ctx.runtime.write('stderr', this.panicText(error, thread.id));
    } finally {
      this.running.pop();
    }
  }

  /**
   * Joining a thread running below: one that waits, through the threads it joins, for this thread never ends, but one
   * that could go on would end in Rust, which threads that run to their ends cannot let it do.
   */
  private joinRunning(ctx: NativeContext, thread: ThreadHandle): never {
    if (this.belowCouldGoOn() && !this.waitsFor(thread.id, this.running.at(-1) ?? 1)) {
      throw new UnsupportedAtRun(
        '途中で待っているスレッドの終わりを待つことは、この採点環境では使えません。',
        ctx.span
      );
    }
    deadlock(ctx, 'デッドロックしました（実行中のスレッドの終わりを待っています）。');
  }

  /** Runs the thread spawned first among those waiting, telling whether there was one. */
  runNext(ctx: NativeContext): boolean {
    const next = this.threads.find((thread) => thread.state === 'pending');
    if (!next) return false;
    this.run(ctx, next);
    return true;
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

function scheduler(ctx: NativeContext): Scheduler {
  ctx.runtime.scheduler ??= new Scheduler();
  return ctx.runtime.scheduler;
}

function spawn(ctx: NativeContext, f: Value): ThreadHandle {
  return scheduler(ctx).spawn(() => {
    try {
      return call(ctx, f, []);
    } finally {
      // The thread owns its closure, whose captured values go when it ends, by a panic too.
      const closure = deref(f);
      if (closure instanceof FnValue) closure.dropCaptures?.();
    }
  });
}

function join(ctx: NativeContext, handle: Value): Value {
  const thread = deref(handle) as ThreadHandle;
  thread.joined = true;
  const threads = scheduler(ctx);
  // The threads spawned before it run first, as the scheduler runs waiting threads in spawn order.
  threads.waiting(
    () => ended(thread),
    () => {
      threads.runUntilStarted(ctx, thread);
      threads.run(ctx, thread);
    },
    thread.id
  );
  threads.noteWaitedFor(thread.id);
  return thread.state === 'panicked' ? err(ctx, thread.result) : ok(ctx, thread.result);
}

function ended(thread: ThreadHandle): boolean {
  return thread.state === 'done' || thread.state === 'panicked';
}

/**
 * `is_finished`: whether the thread has ended, after letting it run, as it would meanwhile in Rust. The polling thread
 * could go on meanwhile, so a thread that then waits for what it does later is beyond this environment. A thread still
 * running lies below the polling one and goes on only once that one ends, so polling it waits forever for what Rust's
 * thread would soon do.
 */
function isFinished(ctx: NativeContext, handle: Value): boolean {
  const thread = deref(handle) as ThreadHandle;
  const threads = scheduler(ctx);
  threads.waiting(
    () => true,
    () => threads.runUntilStarted(ctx, thread)
  );
  if (!ended(thread)) {
    throw new UnsupportedAtRun(
      '途中で待っているスレッドが終わったかを確かめることは、この採点環境では使えません。',
      ctx.span
    );
  }
  // A thread that slept, or waited for one that did, ends at a time this does not keep.
  if (threads.endsInTime(thread.id)) {
    throw new UnsupportedAtRun(
      'sleep したスレッドが終わったかを確かめることは、この採点環境では使えません。',
      ctx.span
    );
  }
  return true;
}

function deadlock(ctx: NativeContext, message: string): never {
  throw new Deadlock(message, ctx.span);
}

/** The threads a scope's `spawn` started, which the scope waits for, unlike those `std::thread::spawn` detaches. */
const scopedThreads = new WeakSet<ThreadHandle>();

/** `thread::scope`: waits for the threads it spawned, and panics if one that no thread joined panicked. */
function threadScope(ctx: NativeContext, f: Value): Value {
  const threads = scheduler(ctx);
  const count = threads.spawnedCount;
  let result: Value;
  try {
    result = call(ctx, f, [UNIT_VALUE]);
  } catch (error) {
    // The scope waits for its threads when its body panics too, before the panic goes on, but not when the process
    // exits. The body's unwinding is not theirs, so a lock they let go stays unpoisoned.
    if (!(error instanceof ProcessExit)) {
      const { runtime } = ctx;
      const unwinding = runtime.unwinding;
      runtime.unwinding = false;
      try {
        threads.runAll(ctx);
      } finally {
        runtime.unwinding = unwinding;
      }
    }
    throw error;
  }
  threads.runAll(ctx);
  const scoped = threads.spawnedSince(count).filter((thread) => scopedThreads.has(thread));
  for (const thread of scoped) threads.noteWaitedFor(thread.id);
  if (scoped.some((thread) => thread.state === 'panicked' && !thread.joined)) {
    panic(ctx, 'a scoped thread panicked');
  }
  return result;
}

function lock(ctx: NativeContext, target: CellBox, mutable: boolean): Value {
  const threads = scheduler(ctx);
  // A lock another thread held while it slept would have made this one wait for the sleep.
  threads.noteWaitedFor(target);
  const current = threads.running.at(-1) ?? 1;
  if (mutable ? target.borrows !== 0 : target.borrows < 0) {
    // A thread taking a lock it holds waits forever; one held by a thread waiting below would be let go in Rust,
    // which threads that run to their ends cannot do.
    const others = target.holders.filter((holder) => holder !== current && threads.running.includes(holder));
    // A holder that waits for this thread to end never lets go; one that waits for something else would in Rust.
    if (others.some((holder) => threads.waitsFor(holder, current))) {
      deadlock(ctx, 'デッドロックしました（ロックを持っているスレッドが、このスレッドを待っています）。');
    }
    if (others.length > 0) {
      throw new UnsupportedAtRun(
        '途中で待っているスレッドが持つロックを待つことは、この採点環境では使えません。',
        ctx.span
      );
    }
    if (target.holders.includes(current)) {
      deadlock(ctx, 'デッドロックしました（このスレッドが持っているロックを、もう一度取ろうとしています）。');
    }
    deadlock(ctx, 'デッドロックしました（ロックを持っているスレッドが、このスレッドを待っています）。');
  }
  target.borrows = mutable ? -1 : target.borrows + 1;
  target.holders.push(current);
  threads.locks.add(target);
  const { runtime } = ctx;
  const guard = new BorrowGuard(target, mutable, () => runtime.unwinding, current);
  runtime.liveGuards.push(guard);
  return target.poisoned ? err(ctx, poisonError(ctx, guard)) : ok(ctx, guard);
}

/** A `LockResult` of what a lock holds: `Err` of it in a `PoisonError` once a thread panicked holding the lock. */
function lockResult(ctx: NativeContext, target: CellBox, value: Value): Value {
  return target.poisoned ? err(ctx, poisonError(ctx, value)) : ok(ctx, value);
}

function poisonError(ctx: NativeContext, inner: Value): Value {
  return new StructValue(syncDef(ctx, 'PoisonError'), [inner]);
}

/**
 * `Condvar::wait` and `wait_while`: the lock is let go while the threads waiting run to their ends, as one of them
 * would notify, and then taken again; with no thread to run, the wait would never end.
 */
function waitOnCondvar(ctx: NativeContext, held: Value, waiting: (place: Value) => boolean, once: boolean): Value {
  const guard = deref(held) as BorrowGuard;
  if (!once && !waiting(guard.place())) return ok(ctx, guard);
  guard.release();
  for (;;) {
    const threads = scheduler(ctx);
    if (!threads.runAll(ctx)) {
      if (threads.belowCouldGoOn()) {
        throw new UnsupportedAtRun(
          '途中で待っているスレッドが通知するのを待つ Condvar は、この採点環境では使えません。',
          ctx.span
        );
      }
      deadlock(ctx, 'デッドロックしました（通知するスレッドがないまま、Condvar を待っています）。');
    }
    const result = lock(ctx, guard.cell, true) as EnumValue;
    // A poisoned relock ends `wait_while` with its `Err` whatever the condition, as std's `self.wait(guard)?` does.
    if (once || result.variant !== 0) return result;
    const relocked = result.fields[0] as BorrowGuard;
    if (!waiting(relocked.place())) return result;
    relocked.release();
  }
}

/**
 * `Receiver::recv`: a message, which the threads waiting run to send, or none once every `Sender` has gone; with a
 * `Sender` left and no thread to run, the wait would never end.
 */
function receive(ctx: NativeContext, receiver: Value): Value | undefined {
  const channel = deref(receiver) as ChannelEnd;
  const threads = scheduler(ctx);
  return threads.waiting(
    () => channel.queue.length > 0 || channel.senders === 0,
    () => {
      while (channel.queue.length === 0) {
        if (channel.senders === 0) return;
        if (threads.runNext(ctx)) continue;
        if (threads.belowCouldGoOn()) {
          throw new UnsupportedAtRun(
            '途中で待っているスレッドが送るのを待つ受信は、この採点環境では使えません。',
            ctx.span
          );
        }
        deadlock(ctx, 'デッドロックしました（送信側が残ったまま、送るスレッドがないチャンネルを待っています）。');
      }
      threads.noteWaitedFor(channel);
      return channel.take();
    }
  );
}

/**
 * `SyncSender::send`: while the channel holds its bound, the threads waiting run, as one of them would receive; a
 * rendezvous (`sync_channel(0)`) waits until its message is taken. With no thread to run, the wait would never end;
 * with a thread below that could receive, the channel overfills, and the sending thread may not print until it ends.
 */
function syncSend(ctx: NativeContext, channel: ChannelEnd, message: Value): Value {
  if (channel.receiverDropped) return err(ctx, new StructValue(mpscDef(ctx, 'SendError'), [message]));
  const bound = channel.bound ?? 0;
  const roomy = (): boolean => channel.receiverDropped || channel.queue.length < Math.max(bound, 1);
  waitForReceiver(ctx, roomy);
  if (!roomy()) scheduler(ctx).sendAhead(ctx.span);
  if (channel.receiverDropped) return err(ctx, new StructValue(mpscDef(ctx, 'SendError'), [message]));
  channel.queue.push(message);
  scheduler(ctx).noteSent(channel);
  if (bound === 0) {
    const position = channel.received + channel.queue.length;
    waitForReceiver(ctx, () => channel.receiverDropped || channel.received >= position);
  }
  return ok(ctx, UNIT_VALUE);
}

/**
 * Lets the waiting threads run until `ready`, or until a thread below could receive, which a thread running on top of
 * it cannot pause for. A rendezvous's message then counts as taken at once, which Rust's order allows.
 */
function waitForReceiver(ctx: NativeContext, ready: () => boolean): void {
  const threads = scheduler(ctx);
  threads.waiting(ready, () => {
    while (!ready()) {
      if (threads.runNext(ctx)) continue;
      if (threads.belowCouldGoOn()) return;
      deadlock(ctx, 'デッドロックしました（受け取るスレッドがないまま、いっぱいのチャンネルに送ろうとしています）。');
    }
  });
}

export function receiverIter(ctx: NativeContext, receiver: Value, waits: boolean): IterValue {
  return new IterValue(() => {
    const channel = deref(receiver) as ChannelEnd;
    if (!waits && channel.queue.length > 0) scheduler(ctx).noteWaitedFor(channel);
    if (!waits) return channel.queue.length > 0 ? channel.take() : DONE;
    const message = receive(ctx, receiver);
    return message ?? DONE;
  });
}

function duration(value: Value): bigint {
  return (deref(value) as DurationValue).nanos;
}

const NANOS = 1_000_000_000n;

/** `Duration`'s `Debug`: `1.5s`, `250ms`, `10µs`, or `7ns`, with no trailing zeros. */
export function durationDebug(value: Value, precision: number | undefined): string {
  const nanos = duration(value);
  const [unit, scale] =
    nanos >= NANOS
      ? ['s', NANOS]
      : nanos >= 1_000_000n
        ? ['ms', 1_000_000n]
        : nanos >= 1000n
          ? ['µs', 1000n]
          : ['ns', 1n];
  if (precision === undefined) {
    const fraction = (nanos % scale)
      .toString()
      .padStart(scale.toString().length - 1, '0')
      .replace(/0+$/, '');
    return `${nanos / scale}${fraction ? `.${fraction}` : ''}${unit}`;
  }
  // The digits past the precision round half to even, as std's `Debug` does.
  const step = 10n ** BigInt(precision);
  const kept = (nanos * step) / scale;
  const twice = 2n * ((nanos * step) % scale);
  const rounded = twice > scale || (twice === scale && kept % 2n === 1n) ? kept + 1n : kept;
  const fraction = (rounded % step).toString().padStart(precision, '0');
  return `${rounded / step}${precision > 0 ? `.${fraction}` : ''}${unit}`;
}

function threadId(ctx: NativeContext, id: number): Value {
  return new StructValue(threadIdDef(ctx), [BigInt(id)]);
}

function threadIdDef(ctx: NativeContext): StructValue['def'] {
  const thread = ctx.interp.program.std.types.get('thread');
  const module = thread?.binding.kind === 'mod' ? thread.binding.module : undefined;
  const id = module?.types.get('ThreadId')?.binding;
  if (id?.kind !== 'adt') throw new Error('No ThreadId');
  return id.def;
}

define({
  'std::thread::spawn': ([f], ctx) => spawn(ctx, f),
  'JoinHandle<_>::join': ([handle], ctx) => join(ctx, handle),
  'JoinHandle<_>::is_finished': ([handle], ctx) => isFinished(ctx, handle),
  'JoinHandle<_>::thread': ([handle]) => (deref(handle) as ThreadHandle).id,
  'ScopedJoinHandle<_>::join': ([handle], ctx) => join(ctx, handle),
  'ScopedJoinHandle<_>::is_finished': ([handle], ctx) => isFinished(ctx, handle),
  'Scope::spawn': ([, f], ctx) => {
    const thread = spawn(ctx, f);
    scopedThreads.add(thread);
    return thread;
  },
  'std::thread::scope': ([f], ctx) => threadScope(ctx, f),
  'std::thread::sleep': (_args, ctx) => {
    // A sleeping thread could go on at any time, which a thread it runs on top of may be waiting for. While it holds a
    // lock, the others start later, as one that took the lock would wait until it lets go. A spawned thread's first
    // sleep lets none run, so threads that each sleep once before a step take it in spawn order, not nested in reverse;
    // its later sleeps (a polling loop) let them run.
    const threads = scheduler(ctx);
    threads.noteSleep();
    if (threads.holdsLock() || threads.firstSleep()) return UNIT_VALUE;
    threads.waiting(
      () => true,
      () => threads.runAll(ctx)
    );
    return UNIT_VALUE;
  },
  'std::thread::yield_now': (_args, ctx) => {
    const threads = scheduler(ctx);
    if (!threads.holdsLock()) threads.runAll(ctx);
    return UNIT_VALUE;
  },
  'std::thread::current': (_args, ctx) => scheduler(ctx).running.at(-1) ?? 1,
  'Thread::id': ([thread], ctx) => threadId(ctx, Number(deref(thread))),
  'Thread::name': ([thread], ctx) => (deref(thread) === 1 ? some(ctx, 'main') : none(ctx)),
  'Arc<str>::from': ([text], ctx) => {
    ctx.interp.dropper.activate();
    return new SharedBox(textOf(deref(text)));
  },
  // The slice a `Vec` holds, without its spare capacity, as `Arc<[T]>`'s.
  'Arc<[_]>::from': ([items], ctx) => {
    ctx.interp.dropper.activate();
    return new SharedBox(exactCapacity([...(deref(items) as Value[])]));
  },
  'Mutex<_>::new': ([value], ctx) => {
    ctx.interp.dropper.activate();
    return new CellBox(value);
  },
  'Mutex<_>::lock': ([self], ctx) => lock(ctx, deref(self) as CellBox, true),
  'Mutex<_>::try_lock': ([self], ctx) => {
    const target = deref(self) as CellBox;
    const def = syncDef(ctx, 'TryLockError');
    if (target.borrows !== 0) return err(ctx, new EnumValue(def, 1, []));
    const result = lock(ctx, target, true) as EnumValue;
    return result.variant === 0 ? result : err(ctx, new EnumValue(def, 0, [result.fields[0]]));
  },
  'Mutex<_>::into_inner': ([self], ctx) => lockResult(ctx, deref(self) as CellBox, (deref(self) as CellBox).value),
  'Mutex<_>::get_mut': ([self], ctx) => lockResult(ctx, deref(self) as CellBox, cellPlace(deref(self) as CellBox)),
  'Mutex<_>::is_poisoned': ([self]) => (deref(self) as CellBox).poisoned,
  'Mutex<_>::clear_poison': ([self]) => {
    (deref(self) as CellBox).poisoned = false;
    return UNIT_VALUE;
  },
  'Condvar::new': (_args, ctx) => new StructValue(ctx.interp.program.adtDef('Condvar'), [UNIT_VALUE]),
  'Condvar::wait': ([, guard], ctx) => waitOnCondvar(ctx, guard, () => false, true),
  'Condvar::wait_while': ([, guard, condition], ctx) =>
    waitOnCondvar(ctx, guard, (place) => call(ctx, condition, [place]) === true, false),
  'Condvar::notify_one': () => UNIT_VALUE,
  'Condvar::notify_all': () => UNIT_VALUE,
  'RwLock<_>::new': ([value], ctx) => {
    ctx.interp.dropper.activate();
    return new CellBox(value);
  },
  'RwLock<_>::read': ([self], ctx) => lock(ctx, deref(self) as CellBox, false),
  'RwLock<_>::write': ([self], ctx) => lock(ctx, deref(self) as CellBox, true),
  'RwLock<_>::into_inner': ([self], ctx) => lockResult(ctx, deref(self) as CellBox, (deref(self) as CellBox).value),
  'RwLock<_>::get_mut': ([self], ctx) => lockResult(ctx, deref(self) as CellBox, cellPlace(deref(self) as CellBox)),
  'RwLock<_>::is_poisoned': ([self]) => (deref(self) as CellBox).poisoned,
  'RwLock<_>::clear_poison': ([self]) => {
    (deref(self) as CellBox).poisoned = false;
    return UNIT_VALUE;
  },
  'PoisonError<_>::into_inner': ([error]) => (deref(error) as StructValue).fields[0],
  'PoisonError<_>::get_ref': ([error]) => (deref(error) as StructValue).fields[0],
  'PoisonError<_>::get_mut': ([error]) => {
    const target = deref(error) as StructValue;
    return { isPlace: true, get: () => target.fields[0], set: (value: Value) => (target.fields[0] = value) };
  },
  'std::sync::mpsc::channel': (_args, ctx) => {
    ctx.interp.dropper.activate();
    const channel = new ChannelEnd([]);
    return [channel, channel];
  },
  'std::sync::mpsc::sync_channel': ([bound], ctx) => {
    ctx.interp.dropper.activate();
    const channel = new ChannelEnd([], Number(deref(bound) as bigint));
    return [channel, channel];
  },
  'SyncSender<_>::send': ([sender, message], ctx) => syncSend(ctx, deref(sender) as ChannelEnd, message),
  'Sender<_>::send': ([sender, message], ctx) => {
    const channel = deref(sender) as ChannelEnd;
    if (channel.receiverDropped) return err(ctx, new StructValue(mpscDef(ctx, 'SendError'), [message]));
    channel.queue.push(message);
    scheduler(ctx).noteSent(channel);
    return ok(ctx, UNIT_VALUE);
  },
  'Receiver<_>::recv': ([receiver], ctx) => {
    const message = receive(ctx, receiver);
    return message === undefined ? err(ctx, new StructValue(recvErrorDef(ctx), [])) : ok(ctx, message);
  },
  'Receiver<_>::try_recv': ([receiver], ctx) => {
    const channel = deref(receiver) as ChannelEnd;
    const { queue } = channel;
    const threads = scheduler(ctx);
    if (queue.length > 0) {
      threads.noteWaitedFor(channel);
      return ok(ctx, channel.take());
    }
    // A message may come from a thread waiting to run, while a `Sender` is left. The polling thread could go on
    // meanwhile, so a thread that then waits for what it does later is beyond this environment, as for `is_finished`.
    if (
      channel.senders > 0 &&
      threads.waiting(
        () => true,
        () => threads.runNext(ctx)
      ) &&
      queue.length > 0
    ) {
      threads.noteWaitedFor(channel);
      return ok(ctx, channel.take());
    }
    // `Empty` while a `Sender` is left, `Disconnected` once every one has gone.
    return err(ctx, new EnumValue(tryRecvErrorDef(ctx), channel.senders > 0 ? 0 : 1, []));
  },
  'Receiver<_>::iter': ([receiver], ctx) => receiverIter(ctx, receiver, true),
  'Receiver<_>::try_iter': ([receiver], ctx) => receiverIter(ctx, receiver, false),
  'Duration::new': ([secs, nanos], ctx) => {
    const total = (secs as bigint) * NANOS + (nanos as bigint);
    return bounded(ctx, total);
  },
  'Duration::from_secs': ([secs]) => new DurationValue((secs as bigint) * NANOS),
  'Duration::from_millis': ([millis]) => new DurationValue((millis as bigint) * 1_000_000n),
  'Duration::from_micros': ([micros]) => new DurationValue((micros as bigint) * 1000n),
  'Duration::from_nanos': ([nanos]) => new DurationValue(nanos as bigint),
  'Duration::as_secs': ([d]) => duration(d) / NANOS,
  'Duration::as_millis': ([d]) => duration(d) / 1_000_000n,
  'Duration::as_micros': ([d]) => duration(d) / 1000n,
  'Duration::as_nanos': ([d]) => duration(d),
  'Duration::as_secs_f64': ([d]) => {
    const nanos = duration(d);
    return Number(nanos / 1_000_000_000n) + Number(nanos % 1_000_000_000n) / 1e9;
  },
  'Duration::subsec_millis': ([d]) => (duration(d) % NANOS) / 1_000_000n,
  'Duration::subsec_nanos': ([d]) => duration(d) % NANOS,
  'const:ZERO': () => new DurationValue(0n),
  'Duration::abs_diff': ([a, b]) => {
    const difference = duration(a) - duration(b);
    return new DurationValue(difference < 0n ? -difference : difference);
  },
  'Duration::add': ([a, b], ctx) => bounded(ctx, duration(a) + duration(b)),
  'Duration::sub': ([a, b], ctx) => bounded(ctx, duration(a) - duration(b)),
  'Duration::mul': ([d, factor], ctx) => bounded(ctx, duration(d) * (factor as bigint)),
  'Duration::div': ([d, divisor], ctx) => divided(ctx, d, divisor),
  // `u32 * Duration`, the one operator impl std gives `u32` with a right operand that is not a number.
  'u32::mul': ([factor, d], ctx) => bounded(ctx, (factor as bigint) * duration(d)),
  'Duration::add_assign': ([d, other], ctx) => assigned(d, bounded(ctx, duration(d) + duration(other))),
  'Duration::sub_assign': ([d, other], ctx) => assigned(d, bounded(ctx, duration(d) - duration(other))),
  'Duration::mul_assign': ([d, factor], ctx) => assigned(d, bounded(ctx, duration(d) * (factor as bigint))),
  'Duration::div_assign': ([d, divisor], ctx) => assigned(d, divided(ctx, d, divisor)),
});

/**
 * A `Duration` of `nanos`. One out of its range (an overflow or a negative result), where std panics inside its
 * library, is unsupported here, as is dividing by zero.
 */
function bounded(ctx: NativeContext, nanos: bigint): DurationValue {
  if (nanos < 0n || nanos > MAX_DURATION) unsupportedAtRun(ctx, 'Duration の範囲を超える計算');
  return new DurationValue(nanos);
}

function divided(ctx: NativeContext, d: Value, divisor: Value): DurationValue {
  if (divisor === 0n) unsupportedAtRun(ctx, 'Duration の 0 での割り算');
  return new DurationValue(duration(d) / (divisor as bigint));
}

function assigned(target: Value, value: Value): Value {
  placeOf(target).set(value);
  return UNIT_VALUE;
}

function cellPlace(target: CellBox): Value {
  return { isPlace: true, get: () => target.value, set: (value: Value) => (target.value = value) };
}

function syncDef(ctx: NativeContext, name: string): StructValue['def'] {
  const sync = ctx.interp.program.std.types.get('sync');
  const binding = sync?.binding.kind === 'mod' ? sync.binding.module.types.get(name)?.binding : undefined;
  if (binding?.kind !== 'adt') throw new Error(`No ${name}`);
  return binding.def;
}

function recvErrorDef(ctx: NativeContext): StructValue['def'] {
  return mpscDef(ctx, 'RecvError');
}

function tryRecvErrorDef(ctx: NativeContext): StructValue['def'] {
  return mpscDef(ctx, 'TryRecvError');
}

function mpscDef(ctx: NativeContext, name: string): StructValue['def'] {
  const sync = ctx.interp.program.std.types.get('sync');
  const syncModule = sync?.binding.kind === 'mod' ? sync.binding.module : undefined;
  const mpsc = syncModule?.types.get('mpsc');
  const module = mpsc?.binding.kind === 'mod' ? mpsc.binding.module : undefined;
  const binding = module?.types.get(name)?.binding;
  if (binding?.kind !== 'adt') throw new Error(`No ${name}`);
  return binding.def;
}
