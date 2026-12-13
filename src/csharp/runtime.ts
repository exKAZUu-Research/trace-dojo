// code-gauge-allow-file fileNcss -- The Runtime class keeps metering, frames, statics, exceptions, and dispatch, which share the program's run state.
import { ExecutionBudget, LIMITS } from '../interpreter/limits';
import { type ProgramInput, ProgramIO } from '../interpreter/programIo';
import { StepTracker } from '../interpreter/stepTracker';
import { type TurtleState, TurtleWorld } from '../interpreter/turtleWorld';
import type { Library } from './binderBase';
import type { BoundExpression } from './bound';
import type { Evaluator } from './evaluator';
import { type NativeCall, UnavailableHere } from './natives';
import { PendingException } from './numeric';
import { PointerMemory } from './pointers';
import { TaskScheduler } from './tasks';
import {
  allInterfacesOf,
  baseTypeOf,
  declaringType,
  displayTypeSymbol,
  type FieldSymbol,
  type LocalSymbol,
  type MethodSymbol,
  type NamedType,
  namedType,
  sameType,
  sameUpToDynamic,
  substitute,
  type Substitution,
  substitutionOf,
  type Type,
  typeKey,
  type TypeParameterSymbol,
  type TypeSymbol,
} from './types';
import {
  Cell,
  CsArray,
  CsBox,
  CsDelegate,
  CsObject,
  CsString,
  CsStruct,
  freshString,
  isString,
  structFieldSlots,
  UNASSIGNED,
  type Value,
  type VariableReference,
} from './values';

/** What a frame's slot holds: a value, a cell for a captured local, or a reference for a `ref` parameter. */
export type Slot = Value | Cell | VariableReference | typeof UNASSIGNED;

/** The state of a library object, which tells the garbage collector what it holds. */
export interface NativeState {
  references(): Iterable<Value>;
  /** For a state the trace shows as its text, as a StringBuilder, the text. */
  displayText?(): string;
}

/**
 * A C# exception in flight, one throw of it: a library that keeps an exception and throws it again, as a task's
 * `GetResult` or a failed Lazy does, throws a new one of the same exception, which looks for its catch anew.
 */
export class CsThrow {
  constructor(readonly exception: CsObject) {}
}

/** Ends the program as `Environment.Exit` does, skipping finally blocks and catch clauses. */
export class ProgramExit {
  constructor(readonly code: number) {}
}

/** The state of a library exception object. */
export interface ExceptionState {
  message: string | undefined;
  /** The string object of the message, which `Message` returns each time .NET returns the stored message. */
  messageString?: string | CsString;
  inner: CsObject | undefined;
  /** An AggregateException's inner exceptions, the first of which is `inner`. */
  innerExceptions?: CsObject[];
  /** An AggregateException's message as given, before the messages of its inner exceptions are added to it. */
  aggregateBaseMessage?: string;
  paramName?: string | undefined;
  /** The program's string object of the parameter name; the library's names are literals, so interned. */
  paramNameString?: string | CsString;
  /** The text of `ArgumentOutOfRangeException`'s actual value, which its message shows. */
  actualValue?: Value;
  /** The actual value itself, which `ActualValue` returns. */
  actualObject?: Value;
  /** The file that a FileNotFoundException names, which its `ToString()` shows after its message. */
  fileName?: string;
  /** Whether a `throw` threw the exception, after which `ToString()` would print a stack trace. */
  wasThrown: boolean;
  data?: undefined;
}

export class Frame {
  readonly slots: Slot[];
  /** The cells of the enclosing functions' locals that this function captured. */
  captured: Map<LocalSymbol, Cell> = new Map();
  /** Values a pending call or allocation holds outside any variable, which must keep their turtles alive. */
  readonly temporaries: Value[] = [];
  /** The current values of compound assignments' targets and of initialized objects, innermost last. */
  readonly operands: Value[] = [];
  /**
   * The values of an expression's operands that an async function's `await` evaluation has already evaluated, which
   * evaluating the expression then takes in place of evaluating them again.
   */
  memo: Map<BoundExpression, Value> | undefined;
  /** Whether the function is suspended at an `await` or a `yield return`, which leaves its frame for now. */
  isSuspended = false;
  /**
   * The row of the statement the function runs, where a rejection without a row of its own points: the call's row
   * until a statement runs, as in a constructor's field initializers.
   */
  statementRow: number;

  constructor(
    readonly runtime: Runtime,
    readonly method: MethodSymbol | undefined,
    readonly thisValue: Value,
    /** The type arguments of a generic method, by type parameter, together with those of the method's type. */
    readonly typeEnvironment: Map<TypeParameterSymbol, Type>,
    /** The row of the call that runs this frame: the one that created it, or the one that resumes an iterator's. */
    public callRow: number | undefined,
    slotCount: number
  ) {
    this.slots = Array.from({ length: slotCount }, () => UNASSIGNED);
    this.statementRow = callRow ?? 0;
  }

  /** A type as it is at run time: with the frame's type arguments substituted, and `dynamic` as `object`. */
  resolve(type: Type): Type {
    return this.typeEnvironment.size === 0 ? type : substitute(type, this.typeEnvironment);
  }
}

interface StaticStorage {
  values: Value[];
}

/**
 * What a call runs: the implementation, the constructed type that declares it when the receiver's type has one, and the
 * type arguments it runs with.
 */
export interface Resolved {
  implementation: MethodSymbol;
  owner: NamedType | undefined;
  environment: Map<TypeParameterSymbol, Type>;
}

export class Runtime {
  readonly frames: Frame[] = [];
  /** Whether one construction of a generic interface converts to another by variance, as the evaluator's conversions tell. */
  isVariantConvertible: (from: NamedType, to: NamedType) => boolean = (from, to) => sameType(from, to);
  /** The row of the program's call into the library method running, which the library's moves of an iterator come from. */
  drivingRow: number | undefined;
  readonly world = new TurtleWorld();
  readonly steps = new StepTracker();
  readonly scheduler = new TaskScheduler(() => this.spend());
  /**
   * Whether `Environment.Exit` or a rejection of unsupported input is ending the process, which disposes nothing on the
   * way out: the library's own queries, which dispose from JavaScript finally blocks that see no error, read it.
   */
  isExiting = false;
  /** The storage that pointers point into, with the virtual addresses that unsafe code sees. */
  readonly memory = new PointerMemory();
  readonly budget = new ExecutionBudget();
  readonly io: ProgramIO;
  /** The static fields of each constructed type, keyed by the type's identity. */
  private readonly statics = new Map<string, StaticStorage>();
  private readonly initializing = new Set<string>();
  /** The exception of each type whose initializer threw, which .NET throws again on every later use of the type. */
  private readonly failedInitializations = new Map<string, CsThrow>();
  private readonly dispatchCache = new Map<
    MethodSymbol,
    Map<string, { implementation: MethodSymbol; declaring: NamedType | undefined }>
  >();
  /** The strings .NET makes once and returns again, such as a small number's text, by what they are the text of. */
  private readonly sharedStrings = new Map<string, CsString>();
  /**
   * The state of CoreCLR's hash codes for the main thread, the second thread the runtime makes: each new hash code
   * steps `seed * (4 * threadId + 5) + 1` with thread id 1 and keeps the top 26 bits, never 0.
   */
  private hashCodeSeed = (Math.imul(123_456_789, 1_566_083_941) + 1) >>> 0;
  private allocatedSlots = 0;

  constructor(
    readonly library: Library,
    input?: ProgramInput
  ) {
    this.io = new ProgramIO(this.budget, input);
  }

  /** Set by the evaluator: runs a method's body, and the hooks the library calls back into the program with. */
  evaluator!: Evaluator;

  spend(cost = 1): void {
    this.budget.spend(cost);
  }

  private readonly displayIdentities = new WeakMap<object, number>();
  private shownIdentities = 0;

  /**
   * A label for an object a trace names by identity, as the Java trace names a map's object keys (`#1`): numbered in
   * the order the trace first shows them, apart from the hash codes the program sees.
   */
  displayIdentity(value: object): string {
    let identity = this.displayIdentities.get(value);
    if (identity === undefined) {
      identity = ++this.shownIdentities;
      this.displayIdentities.set(value, identity);
    }
    return `#${identity}`;
  }

  /** The struct fields made since the last operation they were charged. */
  private unchargedStructFields = 0;

  /** Charges the fields of the structs a run makes as one operation per STRUCT_FIELDS_PER_OPERATION. */
  meterStructFields(fieldCount: number): void {
    this.unchargedStructFields += fieldCount;
    if (this.unchargedStructFields < STRUCT_FIELDS_PER_OPERATION) return;
    const operations = Math.floor(this.unchargedStructFields / STRUCT_FIELDS_PER_OPERATION);
    this.unchargedStructFields -= operations * STRUCT_FIELDS_PER_OPERATION;
    this.spend(operations);
  }

  /** Checks a string's length and charges for building it, or for the `written` characters an edit writes. */
  allocateString(length: number, written = length): void {
    if (length > LIMITS.maxStringLength)
      throw new PendingException(
        'System.OutOfMemoryException',
        "Exception of type 'System.OutOfMemoryException' was thrown."
      );
    this.spend(Math.ceil(written / 16));
  }

  /**
   * The text of an integer as .NET's number formatting returns it: one cached string for each of 0 to 299, whatever
   * the integer type, and a new string for others.
   */
  numberString(text: string): string | CsString {
    return /^(?:[12]?\d)?\d$/.test(text) ? this.sharedString(`number:${text}`, text) : freshString(text);
  }

  /** The name of an enum member, which .NET keeps for each enum type, or a number's text for a value with none. */
  enumString(type: NamedType, text: string): string | CsString {
    if (/^-?\d+$/.test(text)) return this.numberString(text);
    const isMember = type.symbol.fields.some((field) => field.isConst && field.name === text);
    return isMember ? this.sharedString(`enum:${typeKey(type)}:${text}`, text) : freshString(text);
  }

  private hasInterpolationHandler = false;

  /**
   * The first interpolated string handler takes a hash code when it returns its buffer to `ArrayPool<char>.Shared`,
   * whose set-up gives an object one, as .NET 10 shows in the hash codes of the program's objects around it.
   */
  returnInterpolationBuffer(): void {
    if (this.hasInterpolationHandler) return;
    this.hasInterpolationHandler = true;
    this.nextHashCode();
  }

  /** The next hash code that `RuntimeHelpers.GetHashCode` gives an object. */
  nextHashCode(): number {
    let hashCode = 0;
    while (hashCode === 0) {
      this.hashCodeSeed = (Math.imul(this.hashCodeSeed, 9) + 1) >>> 0;
      hashCode = this.hashCodeSeed >>> 6;
    }
    return hashCode;
  }

  /** A string that .NET makes once for a key, such as the name of a type, and returns again. */
  sharedString(key: string, text: string): CsString {
    let shared = this.sharedStrings.get(key);
    if (!shared) {
      shared = new CsString(text);
      this.sharedStrings.set(key, shared);
    }
    return shared;
  }

  /**
   * Charges a store into existing storage for the struct fields it adds, as when a struct replaces null in an `S?[]`
   * or a box enters an `object` field, so a struct kept by any store counts against the slot limit.
   */
  chargeStore(previous: Value, next: Value): void {
    const boxes = new Set<CsBox>();
    const growth = structFieldSlots(next, boxes) - structFieldSlots(previous, new Set());
    this.allocateSlots(Math.max(0, growth));
    for (const box of boxes) box.isCharged = true;
  }

  /**
   * Charges storage that newly keeps values: `baseSlots` and each value's struct fields, a box's only the first time
   * any storage keeps it. The boxes counted are marked as charged only once the charge succeeds, so storage a failed
   * or abandoned operation counted is charged again when a later store keeps it.
   */
  retainSlots(baseSlots: number, values: Iterable<Value>): void {
    const boxes = new Set<CsBox>();
    let count = baseSlots;
    for (const value of values) count += structFieldSlots(value, boxes);
    this.allocateSlots(count);
    for (const box of boxes) box.isCharged = true;
  }

  /** Charges for array elements or object fields before they are allocated. */
  allocateSlots(count: number): void {
    this.allocatedSlots += count;
    this.spend(Math.ceil(count / 64));
    if (this.allocatedSlots > LIMITS.maxSlots)
      throw new PendingException(
        'System.OutOfMemoryException',
        "Exception of type 'System.OutOfMemoryException' was thrown."
      );
  }

  /** Runs a library method called from a row of the program, which its moves of an iterator are traced as coming from. */
  drivenFrom<T>(row: number | undefined, run: () => T): T {
    const outer = this.drivingRow;
    if (row !== undefined) this.drivingRow = row;
    try {
      return run();
    } finally {
      this.drivingRow = outer;
    }
  }

  pushFrame(frame: Frame): void {
    this.spend();
    if (this.frames.length >= LIMITS.maxCallDepth) throw new StackOverflow();
    this.frames.push(frame);
  }

  popFrame(): void {
    const frame = this.frames.pop();
    if (frame?.method?.isAtomic) this.steps.completeAtomicCall();
    this.onExit?.(frame as Frame);
  }

  /** Called when a method returns or throws, while its frame still holds its locals. */
  onExit?: (frame: Frame) => void;

  /** The static fields of a type, initializing the type on first use as .NET does. */
  staticsOf(type: NamedType): Value[] {
    const key = typeKey(type);
    const existing = this.statics.get(key);
    if (existing) return existing.values;
    const failure = this.failedInitializations.get(key);
    if (failure) throw new CsThrow(failure.exception);
    return this.initializeType(type, key).values;
  }

  /** The static fields of a type that has initialized, or undefined before its first use. */
  peekStatics(type: NamedType): Value[] | undefined {
    return this.statics.get(typeKey(type))?.values;
  }

  /** Runs a type's static constructor before the first use of a member, for types that declare one. */
  ensureInitialized(type: NamedType): void {
    if (!type.symbol.staticConstructor) return;
    this.staticsOf(type);
  }

  private initializeType(type: NamedType, key: string): StaticStorage {
    const symbol = type.symbol;
    const fieldTypes = symbol.fields
      .filter((field) => field.isStatic && !field.isConst)
      .map((field): [number, Type] => [field.slot, substitute(field.type, substitutionOf(type))]);
    // A static field of a struct type keeps the fields its default value allocates, charged before they exist.
    // The static fields are slots themselves, besides the default layouts of struct ones.
    this.allocateSlots(
      symbol.staticFieldCount +
        fieldTypes.reduce((sum, [, fieldType]) => sum + this.evaluator.defaultSlotCount(fieldType), 0)
    );
    const values: Value[] = Array.from({ length: symbol.staticFieldCount });
    for (const [slot, fieldType] of fieldTypes) values[slot] = this.evaluator.defaultOf(fieldType);
    const storage = { values };
    this.statics.set(key, storage);
    if (this.initializing.has(key)) return storage;
    this.initializing.add(key);
    try {
      this.evaluator.runStaticInitialization(type);
    } catch (error) {
      if (error instanceof CsThrow || error instanceof PendingException) {
        this.statics.delete(key);
        const failure = this.typeInitializationError(type, error);
        this.failedInitializations.set(key, failure);
        throw failure;
      }
      throw error;
    } finally {
      this.initializing.delete(key);
    }
    return storage;
  }

  private typeInitializationError(type: NamedType, cause: CsThrow | PendingException): CsThrow {
    const inner = cause instanceof CsThrow ? cause.exception : this.materialize(cause);
    const exception = this.createException(
      'System.TypeInitializationException',
      `The type initializer for '${type.symbol.fullName}' threw an exception.`,
      inner
    );
    return new CsThrow(exception);
  }

  /** The library exception type of a full name. */
  exceptionType(fullName: string): NamedType {
    const parts = fullName.split('.');
    const namespace = this.library.root.resolve(parts.slice(0, -1), false);
    const symbol = namespace?.findType(parts.at(-1) as string, 0);
    if (!symbol) throw new Error(`The library lacks the exception ${fullName}`);
    return namedType(symbol);
  }

  createException(fullName: string, message: string | undefined, inner?: CsObject, paramName?: string): CsObject {
    const type = this.exceptionType(fullName);
    const exception = new CsObject(type, Array.from({ length: type.symbol.instanceFieldCount }));
    const state: ExceptionState = {
      message,
      inner,
      paramName,
      wasThrown: false,
    };
    exception.native = state;
    return exception;
  }

  /** Turns a library exception into the C# exception object that a catch clause sees. */
  materialize(pending: PendingException): CsObject {
    return this.createException(pending.typeName, pending.exceptionMessage, undefined, pending.paramName);
  }

  /** The implementation that a virtual call of a method runs for a receiver's runtime type. */
  dispatch(method: MethodSymbol, receiver: Value, staticType?: Type, owner?: NamedType): MethodSymbol {
    return this.resolve(method, receiver, staticType, owner).implementation;
  }

  /**
   * What a virtual call of a method runs for a receiver: the implementation, and the type arguments it runs with, those
   * of the constructed type that declares it.
   *
   * @param owner The type whose member the call names, as member lookup found it: for an interface's member, the
   *   constructed interface, whichever derived interface or constrained type parameter the call goes through.
   */
  resolve(method: MethodSymbol, receiver: Value, staticType?: Type, owner?: NamedType): Resolved {
    // A primitive carries no type, which its static type with the frame's type arguments gives instead.
    let type = this.runtimeTypeOf(receiver) ?? staticType;
    // The generic collection interfaces of an array map to the helper; its other members to System.Array.
    if (type?.kind === 'array') {
      type =
        type.rank === 1 && method.owner.kind === 'interface' && method.owner.typeParameters.length > 0
          ? namedType(this.library.typeNamed('System.Linq.Internal.ArrayHelper', 1), [type.element])
          : namedType(this.library.typeNamed('System.Array'));
    }
    if (!type || type.kind !== 'named') return { implementation: method, owner: undefined, environment: new Map() };
    if (type.symbol === method.owner && !method.isAbstract)
      return { implementation: method, owner: type, environment: substitutionOf(type) };
    let byType = this.dispatchCache.get(method);
    if (!byType) {
      byType = new Map();
      this.dispatchCache.set(method, byType);
    }
    // A class may implement one generic interface for several type arguments, which the call's static type picks; a
    // call through a variant construction reaches the one the type implements.
    const called = [owner, staticType].find(
      (candidate): candidate is NamedType =>
        method.owner.kind === 'interface' && candidate?.kind === 'named' && candidate.symbol === method.owner
    );
    const face = called && this.implementedFace(type, called);
    const key = face ? `${typeKey(type)} as ${typeKey(face)}` : typeKey(type);
    let found = byType.get(key);
    if (!found) {
      const implementation = this.findImplementation(type, method, face) ?? method;
      found = { implementation, declaring: this.declaringOf(type, implementation, face ?? called) };
      byType.set(key, found);
    }
    const { implementation, declaring } = found;
    return { implementation, owner: declaring, environment: substitutionOf(declaring ?? type) };
  }

  /**
   * The constructed type that declares an implementation for a type, whose type arguments it runs with. An interface's
   * body that several constructions the type implements could give is taken through the call's own construction, and
   * a library's call that names none is unavailable rather than one taken at random.
   */
  private declaringOf(
    type: NamedType,
    implementation: MethodSymbol,
    called: NamedType | undefined
  ): NamedType | undefined {
    const declaring = declaringType(type, implementation, called, this.isVariantConvertible);
    if (called || implementation.owner.kind !== 'interface') return declaring;
    const constructions = allInterfacesOf(type, () => []).filter((face) => face.symbol === implementation.owner);
    if (constructions.length > 1)
      throw new UnavailableHere(
        `複数の型引数で実装されたインターフェイス '${displayTypeSymbol(implementation.owner)}' のメンバーを、型引数を決めずに呼ぶ処理`
      );
    return declaring;
  }

  /** The type arguments that a method, called without dispatch as a base call is, runs with on a receiver. */
  environmentOf(method: MethodSymbol, receiver: Value): Map<TypeParameterSymbol, Type> {
    const type = this.runtimeTypeOf(receiver);
    if (type?.kind !== 'named') return new Map();
    const declaring = declaringType(type, method, undefined, this.isVariantConvertible);
    return declaring ? substitutionOf(declaring) : new Map();
  }

  /** What a static interface member called through a type argument runs, with the type arguments it runs with. */
  resolveStatic(type: NamedType, method: MethodSymbol, called?: NamedType): Resolved & { owner: NamedType } {
    const implementation = this.staticImplementation(type, method, called);
    const owner = declaringType(type, implementation, called, this.isVariantConvertible) ?? type;
    return { implementation, owner, environment: substitutionOf(owner) };
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private findImplementation(type: NamedType, method: MethodSymbol, face?: NamedType): MethodSymbol | undefined {
    const isInterface = method.owner.kind === 'interface';
    if (isInterface) {
      const explicit = this.findExplicitImplementation(type, method, face);
      if (explicit) return explicit;
    }
    // Without the call's interface type, the interface's own suits a non-generic interface, whose overloads (such as
    // indexers) then map by their parameter types.
    const exact = isInterface
      ? this.findExactImplementation(type, method, face ?? method.owner.declaredType)
      : undefined;
    if (exact) return exact;
    // An explicit implementation (`R I.M()`) implements only its own interface's member, which the search above found.
    // An interface's members map to those of the most derived class that lists the interface, searching up from it
    // (C# spec §19.6.5), so a `new` member of a class below does not implement it; virtual ones then dispatch.
    const start = isInterface ? (this.declaringClass(type, method.owner) ?? type) : type;
    for (let current: NamedType | undefined = start; current; current = baseTypeOf(current)) {
      const holder = current;
      const implementsMethod = (candidate: MethodSymbol): boolean =>
        candidate.name === method.name &&
        (isInterface
          ? !candidate.explicitInterface && this.implementsImplicitly(candidate, holder, method, face ?? type)
          : this.overrides(candidate, method));
      const found =
        current.symbol.methods.find((candidate) => !candidate.isStatic && implementsMethod(candidate)) ??
        current.symbol.properties
          .flatMap((property) => [property.getter, property.setter])
          .find((accessor): accessor is MethodSymbol => accessor !== undefined && implementsMethod(accessor));
      if (found) {
        if (!isInterface || current === type || !(found.isVirtual || found.isOverride || found.isAbstract))
          return found;
        return this.findImplementation(type, found) ?? found;
      }
    }
    return undefined;
  }

  /**
   * The explicit implementation (`void I.M()`) of an interface method in a type's chain, which maps before any public
   * method does (C# spec §19.6.5), or else the default body that an interface the type implements gives it.
   */
  private findExplicitImplementation(
    type: NamedType,
    method: MethodSymbol,
    face?: NamedType
  ): MethodSymbol | undefined {
    const isFor = (candidate: MethodSymbol, holder: NamedType): boolean =>
      candidate.explicitInterface?.symbol === method.owner &&
      candidate.name === method.name &&
      candidate.isStatic === method.isStatic &&
      takesParametersOf(
        candidate,
        substitutionOf(holder),
        method,
        substitute(candidate.explicitInterface, substitutionOf(holder)) as NamedType
      );
    // With the interface type a call goes through, an explicit implementation must be for those type arguments, as
    // `IConv<string>.Go` does not implement `IConv<int>.Go`.
    const isForFace = (candidate: MethodSymbol, owner: NamedType): boolean =>
      !face || sameType(substitute(candidate.explicitInterface as NamedType, substitutionOf(owner)), face);
    // The interface maps class by class from the most derived one that lists it (C# spec §19.6.5), so a class that
    // re-implements it with a public member takes that member before a base class's explicit one.
    const start = method.owner.kind === 'interface' ? (this.declaringClass(type, method.owner) ?? type) : type;
    for (let current: NamedType | undefined = start; current; current = baseTypeOf(current)) {
      const owner = current;
      const accessors = current.symbol.properties.flatMap((property) => [property.getter, property.setter]);
      const members = [...current.symbol.methods, ...accessors].filter(
        (candidate): candidate is MethodSymbol => candidate !== undefined
      );
      const found = members.find((candidate) => isFor(candidate, owner) && isForFace(candidate, owner));
      if (found) return found;
      const implicit = members.some(
        (candidate) =>
          !candidate.explicitInterface &&
          candidate.name === method.name &&
          candidate.isStatic === method.isStatic &&
          candidate.access === 'public' &&
          this.implementsImplicitly(candidate, owner, method, face ?? type)
      );
      if (implicit) return undefined;
    }
    // An interface below the method's may override its body with an explicit one, as `void I.M() { }` in `J : I`; one
    // of an interface deriving from another's is the more specific.
    const bodies: MethodSymbol[] = [];
    for (const holder of allInterfacesOf(type, () => [])) {
      const accessors = holder.symbol.properties.flatMap((property) => [property.getter, property.setter]);
      const found = [...holder.symbol.methods, ...accessors].find(
        (candidate): candidate is MethodSymbol =>
          candidate !== undefined && isFor(candidate, holder) && isForFace(candidate, holder) && !candidate.isAbstract
      );
      if (found) bodies.push(found);
    }
    return bodies.find((body) => !bodies.some((other) => isMoreSpecificBody(other, body)));
  }

  /** The static method of a type argument that implements an interface's static abstract or virtual method. */
  staticImplementation(type: NamedType, method: MethodSymbol, called?: NamedType): MethodSymbol {
    // The call's constructed interface picks the instantiation, as `IConv<string>` for `T = string` where a type
    // implements several.
    const face =
      called?.symbol === method.owner
        ? this.implementedFace(type, called)
        : allInterfacesOf(type, () => []).find((candidate) => candidate.symbol === method.owner);
    const explicit = this.findExplicitImplementation(type, method, face);
    if (explicit) return explicit;
    for (let current: NamedType | undefined = type; current; current = baseTypeOf(current)) {
      const holder = current;
      const accessors = current.symbol.properties.flatMap((property) => [property.getter, property.setter]);
      const found = [...current.symbol.methods, ...accessors].find(
        (candidate): candidate is MethodSymbol =>
          candidate !== undefined &&
          candidate.isStatic &&
          candidate.name === method.name &&
          candidate.access === 'public' &&
          (face
            ? takesParametersOf(candidate, substitutionOf(holder), method, face)
            : candidate.parameters.length === method.parameters.length)
      );
      if (found) return found;
    }
    return method;
  }
  /**
   * The construction of a called interface that a type implements: the called one, or else the first that converts to
   * it by variance, as `S<string>` serves a call through `S<object>` for `S<out T>`.
   */
  private implementedFace(type: NamedType, called: NamedType): NamedType {
    const implemented = allInterfacesOf(type, () => []).filter((face) => this.isVariantConvertible(face, called));
    return implemented.find((candidate) => sameType(candidate, called)) ?? implemented[0] ?? called;
  }

  /** The method whose parameter types are those of an interface method for the interface's type arguments. */
  private findExactImplementation(type: NamedType, method: MethodSymbol, face: NamedType): MethodSymbol | undefined {
    const start = this.declaringClass(type, method.owner) ?? type;
    for (let current: NamedType | undefined = start; current; current = baseTypeOf(current)) {
      const substitution = substitutionOf(current);
      const accessors = current.symbol.properties.flatMap((property) => [property.getter, property.setter]);
      const found = [...current.symbol.methods, ...accessors].find(
        (candidate): candidate is MethodSymbol =>
          candidate !== undefined &&
          candidate.name === method.name &&
          !candidate.isStatic &&
          !candidate.explicitInterface &&
          takesParametersOf(candidate, substitution, method, face)
      );
      // A virtual member found above the receiver's class, as a base's method beside a covariant override, runs as the
      // receiver's class overrides it.
      if (found && current !== type && (found.isVirtual || found.isOverride || found.isAbstract))
        return this.findImplementation(type, found) ?? found;
      if (found) return found;
    }
    return undefined;
  }

  /** The most derived class of a type's chain whose own base list includes an interface, directly or inherited. */
  private declaringClass(type: NamedType, face: TypeSymbol): NamedType | undefined {
    const listsInterface = (symbol: TypeSymbol): boolean =>
      symbol === face || symbol.interfaces.some((parent) => listsInterface(parent.symbol));
    for (let current: NamedType | undefined = type; current; current = baseTypeOf(current)) {
      if (current.symbol.interfaces.some((parent) => listsInterface(parent.symbol))) return current;
    }
    return undefined;
  }

  private overrides(candidate: MethodSymbol, method: MethodSymbol): boolean {
    for (let current: MethodSymbol | undefined = candidate; current; current = current.overridden)
      if (current === method) return true;
    return false;
  }

  /**
   * Whether a public member of a type in a class chain implements an interface's member: by its parameter types, for the
   * interface's type arguments (those of the call's construction, or else of each construction the receiver's type
   * implements), so that an overload of another type, a base class's, or `object`'s does not; a library type that
   * implements the interface itself maps by name and arity, as its declared signatures may only stand for .NET's.
   */
  private implementsImplicitly(
    candidate: MethodSymbol,
    holder: NamedType,
    method: MethodSymbol,
    faceOrType: NamedType
  ): boolean {
    const isLibraryImplementation =
      candidate.owner.isLibrary &&
      allInterfacesOf(candidate.owner.declaredType, () => []).some((each) => each.symbol === method.owner);
    if (isLibraryImplementation) return this.implementsByName(candidate, method);
    if (candidate.access !== 'public') return false;
    const faces =
      faceOrType.symbol === method.owner
        ? [faceOrType]
        : allInterfacesOf(faceOrType, () => []).filter((each) => each.symbol === method.owner);
    return (faces.length > 0 ? faces : [method.owner.declaredType]).some((each) =>
      takesParametersOf(candidate, substitutionOf(holder), method, each)
    );
  }

  /** Whether a library type's member stands for an interface's by its parameter count and kinds of parameter types. */
  private implementsByName(candidate: MethodSymbol, method: MethodSymbol): boolean {
    if (candidate.parameters.length !== method.parameters.length) return false;
    if (candidate.access !== 'public' && !candidate.owner.isLibrary) return false;
    return candidate.parameters.every((parameter, index) => {
      const other = method.parameters[index].type;
      return (
        parameter.type.kind === other.kind || parameter.type.kind === 'typeParameter' || other.kind === 'typeParameter'
      );
    });
  }

  /** The runtime type of a value, which boxes and objects carry. */
  runtimeTypeOf(value: Value): Type | undefined {
    if (
      value instanceof CsObject ||
      value instanceof CsStruct ||
      value instanceof CsBox ||
      value instanceof CsArray ||
      value instanceof CsDelegate
    )
      return value.type;
    if (isString(value)) return namedType(this.library.specials.get('string') as TypeSymbol);
    return undefined;
  }

  /**
   * Whether the turtles the program no longer reaches can be told apart: not once a suspendable body or a task exists,
   * whose pending work keeps values .NET's state machines and thread pool hold.
   */
  canCollectTurtles(): boolean {
    return !this.evaluator.program.declaresSuspendingBodies && !this.scheduler.hasMadeTask;
  }

  /** Removes the turtles that no frame or static field can reach any more, where they can be told apart. */
  collectGarbage(): void {
    if (!this.world.hasTurtles || !this.canCollectTurtles()) return;
    const reached = new Set<TurtleState>();
    const seen = new Set<object>();
    const pending: unknown[] = [];
    for (const frame of this.frames) pending.push(...frameValues(frame));
    for (const storage of this.statics.values()) pending.push(...storage.values);
    // Every entry the traversal visits is charged, primitives and repeated references included, so that a program
    // cannot repeat collections over a large array for free.
    let scanned = 0;
    while (pending.length > 0) {
      const value = pending.pop();
      if (++scanned % 64 === 0) this.spend();
      if (!(value instanceof Object) || seen.has(value)) continue;
      seen.add(value);
      if (value instanceof CsObject && value.turtle?.isAlive) reached.add(value.turtle);
      for (const reference of referencesOf(value)) pending.push(reference);
    }
    this.world.retain((turtle) => reached.has(turtle));
  }

  /** Synthesized record and anonymous type members, which compare and print the object's fields. */
  recordMember(call: NativeCall, name: string, receiver: Value, args: (Value | VariableReference)[]): Value {
    return this.evaluator.recordMember(call, name, receiver, args as Value[]);
  }

  anonymousConstruct(receiver: Value, args: (Value | VariableReference)[]): Value {
    const object = receiver as CsObject;
    for (const [index, arg] of args.entries()) {
      this.chargeStore(object.fields[index], arg as Value);
      object.fields[index] = arg as Value;
    }
    return undefined;
  }

  /** The turtle a Turtle object controls. */
  turtleOf(value: Value): TurtleState {
    if (!(value instanceof CsObject) || !value.turtle)
      throw new PendingException(
        'System.NullReferenceException',
        'Object reference not set to an instance of an object.'
      );
    return value.turtle;
  }
}

/** The host's stack ran out, or the program recursed past the call depth limit. */
export class StackOverflow extends Error {}

export type { FieldSymbol };

/** The values that a value holds, which the garbage collector reaches through it. */
function referencesOf(value: object): unknown[] {
  if (value instanceof Cell) return [value.value === UNASSIGNED ? undefined : value.value];
  if (value instanceof CsObject || value instanceof CsStruct) return [...value.fields, ...nativeReferencesOf(value)];
  if (value instanceof CsBox) return [value.value];
  if (value instanceof CsArray) return value.values;
  if (value instanceof CsDelegate) {
    return value.entries.flatMap((entry) =>
      entry.lambda ? [entry.target, entry.lambda.thisValue, ...entry.lambda.cells.values()] : [entry.target]
    );
  }
  if ('get' in value && typeof (value as VariableReference).get === 'function')
    return [(value as VariableReference).get()];
  return [];
}

function nativeReferencesOf(value: CsObject | CsStruct): Iterable<unknown> {
  const native = value.native as NativeState | undefined;
  return native && typeof native.references === 'function' ? native.references() : [];
}

/** The values a frame keeps: its receiver, locals, temporaries, operands, and captured variables. */
function frameValues(frame: Frame): unknown[] {
  return [frame.thisValue, ...frame.slots, ...frame.temporaries, ...frame.operands, ...frame.captured.values()];
}

/** The struct fields made per operation charged, so a run makes at most this many times its operations of them. */
const STRUCT_FIELDS_PER_OPERATION = 16;

/** Whether one interface's default body overrides another's, as an interface deriving from the other's gives it. */
function isMoreSpecificBody(derived: MethodSymbol, base: MethodSymbol): boolean {
  return (
    derived.owner !== base.owner &&
    allInterfacesOf(derived.owner.declaredType, () => []).some((other) => other.symbol === base.owner)
  );
}

/**
 * Whether a method has the signature of an interface's method, for the interface's type arguments, as C# matches an
 * implementation: the same parameter types (`dynamic` as `object`), each passed the same way, and the same return type,
 * with the two methods' own type parameters taken as one by position.
 */
function takesParametersOf(
  candidate: MethodSymbol,
  substitution: Substitution,
  method: MethodSymbol,
  face: NamedType
): boolean {
  if (
    candidate.parameters.length !== method.parameters.length ||
    candidate.typeParameters.length !== method.typeParameters.length
  )
    return false;
  const own = new Map<TypeParameterSymbol, Type>(substitution);
  for (const [index, parameter] of candidate.typeParameters.entries())
    own.set(parameter, method.typeParameters[index].type);
  const faceSubstitution = substitutionOf(face);
  const same = (a: Type, b: Type): boolean => sameUpToDynamic(substitute(a, own), substitute(b, faceSubstitution));
  return (
    candidate.parameters.every(
      (parameter, index) =>
        parameter.refKind === method.parameters[index].refKind && same(parameter.type, method.parameters[index].type)
    ) && same(candidate.returnType, method.returnType)
  );
}
