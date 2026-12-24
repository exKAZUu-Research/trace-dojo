import { ExecutionBudget, ExecutionLimitError, LIMITS } from '../interpreter/limits';
import { type ProgramInput, ProgramIO } from '../interpreter/programIo';
import { StepTracker } from '../interpreter/stepTracker';
import type { TracedFrame, TracedRuntime } from '../interpreter/traceRecorder';
import { TurtleWorld } from '../interpreter/turtleWorld';
import type { BlockDef, MethodDef } from './ast';
import type { CoreClasses } from './bootstrap';
import { collectGarbage } from './garbageCollection';
import {
  NIL,
  type RArray,
  type RClass,
  type RMethod,
  type RObject,
  type RProc,
  type RString,
  type RSymbol,
  type Value,
  type Visibility,
} from './objects';

/** The local variables of a method, class body, program, or block; a block's scope reaches its parent's. */
export class Scope {
  readonly vars = new Map<string, Value>();

  constructor(readonly parent?: Scope) {}

  lookup(name: string, depth: number): Value {
    return (depth === 0 ? this : outerScope(this, depth)).vars.get(name) ?? NIL;
  }

  assign(name: string, depth: number, value: Value): void {
    (depth === 0 ? this : outerScope(this, depth)).vars.set(name, value);
  }
}

function outerScope(start: Scope, depth: number): Scope {
  let scope = start;
  for (let index = 0; index < depth; index++) scope = scope.parent as Scope;
  return scope;
}

export type FrameKind = 'main' | 'method' | 'block' | 'class';

/** One activation on the call stack: the program, a method, a class body, or a block. */
export class Frame implements TracedFrame {
  readonly executionContext = rt().activeCursor;
  /** Values that only native code holds, which garbage collection must keep. */
  readonly temporaries: Value[] = [];
  private definitionMode: { visibility: Visibility; moduleFunction: boolean } = {
    visibility: 'public',
    moduleFunction: false,
  };
  /** The exception being handled by a `rescue` of this frame, which a bare `raise` re-raises. */
  handling: RObject[] = [];

  get defaultVisibility(): Visibility {
    return this.definitionMode.visibility;
  }

  set defaultVisibility(value: Visibility) {
    this.definitionMode.visibility = value;
  }

  get moduleFunction(): boolean {
    return this.definitionMode.moduleFunction;
  }

  set moduleFunction(value: boolean) {
    this.definitionMode.moduleFunction = value;
  }

  shareDefinitionMode(outer: Frame): void {
    this.definitionMode = outer.definitionMode;
  }

  get definitionOwner(): RClass | undefined {
    if (this.extra.definee) return this.extra.definee;
    if (this.extra.definitionTarget) return this.extra.definitionTarget;
    if (this.extra.lexicalDefinitionOwner) return this.extra.lexicalDefinitionOwner;
    if (this.kind === 'class') return this.self as RClass;
    return this.home.kind === 'class' ? (this.home.self as RClass) : undefined;
  }

  // code-gauge-allow functionParameterCount -- A frame carries the call context needed by Ruby method, block, and class execution.
  constructor(
    readonly kind: FrameKind,
    readonly self: Value,
    readonly scope: Scope,
    /** The lexical nesting of modules, innermost first, where constants and class variables are found. */
    readonly cref: RClass[],
    public callRow: number | undefined,
    readonly isAtomic: boolean,
    /** Whether the caller uses the value of the body, which decides whether its last statement is a step. */
    readonly resultUsed: boolean,
    readonly extra: FrameExtra
  ) {}

  /** The method frame (or program frame) a block was written in. */
  get home(): Frame {
    return this.extra.home ?? this;
  }
  get lexicalBlock(): RProc | undefined {
    const home = this.home;
    return (home.extra.lexicalBlockHome ?? home).extra.block;
  }
}

export function rootValues(frame: Frame, values: readonly Value[]): void {
  for (const value of values) frame.temporaries.push(value);
}

export type MissingReason = 'vcall' | 'private' | 'protected' | 'super';

export interface FrameExtra {
  definitionTarget?: RClass;
  lexicalDefinitionOwner?: RClass;
  forbidSingletonDefinition?: boolean;
  /** The running method. */
  method?: RMethod;
  def?: MethodDef;
  block?: RProc;
  lexicalBlockHome?: Frame;
  /** The arguments the method received, which `super` without arguments passes on. */
  args?: Value[];
  keywords?: Value;
  /** For a block's frame: the frame it was written in. */
  home?: Frame;
  /** For a block's frame: the frame of the block that defines it, or of the method. */
  outer?: Frame;
  proc?: RProc;
  blockDef?: BlockDef;
  /** For a lambda's frame, where `return` returns from the lambda itself. */
  isLambda?: boolean;
  /** The MatchData of the last match a method this frame called made, which `$~` and `$1` read. */
  lastMatch?: Value;
  /** The module where `def` defines methods, for a block that `class_eval` or `instance_eval` runs. */
  definee?: RClass;
  /** Whether this frame's method has returned, after which a `return` in a block it made cannot reach it. */
  finished?: boolean;
}

export abstract class RubyJump {}

/** A Ruby exception raised in the program, carrying the exception object. */
export class RubyError extends RubyJump {
  constructor(readonly exception: RObject) {
    super();
  }
}

/** Leaves a loop (`inBlock` false) or the call that received a block (`tag` is the call's tag). */
export class BreakSignal extends RubyJump {
  constructor(
    readonly value: Value,
    readonly tag: object | undefined
  ) {
    super();
  }
}

export class NextSignal extends RubyJump {
  constructor(readonly value: Value) {
    super();
  }
}

export class ReturnSignal extends RubyJump {
  constructor(
    readonly value: Value,
    readonly target: Frame
  ) {
    super();
  }
}

export class RetrySignal extends RubyJump {}

export class RedoSignal extends RubyJump {}

export class ThrowSignal extends RubyJump {
  constructor(
    readonly tag: Value,
    readonly value: Value
  ) {
    super();
  }
}

/** Ends the program as `exit` does, which the trace and the grader do not count as a failure. */
export class ExitSignal {
  constructor(readonly status: number) {}
}

/** Stops a program at a feature this grader does not support, which no `rescue` clause may catch. */
export class UnsupportedFeatureError extends Error {
  constructor(feature: string) {
    super(`${feature}${/[!-~]$/.test(feature) ? ' ' : ''}は、この採点環境では使えません。`);
    this.name = 'UnsupportedFeatureError';
  }
}

interface RecursionContext {
  inspecting: Set<object>;
  comparablePairs: Map<Value, Set<Value>>;
  arrayComparisonPairs: Map<RArray, Set<RArray>>;
  arrayComparisonDepth: number;
  setInspectDepth: number;
}

export class Runtime implements TracedRuntime<Frame> {
  readonly world = new TurtleWorld();
  readonly steps = new StepTracker();
  readonly io: ProgramIO;
  readonly frames: Frame[] = [];
  readonly globals = new Map<string, Value>();
  readonly symbols = new Map<string, RSymbol>();
  readonly internedIds = new Set<string>();
  readonly coreStrings = new Map<string, RString>();
  programName?: RString;
  missingReason?: MissingReason;
  sleptNanoseconds = 0n;
  frozenStringLiterals = false;
  readonly frozenStrings = new Map<string, RString>();
  readonly regexpLiterals = new WeakMap<object, RObject>();
  /** Values native code holds while it calls back into the program, such as the array `each` iterates. */
  readonly held: Value[] = [];
  currentNumericReceiver?: Value;
  readonly heldArrays: Value[][] = [];
  readonly heldSnapshots: { values: Value[]; arrays: Value[][] }[] = [];
  activeCursor?: object;
  /** The tags of the `catch` blocks running now, innermost last, which `throw` must match. */
  readonly catchTags: Value[] = [];
  /** The blocks `at_exit` and `END` registered, which run when the program ends, the last first. */
  readonly atExit: RProc[] = [];
  readonly registeredEndBlocks = new WeakSet<object>();
  readonly completedExitHandlers: RProc[] = [];
  private readonly recursionContexts = new WeakMap<object, RecursionContext>();

  get recursionContext(): RecursionContext {
    const key = this.activeCursor ?? this;
    let context = this.recursionContexts.get(key);
    if (!context) {
      context = {
        inspecting: new Set(),
        comparablePairs: new Map(),
        arrayComparisonPairs: new Map(),
        arrayComparisonDepth: 0,
        setInspectDepth: 0,
      };
      this.recursionContexts.set(key, context);
    }
    return context;
  }
  /** The row of the statement running now, which a call records as its frame's call row. */
  currentRow = 0;
  overflowDepth: number | undefined;
  containerVersion = 0;
  userCallVersion = 0;
  /** The fake addresses `inspect` shows for objects, assigned in the order the program shows them. */
  readonly addresses = new Map<object, number>();
  readonly methodHashIds = new WeakMap<object, number>();
  nextMethodHashId = 1;
  c!: CoreClasses;
  mainObject!: RObject;
  /** The state of the default random number generator, which `srand` reseeds. */
  random: unknown;
  private allocatedSlots = 0;

  constructor(
    input?: ProgramInput,
    readonly budget = new ExecutionBudget()
  ) {
    this.io = new ProgramIO(this.budget, input);
  }

  spend(cost = 1): void {
    this.budget.spend(cost);
  }

  get remainingSlots(): number {
    return Math.max(0, LIMITS.maxSlots - this.allocatedSlots);
  }

  chargeSlots(count: number): void {
    this.allocatedSlots += count;
    if (this.allocatedSlots > LIMITS.maxSlots) throw new ExecutionLimitError('storage');
  }

  checkStringLength(length: number): void {
    if (length > LIMITS.maxStringLength) throw new ExecutionLimitError('storage');
    this.spend(Math.ceil(length / 256));
  }

  pushFrame(frame: Frame): void {
    if (this.frames.length >= LIMITS.maxCallDepth) throw stackTooDeep();
    this.frames.push(frame);
  }

  popFrame(): void {
    this.frames.pop();
  }

  get frame(): Frame {
    return this.frames.at(-1) as Frame;
  }

  collectGarbage(): void {
    collectGarbage(this);
  }
}

/** Ruby's error for too deep recursion, built by the bootstrap once the classes exist. */
export const stackTooDeepFactory: { create?: () => unknown } = {};

function stackTooDeep(): unknown {
  return stackTooDeepFactory.create?.() ?? new Error('stack level too deep');
}

let current: Runtime | undefined;

export function rt(): Runtime {
  if (!current) throw new Error('No Ruby runtime is running');
  return current;
}

export function* whileHeld<T>(
  value: Value,
  action: () => Generator<unknown, T, unknown>
): Generator<unknown, T, unknown> {
  rt().held.push(value);
  try {
    return yield* action();
  } finally {
    rt().held.pop();
  }
}

export function withRuntime<T>(runtime: Runtime, run: () => T): T {
  const outer = current;
  current = runtime;
  try {
    return run();
  } finally {
    current = outer;
  }
}
