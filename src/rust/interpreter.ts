// code-gauge-allow-file fileNcss -- The runtime entry points share one interpreter.
import { ExecutionLimitError, LIMITS } from '../interpreter/limits';
import type { Span } from './ast';
import type { Checker } from './checker';
import { type CallSupport, type ClosureCapture, type CompiledFn, Compiler } from './compiler';
import { derefAll, stripRefs } from './compilerCommon';
import type { WriteChunk } from './debugText';
import { dropInTurn, Dropper, releaseIterator } from './drops';
import { Formatter, type Spec, UnsupportedFormat } from './fmt';
import { normalize } from './infer';
import { compileError, type Module, type Program } from './items';
import { innerUserIterator } from './iterTypes';
import { type NativeContext, NATIVES } from './natives';
import { toIterator } from './natives/iterators';
import { receiverIter, withDebugLock } from './natives/threads';
import { cloneValue, compareValues, type OrderMethod, setUserImpls, valuesEqual } from './ops';
import {
  ControlSignal,
  dropEach,
  FmtFailure,
  Frame,
  type FunctionInfo,
  isProgramPanic,
  MOVED,
  OutOfMemory,
  type Runtime,
  RustPanic,
  StackOverflow,
  UnsupportedAtRun,
  UnsupportedTypeLayout,
} from './runtime';
import { concreteType, DispatchTypeIds, matchConcrete, typeIdentity, typeKey } from './runtimeTypes';
import { canHoldGuard, liveCaptureRoots, nativeArgumentTypes } from './turtleTypes';
import {
  type AdtDef,
  childTypes,
  type ConstDef,
  type FnDef,
  type ImplDef,
  mapChildren,
  type OpaqueType,
  ref,
  resolve,
  shallow,
  substitute,
  substituteTraitRef,
  type TraitDef,
  type Type,
  type TypeParam,
} from './types';
import { decodeUtf8, utf8Reader } from './utf8';
import {
  AccessorPlace,
  CellPlace,
  DONE,
  DynValue,
  EnumValue,
  FnValue,
  FormatterValue,
  guardStaticStorage,
  isPlace,
  IterValue,
  type Place,
  type RangeValue,
  SharedBox,
  StringValue,
  StructValue,
  textOf,
  TurtleValue,
  unboxed,
  UNIT_VALUE,
  UnmodeledAddress,
  type Value,
} from './values';

type FrameEnd = (frame: Frame, result: Value | undefined) => void;

interface TypeReveal {
  active: Set<OpaqueType>;
  depth: number;
}

interface Dispatch {
  fn: FnDef;
  /** The impl's type parameters bound by matching its self type, or undefined for a trait's own method. */
  implArgs: Type[] | undefined;
}

/** Where a library call that a loop or an adapter makes, not the program, reports a panic it has no place for. */
const NO_SPAN: Span = { row: 0, col: 1 };

export class Interpreter implements CallSupport {
  runtime!: Runtime;
  readonly formatter: Formatter;
  readonly compiler: Compiler;
  readonly restoreOperations: () => void;
  private readonly dispatchTypes = new DispatchTypeIds(() => this.runtime.spend());
  private readonly dispatchCache = new Map<string, Dispatch | undefined>();
  private readonly constValues = new Map<ConstDef, Map<string, Value>>();
  private readonly constFns = new Map<ConstDef, CompiledFn>();
  readonly dropper: Dropper;

  constructor(
    readonly program: Program,
    readonly checker: Checker,
    tracing: boolean,
    private readonly beforeConstant?: (def: ConstDef) => void
  ) {
    this.dropper = new Dropper(
      program,
      (fn, typeArgs, args) => {
        const frame = this.runtime.frames.at(-1) as Frame;
        return this.callFn(fn, typeArgs, args, undefined, { row: 0, col: 1 }, frame);
      },
      () => this.runtime,
      (type) => this.revealType(type)
    );
    this.compiler = new Compiler(program, checker, this, tracing);
    this.formatter = new Formatter({
      userFmt: (trait, type, value, spec, write) => this.userFmt(trait, type, value, spec, write),
      fieldTypes: (def, args, variant) => fieldTypes(def, args, variant),
      concrete: (type) => this.revealType(type),
      allocateString: (length, written) => this.runtime.allocateString(length, written),
      withActiveBorrows: (values, use) => this.runtime.withActiveBorrows(values, use),
      withDebugLock: (cell, mutable, render) => withDebugLock(this.runtime, cell, mutable, render),
    });
    this.restoreOperations = setUserImpls({
      allocate: (count) => this.runtime.allocate(count),
      spend: (count) => this.runtime.spend(count),
      copyScalarStorage: (source, copy) => this.runtime.copyScalarStorage(source, copy),
      dropPartialClone: (items, typeAt, reverse, error) => {
        this.runtime.noteLeaving(error);
        dropEach(
          items.keys(),
          (offset) => {
            const index = reverse ? items.length - 1 - offset : offset;
            const type = typeAt(index);
            if (type === 'iterator') this.dropper.dropRest(items[index] as IterValue);
            else this.dropper.drop(items[index], type);
          },
          this.runtime.frames.at(-1)
        );
      },
      withRoots: (values, use) => this.runtime.withRoots(values, use),
      isEq: (type) => this.checker.solver.implements(type, { trait: this.program.traitDef('Eq'), args: [] }) === 'yes',
      eq: (method, type, a, b, rhs) => {
        const found = this.userTraitMethod('PartialEq', type, method, rhs);
        if (!found) return;
        return this.callDispatched(found, type, [a, b]) as boolean;
      },
      order: (method, type, a, b, rhs) => this.userOrder(method, type, a, b, rhs),
      cmp: (type, a, b, partial, rhs) => this.userCompare(type, a, b, partial, rhs),
      clone: (type, value) => {
        const found = this.userTraitMethod('Clone', type, 'clone');
        if (!found) return;
        return { value: this.callDispatched(found, type, [value]) };
      },
      fieldTypes,
    });
  }

  private userOrder(method: OrderMethod, type: Type, a: Value, b: Value, rhs: Type): boolean | undefined {
    const found = this.userTraitMethod('PartialOrd', type, method, rhs);
    return found ? (this.callDispatched(found, type, [a, b]) as boolean) : undefined;
  }

  private userCompare(
    type: Type,
    a: Value,
    b: Value,
    partial: boolean,
    rhs?: Type
  ): { order: number | undefined } | undefined {
    const compare = partial
      ? this.userTraitMethod('PartialOrd', type, 'partial_cmp', rhs)
      : this.userTraitMethod('Ord', type, 'cmp');
    if (!compare) return;
    const result = this.callDispatched(compare, type, [a, b]) as EnumValue;
    if (!partial) return { order: result.variant - 1 };
    return { order: result.variant === 0 ? undefined : (result.fields[0] as EnumValue).variant - 1 };
  }

  callFn(def: FnDef, typeArgs: Type[], args: Value[], callRow: number | undefined, span: Span, frame: Frame): Value {
    if (def.trait && def.trait.methods.get(def.name) === def) {
      return this.callTraitMethod(def, typeArgs, args, callRow, span, frame);
    }
    if (def.ast?.body) {
      const trait = def.impl?.trait?.trait.builtin;
      const caller = trait === 'Index' || trait === 'IndexMut' ? (frame.trackedCaller ?? span) : undefined;
      return this.callUser(def, typeArgs, args, callRow, caller);
    }
    return this.callNative(def, typeArgs, args, span, frame);
  }

  private callTraitMethod(
    def: FnDef,
    typeArgs: Type[],
    args: Value[],
    callRow: number | undefined,
    span: Span,
    frame: Frame
  ): Value {
    let self = this.revealType(typeArgs[0]);
    let receiverArgs = args;
    if (self.kind === 'dyn' && def.selfMode) {
      // `self: Pin<&mut Self>` lends the value mutably as `&mut self` does.
      const unwrapped = unwrapDyn(args[0], def.selfMode === 'mutRef' || def.selfWrapper === 'Pin');
      self = unwrapped.type;
      receiverArgs = [unwrapped.receiver, ...args.slice(1)];
    }
    const concrete = [self, ...typeArgs.slice(1)];
    const resolved = this.resolveFunctionInstance(def, concrete);
    if (resolved.fn !== def) return this.callFn(resolved.fn, resolved.typeArgs, receiverArgs, callRow, span, frame);
    if (def.ast?.body) return this.callUser(def, concrete, receiverArgs, callRow);
    return this.callNative(def, concrete, receiverArgs, span, frame);
  }

  private dispatch(
    trait: TraitDef,
    receiver: Type,
    name: string,
    suppliedArgs: Type[] = [],
    revealing?: TypeReveal
  ): Dispatch | undefined {
    const self = this.revealType(receiver, revealing);
    const traitArgs = suppliedArgs.map((type) => this.revealType(type, revealing));
    const argKey = traitArgs.map((type) => this.dispatchTypes.id(type)).join(',');
    const key = `${typeIdentity(trait)}|${this.dispatchTypes.id(self)}|${name}|${argKey}`;
    if (this.dispatchCache.has(key)) return this.dispatchCache.get(key);
    let result: Dispatch | undefined;
    for (const impl of this.program.impls) {
      if (impl.trait?.trait !== trait) continue;
      const subst = new Map<TypeParam, Type>();
      const params = new Set(impl.params);
      if (!matchConcrete(impl.selfType, self, params, subst)) continue;
      if (!traitArgs.every((arg, index) => matchConcrete(impl.trait!.args[index], arg, params, subst))) continue;
      if (!this.satisfiesImplBounds(subst)) continue;
      const fn = impl.methods.get(name);
      if (fn) result = { fn, implArgs: impl.params.map((param) => subst.get(param) as Type) };
      break;
    }
    this.dispatchCache.set(key, result);
    return result;
  }

  private satisfiesImplBounds(subst: Map<TypeParam, Type>): boolean {
    const { solver, unifier } = this.checker;
    const snapshot = unifier.snapshot();
    try {
      return [...subst].every(([param, type]) =>
        param.bounds.every((bound) => solver.implements(type, substituteTraitRef(bound, subst)) === 'yes')
      );
    } finally {
      unifier.rollback(snapshot);
    }
  }

  /** A program's own impl method of a standard trait for a type, for the type-directed operations. */
  private userTraitMethod(traitName: string, type: Type, method: string, traitArg?: Type): Dispatch | undefined {
    const trait = this.program.builtinTraits.get(traitName);
    if (!trait) return undefined;
    const t = normalize(shallow(type));
    const candidate = this.dispatch(trait, t, method, traitArg ? [traitArg] : []);
    return candidate && !(candidate.fn.module as Module).isStd ? candidate : undefined;
  }

  private callDispatched(dispatch: Dispatch, self: Type, args: Value[]): Value {
    const frame = this.runtime.frames.at(-1) as Frame;
    const typeArgs = dispatch.implArgs ?? [self];
    return this.callFn(dispatch.fn, typeArgs, args, undefined, { row: 0, col: 0 }, frame);
  }

  private callUser(
    def: FnDef,
    typeArgs: Type[],
    args: Value[],
    callRow: number | undefined,
    trackedCaller?: Span
  ): Value {
    const compiled = this.compiler.compileFn(def);
    const typeMap = new Map<TypeParam, Type>();
    for (const [index, param] of def.params.entries()) {
      const arg = typeArgs[index];
      if (arg) typeMap.set(param, arg);
    }
    return this.invoke(compiled, typeMap, args, callRow, [], { trackedCaller });
  }

  invoke(
    compiled: CompiledFn,
    typeArgs: ReadonlyMap<TypeParam, Type>,
    args: Value[],
    callRow: number | undefined,
    captures: Place[],
    options?: { onEnd?: FrameEnd; trackedCaller?: Span }
  ): Value {
    const { runtime } = this;
    runtime.dropper ??= this.dropper;
    try {
      const frame = new Frame(runtime, compiled.info, callRow, typeArgs, captures);
      frame.trackedCaller = options?.trackedCaller;
      runtime.pushFrame(frame);
      return runFrame(frame, compiled, args, options?.onEnd);
    } catch (error) {
      runtime.noteLeaving(error);
      throw error;
    }
  }

  private callNative(def: FnDef, typeArgs: Type[], args: Value[], span: Span, frame: Frame): Value {
    const key = def.nativeKey ?? `${def.name}`;
    const native = NATIVES[key];
    if (!native) throw new UnsupportedAtRun(`${key} は、この採点環境では使えません。`, span);
    const context: NativeContext = { interp: this, runtime: this.runtime, frame, span, typeArgs };
    const before = receiverText(args[0]);
    const invoke = (): Value =>
      this.runtime.withRoots(args, () => {
        if (!this.runtime.world.hasTurtles) return native(args, context);
        const types = nativeArgumentTypes(def, typeArgs);
        const borrowers = args.filter((arg, index) => this.runtime.borrowCandidate(arg, types[index]));
        return this.runtime.withActiveBorrows(borrowers, () => native(args, context));
      });
    const result = callWithCleanup(context, def, args, invoke);
    // Library functions build `String`s through these two ways out: a result, and a receiver they write to.
    if ((typeof result === 'string' || result instanceof StringValue) && shallow(def.ret).kind !== 'ref') {
      this.runtime.allocateString(textOf(result).length);
    }
    if (before !== undefined) {
      const after = receiverText(args[0]) ?? '';
      if (after.length > before.length) this.runtime.allocateString(after.length, after.length - before.length);
    }
    return result;
  }

  callValue(callee: Value, args: Value[], callRow: number | undefined): Value {
    let fn = callee;
    while (isPlace(fn) || fn instanceof SharedBox || fn instanceof DynValue) {
      this.runtime.spend();
      fn = isPlace(fn) ? fn.get() : fn.value;
    }
    return (fn as FnValue).call(args, callRow);
  }

  makeClosure(compiled: CompiledFn, frame: Frame, captures: ClosureCapture[]): FnValue {
    const { typeArgs } = frame;
    const places = captures.map(({ place }) => place);
    const roots = liveCaptureRoots(places, compiled.info.captures, typeArgs);
    const fn = new FnValue(
      (args, callRow) => this.invoke(compiled, typeArgs, args, callRow, places),
      '{closure}',
      roots
    );
    fn.dropCaptures = () =>
      this.runtime.withRoots(roots, () => dropEach(captures, (capture) => dropCapture(this.dropper, capture), frame));
    fn.duplicate = (copy) =>
      this.makeClosure(
        compiled,
        frame,
        captures.map((capture) => capture.duplicate?.(copy) ?? capture)
      ) as FnValue;
    return fn;
  }

  private constContext: { span: Span; staticInitializer: boolean } | undefined;

  staticPlace(def: ConstDef, frame: Frame): Place {
    let place = this.runtime.statics.get(def);
    if (!place) {
      const storage = new CellPlace(this.constValue(def, frame, []));
      const checkWrite = (): void => {
        if (this.constContext)
          compileError(this.constContext.span, '定数の評価中に static 変数を変更できません（E0080）。');
      };
      place = new AccessorPlace(
        () => {
          if (this.constContext && def.ast.isMutable && !this.constContext.staticInitializer) {
            compileError(
              this.constContext.span,
              '定数の評価中に可変の static 変数の値にはアクセスできません（E0080）。'
            );
          }
          return guardStaticStorage(storage.get(), checkWrite);
        },
        (value) => storage.set(value),
        storage,
        checkWrite
      );
      this.runtime.statics.set(def, place);
      if (canHoldGuard(def.type)) this.runtime.staticGuardHolders.push(storage);
    }
    return place;
  }

  toIter(value: Value, from: Type, span: Span = NO_SPAN): Value {
    const type = this.revealType(from);
    const user = this.programIterator(value, type);
    if (user) return user;
    const receiver = stripRefs(type);
    if (receiver.kind === 'adt' && receiver.def.builtin === 'Receiver') {
      const frame = this.runtime.frames.at(-1) as Frame;
      const ctx = { interp: this, runtime: this.runtime, frame, span, typeArgs: [] };
      const iter = receiverIter(ctx, value, true);
      iter.borrowedRoots.push(value);
      if (normalize(shallow(type)).kind !== 'ref') iter.releases = [() => this.dropper.drop(value, receiver)];
      return iter;
    }
    return toIterator(value, type, { interp: this, runtime: this.runtime, span, dropper: this.dropper });
  }

  /**
   * The program's own iterator that `value` is or holds (in `Box`es, `&mut`s and trait objects), iterated as that
   * iterator; a `&mut` type lends it, so its state stays where it is.
   */
  programIterator(value: Value, type: Type): IterValue | undefined {
    // A `Box` holds its value as it is, so a boxed iterator of the program's is iterated as that iterator.
    const user = value instanceof IterValue ? undefined : innerUserIterator(type);
    if (user) return this.userIterator(value, user.borrowed ? ref(user.iterator, true) : user.iterator);
    return this.boxedUserIterator(value, type);
  }

  /**
   * A trait object (`Box<dyn Iterator>`, `&mut dyn Iterator`, one boxed in another) holding the program's own iterator,
   * iterated as that iterator; a lent one (`&mut`) writes each step back into the trait objects that hold it.
   */
  private boxedUserIterator(value: Value, type: Type): IterValue | undefined {
    const holder = dynHolder(value);
    let dynamic = derefAll(holder);
    if (!(dynamic instanceof DynValue)) return undefined;
    let place = normalize(shallow(type)).kind === 'ref' ? (holder as Place) : undefined;
    for (;;) {
      const current: DynValue = dynamic;
      const contents = place && dynContents(place, current);
      // A payload of an `impl Iterator` type is the program's iterator its function returns.
      const user = innerUserIterator(this.revealType(current.type));
      if (user?.borrowed) return this.userIterator(current.value, ref(user.iterator, true));
      if (user) {
        return contents
          ? this.userIterator(contents, ref(user.iterator, true))
          : this.userIterator(derefAll(current.value), user.iterator);
      }
      const inner = derefAll(current.value);
      if (!(inner instanceof DynValue)) return undefined;
      // A payload that borrows the next trait object (`Box::new(&mut inner)`) lends it, wherever it is held.
      const borrowed = dynHolder(current.value);
      place = isPlace(borrowed) ? borrowed : contents;
      dynamic = inner;
    }
  }

  private userIterator(value: Value, type: Type): IterValue {
    const t = normalize(shallow(type));
    const self = t.kind === 'ref' ? t.target : t;
    // A `&mut` receiver of an adapter (`(&mut c).take(2)`) arrives as the place it refers to, typed as the iterator,
    // and one that the call borrows again (`(&mut c).nth(2)`) as a place holding that place.
    const borrowed = t.kind === 'ref' || isPlace(value);
    let place = borrowed && isPlace(value) ? value : new CellPlace(value);
    while (isPlace(place.get())) place = place.get() as Place;
    const next = this.program.traitDef('Iterator').methods.get('next') as FnDef;
    const frame = this.runtime.frames.at(-1) as Frame;
    const iter = new IterValue(
      () => {
        const result = this.callFn(next, [self], [place], undefined, { row: 0, col: 1 }, frame) as EnumValue;
        return result.variant === 1 ? result.fields[0] : DONE;
      },
      undefined,
      undefined,
      [place]
    );
    // An iterator taken by value is the loop's, which drops it when the loop ends however it ends.
    if (!borrowed) {
      // `cycle` and an adapter's `clone` copy the iterator through its own `Clone` impl.
      iter.fork = () => this.userIterator(cloneValue(self, place.get()), self);
      iter.releases = [
        () => {
          const owned = place.get();
          place.set(MOVED);
          this.dropper.drop(owned, self);
        },
      ];
    }
    return iter;
  }

  constValue(def: ConstDef, frame: Frame, types: Type[]): Value {
    if (def.trait) {
      const implemented = this.traitConstImpl(def, types);
      if (implemented) return this.constValue(implemented.def, frame, implemented.typeArgs);
    }
    this.beforeConstant?.(def);
    const key = JSON.stringify(types.map(typeKey));
    let instances = this.constValues.get(def);
    if (!instances) {
      instances = new Map();
      this.constValues.set(def, instances);
    }
    if (instances.has(key)) return instances.get(key);
    const value = this.inConstContext(def.ast.span, () => this.evaluateConst(def, frame, types), def.ast.isStatic);
    if (typeof value !== 'object' || def.ast.isStatic) instances.set(key, value);
    return value;
  }

  inConstContext(span: Span, run: () => Value, staticInitializer = false): Value {
    const previous = this.constContext;
    this.constContext = { span, staticInitializer };
    try {
      return run();
    } finally {
      this.constContext = previous;
    }
  }

  evaluateCheckedConstant(def: ConstDef, typeArgs: Type[]): Value {
    const frame = new Frame(
      this.runtime,
      { name: '{const}', slotCount: 0, locals: [], captures: [], isAtomic: true },
      undefined,
      new Map()
    );
    try {
      return this.constValue(def, frame, typeArgs);
    } catch (error) {
      if (error instanceof RustPanic)
        compileError(error.span, `定数 ${def.name} の計算中にエラーが起きました。 ${error.message}`);
      if (error instanceof OutOfMemory || error instanceof StackOverflow) {
        compileError(def.ast.span, `定数 ${def.name} の計算に必要なメモリの上限を超えました。`);
      }
      throw error;
    }
  }

  revealType(type: Type, revealing?: TypeReveal): Type {
    revealing ??= { active: new Set(), depth: 0 };
    if (revealing.depth >= LIMITS.maxCallDepth) throw new ExecutionLimitError('operations');
    this.runtime.spend();
    const frame = this.runtime.frames.at(-1);
    const current = normalize(shallow(frame ? concreteType(type, frame.typeArgs) : type));
    const next = { active: revealing.active, depth: revealing.depth + 1 };
    if (current.kind !== 'opaque') return mapChildren(current, (child) => this.revealType(child, next));
    const { opaque } = current;
    if (next.active.has(opaque)) return current;
    next.active.add(opaque);
    try {
      const projected = this.resolveOpaqueImplementation(opaque, next);
      if (projected) return this.revealType(projected, next);
      const { hidden } = opaque;
      return hidden ? this.revealType(resolve(hidden, true), next) : current;
    } finally {
      next.active.delete(opaque);
    }
  }

  resolveOpaqueImplementation(opaque: OpaqueType, revealing?: TypeReveal): Type | undefined {
    const { method, args, id } = opaque;
    if (!method?.trait || method.trait.methods.get(method.name) !== method) return;
    const active = revealing ?? { active: new Set([opaque]), depth: 1 };
    const { fn, typeArgs } = this.resolveFunctionInstance(method, args, active);
    if (fn === method) return;
    const bindings = new Map(fn.params.map((param, index) => [param, typeArgs[index]]));
    return opaqueProjection(method.ret, concreteType(fn.ret, bindings), id);
  }

  resolveFunctionInstance(fn: FnDef, typeArgs: Type[], revealing?: TypeReveal): { fn: FnDef; typeArgs: Type[] } {
    const trait = fn.trait;
    if (!trait || trait.methods.get(fn.name) !== fn) return { fn, typeArgs };
    const self = this.revealType(typeArgs[0], revealing);
    if (self.kind === 'dyn') return { fn, typeArgs };
    const dispatched = this.dispatch(trait, self, fn.name, typeArgs.slice(1, 1 + trait.params.length), revealing);
    if (!dispatched?.implArgs) return { fn, typeArgs };
    return { fn: dispatched.fn, typeArgs: [...dispatched.implArgs, ...typeArgs.slice(fn.parentParamCount)] };
  }

  /** The constant an impl gives for a trait's constant on the concrete `Self` that `types` starts with. */
  private traitConstImpl(def: ConstDef, types: Type[]): { def: ConstDef; typeArgs: Type[] } | undefined {
    const self = this.revealType(types[0]);
    const traitArgs = types.slice(1).map((type) => this.revealType(type));
    for (const impl of this.program.impls) {
      if (impl.trait?.trait !== def.trait) continue;
      const subst = new Map<TypeParam, Type>();
      const params = new Set(impl.params);
      if (!matchConcrete(impl.selfType, self, params, subst)) continue;
      if (!traitArgs.every((arg, index) => matchConcrete(impl.trait!.args[index], arg, params, subst))) continue;
      if (!this.satisfiesImplBounds(subst)) continue;
      const constant = impl.consts.get(def.name);
      return constant && { def: constant, typeArgs: impl.params.map((param) => subst.get(param) as Type) };
    }
    return undefined;
  }

  private evaluateConst(def: ConstDef, frame: Frame, types: Type[]): Value {
    const native = NATIVES[`const:${def.name}`];
    let value: Value;
    if (!def.ast.value) {
      value = native
        ? native([], {
            interp: this,
            runtime: this.runtime,
            frame,
            span: { row: 0, col: 0 },
            typeArgs: [def.type],
          })
        : undefined;
    } else {
      let compiled = this.constFns.get(def);
      if (!compiled) {
        const context = this.checker.fnContexts.get(def);
        if (!context) throw new Error(`No checked initializer for ${def.name}`);
        compiled = this.compiler.compileConst(def.ast.value, context);
        this.constFns.set(def, compiled);
      }
      const params = def.impl?.params ?? (def.trait ? [def.trait.self, ...def.trait.params] : []);
      const typeArgs = new Map(params.map((param, index) => [param, types[index]]));
      value = this.invoke(compiled, typeArgs, [], undefined, []);
    }
    return value;
  }

  builtinConst(name: string): Value {
    const native = NATIVES[`const:${name}`];
    return native
      ? native([], {
          interp: this,
          runtime: this.runtime,
          frame: undefined as never,
          span: { row: 0, col: 0 },
          typeArgs: [],
        })
      : undefined;
  }

  convertError(value: Value, from: Type, to: Type, frame: Frame): Value {
    const target = normalize(shallow(to));
    if (target.kind === 'adt' && target.def.builtin === 'Box') {
      const inner = normalize(shallow(target.args[0]));
      if (inner.kind === 'dyn') {
        const source = normalize(shallow(from));
        if (source.kind === 'ref' || (source.kind === 'adt' && source.def.builtin === 'String')) {
          return new DynValue(this.program.builtinType('String'), textOf(value));
        }
        return new DynValue(from, value);
      }
    }
    return this.convertFrom(value, from, to, frame);
  }

  convertFrom(value: Value, from: Type, to: Type, frame: Frame): Value {
    const dispatch = this.dispatch(this.program.traitDef('From'), normalize(shallow(to)), 'from', [from]);
    const span = { row: 0, col: 0 };
    if (dispatch) return this.callFn(dispatch.fn, dispatch.implArgs ?? [], [value], undefined, span, frame);
    return NATIVES['From::from']([value], {
      interp: this,
      runtime: this.runtime,
      frame,
      span,
      typeArgs: [to, from],
    });
  }

  strSlice(text: string, range: RangeValue | undefined, span: Span): string {
    const writtenEnd = range?.inclusive ? (range.end as bigint) : undefined;
    return strSliceBytes(text, range?.sliceStart(), range?.sliceEnd(), span, writtenEnd);
  }

  turtleNew(args: Value[], span: Span, frame: Frame): Value {
    const [x, y, color] = args;
    const created = this.runtime.world.create(
      x === undefined ? 0 : Number(x as bigint),
      y === undefined ? 0 : Number(y as bigint),
      color as string | undefined
    );
    if ('error' in created) throw new RustPanic(created.error, span);
    void frame;
    return new TurtleValue(created);
  }

  private userFmt(
    trait: 'Display' | 'Debug',
    type: Type,
    value: Value,
    spec: Spec,
    write?: WriteChunk
  ): string | undefined {
    const t = normalize(shallow(type));
    if (t.kind !== 'adt') return undefined;
    const module = t.def.module as Module | undefined;
    if (!module || module.isStd) return undefined;
    const traitDef = this.program.builtinTraits.get(trait);
    if (!traitDef) return undefined;
    const dispatch = this.dispatch(traitDef, t, 'fmt');
    if (!dispatch) return undefined;
    const formatter = new FormatterValue(spec, write);
    const frame = this.runtime.frames.at(-1) as Frame;
    const result = this.callFn(
      dispatch.fn,
      dispatch.implArgs ?? [t],
      [value, new CellPlace(formatter)],
      undefined,
      { row: 0, col: 0 },
      frame
    ) as EnumValue;
    if (result.variant !== 0) throw new FmtFailure(formatter.text);
    return formatter.text;
  }
}

function opaqueProjection(declaration: Type, implementation: Type, id: number): Type | undefined {
  const expected = shallow(declaration);
  if (expected.kind === 'opaque') return expected.opaque.id === id ? implementation : undefined;
  const types = childTypes(shallow(implementation));
  for (const [index, child] of childTypes(expected).entries()) {
    if (!types[index]) continue;
    const projected = opaqueProjection(child, types[index], id);
    if (projected) return projected;
  }
  return undefined;
}

export function fieldTypes(def: AdtDef, args: Type[], variant: number): Type[] {
  const fields = def.variants[variant]?.fields ?? [];
  if (def.params.length === 0) return fields.map((field) => field.type);
  const subst = new Map(def.params.map((param, index) => [param, args[index]]));
  return fields.map((field) => substitute(field.type, subst));
}

function unwrapDyn(receiver: Value, mutable: boolean): { type: Type; receiver: Value } {
  if (receiver instanceof DynValue) {
    // A reference as the trait object's value (`&mut s` in a `Box<dyn Trait>`) is what the method's `self` points to.
    if (shallow(receiver.type).kind === 'ref') {
      return { type: receiver.type, receiver: mutable ? new CellPlace(receiver.value) : receiver.value };
    }
    return { type: receiver.type, receiver: mutable ? receiver.value : derefAll(receiver.value) };
  }
  if (isPlace(receiver)) {
    const inner = receiver.get();
    if (inner instanceof DynValue) {
      if (!mutable || isPlace(inner.value)) return unwrapDyn(inner, mutable);
      return {
        type: inner.type,
        receiver: new AccessorPlace(
          () => (receiver.get() as DynValue).value,
          (value) => receiver.set(new DynValue(inner.type, value)),
          receiver
        ),
      };
    }
    return unwrapDyn(inner, mutable);
  }
  throw new Error('A trait object call without a trait object');
}

/** `&s[start..end]` of a string by byte offsets, panicking as Rust does out of bounds or inside a character. */
export function strSliceBytes(
  text: string,
  start: number | bigint | undefined,
  end: number | bigint | undefined,
  span: Span,
  writtenEnd?: bigint
): string {
  // Repeated slices of one long string (a lexer's tokens) read its kept encoding instead of encoding it each time.
  const bytes = utf8Reader.of(text);
  const from = start ?? 0;
  const to = end ?? bytes.length;
  if (from > bytes.length) {
    throw new RustPanic(`start byte index ${from} is out of bounds for string of length ${bytes.length}`, span);
  }
  if (to > bytes.length) {
    throw new RustPanic(
      `end byte index ${writtenEnd ?? to} is out of bounds for string of length ${bytes.length}`,
      span
    );
  }
  if (from > to) throw new RustPanic(`byte range starts at ${from} but ends at ${to}`, span);
  for (const [index, which] of [
    [Number(from), 'start'],
    [Number(to), 'end'],
  ] as const) {
    if (index < bytes.length && (bytes[index] & 0xc0) === 0x80) {
      let charStart = index;
      while (charStart > 0 && (bytes[charStart] & 0xc0) === 0x80) charStart--;
      let charEnd = charStart + 1;
      while (charEnd < bytes.length && (bytes[charEnd] & 0xc0) === 0x80) charEnd++;
      const char = decodeUtf8(bytes.subarray(charStart, charEnd));
      throw new RustPanic(
        `${which} byte index ${index} is not a char boundary; it is inside '${char}' (bytes ${charStart}..${charEnd} of string)`,
        span
      );
    }
  }
  return decodeUtf8(bytes.subarray(Number(from), Number(to)));
}

export { cloneValue, compareValues, valuesEqual, StructValue, EnumValue, UNIT_VALUE };
export type { FunctionInfo, ImplDef };

/** The text of a `String` or a `fmt::Formatter` a method is called on, which it may write to. */
function receiverText(receiver: Value | undefined): string | undefined {
  let value = receiver;
  while (isPlace(value)) value = value.get();
  if (typeof value === 'string' || value instanceof StringValue) return isPlace(receiver) ? textOf(value) : undefined;
  return value instanceof FormatterValue ? value.text : undefined;
}

/** The place, through places, that holds a trait object, or `value` itself when none does. */
function dynHolder(value: Value): Value {
  let holder = value;
  while (isPlace(holder) && !(holder.get() instanceof DynValue)) holder = holder.get();
  return holder;
}

/** The payload of the trait object `outer` holds, written back as a new trait object of the same type. */
function dynContents(outer: Place, current: DynValue): Place {
  return new AccessorPlace(
    () => (outer.get() as DynValue).value,
    (next) => outer.set(new DynValue(current.type, next))
  );
}

function callWithCleanup(ctx: NativeContext, def: FnDef, args: Value[], call: () => Value): Value {
  const receiver = ownedIteratorReceiver(def, args[0]);
  let result: Value;
  try {
    result = call();
  } catch (error) {
    const located = locatedUnsupported(error, ctx.span);
    if (located !== error) throw located;
    if (isProgramPanic(error)) {
      ctx.runtime.noteLeaving(error);
      dropNativeArguments(ctx, def, args, receiver);
    }
    throw error;
  }
  if (!receiver && !ctx.discardedArgs && !args.some((arg) => releaseOf(arg))) return result;
  try {
    const transferred = returnsIterator(def);
    ctx.runtime.withRoots([result], () =>
      dropNativeArguments(ctx, def, args, transferred ? undefined : receiver, result)
    );
  } catch (error) {
    if (isProgramPanic(error)) {
      const bindings = new Map(def.params.map((param, index) => [param, ctx.typeArgs[index]]));
      ctx.runtime.withRoots([result], () => ctx.interp.dropper.drop(result, substitute(def.ret, bindings)));
    }
    throw error;
  }
  return result;
}

/** A native's refusal of what the interpreter does not model, reported at the call. */
function locatedUnsupported(error: unknown, span: Span): unknown {
  if (error instanceof UnmodeledAddress || error instanceof UnsupportedTypeLayout) {
    return new UnsupportedAtRun(error.message, span);
  }
  return error instanceof UnsupportedFormat && !error.located ? new UnsupportedFormat(error.what, span) : error;
}

function dropNativeArguments(
  ctx: NativeContext,
  def: FnDef,
  args: Value[],
  receiver: IterValue | undefined,
  result?: Value
): void {
  dropInTurn(ctx.frame, [
    () => {
      if (receiver) ctx.interp.dropper.dropRest(receiver);
    },
    () => releaseConsumed(ctx, def, args, result),
    () => dropDiscarded(ctx, def, args),
  ]);
}

function dropDiscarded(ctx: NativeContext, def: FnDef, args: Value[]): void {
  const indices = ctx.discardedArgs;
  if (!indices) return;
  const types = nativeArgumentTypes(def, ctx.typeArgs);
  ctx.runtime.withRoots(args, () =>
    dropEach(indices, (index) => ctx.interp.dropper.drop(args[index], types[index]), ctx.frame)
  );
}

function ownedIteratorReceiver(def: FnDef, receiver: Value): IterValue | undefined {
  if (!(receiver instanceof IterValue) || def.selfMode !== 'value' || !def.impl) return;
  const self = shallow(def.impl.selfType);
  return self.kind === 'adt' && self.def.builtin === 'Iter' ? receiver : undefined;
}

/**
 * What a library function takes by value and does not keep goes when it returns: a closure's captured values
 * (`Option::map(move |x| ..)`), and what an iterator it consumes holds (`collect`); an iterator adaptor that keeps them
 * (`map`) lets them go when it goes.
 */
function releaseConsumed(ctx: NativeContext, def: FnDef, args: Value[], result: Value | undefined): void {
  if (KEEPS_CLOSURE.has(def.nativeKey ?? '') || !args.some((arg) => releaseOf(arg))) return;
  const types = nativeArgumentTypes(def, ctx.typeArgs);
  dropEach(
    args.entries(),
    ([index, arg]) => {
      const release = releaseOf(arg);
      const type = types[index] as Type | undefined;
      // A method's receiver is taken by value only for `self`.
      const borrowed = (index === 0 && def.selfMode !== undefined && def.selfMode !== 'value') || !type;
      if (!release || arg === result || borrowed || normalize(shallow(type)).kind === 'ref') return;
      if (
        ctx.discardedArgs?.includes(index) ||
        (result instanceof IterValue && def.nativeKey === 'IterImpl<_, _>::scan' && index > 0)
      )
        return;
      if (result instanceof IterValue && returnsIterator(def)) (result.releases ??= []).push(release);
      else if (!keepsParam(def, index)) release();
    },
    ctx.frame
  );
}

/** Whether a native is declared to return an iterator, which holds what its arguments hold, rather than a `T`. */
function returnsIterator(def: FnDef): boolean {
  const ret = shallow(def.ret);
  return ret.kind === 'adt' && ret.def.builtin === 'Iter';
}

/** These natives take ownership of their argument and handle its destructor even when the argument is a closure. */
const KEEPS_CLOSURE = new Set([
  'Pin<_>::set',
  'std::thread::spawn',
  'std::thread::scope',
  'Scope::spawn',
  'std::iter::once',
  'std::iter::repeat',
  'std::iter::repeat_n',
]);

function releaseOf(value: Value): (() => void) | undefined {
  const callable = unboxed(value);
  if (callable instanceof FnValue && callable.dropCaptures) return callable.dropCaptures;
  if (value instanceof IterValue && value.releases) return () => releaseIterator(value);
  return undefined;
}

/**
 * Whether a function can keep its argument: in its result, in what another argument lends it mutably (`Vec::push`,
 * `mem::replace`), or in a receiver it borrows at all (`Cell::set`, `Sender::send`), as their types name the argument's
 * type parameter.
 */
function keepsParam(def: FnDef, index: number): boolean {
  const params = def.selfMode ? [def.impl?.selfType, ...def.paramTypes] : def.paramTypes;
  const param = params[index] && shallow(params[index]);
  if (param?.kind !== 'param') return false;
  if (mentions(def.ret, param.param)) return true;
  return params.some((other, position) => {
    if (position === index || !other) return false;
    const t = shallow(other);
    const lent = position === 0 && def.selfMode ? def.selfMode !== 'value' : t.kind === 'ref' && t.mutable;
    return lent && mentions(t, param.param);
  });
}

function mentions(type: Type, param: TypeParam): boolean {
  const t = shallow(type);
  if (t.kind === 'param') return t.param === param;
  return childTypes(t).some((child) => mentions(child, param));
}

function dropCapture(dropper: Dropper, { place, owned, ownedFields }: ClosureCapture): void {
  if (owned) {
    const value = place.get();
    place.set(MOVED);
    dropper.drop(value, owned);
  } else if (ownedFields) {
    dropEach(ownedFields, ({ path, type }) => {
      let container = place.get();
      for (const index of path.slice(0, -1)) container = fieldsOf(container)[index];
      const items = fieldsOf(container);
      const field = path.at(-1)!;
      const value = items[field];
      items[field] = MOVED;
      dropper.drop(value, type);
    });
  }
}

function fieldsOf(value: Value): Value[] {
  return value instanceof StructValue ? value.fields : (value as Value[]);
}

function runFrame(frame: Frame, compiled: CompiledFn, args: Value[], onEnd?: FrameEnd): Value {
  const { runtime } = frame;
  const guards = runtime.liveGuards.length;
  let result: Value | undefined;
  try {
    runtime.withRoots(args, () => compiled.bind(frame, args));
    result = compiled.body(frame);
  } catch (error) {
    // A panic leaving the body from its tail (`v.get(10).unwrap()`) unwinds as one from a statement does, which the
    // guards released below see (a `MutexGuard` poisons its lock).
    runtime.noteLeaving(error);
    if (!(error instanceof ControlSignal) || error.kind !== 'return') throw error;
    result = error.value;
  } finally {
    try {
      // `onEnd` sees the variables as the body left them. Then the temporaries of the body's tail or `return` value
      // go first (edition 2024), then the body's variables, then the parameters; `process::exit` drops nothing.
      runtime.withOutgoingRoot(result, () => {
        onEnd?.(frame, result);
        dropInTurn(frame, [
          () => runtime.releaseGuards(frame, guards, result),
          () => {
            if (!runtime.exiting && runtime.dropper) dropFrameLocals(runtime.dropper, frame, compiled);
          },
        ]);
      });
    } finally {
      runtime.popFrame();
      if (compiled.info.isAtomic) runtime.steps.completeAtomicCall();
    }
  }
  return result;
}

/**
 * Drops a returning frame's variables: the body's, the last declared first, then the parameters, the last declared
 * first, a pattern parameter's leftover after the variables it binds.
 */
function dropFrameLocals(dropper: Dropper, frame: Frame, compiled: CompiledFn): void {
  const paramSlots = compiled.paramSlots ?? [];
  const localSlots = frameLocalOrder(compiled);
  dropInTurn(frame, [
    () => dropper.dropSlots(frame, localSlots),
    ...paramSlots
      .map((slots, index) => [() => dropper.dropSlots(frame, slots), () => frame.paramLeftovers.get(index)?.()])
      .toReversed()
      .flat(),
  ]);
}

/** The order a function's non-parameter slots go in when it returns, which depends only on the compiled function. */
const LOCAL_ORDERS = new WeakMap<CompiledFn, readonly number[]>();

function frameLocalOrder(compiled: CompiledFn): readonly number[] {
  const cached = LOCAL_ORDERS.get(compiled);
  if (cached) return cached;
  const bodySlots = compiled.bodySlots ?? [];
  const excluded = new Set([...bodySlots, ...(compiled.paramSlots ?? []).flat()]);
  const others = compiled.info.locals.map((local) => local.slot).filter((slot) => !excluded.has(slot));
  const order = [...others.toSorted((a, b) => a - b), ...bodySlots];
  LOCAL_ORDERS.set(compiled, order);
  return order;
}
