import { ExecutionBudget, LIMITS } from '../interpreter/limits';
import { type ProgramInput, ProgramIO } from '../interpreter/programIo';
import { StepTracker } from '../interpreter/stepTracker';
import type { TracedFrame, TracedRuntime } from '../interpreter/traceRecorder';
import { TurtleWorld } from '../interpreter/turtleWorld';
import type { Span } from './ast';
import type { Dropper } from './drops';
import type { Scheduler } from './natives/threadScheduler';
import { canHoldGuard, canReachTurtle, liveCaptureRoots } from './turtleTypes';
import { type ConstDef, shallow, type Type, type TypeParam } from './types';
import { utf8Reader } from './utf8';
import {
  AccessorPlace,
  BorrowGuard,
  CellBox,
  CellPlace,
  ChannelEnd,
  DynValue,
  ElementPlace,
  EntryValue,
  EnumValue,
  FnValue,
  FutureValue,
  isPlace,
  IterValue,
  MapValue,
  type Place,
  SetValue,
  SharedBox,
  SliceView,
  StructValue,
  ThreadHandle,
  TurtleValue,
  type Value,
  WeakRef,
} from './values';

/** Marks a variable whose scope has not begun, has ended, or whose value moved out. */
export const UNASSIGNED: unique symbol = Symbol('unassigned');
/** What a field or element holds after a pattern, a field read, or a struct update moved its value out. */
export const MOVED = undefined as unknown as Value;

export interface LocalInfo {
  name: string;
  slot: number;
  type: Type;
  /** Whether the variable is `self`, whose fields show as `self.x` like Java's `this.x`. */
  isSelf?: boolean;
}

export interface FunctionInfo {
  name: string;
  slotCount: number;
  locals: LocalInfo[];
  /** The variables of enclosing functions that a closure captured, which the trace shows after its own. */
  captures: { name: string; type: Type }[];
  isAtomic: boolean;
}

const localIndexes = new WeakMap<FunctionInfo, ReadonlyMap<number, LocalInfo>>();

export class Frame implements TracedFrame {
  trackedCaller?: Span;
  readonly locals: (Value | typeof UNASSIGNED)[];
  readonly scalarSlots: ReadonlySet<number>;
  readonly captureRoots: readonly Place[];
  /**
   * The places that variables holding shared references refer to, by slot, which the trace shows the current values
   * of: a shared reference holds a copy of its referent, which a change of the referent after the borrow ends leaves
   * behind. A reference coerced on borrowing (to `&str` or a trait object) shows the coercion (`view`) of that value.
   */
  readonly referents = new Map<number, { place: Place; root: number; view?: (value: Value) => Value }>();
  /** The temporaries a `let` extends to the life of the variable in each slot (`let r = &make();`), in order made. */
  readonly extendedTemporaries = new Map<number, (() => void)[]>();
  /** What each pattern parameter does not bind, by the parameter's index, which goes after the variables it binds. */
  readonly paramLeftovers = new Map<number, () => void>();
  private guardSlots: number[] | undefined;

  holdUntilDropped(slot: number, release: () => void): void {
    const held = this.extendedTemporaries.get(slot);
    if (held) held.push(release);
    else this.extendedTemporaries.set(slot, [release]);
  }

  /**
   * Ends the scope of variables, which leave the trace with the references to them, dropping their values; with
   * `drops` false, as when a match guard fails, the values stay with the value matched, which the bindings never took.
   */
  endScope(slots: readonly number[], drops = true): void {
    if (drops && !this.runtime.exiting) this.runtime.dropper?.dropSlots(this, slots);
    for (const slot of slots) {
      this.locals[slot] = UNASSIGNED;
      this.referents.delete(slot);
    }
    if (slots.length === 0 || this.referents.size === 0) return;
    const ended = new Set(slots);
    for (const [slot, { root }] of this.referents) {
      if (!ended.has(root)) continue;
      this.locals[slot] = UNASSIGNED;
      this.referents.delete(slot);
    }
  }
  /** Runs `body` in the scope of variables, which ends however `body` leaves it. */
  withinScope<T extends Value | symbol>(slots: readonly number[], body: () => T): T {
    return this.runtime.withCleanup(body, () => this.endScope(slots));
  }

  /** Values in use that no variable holds, such as the value a `for` loop iterates, for garbage collection. */
  readonly temporaries = new Set<Place>();

  get localsBySlot(): ReadonlyMap<number, LocalInfo> {
    const existing = localIndexes.get(this.info);
    if (existing) return existing;
    const indexed = new Map<number, LocalInfo>();
    for (const local of this.info.locals) indexed.set(local.slot, local);
    localIndexes.set(this.info, indexed);
    return indexed;
  }

  /** The values of the variables that can hold a guard, which a statement's guards stay with. */
  guardHolders(): unknown[] {
    this.guardSlots ??= Array.from({ length: this.info.slotCount }, (_, slot) => slot).filter((slot) => {
      const local = this.localsBySlot.get(slot);
      return !local || canHoldGuard(local.type, this.typeArgs);
    });
    const holders: unknown[] = this.guardSlots.map((slot) => this.locals[slot]);
    pushAll(holders, this.captureRoots);
    pushAll(holders, this.temporaries);
    return holders;
  }

  constructor(
    readonly runtime: Runtime,
    readonly info: FunctionInfo,
    readonly callRow: number | undefined,
    readonly typeArgs: ReadonlyMap<TypeParam, Type>,
    readonly captures: readonly Place[] = []
  ) {
    this.locals = Array.from({ length: info.slotCount }, () => UNASSIGNED);
    this.scalarSlots = new Set(
      info.locals.filter(({ type }) => !canReachTurtle(type, typeArgs)).map(({ slot }) => slot)
    );
    this.captureRoots = liveCaptureRoots(captures, info.captures, typeArgs);
  }
}

/** The commit of Rust 1.99.1, which the paths of its standard library's sources in panic messages name. */
const RUSTC_COMMIT = '58cf8f9c35b355199727627d07ae34a4e2846d67';

export class RustPanic {
  constructor(
    readonly message: string,
    readonly span: Span,
    /** Where in the standard library the panic is, for functions without `#[track_caller]` (`core/src/...:L:C`). */
    readonly libraryLocation?: string
  ) {}

  /** Where rustc says it panicked: the program's line, or the standard library's file for a library location. */
  location(): string {
    const { row, col, displayCol } = this.span;
    // A location in a dependency of the standard library is a full path (`/rust/deps/...`).
    if (this.libraryLocation?.startsWith('/')) return this.libraryLocation;
    if (this.libraryLocation) return `/rustc/${RUSTC_COMMIT}/library/${this.libraryLocation}`;
    return `src/main.rs:${row + 1}:${displayCol ?? col}`;
  }
}

/**
 * A use of what the interpreter does not support, found while running: it ends the whole program, not a thread, and
 * the run gives its diagnostic as a compile error does.
 */
export class UnsupportedAtRun extends RustPanic {}

export class UnsupportedTypeLayout extends UnsupportedAtRun {}

/** A wait that nothing can end, which stops the whole program: a thread it happens in does not end alone. */
export class Deadlock extends RustPanic {}

export function isProgramPanic(error: unknown): error is RustPanic {
  return error instanceof RustPanic && !(error instanceof Deadlock || error instanceof UnsupportedAtRun);
}

export function dropEach<T>(items: Iterable<T>, drop: (item: T) => void, frame?: Frame): void {
  let panic: RustPanic | undefined;
  for (const item of items) {
    try {
      drop(item);
    } catch (error) {
      if (!isProgramPanic(error)) throw error;
      frame?.runtime.noteLeaving(error);
      panic ??= error;
    }
  }
  if (panic) throw panic;
}

/** A `Display` or `Debug` impl returned `Err`, after the formatting wrote `written`; each caller reacts as std does. */
export class FmtFailure {
  constructor(readonly written: string) {}
}

/** The text a formatting wrote, up to where an impl failed: a panic's message keeps that much. */
export function writtenText(format: () => string): string {
  try {
    return format();
  } catch (error) {
    if (error instanceof FmtFailure) return error.written;
    throw error;
  }
}

export class ProcessExit {
  readonly precedingPanics: { panic: RustPanic; thread: number }[] = [];

  constructor(readonly code: number) {}
}

export class DoublePanic extends ProcessExit {
  constructor(
    readonly first: RustPanic,
    readonly second: RustPanic,
    readonly thread: number
  ) {
    super(134);
  }
}

export class ThreadResultAbort extends ProcessExit {
  constructor(
    readonly panic: RustPanic,
    readonly thread: number
  ) {
    super(134);
  }
}

export class ControlSignal {
  constructor(
    readonly kind: 'break' | 'continue' | 'return',
    readonly label: string | undefined,
    public value: Value
  ) {}
}

export class Runtime implements TracedRuntime<Frame> {
  readonly world = new TurtleWorld();
  readonly frames: Frame[] = [];
  readonly statics = new Map<ConstDef, Place>();
  readonly staticGuardHolders: Place[] = [];
  readonly steps = new StepTracker();
  readonly io: ProgramIO;
  /** The descriptor the next `File` opened gets, after standard input, output and error. */
  nextFileDescriptor = 3;
  private slots = 0;
  private readonly outputDecoders = {
    stdout: new TextDecoder('utf-8', { ignoreBOM: true }),
    stderr: new TextDecoder('utf-8', { ignoreBOM: true }),
  };
  /** Values in use outside frame storage, such as arguments under evaluation and elements being sorted. */
  readonly nativeRoots: Value[][] = [];
  // A collection keeps the type of its storage even when an iterator takes ownership of the buffer.
  private readonly scalarStorage = new WeakSet<object>();
  readonly utf8 = utf8Reader;

  constructor(
    input?: ProgramInput,
    private readonly budget = new ExecutionBudget()
  ) {
    this.io = new ProgramIO(budget, input);
    this.utf8.clear();
  }

  spend(cost = 1): void {
    this.budget.spend(cost);
  }

  withRoots<T>(values: Value[], use: () => T): T {
    this.nativeRoots.push(values);
    try {
      return use();
    } finally {
      this.nativeRoots.pop();
    }
  }

  withCleanup<T extends Value | symbol>(body: () => T, cleanup: () => void): T {
    let outgoing: Value | symbol;
    try {
      const result = body();
      outgoing = result;
      return result;
    } catch (error) {
      this.noteLeaving(error);
      if (error instanceof ControlSignal) outgoing = error.value;
      throw error;
    } finally {
      this.withOutgoingRoot(outgoing, cleanup);
    }
  }

  withOutgoingRoot<T>(value: Value | symbol, cleanup: () => T): T {
    return this.world.hasTurtles && typeof value === 'object' ? this.withRoots([value], cleanup) : cleanup();
  }

  rememberScalarStorage(value: Value): void {
    const storage = collectionStorage(value);
    if (storage) this.scalarStorage.add(storage);
  }

  copyScalarStorage(source: object, copy: object): void {
    if (this.scalarStorage.has(source)) this.scalarStorage.add(copy);
  }

  borrowCandidate(value: Value, type?: Type, bindings?: ReadonlyMap<TypeParam, Type>): boolean {
    const storage = collectionStorage(value);
    if (storage && this.scalarStorage.has(storage)) return false;
    if (!this.world.hasTurtles && !storage) return false;
    if (type && !canReachTurtle(type, bindings)) {
      if (storage) this.scalarStorage.add(storage);
      return false;
    }
    return this.world.hasTurtles;
  }

  withActiveBorrows<T>(values: Value[], use: () => T): T {
    const roots = this.borrowRoots(values);
    return roots.length === 0 ? use() : this.withRoots(roots, use);
  }

  borrowRoots(values: Value[]): Value[] {
    if (!this.world.hasTurtles) return [];
    const roots: Value[] = [];
    const pending: unknown[] = [...values];
    const seen = new Set<object>();
    while (pending.length > 0) {
      const item = pending.pop();
      if (typeof item !== 'object' || item === null || seen.has(item) || this.scalarStorage.has(item)) continue;
      seen.add(item);
      pushActiveBorrowChildren(item, pending, roots);
    }
    return roots;
  }

  allocate(count: number, bytes: number | bigint = count * SLOT_BYTES): void {
    this.slots += count;
    if (this.slots > LIMITS.maxSlots) throw new OutOfMemory(bytes);
  }

  /**
   * Checks the length of a string built at run time against {@link LIMITS.maxStringLength}, and charges an operation
   * for each 64 characters of the `written` ones that end it, which bounds what a run builds in all; a string grown a
   * character at a time is charged as one built at once.
   */
  allocateString(length: number, written = length, bytes: number | bigint = length): void {
    if (length > LIMITS.maxStringLength) throw new OutOfMemory(bytes);
    this.spend(Math.floor(length / 64) - Math.floor((length - written) / 64));
  }

  write(stream: 'stdout' | 'stderr', text: string): void {
    if (text.length > 0) this.io[stream].write(this.outputDecoders[stream].decode() + text);
  }

  writeBytes(stream: 'stdout' | 'stderr', bytes: Uint8Array): void {
    this.io[stream].write(this.outputDecoders[stream].decode(bytes, { stream: true }));
  }

  finishOutput(): void {
    this.io.stdout.write(this.outputDecoders.stdout.decode());
    this.io.stderr.write(this.outputDecoders.stderr.decode());
  }

  /** Drops the values of variables whose scope ends, for programs with `Drop` impls. */
  dropper: Dropper | undefined;
  /** The threads the program spawned, once it spawns one. */
  scheduler: Scheduler | undefined;
  /**
   * The temporaries that go at the end of their statement: the guards of `RefCell` borrows, and values a method
   * borrows as its receiver (`v.into_iter().next()`), which need dropping.
   */
  readonly liveGuards: { release(): void }[] = [];
  unwinding: RustPanic | undefined;
  /** Whether a terminal error or process exit has stopped execution of learner code. */
  exiting = false;

  withUnwindBoundary(run: () => void, caller = this.scheduler?.running.at(-1) ?? 1): void {
    const parent = this.unwinding;
    this.unwinding = undefined;
    try {
      run();
    } catch (error) {
      if (parent && error instanceof ProcessExit) error.precedingPanics.push({ panic: parent, thread: caller });
      throw error;
    } finally {
      this.unwinding = parent;
    }
  }

  noteLeaving(error: unknown): void {
    if (isProgramPanic(error)) {
      if (this.unwinding && this.unwinding !== error) {
        this.exiting = true;
        throw new DoublePanic(this.unwinding, error, this.scheduler?.running.at(-1) ?? 1);
      }
      this.unwinding = error;
    } else if (!(error instanceof ControlSignal || error instanceof FmtFailure)) this.exiting = true;
  }

  /**
   * Ends the borrows of the guards made since `mark` that no variable of the frame holds (and that `kept` is not),
   * as Rust drops temporaries at the end of a statement or a condition.
   */
  releaseGuards(frame: Frame, mark: number, kept?: Value): void {
    if (this.liveGuards.length <= mark) return;
    const made = this.liveGuards.splice(mark);
    if (this.exiting) return;
    const holders = frame.guardHolders();
    pushAll(holders, this.staticGuardHolders);
    const held = reachedAmong(holders, made);
    // A guard in the value given back (`fn guard(&self) -> RefMut<..>`) is a temporary of the caller's statement.
    const returned = reachedAmong([kept], made);
    this.liveGuards.push(...made.filter((guard) => !held.has(guard) && returned.has(guard)));
    dropEach(
      made.toReversed(),
      (guard) => {
        if (!held.has(guard) && !returned.has(guard)) guard.release();
      },
      frame
    );
  }

  keepGuardsOf(value: Value): void {
    const kept = reachedAmong([value], this.liveGuards);
    if (kept.size === 0) return;
    const others = this.liveGuards.filter((guard) => !kept.has(guard));
    this.liveGuards.splice(0, this.liveGuards.length, ...others);
  }

  pushFrame(frame: Frame): void {
    if (this.frames.length >= LIMITS.maxCallDepth) throw new StackOverflow();
    // A body of calls alone charges nothing else, so each call spends.
    this.spend();
    this.frames.push(frame);
  }

  popFrame(): void {
    this.frames.pop();
  }

  /** Removes the turtles that no variable or value in use reaches, as dropping them in Rust does. */
  collectGarbage(): void {
    const reached = new Set<unknown>();
    const stack: unknown[] = [];
    for (const frame of this.frames) {
      for (const [slot, value] of frame.locals.entries()) {
        if (!frame.scalarSlots.has(slot) && !frame.referents.has(slot)) stack.push(value);
      }
      pushAll(stack, frame.temporaries);
      pushAll(stack, frame.captureRoots);
    }
    pushAll(stack, this.statics.values());
    for (const roots of this.nativeRoots) pushAll(stack, roots);
    if (this.scheduler) pushAll(stack, this.scheduler.pendingClosures());
    const turtles = new Set<unknown>();
    while (stack.length > 0) {
      const item = stack.pop();
      if (typeof item !== 'object' || item === null || reached.has(item) || this.scalarStorage.has(item)) continue;
      reached.add(item);
      if (item instanceof TurtleValue) {
        turtles.add(item.state);
        continue;
      }
      pushChildren(item, stack);
    }
    this.world.retain((turtle) => turtles.has(turtle));
  }
}

/**
 * The `targets` that the values are or hold, however deep: in a struct, an enum, a tuple, an array, a collection, a
 * pointer, or the place a reference refers to (`v: &mut Vec<RefMut<..>>`), as the garbage collector reaches values.
 */
function reachedAmong<T extends object>(values: unknown[], targets: readonly T[]): Set<T> {
  const wanted = new Set<unknown>(targets);
  const reached = new Set<T>();
  const seen = new Set<unknown>();
  const stack = [...values];
  while (stack.length > 0 && reached.size < wanted.size) {
    const item = stack.pop();
    if (typeof item !== 'object' || item === null || seen.has(item)) continue;
    seen.add(item);
    if (wanted.has(item)) reached.add(item as T);
    if (isPlace(item as Value)) stack.push((item as Place).get());
    else pushChildren(item, stack);
  }
  return reached;
}

export class StackOverflow {}

/** The size this interpreter counts for an element against {@link LIMITS.maxSlots}: a `usize` of a 64-bit target. */
export const SLOT_BYTES = 8;

/**
 * An allocation over this interpreter's memory limits, which aborts the program as Rust's default allocation error
 * handler does when the system has no more memory.
 */
export class OutOfMemory {
  constructor(readonly bytes: number | bigint) {}
}

function collectionStorage(value: Value): object | undefined {
  let storage = value;
  while (isPlace(storage)) storage = storage.get();
  if (storage instanceof SliceView) return storage.base;
  if (Array.isArray(storage) || storage instanceof MapValue || storage instanceof SetValue) return storage;
  return undefined;
}

function pushActiveBorrowChildren(item: object, pending: unknown[], roots: Value[]): void {
  if (isPlace(item)) {
    const target = item.get();
    roots.push(target);
    pending.push(target);
    return;
  }
  if (item instanceof SliceView) {
    roots.push(item.base);
    pending.push(item.base);
  } else if (item instanceof IterValue) {
    pushAll(roots, item.borrowedRoots);
    pushAll(pending, item.borrowedRoots);
    if (item.peeked) pushAll(pending, item.peeked);
  }
  pushChildren(item, pending);
}

// code-gauge-allow functionNcss -- One case per kind of value.
// code-gauge-allow functionCognitiveComplexity -- Each runtime value representation exposes its own reachable objects.
function pushChildren(item: object, stack: unknown[]): void {
  if (Array.isArray(item)) {
    pushAll(stack, item);
  } else if (item instanceof StructValue || item instanceof EnumValue) {
    pushAll(stack, item.fields);
  } else if (item instanceof CellPlace || item instanceof SharedBox || item instanceof CellBox) {
    stack.push(item.value);
  } else if (item instanceof WeakRef) {
    if (item.box && item.box.strong > 0) stack.push(item.box);
  } else if (item instanceof BorrowGuard) {
    stack.push(item.cell);
  } else if (item instanceof AccessorPlace) {
    stack.push(item.target);
  } else if (item instanceof ElementPlace) {
    stack.push(item.owner);
  } else if (item instanceof SliceView) {
    stack.push(item.owner);
  } else if (item instanceof ThreadHandle) {
    stack.push(item.ownedResult);
  } else if (item instanceof ChannelEnd) {
    pushAll(stack, item.queue);
  } else if (item instanceof MapValue) {
    for (const [key, value] of item.entries.values()) stack.push(key, value);
  } else if (item instanceof SetValue) {
    pushAll(stack, item.entries.values());
  } else if (item instanceof DynValue) {
    stack.push(item.value);
  } else if (item instanceof IterValue) {
    pushIteratorChildren(item, stack);
  } else if (item instanceof FnValue || item instanceof FutureValue) {
    pushAll(stack, item.roots);
  } else if (item instanceof EntryValue) {
    stack.push(item.map, item.key);
  }
}

function pushIteratorChildren(iter: IterValue, stack: unknown[]): void {
  pushAll(stack, iter.roots);
  if (iter.stateRoots) pushAll(stack, iter.stateRoots());
  if (iter.peeked && iter.peekedType) {
    for (const next of iter.peeked) pushOwned(stack, next, iter.peekedType);
  }
}

function pushOwned(stack: unknown[], value: unknown, type: Type): void {
  const t = shallow(type);
  if (t.kind === 'ref') return;
  if (t.kind === 'tuple' && Array.isArray(value)) {
    for (const [index, elem] of t.elems.entries()) pushOwned(stack, value[index], elem);
  } else stack.push(value);
}

/** Pushes many items, which spreading them as arguments would overflow the call stack with. */
function pushAll<T>(stack: T[], items: Iterable<T>): void {
  for (const item of items) stack.push(item);
}
