import { AsyncTask } from '../asyncTask';
import { AwaitRequest, LISTENER_CANCELLED, YieldEachRequest } from '../awaitSteps';
import { scopedMemberName } from '../classes';
import { DartThrow, type Frame, type Runtime } from '../runtime';
import type { DartType } from '../types';
import { DartObject, NO_ARGUMENTS, type Value } from '../values';
import { define, nativeFunction } from './nativeSupport';

type AsyncBody = (frame: Frame) => Generator<unknown, unknown, Value>;

/** How a suspended body continues: with the value it waited for, or with an error thrown at its `await`. */
type Resumption = { kind: 'next'; value: unknown } | { kind: 'throw'; error: DartThrow };

/** An `async` or `async*` function's body in flight, which its `_SuspendState` object carries. */
interface SuspendedBody {
  frame: Frame;
  generator: Generator<unknown, unknown, Value> | undefined;
  /** Whether the body suspended once, after which the VM completes its future with an error synchronously. */
  hasSuspended: boolean;
  /** For `async*`: whether the body waits at a `yield` for its stream's listener rather than at an `await`. */
  atYield: boolean;
  /**
   * Whether an `await` threw from its future's own `then` before the body first suspended: the VM then raises an
   * error the body lets out, that one or a later one, as an uncaught error rather than completing its future with it,
   * as SDK 3.13.7 does, until the body suspends.
   */
  escapesUncaught?: boolean;
  /** For `async*`: whether the body has not started, which it does once its stream is listened to. */
  atStart: boolean;
  isStar: boolean;
  task: AsyncTask;
  values(): Iterable<Value>;
}

export function isPendingEntryFuture(runtime: Runtime, value: Value): boolean {
  return (
    value instanceof DartObject &&
    value.cls === runtime.links.classNamed('_Future') &&
    runtime.getProperty(value, asyncMember('_hasPendingResult'), undefined) === true
  );
}

/** Starts an `async` function's body in its frame, which runs until its first `await`, and returns its future. */
export function startAsync(frame: Frame, valueType: DartType, body: AsyncBody): Value {
  const { runtime } = frame;
  const future = runtime.links.construct(runtime, '_Future', '', [], undefined, [valueType]);
  const state = suspendState(runtime, future, frame, body, false);
  // The caller leaves the frame once this returns; nothing waits on the new future that could resume inside it.
  let next: Resumption | undefined = { kind: 'next', value: undefined };
  while (next) next = perform(runtime, state, advanceTask(state, next));
  frame.isSuspended = state.generator !== undefined;
  return future;
}

/** Creates an `async*` function's stream, whose body starts when the stream is listened to. */
export function startAsyncStar(frame: Frame, elementType: DartType, body: AsyncBody): Value {
  const { runtime } = frame;
  const controller = runtime.links.construct(runtime, '_AsyncStarStreamController', '', [], undefined, [elementType]);
  const state = suspendState(runtime, controller, frame, body, true);
  frame.isSuspended = true;
  return runtime.invoke(
    state.object,
    asyncMember('_startAsyncStar'),
    { positional: [], named: undefined },
    [],
    undefined
  );
}

function suspendState(
  runtime: Runtime,
  functionData: Value,
  frame: Frame,
  body: AsyncBody,
  isStar: boolean
): SuspendedBody & { object: DartObject } {
  const object = runtime.links.construct(runtime, '_SuspendState', '', [functionData]);
  const state: SuspendedBody & { object: DartObject } = {
    object,
    frame,
    generator: body(frame),
    hasSuspended: false,
    atYield: false,
    atStart: isStar,
    isStar,
    task: new AsyncTask(runtime.steps),
    *values() {
      if (!this.generator) return;
      for (const cell of frame.locals) yield cell?.v;
      for (const cell of frame.captured) yield cell.v;
      yield frame.receiver;
      yield* frame.temporaries;
    },
  };
  object.native = state as unknown as DartObject['native'];
  frame.asyncTask = state.task;
  return state;
}

/** The key of a private member of dart:async. */
function asyncMember(name: string): string {
  return scopedMemberName(name, 'dart:async');
}

/** What a body that stopped running asks for: to wait, to add to its stream, or to end its future or stream. */
type Outcome =
  | { kind: 'await'; value: Value; isNotFuture: boolean }
  | { kind: 'yield'; value: Value }
  | { kind: 'yieldEach'; stream: Value }
  | { kind: 'return'; value: Value }
  | { kind: 'throw'; error: DartThrow };

/** Runs the body from where it waits until it suspends again or ends, counting the steps it records meanwhile. */
function advanceTask(state: SuspendedBody, resumption: Resumption): Outcome {
  return state.task.run(() => advance(state, resumption));
}

function advance(state: SuspendedBody, resumption: Resumption): Outcome {
  const generator = state.generator as NonNullable<SuspendedBody['generator']>;
  let result: IteratorResult<unknown, unknown>;
  try {
    result =
      resumption.kind === 'throw' ? generator.throw(resumption.error) : generator.next(resumption.value as Value);
  } catch (error) {
    state.generator = undefined;
    state.task.isDone = true;
    if (error instanceof DartThrow) return { kind: 'throw', error };
    throw error;
  }
  if (result.done) {
    state.generator = undefined;
    state.task.isDone = true;
    const completion = result.value as { kind: string; value?: Value } | undefined;
    return { kind: 'return', value: completion?.kind === 'return' ? completion.value : undefined };
  }
  const request = result.value;
  if (request instanceof AwaitRequest) return { kind: 'await', value: request.value, isNotFuture: request.isNotFuture };
  if (request instanceof YieldEachRequest) return { kind: 'yieldEach', stream: request.stream };
  return { kind: 'yield', value: request as Value };
}

/** Calls a member of a body's `_SuspendState`. */
type StateCall = (name: string, ...positional: Value[]) => Value;

/**
 * Does what a suspended or finished body asked for, as the VM's `_SuspendState` does, giving how the body continues
 * at once when its stream's listener has gone.
 */
function perform(
  runtime: Runtime,
  state: SuspendedBody & { object: DartObject },
  outcome: Outcome
): Resumption | undefined {
  const call: StateCall = (name, ...positional) =>
    runtime.invoke(state.object, asyncMember(name), { positional, named: undefined }, [], undefined);
  switch (outcome.kind) {
    case 'return': {
      if (state.isStar) call('_returnAsyncStar');
      else call('_returnAsync', outcome.value);
      return undefined;
    }
    case 'throw': {
      const { value, stackTrace } = outcome.error;
      if (state.escapesUncaught) {
        state.escapesUncaught = false;
        call('_escapeAwait', value, stackTrace);
      } else {
        call('_handleException', state.hasSuspended, value, stackTrace);
      }
      return undefined;
    }
    case 'await': {
      return performAwait(state, outcome, call);
    }
    default: {
      return performYield(state, outcome, call);
    }
  }
}

function performAwait(
  state: SuspendedBody,
  outcome: Extract<Outcome, { kind: 'await' }>,
  call: StateCall
): Resumption | undefined {
  const wasSuspended = state.hasSuspended;
  state.hasSuspended = true;
  try {
    call(outcome.isNotFuture ? '_awaitNotFutureOfType' : '_await', outcome.value);
  } catch (error) {
    // A future of the program's own whose then throws throws at the await, inside the body, which has not
    // suspended there.
    if (!(error instanceof DartThrow)) throw error;
    state.hasSuspended = wasSuspended;
    // Only an async function's body raises it so; an async* body's stream reports it, as any error, to its listener.
    if (!wasSuspended && !state.isStar) state.escapesUncaught = true;
    return { kind: 'throw', error };
  }
  state.escapesUncaught = false;
  return undefined;
}

function performYield(
  state: SuspendedBody,
  outcome: Extract<Outcome, { kind: 'yield' | 'yieldEach' }>,
  call: StateCall
): Resumption | undefined {
  state.hasSuspended = true;
  let cancelled: Value;
  try {
    cancelled =
      outcome.kind === 'yieldEach'
        ? call('_yieldEachAsyncStar', outcome.stream)
        : call('_yieldAsyncStar', outcome.value);
  } catch (error) {
    // A stream yield* cannot listen to, as one already listened to, throws at the yield*, inside the body.
    if (error instanceof DartThrow) return { kind: 'throw', error };
    throw error;
  }
  // An `async*` body's `yield` ends it when the stream's listener has gone, and otherwise waits for the listener.
  if (cancelled === true) return { kind: 'next', value: LISTENER_CANCELLED };
  state.atYield = true;
  return undefined;
}

interface LaterResumption {
  state: SuspendedBody & { object: DartObject };
  resumption: Resumption;
}

type LaterWork = LaterResumption | { continuation: Value };
const laterWork = new WeakMap<Runtime, LaterWork[][]>();

define('_SuspendState._resumeCallback', (runtime, self, [value, exception, stackTrace]) => {
  const state = (self as DartObject).native as unknown as SuspendedBody & { object: DartObject };
  const resumption: Resumption =
    exception === undefined
      ? { kind: 'next', value }
      : { kind: 'throw', error: runtime.newThrow(exception, stackTrace) };
  let pending = true;
  const callback = nativeFunction(0, () => {
    pending = false;
    drainResumptions(runtime, { state, resumption });
    return;
  });
  // The queued callback owns the result until delivery, then the resumed body owns it.
  callback.native = { values: () => (pending ? [self, value, exception, stackTrace] : []) };
  return callback;
});

define('_SuspendState._resume', (runtime, self, [value, exception, stackTrace]) => {
  const state = (self as DartObject).native as unknown as SuspendedBody & { object: DartObject };
  let next: Resumption | undefined;
  if (exception !== undefined) {
    next = { kind: 'throw', error: runtime.newThrow(exception, stackTrace) };
  } else if (state.atYield && value === true) {
    next = { kind: 'next', value: LISTENER_CANCELLED };
  } else {
    next = { kind: 'next', value: state.atStart || state.atYield ? undefined : value };
  }
  drainResumptions(runtime, { state, resumption: next });
  return;
});

define('_SuspendState._resumeLater', (runtime, self, [value, exception, stackTrace, continuation]) => {
  const state = (self as DartObject).native as unknown as SuspendedBody & { object: DartObject };
  const resumption: Resumption =
    exception === undefined
      ? { kind: 'next', value }
      : { kind: 'throw', error: runtime.newThrow(exception, stackTrace) };
  const later = laterWork.get(runtime)?.at(-1);
  const job = { state, resumption };
  if (later) {
    if (continuation !== undefined) later.push({ continuation });
    later.push(job);
  } else {
    drainResumptions(runtime, job, continuation);
  }
  return;
});

function drainResumptions(runtime: Runtime, first: LaterResumption, continuation?: Value): void {
  const stack = laterWork.get(runtime) ?? [];
  laterWork.set(runtime, stack);
  const later: LaterWork[] = [];
  if (continuation !== undefined) later.push({ continuation });
  stack.push(later);
  const roots = (): Iterable<Value> => resumptionRoots(later);
  runtime.roots.add(roots);
  try {
    // A resumed body's work runs before the rest of the listeners on the Future that resumed it.
    for (let work: LaterWork | undefined = first; work; work = later.pop()) {
      if ('continuation' in work) runtime.callValue(work.continuation, NO_ARGUMENTS, [], undefined);
      else resume(runtime, work.state, work.resumption);
    }
  } finally {
    runtime.roots.delete(roots);
    stack.pop();
  }
}

function* resumptionRoots(later: readonly LaterWork[]): Iterable<Value> {
  for (const work of later) {
    if ('continuation' in work) {
      yield work.continuation;
    } else {
      yield work.state.object;
      const { resumption } = work;
      if (resumption.kind === 'throw') {
        yield resumption.error.value;
        yield resumption.error.stackTrace;
      } else if (resumption.value instanceof DartObject) {
        yield resumption.value;
      }
    }
  }
}

/** Runs a body from where it waits until it suspends again or ends. */
function resume(runtime: Runtime, state: SuspendedBody & { object: DartObject }, first: Resumption): void {
  const { frame } = state;
  let next: Resumption | undefined = first;
  state.atStart = false;
  while (next && state.generator) {
    state.atYield = false;
    runtime.enter(frame);
    let outcome: Outcome;
    try {
      outcome = advanceTask(state, next);
    } finally {
      frame.isSuspended = state.generator !== undefined;
      runtime.exit(frame);
    }
    // The body has left its frame, so that code its future or stream runs now does not run inside it.
    next = perform(runtime, state, outcome);
  }
}

define('_scheduleImmediate', (runtime, _self, [callback]) => {
  runtime.events.scheduleImmediate(callback);
  return;
});

define('_Timer._schedule', (runtime, self, [delay]) => {
  runtime.events.schedule(self as DartObject, Number(delay));
  return;
});

define('_Timer._reschedule', (runtime, self, [period]) => {
  runtime.events.reschedule(self as DartObject, Number(period));
  return;
});

define('_Timer._skipMissedTicks', (runtime, self, [period]) =>
  BigInt(runtime.events.skipMissedTicks(self as DartObject, Number(period)))
);

define('_hasEventDue', (runtime) => runtime.events.hasTimerDue());

define('_Timer._unschedule', (runtime, self) => {
  runtime.events.unschedule(self as DartObject);
  return;
});

define('_DeferredLoading._markLoaded', (runtime, _self, [prefix]) => {
  runtime.loadedPrefixes.add(prefix as string);
  return;
});
