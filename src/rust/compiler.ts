// code-gauge-allow-file fileNcss -- Keeps the compilation that shares a function's context and step state together.
import type { Annotations, Coercion, FnContext, LocalVar, PathRes } from './annotations';
import type { Block, Expr, Pattern, Span, Stmt } from './ast';
import { patternBindingParts, patternBindings } from './astWalk';
import type { Checker } from './checker';
import { overloadedPlaceProjection } from './checkerPlaces';
import { compileCall, compileMethodCall } from './compilerCalls';
import {
  construct,
  copyForType,
  derefAll,
  dropEvaluated,
  evaluateValues,
  isPlaceExpr,
  isRefType,
  LocalPlace,
} from './compilerCommon';
import { compileFor, compileIf, compileLoop, compileMatch, compileWhile } from './compilerControl';
import { compileMacro } from './compilerMacros';
import { compileBinary, compileCompoundAssign, compileUnary } from './compilerOperators';
import { compileConstant, compileMatcher, compilePatternInput, type Matcher, takesWhole } from './compilerPatterns';
import { compileField, compileIndex, compilePlace, readPlace, userDerefCall } from './compilerPlaces';
import { dropsBorrowedTemporary, holdTemporary } from './compilerTemporaries';
import { dropInTurn, type Dropper } from './drops';
import type { Formatter } from './fmt';
import { normalize } from './infer';
import type { Program } from './items';
import { type CaptureMode, captureStoragePlaces } from './loanCaptures';
import { derefOnce } from './methods';
import { castValue, copyRepresentation, needsCopy } from './ops';
import { isRawPointer } from './pointerCoercions';
import { ControlSignal, type Frame, type FunctionInfo, MOVED, RustPanic, UNASSIGNED } from './runtime';
import { concreteType, runtimeType } from './runtimeTypes';
import { markExtendedTemporaries } from './temporaryScopes';
import { trackCollectionStorage } from './turtleTypes';
import {
  constArgValue,
  type ConstDef,
  type FnDef,
  isUnit,
  type OpaqueType,
  resolve,
  shallow,
  substitute,
  type Type,
  type TypeParam,
} from './types';
import {
  AccessorPlace,
  type CellBox,
  CellPlace,
  DynValue,
  EnumValue,
  FnValue,
  FutureValue,
  isPlace,
  type Place,
  RangeValue,
  RawPtr,
  type SharedBox,
  StructValue,
  textOf,
  UNIT_VALUE,
  type Value,
  valueBeforeWrite,
} from './values';

export { sliceRange } from './compilerPlaces';

/** `borrowed`: the value is lent (a method's autoref receiver), so what it belongs to drops it, not its reader. */
export type Eval = ((frame: Frame) => Value) & { valueType?: Type; borrowed?: boolean };
export type PlaceEval = (frame: Frame) => Place;

export interface CompiledFn {
  info: FunctionInfo;
  bind: (frame: Frame, args: Value[]) => void;
  body: Eval;
  /** The slots the body's own variables are in, in the order declared, which go the last declared first. */
  bodySlots?: readonly number[];
  /** The slots each parameter binds, in the order declared; the parameters go after the body, the last one first. */
  paramSlots?: readonly (readonly number[])[];
}

type CaptureCopy = (value: Value, type: Type) => Value;

export interface ClosureCapture {
  place: Place;
  duplicate?: (copy: CaptureCopy) => ClosureCapture;
  /** For a variable the closure owns, its type, by which the closure drops it when it goes. */
  owned?: Type;
  ownedFields?: { path: number[]; type: Type }[];
}

interface FieldCapture {
  path: number[];
  mode: CaptureMode;
}

export interface CallSupport {
  callFn(def: FnDef, typeArgs: Type[], args: Value[], callRow: number | undefined, span: Span, frame: Frame): Value;
  callValue(callee: Value, args: Value[], callRow: number | undefined): Value;
  makeClosure(compiled: CompiledFn, frame: Frame, captures: ClosureCapture[]): FnValue;
  toIter(value: Value, from: Type, span?: Span): Value;
  /** A type with its `impl Trait`s replaced by the types they stand for. */
  revealType(type: Type): Type;
  constValue(def: ConstDef, frame: Frame, typeArgs: Type[]): Value;
  builtinConst(name: string): Value;
  formatter: Formatter;
  resolveOpaqueImplementation(opaque: OpaqueType): Type | undefined;
  convertError(value: Value, from: Type, to: Type, frame: Frame): Value;
  strSlice(text: string, range: RangeValue | undefined, span: Span): string;
  dropper: Dropper;
  staticPlace(def: ConstDef, frame: Frame): Place;
}

type ExprOf<K extends Expr['kind']> = Extract<Expr, { kind: K }>;
type Reader<K extends Expr['kind']> = (c: Compiler, expr: ExprOf<K>, asStatement: boolean) => Eval;

const READERS: { [K in Expr['kind']]: Reader<K> } = {
  int: readInt,
  float: readFloat,
  bool: readLiteral,
  char: readLiteral,
  str: readLiteral,
  path: (c, expr) => c.path(expr),
  unary: compileUnary,
  binary: compileBinary,
  assign: (c, expr) => c.assign(expr),
  compoundAssign: compileCompoundAssign,
  ref: readRef,
  cast: readCast,
  call: compileCall,
  methodCall: compileMethodCall,
  field: compileField,
  index: compileIndex,
  range: readRange,
  tuple: readTuple,
  array: readArray,
  arrayRepeat: readArrayRepeat,
  struct: (c, expr) => c.struct(expr),
  block: (c, expr, asStatement) => c.compileBlock(expr, asStatement),
  if: compileIf,
  match: compileMatch,
  loop: compileLoop,
  while: compileWhile,
  for: compileFor,
  break: readJump,
  continue: readJump,
  return: readReturn,
  closure: (c, expr) => c.closure(expr),
  try: (c, expr) => c.tryExpr(expr),
  macro: (c, expr) => compileMacro(c, expr, expr.macro),
};

export class Compiler {
  readonly annotations: Annotations;
  private readonly compiled = new Map<FnContext, CompiledFn>();
  private fn!: FnContext;
  /** Whether the body being compiled records steps (tracing, and not an atomic function's body). */
  private recordsSteps = false;
  /** The operands of `&` whose temporaries a `let` extends, with the slot of the variable they live as long as. */
  private readonly extendedOperands = new WeakMap<Expr, number>();
  private readonly temporaryHolders = new WeakMap<Stmt, number>();

  constructor(
    readonly program: Program,
    readonly checker: Checker,
    readonly support: CallSupport,
    readonly tracing: boolean
  ) {
    this.annotations = checker.annotations;
  }

  compileFn(def: FnDef): CompiledFn {
    const context = this.checker.fnContexts.get(def);
    if (!context) throw new Error(`No checked body for ${def.name}`);
    const existing = this.compiled.get(context);
    if (existing) return existing;
    const item = def.ast!;
    const info: FunctionInfo = {
      name: def.name,
      slotCount: 0,
      locals: [],
      captures: [],
      isAtomic: context.isAtomic,
    };
    const compiled: CompiledFn = { info, bind: () => {}, body: () => {} };
    this.compiled.set(context, compiled);
    this.withFn(context, () => {
      const params: { local: LocalVar | undefined; pattern: Pattern | undefined }[] = [];
      if (item.selfParam) params.push({ local: context.locals.find((local) => local.isSelf), pattern: undefined });
      for (const param of item.params) params.push({ local: undefined, pattern: param.pattern });
      const binders = params.map(({ local, pattern }, index) => this.paramBinder(local, pattern, index));
      compiled.bind = (frame, args) => {
        for (const [index, binder] of binders.entries()) binder(frame, args[index]);
      };
      compiled.paramSlots = params.map(({ local, pattern }) => (local ? [local.slot] : this.patternSlots(pattern!)));
      const body = item.body!;
      compiled.body = this.compileBlock(body, isUnit(resolve(def.ret, true)), false);
      compiled.bodySlots = this.declaredSlots(body);
      this.fillInfo(info, context);
    }, [
      ...(def.wherePredicates ?? []),
      ...(def.extraBounds ?? []).map(({ param, bound }) => ({ type: { kind: 'param' as const, param }, bound })),
    ]);
    return compiled;
  }

  compileConst(expr: Expr, context: FnContext): CompiledFn {
    const info: FunctionInfo = { name: 'const', slotCount: 0, locals: [], captures: [], isAtomic: true };
    const compiled: CompiledFn = { info, bind: () => {}, body: () => {} };
    this.withFn(context, () => {
      const saved = this.recordsSteps;
      this.recordsSteps = false;
      compiled.body = this.value(expr);
      this.recordsSteps = saved;
      this.fillInfo(info, context);
    });
    return compiled;
  }

  private fillInfo(info: FunctionInfo, context: FnContext): void {
    info.slotCount = context.slotCount;
    info.locals = context.locals.map((local) => ({
      name: local.name,
      slot: local.slot,
      type: runtimeTypeStatic(local.type),
      isSelf: local.isSelf,
    }));
    info.captures = context.captures.map((local) => ({ name: local.name, type: runtimeTypeStatic(local.type) }));
  }

  private withFn<T>(context: FnContext, run: () => T, assumptions = this.checker.solver.assumptions): T {
    const savedFn = this.fn;
    const savedSteps = this.recordsSteps;
    this.fn = context;
    this.recordsSteps = this.tracing && !context.isAtomic;
    try {
      return this.checker.solver.withAssumptions(assumptions, run);
    } finally {
      this.fn = savedFn;
      this.recordsSteps = savedSteps;
    }
  }

  stepRow(span: Span): number | undefined {
    return this.recordsSteps ? span.row : undefined;
  }

  private withStep(span: Span, run: Eval, onlyCalls: boolean): Eval {
    const row = this.stepRow(span);
    if (row === undefined) return run;
    return (frame) => {
      const { steps } = frame.runtime;
      const mark = steps.statementMark();
      const value = run(frame);
      steps.completeStatement(row, onlyCalls, mark);
      return value;
    };
  }

  compileBlock(block: Block, tailAsStatement = false, clearsLocals = true): Eval {
    const stmts = block.stmts.map((stmt) => this.compileStmt(stmt));
    // A tail whose value is not used is a statement, whose temporaries go at its end, as at each loop iteration's. Its
    // value goes with the statement the block is, after the block's variables.
    const tail =
      block.tail && (tailAsStatement ? this.releasingTemporaries(this.statement(block.tail)) : this.value(block.tail));
    const declared = this.declaredSlots(block);
    const count = stmts.length;
    const run: Eval = (frame) => {
      for (let index = 0; index < count; index++) stmts[index](frame);
      return tail ? tail(frame) : UNIT_VALUE;
    };
    const evaluate = clearsLocals && (tail || declared.length > 0) ? scoped(run, declared) : run;
    return evaluate;
  }

  /** The slots of a block's variables, and of the temporaries a `let` that binds none extends, in order. */
  private declaredSlots(block: Block): number[] {
    return block.stmts.flatMap((stmt) => {
      if (stmt.kind !== 'let') return [];
      const holder = this.temporaryHolders.get(stmt);
      return holder === undefined ? this.patternSlots(stmt.pattern) : [holder];
    });
  }

  statement(expr: Expr, span = expr.span): Eval {
    const value = this.value(expr, true);
    if ((isBlockLike(expr) && !(expr.kind === 'block' && expr.isAssignment)) || isDiverging(expr)) return value;
    return this.withStep(span, value, onlyCalls(expr, this.annotations));
  }

  private compileStmt(stmt: Stmt): Eval {
    switch (stmt.kind) {
      case 'let': {
        return this.compileLet(stmt);
      }
      case 'expr': {
        const value = stmt.hidden ? this.value(stmt.expr, true) : this.statement(stmt.expr, stmt.span);
        return this.expressionStatement(value, stmt.expr);
      }
      case 'empty': {
        return () => UNIT_VALUE;
      }
    }
  }

  /** Runs an expression as a statement: its value and its temporaries go at its end, also when it breaks out. */
  private expressionStatement(value: Eval, expr: Expr): Eval {
    const dropped = this.droppedType(expr.ty);
    const run = this.releasingTemporaries(value, (frame, result) => {
      if (dropped) frame.runtime.dropper?.drop(result, dropped(frame));
    });
    return (frame) => {
      frame.runtime.spend();
      run(frame);
      return UNIT_VALUE;
    };
  }

  /**
   * Runs an expression whose temporaries go at its end, also when it breaks out, and gives its value; `before` takes
   * the value before the temporaries go, as the value is the last of them.
   */
  releasingTemporaries(value: Eval, before?: (frame: Frame, result: Value) => void): Eval {
    if (!before) return scoped(value);
    return scoped((frame) => {
      const result = value(frame);
      before(frame, result);
      return result;
    });
  }

  // code-gauge-allow functionCognitiveComplexity -- One case per kind of let statement (plain, destructuring, let-else).
  // code-gauge-allow functionNcss -- One case per kind of let statement (plain, destructuring, let-else).
  private compileLet(stmt: Extract<Stmt, { kind: 'let' }>): Eval {
    if (stmt.init) this.extendTemporaries(stmt);
    if (!stmt.init) {
      const locals = patternBindings(stmt.pattern, this.annotations);
      return (frame) => {
        for (const local of locals) frame.locals[local.slot] = MOVED;
        return UNIT_VALUE;
      };
    }
    // Destructuring a place moves the parts its bindings take; the place keeps the rest. `let ref x = place` borrows it.
    const destructures = stmt.pattern.kind !== 'binding' || stmt.pattern.byRef !== undefined;
    if (destructures && isPlaceExpr(stmt.init, this.annotations)) return this.destructure(stmt);
    if (stmt.else) {
      const init = this.value(stmt.init);
      const bindRest = this.compileTemporaryBinder(stmt.pattern, stmt.init);
      const elseBlock = this.compileBlock(stmt.else, true);
      const run: Eval = (frame) => {
        frame.runtime.spend();
        const mark = frame.runtime.liveGuards.length;
        const matched = bindRest(frame, init(frame));
        // The initializer's temporaries go at the statement's end, or before `else`.
        frame.runtime.releaseGuards(frame, mark);
        if (!matched) elseBlock(frame);
        return UNIT_VALUE;
      };
      return this.withStep(stmt.span, run, isObjectCreation(stmt.init, this.annotations));
    }
    if (stmt.hidden) {
      const bind =
        stmt.pattern.kind === 'binding'
          ? this.compileBinder(stmt.pattern)
          : this.compileTemporaryBinder(stmt.pattern, stmt.init);
      const init = this.value(stmt.init);
      return (frame) => {
        bind(frame, init(frame));
        return UNIT_VALUE;
      };
    }
    // A `ref` binding borrows a temporary, which the temporary binder keeps until the variable goes.
    const local =
      stmt.pattern.kind === 'binding' && !stmt.pattern.sub && stmt.pattern.byRef === undefined
        ? this.annotations.bindings.get(stmt.pattern)
        : undefined;
    const bind = local ? this.compileBinder(stmt.pattern) : this.compileTemporaryBinder(stmt.pattern, stmt.init);
    const init = this.bindingValue(stmt.init, local?.slot);
    const run: Eval = (frame) => {
      frame.runtime.spend();
      const mark = frame.runtime.liveGuards.length;
      bind(frame, init(frame));
      frame.runtime.releaseGuards(frame, mark);
      return UNIT_VALUE;
    };
    return this.withStep(stmt.span, run, isObjectCreation(stmt.init, this.annotations));
  }

  /**
   * Keeps the temporaries a `let` extends (`let r = &make();`) until its variables go, after all of them; for a `let`
   * that binds none (`let _ = &make();`), until its block ends, in a slot of their own.
   */
  private extendTemporaries(stmt: Extract<Stmt, { kind: 'let' }>): void {
    const operands: Expr[] = [];
    markExtendedTemporaries(stmt.init!, this.annotations, (operand) => operands.push(operand));
    if (operands.length === 0) return;
    let slot = patternBindings(stmt.pattern, this.annotations).at(0)?.slot;
    if (slot === undefined) {
      slot = this.fn.slotCount++;
      this.temporaryHolders.set(stmt, slot);
    }
    for (const operand of operands) this.extendedOperands.set(operand, slot);
  }

  /**
   * Binds a parameter. What a pattern parameter (`_`, `(a, _)`, `P { p, .. }`) does not bind goes with the parameter,
   * after the variables it binds.
   */
  private paramBinder(
    local: LocalVar | undefined,
    pattern: Pattern | undefined,
    index: number
  ): (frame: Frame, value: Value) => void {
    if (local) return (frame, value) => void (frame.locals[local.slot] = value);
    const bind = this.compileOwnedBinder(pattern!);
    const type = pattern!.ty && runtimeType(pattern!.ty);
    return (frame, value) => {
      const place = bind(frame, value);
      frame.temporaries.add(place);
      if (type) frame.paramLeftovers.set(index, () => frame.runtime.dropper?.drop(place.get(), type(frame)));
    };
  }

  private bindingValue(expr: Expr, slot: number | undefined): Eval {
    const read = this.value(expr);
    if (slot === undefined || !expr.ty) return read;
    const type = normalize(shallow(expr.ty));
    if (type.kind !== 'ref' || type.mutable) return read;
    if (expr.kind === 'ref' && this.ownedPlace(expr.operand)) {
      return this.directBorrow(expr, expr.operand, slot);
    }
    return this.copiedBorrow(expr, slot, read);
  }

  /** A shared reference that a binding copies, which follows the referent of the variable it copies, if any. */
  private copiedBorrow(expr: Expr, slot: number, read: Eval): Eval {
    const res = expr.kind === 'path' ? this.annotations.paths.get(expr) : undefined;
    const coercedView = this.coercedView(expr);
    const userCoercion = userDerefCoercion(this.annotations.coercions.get(expr));
    return (frame) => {
      const value = read(frame);
      const referent = res?.kind === 'local' ? frame.referents.get(res.local.slot) : undefined;
      if (!referent) frame.referents.delete(slot);
      // The copy keeps following the source's owner, showing what the program's `Deref` gave once.
      else if (userCoercion) frame.referents.set(slot, { ...referent, view: () => value });
      else if (!coercedView) frame.referents.set(slot, referent);
      else {
        // The copy shows the source's view of the referent, coerced again as this binding's type requires.
        const { view } = referent;
        const coerce = coercedView(frame);
        frame.referents.set(slot, { ...referent, view: (item) => coerce(view ? view(item) : item) });
      }
      return value;
    };
  }

  /** How a binding shows the referent it follows; none for a coercion through the program's own `Deref`. */
  private coercedView(expr: Expr): ((frame: Frame) => (value: Value) => Value) | undefined {
    // The program's `Deref` runs once, at the coercion: a view would run it again for every snapshot of the binding.
    return userDerefCoercion(this.annotations.coercions.get(expr)) ? undefined : this.coercer(expr);
  }

  private coercer(expr: Expr): ((frame: Frame) => (value: Value) => Value) | undefined {
    const coercion = this.annotations.coercions.get(expr);
    if (!coercion) return undefined;
    const pending: Value[] = [];
    const coerced = this.coerce(() => pending.pop() as Value, coercion, expr);
    return (frame) => (value) => {
      pending.push(value);
      return coerced(frame);
    };
  }

  /**
   * A shared borrow of an owned place, whose referent the variable in `slot` follows. A coercion (to a trait object,
   * say) applies to the value read from that one evaluation of the place, so an index's expression runs once.
   */
  private directBorrow(expr: Expr, operand: Expr, slot: number): Eval {
    const place = overloadedPlaceProjection(this, operand) ? readPlace(this.read(operand)) : this.place(operand);
    let root = operand;
    while (root.kind === 'field' || root.kind === 'index' || root.kind === 'unary') root = root.operand;
    const res = this.annotations.paths.get(root);
    const rootSlot = res?.kind === 'local' ? res.local.slot : -1;
    const coercedView = this.coercedView(expr);
    // A coercion through the program's `Deref` runs once; the binding shows the value it returned.
    const userCoercion = coercedView
      ? undefined
      : userDerefCoercion(this.annotations.coercions.get(expr)) && this.coercer(expr);
    return (frame) => {
      const target = place(frame);
      if (userCoercion) {
        const result = userCoercion(frame)(target.get());
        frame.referents.set(slot, { place: target, root: rootSlot, view: () => result });
        return result;
      }
      if (!coercedView) {
        frame.referents.set(slot, { place: target, root: rootSlot });
        return target.get();
      }
      const view = coercedView(frame);
      frame.referents.set(slot, { place: target, root: rootSlot, view });
      return view(target.get());
    };
  }

  private destructure(stmt: Extract<Stmt, { kind: 'let' }>): Eval {
    const input = compilePatternInput(this, stmt.init!, [stmt.pattern]);
    const matcher = this.compileMatcher(stmt.pattern);
    const takeAll = takesWhole(this, stmt.init!, stmt.pattern);
    const elseBlock = stmt.else && this.compileBlock(stmt.else, true);
    const run: Eval = (frame) => {
      frame.runtime.spend();
      const mark = frame.runtime.liveGuards.length;
      const { value, place } = input(frame);
      const matched = frame.runtime.withRoots([place], () => matcher(frame, value, () => place));
      if (matched) takeAll?.(frame);
      // The temporaries the place is read through (a `RefCell`'s guard) go at the statement's end, or before `else`.
      frame.runtime.releaseGuards(frame, mark);
      if (!matched) elseBlock?.(frame);
      return UNIT_VALUE;
    };
    // A hidden `let` (a destructuring assignment's) is part of its assignment's step.
    return stmt.hidden ? run : this.withStep(stmt.span, run, false);
  }

  compileBinder(pattern: Pattern): (frame: Frame, value: Value) => void {
    const matcher = this.compileMatcher(pattern);
    return (frame, value) => {
      matcher(frame, value, undefined);
    };
  }

  /**
   * Binds a pattern to a value no variable holds, telling whether it matched. What the bindings leave of the value goes
   * at once, or before `else` when it does not match; with a `ref` binding into it, when the bindings go.
   */
  private compileTemporaryBinder(pattern: Pattern, init: Expr): (frame: Frame, value: Value) => boolean {
    const matcher = this.compileMatcher(pattern);
    const dropped = this.droppedType(init.ty);
    if (!dropped) return (frame, value) => matcher(frame, value, undefined);
    const parts = patternBindingParts(pattern, this.annotations);
    const holder = parts.some((part) => part.throughRef) ? parts[0].local.slot : undefined;
    return (frame, value) => {
      const place = new CellPlace(value);
      const matched = frame.runtime.withRoots([place], () => matcher(frame, value, () => place));
      if (matched && holder !== undefined) holdTemporary(frame, place, dropped(frame), holder);
      else frame.runtime.dropper?.drop(place.get(), dropped(frame));
      return matched;
    };
  }

  compileOwnedBinder(pattern: Pattern): (frame: Frame, value: Value) => Place {
    const matcher = this.compileMatcher(pattern);
    return (frame, value) => {
      const place = new CellPlace(value);
      frame.runtime.withRoots([place], () => matcher(frame, value, () => place));
      return place;
    };
  }

  compileMatcher(pattern: Pattern): Matcher {
    return compileMatcher(this, pattern);
  }

  patternSlots(pattern: Pattern): number[] {
    return patternBindings(pattern, this.annotations).map((local) => local.slot);
  }

  isCopy(type: Type): boolean {
    return this.checker.solver.isCopy(resolve(type, true));
  }

  /** An expression's value where it is moved or copied: a `Copy` aggregate read from a place is copied. */
  value(expr: Expr, asStatement = false): Eval {
    const read = this.read(expr, asStatement);
    const coercion = this.annotations.coercions.get(expr);
    const type = resolve(expr.ty ?? { kind: 'tuple', elems: [] }, true);
    const value = this.adjustedValue(expr, read, type, coercion);
    value.valueType = expr.ty;
    return value;
  }

  private adjustedValue(expr: Expr, read: Eval, type: Type, coercion?: Coercion): Eval {
    if (this.annotations.reborrows.has(expr)) return coercion ? this.coerce(read, coercion, expr) : read;
    if (!coercion) return this.valueFromPlace(expr, read, type);
    const input = coercion.kind !== 'deref' && !isRefType(type) ? this.valueFromPlace(expr, read, type) : read;
    return this.coerce(input, coercion, expr);
  }

  private valueFromPlace(expr: Expr, read: Eval, type: Type): Eval {
    if (!isPlaceExpr(expr, this.annotations)) return read;
    if (this.isCopy(type)) {
      const copy = copyForType(type);
      return copy ? (frame) => copy(read(frame), frame) : read;
    }
    // Moving a whole variable out leaves it without a value, which the trace no longer shows. A `&mut` is not `Copy`,
    // so it moves too (where rustc reborrows it instead, `adjustedValue` has returned before this).
    if (expr.kind === 'path') {
      const res = this.annotations.paths.get(expr);
      const moves = !isRefType(res?.kind === 'local' ? res.local.type : type) || isMutableRef(type);
      if (res?.kind === 'local' && res.local.mode === 'move' && moves) {
        const slot = res.local.slot;
        return (frame) => {
          const value = read(frame);
          frame.locals[slot] = MOVED;
          return value;
        };
      }
    }
    if (this.movesOutOfPlace(expr)) {
      const place = this.place(expr);
      return (frame) => {
        const target = place(frame);
        const value = target.get();
        target.set(MOVED);
        return value;
      };
    }
    return read;
  }

  /**
   * Whether moving the value leaves its place without it: a closure moves out only what it captured by value, which
   * its own storage holds, and a field moves out of a temporary (`make_pair().0`), which then drops only the rest.
   */
  private movesOutOfPlace(expr: Expr): boolean {
    if (expr.kind === 'field' && !isPlaceExpr(fieldRoot(expr), this.annotations)) return true;
    return (expr.kind === 'path' || expr.kind === 'field' || expr.kind === 'unary') && this.ownedPlace(expr);
  }

  ownedPlace(expr: Expr): boolean {
    if (expr.kind === 'path') {
      const res = this.annotations.paths.get(expr);
      const owned = res?.kind === 'local' || res?.kind === 'capture';
      return owned && res.local.mode === 'move' && !isRefType(res.local.type);
    }
    if (expr.kind === 'field') {
      const field = this.annotations.fields.get(expr);
      return field !== undefined && field.derefs.every((step) => step === 'own') && this.ownedPlace(expr.operand);
    }
    if (expr.kind === 'index') {
      const index = this.annotations.indexes.get(expr);
      return !!index && !index.range && index.derefs.every((step) => step === 'own') && this.ownedPlace(expr.operand);
    }
    if (expr.kind !== 'unary' || expr.op !== '*') return false;
    const operand = normalize(shallow(expr.operand.ty!));
    return operand.kind === 'adt' && operand.def.builtin === 'Box' && this.ownedPlace(expr.operand);
  }

  // code-gauge-allow functionCognitiveComplexity -- Reference adjustments preserve mutable places and distinguish borrowed text from owned values.
  private coerce(read: Eval, coercion: Coercion, expr: Expr): Eval {
    switch (coercion.kind) {
      case 'deref': {
        const sourceType = normalize(shallow(expr.ty ?? { kind: 'tuple', elems: [] }));
        const sourceMut = sourceType.kind === 'ref' && sourceType.mutable;
        const { derefs, fromMut, toStr } = coercion;
        const keepsPlace = sourceMut && !fromMut;
        // The program's `Deref` impls run on each value they deref, from the referent of the reference.
        let stepType: Type = sourceType.kind === 'ref' ? sourceType.target : sourceType;
        const calls = derefs.map((step) => {
          const self = stepType;
          stepType = derefOnce(this.program, stepType)?.type ?? stepType;
          // Into a `&mut` (`set(&mut w)`), the program's `DerefMut` gives the place written through.
          return step === 'user' ? userDerefCall(this, self, keepsPlace, expr.span) : undefined;
        });
        return (frame) => {
          let value = read(frame);
          if (fromMut) value = (value as Place).get();
          for (const [index, step] of derefs.entries()) {
            if (step === 'mutRef') value = (value as Place).get();
            else if (step === 'user') value = calls[index]!(frame, keepsPlace ? value : derefAll(value));
          }
          return toStr && !keepsPlace ? textOf(value) : value;
        };
      }
      case 'dyn': {
        return dynCoercion(read, runtimeType(coercion.type), coercion, (type) => this.support.revealType(type));
      }
      case 'intoIter': {
        const from = runtimeType(coercion.from);
        return (frame) => this.support.toIter(read(frame), from(frame));
      }
      case 'rawPtr': {
        return rawPointer(this, expr, read);
      }
    }
  }

  /** An expression's value as it is: a place's value without copying it, as borrows and reads see it. */
  read(expr: Expr, asStatement = false): Eval {
    const read = (READERS[expr.kind] as Reader<Expr['kind']>)(this, expr, asStatement);
    const type = expr.ty;
    const evaluate = type && !isPlaceExpr(expr, this.annotations) ? trackCollectionStorage(read, type) : read;
    evaluate.valueType = expr.ty;
    return evaluate;
  }

  // code-gauge-allow functionNcss -- One case per kind of expression, statement, or pattern.
  path(expr: Extract<Expr, { kind: 'path' }>): Eval {
    const res = this.annotations.paths.get(expr);
    if (!res) throw new Error('Unresolved path');
    switch (res.kind) {
      case 'local': {
        const slot = res.local.slot;
        const name = res.local.name;
        return (frame) => {
          const value = frame.locals[slot];
          if (value === UNASSIGNED) throw new Error(`Uninitialized variable ${name}`);
          return value;
        };
      }
      case 'capture': {
        const index = res.index;
        return (frame) => frame.captures[index].get();
      }
      case 'fn': {
        const { fn } = res;
        const typeArgs = res.typeArgs.map((arg) => runtimeType(arg));
        const span = expr.span;
        return (frame) => {
          const args = typeArgs.map((arg) => arg(frame));
          return new FnValue((values, callRow) => this.support.callFn(fn, args, values, callRow, span, frame), fn.name);
        };
      }
      case 'ctor': {
        const { def, variant } = res;
        const shape = def.variants[variant].shape;
        if (shape === 'unit') {
          if (def.kind === 'enum') return () => new EnumValue(def, variant, []);
          return () => new StructValue(def, []);
        }
        return () => new FnValue((args) => construct(def, variant, args), def.variants[variant].name);
      }
      case 'const': {
        return compileConstant(this, res);
      }
      case 'builtinConst': {
        const value = this.support.builtinConst(res.name);
        return () => value;
      }
      case 'constParam': {
        const { param } = res;
        return (frame) => {
          const value = constArgValue(concreteType({ kind: 'param', param }, frame.typeArgs));
          if (value === undefined) throw new Error(`No value for the const parameter ${param.name}`);
          return value;
        };
      }
      case 'discard': {
        return () => UNIT_VALUE;
      }
    }
  }

  place(expr: Expr, mutable = true): PlaceEval {
    return compilePlace(this, expr, mutable);
  }

  struct(expr: Extract<Expr, { kind: 'struct' }>): Eval {
    const res = this.annotations.paths.get(expr);
    if (res?.kind !== 'ctor') throw new Error('Unresolved struct');
    const { def, variant } = res;
    const fields = def.variants[variant].fields;
    const values = expr.fields.map((field) => ({
      index: fields.findIndex((f) => f.name === field.name),
      read: this.value(field.value),
    }));
    const subst = new Map(def.params.map((param, index) => [param, res.typeArgs[index]]));
    const base = expr.base && this.structBase(expr.base, fields, new Set(values.map((v) => v.index)), subst);
    return (frame) => {
      const result: Value[] = Array.from({ length: fields.length });
      return frame.runtime.withRoots(result, () => {
        let completed = 0;
        try {
          for (const { index, read } of values) {
            result[index] = read(frame);
            completed++;
          }
          base?.(frame, result);
        } catch (error) {
          dropEvaluated(frame, error, { values: result }, values.slice(0, completed));
          throw error;
        }
        frame.runtime.allocate(fields.length);
        return def.kind === 'enum' ? new EnumValue(def, variant, result) : new StructValue(def, result);
      });
    };
  }

  private structBase(
    baseExpr: Expr,
    fields: { type: Type }[],
    given: ReadonlySet<number>,
    subst: Map<TypeParam, Type>
  ): (frame: Frame, result: Value[]) => void {
    const read = this.read(baseExpr);
    const inherited = fields.flatMap((field, index) => {
      if (given.has(index)) return [];
      const type = substitute(field.type, subst);
      const move = !this.isCopy(type);
      return [{ index, move, copy: move ? undefined : copyForType(type) }];
    });
    const temporary = isPlaceExpr(baseExpr, this.annotations) ? undefined : runtimeType(baseExpr.ty!);
    return (frame, result) => {
      const source = read(frame) as StructValue;
      for (const { index, move, copy } of inherited) {
        const value = source.fields[index];
        result[index] = copy ? copy(value, frame) : value;
        if (move) source.fields[index] = MOVED;
      }
      if (temporary) holdTemporary(frame, source, temporary(frame));
    };
  }

  // code-gauge-allow functionCognitiveComplexity -- Drops, places and destructuring assignment follow Rust order.
  // code-gauge-allow functionNcss -- Drops, places and destructuring assignment follow Rust order.
  assign(expr: Extract<Expr, { kind: 'assign' }>): Eval {
    const res = expr.target.kind === 'path' ? this.annotations.paths.get(expr.target) : undefined;
    // `_ = place` neither moves nor drops what the place holds, though evaluating the place still checks its indexes.
    if (res?.kind === 'discard' && isPlaceExpr(expr.value, this.annotations)) {
      const place = overloadedPlaceProjection(this, expr.value) ? this.read(expr.value) : this.place(expr.value);
      return (frame) => {
        place(frame);
        return UNIT_VALUE;
      };
    }
    const value = this.value(expr.value);
    // A union's field holds no value that drops (std allows only `Copy` and `ManuallyDrop` ones), so writing it
    // reads nothing, whichever field the union holds.
    const unionField = expr.target.kind === 'field' && this.annotations.fields.get(expr.target)?.union;
    const dropped = unionField ? undefined : this.droppedType(expr.target.ty);
    if (res?.kind === 'discard') {
      const discarded = this.droppedType(expr.value.ty);
      return (frame) => {
        const v = value(frame);
        if (discarded) frame.runtime.dropper?.drop(v, discarded(frame));
        return UNIT_VALUE;
      };
    }
    if (res?.kind === 'local' && res.local.mode === 'move') {
      const slot = res.local.slot;
      const assigned = this.bindingValue(expr.value, slot);
      return (frame) => {
        const v = assigned(frame);
        const old = frame.locals[slot];
        frame.locals[slot] = v;
        // Assigning replaces the old value, which goes as the variable's value would.
        if (dropped && old !== UNASSIGNED) frame.runtime.dropper?.drop(old, dropped(frame));
        return UNIT_VALUE;
      };
    }
    const place = this.place(expr.target);
    return (frame) => {
      const v = value(frame);
      // Evaluating the place can run the program's code, during which only this assignment holds the value.
      const values = [v];
      frame.runtime.withRoots(values, () => {
        let old: Value;
        try {
          const target = place(frame);
          old = dropped ? valueBeforeWrite(target) : undefined;
          target.set(v);
        } catch (error) {
          dropEvaluated(frame, error, { values }, [{ index: 0, read: value }]);
          throw error;
        }
        if (dropped) frame.runtime.dropper?.drop(old, dropped(frame));
      });
      return UNIT_VALUE;
    };
  }

  extendedTemporarySlot(operand: Expr): number | undefined {
    return this.extendedOperands.get(operand);
  }

  /** The concrete type of a value that may need dropping where code discards it, or undefined when none can. */
  droppedType(type: Type | undefined): ((frame: Frame) => Type) | undefined {
    // The dropper may switch on only once the program runs (a native activates it), so the check waits until then.
    if (!type) return undefined;
    const runtime = runtimeType(type);
    return (frame) => runtime(frame);
  }

  // code-gauge-allow functionNcss -- Closures and async blocks share capture compilation.
  closure(expr: Extract<Expr, { kind: 'closure' }>): Eval {
    const info = this.annotations.closures.get(expr);
    if (!info) throw new Error('Unchecked closure');
    const { context } = info;
    const outer = this.fn;
    const functionInfo: FunctionInfo = { name: '{closure}', slotCount: 0, locals: [], captures: [], isAtomic: false };
    const compiled: CompiledFn = {
      info: functionInfo,
      bind: () => {},
      body: () => {},
    };
    this.withFn(context, () => {
      // A closure's steps are recorded as its function's are.
      this.recordsSteps = this.tracing && !outer.isAtomic && !context.isAtomic;
      const binders = expr.params.map((param, index) => this.paramBinder(undefined, param.pattern, index));
      compiled.bind = (frame, args) => {
        for (const [index, binder] of binders.entries()) binder(frame, args[index]);
      };
      compiled.paramSlots = expr.params.map((param) => this.patternSlots(param.pattern));
      const body = expr.body;
      compiled.body = body.ty && isUnit(resolve(body.ty, true)) ? this.statement(body) : this.value(body);
      this.fillInfo(functionInfo, context);
    });
    const captures = context.captures.map((local) => {
      const res: PathRes =
        local.owner === outer
          ? { kind: 'local', local }
          : { kind: 'capture', local, index: outer.captures.indexOf(local) };
      const places = captureStoragePlaces(context.projectedCaptures?.get(local) ?? [], local.type);
      // A closure drops the fields it owns of one variable in their declaration order, wherever its body uses them.
      const fields = places
        .map(({ proj, mode }) => ({ path: captureFieldIndices(local.type, proj), mode }))
        .toSorted((x, y) => comparePaths(x.path, y.path));
      return { res, local, fields };
    });
    const make = (frame: Frame): FnValue =>
      this.support.makeClosure(
        compiled,
        frame,
        captures.map((capture) => this.capturePlace(frame, capture, context))
      );
    if (!expr.isAsync) return make;
    return (frame) => {
      const closure = make(frame);
      const { runtime } = frame;
      let done = false;
      const future = new FutureValue(
        () => {
          // rustc's one panic for every async body, blocks included.
          if (done) throw new RustPanic('`async fn` resumed after completion', expr.span);
          done = true;
          return runtime.withCleanup(
            () => this.support.callValue(closure, [], undefined),
            () => future.release()
          );
        },
        [closure],
        closure.dropCaptures
      );
      return future;
    };
  }

  private capturePlace(
    frame: Frame,
    { res, local, fields }: { res: PathRes; local: LocalVar; fields: FieldCapture[] },
    context: FnContext
  ): ClosureCapture {
    if (fields.length === 0) return { place: new CellPlace(UNIT_VALUE) };
    const localRef = local.mode === 'refMut' && !context.isMove;
    const place =
      res.kind === 'local'
        ? localRef
          ? new CellPlace(frame.locals[local.slot] as Value)
          : new LocalPlace(frame, local.slot)
        : frame.captures[(res as { index: number }).index];
    const value = place.get();
    if (context.reborrowedCaptures?.has(local)) return { place: new CellPlace(value) };
    if (!fields.some(({ mode }) => mode === 'value')) return { place };
    const type = runtimeType(local.type)(frame);
    if (fields[0].path.length === 0) return this.captureEntireValue(place, value, type, local);
    const owned = this.captureFields(frame, value, type, fields, (source, field, fieldType) => {
      const item = source[field];
      if (this.isCopy(fieldType)) return needsCopy(fieldType) ? copyRepresentation(item, fieldType) : item;
      source[field] = MOVED;
      return item;
    });
    return this.ownedCapture(frame, owned, type, fields);
  }

  private captureEntireValue(place: Place, value: Value, type: Type, local: LocalVar): ClosureCapture {
    let item = value;
    if (this.isCopy(type)) {
      if (needsCopy(type)) item = copyRepresentation(value, type);
    } else if (local.mode === 'move' && (!isRefType(type) || isMutableRef(type))) {
      // A `&mut` is not `Copy`, so capturing it by value moves it out as any other such value.
      place.set(MOVED);
    }
    return this.ownedValue(item, type);
  }

  private ownedValue(value: Value, type: Type): ClosureCapture {
    const place = new CellPlace(value);
    return { place, owned: type, duplicate: (copy) => this.ownedValue(copy(place.get(), type), type) };
  }

  private ownedCapture(frame: Frame, value: Value, type: Type, fields: FieldCapture[]): ClosureCapture {
    const place = new CellPlace(value);
    const ownedFields = fields
      .filter(({ mode }) => mode === 'value')
      .map(({ path }) => {
        let fieldType = type;
        for (const index of path) fieldType = captureFieldType(fieldType, index);
        return { path, type: fieldType };
      });
    return {
      place,
      ownedFields,
      duplicate: (copy) => {
        const cloned = this.captureFields(frame, place.get(), type, fields, (source, index, item) =>
          copy(source[index], item)
        );
        return this.ownedCapture(frame, cloned, type, fields);
      },
    };
  }

  private captureFields(
    frame: Frame,
    value: Value,
    type: Type,
    captures: FieldCapture[],
    own: (source: Value[], index: number, type: Type) => Value
  ): Value {
    const source = value instanceof StructValue ? value.fields : (value as Value[]);
    frame.runtime.allocate(source.length);
    const fields: Value[] = Array.from({ length: source.length });
    for (const index of new Set(captures.map(({ path }) => path[0]))) {
      const projected = captures
        .filter(({ path }) => path[0] === index)
        .map(({ path, mode }) => ({ path: path.slice(1), mode }));
      const fieldType = captureFieldType(type, index);
      if (projected[0].path.length > 0) {
        fields[index] = this.captureFields(frame, source[index], fieldType, projected, own);
      } else if (projected[0].mode === 'value') {
        fields[index] = own(source, index, fieldType);
      } else {
        Object.defineProperty(fields, index, {
          enumerable: true,
          get: () => source[index],
          set: (item: Value) => {
            source[index] = item;
          },
        });
      }
    }
    return value instanceof StructValue ? new StructValue(value.def, fields) : fields;
  }

  tryExpr(expr: Extract<Expr, { kind: 'try' }>): Eval {
    const res = this.annotations.tries.get(expr);
    if (!res) throw new Error('Unchecked ?');
    const operand = this.value(expr.operand);
    if (res.kind === 'option') {
      return (frame) => {
        const value = operand(frame) as EnumValue;
        if (value.variant === 0) throw new ControlSignal('return', undefined, value);
        return value.fields[0];
      };
    }
    const from = res.errorFrom ? runtimeType(res.errorFrom) : undefined;
    const to = res.errorTo ? runtimeType(res.errorTo) : undefined;
    return (frame) => {
      const value = operand(frame) as EnumValue;
      if (value.variant === 0) return value.fields[0];
      const error =
        from && to ? this.support.convertError(value.fields[0], from(frame), to(frame), frame) : value.fields[0];
      throw new ControlSignal('return', undefined, new EnumValue(value.def, 1, [error]));
    };
  }
}

function captureFieldIndices(type: Type, path: string[]): number[] {
  let current = type;
  return path.map((field) => {
    const t = normalize(shallow(current));
    const index = t.kind === 'adt' ? t.def.variants[0].fields.findIndex(({ name }) => name === field) : Number(field);
    current = captureFieldType(current, index);
    return index;
  });
}

function comparePaths(x: readonly number[], y: readonly number[]): number {
  const differing = x.findIndex((index, i) => i >= y.length || index !== y[i]);
  if (differing === -1) return x.length - y.length;
  return differing >= y.length ? 1 : x[differing] - y[differing];
}

function captureFieldType(type: Type, index: number): Type {
  const t = normalize(shallow(type));
  if (t.kind === 'tuple') return t.elems[index];
  if (t.kind !== 'adt') throw new Error('Expected a struct or tuple capture');
  const subst = new Map(t.def.params.map((param, i) => [param, t.args[i]]));
  return substitute(t.def.variants[0].fields[index].type, subst);
}

function isMutableRef(type: Type): boolean {
  const t = normalize(shallow(type));
  return t.kind === 'ref' && t.mutable;
}

function readInt(_c: Compiler, expr: ExprOf<'int'>): Eval {
  const value = expr.value;
  const type = resolve(expr.ty!, true);
  if (type.kind === 'float') {
    const number = Number(value);
    return () => number;
  }
  return () => value;
}

function readFloat(_c: Compiler, expr: ExprOf<'float'>): Eval {
  const type = resolve(expr.ty!, true);
  const value = type.kind === 'float' && type.name === 'f32' ? expr.f32 : expr.value;
  return () => value;
}

function readLiteral(_c: Compiler, expr: ExprOf<'bool' | 'char' | 'str'>): Eval {
  const value = expr.value;
  return () => value;
}

/** A `Box`, `Rc` or `Arc` of a cell (a `RefCell`, a lock) made one of a cell of a trait object: the same cell. */
function cellDyn(pointer: Value, type: Type, shared: boolean): Value {
  const view = (cell: CellBox): CellBox => dynView(cell, type);
  if (!shared) return view(pointer as CellBox);
  return new Proxy(pointer as SharedBox, {
    get: (target, key) => (key === 'value' ? view(target.value as CellBox) : Reflect.get(target, key)),
  });
}

/** An object whose `value` shows as a trait object of `type`, the object itself holding the concrete value. */
function dynView<T extends { value: Value }>(object: T, type: Type): T {
  return new Proxy(object, {
    get: (target, key) => (key === 'value' ? new DynValue(type, target.value) : Reflect.get(target, key)),
    set: (target, key, value) =>
      Reflect.set(target, key, key === 'value' && value instanceof DynValue ? value.value : value),
  });
}

function userDerefCoercion(coercion: Coercion | undefined): boolean {
  return coercion?.kind === 'deref' && coercion.derefs.includes('user');
}

function dynCoercion(
  read: Eval,
  type: (frame: Frame) => Type,
  { mutable, shared, throughCell }: { mutable: boolean; shared?: boolean; throughCell?: boolean },
  reveal: (type: Type) => Type
): Eval {
  if (throughCell) return (frame) => cellDyn(derefAll(read(frame)), type(frame), shared === true);
  // An `Rc` or `Arc` of a trait object is the same allocation and counts, whose value shows as the trait object.
  if (shared) return (frame) => dynView(derefAll(read(frame)) as SharedBox, type(frame));
  if (!mutable) {
    return (frame) => {
      const concrete = type(frame);
      // A reference as the trait object's value (`Box<dyn Write>` of `&mut s`, or an `impl Trait` that is one) keeps the
      // place it refers to.
      return new DynValue(
        concrete,
        shallow(reveal(concrete)).kind === 'ref' ? referredPlace(read(frame)) : derefAll(read(frame))
      );
    };
  }
  return (frame) => {
    const target = read(frame) as Place;
    const concrete = type(frame);
    return new AccessorPlace(
      () => new DynValue(concrete, target.get()),
      (value) => target.set(value instanceof DynValue ? value.value : value),
      target
    );
  };
}

/** The innermost place a value reaches through places, which a reference's value is. */
function referredPlace(value: Value): Value {
  let current = value;
  while (isPlace(current) && isPlace(current.get())) current = current.get();
  return current;
}

function fieldRoot(expr: Expr): Expr {
  let root = expr;
  while (root.kind === 'field') root = root.operand;
  return root;
}

function readRef(c: Compiler, expr: ExprOf<'ref'>): Eval {
  if (expr.raw) {
    const operand = expr.operand;
    if (operand.kind === 'unary' && operand.op === '*' && isRawPointer(normalize(shallow(operand.operand.ty!))))
      return c.value(operand.operand);
    const place = c.place(expr.operand, expr.mutable);
    return (frame) => new RawPtr(place(frame));
  }
  if (expr.mutable) return dropsBorrowedTemporary(c, expr.operand, c.place(expr.operand));
  return dropsBorrowedTemporary(c, expr.operand, c.read(expr.operand));
}

/** Block tails and control-flow values transfer their guards before the ending scope releases its temporaries. */
function scoped(run: Eval, declared?: number[]): Eval {
  return (frame) => {
    const mark = frame.runtime.liveGuards.length;
    let kept: Value;
    try {
      const result = run(frame);
      if (declared) kept = result;
      return result;
    } catch (error) {
      frame.runtime.noteLeaving(error);
      if (error instanceof ControlSignal) kept = error.value;
      throw error;
    } finally {
      const release = (): void => frame.runtime.releaseGuards(frame, mark, kept);
      frame.runtime.withOutgoingRoot(kept, () => {
        if (declared) dropInTurn(frame, [release, () => frame.endScope(declared)]);
        else release();
      });
    }
  };
}

/**
 * A raw pointer made of a reference: to the place a borrow written there borrows (so it reads what the place holds
 * later), or else to the place a `&mut` is, or to the value a shared reference refers to.
 */
function rawPointer(c: Compiler, expr: Expr, read: Eval): Eval {
  if (expr.kind === 'ref' && !expr.raw) {
    const place = c.place(expr.operand, expr.mutable);
    return (frame) => new RawPtr(place(frame));
  }
  const path = expr.kind === 'path' ? c.annotations.paths.get(expr) : undefined;
  const local = path?.kind === 'local' ? path.local : undefined;
  return (frame) => {
    const value = read(frame);
    if (value instanceof RawPtr) return value;
    if (isPlace(value)) return new RawPtr(value);
    const referent = local && frame.referents.get(local.slot);
    if (referent && !referent.view) return new RawPtr(referent.place);
    const place = new CellPlace(value);
    if (local && !referent) frame.referents.set(local.slot, { place, root: -1 });
    return new RawPtr(place);
  };
}

function readCast(c: Compiler, expr: ExprOf<'cast'>): Eval {
  const target = normalize(shallow(expr.ty!));
  if (target.kind === 'adt' && (target.def.builtin === 'ConstPtr' || target.def.builtin === 'MutPtr')) {
    return rawPointer(c, expr.operand, c.value(expr.operand));
  }
  const operand = c.value(expr.operand);
  const to = resolve(expr.ty!, true);
  return (frame) => castValue(operand(frame), to);
}

function readRange(c: Compiler, expr: ExprOf<'range'>): Eval {
  const start = expr.start ? c.value(expr.start) : undefined;
  const end = expr.end ? c.value(expr.end) : undefined;
  const inclusive = expr.inclusive;
  return (frame) => new RangeValue(start?.(frame), end?.(frame), inclusive);
}

function readTuple(c: Compiler, expr: ExprOf<'tuple'>): Eval {
  if (expr.elems.length === 0) return () => UNIT_VALUE;
  const elems = expr.elems.map((elem) => c.value(elem));
  // A tuple lives in place, often for one loop iteration, so it is not charged to the run's cumulative slot budget.
  return (frame) => evaluateValues(frame, elems);
}

function readArray(c: Compiler, expr: ExprOf<'array'>): Eval {
  const elems = expr.elems.map((elem) => c.value(elem));
  return (frame) => {
    frame.runtime.allocate(elems.length);
    return evaluateValues(frame, elems);
  };
}

function readArrayRepeat(c: Compiler, expr: ExprOf<'arrayRepeat'>): Eval {
  if (c.annotations.unevaluatedRepeatOperands.has(expr.value)) return () => [];
  const value = c.value(expr.value);
  const count = c.value(expr.count);
  const elementType = runtimeType(expr.value.ty!);
  const constant = c.annotations.isConstantRepeatOperand(expr.value);
  const dropped = c.droppedType(expr.value.ty);
  return (frame) => {
    const length = Number(count(frame) as bigint);
    frame.runtime.allocate(length);
    frame.runtime.spend(Math.ceil(length / 16));
    if (constant) return Array.from({ length }, () => value(frame));
    const item = value(frame);
    if (length === 0) {
      if (dropped) frame.runtime.dropper?.drop(item, dropped(frame));
      return [];
    }
    if (length === 1) return [item];
    const type = elementType(frame);
    return Array.from({ length }, () => copyRepresentation(item, type));
  };
}

function readJump(c: Compiler, expr: ExprOf<'break' | 'continue'>): Eval {
  const value = expr.kind === 'break' && expr.value ? c.value(expr.value) : undefined;
  const kind = expr.kind;
  const label = expr.label;
  return (frame) => {
    throw new ControlSignal(kind, label, value?.(frame));
  };
}

function readReturn(c: Compiler, expr: ExprOf<'return'>): Eval {
  const value = expr.value ? c.value(expr.value) : undefined;
  return (frame) => {
    throw new ControlSignal('return', undefined, value ? value(frame) : UNIT_VALUE);
  };
}

function runtimeTypeStatic(type: Type): Type {
  return resolve(type, true);
}

function isBlockLike(expr: Expr): boolean {
  return ['block', 'if', 'match', 'loop', 'while', 'for'].includes(expr.kind);
}

function isDiverging(expr: Expr): boolean {
  if (expr.kind === 'return' || expr.kind === 'break' || expr.kind === 'continue') return true;
  return expr.kind === 'macro' && expr.macro.kind === 'panic';
}

/** Whether an expression statement only calls functions or creates objects, whose own steps show what it did. */
export function onlyCalls(expr: Expr, annotations: Annotations): boolean {
  if (expr.kind === 'assign') return isObjectCreation(expr.value, annotations);
  if (expr.kind === 'call' || expr.kind === 'methodCall') return true;
  if (expr.kind === 'macro') return expr.macro.kind === 'print' || expr.macro.kind === 'write';
  return isObjectCreation(expr, annotations);
}

/**
 * Whether an expression only creates an object: a struct expression, or a call of an associated function whose name
 * starts with `new` (Rust's convention for constructors), as Java's `new`.
 */
export function isObjectCreation(expr: Expr, annotations: Annotations): boolean {
  if (expr.kind === 'struct') return true;
  if (expr.kind === 'call' && expr.callee.kind === 'path') {
    const res = annotations.paths.get(expr.callee);
    const segments = expr.callee.path.segments;
    if (res?.kind === 'fn' && segments.length > 1 && segments.at(-1)!.name.startsWith('new')) return true;
  }
  if (expr.kind === 'macro' && (expr.macro.kind === 'vec' || expr.macro.kind === 'vecRepeat')) {
    return (
      expr.macro.kind === 'vec' &&
      expr.macro.elems.length > 0 &&
      expr.macro.elems.every((elem) => isObjectCreation(elem, annotations))
    );
  }
  if (expr.kind === 'array')
    return expr.elems.length > 0 && expr.elems.every((elem) => isObjectCreation(elem, annotations));
  return false;
}
