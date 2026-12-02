import { exactCapacity } from '../capacity';
import { normalize } from '../infer';
import { isProgramPanic, type Runtime, UnsupportedAtRun } from '../runtime';
import { shallow } from '../types';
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
  type ThreadHandle,
  unboxed,
  UNIT_VALUE,
  type Value,
} from '../values';
import {
  call,
  define,
  deref,
  err,
  libraryPanic,
  type NativeContext,
  none,
  ok,
  onPanic,
  panic,
  placeOf,
  some,
} from './support';
import { deadlock, Scheduler } from './threadScheduler';

function scheduler(ctx: NativeContext): Scheduler {
  ctx.runtime.scheduler ??= new Scheduler();
  return ctx.runtime.scheduler;
}

function spawn(ctx: NativeContext, f: Value): ThreadHandle {
  ctx.interp.dropper.activate();
  // A closure lent by reference (`scope.spawn(&task)`, `F` = `&C`) stays its owner's.
  const lent = normalize(shallow(ctx.typeArgs[0])).kind === 'ref';
  return scheduler(ctx).spawn(
    f,
    () => {
      const owned = [f];
      return ctx.runtime.withRoots(owned, () => {
        try {
          const result = call(ctx, f, []);
          owned.push(result);
          return result;
        } finally {
          const closure = lent ? undefined : unboxed(deref(f));
          if (!ctx.runtime.exiting && closure instanceof FnValue) closure.dropCaptures?.();
        }
      });
    },
    ctx.span
  );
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
  const result = thread.takeResult();
  return thread.state === 'panicked' ? err(ctx, result) : ok(ctx, result);
}

function ended(thread: ThreadHandle): boolean {
  return thread.state === 'done' || thread.state === 'panicked';
}

/** `thread::scope`: waits for the threads it spawned, and panics if one that no thread joined panicked. */
function threadScope(ctx: NativeContext, f: Value): Value {
  const threads = scheduler(ctx);
  const scoped: ThreadHandle[] = [];
  const settle = (): void => {
    for (const thread of scoped) {
      threads.waiting(
        () => ended(thread),
        () => threads.run(ctx, thread),
        thread.id
      );
    }
  };
  let result: Value;
  try {
    result = callScopeBody(ctx, f, scoped);
  } catch (error) {
    if (isProgramPanic(error)) settle();
    throw error;
  }
  return ctx.runtime.withRoots([result], () => {
    try {
      settle();
      if (scoped.some((thread) => thread.state === 'panicked' && !thread.joined)) {
        panic(ctx, 'a scoped thread panicked');
      }
      return result;
    } catch (error) {
      if (isProgramPanic(error)) {
        ctx.runtime.noteLeaving(error);
        ctx.interp.dropper.drop(result, ctx.typeArgs[1]);
      }
      throw error;
    }
  });
}

function callScopeBody(ctx: NativeContext, f: Value, scoped: ThreadHandle[]): Value {
  const release = (): void => ctx.interp.dropper.drop(f, ctx.typeArgs[0]);
  const result = onPanic(ctx, () => call(ctx, f, [scoped]), release);
  ctx.runtime.withRoots([result], () => onPanic(ctx, release, () => ctx.interp.dropper.drop(result, ctx.typeArgs[1])));
  return result;
}

function lock(ctx: NativeContext, target: CellBox, mutable: boolean): Value {
  const threads = scheduler(ctx);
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
  const guard = acquireAvailableLock(ctx.runtime, target, mutable);
  ctx.runtime.liveGuards.push(guard);
  return target.poisoned ? err(ctx, poisonError(ctx, guard)) : ok(ctx, guard);
}

export function withDebugLock<T>(runtime: Runtime, cell: CellBox, mutable: boolean, render: () => T): T {
  const guard = acquireAvailableLock(runtime, cell, mutable);
  try {
    return render();
  } catch (error) {
    runtime.noteLeaving(error);
    throw error;
  } finally {
    guard.release();
  }
}

function acquireAvailableLock(runtime: Runtime, target: CellBox, mutable: boolean): BorrowGuard {
  const threads = (runtime.scheduler ??= new Scheduler());
  const current = threads.running.at(-1) ?? 1;
  target.borrows = mutable ? -1 : target.borrows + 1;
  target.holders.push(current);
  threads.noteLock(target);
  return new BorrowGuard(target, mutable, () => Boolean(runtime.unwinding), current);
}

/** A `LockResult` of what a lock holds: `Err` of it in a `PoisonError` once a thread panicked holding the lock. */
function lockResult(ctx: NativeContext, target: CellBox, value: Value): Value {
  return target.poisoned ? err(ctx, poisonError(ctx, value)) : ok(ctx, value);
}

function poisonError(ctx: NativeContext, inner: Value): Value {
  return new StructValue(syncDef(ctx, 'PoisonError'), [inner]);
}

const condvarWaiters = new WeakMap<StructValue, { notified: boolean }[]>();

function waitOnCondvar([condvar, held]: Value[], ctx: NativeContext): Value {
  const guard = deref(held) as BorrowGuard;
  try {
    guard.release();
    waitForNotification(ctx, deref(condvar) as StructValue);
    return lock(ctx, guard.cell, true);
  } catch (error) {
    if (isProgramPanic(error)) ctx.discardedArgs = [1];
    throw error;
  }
}

function waitForNotification(ctx: NativeContext, condvar: StructValue): void {
  const waiters = condvarWaiters.get(condvar) ?? [];
  condvarWaiters.set(condvar, waiters);
  const waiter = { notified: false };
  waiters.push(waiter);
  const threads = scheduler(ctx);
  try {
    threads.waitUntil(
      ctx,
      () => waiter.notified,
      '途中で待っているスレッドが通知するのを待つ Condvar は、この採点環境では使えません。',
      'デッドロックしました（通知するスレッドがないまま、Condvar を待っています）。'
    );
  } finally {
    if (!waiter.notified) waiters.splice(waiters.indexOf(waiter), 1);
  }
}

function notifyCondvar(condvar: Value, all: boolean): Value {
  const waiters = condvarWaiters.get(deref(condvar) as StructValue);
  for (const waiter of waiters?.splice(all ? 0 : -1) ?? []) waiter.notified = true;
  return UNIT_VALUE;
}

/**
 * `Receiver::recv`: a message, which the threads waiting run to send, or none once every `Sender` has gone; with a
 * `Sender` left and no thread to run, the wait would never end.
 */
function receive(ctx: NativeContext, receiver: Value): Value | undefined {
  const channel = deref(receiver) as ChannelEnd;
  const threads = scheduler(ctx);
  if (channel.queue.length > 0) return channel.take();
  channel.whileReceiving(() =>
    threads.waitUntil(
      ctx,
      () => channel.queue.length > 0 || channel.senders === 0,
      '途中で待っているスレッドが送るのを待つ受信は、この採点環境では使えません。',
      'デッドロックしました（送信側が残ったまま、送るスレッドがないチャンネルを待っています）。'
    )
  );
  return channel.queue.length > 0 ? channel.take() : undefined;
}

function syncSend(ctx: NativeContext, channel: ChannelEnd, message: Value): Value {
  if (channel.receiverDropped) return err(ctx, new StructValue(mpscDef(ctx, 'SendError'), [message]));
  const bound = channel.bound ?? 0;
  const roomy = (): boolean => {
    const reserved = channel.waitingReceipt === channel.received + 1 ? 1 : 0;
    return channel.receiverDropped || channel.queue.length < Math.max(bound + reserved, 1);
  };
  waitForReceiver(ctx, roomy);
  if (channel.receiverDropped) return err(ctx, new StructValue(mpscDef(ctx, 'SendError'), [message]));
  channel.queue.push(message);
  if (bound === 0) {
    const position = channel.received + channel.queue.length;
    channel.waitingSends.add(position);
    try {
      waitForReceiver(
        ctx,
        () => channel.receiverDropped || channel.received >= position || channel.waitingReceipt === position
      );
      if (channel.received < position && channel.receiverDropped) {
        return err(ctx, new StructValue(mpscDef(ctx, 'SendError'), [message]));
      }
    } finally {
      channel.waitingSends.delete(position);
    }
  }
  return ok(ctx, UNIT_VALUE);
}

function waitForReceiver(ctx: NativeContext, ready: () => boolean): void {
  scheduler(ctx).waitUntil(
    ctx,
    ready,
    '途中で待っているスレッドの受信を待つ送信は、この採点環境では使えません。',
    'デッドロックしました（受け取るスレッドがないまま、いっぱいのチャンネルに送ろうとしています）。'
  );
}

export function receiverIter(ctx: NativeContext, receiver: Value, waits: boolean): IterValue {
  return new IterValue(() => {
    if (!waits) return tryReceive(ctx, deref(receiver) as ChannelEnd);
    const message = receive(ctx, receiver);
    return message ?? DONE;
  });
}

/**
 * The next message without waiting (`try_recv`, `try_iter`), or `DONE`. A message may come from a thread waiting to
 * run, while a `Sender` is left; the polling thread could go on meanwhile, so a thread that then waits for what it does
 * later is beyond this environment.
 */
function tryReceive(ctx: NativeContext, channel: ChannelEnd): Value | typeof DONE {
  if (channel.queue.length > 0) return channel.take();
  const threads = scheduler(ctx);
  const ran =
    channel.senders > 0 &&
    channel.whileReceiving(() =>
      threads.waiting(
        () => true,
        () => threads.runNext(ctx)
      )
    );
  return ran && channel.queue.length > 0 ? channel.take() : DONE;
}

function duration(value: Value): bigint {
  return (deref(value) as DurationValue).nanos;
}

const NANOS = 1_000_000_000n;

export function durationDebug(
  value: Value,
  precision: number | undefined,
  plus: boolean,
  checkLength: (length: number) => void
): string {
  const sign = plus ? '+' : '';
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
    return `${sign}${nanos / scale}${fraction ? `.${fraction}` : ''}${unit}`;
  }
  // The digits past the precision round half to even, as std's `Debug` does.
  const digits = Math.min(precision, scale.toString().length - 1);
  const step = 10n ** BigInt(digits);
  const kept = (nanos * step) / scale;
  const twice = 2n * ((nanos * step) % scale);
  const rounded = twice > scale || (twice === scale && kept % 2n === 1n) ? kept + 1n : kept;
  const whole = sign + String(rounded / step);
  checkLength(whole.length + unit.length + (precision > 0 ? 1 + precision : 0));
  if (precision === 0) return whole + unit;
  const fraction = (rounded % step).toString().padStart(digits, '0').padEnd(precision, '0');
  return `${whole}.${fraction}${unit}`;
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
  // Whether a thread has ended depends on time and on running threads side by side, which threads run to their ends one
  // at a time do not keep.
  'JoinHandle<_>::is_finished': (_args, ctx) => refuseIsFinished(ctx),
  'JoinHandle<_>::thread': ([handle]) => (deref(handle) as ThreadHandle).id,
  'ScopedJoinHandle<_>::join': ([handle], ctx) => join(ctx, handle),
  'ScopedJoinHandle<_>::is_finished': (_args, ctx) => refuseIsFinished(ctx),
  'Scope::spawn': ([scope, f], ctx) => {
    const thread = spawn(ctx, f);
    (deref(scope) as ThreadHandle[]).push(thread);
    return thread;
  },
  'std::thread::scope': ([f], ctx) => threadScope(ctx, f),
  'std::thread::sleep': (_args, ctx) => {
    // A sleeping thread could go on at any time, which a thread it runs on top of may be waiting for. While it holds a
    // lock, the others start later, as one that took the lock would wait until it lets go. A spawned thread's first
    // sleep lets none run, so threads that each sleep once before a step take it in spawn order, not nested in reverse;
    // its later sleeps (a polling loop) let them run.
    const threads = scheduler(ctx);
    // A sleep counts toward the first one whether or not the thread holds a lock.
    const first = threads.firstSleep();
    if (threads.holdsLock() || first) return UNIT_VALUE;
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
  'Condvar::wait': waitOnCondvar,
  'Condvar::notify_one': ([self]) => notifyCondvar(self, false),
  'Condvar::notify_all': ([self]) => notifyCondvar(self, true),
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
    return ok(ctx, UNIT_VALUE);
  },
  'Receiver<_>::recv': ([receiver], ctx) => {
    const message = receive(ctx, receiver);
    return message === undefined ? err(ctx, new StructValue(recvErrorDef(ctx), [])) : ok(ctx, message);
  },
  'Receiver<_>::try_recv': ([receiver], ctx) => {
    const channel = deref(receiver) as ChannelEnd;
    const message = tryReceive(ctx, channel);
    if (message !== DONE) return ok(ctx, message);
    // `Empty` while a `Sender` is left, `Disconnected` once every one has gone.
    return err(ctx, new EnumValue(tryRecvErrorDef(ctx), channel.senders > 0 ? 0 : 1, []));
  },
  'Receiver<_>::iter': ([receiver], ctx) => receiverIter(ctx, receiver, true),
  'Receiver<_>::try_iter': ([receiver], ctx) => receiverIter(ctx, receiver, false),
  'Duration::new': ([secs, nanos], ctx) => {
    const total = (secs as bigint) * NANOS + (nanos as bigint);
    return bounded(ctx, total, DURATION_OVERFLOW.new);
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
  'Duration::add': ([a, b], ctx) => bounded(ctx, duration(a) + duration(b), DURATION_OVERFLOW.add),
  'Duration::sub': ([a, b], ctx) => bounded(ctx, duration(a) - duration(b), DURATION_OVERFLOW.sub),
  'Duration::mul': ([d, factor], ctx) => bounded(ctx, duration(d) * (factor as bigint), DURATION_OVERFLOW.mul),
  'Duration::div': ([d, divisor], ctx) => divided(ctx, d, divisor),
  // `u32 * Duration`, the one operator impl std gives `u32` with a right operand that is not a number.
  'u32::mul': ([factor, d], ctx) => bounded(ctx, (factor as bigint) * duration(d), DURATION_OVERFLOW.mul),
  'Duration::add_assign': ([d, other], ctx) =>
    assigned(d, bounded(ctx, duration(d) + duration(other), DURATION_OVERFLOW.add)),
  'Duration::sub_assign': ([d, other], ctx) =>
    assigned(d, bounded(ctx, duration(d) - duration(other), DURATION_OVERFLOW.sub)),
  'Duration::mul_assign': ([d, factor], ctx) =>
    assigned(d, bounded(ctx, duration(d) * (factor as bigint), DURATION_OVERFLOW.mul)),
  'Duration::div_assign': ([d, divisor], ctx) => assigned(d, divided(ctx, d, divisor)),
});

/** Where and how std panics for a `Duration` out of its range (an overflow or a negative result). */
const DURATION_OVERFLOW = {
  new: ['overflow in Duration::new', 'core/src/time.rs:201:18'],
  add: ['overflow when adding durations', 'core/src/time.rs:1257:31'],
  sub: ['overflow when subtracting durations', 'core/src/time.rs:1277:31'],
  mul: ['overflow when multiplying duration by scalar', 'core/src/time.rs:1297:31'],
} as const;

/** A `Duration` of `nanos`, which panics as std does when it is out of range. */
function bounded(ctx: NativeContext, nanos: bigint, [message, location]: readonly [string, string]): DurationValue {
  if (nanos < 0n || nanos > MAX_DURATION) libraryPanic(ctx, message, location);
  return new DurationValue(nanos);
}

function divided(ctx: NativeContext, d: Value, divisor: Value): DurationValue {
  // std panics where the division is written.
  if (divisor === 0n) panic(ctx, 'divide by zero error when dividing duration by scalar');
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

function refuseIsFinished(ctx: NativeContext): never {
  throw new UnsupportedAtRun(
    'スレッドが終わったかを確かめること（is_finished）は、この採点環境では使えません。',
    ctx.span
  );
}
