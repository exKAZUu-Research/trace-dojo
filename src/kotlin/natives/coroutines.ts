import type { Frame, Runtime, Suspension } from '../runtime';
import { KObject, UNIT, type Value } from '../values';
import { callCollectionMember } from './collectionTraversal';
import { defineNative, defineSuspendNative, libraryClass, throwError } from './registry';

/**
 * Where a sequence builder's iterator is, as kotlin.sequences.SequenceBuilderIterator's states say: waiting to resume
 * its block, holding an element its block yielded, done when the block ended, and failed while the block runs or after
 * it threw, when asking for more throws, as the block cannot resume.
 */
type BuilderPhase =
  | { kind: 'notReady' }
  | { kind: 'ready'; value: Value }
  | { kind: 'delegated' }
  | { kind: 'delegateReady' }
  | { kind: 'done' }
  | { kind: 'failed' };

/**
 * A sequence builder's coroutine: the generator of its block, which runs only while a consumer asks for the next
 * element, the frames it had pushed when it last suspended, which leave the runtime's stack until it resumes, and its
 * phase, which only `advance` and `next` change.
 */
interface BuilderState {
  block: KObject | undefined;
  delegate: Value;
  coroutine: Suspension | undefined;
  frames: Frame[];
  unshownAtomicCall: boolean;
  resumedTraceState: Runtime['resumedTraceState'];
  phase: BuilderPhase;
}

function stateOf(receiver: Value): BuilderState {
  return (receiver as KObject).native as unknown as BuilderState;
}

defineNative('kotlin.sequences.iterator(SequenceScope<T>.() -> Unit)', (_frame, _receiver, [block]) => {
  const iterator = new KObject(libraryClass('kotlin.sequences.SequenceBuilderIterator'));
  const state: BuilderState = {
    block: block as KObject,
    delegate: undefined,
    coroutine: undefined,
    frames: [],
    unshownAtomicCall: false,
    resumedTraceState: undefined,
    phase: { kind: 'notReady' },
  };
  iterator.native = state as unknown as Record<string, unknown>;
  return iterator;
});

/** Resumes the builder's block until it yields an element or ends, as `hasNext` does. */
// code-gauge-allow functionNcss -- One resumable loop owns coroutine frame transitions and exception propagation.
function advance(frame: Frame, receiver: Value): boolean {
  const state = stateOf(receiver);
  switch (state.phase.kind) {
    case 'ready':
    case 'delegateReady': {
      return true;
    }
    case 'delegated': {
      if (delegateHasNext(frame, state.delegate)) {
        state.phase = { kind: 'delegateReady' };
        return true;
      }
      state.delegate = undefined;
      break;
    }
    case 'done': {
      return false;
    }
    case 'failed': {
      return throwError(frame, 'java.lang.IllegalStateException', 'Iterator has failed.');
    }
    case 'notReady': {
      break;
    }
  }
  const { runtime } = frame;
  const base = runtime.frames.length;
  runtime.frames.push(...state.frames);
  const consumerAtomicCall = runtime.steps.swapUnshownAtomicCall(state.unshownAtomicCall);
  const consumerTraceState = runtime.resumedTraceState;
  runtime.resumedTraceState = state.resumedTraceState;
  // Failed until the block suspends or ends, so that resuming it from inside fails and a throw leaves it failed.
  state.phase = { kind: 'failed' };
  try {
    if (!state.coroutine) {
      const run = state.block?.suspendFunction;
      if (!run) throw new Error('A sequence builder without its block');
      state.coroutine = run.call(frame, [receiver]);
    }
    const step = state.coroutine.next();
    state.phase = step.done
      ? { kind: 'done' }
      : state.delegate !== undefined
        ? { kind: 'delegateReady' }
        : { kind: 'ready', value: step.value };
  } finally {
    state.frames = runtime.frames.splice(base);
    state.unshownAtomicCall = runtime.steps.swapUnshownAtomicCall(consumerAtomicCall);
    state.resumedTraceState = runtime.resumedTraceState;
    runtime.resumedTraceState = consumerTraceState;
    if (state.phase.kind === 'done' || state.phase.kind === 'failed') {
      if (state.unshownAtomicCall) runtime.steps.completeAtomicCall();
      state.block = undefined;
      state.delegate = undefined;
      state.coroutine = undefined;
      state.frames = [];
      state.resumedTraceState = undefined;
    }
  }
  return state.phase.kind === 'ready' || state.phase.kind === 'delegateReady';
}

defineNative('kotlin.sequences.SequenceBuilderIterator.hasNext()', (frame, receiver) => advance(frame, receiver));
defineNative('kotlin.sequences.SequenceBuilderIterator.next()', (frame, receiver) => {
  if (!advance(frame, receiver)) return throwError(frame, 'java.util.NoSuchElementException');
  const state = stateOf(receiver);
  if (state.phase.kind === 'delegateReady') {
    state.phase = { kind: 'delegated' };
    return callCollectionMember(frame, state.delegate, 'kotlin.collections.Iterator', 'next');
  }
  const { value } = state.phase as { kind: 'ready'; value: Value };
  state.phase = { kind: 'notReady' };
  return value;
});
defineSuspendNative('kotlin.sequences.SequenceBuilderIterator.yield(T)', function* (_caller, _receiver, [value]) {
  yield value;
  return UNIT;
});

defineSuspendNative(
  'kotlin.sequences.SequenceBuilderIterator.yieldAll(Iterator<T>)',
  function* (frame, receiver, [iterator]) {
    if (delegateHasNext(frame, iterator)) {
      stateOf(receiver).delegate = iterator;
      // advance checks the delegate before it uses the yielded value.
      yield UNIT;
    }
    return UNIT;
  }
);

function delegateHasNext(frame: Frame, iterator: Value): boolean {
  return callCollectionMember(frame, iterator, 'kotlin.collections.Iterator', 'hasNext') === true;
}
