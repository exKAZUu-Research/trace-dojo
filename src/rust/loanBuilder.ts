// code-gauge-allow-file fileNcss -- Lowers each kind of expression to the points and regions rustc's MIR gives it.
import type { ExecutionBudget } from '../interpreter/limits';
import type { Annotations, FnContext, LocalVar, MethodRes } from './annotations';
import type { Block, Condition, Expr, FormatArgs, Pattern, Span, Stmt } from './ast';
import { patternBindingParts, patternBindings } from './astWalk';
import { checkAnnotatedParams, type ClosureSummary, relateSummaryCall, summarizeClosure } from './closureSummaries';
import { isPlaceExpr } from './compilerCommon';
import { dropImplTypes, dropSlots, hasDropGlue } from './dropGlue';
import { normalize } from './infer';
import {
  hiddenParts,
  requiredStaticInputs,
  signatureLifetimeError,
  type SignatureNames,
  staticHiddenRegions,
  staticInputError,
  staticItemBoundError,
} from './lifetimeRelations';
import {
  type Access,
  type AccessKind,
  type Loan,
  type LoanError,
  LoanGraph,
  type Place,
  type Point,
  type Var,
} from './loanGraph';
import { guardLoans } from './loanGuards';
import {
  type BindingMode,
  borrowsComparisonOperands,
  derefCoercedLayout,
  derefCoercedPlace,
  derefProjection,
  matchDeref,
  project,
  reborrowedPointeeLayout,
  refTarget,
  relateArrayBorrow,
  relateIteratorItem,
  relateOperatorOperands,
  staticPlace,
  storedElement,
  tupleElem,
  variantOf,
} from './loanPlaces';
import { isSubsliceProjection, slicePatternElements } from './loanSlices';
import { isMutableReference, reborrowedIteratorLayout, reborrowsIterator } from './receiverReborrow';
import {
  derefLayout,
  derefSteps,
  elementLayout,
  fieldIndex,
  fieldLayout,
  isNone,
  type Layout,
  layoutOf,
  NONE,
  type Outlives,
  outlivesAll,
  ownedDerefLayout,
  regionsOf,
  relate,
  relateBorrowedPath,
  type RVar,
  typeAfter,
} from './regions';
import { relateCallThroughBound, relateOpaqueCall, returnedClosureCall, SignatureInstance } from './signatureInstance';
import { markExtendedTemporaries, promotable } from './temporaryScopes';
import type { TraitSolver } from './traits';
import { relateReturnedError } from './tryErrors';
import {
  type AdtDef,
  type ClosureType,
  type ConstDef,
  type FnDef,
  resolve,
  shallow,
  substitute,
  type TraitRef,
  type Type,
  UNIT,
} from './types';

/** The temporary that holds a value with borrows, or undefined for a value without any. */
type Value = Var | undefined;

interface LoanCheck {
  budget: ExecutionBudget;
  errors: LoanError[];
}

interface Shared extends LoanCheck {
  summaries: Map<ClosureType, ClosureSummary>;
  dropImpls: ReadonlySet<AdtDef>;
}

interface Binding {
  accesses: Access[];
  gens: Loan[];
  defs: Var[];
  /** Relations of regions, which need the layouts of the bound variables. */
  relations: (() => void)[];
  dropSources: { into: Var; from: Place }[];
}

interface LoopFrame {
  label: string | undefined;
  isBlock: boolean;
  head: number;
  breaks: number[];
  result: Value;
  scopeDepth: number;
}

interface StorageScope {
  locals: LocalVar[];
  temporaries: Var[];
  end: Span;
}

/**
 * Lowers a function's body to a {@link LoanGraph} in the order rustc evaluates it, with a region for each reference in
 * the types of its variables, and checks it as rustc's NLL borrow checker does.
 */
export class LoanBuilder {
  private readonly graph: LoanGraph;
  private readonly layouts: Layout[] = [];
  private current: number | undefined;
  private readonly vars = new Map<LocalVar, Var>();
  private readonly captureRegions = new Map<ClosureType, Map<LocalVar, RVar>>();
  private readonly staticVars = new Map<ConstDef, Var>();
  private readonly locals = new Map<Var, LocalVar>();
  private readonly loops: LoopFrame[] = [];
  private readonly scopes: StorageScope[] = [];
  private readonly extendedTemporaries = new WeakMap<Expr, StorageScope>();
  private readonly exits: number[] = [];
  /** For a closure's body, the captures it modifies, which the closure captures by `&mut`. */
  private readonly mutatedCaptures = new Set<LocalVar>();
  private returnVar: Var = -1;
  private returnType: Type | undefined;
  private staticRegion: RVar | undefined;

  private constructor(
    private readonly annotations: Annotations,
    private readonly solver: TraitSolver,
    private readonly context: FnContext,
    private readonly shared: Shared
  ) {
    this.graph = new LoanGraph(shared.budget);
  }

  static checkFn(
    annotations: Annotations,
    solver: TraitSolver,
    context: FnContext,
    fn: { params: Pattern[]; body: Block; ret: Type; end: Span; signature: SignatureNames },
    check: LoanCheck
  ): void {
    const builder = new LoanBuilder(annotations, solver, context, {
      ...check,
      summaries: new Map(),
      dropImpls: dropImplTypes(solver.program.impls),
    });
    const params = fn.params.map((pattern) => ({ pattern, type: pattern.ty }));
    builder.build(params, fn.body, fn.ret, fn.end, fn.signature);
  }

  /**
   * Builds and checks a body whose parameters (and `self`) hold their arguments at the entry, returning the variables
   * that hold the parameters.
   */
  // code-gauge-allow functionNcss -- Builds the entry, the body and the exit checks of a function in order.
  private build(
    params: { pattern: Pattern; type: Type | undefined }[],
    body: Expr,
    ret: Type,
    end: Span,
    signature?: SignatureNames
  ): Var[] {
    this.current = this.graph.newPoint();
    this.returnVar = this.newVar('{return}', ret);
    this.returnType = ret;
    this.makeUniversal(this.returnVar);
    const hidden = hiddenParts(signature?.declaredRet, this.layouts[this.returnVar]);
    for (const region of staticHiddenRegions(hidden)) this.outlives(region, this.static());
    const receiver = this.context.locals.filter((local) => local.isSelf);
    const defs = receiver.map((local) => this.universalLocal(local));
    const parameterLocals = [
      ...receiver,
      ...params.flatMap(({ pattern }) => patternBindings(pattern, this.annotations)),
    ];
    const destructured: [Pattern, Var][] = [];
    const paramVars = params.map(({ pattern, type }) => {
      const local = pattern.kind === 'binding' && !pattern.sub ? this.annotations.bindings.get(pattern) : undefined;
      if (local) return this.universalLocal(local);
      const v = this.newVar('{param}', type);
      this.makeUniversal(v);
      destructured.push([pattern, v]);
      return v;
    });
    this.point({ defs: [...defs, ...paramVars] });
    for (const [pattern, v] of destructured) this.bind(pattern, { root: v, proj: [] });
    const bodyResult = this.withinScope([], end, () => this.value(body));
    this.store(bodyResult, this.returnVar);
    for (const { layout, bounds } of hidden) this.callReturnedClosure(layout, bounds);
    if (this.current !== undefined) this.exits.push(this.current);
    this.join(this.exits);
    this.endLocals(parameterLocals, end);
    const inputs = [...defs, ...paramVars].map((v) => this.layouts[v]);
    const staticInputs = requiredStaticInputs(this.graph.outlives, inputs, this.staticRegion, this.shared.budget);
    const relationError =
      signature &&
      signatureLifetimeError(signature, {
        inputs,
        inputTypes: [...receiver.map((local) => local.type), ...params.map(({ type }) => type ?? UNIT)],
        receivers: receiver.length,
        ret: { layout: this.layouts[this.returnVar], type: ret },
        outlives: this.graph.outlives,
        itemBounds: this.graph.itemBounds,
        staticRegion: this.staticRegion,
        requiredStaticInputs: staticInputs,
        budget: this.shared.budget,
        body,
      });
    // The signature's own lifetime error explains the same flow better than the trait object's message.
    if (!relationError && staticInputs.size > 0)
      this.shared.errors.push(staticItemBoundError(params, body.span) ?? staticInputError(body.span));
    this.graph.check(this.shared.errors);
    if (relationError) this.shared.errors.push(relationError);
    return paramVars;
  }

  private universalLocal(local: LocalVar): Var {
    const v = this.varOf(local);
    this.makeUniversal(v);
    return v;
  }

  private makeUniversal(v: Var): void {
    for (const region of this.graph.varRegions[v]) this.graph.universal.add(region);
  }

  private readonly outlives: Outlives = (sup, sub) => {
    if (sup !== sub) this.graph.outlives.push([sup, sub]);
  };

  private readonly fresh = (): RVar => this.graph.newRegion();

  private point(fields: Partial<Omit<Point, 'succ'>>): number {
    const index = this.graph.newPoint();
    Object.assign(this.graph.points[index], fields);
    if (this.current !== undefined) this.graph.points[this.current].succ.push(index);
    this.current = index;
    for (const access of fields.accesses ?? []) {
      if (access.kind === 'write' || access.kind === 'deep') this.noteMutation(access.place);
    }
    for (const loan of fields.gens ?? []) {
      loan.point = index;
      if (loan.mutable) this.noteMutation(loan.place);
    }
    return index;
  }

  private noteMutation(place: Place): void {
    const local = this.locals.get(place.root);
    if (local && this.context.captures.includes(local)) this.mutatedCaptures.add(local);
  }

  private join(preds: (number | undefined)[]): void {
    const reached = preds.filter((pred) => pred !== undefined);
    if (reached.length === 0) {
      this.current = undefined;
      return;
    }
    const index = this.graph.newPoint();
    for (const pred of reached) this.graph.points[pred].succ.push(index);
    this.current = index;
  }

  /** The region of `'static`, which contains every point. */
  private static(): RVar {
    if (this.staticRegion === undefined) {
      this.staticRegion = this.fresh();
      this.graph.universal.add(this.staticRegion);
    }
    return this.staticRegion;
  }

  private newVar(name: string, type: Type | undefined): Var {
    return this.newVarWithLayout(
      name,
      layoutOf(type, this.fresh, () => this.static())
    );
  }

  private newVarWithLayout(name: string, layout: Layout): Var {
    const v = this.graph.newVar(name);
    this.layouts[v] = layout;
    this.graph.varRegions[v] = regionsOf(layout);
    return v;
  }

  private temp(type: Type | undefined): Value {
    const layout = layoutOf(type, this.fresh, () => this.static());
    return isNone(layout) ? undefined : this.newVarWithLayout('{temp}', layout);
  }

  private layout(value: Value): Layout {
    return value === undefined ? NONE : this.layouts[value];
  }

  private store(value: Value, into: Value): void {
    if (value === undefined && into === undefined) return;
    this.point({ uses: value === undefined ? [] : [value], defs: into === undefined ? [] : [into] });
    relate(this.outlives, this.layout(value), this.layout(into));
  }

  private varOf(local: LocalVar): Var {
    let v = this.vars.get(local);
    if (v === undefined) {
      v = this.newVar(local.name, local.type);
      this.graph.setDrops(
        v,
        dropSlots(local.type, this.shared.dropImpls),
        hasDropGlue(local.type, this.shared.dropImpls)
      );
      this.vars.set(local, v);
      this.locals.set(v, local);
      if (this.context.captures.includes(local)) this.makeUniversal(v);
    }
    return v;
  }

  private storageDead(local: LocalVar, end: Span): Access {
    return { place: { root: this.varOf(local), proj: [] }, kind: 'storageDead', span: end };
  }

  /** The place an expression denotes, evaluating the indexes in it, or undefined for an expression that is no place. */
  private place(expr: Expr, mutable = false): Place | undefined {
    switch (expr.kind) {
      case 'path': {
        const res = this.annotations.paths.get(expr);
        if (res?.kind === 'const' && res.def.ast.isStatic)
          return staticPlace(this.staticVars, res.def, () => this.newVar(res.def.name, res.def.type));
        if (res?.kind !== 'local' && res?.kind !== 'capture') return undefined;
        return { root: this.varOf(res.local), proj: [] };
      }
      case 'field': {
        const base = this.placeOrTemp(expr.operand, mutable);
        const derefs = derefSteps(this.annotations.fields.get(expr)?.derefs);
        return { root: base.root, proj: [...base.proj, ...derefs, expr.name] };
      }
      case 'index': {
        return this.indexPlace(expr, mutable);
      }
      case 'unary': {
        if (expr.op !== '*') return undefined;
        const base = this.placeOrTemp(expr.operand, mutable);
        return { root: base.root, proj: [...base.proj, derefProjection(expr.operand.ty)] };
      }
      default: {
        return undefined;
      }
    }
  }

  private indexPlace(expr: Extract<Expr, { kind: 'index' }>, mutable: boolean): Place {
    const base = this.placeOrTemp(expr.operand, mutable);
    const index = this.annotations.indexes.get(expr);
    const derefs = index?.derefs;
    const container = { root: base.root, proj: [...base.proj, ...derefSteps(derefs)] };
    const place =
      mutable && index?.overloaded
        ? project(
            this.valuePlace(
              this.borrow(container, true, expr.operand.span, typeAfter(expr.operand.ty, derefs ?? [])).value
            ),
            '*'
          )
        : container;
    this.value(expr.index);
    return project(place, '[]');
  }

  private placeOrTemp(expr: Expr, mutable = false): Place {
    return this.place(expr, mutable) ?? this.temporaryPlace(expr, mutable);
  }

  private temporaryPlace(expr: Expr, mutable: boolean): Place {
    const place = this.valuePlace(this.value(expr));
    this.trackTemporary(place, expr, mutable);
    return place;
  }

  private trackTemporary(place: Place, expr: Expr, mutable: boolean): void {
    const type = expr.ty && normalize(shallow(expr.ty));
    if (
      (!mutable || (type?.kind === 'array' && type.len === 0)) &&
      promotable(expr, this.annotations, this.shared.budget, this.shared.dropImpls)
    )
      return;
    const scope = this.extendedTemporaries.get(expr) ?? this.scopes.at(-1);
    scope?.temporaries.push(place.root);
  }

  private valuePlace(value: Value): Place {
    if (value !== undefined) return { root: value, proj: [] };
    const temp = this.newVarWithLayout('{temp}', NONE);
    this.point({ defs: [temp] });
    return { root: temp, proj: [] };
  }

  /** The layouts of a place and of each place it projects from, the place's own last. */
  private placeLayouts(place: Place): Layout[] {
    const layouts = [this.layouts[place.root]];
    for (const elem of place.proj) layouts.push(this.project(layouts.at(-1) as Layout, elem));
    return layouts;
  }

  private placeLayout(place: Place): Layout {
    return this.placeLayouts(place).at(-1) as Layout;
  }

  private project(layout: Layout, elem: string): Layout {
    if (elem.startsWith('[')) return isSubsliceProjection(elem) ? layout : elementLayout(layout);
    switch (elem) {
      case '*': {
        return derefLayout(layout);
      }
      case '#':
      case '&': {
        return ownedDerefLayout(layout);
      }
      default: {
        if (layout.kind === 'tuple') return layout.elems[Number(elem)] ?? NONE;
        if (layout.kind !== 'adt') return layout.kind === 'opaque' ? layout : NONE;
        const [variant, field] = fieldIndex(layout, elem);
        return fieldLayout(layout, variant, field, () => this.static());
      }
    }
  }

  private read(place: Place, type: Type | undefined, span: Span, kind: AccessKind = this.readKind(type)): Value {
    const temp = this.temp(type);
    this.point({ uses: [place.root], defs: temp === undefined ? [] : [temp], accesses: [{ place, kind, span }] });
    relate(this.outlives, this.placeLayout(place), this.layout(temp));
    return temp;
  }

  private readKind(type: Type | undefined): AccessKind {
    return this.isCopy(type) ? 'read' : 'move';
  }

  /**
   * Borrows a place of type `target` into a temporary; a two-phase borrow waits for its activation to become mutable.
   */
  private borrow(
    place: Place,
    mutable: boolean,
    span: Span,
    target: Type | undefined,
    twoPhase = false
  ): { value: Var; loan: Loan } {
    const region = this.fresh();
    const targetLayout = layoutOf(target, this.fresh);
    const temp = this.newVarWithLayout('{temp}', { kind: 'ref', region, mutable, target: targetLayout });
    const loan: Loan = { place, mutable, region, span, point: -1 };
    if (twoPhase) loan.activation = Number.POSITIVE_INFINITY;
    const kind = mutable && !twoPhase ? 'deep' : 'read';
    this.point({ uses: [place.root], defs: [temp], accesses: [{ place, kind, span }], gens: [loan] });
    this.relateBorrow(place, mutable, targetLayout, region);
    return { value: temp, loan };
  }

  /**
   * A borrow of a place for `region` refers to the place's value, whose borrows must outlive it, and keeps what it
   * goes through valid.
   */
  private relateBorrow(place: Place, mutable: boolean, target: Layout, region: RVar): void {
    const layouts = this.placeLayouts(place);
    const referenceObject = target.kind === 'opaque' && target.referenceObject;
    relate(this.outlives, layouts.at(-1) as Layout, target, mutable && !referenceObject);
    outlivesAll(this.outlives, target, region);
    relateBorrowedPath(this.outlives, place.proj, layouts, region);
  }

  /** std's `&'b mut I` as an iterator, which reborrows it: the adapter a by-value method makes keeps only `'b`. */
  private iteratorReborrow(target: Place, span: Span, type: Type | undefined): Var {
    const { value, loan } = this.borrow(target, true, span, type, false);
    const layout = reborrowedIteratorLayout(this.placeLayouts(target).at(-1), loan.region);
    if (!layout) return value;
    const reborrowed = this.newVarWithLayout('{reborrow}', layout);
    this.point({ uses: [value], defs: [reborrowed] });
    return reborrowed;
  }

  private block(block: Block): Value {
    const locals: LocalVar[] = [];
    return this.withinScope(locals, { row: block.endRow, col: 0 }, () => {
      for (const stmt of block.stmts) {
        this.withinScope([], stmt.span, () => this.stmt(stmt));
        if (stmt.kind === 'let') locals.push(...patternBindings(stmt.pattern, this.annotations));
      }
      const tail = block.tail;
      return tail ? this.withinScope([], tail.span, () => this.value(tail)) : undefined;
    });
  }

  private withinScope<T>(locals: LocalVar[], end: Span, body: () => T): T {
    this.scopes.push({ locals, temporaries: [], end });
    try {
      const result = body();
      this.endScopes(this.scopes.length - 1);
      return result;
    } finally {
      this.scopes.pop();
    }
  }

  private endScopes(first: number): void {
    if (this.current === undefined) return;
    for (let index = this.scopes.length - 1; index >= first; index--) {
      const { locals, temporaries, end } = this.scopes[index];
      this.endLocals(locals, end);
      if (temporaries.length > 0) {
        this.point({
          accesses: temporaries.toReversed().map((root) => ({
            place: { root, proj: [] },
            kind: 'storageDead',
            span: end,
          })),
        });
      }
    }
  }

  private endLocals(locals: LocalVar[], end: Span): void {
    let pending: Access[] = [];
    for (const local of locals.toReversed()) {
      const access = this.storageDead(local, end);
      pending.push(access);
      if (this.graph.dropLive.has(access.place.root)) {
        this.point({ accesses: pending });
        pending = [];
      }
    }
    if (pending.length > 0) this.point({ accesses: pending });
  }

  private patternScope<T>(pattern: Pattern | undefined, body: Expr, visit: () => T): T {
    if (!pattern) return visit();
    const locals = patternBindings(pattern, this.annotations);
    const end = body.kind === 'block' ? { row: body.endRow, col: 0 } : body.span;
    return this.withinScope(locals, end, visit);
  }

  private stmt(stmt: Stmt): void {
    if (stmt.kind === 'expr') {
      this.value(stmt.expr);
      return;
    }
    if (stmt.kind !== 'let' || !stmt.init) return;
    const { pattern, init } = stmt;
    const enclosing = this.scopes.at(-2);
    if (enclosing)
      markExtendedTemporaries(init, this.annotations, (expr) => this.extendedTemporaries.set(expr, enclosing));
    // `let (a, b) = (x, y);` binds each element from its own expression.
    if (pattern.kind === 'tuple' && init.kind === 'tuple' && pattern.elems.length === init.elems.length) {
      const sources = init.elems.map((elem, index) => this.letSource(pattern.elems[index], elem, enclosing));
      for (const [index, elem] of pattern.elems.entries()) this.bind(elem, sources[index]);
      return;
    }
    const source = this.letSource(pattern, init, enclosing);
    if (stmt.else) {
      const before = this.current;
      this.block(stmt.else);
      this.current = before;
    }
    this.bind(pattern, source);
  }

  /**
   * What a `let` binds from: a `ref` binding of a temporary (`let ref x = make();`) extends it, as `&make()` does, to
   * the block the `let` is in.
   */
  private letSource(pattern: Pattern, init: Expr, enclosing: StorageScope | undefined): Place {
    const byRef = patternBindingParts(pattern, this.annotations).some((part) => part.throughRef);
    if (!enclosing || !byRef || isPlaceExpr(init, this.annotations)) return this.source(init);
    this.extendedTemporaries.set(init, enclosing);
    return this.temporaryPlace(init, false);
  }

  private source(expr: Expr): Place {
    const coerced = derefCoercedPlace(this.annotations, expr, (e) => this.place(e));
    if (coerced) return coerced.place;
    const place = this.annotations.reborrows.has(expr) ? undefined : this.place(expr);
    return place ?? this.valuePlace(this.value(expr));
  }

  private bind(pattern: Pattern, source: Place): Access[] {
    const binding: Binding = { accesses: [], gens: [], defs: [], relations: [], dropSources: [] };
    this.bindPart(binding, pattern, source, undefined);
    const kills = binding.defs.map((root): Place => ({ root, proj: [] }));
    const at = this.point({
      uses: [source.root],
      defs: binding.defs,
      accesses: binding.accesses,
      gens: binding.gens,
      kills,
    });
    for (const { into, from } of binding.dropSources) this.storeDrop(at, { root: into, proj: [] }, from);
    for (const relation of binding.relations) relation();
    return binding.accesses;
  }

  private storeDrop(at: number, into: Place, from: Place): void {
    for (const proj of this.graph.dropLive.get(into.root) ?? []) {
      if (!into.proj.every((part, index) => part === proj[index])) continue;
      const remainder = proj.slice(into.proj.length);
      const regions = regionsOf(this.placeLayout({ root: from.root, proj: [...from.proj, ...remainder] }));
      if (regions.length > 0) this.graph.dropStores.push({ point: at, place: { root: into.root, proj }, regions });
    }
  }

  // code-gauge-allow functionNcss -- One case per kind of pattern.
  // code-gauge-allow functionCognitiveComplexity -- One case per kind of pattern.
  private bindPart(binding: Binding, p: Pattern, place: Place, byRef: BindingMode): void {
    switch (p.kind) {
      case 'binding': {
        const explicit = p.byRef === 'refMut' ? 'mut' : p.byRef && 'shared';
        this.bindVariable(binding, p, place, explicit ?? byRef);
        if (p.sub) this.bindPart(binding, p.sub, place, byRef);
        return;
      }
      case 'slice': {
        const [sub, mode] = matchDeref(p, place, byRef);
        for (const [elem, proj] of slicePatternElements(p)) this.bindPart(binding, elem, project(sub, proj), mode);
        return;
      }
      case 'range': {
        binding.accesses.push({ place: matchDeref(p, place, byRef)[0], kind: 'read', span: p.span });
        return;
      }
      case 'tuple':
      case 'tupleStruct': {
        const [sub, mode] = matchDeref(p, place, byRef);
        const prefix = p.kind === 'tuple' ? '' : `${variantOf(this.annotations, p)}:`;
        for (const [index, elem] of p.elems.entries())
          this.bindPart(binding, elem, project(sub, `${prefix}${index}`), mode);
        return;
      }
      case 'struct': {
        const [sub, mode] = matchDeref(p, place, byRef);
        const variant = variantOf(this.annotations, p);
        for (const field of p.fields) {
          this.bindPart(binding, field.pattern, project(sub, `${variant}:${field.name}`), mode);
        }
        return;
      }
      case 'ref': {
        this.bindPart(binding, p.pattern, project(place, '*'), undefined);
        return;
      }
      case 'or': {
        for (const alternative of p.alternatives) this.bindPart(binding, alternative, place, byRef);
        return;
      }
      case 'lit':
      case 'path': {
        binding.accesses.push({ place: matchDeref(p, place, byRef)[0], kind: 'read', span: p.span });
        return;
      }
      case 'rest':
      case 'wild': {
        return;
      }
    }
  }

  private bindVariable(binding: Binding, p: Pattern, place: Place, mode: BindingMode): void {
    const local = this.annotations.bindings.get(p);
    if (!local) {
      binding.accesses.push({ place, kind: 'read', span: p.span });
      return;
    }
    const v = this.varOf(local);
    binding.defs.push(v);
    if (!mode) {
      binding.accesses.push({ place, kind: this.readKind(local.type), span: p.span });
      binding.relations.push(() => relate(this.outlives, this.placeLayout(place), this.layouts[v]));
      if (this.graph.dropLive.has(v)) binding.dropSources.push({ into: v, from: place });
      return;
    }
    const layout = this.layouts[v];
    const mutable = mode === 'mut';
    const region = layout.kind === 'ref' ? layout.region : this.fresh();
    binding.gens.push({ place, mutable, region, span: p.span, point: -1 });
    binding.accesses.push({ place, kind: mutable ? 'deep' : 'read', span: p.span });
    const target = layout.kind === 'ref' ? layout.target : NONE;
    binding.relations.push(() => this.relateBorrow(place, mutable, target, region));
  }

  private value(expr: Expr): Value {
    // A reference coerced to the shared reference it holds copies that one, rather than reborrowing the outer one.
    const coerced = derefCoercedPlace(this.annotations, expr, (e) => this.place(e));
    if (coerced) return this.read(coerced.place, coerced.type, expr.span);
    const mutable = this.annotations.reborrows.get(expr);
    if (mutable !== undefined && isMutableReference(expr.ty)) {
      const place = this.place(expr, mutable);
      if (place) {
        const { value } = this.borrow(project(place, '*'), mutable, expr.span, refTarget(expr.ty));
        return mutable ? value : this.derefCoercedValue(expr, value);
      }
    }
    return this.derefCoercedValue(expr, this.valueInner(expr));
  }

  /**
   * A value no place holds (a call's result) or a shared reborrow, coerced through shared references (`&&'a str` or
   * `&&'a String` to `&'a str`), is borrowed for the inner reference's region, not the outer one's.
   */
  private derefCoercedValue(expr: Expr, value: Value): Value {
    if (value === undefined) return value;
    const layout =
      derefCoercedLayout(this.annotations, expr, this.layout(value)) ??
      reborrowedPointeeLayout(this.annotations, expr, this.layout(value));
    if (!layout) return value;
    const inner = this.newVarWithLayout('{coerced}', layout);
    this.point({ uses: [value], defs: [inner] });
    return inner;
  }

  // code-gauge-allow functionNcss -- One case per kind of expression.
  private valueInner(expr: Expr): Value {
    switch (expr.kind) {
      case 'path':
      case 'field':
      case 'index': {
        const place = this.place(expr);
        return place ? this.read(place, expr.ty, expr.span) : undefined;
      }
      case 'unary': {
        if (expr.op === '*') return this.read(this.place(expr) as Place, expr.ty, expr.span);
        const operand = this.value(expr.operand);
        return this.annotations.operators.has(expr) ? this.operatorCall(expr, [operand]) : undefined;
      }
      case 'ref': {
        const place = this.placeOrTemp(expr.operand, expr.mutable);
        return this.borrow(place, expr.mutable, expr.span, expr.operand.ty).value;
      }
      case 'binary': {
        return this.binary(expr);
      }
      case 'assign':
      case 'compoundAssign': {
        this.assign(expr);
        return undefined;
      }
      case 'cast': {
        return this.cast(expr);
      }
      case 'try': {
        return this.tryExpr(expr);
      }
      case 'call': {
        return this.call(expr);
      }
      case 'methodCall': {
        return this.methodCall(expr);
      }
      case 'struct': {
        return this.structExpr(expr);
      }
      case 'tuple':
      case 'array':
      case 'arrayRepeat':
      case 'range': {
        return this.aggregateExpr(expr);
      }
      case 'block': {
        return this.block(expr);
      }
      case 'if': {
        return this.ifExpr(expr);
      }
      case 'match': {
        return this.match(expr);
      }
      case 'loop':
      case 'while':
      case 'for': {
        return this.loopExpr(expr);
      }
      case 'break':
      case 'continue':
      case 'return': {
        this.jump(expr);
        return undefined;
      }
      case 'closure': {
        return this.closure(expr);
      }
      case 'macro': {
        return this.macro(expr);
      }
      default: {
        return undefined;
      }
    }
  }

  private cast(expr: Extract<Expr, { kind: 'cast' }>): Value {
    const operand = this.value(expr.operand);
    const result = this.temp(expr.ty);
    this.store(operand, result);
    return result;
  }

  private aggregateExpr(expr: Extract<Expr, { kind: 'tuple' | 'array' | 'arrayRepeat' | 'range' }>): Value {
    switch (expr.kind) {
      case 'tuple': {
        return this.aggregate(
          expr.elems.map((elem) => this.value(elem)),
          expr.ty,
          tupleElem
        );
      }
      case 'array': {
        return this.aggregate(
          expr.elems.map((elem) => this.value(elem)),
          expr.ty,
          elementLayout
        );
      }
      case 'arrayRepeat': {
        const value = this.annotations.unevaluatedRepeatOperands.has(expr.value) ? undefined : this.value(expr.value);
        this.value(expr.count);
        return this.aggregate([value], expr.ty, elementLayout);
      }
      case 'range': {
        const values = [expr.start, expr.end].map((bound) => (bound ? this.value(bound) : undefined));
        return this.aggregate(values, expr.ty, (layout) => (layout.kind === 'adt' ? (layout.args[0] ?? NONE) : NONE));
      }
    }
  }

  private loopExpr(expr: Extract<Expr, { kind: 'loop' | 'while' | 'for' }>): Value {
    switch (expr.kind) {
      case 'loop': {
        return this.loop(expr.label, expr.ty, () => this.block(expr.body), expr.isBlock);
      }
      case 'while': {
        const pattern = expr.cond.kind === 'let' ? expr.cond.pattern : undefined;
        return this.loop(expr.label, undefined, () => {
          this.patternScope(pattern, expr.body, () => {
            const exit = this.condition(expr.cond);
            if (exit !== undefined) this.loops.at(-1)?.breaks.push(exit);
            this.block(expr.body);
          });
        });
      }
      case 'for': {
        return this.forLoop(expr);
      }
    }
  }

  // code-gauge-allow functionCognitiveComplexity -- Each kind of jump goes on at its own point.
  private jump(expr: Extract<Expr, { kind: 'break' | 'continue' | 'return' }>): void {
    const value = expr.kind !== 'continue' && expr.value ? this.value(expr.value) : undefined;
    if (expr.kind === 'return') {
      this.store(value, this.returnVar);
      this.endScopes(0);
      if (this.current !== undefined) this.exits.push(this.current);
    } else {
      const loop = this.findLoop(expr.label);
      if (expr.kind === 'break' && loop?.result !== undefined) this.store(value, loop.result);
      if (loop) this.endScopes(loop.scopeDepth);
      if (loop && this.current !== undefined) {
        if (expr.kind === 'break') loop.breaks.push(this.current);
        else this.graph.points[this.current].succ.push(loop.head);
      }
    }
    this.current = undefined;
  }

  private tryExpr(expr: Extract<Expr, { kind: 'try' }>): Value {
    const operand = this.value(expr.operand);
    // The error leaves the function.
    const at = this.point({ uses: operand === undefined ? [] : [operand] });
    relateReturnedError(
      this.outlives,
      expr.operand.ty,
      this.returnType,
      this.layout(operand),
      this.layout(this.returnVar)
    );
    this.endScopes(0);
    if (this.current !== undefined) this.exits.push(this.current);
    this.current = at;
    const result = this.temp(expr.ty);
    if (result === undefined) return undefined;
    this.point({ uses: operand === undefined ? [] : [operand], defs: [result] });
    const layout = this.layout(operand);
    relate(this.outlives, layout.kind === 'adt' ? (layout.args[0] ?? NONE) : layout, this.layout(result));
    return result;
  }

  private binary(expr: Extract<Expr, { kind: 'binary' }>): Value {
    if (expr.op === '&&' || expr.op === '||') {
      this.value(expr.left);
      const skip = this.current;
      this.value(expr.right);
      this.join([skip, this.current]);
      return undefined;
    }
    const byReference = borrowsComparisonOperands(expr);
    const operand = (e: Expr): Value => {
      const place = byReference ? this.place(e) : undefined;
      return place ? this.borrow(place, false, e.span, e.ty).value : this.value(e);
    };
    return this.operatorCall(expr, [operand(expr.left), operand(expr.right)]);
  }

  private operatorCall(expr: Expr, values: Value[]): Value {
    const result = this.callPoint(expr, values, []);
    relateOperatorOperands(
      { outlives: this.outlives, fresh: this.fresh, staticRegion: () => this.static() },
      this.solver,
      this.annotations.operators.get(expr),
      values.map((value) => this.layout(value)),
      this.layout(result)
    );
    return result;
  }

  private assign(expr: Extract<Expr, { kind: 'assign' | 'compoundAssign' }>): void {
    if (expr.kind === 'compoundAssign') {
      this.compoundAssign(expr);
      return;
    }
    const value = this.value(expr.value);
    const values = value === undefined ? [] : [value];
    const res = expr.target.kind === 'path' ? this.annotations.paths.get(expr.target) : undefined;
    if (res?.kind === 'discard') {
      this.point({ uses: values });
      return;
    }
    const place = this.place(expr.target, true);
    if (!place) {
      const target = this.value(expr.target);
      this.point({ uses: target === undefined ? values : [...values, target] });
      return;
    }
    const whole = place.proj.length === 0;
    const throughRef = place.proj.includes('*');
    const at = this.point({
      uses: throughRef ? [...values, place.root] : values,
      defs: whole ? [place.root] : [],
      accesses: [{ place, kind: 'write', span: expr.span }],
      kills: [place],
    });
    if (value !== undefined) this.storeDrop(at, place, { root: value, proj: [] });
    relate(this.outlives, this.layout(value), this.placeLayout(place));
  }

  private compoundAssign(expr: Extract<Expr, { kind: 'compoundAssign' }>): void {
    // An operator that a type implements (`String`'s `+=`) borrows its left operand before the right one is evaluated.
    const overloaded = this.annotations.compoundReceiverFirst(expr);
    const receiver = overloaded ? this.place(expr.target, true) : undefined;
    if (receiver) {
      const { value: target, loan } = this.borrow(receiver, true, expr.target.span, expr.target.ty, true);
      const operand = this.value(expr.value);
      this.point({
        uses: operand === undefined ? [target] : [target, operand],
        accesses: [{ place: loan.place, kind: 'deep', span: expr.span, activates: loan }],
      });
      if (this.current !== undefined) loan.activation = this.current;
      return;
    }
    const value = this.value(expr.value);
    const values = value === undefined ? [] : [value];
    const place = this.place(expr.target, true);
    if (!place) {
      const target = this.value(expr.target);
      this.point({ uses: target === undefined ? values : [...values, target] });
      return;
    }
    this.point({ uses: [...values, place.root], accesses: [{ place, kind: 'deep', span: expr.span }] });
  }

  private aggregate(parts: Value[], type: Type | undefined, part: (layout: Layout, index: number) => Layout): Value {
    const uses = parts.filter((v) => v !== undefined);
    const temp = this.temp(type);
    if (uses.length === 0 && temp === undefined) return undefined;
    this.point({ uses, defs: temp === undefined ? [] : [temp] });
    const layout = this.layout(temp);
    for (const [index, value] of parts.entries()) relate(this.outlives, this.layout(value), part(layout, index));
    return temp;
  }

  private structExpr(expr: Extract<Expr, { kind: 'struct' }>): Value {
    const res = this.annotations.paths.get(expr);
    const values = expr.fields.map((field) => this.value(field.value));
    const variant = res?.kind === 'ctor' ? res.variant : 0;
    const fields = res?.kind === 'ctor' ? res.def.variants[variant].fields : [];
    const indexes = expr.fields.map((field) => fields.findIndex((f) => f.name === field.name));
    const fieldOf = (layout: Layout, index: number): Layout => fieldLayout(layout, variant, index, () => this.static());
    const temp = this.aggregate(values, expr.ty, (layout, index) => fieldOf(layout, indexes[index]));
    if (!expr.base) return temp;
    const base = this.place(expr.base);
    if (!base) {
      this.store(this.value(expr.base), temp);
      return temp;
    }
    const given = new Set(expr.fields.map((field) => field.name));
    const rest = fields.flatMap((field, index) => (given.has(field.name) ? [] : [index]));
    const span = expr.base.span;
    const type = expr.ty && normalize(shallow(expr.ty));
    const subst = new Map(type?.kind === 'adt' ? type.def.params.map((param, index) => [param, type.args[index]]) : []);
    // A field that the update takes from the base is copied when its type is `Copy`, and moved otherwise.
    const accesses = rest.map((index): Access => {
      const kind = this.readKind(substitute(fields[index].type, subst));
      return { place: project(base, fields[index].name), kind, span };
    });
    this.point({ uses: [base.root], accesses });
    for (const index of rest) {
      relate(this.outlives, this.placeLayout(project(base, fields[index].name)), fieldOf(this.layout(temp), index));
    }
    return temp;
  }

  /** Evaluates a condition, returning the point from which the program goes on when it does not hold. */
  private condition(cond: Condition): number | undefined {
    if (cond.kind === 'expr') {
      this.value(cond.expr);
      return this.current;
    }
    const source = this.source(cond.value);
    // Matching reads the scrutinee.
    this.point({ uses: [source.root] });
    const otherwise = this.current;
    this.bind(cond.pattern, source);
    return otherwise;
  }

  private ifExpr(expr: Extract<Expr, { kind: 'if' }>): Value {
    const result = this.temp(expr.ty);
    const branch = (value: Value): void => {
      if (this.current !== undefined) this.store(value, result);
    };
    let otherwise: number | undefined;
    const pattern = expr.cond.kind === 'let' ? expr.cond.pattern : undefined;
    this.patternScope(pattern, expr.consequent, () => {
      otherwise = this.condition(expr.cond);
      branch(this.block(expr.consequent));
    });
    const consequent = this.current;
    this.current = otherwise;
    branch(expr.else ? this.value(expr.else) : undefined);
    this.join([consequent, this.current]);
    return result;
  }

  private match(expr: Extract<Expr, { kind: 'match' }>): Value {
    const source = this.source(expr.scrutinee);
    this.point({ uses: [source.root], accesses: [{ place: source, kind: 'read', span: expr.scrutinee.span }] });
    let start = this.current;
    const result = this.temp(expr.ty);
    const ends: (number | undefined)[] = [];
    for (const arm of expr.arms) {
      this.current = start;
      const failures: (number | undefined)[] = [];
      this.patternScope(arm.pattern, arm.body, () => {
        const reads = this.bind(arm.pattern, source);
        const held = arm.guard ? this.holdForGuard(guardLoans(arm.pattern, source, reads, this.fresh)) : [];
        this.guarded(arm.guard ?? [], arm.body, failures, () => {
          if (held.length > 0) this.point({ uses: held });
          const value = this.value(arm.body);
          if (this.current !== undefined) this.store(value, result);
        });
      });
      ends.push(this.current);
      if (arm.guard) {
        this.join([start, ...failures]);
        start = this.current;
      }
    }
    this.join(expr.arms.length === 0 ? [] : ends);
    return result;
  }

  /** Keeps a guard's borrows from where it starts until it holds, returning the variables to use there. */
  private holdForGuard(loans: Loan[]): Var[] {
    // These borrows make no access: rustc takes them before the bindings' own borrows, which they would conflict with.
    const held = loans.map(({ region }) =>
      this.newVarWithLayout('{guard}', { kind: 'ref', region, mutable: false, target: NONE })
    );
    if (loans.length > 0) this.point({ defs: held, gens: loans });
    return held;
  }

  /**
   * Evaluates a match guard's conditions in order, each `let` binding for the rest and the arm's body, collecting the
   * points from which the program goes on to the next arm when one does not hold.
   */
  private guarded(conds: Condition[], body: Expr, failures: (number | undefined)[], visit: () => void): void {
    const [cond, ...rest] = conds;
    if (!cond) {
      visit();
      return;
    }
    this.patternScope(cond.kind === 'let' ? cond.pattern : undefined, body, () => {
      failures.push(this.condition(cond));
      this.guarded(rest, body, failures, visit);
    });
  }

  private loop(label: string | undefined, type: Type | undefined, body: () => void, isBlock = false): Value {
    const head = this.graph.newPoint();
    if (this.current !== undefined) this.graph.points[this.current].succ.push(head);
    this.current = head;
    const frame: LoopFrame = {
      label,
      isBlock,
      head,
      breaks: [],
      result: this.temp(type),
      scopeDepth: this.scopes.length,
    };
    this.loops.push(frame);
    body();
    if (this.current !== undefined) this.graph.points[this.current].succ.push(head);
    this.loops.pop();
    this.join(frame.breaks);
    return frame.result;
  }

  private forLoop(expr: Extract<Expr, { kind: 'for' }>): Value {
    const iterable = this.value(expr.iterable);
    const iterator = this.newVarWithLayout('{iter}', this.layout(iterable));
    this.store(iterable, iterator);
    const loop = this.annotations.loops.get(expr)!;
    return this.loop(expr.label, undefined, () => {
      const item = this.temp(loop.item);
      this.point({ uses: [iterator], defs: item === undefined ? [] : [item] });
      relateIteratorItem(
        { fresh: this.fresh, outlives: this.outlives, staticRegion: () => this.static() },
        loop.from,
        this.layouts[iterator],
        this.layout(item)
      );
      if (this.current !== undefined) this.loops.at(-1)?.breaks.push(this.current);
      this.patternScope(expr.pattern, expr.body, () => {
        this.bind(expr.pattern, this.valuePlace(item));
        this.block(expr.body);
      });
    });
  }

  private findLoop(label: string | undefined): LoopFrame | undefined {
    for (let index = this.loops.length - 1; index >= 0; index--) {
      const loop = this.loops[index];
      if (label === undefined ? !loop.isBlock : loop.label === label) return loop;
    }
    return undefined;
  }

  // code-gauge-allow functionCognitiveComplexity -- A call defines the result layout and relates it to its borrowed inputs.
  private call(expr: Extract<Expr, { kind: 'call' }>): Value {
    const res = expr.callee.kind === 'path' ? this.annotations.paths.get(expr.callee) : undefined;
    const fn = res?.kind === 'fn' ? res.fn : undefined;
    let callee: Value;
    if (res?.kind !== 'fn' && res?.kind !== 'ctor') {
      const place = this.place(expr.callee);
      const kind = this.annotations.callKinds.get(expr);
      const access = kind === 'FnMut' ? 'deep' : kind === 'FnOnce' ? this.readKind(expr.callee.ty) : 'read';
      callee = place ? this.read(place, expr.callee.ty, expr.callee.span, access) : this.value(expr.callee);
    }
    const args = expr.args.map((arg) => this.value(arg));
    const result = this.callPoint(expr, [callee, ...args], []);
    const results = this.layout(result);
    const inputs = args.map((arg) => this.layout(arg));
    if (res?.kind === 'fn') this.relateCall(res.fn, res.typeArgs, inputs, results);
    else if (res?.kind === 'ctor') {
      for (const [index, input] of inputs.entries()) {
        relate(
          this.outlives,
          input,
          fieldLayout(results, res.variant, index, () => this.static())
        );
      }
    } else this.applyClosure(this.layout(callee), inputs, results, { calleeType: expr.callee.ty });
    if (fn && normalize(shallow(fn.ret)).kind === 'never') this.current = undefined;
    return result;
  }

  private callPoint(expr: Expr, inputs: Value[], accesses: Access[]): Value {
    const result = this.temp(expr.ty);
    const uses = inputs.filter((v) => v !== undefined);
    this.point({ uses, defs: result === undefined ? [] : [result], accesses });
    return result;
  }

  private methodCall(expr: Extract<Expr, { kind: 'methodCall' }>): Value {
    const method = this.annotations.methods.get(expr);
    const { receiver, activation, target } = this.receiver(expr, method);
    const args = expr.args.map((arg) => this.value(arg));
    const accesses: Access[] = [];
    if (activation) accesses.push({ place: activation.place, kind: 'deep', span: expr.span, activates: activation });
    const result = this.callPoint(expr, [receiver, ...args], accesses);
    const stored = method && storedElement(method, args);
    if (target && stored && this.current !== undefined) this.storeDrop(this.current, target, stored);
    if (activation && this.current !== undefined) activation.activation = this.current;
    const inputs = [receiver, ...args].map((v) => this.layout(v));
    if (method) this.relateCall(method.fn, method.typeArgs, inputs, this.layout(result));
    else this.applyClosure(NONE, inputs, this.layout(result));
    if (method && normalize(shallow(method.fn.ret)).kind === 'never') this.current = undefined;
    return result;
  }

  /** A method's receiver after its adjustment: autoref borrows it, and `&mut` references (also by value) reborrow. */
  private receiver(
    expr: Extract<Expr, { kind: 'methodCall' }>,
    method: MethodRes | undefined
  ): { receiver: Value; activation?: Loan; target?: Place } {
    const { receiver } = expr;
    if (!method) return { receiver: this.value(receiver) };
    const { derefs, autoref } = method.receiver;
    const targetType = typeAfter(receiver.ty, derefs);
    const iteratorReborrow = method.fn.selfMode === 'value' && reborrowsIterator(derefs, targetType);
    const stored = this.place(receiver, method.fn.selfMode === 'mutRef');
    if (!stored && autoref === 'none' && method.fn.selfMode !== 'mutRef' && !iteratorReborrow) {
      return { receiver: this.value(receiver) };
    }
    const place = stored ?? this.valuePlace(this.value(receiver));
    const target: Place = { root: place.root, proj: [...place.proj, ...derefSteps(derefs)] };
    if (autoref !== 'none') {
      if (!stored && !target.proj.includes('*')) this.trackTemporary(place, receiver, autoref === 'mut');
      // A method of the type itself borrows it in two phases; one reached through `Deref` (a slice's) does not.
      const twoPhase = autoref === 'mut' && !derefs.includes('own');
      const { value, loan } = this.borrow(target, autoref === 'mut', receiver.span, targetType, twoPhase);
      return { receiver: value, activation: twoPhase ? loan : undefined, target };
    }
    if (iteratorReborrow) {
      return { receiver: this.iteratorReborrow(target, receiver.span, targetType), target };
    }
    if ((method.fn.selfMode === 'mutRef' || method.fn.selfMode === 'value') && isMutableReference(targetType)) {
      const { value, loan } = this.borrow(project(target, '*'), true, receiver.span, refTarget(targetType), true);
      return { receiver: value, activation: loan, target: project(target, '*') };
    }
    return { receiver: this.read(target, targetType, receiver.span) };
  }

  /**
   * Relates a call's inputs (the receiver first) and result as the callee's signature says: each lifetime and type
   * parameter stands for regions of its own, which the inputs outlive and which outlive the result.
   */
  private relateCall(fn: FnDef, typeArgs: readonly Type[], inputs: Layout[], result: Layout): void {
    const signature = new SignatureInstance(
      fn,
      typeArgs,
      this.fresh,
      this.outlives,
      () => this.static(),
      (sup, sub) => this.graph.itemBounds.push([sup, sub])
    );
    signature.bindInputs(inputs);
    signature.bindOutput(result, inputs);
    relateArrayBorrow(
      this.outlives,
      fn,
      typeArgs,
      inputs[0],
      fieldLayout(result, 0, 0, () => this.static())
    );
    signature.relateBounds((callee, args, ret, higherRanked, higherRankedResult, higherRankedEscape) =>
      this.applyClosure(callee, args, ret, { higherRanked, higherRankedResult, higherRankedEscape })
    );
  }

  /**
   * Relates the arguments and the result of a call of a closure (or of what a type parameter or a trait object for one
   * stands for): as its summary says for a closure of this function, conservatively otherwise.
   */
  private applyClosure(
    callee: Layout,
    args: Layout[],
    result: Layout,
    {
      higherRanked = [],
      calleeType,
      higherRankedResult = new Set(),
      higherRankedEscape,
    }: {
      higherRanked?: boolean[];
      calleeType?: Type;
      higherRankedResult?: ReadonlySet<RVar>;
      higherRankedEscape?: boolean[];
    } = {}
  ): void {
    // A callee known only by a closure bound relates them as the bound says.
    const regions = { fresh: this.fresh, outlives: this.outlives, staticRegion: () => this.static() };
    if (relateCallThroughBound(calleeType, callee, args, result, regions)) return;
    const closure = callee.kind === 'opaque' ? callee.closure : undefined;
    const summary = closure && this.shared.summaries.get(closure);
    if (!closure || !summary || callee.kind !== 'opaque') {
      relateOpaqueCall(this.outlives, callee, args, result, higherRanked);
      return;
    }
    const call = {
      args,
      result,
      captureLoan: (local: LocalVar): RVar => this.captureRegions.get(closure)?.get(local) ?? callee.region,
      higherRanked,
      higherRankedResult,
      higherRankedEscape,
      captured: (local: LocalVar, region: number): RVar | undefined =>
        this.reaches(local) ? this.graph.varRegions[this.varOf(local)][region] : callee.region,
    };
    relateSummaryCall(closure, summary, call, regions, this.shared.errors);
  }

  /** Relates a returned closure as its callers call it, by the `impl Fn` bound it is returned as. */
  private callReturnedClosure(layout: Layout, bounds: TraitRef[]): void {
    const sig = bounds.find((bound) => bound.fnSig)?.fnSig;
    if (!sig) return;
    const regions = { fresh: this.fresh, outlives: this.outlives, staticRegion: () => this.static() };
    const { args, result, ...facts } = returnedClosureCall(sig, regions);
    this.applyClosure(layout, args, result, facts);
  }

  /** Whether this body has the variable of its own, or captures it, rather than reaching it through a closure. */
  private reaches(local: LocalVar): boolean {
    return local.owner === this.context || this.context.captures.includes(local);
  }

  /** A closure borrows, or moves, the places it captures when it is created, and holds them while it lives. */
  // code-gauge-allow functionNcss -- Follows rustc's capture modes case by case.
  // code-gauge-allow functionCognitiveComplexity -- A closure builds a loan summary from its captures and borrowed results.
  private closure(expr: Extract<Expr, { kind: 'closure' }>): Value {
    const info = this.annotations.closures.get(expr);
    const type = expr.ty && normalize(shallow(expr.ty));
    if (!info || !type) return undefined;
    const { context, signature } = info;
    const body = new LoanBuilder(this.annotations, this.solver, context, this.shared);
    const params = expr.params.map((param, index) => ({ pattern: param.pattern, type: signature.params[index] }));
    const end = expr.body.kind === 'block' ? { row: expr.body.endRow, col: 0 } : expr.body.span;
    const paramVars = body.build(params, expr.body, signature.ret, end);
    this.shared.summaries.set(signature, body.summarize(paramVars, expr, info.expectedSignature));
    const temp = this.newVar('{closure}', type);
    const closureRegion = (this.layouts[temp] as Layout & { kind: 'opaque' }).region;
    const uses: Var[] = [];
    const accesses: Access[] = [];
    const gens: Loan[] = [];
    const byLocal = new Map<LocalVar, RVar>();
    this.captureRegions.set(signature, byLocal);
    context.reborrowedCaptures = new Set();
    for (const local of context.captures) {
      const projections = context.projectedCaptures?.get(local) ?? [];
      if (projections.length === 0) continue;
      const root = this.varOf(local);
      const region = this.fresh();
      byLocal.set(local, region);
      this.outlives(region, closureRegion);
      uses.push(root);
      const captureType = normalize(shallow(local.type));
      const reborrow =
        captureType.kind === 'ref' && projections.every(({ proj, mode }) => mode !== 'value' && proj[0] === '*');
      if (reborrow) context.reborrowedCaptures.add(local);
      for (const { proj, type, mode } of projections) {
        const place: Place = { root, proj };
        outlivesAll(this.outlives, this.placeLayout(reborrow ? { root, proj: [] } : place), region);
        if (mode === 'value') {
          accesses.push({ place, kind: this.readKind(type), span: expr.span });
          continue;
        }
        const mutable = mode === 'mut';
        gens.push({ place, mutable, region, span: expr.span, point: -1, captured: true });
        accesses.push({ place, kind: mutable ? 'deep' : 'read', span: expr.span });
      }
    }
    this.point({ uses, defs: [temp], accesses, gens });
    return temp;
  }

  private summarize(
    paramVars: Var[],
    closure: Extract<Expr, { kind: 'closure' }>,
    expectedSignature: boolean
  ): ClosureSummary {
    const { varRegions } = this.graph;
    const captures = this.context.captures.map((local): [LocalVar, RVar[]] => [local, varRegions[this.varOf(local)]]);
    const loans = this.graph.points
      .flatMap((point) => point.gens)
      .filter((loan) => {
        const local = this.locals.get(loan.place.root);
        return local !== undefined && this.context.captures.includes(local) && !this.borrowsThroughShared(loan.place);
      });
    const body = {
      outlives: this.graph.outlives,
      ret: varRegions[this.returnVar],
      params: paramVars.map((v) => varRegions[v]),
      captures,
      span: closure.body.span,
    };
    const escaping = loans.find(
      (loan) =>
        this.holdsCapturedPlace(loan.place) &&
        summarizeClosure({ ...body, captureLoans: [[this.locals.get(loan.place.root)!, loan.region]] }).captures
          .length > 0
    );
    if (escaping) {
      const name = this.locals.get(escaping.place.root)?.name;
      this.shared.errors.push({
        span: body.span,
        message:
          closure.body.kind === 'closure' && closure.body.isAsync === 'fn'
            ? '自身が持つ値を Future に貸し出す async クロージャーは、この採点環境では使えません。'
            : `クロージャーが持っている ${name} を借りた参照は、クロージャーの外へ返せません（呼び出しが終わると、その借用は使えなくなります）。`,
      });
    }
    const annotated = expectedSignature || closure.isAsync ? [] : closure.params;
    return checkAnnotatedParams(
      summarizeClosure({
        ...body,
        captureLoans: loans.map((loan) => [this.locals.get(loan.place.root)!, loan.region]),
      }),
      { params: annotated, layouts: paramVars.map((v) => this.layouts[v]), staticRegion: this.staticRegion },
      this.shared.errors
    );
  }

  /**
   * Whether the closure holds the place itself, moved in, or a mutable borrow of it, which a reference the body
   * returns cannot outlive (rustc's "captured variable cannot escape `FnMut` closure body"), unlike a shared borrow.
   */
  private holdsCapturedPlace(place: Place): boolean {
    const local = this.locals.get(place.root);
    const projections = (local && this.context.projectedCaptures?.get(local)) ?? [];
    return projections.some(
      ({ proj, mode }) => mode !== 'ref' && proj.every((part, index) => place.proj[index] === part)
    );
  }

  /**
   * Whether a place is behind a shared reference the variable holds, so that borrowing it borrows what the reference
   * points to, as the reference's own regions say, not what a closure capturing the variable holds.
   */
  private borrowsThroughShared(place: Place): boolean {
    const deref = place.proj.indexOf('*');
    if (deref === -1) return false;
    const layout = this.placeLayouts(place)[deref];
    return layout.kind === 'ref' && !layout.mutable;
  }

  /** Formatting macros borrow each argument until they have formatted them all. */
  private formatArgs(format: FormatArgs | undefined): Var[] {
    return (format?.args ?? []).flatMap((arg) => {
      const place = this.place(arg);
      const value = place ? this.borrow(place, false, arg.span, arg.ty).value : this.value(arg);
      return value === undefined ? [] : [value];
    });
  }

  // code-gauge-allow functionNcss -- One case per macro.
  private macro(expr: Extract<Expr, { kind: 'macro' }>): Value {
    const { macro } = expr;
    switch (macro.kind) {
      case 'print':
      case 'format': {
        this.point({ uses: this.formatArgs(macro.format) });
        return undefined;
      }
      case 'panic': {
        this.point({ uses: this.formatArgs(macro.format) });
        this.current = undefined;
        return undefined;
      }
      case 'write': {
        this.writeMacro(macro.target, macro.format, expr.span);
        return undefined;
      }
      case 'assert': {
        const value = this.value(macro.cond);
        this.assertion(value === undefined ? [] : [value], macro.format, false);
        return undefined;
      }
      case 'assertEq': {
        const operands = this.formatArgs({ pieces: [], args: [macro.left, macro.right], span: expr.span });
        this.assertion(operands, macro.format, true);
        return undefined;
      }
      case 'vec': {
        const values = macro.elems.map((elem) => this.value(elem));
        return this.aggregate(values, expr.ty, elementLayout);
      }
      case 'vecRepeat': {
        const value = this.value(macro.value);
        this.value(macro.count);
        return this.aggregate([value], expr.ty, elementLayout);
      }
      case 'matches': {
        let unmatched: number | undefined;
        this.patternScope(macro.pattern, expr, () => {
          unmatched = this.condition({ kind: 'let', pattern: macro.pattern, value: macro.value, span: expr.span });
        });
        this.join([unmatched, this.current]);
        return undefined;
      }
      case 'dbg': {
        const values = macro.args.map((arg) => this.value(arg));
        if (values.length === 1) return values[0];
        return this.aggregate(values, expr.ty, tupleElem);
      }
    }
  }

  /**
   * An assertion checks its operands, and formats its message only where it fails and panics. That panic also shows
   * the operands that `assert_eq!` borrowed, so those stay borrowed while the message is evaluated.
   */
  private assertion(operands: Var[], format: FormatArgs | undefined, borrowed: boolean): void {
    this.point({ uses: operands });
    if (!format) return;
    const passed = this.current;
    this.point({ uses: borrowed ? [...this.formatArgs(format), ...operands] : this.formatArgs(format) });
    this.current = passed;
  }

  /** `write!(f, ..)` calls `f.write_fmt(..)`, which borrows `f` (or what it refers to) in two phases. */
  private writeMacro(targetExpr: Expr, format: FormatArgs | undefined, span: Span): void {
    const place = this.place(targetExpr, true);
    if (!place) {
      const value = this.value(targetExpr);
      const args = this.formatArgs(format);
      this.point({ uses: value === undefined ? args : [value, ...args] });
      return;
    }
    const { derefs, type } = this.annotations.writers.get(targetExpr)!;
    const target: Place = { root: place.root, proj: [...place.proj, ...derefSteps(derefs)] };
    const { value, loan } = this.borrow(target, true, targetExpr.span, type, true);
    const args = this.formatArgs(format);
    this.point({ uses: [value, ...args], accesses: [{ place: loan.place, kind: 'deep', span, activates: loan }] });
    if (this.current !== undefined) loan.activation = this.current;
  }

  private isCopy(type: Type | undefined): boolean {
    if (!type) return true;
    return this.solver.isCopy(resolve(type, true));
  }
}
