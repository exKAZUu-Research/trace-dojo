// code-gauge-allow-file fileNcss -- Keeps the execution budget, frame state, and runtime ownership hooks together.
// oxlint-disable unicorn/no-null -- PHP's null is a value of the language, which JavaScript's null represents.
// oxlint-disable unicorn/prefer-code-point -- PHP strings hold bytes as code units 0–255, which charCodeAt and fromCharCode read and write as they are.
import { ExecutionBudget, LIMITS } from '../interpreter/limits';
import { type ProgramInput, ProgramIO } from '../interpreter/programIo';
import { StepTracker } from '../interpreter/stepTracker';
import { type TurtleState, TurtleWorld } from '../interpreter/turtleWorld';
import type { Expr, FunctionDecl, Program } from './ast';
import { collectScopeVars } from './astAnalysis';
import { dec, enc, stringToBytes } from './bytes';
import type { CompileNotice } from './converter';
import { arrayHasHolders, collectGarbage, releaseDropped, type ReleaseMode } from './garbage';
import { GC_THRESHOLD_DEFAULT, GcRoots } from './gcRoots';
import { ObjectHeap } from './objectHeap';
import type { OutputBuffer } from './outputControl';
import { setArraySharingCheck } from './places';
import { MersenneTwister } from './random';
import {
  type Callable,
  type ClosureData,
  isClosure,
  type Method,
  PhpArray,
  type PhpClass,
  PhpObject,
  Ref,
  setAllocationHandler,
  setArrayRebuildHandler,
  setDropHandler,
  setReferenceDropObserver,
  setShutdownHoldHandler,
  type UserFunction,
  type Value,
} from './values';

/** The path PHP reports for the program in messages, as a file in the working directory. */
export const SCRIPT_PATH = '/main.php';

/** A PHP exception (a Throwable object) propagating through the host stack. */
export class PhpThrow {
  constructor(readonly object: PhpObject) {
    // The exception holds itself while it unwinds the statements it leaves, until a catch takes it.
    if (current) current.thrown = object;
  }
}

/** Passes output through the output buffers, which the output control functions implement. */
let bufferOutput: (runtime: Runtime, bytes: string) => void = () => {};

export function setOutputBuffering(write: typeof bufferOutput): void {
  bufferOutput = write;
}

/** Captures the calls running when a fatal error happens, which the call machinery provides. */
let captureCalls: () => unknown[] = () => [];

export function setCallCapture(capture: () => unknown[]): void {
  captureCalls = capture;
}

/** An error PHP cannot recover from, which ends the program with `Fatal error: ...`. */
export class FatalError {
  /** The calls running when the error happened, innermost first. */
  readonly calls = captureCalls();

  constructor(
    readonly message: string,
    readonly row: number,
    /** Whether PHP ran out of memory, after which its trace shows only the innermost call. */
    readonly exhausted = false,
    readonly withTrace = true
  ) {
    if (current) {
      current.shuttingDown = true;
      if (exhausted) current.exhausted = true;
    }
  }
}

/** Ends the program through `exit`, after which PHP still runs shutdown functions and destructors. */
export class ExitSignal {
  constructor(readonly status: number) {}
}

/** One entry of a stack trace, as `getTrace` reports it. */
export interface TraceEntry {
  row?: number;
  function: string;
  className?: string;
  type?: '->' | '::';
  args: Value[];
}

export class Frame {
  constantExpression = false;
  initializerOpcodeRow?: number;
  vars = new Map<string, Ref>();
  /** Values that an expression being evaluated holds, which garbage collection must keep. */
  temporaries: (Value | Ref)[] = [];
  /** Active `foreach` subjects in this frame, which PHP's cycle collector keeps in its root buffer. */
  foreachSubjects: (PhpArray | PhpObject | Ref)[] = [];
  args: Value[] = [];
  argumentHolders: (Value | Ref)[] = [];
  argumentRefs: (Ref | undefined)[] = [];
  namedArgumentRefs = new Map<string, Ref>();
  /** The row being run in this frame, which a stack trace reports for the call this frame made. */
  row = 0;
  /**
   * The value a `return` statement is returning, which the statements it leaves must not free; undefined until one
   * runs, as when the body ends without `return`.
   */
  returning: Value | Ref | undefined;
  returnRow?: number;
  /** The local a `return $var;` moved out, which PHP buffers as a possible root before freeing the other locals. */
  returnedLocal?: Ref;

  // code-gauge-allow functionParameterCount -- A frame takes the parts of a call.
  constructor(
    readonly fn: Callable | undefined,
    public callRow: number | undefined,
    readonly isAtomic: boolean,
    readonly thisObj?: PhpObject,
    /** The class whose code runs, which decides visibility and `self`. */
    readonly scope?: PhpClass,
    /** The class the call named, which `static` refers to. */
    readonly staticClass?: PhpClass,
    readonly method?: Method,
    readonly closure?: PhpObject
  ) {}

  get decl(): FunctionDecl | undefined {
    return this.fn?.kind === 'user' ? this.fn.decl : undefined;
  }
}

const variableNamesByFunction = new WeakMap<FunctionDecl, Set<string>>();

/** Whether an object is a first-class callable without a bound object, which PHP never buffers (`GC_NOT_COLLECTABLE`). */
function isUnboundCallableClosure(value: PhpObject): boolean {
  const closure = value.internal as Partial<ClosureData> | undefined;
  return closure?.isCallable === true && closure.thisObj === undefined;
}

export class Runtime {
  // oxlint-disable-next-line unicorn/text-encoding-identifier-case -- PHP returns this canonical encoding name.
  mbEncoding = 'UTF-8';
  readonly activeErrorHandlers = new Set<Value>();
  readonly io: ProgramIO;
  readonly world = new TurtleWorld();
  readonly steps = new StepTracker();
  readonly frames: Frame[] = [];
  readonly globalFrame: Frame;
  readonly globalStatics = new Map<string, Ref>();
  readonly userFunctions: UserFunction[] = [];
  readonly declarationRoots = new Set<Value>();
  readonly literalArrays = new WeakMap<Expr, Map<PhpClass | undefined, PhpArray>>();
  readonly parameterDefaults = new WeakMap<Expr, Map<PhpClass | undefined, Value>>();
  constantEvaluationEpoch = 0;
  readonly functions = new Map<string, Callable>();
  readonly classes = new Map<string, PhpClass>();
  /** Constants by name, whose namespace prefix is lowercased. */
  readonly constants = new Map<string, Value>();
  readonly objects = new ObjectHeap();
  readonly turtleObjects = new Set<PhpObject>();
  readonly arrayCycles = new Set<PhpArray>();
  readonly objectCycles = new Set<PhpObject>();
  readonly gcRoots = new GcRoots<PhpObject | PhpArray>();
  pendingGcRoots = new Set<unknown>();
  /** Arrays a copy-on-write separation let go of, which PHP's GC_TRY_DELREF releases without buffering as roots. */
  readonly separatedArrays = new WeakSet<PhpArray>();
  gcThreshold = GC_THRESHOLD_DEFAULT;
  gcEnabled = true;
  readonly collectingObjects = new Set<PhpObject>();
  readonly destructedCollectionRoots = new Set<PhpObject>();
  readonly collectingArrays = new Set<PhpArray>();
  collectingCycles = false;
  private readonly pendingReleases: unknown[] = [];
  readonly releasingValues = new Map<object, number>();
  readonly retiringObjects = new Set<PhpObject>();
  private readonly freeHandles: number[] = [];
  private nextHandle = 1;
  private reuseObjectHandles = true;
  /** Whether an object with a destructor exists, which makes releasing values check for garbage. */
  destructibles = 0;
  strictTypes = false;
  /** The 0-based row being run, which warnings and new exceptions report. */
  row = 0;
  constantAstRow?: number;

  get instructionRow(): number {
    return this.frame.initializerOpcodeRow ?? this.row;
  }

  get diagnosticRow(): number {
    return this.constantAstRow ?? this.instructionRow;
  }
  private reportingGeneration = 0;
  private activeSilence = 0;
  private reporting = 30_719n;

  get silence(): number {
    return this.activeSilence;
  }

  get errorReporting(): bigint {
    return this.reporting;
  }

  set errorReporting(value: bigint) {
    this.reporting = value;
    this.reportingGeneration++;
    this.activeSilence = 0;
  }

  beginSilence(): () => void {
    const generation = this.reportingGeneration;
    const saved = this.activeSilence > 0 ? this.reporting & 4437n : this.reporting;
    this.activeSilence++;
    return () => {
      if (this.reportingGeneration === generation) this.activeSilence--;
      else if ((saved & ~4437n) !== 0n && (this.reporting & ~4437n) === 0n) this.reporting = saved;
    };
  }
  nativeStringConversionPending = false;
  errorHandlers: { handler: Value; mask: bigint }[] = [];
  exceptionHandler: Value | undefined = null;
  retiringExceptionHandler: Value | undefined;
  readonly nativeShutdownHolders = new Set<PhpArray | PhpObject | Ref>();
  assertionCallback: Value | undefined;
  /** The handlers `set_exception_handler` replaced, latest last, which `restore_exception_handler` brings back. */
  replacedExceptionHandlers: Value[] = [];
  readonly mt = new MersenneTwister();
  /** Values held by native code (such as the array a sort is sorting), which garbage collection must keep. */
  readonly held: (Value | Ref)[] = [];
  program?: Program;
  private mainVariableNames?: ReadonlySet<string>;
  notices: CompileNotice[] = [];
  /** The reference the last call to a function returning by reference returned, for `$x = &f()`. */
  lastReturnRef: Ref | undefined;
  /** The number of user calls running, bounded by the call depth limit. */
  depth = 0;
  shuttingDown = false;
  releasingGlobalsAtShutdown = false;
  assignmentWarning?: { frame: Frame; exception: PhpThrow; propertyCoercion?: 'write' | 'reference-update' };

  withPropertyDiagnostic<T>(
    exception: PhpThrow | undefined,
    use: () => T,
    propertyCoercion: 'write' | 'reference-update' = 'write'
  ): T {
    if (!exception) return use();
    const previous = this.assignmentWarning;
    this.assignmentWarning = { frame: this.frame, exception, propertyCoercion };
    try {
      return use();
    } finally {
      this.assignmentWarning = previous;
    }
  }
  exhausted = false;
  private rawOutput?: string;
  private pendingOutput = '';
  /** The classes a program declared, in declaration order, whose static properties the trace shows. */
  readonly userClasses: PhpClass[] = [];
  lastJsonError = 0;
  lastPregError = 0;
  internalCounters = { anonymous: 0 };

  constructor(
    input?: ProgramInput,
    readonly budget = new ExecutionBudget()
  ) {
    this.io = new ProgramIO(this.budget, input);
    this.globalFrame = new Frame(undefined, undefined, false);
    this.frames.push(this.globalFrame);
  }

  get pendingAssignmentWarning(): PhpThrow | undefined {
    return this.assignmentWarning?.frame === this.frame ? this.assignmentWarning.exception : undefined;
  }

  get pendingPropertyCoercion(): 'write' | 'reference-update' | undefined {
    return this.assignmentWarning?.frame === this.frame ? this.assignmentWarning.propertyCoercion : undefined;
  }

  compiledNames(frame = this.frame): ReadonlySet<string> {
    const decl = frame.decl;
    if (!decl) return (this.mainVariableNames ??= new Set(this.program?.mainVars));
    let names = variableNamesByFunction.get(decl);
    if (!names) {
      names = new Set(decl.params.map((parameter) => parameter.name));
      const closure = frame.closure?.internal as ClosureData | undefined;
      for (const name of closure?.bound.keys() ?? []) names.add(name);
      for (const name of collectScopeVars(decl.body)) names.add(name);
      variableNamesByFunction.set(decl, names);
    }
    return names;
  }

  *variableBindings(frame = this.frame): Generator<[string, Ref]> {
    const names = this.compiledNames(frame);
    for (const name of names) {
      const ref = frame.vars.get(name);
      if (ref?.isDefinedBinding) yield [name, ref];
    }
    for (const entry of frame.vars) {
      if (!names.has(entry[0]) && entry[1].isDefinedBinding) yield entry;
    }
  }

  get frame(): Frame {
    return this.frames.at(-1) as Frame;
  }

  spend(cost = 1): void {
    this.budget.spend(cost);
  }

  /** The array elements and object properties allocated so far, which only grows: a run pays for what it dropped too. */
  private slots = 0;

  get allocatedSlots(): number {
    return this.slots;
  }

  /** Charges for `count` new array elements or object properties, added to a structure that then holds `size`. */
  allocate(count: number, size = count): void {
    if (!Number.isFinite(count) || count < 0) throw this.memoryExhausted(2_097_152);
    const before = this.slots;
    this.slots += count;
    if (this.slots > LIMITS.maxSlots) throw this.memoryExhausted(tableBytes(size));
    if (this.slots >> 6 !== before >> 6) this.spend((this.slots >> 6) - (before >> 6));
  }

  /** Refuses an array of a size the program chose before the host builds it, charging nothing. */
  ensureRoom(count: number): void {
    if (this.slots + count > LIMITS.maxSlots) throw this.memoryExhausted(tableBytes(count));
  }

  /** Refuses a string of a length the program chose before the host builds it. */
  ensureStringFits(length: number): void {
    if (length > LIMITS.maxStringLength) throw this.memoryExhausted(stringBytes(length));
  }

  /** The fatal error PHP reports when an allocation of `bytes` passes its memory limit. */
  memoryExhausted(bytes: number): FatalError {
    return new FatalError(memoryExhaustedMessage(bytes), this.row, true);
  }

  attachTurtle(object: PhpObject, state: TurtleState): void {
    if (object.turtle) this.world.remove(object.turtle);
    object.turtle = state;
    this.turtleObjects.add(object);
  }

  *objectsInShutdownOrder(): Generator<PhpObject> {
    this.reuseObjectHandles = false;
    for (let id = 1; id < this.nextHandle; id++) {
      this.spend();
      const object = this.objects.get(id);
      if (object) yield object;
    }
  }

  /** Allocates the handle of a new object, reusing the most recently freed one as PHP does. */
  newObject(cls: PhpClass): PhpObject {
    this.flushReleases();
    const id = (this.reuseObjectHandles ? this.freeHandles.pop() : undefined) ?? this.nextHandle++;
    const object = new PhpObject(cls, id);
    this.objects.set(id, object);
    if (cls.findMethod('__destruct')) this.destructibles++;
    // A new object is a temporary of the running statement until something stores it.
    this.frame.temporaries.push(object);
    this.allocate(cls.props.length + 1);
    this.spend();
    return object;
  }

  /** The order in which the last reachability pass reached each object, which decides the order of releasing them. */
  reachOrder = new Map<PhpObject, number>();

  /** The exception being thrown, which no variable holds while it unwinds. */
  thrown: PhpObject | undefined;

  /**
   * How many native functions are running, whose values in flight (such as the array `array_map` builds) no root
   * holds, so that releasing what a callback drops must wait until they return.
   */
  nativeCalls = 0;
  nativeReleaseMode: ReleaseMode = 'ordinary';

  /** The values the callbacks of each running native function returned, which it holds until it returns. */
  nativeHeld: unknown[][] = [];

  /** Frees what letting go of some values frees, as {@link releaseDropped} describes, when that is safe now. */
  release(dropped: unknown[], durable = false, fromNative = false): void {
    if (durable) {
      this.durableReleaseVersion++;
      for (const value of dropped) this.pendingGcRoots.add(value instanceof Ref ? value.v : value);
    }
    if (fromNative) {
      releaseDropped(this, dropped, true, this.nativeReleaseMode);
      return;
    }
    for (const value of dropped) this.pendingReleases.push(value);
    if (this.nativeCalls === 0) this.flushReleases();
  }

  durableReleaseVersion = 0;

  flushReleases(fromNative = false, mode: ReleaseMode = 'ordinary'): void {
    if (this.pendingReleases.length === 0) return;
    const released = this.pendingReleases.splice(0);
    releaseDropped(this, released, fromNative, mode);
  }

  withNativeReleaseMode<T>(mode: ReleaseMode, work: () => T): T {
    const previous = this.nativeReleaseMode;
    this.nativeReleaseMode = mode;
    try {
      return work();
    } finally {
      this.nativeReleaseMode = previous;
    }
  }

  discardNativeResult(value: Value, start: number, temporaryStart = Infinity): void {
    const held = this.nativeHeld.at(-1);
    if (held) {
      for (let index = held.length - 1; index >= start; index--) {
        if (held[index] !== value) continue;
        if (index === held.length - 1) held.pop();
        else held[index] = undefined;
      }
    }
    const temporaries = this.frame.temporaries;
    for (let index = temporaries.length - 1; index >= temporaryStart; index--) {
      if (temporaries[index] !== value) continue;
      temporaries.splice(index, 1);
    }
    this.releaseCallResult(value);
  }

  releaseCallResult(value: Value): void {
    this.release([value], true, this.nativeCalls > 0);
    this.flushReleases();
  }

  holdForShutdown(slot: unknown): void {
    if (!(slot instanceof PhpArray || slot instanceof PhpObject || slot instanceof Ref)) return;
    if (slot instanceof Ref && !this.nativeShutdownHolders.has(slot)) slot.rc++;
    this.nativeShutdownHolders.add(slot);
  }

  holdTemporaryReference(ref: Ref): void {
    ref.rc++;
    this.frame.temporaries.push(ref);
  }

  /** Lets go of a frame's temporaries from `mark` on, as PHP frees temporary values once they are used. */
  dropTemporaries(frame: Frame, mark: number): void {
    if (frame.temporaries.length <= mark) return;
    const values = frame.temporaries.splice(mark);
    // PHP frees temporaries (FREE, FE_FREE) with zval_ptr_dtor_nogc, so a reference they held buffers no possible root.
    for (const value of values) if (value instanceof Ref) value.releaseWithoutGc();
    this.release(values);
  }

  scopePendingGcRoots(action: () => void): void {
    const ownPending = this.pendingGcRoots;
    this.pendingGcRoots = new Set();
    try {
      action();
    } finally {
      for (const value of this.pendingGcRoots) ownPending.add(value);
      this.pendingGcRoots = ownPending;
    }
  }

  retireArrayGraph(root: PhpArray, retained: (array: PhpArray) => boolean, released?: unknown[]): void {
    if (retained(root)) return;
    if (!root.composite) {
      this.gcRoots.delete(root);
      return;
    }
    const retire = (array: PhpArray): Iterator<Value | Ref> => {
      this.gcRoots.delete(array);
      return array.retire().values();
    };
    const pending = [retire(root)];
    while (pending.length > 0) {
      const next = pending.at(-1)!.next();
      if (next.done) {
        pending.pop();
        continue;
      }
      const slot = next.value;
      const value = slot instanceof Ref ? slot.v : slot;
      if (value instanceof PhpArray && value.composite && !retained(value)) pending.push(retire(value));
      else this.pendingGcRoots.add(value);
      if (slot instanceof Ref || value instanceof PhpObject) released?.push(slot);
    }
  }

  // code-gauge-allow functionCognitiveComplexity -- Keeps the ordered PHP cases together; splitting them would only move the same dispatch into helpers.
  freeObject(object: PhpObject): void {
    this.retiringObjects.delete(object);
    if (this.objects.get(object.id) !== object) return;
    this.objects.delete(object.id);
    this.objectCycles.delete(object);
    this.collectingObjects.delete(object);
    this.turtleObjects.delete(object);
    object.releaseInternal();
    for (const slot of object.props.values()) {
      if (slot instanceof Ref) {
        slot.rc--;
        if (slot.typedBy) {
          const constraints = slot.typedBy.filter(({ object: owner }) => owner !== object);
          slot.typedBy = constraints.length > 0 ? constraints : undefined;
        }
      }
      this.pendingGcRoots.add(slot instanceof Ref ? slot.v : slot);
    }
    this.gcRoots.delete(object);
    object.props.clear();
    const closure = isClosure(object) ? (object.internal as ClosureData | undefined) : undefined;
    if (closure) {
      for (const ref of closure.bound.values()) ref.rc--;
      closure.bound.clear();
      if (closure.fn.kind === 'user' && closure.fn.decl.isClosure) {
        for (const ref of closure.fn.statics.values()) ref.rc--;
        closure.fn.statics.clear();
      }
    }
    this.freeHandles.push(object.id);
    if (object.turtle) this.world.remove(object.turtle, this.releasingGlobalsAtShutdown);
  }

  isCollectableObject(value: PhpObject): boolean {
    return (
      !value.isResource &&
      !isUnboundCallableClosure(value) &&
      !this.collectingObjects.has(value) &&
      this.objects.get(value.id) === value
    );
  }

  /** The significant digits of floats converted to strings, which the `precision` setting changes. */
  precision = 14;
  /** The significant digits of floats `var_dump` and `serialize` write, which `serialize_precision` changes. */
  serializePrecision = -1;
  /** Where PHP prints errors, which the `display_errors` setting changes. */
  displayErrors: 'stdout' | 'stderr' | 'off' = 'stdout';
  /** The values `ini_set` gave settings, by name. */
  readonly iniSettings = new Map<string, string>();

  /** Prints an error message that starts with a newline, as the `display_errors` setting asks. */
  displayError(text: string, buffered = true): void {
    if (this.displayErrors === 'stdout') this.echo(text, buffered);
    else if (this.displayErrors === 'stderr') this.echoError(text.slice(1));
  }

  /** The autoloaders `spl_autoload_register` registered, in the order PHP calls them. */
  readonly autoloaders: Value[] = [];
  readonly autoloadPositions = new Set<{ index: number }>();

  /** The functions `register_tick_function` registered, which `declare(ticks=N)` calls. */
  readonly tickFunctions: { callback: Value; args: Value[]; calling?: boolean }[] = [];
  /** The ticks counted since the tick functions last ran. */
  tickCount = 0;

  /** The functions `register_shutdown_function` registered, which run after the program ends. */
  readonly shutdownFunctions: { callback: Value; args: Value[] }[] = [];

  /** The output buffers `ob_start` opened, innermost last. */
  readonly outputBuffers: OutputBuffer[] = [];
  stdoutPosition = 0;
  stderrPosition = 0;
  /** The output buffer whose handler is running. */
  runningOutputBuffer: OutputBuffer | undefined;

  /** Writes bytes to standard output, through the open output buffers unless `buffered` is false. */
  echo(bytes: string, buffered = true): void {
    if (bytes.length === 0) return;
    this.spend(Math.ceil(bytes.length / 64));
    if (buffered && this.outputBuffers.length > 0) bufferOutput(this, bytes);
    else this.writeStdout(bytes);
  }

  /** Writes bytes to standard output past the output buffers, decoding complete UTF-8 sequences as they arrive. */
  writeStdout(bytes: string): void {
    if (bytes.length === 0) return;
    if (!this.io.stdout.isClosed) this.stdoutPosition += bytes.length;
    const text = this.pendingOutput + bytes;
    const cut = completePrefix(text);
    this.pendingOutput = text.slice(cut);
    if (cut > 0) this.writeOutput(text.slice(0, cut));
  }

  flush(): void {
    if (this.pendingOutput) this.writeOutput(this.pendingOutput);
    this.pendingOutput = '';
  }

  get stdoutBytes(): Uint8Array | undefined {
    return this.rawOutput === undefined ? undefined : stringToBytes(this.rawOutput);
  }

  private writeOutput(bytes: string): void {
    const channel = this.io.stdout;
    if (channel.isClosed) return;
    const text = dec(bytes);
    if (this.rawOutput !== undefined || (text.includes('�') && enc(text) !== bytes))
      this.rawOutput = (this.rawOutput ?? enc(channel.text)) + bytes;
    channel.write(text);
  }

  /** Writes to standard error, which the grader accepts without showing. */
  echoError(bytes: string): void {
    if (!this.io.stderr.isClosed) this.stderrPosition += bytes.length;
    this.io.stderr.write(dec(bytes));
  }

  collectGarbage(): void {
    collectGarbage(this);
  }

  /** The global variable `name`, creating it as null when it does not exist. */
  globalRef(name: string): Ref {
    let ref = this.globalFrame.vars.get(name);
    if (!ref) {
      ref = new Ref(null);
      this.globalFrame.vars.set(name, ref);
    }
    return ref;
  }
}

/** The length of the longest prefix of a byte string that does not end inside a UTF-8 sequence. */
// code-gauge-allow functionCognitiveComplexity -- Locates the largest UTF-8 prefix that ends before a partial final sequence.
function completePrefix(bytes: string): number {
  let index = bytes.length;
  for (let back = 1; back <= 3 && index - back >= 0; back++) {
    const byte = bytes.charCodeAt(index - back);
    if (byte < 0x80) return index;
    if (byte >= 0xc0) {
      const needed = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : 2;
      return back < needed ? index - back : index;
    }
  }
  return index;
}

/**
 * The message of PHP's fatal error for running out of memory. The interpreter's limits are smaller than PHP's
 * 128 MiB, so `bytes` is the size PHP would request for the structure that passed them, not the size it ran out at.
 */
export function memoryExhaustedMessage(bytes: number): string {
  return `Allowed memory size of 134217728 bytes exhausted (tried to allocate ${bytes} bytes)`;
}

/** About the size PHP requests for a hash table growing to hold `size` elements: a power of two of 16-byte slots. */
function tableBytes(size: number): number {
  return 2 ** Math.ceil(Math.log2(Math.max(size, 8))) * 16;
}

/** About the size PHP requests for a string of `length` bytes: its header and bytes, rounded up to whole pages. */
function stringBytes(length: number): number {
  return Math.ceil((length + 25) / 4096) * 4096;
}

let current: Runtime | undefined;

export function rt(): Runtime {
  return current as Runtime;
}

setReferenceDropObserver((value) => current?.pendingGcRoots.add(value));
setDropHandler((values) => current?.release(values, true));
setShutdownHoldHandler((value) => current?.holdForShutdown(value));
setAllocationHandler((count, size) => current?.allocate(count, size));
setArrayRebuildHandler((size) => current?.spend(1 + Math.ceil(size / 64)));
export function withRuntime<T>(runtime: Runtime, run: () => T): T {
  const outer = current;
  current = runtime;
  try {
    return run();
  } finally {
    current = outer;
  }
}

export type { PhpArray, Value };

setArraySharingCheck((array, minimum = 2) => (current ? arrayHasHolders(current, array, minimum) : array.shared));
