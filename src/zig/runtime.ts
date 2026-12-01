import { ExecutionBudget, ExecutionLimitError, LIMITS } from '../interpreter/limits';
import {
  type DirectoryHandle,
  FileHandle,
  OutputChannel,
  type ProgramInput,
  ProgramIO,
  StandardInput,
  type StandardStreamName,
} from '../interpreter/programIo';
import { StepTracker } from '../interpreter/stepTracker';
import type { TracedFrame } from '../interpreter/traceRecorder';
import { TurtleWorld } from '../interpreter/turtleWorld';
import type { Span } from './ast';
import { BufferMemorySpace } from './bufferMemory';
import { rejectRuntimeEffect } from './comptimeMemory';
import type { FunctionInstance } from './functions';
import type { LocalBinding } from './semaBase';
import { TurtleReachability } from './turtleReachability';
import type { Type } from './types';
import { unavailableMessage } from './unavailable';
import { type Pointer, type Slots, UNASSIGNED, type Value } from './values';

/** A panic, which ends the program: Zig's safety checks and `@panic` cannot be caught. */
export class ZigPanic extends Error {
  constructor(readonly text: string) {
    super(`panic: ${text}`);
    this.name = 'ZigPanic';
  }
}

/** Ends the program at an operation that the grader does not run, with the 「使えません」 diagnostic. */
export class UnavailableOperation extends Error {
  constructor(key: string) {
    super(unavailableMessage(key));
    this.name = 'UnavailableOperation';
  }
}

/** Ends the program as `std.process.exit` does. */
export class ProgramExit extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`);
    this.name = 'ProgramExit';
  }
}

/** How many backward branches (loop iterations and calls) one analysis has evaluated at compile time, and its limit. */
export interface BranchCount {
  count: number;
  quota: number;
}

export const TRACE_REFERENCE_DEPTH = 128;

export interface ComptimeTraceSink {
  store(frame: Frame, pointer: Pointer, owner: LocalBinding | undefined, span: Span, row: number | undefined): void;
  group(frame: Frame, span: Span, row: number | undefined, run: () => Jump | undefined): Jump | undefined;
}

/** Compile-time evaluation that took more backward branches than `@setEvalBranchQuota` allows. */
export class BranchQuotaExceeded extends Error {
  constructor(
    readonly row: number | undefined,
    readonly quota: number
  ) {
    super(
      `コンパイルのときの計算で、ループの繰り返しと関数の呼び出しが合わせて ${quota} 回を超えました（@setEvalBranchQuota で上限を上げられます）。`
    );
    this.name = 'BranchQuotaExceeded';
  }
}

/** Calls nested deeper than the grader's call depth while the compiler evaluates code, which ends the analysis. */
export class CompileTimeCallDepthExceeded extends Error {
  constructor(readonly row: number | undefined) {
    super(
      `コンパイルのときの計算で、関数の呼び出しが ${LIMITS.maxCallDepth} 段の深さを超えました（この採点環境の上限です）。`
    );
    this.name = 'CompileTimeCallDepthExceeded';
  }
}

interface JumpDefers {
  readonly unwound?: ReadonlySet<object>;
  readonly actions?: ReadonlyMap<object, (frame: Frame) => void>;
}

/** A `break`, `continue`, or `return` inside an expression, which unwinds to the construct it leaves. */
export class Jump {
  constructor(
    readonly kind: 'break' | 'continue' | 'return',
    /** The block or loop it leaves, or the function for a return. */
    readonly target: object,
    readonly value: Value,
    readonly type?: Type,
    readonly defers?: JumpDefers
  ) {}
}

/** A function's activation: its locals, which pointers may refer into, and the deferred code of its open scopes. */
export class Frame implements Slots, TracedFrame {
  slots: Value[];
  /** Values that are reachable while the frame computes them, such as a for loop's operands. */
  readonly temporaries: { value: Value; type?: Type }[] = [];
  /** The deferred statements of the scopes entered, innermost last. */
  readonly defers: Deferred[] = [];

  constructor(
    readonly runtime: Runtime,
    readonly fn: FunctionInstance,
    readonly callRow: number | undefined,
    slotCount: number,
    readonly nativeCallRow?: number
  ) {
    this.slots = Array.from({ length: slotCount }, () => UNASSIGNED);
  }
}

export interface Deferred {
  isErrdefer: boolean;
  run: (frame: Frame) => void;
  source?: object;
}

/** What a descriptor refers to: standard input, standard output or error, or a file or directory the program opened. */
type Descriptor = StandardInput | OutputChannel | FileHandle | DirectoryHandle;
const STANDARD_DESCRIPTORS = { stdin: 0, stdout: 1, stderr: 2 } satisfies Record<StandardStreamName, number>;

export class Runtime {
  bufferMemory = new BufferMemorySpace();
  readonly budget: ExecutionBudget;
  readonly io: ProgramIO;
  readonly world = new TurtleWorld();
  readonly steps = new StepTracker();
  readonly frames: Frame[] = [];
  /** The storage of container-level variables, which garbage collection starts from. */
  readonly globals: { cell: Slots; type: Type }[] = [];
  private readonly turtleReachability = new TurtleReachability((cost) => this.spend(cost));
  private allocated = 0;
  private activeFrameSlots = 0;
  /** The backward branches of the analysis that evaluates code at compile time, which a run of the program lacks. */
  branchCount: BranchCount | undefined;
  comptimeTrace?: ComptimeTraceSink;
  /** What each descriptor that a `std.Io.File` holds refers to, standard streams included. */
  private readonly descriptors = new Map<number, Descriptor>();
  private nextDescriptor = 3;

  constructor(input?: ProgramInput, budget = new ExecutionBudget()) {
    this.budget = budget;
    this.io = new ProgramIO(this.budget, input);
    this.descriptors.set(STANDARD_DESCRIPTORS.stdin, this.io.stdin);
    this.descriptors.set(STANDARD_DESCRIPTORS.stdout, this.io.stdout);
    this.descriptors.set(STANDARD_DESCRIPTORS.stderr, this.io.stderr);
  }

  identityOf(value: object): bigint {
    return this.bufferMemory.identityOf(value);
  }

  spend(cost = 1): void {
    this.budget.spend(cost);
  }

  /** Counts a loop's iteration or a call while the compiler evaluates code, as Zig's evaluation quota does. */
  backwardBranch(row: number | undefined): void {
    const count = this.branchCount;
    if (count && ++count.count > count.quota) throw new BranchQuotaExceeded(row, count.quota);
  }

  registerDescriptor(handle: Descriptor): number {
    const descriptor = this.nextDescriptor++;
    this.descriptors.set(descriptor, handle);
    return descriptor;
  }

  aliasStandardDescriptor(stream: StandardStreamName): number {
    const source = this.openDescriptor(STANDARD_DESCRIPTORS[stream]);
    if (!source) throw new ZigPanic('BADF');
    return this.registerDescriptor(source);
  }

  closeDescriptor(descriptor: number): void {
    const handle = this.openDescriptor(descriptor);
    // Closing a closed descriptor is the use after free that a Debug build's close asserts against.
    if (!handle) throw new ZigPanic('reached unreachable code');
    if (handle instanceof FileHandle) handle.close();
    this.descriptors.delete(descriptor);
  }

  /** The file that a descriptor refers to, when it is open and not a standard stream. */
  openFileAt(descriptor: number): FileHandle | undefined {
    const handle = this.openDescriptor(descriptor);
    return handle instanceof FileHandle ? handle : undefined;
  }

  isOutputDescriptor(descriptor: number): boolean {
    return this.openDescriptor(descriptor) instanceof OutputChannel;
  }

  readInput(descriptor: number, count: number, position: number | undefined): Uint8Array | undefined {
    rejectRuntimeEffect();
    const handle = this.openDescriptor(descriptor);
    if (handle instanceof StandardInput) return handle.readBytes(count);
    if (handle instanceof FileHandle && handle.canRead) return handle.readBytes(count, position);
    return undefined;
  }

  /**
   * Writes to standard output, standard error, or a file open for writing, telling whether the descriptor accepts
   * writes: an unknown or closed descriptor, or one not open for writing, does not, as the OS refuses them.
   */
  writeOutput(fd: number, bytes: readonly number[], position?: number): number | undefined {
    rejectRuntimeEffect();
    const handle = this.openDescriptor(fd);
    const data = new Uint8Array(bytes);
    if (handle instanceof OutputChannel) {
      handle.writeBytes(data);
      return data.length;
    }
    if (handle instanceof FileHandle && handle.canWrite) {
      try {
        return handle.writeUtf8Chunk(data, rejectIncompleteFileWrite, position);
      } catch (error) {
        if (error instanceof TypeError) rejectIncompleteFileWrite();
        throw error;
      }
    }
    return undefined;
  }

  finishOutput(): void {
    this.io.stdout.finishBytes();
    this.io.stderr.finishBytes();
    this.io.files.requireCompleteByteWrites();
  }

  private openDescriptor(descriptor: number): Descriptor | undefined {
    const handle = this.descriptors.get(descriptor);
    return handle && !handle.isClosed ? handle : undefined;
  }

  /** Counts slots that a program allocates, ending it as Zig does when memory runs out. */
  reserveStorage(count: number): void {
    if (!this.canAllocate(count)) throw new ExecutionLimitError('storage');
    this.allocate(count);
  }

  allocate(count: number): void {
    if (!this.canAllocate(count)) throw new OutOfMemory();
    this.allocated += count;
  }

  /** Whether allocating `count` more slots stays within the limit, for allocators that return `error.OutOfMemory`. */
  canAllocate(count: number): boolean {
    return this.allocated + this.activeFrameSlots + count <= LIMITS.maxSlots && count <= LIMITS.maxSlots;
  }

  withFrame<T>(
    fn: FunctionInstance,
    callRow: number | undefined,
    nativeCallRow: number | undefined,
    run: (frame: Frame) => T
  ): T {
    if (this.frames.length >= LIMITS.maxCallDepth) {
      if (this.branchCount) throw new CompileTimeCallDepthExceeded(callRow);
      throw new StackOverflow();
    }
    const slots = fn.slotCount;
    if (!this.canAllocate(slots)) throw new ExecutionLimitError('storage');
    this.spend(Math.ceil(slots / 16));
    const frame = new Frame(this, fn, callRow, slots, nativeCallRow);
    this.activeFrameSlots += slots;
    this.frames.push(frame);
    try {
      return run(frame);
    } finally {
      this.frames.pop();
      this.activeFrameSlots -= slots;
    }
  }

  /** Removes the turtles that no variable reaches any longer, as Java's garbage collector does. */
  collectGarbage(): void {
    if (!this.world.hasTurtles) return;
    const turtles = this.turtleReachability.collect(this.globals, this.frames);
    this.world.retain((turtle) => turtles.has(turtle));
  }
}

function rejectIncompleteFileWrite(): never {
  throw new UnavailableOperation('io:nonUtf8File');
}

export class OutOfMemory extends Error {
  constructor() {
    super('out of memory');
    this.name = 'OutOfMemory';
  }
}

/** Deeper recursion than the grader allows, which ends the program as a stack overflow ends Zig's. */
export class StackOverflow extends Error {
  constructor() {
    super('stack overflow');
    this.name = 'StackOverflow';
  }
}

export function withHeldValues<T>(frame: Frame, values: readonly Value[], run: () => T, types?: readonly Type[]): T {
  const mark = frame.temporaries.length;
  for (const [index, value] of values.entries()) frame.temporaries.push({ value, type: types?.[index] });
  try {
    return run();
  } finally {
    frame.temporaries.length = mark;
  }
}
