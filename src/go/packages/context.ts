import type { Entity } from '../entities';
import { equalityOf } from '../equality';
import { newError } from '../errorValues';
import { addMethod, definePackage, fn, namedType, nativeFunc, nativeFunction, opaqueType, typeEntity } from '../native';
import { closeChannel, goroutineFunction, makeChannel, scheduler, select } from '../scheduler';
import {
  ANY,
  type ChanType,
  ERROR_TYPE,
  identical,
  isComparable,
  type NamedType,
  pointerTo,
  type StructType,
  typeString,
} from '../types';
import { Cell, type Channel, GoStruct, Iface, Pointer, type Value } from '../values';
import * as goTime from './goTime';
import { timeString } from './goTimeFormat';
import { implementsInterface, libraryVariable } from './io';
import { BOOL, callMethod, goString, receiverStruct, resumeFunction, spendFor, STRING, stringPanic } from './support';
import { DURATION, now, TIME, timeOf, timeValue, until, ZERO_TIME } from './time';

const EMPTY_STRUCT: StructType = { kind: 'struct', fields: [] };
const DONE: ChanType = { kind: 'chan', dir: 'receive', element: EMPTY_STRUCT };
const NO_ARGS = fn([], []);
const STRINGER = { kind: 'interface' as const, methods: [{ name: 'String', type: fn([], [STRING]) }] };

const CONTEXT = namedType('context', 'Context', {
  kind: 'interface',
  methods: [
    { name: 'Deadline', type: fn([], [TIME, BOOL]) },
    { name: 'Done', type: fn([], [DONE]) },
    { name: 'Err', type: fn([], [ERROR_TYPE]) },
    { name: 'Value', type: fn([ANY], [ANY]) },
  ],
});
const CANCEL_FUNC = namedType('context', 'CancelFunc', NO_ARGS);
const CANCEL_CAUSE_FUNC = namedType('context', 'CancelCauseFunc', fn([ERROR_TYPE], []));

const DEADLINE_ERROR = namedType('context', 'deadlineExceededError', EMPTY_STRUCT);
addMethod(DEADLINE_ERROR, 'Error', fn([], [STRING]), () => 'context deadline exceeded');
addMethod(DEADLINE_ERROR, 'Timeout', fn([], [BOOL]), () => true);
addMethod(DEADLINE_ERROR, 'Temporary', fn([], [BOOL]), () => true);
const CANCELED = newError('context canceled');
const DEADLINE_EXCEEDED = new Iface(DEADLINE_ERROR, new GoStruct([]));

/** The key that a context answers with the nearest context that can be cancelled, as Go's `&cancelCtxKey`. */
const CANCEL_KEY = new Iface(
  pointerTo(namedType('context', 'cancelCtxKey', EMPTY_STRUCT)),
  new Pointer(new Cell(0n), 'v')
);

interface ContextNode {
  /** What `String` adds to the name of the parent, or the whole name of a context without one. */
  name: () => string;
  parent?: Value;
  deadline?: goTime.Time;
  entry?: { key: Value; value: Value };
  cancellation?: Cancellation;
  /** Whether the parent's cancellation and deadline do not reach this context. */
  detached?: boolean;
}

class Cancellation {
  readonly done: Channel = makeChannel(0, () => new GoStruct([]));
  error: Value;
  cause: Value;
  after?: { task: Value };
  readonly state: GoStruct = new GoStruct([], {
    roots: () => [
      this.done,
      this.error,
      this.cause,
      this.after?.task,
      Array.from(this.children, (child) => child.state),
    ],
  });
  private readonly children = new Set<Cancellation>();
  private parent: Cancellation | undefined;

  constructor(private readonly onCancel?: () => void) {}

  /** Cancels this context and those below it, in a loop, since they can be nested deeper than the host's stack. */
  cancel(error: Value, cause: Value = error): void {
    this.parent?.children.delete(this);
    const pending: Cancellation[] = [this];
    for (let next = pending.pop(); next; next = pending.pop()) {
      if (next.error !== undefined) continue;
      spendFor(1);
      next.error = error;
      next.cause = cause;
      closeChannel(next.done);
      for (const child of [...next.children].toReversed()) pending.push(child);
      next.children.clear();
      next.onCancel?.();
      if (next.after) {
        const callback = goroutineFunction(next.after.task);
        next.after = undefined;
        scheduler().spawn(() => resumeFunction(callback, []), [callback]);
      }
    }
  }

  /** Cancels this context when `parent` is cancelled. */
  follow(parent: Value): void {
    const done = callMethod(parent, 'Done') as Channel | undefined;
    if (!done) return;
    if (done.closed) {
      this.cancel(callMethod(parent, 'Err') as Value, causeOf(parent));
      return;
    }
    const nearest = cancellationOf(parent);
    if (nearest?.done === done) {
      this.parent = nearest;
      nearest.children.add(this);
      return;
    }
    // A context type of the program has a Done channel of its own, which only a goroutine can wait for.
    const cancel = (): void => this.cancel(callMethod(parent, 'Err') as Value, causeOf(parent));
    const channels = [done, this.done];
    scheduler().spawn(
      function* () {
        const { index } = yield* select(
          channels.map((channel) => ({ kind: 'receive', channel })),
          false
        );
        if (index === 0) cancel();
      },
      [parent, this.state, ...channels]
    );
  }
}

const BACKGROUND = contextType('backgroundCtx');
const TODO = contextType('todoCtx');
const CANCEL_CONTEXT = contextType('cancelCtx', true);
const TIMER_CONTEXT = contextType('timerCtx', true);
const VALUE_CONTEXT = contextType('valueCtx', true);
const WITHOUT_CANCEL_CONTEXT = contextType('withoutCancelCtx');

const members: Record<string, Entity> = {
  Context: typeEntity(CONTEXT),
  CancelFunc: typeEntity(CANCEL_FUNC),
  CancelCauseFunc: typeEntity(CANCEL_CAUSE_FUNC),
  Canceled: libraryVariable('Canceled', ERROR_TYPE, CANCELED),
  DeadlineExceeded: libraryVariable('DeadlineExceeded', ERROR_TYPE, DEADLINE_EXCEEDED),
  Background: nativeFunction('Background', fn([], [CONTEXT]), () =>
    newContext(BACKGROUND, { name: () => 'context.Background' })
  ),
  TODO: nativeFunction('TODO', fn([], [CONTEXT]), () => newContext(TODO, { name: () => 'context.TODO' })),
  WithCancel: nativeFunction('WithCancel', fn([CONTEXT], [CONTEXT, CANCEL_FUNC]), ([parent]) => {
    const [context, cancellation] = cancelContext(parent);
    return [context, cancelFunction(cancellation)];
  }),
  WithCancelCause: nativeFunction('WithCancelCause', fn([CONTEXT], [CONTEXT, CANCEL_CAUSE_FUNC]), ([parent]) => {
    const [context, cancellation] = cancelContext(parent);
    const cancel = nativeFunc(
      ([cause]) => {
        cancellation.cancel(CANCELED, cause);
        return [];
      },
      [context]
    );
    return [context, cancel];
  }),
  WithDeadline: nativeFunction('WithDeadline', fn([CONTEXT, TIME], [CONTEXT, CANCEL_FUNC]), ([parent, deadline]) =>
    deadlineContext(parent, timeOf(deadline))
  ),
  WithDeadlineCause: nativeFunction(
    'WithDeadlineCause',
    fn([CONTEXT, TIME, ERROR_TYPE], [CONTEXT, CANCEL_FUNC]),
    ([parent, deadline, cause]) => deadlineContext(parent, timeOf(deadline), cause)
  ),
  WithTimeout: nativeFunction('WithTimeout', fn([CONTEXT, DURATION], [CONTEXT, CANCEL_FUNC]), ([parent, timeout]) =>
    deadlineContext(parent, goTime.add(now(), timeout as bigint))
  ),
  WithTimeoutCause: nativeFunction(
    'WithTimeoutCause',
    fn([CONTEXT, DURATION, ERROR_TYPE], [CONTEXT, CANCEL_FUNC]),
    ([parent, timeout, cause]) => deadlineContext(parent, goTime.add(now(), timeout as bigint), cause)
  ),
  WithValue: nativeFunction('WithValue', fn([CONTEXT, ANY, ANY], [CONTEXT]), ([parent, key, value]) => {
    requireParent(parent);
    if (key === undefined) stringPanic('nil key');
    if (!isComparable((key as Iface).type)) stringPanic('key is not comparable');
    const name = (): string => `.WithValue(${stringify(key)}, ${stringify(value)})`;
    return newContext(VALUE_CONTEXT, { name, parent, entry: { key, value } });
  }),
  WithoutCancel: nativeFunction('WithoutCancel', fn([CONTEXT], [CONTEXT]), ([parent]) => {
    requireParent(parent);
    return newContext(WITHOUT_CANCEL_CONTEXT, { name: () => '.WithoutCancel', parent, detached: true });
  }),
  Cause: nativeFunction('Cause', fn([CONTEXT], [ERROR_TYPE]), ([context]) => causeOf(context)),
  AfterFunc: nativeFunction('AfterFunc', fn([CONTEXT, NO_ARGS], [fn([], [BOOL])]), ([context, task]) => {
    const cancellation = new Cancellation();
    cancellation.after = { task };
    cancellation.follow(context);
    return nativeFunc(() => {
      if (!cancellation.after) return false;
      cancellation.after = undefined;
      cancellation.cancel(CANCELED);
      return true;
    }, [cancellation.state]);
  }),
};

export const CONTEXT_PACKAGE = definePackage('context', members);

function contextType(name: string, pointer = false): NamedType {
  const type = opaqueType(namedType('context', name, EMPTY_STRUCT));
  const define = (
    method: string,
    signature: ReturnType<typeof fn>,
    impl: (node: ContextNode, args: Value[]) => Value | Value[]
  ): void => {
    addMethod(type, method, signature, (receiver, args) => impl(nodeOf(receiver), args), pointer);
  };
  define('Deadline', fn([], [TIME, BOOL]), (node) => {
    const [found, foreign] = findContext(node, ({ deadline }) => deadline !== undefined, cancellingParent);
    if (found?.deadline) return [timeValue(found.deadline), true];
    return foreign === undefined ? [timeValue(ZERO_TIME), false] : callMethod(foreign, 'Deadline');
  });
  define('Done', fn([], [DONE]), (node) => fromCancellation(node, 'Done', ({ done }) => done));
  define('Err', fn([], [ERROR_TYPE]), (node) => fromCancellation(node, 'Err', ({ error }) => error));
  define('Value', fn([ANY], [ANY]), (node, [key]) => valueFor(node, key));
  define('String', fn([], [STRING]), (node) => {
    const chain = [node];
    let { parent } = node;
    for (let next = contextOf(parent); next; next = contextOf(parent)) {
      chain.push(next);
      ({ parent } = next);
    }
    const names = parent === undefined ? [] : [contextName(parent)];
    for (const context of chain.toReversed()) names.push(context.name());
    return names.join('');
  });
  return type;
}

/** The parent whose cancellation and deadline reach the context. */
function cancellingParent(node: ContextNode): Value {
  return node.detached ? undefined : node.parent;
}

function fromCancellation(node: ContextNode, method: 'Done' | 'Err', read: (from: Cancellation) => Value): Value {
  const [found, foreign] = findContext(node, ({ cancellation }) => cancellation !== undefined, cancellingParent);
  if (found?.cancellation) return read(found.cancellation);
  return foreign && (callMethod(foreign, method) as Value);
}

function valueFor(node: ContextNode, key: Value): Value {
  const isCancelKey = key === CANCEL_KEY;
  const equals = equalityOf(ANY);
  const [found, foreign] = findContext(
    node,
    ({ cancellation, entry }) =>
      isCancelKey ? cancellation !== undefined : entry !== undefined && equals(entry.key, key),
    isCancelKey ? cancellingParent : ({ parent }) => parent
  );
  if (found) return isCancelKey ? new Iface(pointerTo(CANCEL_CONTEXT), contextPointer(found)) : found.entry?.value;
  return foreign && (callMethod(foreign, 'Value', [key]) as Value);
}

/**
 * The nearest context from `node` upwards that `answers`, or else the first ancestor whose type the program defines,
 * which only its methods can ask. A loop, since a chain of contexts can be deeper than the host's stack.
 */
function findContext(
  node: ContextNode,
  answers: (node: ContextNode) => boolean,
  parentOf: (node: ContextNode) => Value
): [found: ContextNode | undefined, foreign: Value] {
  let current = node;
  while (!answers(current)) {
    spendFor(1);
    const parent = parentOf(current);
    const next = contextOf(parent);
    if (!next) return [undefined, parent];
    current = next;
  }
  return [current, undefined];
}

/** The state of a context of this package, and undefined for one whose type the program defines. */
function contextOf(context: Value): ContextNode | undefined {
  const value = (context as Iface | undefined)?.value;
  const struct = value instanceof Pointer ? value.load() : value;
  return struct instanceof GoStruct ? (struct.native?.context as ContextNode | undefined) : undefined;
}

function nodeOf(receiver: Value): ContextNode {
  const struct = receiver instanceof Pointer ? receiverStruct(receiver) : (receiver as GoStruct);
  return struct.native?.context as ContextNode;
}

function contextStruct(context: ContextNode): GoStruct {
  const { parent, entry, cancellation } = context;
  return new GoStruct([], {
    context,
    roots: () => [parent, entry?.key, entry?.value, cancellation?.state],
  });
}

function contextPointer(context: ContextNode): Pointer {
  return new Pointer(new Cell(contextStruct(context)), 'v');
}

function newContext(type: NamedType, node: ContextNode): Value {
  if (type === BACKGROUND || type === TODO || type === WITHOUT_CANCEL_CONTEXT) {
    return new Iface(type, contextStruct(node));
  }
  return new Iface(pointerTo(type), contextPointer(node));
}

function requireParent(parent: Value): void {
  if (parent === undefined) stringPanic('cannot create context from nil parent');
}

function cancelContext(parent: Value): [Value, Cancellation] {
  requireParent(parent);
  const cancellation = new Cancellation();
  const context = newContext(CANCEL_CONTEXT, { name: () => '.WithCancel', parent, cancellation });
  cancellation.follow(parent);
  return [context, cancellation];
}

function deadlineContext(parent: Value, deadline: goTime.Time, cause?: Value): Value[] {
  requireParent(parent);
  const [current, hasDeadline] = callMethod(parent, 'Deadline') as [Value, boolean];
  if (hasDeadline && goTime.compare(timeOf(current), deadline) < 0) {
    const [context, cancellation] = cancelContext(parent);
    return [context, cancelFunction(cancellation)];
  }
  const running = scheduler();
  let timer: ReturnType<typeof running.addTimer> | undefined;
  const cancellation = new Cancellation(() => {
    if (timer) running.removeTimer(timer);
    timer = undefined;
  });
  const name = (): string => {
    const left = goTime.durationString(until(deadline));
    return `.WithDeadline(${timeString(deadline)} [${left}])`;
  };
  const context = newContext(TIMER_CONTEXT, { name, parent, deadline, cancellation });
  cancellation.follow(parent);
  const delay = until(deadline);
  if (delay <= 0n) cancellation.cancel(DEADLINE_EXCEEDED, cause);
  else if (cancellation.error === undefined) {
    timer = running.addTimer(delay, () => cancellation.cancel(DEADLINE_EXCEEDED, cause), undefined, [
      cause,
      cancellation.state,
    ]);
  }
  return [context, cancelFunction(cancellation)];
}

function cancelFunction(cancellation: Cancellation): Value {
  return nativeFunc(() => {
    cancellation.cancel(CANCELED);
    return [];
  }, [cancellation.state]);
}

function cancellationOf(context: Value): Cancellation | undefined {
  const found = callMethod(context, 'Value', [CANCEL_KEY]) as Iface | undefined;
  return found && identical(found.type, pointerTo(CANCEL_CONTEXT)) ? nodeOf(found.value).cancellation : undefined;
}

function causeOf(context: Value): Value {
  const error = callMethod(context, 'Err') as Value;
  if (error === undefined) return undefined;
  return cancellationOf(context)?.cause ?? error;
}

function contextName(context: Value): string {
  if (implementsInterface(context, STRINGER)) return callMethod(context, 'String') as string;
  return goString(typeString((context as Iface).type));
}

function stringify(value: Value): string {
  if (value === undefined) return '<nil>';
  if (implementsInterface(value, STRINGER)) return callMethod(value, 'String') as string;
  const { type, value: inner } = value as Iface;
  return type.kind === 'basic' && type.basic === 'string' ? (inner as string) : goString(typeString(type));
}
