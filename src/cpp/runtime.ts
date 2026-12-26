import { ByteStream } from '../c/library/support';
import { ExecutionBudget, LIMITS } from '../interpreter/limits';
import { type ProgramInput, ProgramIO } from '../interpreter/programIo';
import { StepTracker } from '../interpreter/stepTracker';
import type { TracedFrame, TracedRuntime } from '../interpreter/traceRecorder';
import { type TurtleState, TurtleWorld } from '../interpreter/turtleWorld';
import { byteAt } from './bytes';
import type { Coroutine } from './coroutines';
import { type CppException, CppRuntimeError, ProgramAbort } from './errors';
import { OPEN_MODE, StreamValue } from './library/iostream';
import { utf8 } from './literals';
import type { FunctionInfo, Type } from './types';
import {
  Box,
  childValues,
  CObject,
  containerFunctionObjects,
  endLifetime,
  type FunctionRef,
  holdValues,
  Liveness,
  Ptr,
  Store,
  type Value,
} from './values';

/** How a statement ended: normally (undefined), or by `break`, `continue`, or `return`. */
export const BREAK = 1;
export const CONTINUE = 2;
export const RETURN = 3;
/** A `goto`, whose label `Frame.gotoLabel` names. */
export const GOTO = 4;
export type Completion = number | undefined;

export type Exec = (frame: Frame) => Completion;
export type Eval<T = Value> = (frame: Frame) => T;

/** A variable of a function, which the trace shows while it is in scope. */
export interface LocalInfo {
  name: string;
  slot: number;
  type: Type;
  isParameter: boolean;
}

export interface CompiledFunction {
  slotCount: number;
  /** The variables in the order of their declarations. */
  locals: LocalInfo[];
  /** Runs the body in a frame whose parameters are bound, leaving the result in `frame.returnValue`. */
  body: (frame: Frame) => void;
}

/** What a slot of a frame holds: the storage of a variable, or the location a reference variable designates. */
export type Slot = Store | Ptr | undefined;

/** An object waiting for the end of the full-expression that created it, when its destructor runs. */
export interface Temporary {
  object: Value;
  destroy: (frame: Frame, object: Value) => void;
}

/** How many frames, of the program's and the library's together, one program frame may stand for at most. */
const LIBRARY_FRAME_ALLOWANCE = 5;

export class Frame implements TracedFrame {
  readonly slots: Slot[];
  returnValue: Value | Ptr = undefined;
  readonly temporaries: Temporary[] = [];
  /** Whether the full-expressions of the frame leave their temporaries to the coroutine statement that awaits. */
  retainsTemporaries = false;
  /** Values the frame holds outside its variables, such as an exception a handler runs for. */
  readonly pending: (Value | Ptr)[] = [];
  readonly evaluationRoots: Value[] = [];
  // A called function's body is indeterminately sequenced with the caller's other operand evaluations.
  private operandAccesses?: OperandAccesses;
  /** The slot of the local variable that a `return` returned without copying (the named return value). */
  nrvoSlot: number | undefined;
  gotoLabel = '';

  /**
   * @param self The location of the object a member function runs for, which `this` points to.
   */
  constructor(
    readonly runtime: Runtime,
    readonly fn: FunctionInfo | undefined,
    public callRow: number | undefined,
    slotCount: number,
    readonly self: Ptr | undefined,
    readonly compiled: CompiledFunction | undefined
  ) {
    this.slots = Array.from({ length: slotCount });
  }

  get thisObject(): CObject | undefined {
    const store = this.self?.store;
    if (!store) return undefined;
    const value = store instanceof Box ? store.value : (store as Store).get(this.self?.index ?? 0);
    return value instanceof CObject ? value : undefined;
  }

  /** Runs a function body that executes in this frame, which is sequenced apart from the caller's operands. */
  callBody<T>(run: () => T): T {
    const saved = this.operandAccesses;
    this.operandAccesses = undefined;
    try {
      return run();
    } finally {
      this.operandAccesses = saved;
    }
  }

  unsequencedOperands<T>(
    first: Eval<unknown>,
    second: Eval<unknown>,
    use: (firstValue: unknown, secondValue: unknown) => T
  ): T {
    const parent = this.operandAccesses;
    const scope = new OperandAccesses(parent);
    this.operandAccesses = scope;
    try {
      return holdAll(
        this,
        [
          first,
          (frame) => {
            scope.inSecondOperand = true;
            return second(frame);
          },
        ],
        ([a, b]) => {
          this.operandAccesses = parent;
          return use(a, b);
        }
      );
    } finally {
      this.operandAccesses = parent;
    }
  }

  readScalar(location: Ptr, size: number): Value {
    this.trackScalar(location, size, false);
    return location.read();
  }

  writeScalar(location: Ptr, size: number, value: Value): void {
    this.trackScalar(location, size, true);
    location.write(value);
  }

  private trackScalar(location: Ptr, size: number, write: boolean): void {
    if (!this.operandAccesses) return;
    const { store, index } = location.byteAddress(size);
    if (!store) return;
    // The scopes nest as the source's operands do, so this bookkeeping costs a constant factor per operator.
    for (let scope: OperandAccesses | undefined = this.operandAccesses; scope; scope = scope.parent)
      scope.access(store, index, size, write);
  }
}

/**
 * Evaluates values in order, keeping each one reachable (for collecting garbage) until `use` returns, as a call's
 * arguments and a list's elements are while the rest of them are evaluated.
 */
export function holdAll<T>(frame: Frame, runs: readonly Eval<unknown>[], use: (values: unknown[]) => T): T {
  const roots = frame.evaluationRoots;
  const mark = roots.length;
  try {
    const values: unknown[] = [];
    for (const run of runs) {
      const value = run(frame);
      roots.push(value as Value);
      values.push(value);
    }
    return use(values);
  } finally {
    roots.length = mark;
  }
}

class OperandAccesses {
  inSecondOperand = false;
  private readonly first = new Map<Store, Map<number, boolean>>();

  constructor(readonly parent: OperandAccesses | undefined) {}

  access(store: Store, start: number, size: number, write: boolean): void {
    const end = start + size;
    let locations = this.first.get(store);
    if (this.inSecondOperand) {
      if (!locations) return;
      for (let byte = start; byte < end; byte++) {
        const earlier = locations.get(byte);
        if (earlier !== undefined && (earlier || write)) throw new CppRuntimeError('unsequencedAccess');
      }
      return;
    }
    if (!locations) {
      locations = new Map();
      this.first.set(store, locations);
    }
    for (let byte = start; byte < end; byte++) if (write || !locations.has(byte)) locations.set(byte, write);
  }
}

/** The state of one run: the call stack, the static storage, the turtles, and the output. */
export class Runtime implements TracedRuntime<Frame> {
  isStdioSynchronized = true;
  readonly world = new TurtleWorld();
  /**
   * The turtles a program explicitly removed (via `remove()`, a user-written `delete` expression, or an explicit
   * non-destructor call such as `reset()` during post-`main` teardown), unlike those whose objects' lifetimes ended
   * automatically at scope or program teardown.
   */
  readonly removedTurtles = new Set<TurtleState>();
  private userDeleteDepth = 0;
  private readonly nativeCallDepths: number[] = [];
  private isTearingDown = false;
  private endedMainFrame: Frame | undefined;
  readonly frames: Frame[] = [];
  private programDepth = 0;
  /** The coroutines whose frames are live, by the storage of their promises, which their handles' addresses point to. */
  readonly coroutines = new Map<Store, Coroutine>();
  readonly destroyedCoroutines = new WeakSet<Store>();
  readonly sharedExceptions = new Map<object, CppException>();
  isConstantEvaluation = false;
  constantUses = 0;
  readonly nativeArguments: unknown[][] = [];
  readonly budget = new ExecutionBudget();
  private readonly programIO: ProgramIO;
  readonly steps = new StepTracker();
  /** The storage of each variable with static storage duration, by its index. */
  globals: Store[] = [];
  libcOverrides: ReadonlyMap<string, FunctionInfo> = new Map();
  private allocatedSlots = 0;
  private readonly writers: Record<'stdout' | 'stderr', ByteStream>;
  /** Whether the program wrote to standard output, which may still be in libc++'s buffer. */
  hasWrittenStdout = false;
  /** The functions `at_quick_exit` registered, which `quick_exit` calls, the last registered first. */
  readonly quickExitHandlers: FunctionRef[] = [];
  terminateHandler: { ref: FunctionRef; call: (frame: Frame) => void } | undefined;
  private isTerminating = false;
  private generatorState = 1;

  get io(): ProgramIO {
    this.refuseInConstantEvaluation();
    return this.programIO;
  }

  get randomState(): number {
    this.refuseInConstantEvaluation();
    return this.generatorState;
  }

  set randomState(state: number) {
    this.refuseInConstantEvaluation();
    this.generatorState = state;
  }

  refuseInConstantEvaluation(): void {
    if (this.isConstantEvaluation) throw new CppRuntimeError('custom', '定数式の中では入出力や乱数は使えません。');
  }
  /** The objects with static storage duration that have destructors, in the order their construction completed. */
  readonly staticObjects: { box: Box; destroy: (frame: Frame, value: Value) => void }[] = [];

  /** Destroys the objects with static storage duration, the last constructed first, as exiting the program does. */
  destroyStaticObjects(): void {
    const frame = this.pushFrame(undefined, undefined, undefined, undefined);
    try {
      while (this.staticObjects.length > 0) {
        const { box, destroy } = this.staticObjects.pop() as {
          box: Box;
          destroy: (frame: Frame, value: Value) => void;
        };
        destroy(frame, box.value);
        endLifetime(box);
      }
    } finally {
      this.popFrame();
    }
  }

  /** The exceptions whose handlers are running, the innermost last, which `throw;` rethrows. */
  readonly handling: CppException[] = [];
  private readonly unwinding = new Set<CppException>();
  /**
   * The handlers of the `try` blocks running now, the innermost last. A `throw` that no handler matches ends the
   * program at once, without unwinding the stack, as libc++abi's two-phase exception handling does.
   */
  readonly tryBlocks: ((exception: CppException) => boolean)[] = [];
  private tryBoundary = 0;
  /** Describes an exception that no handler catches, as libc++abi does when it terminates the program. */
  describeUncaught: (frame: Frame, exception: CppException) => string = () => 'libc++abi: terminating';
  onAbort: () => void = () => {};
  /** Receives `main`'s frame when its body completes, before its variables end their lifetime. */
  onMainEnd: ((frame: Frame) => void) | undefined;

  private readonly streams = new Map<string, StreamValue>();

  private stdinStream: StreamValue | undefined;

  /** Standard input as a stream of the bytes the run reads, which `std::cin` reads from. */
  standardInput(): StreamValue {
    if (!this.stdinStream) {
      this.stdinStream = new StreamValue('istream', 'buffer', OPEN_MODE.in);
      this.stdinStream.startWith(utf8(this.io.stdin.reader.readRest()));
      this.stdinStream.tied = new Ptr(this.standardStream('stdout'), 0);
    }
    return this.stdinStream;
  }

  /** `std::cout` or `std::cerr` of this run, whose formatting state persists across the run. */
  standardStream(target: 'stdout' | 'stderr' | 'clog'): StreamValue {
    let stream = this.streams.get(target);
    if (!stream) {
      stream = new StreamValue('ostream', target === 'clog' ? 'stderr' : target);
      if (target === 'stderr') stream.tied = new Ptr(this.standardStream('stdout'), 0);
      this.streams.set(target, stream);
    }
    return stream;
  }

  withoutOuterHandlers<T>(run: () => T): T {
    const previous = this.tryBoundary;
    this.tryBoundary = this.tryBlocks.length;
    try {
      return run();
    } finally {
      this.tryBoundary = previous;
    }
  }

  /** Throws a C++ exception, or ends the program when no reachable handler catches it. */
  throwException(frame: Frame, exception: CppException): never {
    for (let index = this.tryBlocks.length - 1; index >= this.tryBoundary; index--) {
      if (this.tryBlocks[index](exception)) {
        this.unwinding.add(exception);
        throw exception;
      }
    }
    // The exception object stays live while the program ends, so the final state reaches what it holds.
    this.unwinding.add(exception);
    return this.terminate(frame, exception);
  }

  /**
   * Ends the program as `std::terminate` does, without unwinding: the installed handler runs, and libc++abi aborts
   * if it returns. `exception` is the uncaught exception that calls it, which the handler may rethrow with `throw;`.
   */
  terminate(frame: Frame, exception?: CppException): never {
    const handler = this.terminateHandler;
    if (this.isTerminating) throw this.abortWithMessage('libc++abi: terminate_handler unexpectedly threw an exception');
    if (!handler) {
      if (exception) throw this.abort(this.describeUncaught(frame, exception));
      throw this.abortWithMessage('libc++abi: terminating');
    }
    this.onAbort();
    if (exception) this.handling.push(exception);
    this.isTerminating = true;
    this.withoutOuterHandlers(() => handler.call(frame));
    throw this.abortWithMessage('libc++abi: terminate_handler unexpectedly returned');
  }

  private abortWithMessage(message: string): ProgramAbort {
    this.write('stderr', `${message}\n`);
    return this.abort(message);
  }

  /** Ends the program at an uncaught exception, which stops without unwinding, after `onAbort` sees that state. */
  abort(message: string): ProgramAbort {
    this.onAbort();
    return new ProgramAbort(message);
  }

  isUnwinding(exception: CppException): boolean {
    return this.unwinding.has(exception);
  }

  beginHandler(exception: CppException): void {
    this.handling.push(exception);
    this.unwinding.delete(exception);
  }

  constructor(input?: ProgramInput) {
    this.programIO = new ProgramIO(this.budget, input);
    this.writers = {
      stdout: new ByteStream((text) => this.io.stdout.write(text)),
      stderr: new ByteStream((text) => this.io.stderr.write(text)),
    };
  }

  spend(cost = 1): void {
    this.budget.spend(cost);
  }

  /** Charges `count` values of storage, stopping the program when it allocates too much. */
  reserve(count: number): void {
    this.allocatedSlots += count;
    if (this.allocatedSlots > LIMITS.maxSlots) throw new CppRuntimeError('custom', 'メモリを確保しすぎました。');
    this.spend(Math.ceil(count / 64));
  }

  /** Writes bytes (a string of character codes below 256) to standard output or standard error. */
  write(stream: 'stdout' | 'stderr', bytes: string): void {
    this.refuseInConstantEvaluation();
    if (bytes.length === 0) return;
    if (stream === 'stdout') this.hasWrittenStdout = true;
    // oxlint-disable-next-line no-control-regex -- ASCII text decodes to itself.
    if (/^[\u0000-\u007F]*$/.test(bytes)) {
      this.writers[stream].flush();
      if (stream === 'stdout') this.io.stdout.write(bytes);
      else this.io.stderr.write(bytes);
      return;
    }
    const array = new Uint8Array(bytes.length);
    for (let index = 0; index < bytes.length; index++) array[index] = byteAt(bytes, index);
    this.writers[stream].bytes(array);
  }

  flushOutput(): void {
    this.writers.stdout.flush();
    this.writers.stderr.flush();
  }

  withReceiver<T>(parent: Frame, self: Ptr, evaluate: (frame: Frame) => T): T {
    const frame = this.pushFrame(undefined, undefined, undefined, self);
    try {
      return evaluate(frame);
    } finally {
      this.popFrame();
      for (const temporary of frame.temporaries) parent.temporaries.push(temporary);
    }
  }

  pushFrame(
    fn: FunctionInfo | undefined,
    callRow: number | undefined,
    compiled: CompiledFunction | undefined,
    self: Ptr | undefined
  ): Frame {
    this.spend();
    // The library's C++ source forwards a call through frames of its own (std::function reaches its target through
    // two), which the program's call depth does not count, as clang++'s inlined libc++ adds none; the total stays
    // bounded so the host stack never overflows.
    const isLibraryFrame = fn !== undefined && fn.row < 0;
    if (
      (!isLibraryFrame && this.programDepth >= LIMITS.maxCallDepth) ||
      this.frames.length >= LIBRARY_FRAME_ALLOWANCE * LIMITS.maxCallDepth
    )
      throw new CppRuntimeError('stackOverflow');
    if (!isLibraryFrame) this.programDepth++;
    // A call from the library's code (a negative row) shows as the program's call that ran that code.
    if (callRow !== undefined && callRow < 0)
      callRow = this.frames.findLast((frame) => (frame.callRow ?? 0) >= 0)?.callRow;
    const frame = new Frame(this, fn, callRow, compiled?.slotCount ?? 0, self, compiled);
    this.frames.push(frame);
    return frame;
  }

  popFrame(): void {
    const frame = this.frames.pop();
    if (!(frame?.fn && frame.fn.row < 0)) this.programDepth--;
    if (frame?.fn?.isAtomic) this.steps.completeAtomicCall();
  }

  beginTeardown(mainFrame?: Frame): void {
    this.isTearingDown = true;
    this.endedMainFrame = mainFrame;
  }

  withUserDelete<T>(isUserDelete: boolean, run: () => T): T {
    if (!isUserDelete) return run();
    this.userDeleteDepth++;
    try {
      return run();
    } finally {
      this.userDeleteDepth--;
    }
  }

  withNativeCall<T>(args: unknown[], isExplicitCall: boolean, run: () => T): T {
    this.nativeArguments.push(args);
    if (isExplicitCall) this.nativeCallDepths.push(this.frames.length);
    try {
      return run();
    } finally {
      if (isExplicitCall) this.nativeCallDepths.pop();
      this.nativeArguments.pop();
    }
  }

  /** Whether a post-`main` turtle destruction came from explicit user removal rather than automatic teardown. */
  isExplicitTeardownRemoval(): boolean {
    if (!this.isTearingDown) return false;
    if (this.userDeleteDepth > 0) return true;
    const lastUserIndex = this.frames.findLastIndex(
      (frame) => frame !== this.endedMainFrame && frame.fn !== undefined && frame.fn.row >= 0
    );
    if (lastUserIndex === -1) return false;
    const callee = this.frames.slice(lastUserIndex + 1).find((frame) => frame.fn !== undefined)?.fn;
    return this.nativeCallDepths.includes(lastUserIndex + 1) || (callee !== undefined && !callee.isDestructor);
  }

  /** Removes the turtles that no variable, static storage, or reachable object reaches any more. */
  collectGarbage(): void {
    if (!this.world.hasTurtles) return;
    const reached = new Set<Store>();
    const turtles = new Set<TurtleState>();
    const pending: Store[] = [];
    let scanned = 0;
    const visit = (value: Value | Ptr | Store | undefined): void => {
      scanned++;
      if (value instanceof Ptr) value = value.store;
      if (!(value instanceof Store) || reached.has(value)) return;
      reached.add(value);
      pending.push(value);
    };
    for (const frame of [...this.frames, ...[...this.coroutines.values()].map((coroutine) => coroutine.frame)]) {
      for (const slot of frame.slots) visit(slot);
      visit(frame.self);
      visit(frame.returnValue);
      for (const { object } of frame.temporaries) visit(object);
      for (const value of frame.pending) visit(value);
      for (const value of frame.evaluationRoots) visit(value);
    }
    for (const exception of [...this.handling, ...this.sharedExceptions.values()]) visit(exception.value);
    for (const exception of this.unwinding) visit(exception.value);
    for (const global of this.globals) visit(global);
    while (pending.length > 0) {
      const store = pending.pop() as Store;
      if (store.liveness !== Liveness.Alive) continue;
      if (store instanceof CObject && store.turtle) turtles.add(store.turtle);
      visit(store.containingLocation);
      visit(containerFunctionObjects.get(store));
      for (const value of childValues(store)) visit(value);
    }
    this.spend(Math.ceil(scanned / 64));
    this.world.retain((turtle) => turtles.has(turtle));
  }
}

/**
 * Destroys an exception object when the last handler running for it exits other than by rethrowing it
 * (C++20 [except.throw]).
 */
export function endException(frame: Frame, exception: CppException): void {
  if (exception.handlerCount > 0 || exception.references > 0 || exception.isDestroyed) return;
  // An exception `std::rethrow_exception` throws again lives until a handler of the new throw ends.
  if (frame.runtime.isUnwinding(exception)) return;
  exception.isDestroyed = true;
  if (exception.type.kind === 'class') {
    const destroy = exception.type.cls.operations?.destroy;
    if (destroy) holdValues(frame, [exception.value], () => destroy(frame, exception.value));
  }
  exception.endLifetime();
}
