import type { ExecutionBudget } from '../interpreter/limits';
import type { Block, Expr, Pattern, Span } from './ast';
import { forEachDirect } from './astWalk';
import type { Known } from './constLint';
import { normalize } from './infer';
import type { ProjectedCapture } from './loanCaptures';
import { isBuiltin, shallow } from './types';
import type { AdtDef, ClosureType, ConstDef, DerefKind, FnDef, TraitRef, Type, TypeParam } from './types';

export interface LocalVar {
  name: string;
  mutable: boolean;
  type: Type;
  slot: number;
  span: Span;
  owner: FnContext;
  isSelf?: boolean;
  mode: 'move' | 'ref' | 'refMut';
  patternRef?: 'ref' | 'refMut';
}

export interface LocalScope {
  bindings: Map<string, LocalVar>;
  locals: LocalVar[];
}

export function localScope(): LocalScope {
  return { bindings: new Map(), locals: [] };
}

export interface FnContext {
  name: string;
  locals: LocalVar[];
  slotCount: number;
  /** The variables of enclosing functions a closure uses, in the order of its captures. */
  captures: LocalVar[];
  parent: FnContext | undefined;
  isClosure: boolean;
  isAtomic: boolean;
  isMove: boolean;
  closureKind: 'Fn' | 'FnMut' | 'FnOnce';
  inlineConstSpan?: Span;
  /** For a closure, the captured variables it moves out, which it captures by value even without `move`. */
  movedCaptures?: LocalVar[];
  projectedCaptures?: Map<LocalVar, ProjectedCapture[]>;
  ignoredCapturePaths?: Map<LocalVar, string[]>;
  awaitLocals?: Map<Block, LocalVar[]>;
  reborrowedCaptures?: Set<LocalVar>;
}

export function recordAwaitLocals(fn: FnContext, scopes: LocalScope[], block: Block, budget: ExecutionBudget): void {
  const locals: LocalVar[] = [];
  for (const scope of scopes) {
    budget.spend(1 + scope.locals.length);
    for (const local of scope.locals) {
      if (local.owner === fn) locals.push(local);
    }
  }
  (fn.awaitLocals ??= new Map()).set(block, locals);
}

export type PathRes =
  | { kind: 'local'; local: LocalVar }
  /** A captured variable of an enclosing function, by its index among the closure's captures. */
  | { kind: 'capture'; local: LocalVar; index: number }
  | { kind: 'fn'; fn: FnDef; typeArgs: Type[] }
  | { kind: 'ctor'; def: AdtDef; variant: number; typeArgs: Type[] }
  | { kind: 'const'; def: ConstDef; type: Type; typeArgs: Type[] }
  | { kind: 'builtinConst'; type: Type; name: string }
  /** `_` on the left of an assignment. */
  | { kind: 'discard' }
  | { kind: 'constParam'; param: TypeParam; type: Type };

/** How a method call reaches its receiver: through derefs, then by reference or by value. */
export interface ReceiverAdjust {
  /** The derefs from the receiver expression's type, each of a reference (`ref`/`mutRef`) or of an owner. */
  derefs: DerefKind[];
  autoref: 'none' | 'ref' | 'mut';
  /** A receiver used as the iterator it makes: a range, or a type parameter bounded by `Iterator` or `IntoIterator`. */
  asIter: boolean;
}

export interface MethodRes {
  fn: FnDef;
  /** The types of `fn.params`, in order. */
  typeArgs: Type[];
  receiver: ReceiverAdjust;
}

export interface FieldRes {
  union?: Extract<Type, { kind: 'adt' }>;
  derefs: DerefKind[];
  index: number;
  /** `Range`'s fields live on a `RangeValue`. */
  range: boolean;
}

export type Coercion =
  /** References that reach the same value: `&String` → `&str`, `&Box<T>` → `&T`, `&&T` → `&T`. */
  | { kind: 'deref'; derefs: DerefKind[]; fromMut: boolean; toStr: boolean }
  /**
   * `shared`: an `Rc` or `Arc` becomes one of a trait object, sharing its counts; `throughCell`: the trait object is in a
   * `RefCell` or a lock the pointer holds.
   */
  | { kind: 'dyn'; type: Type; mutable: boolean; trait: TraitRef; shared?: boolean; throughCell?: boolean }
  | { kind: 'intoIter'; from: Type }
  | { kind: 'rawPtr' };

export interface IndexRes {
  /** `user`: a type with an impl of `Index` (and `IndexMut`) that the program writes. */
  container: 'slice' | 'str' | 'map' | 'vecDeque' | 'user';
  call?: { fn: FnDef; typeArgs: [Type, Type] };
  range: boolean;
  /** Whether a library type's `Index` impl indexes it (a `Vec`), whose panics report the `[`'s position. */
  overloaded: boolean;
  derefs: DerefKind[];
}

export interface TryRes {
  kind: 'result' | 'option';
  /** The conversion `?` applies to an error: `From::from` from the error's type to the function's. */
  errorFrom: Type | undefined;
  errorTo: Type | undefined;
}

export interface ClosureInfo {
  signature: ClosureType;
  context: FnContext;
  params: LocalVar[];
  /** Whether the closure takes its signature from where it is written (a bound, a typed binding), as rustc does. */
  expectedSignature: boolean;
}

export interface OperatorRes {
  fn: FnDef;
  typeArgs: Type[];
  boundSignature?: { params: TypeParam[]; inputs: Type[]; output: Type };
}

/** What the type checker learned about a function body, which the borrow checker and the compiler read. */
export class Annotations {
  readonly paths = new Map<Expr | Pattern, PathRes>();
  readonly inlineConstants = new Map<Block, FnContext>();
  readonly constPatterns = new Map<Pattern, Known | undefined>();
  readonly unevaluatedRepeatOperands = new Set<Expr | Pattern>();
  readonly functionInitializers = new Map<Expr, LocalVar | undefined>();
  /** The initializer of each variable a `let` binds as its whole pattern. */
  readonly letInitializers = new Map<LocalVar, Expr>();
  readonly methods = new Map<Expr, MethodRes>();
  /** Operators on types whose impls of the operator traits (`Add`, `Neg`, `AddAssign`, ...) the program writes. */
  readonly operators = new Map<Expr, OperatorRes>();
  readonly fields = new Map<Expr, FieldRes>();
  readonly coercions = new Map<Expr, Coercion>();
  readonly indexes = new Map<Expr, IndexRes>();
  readonly writers = new Map<Expr, { type: Type; derefs: DerefKind[] }>();
  readonly tries = new Map<Expr, TryRes>();
  readonly closures = new Map<Expr, ClosureInfo>();
  readonly bindings = new Map<Pattern, LocalVar>();
  readonly reborrows = new Map<Expr, boolean>();
  /** For a call through a variable or a field that holds a closure, the closure trait it uses. */
  readonly callKinds = new Map<Expr, ClosureType['kind']>();
  /** `for` loops: the element type and how the iterable becomes an iterator. */
  readonly loops = new Map<Expr, { item: Type; from: Type }>();

  isConstantRepeatOperand(expr: Expr): boolean {
    if (expr.kind === 'block') return expr.isConst === true;
    const path = this.paths.get(expr);
    return path?.kind === 'const' && !path.def.ast.isStatic;
  }

  markUnevaluatedRepeatOperand(expr: Expr, budget: ExecutionBudget): void {
    budget.spend();
    if (this.unevaluatedRepeatOperands.has(expr)) return;
    this.unevaluatedRepeatOperands.add(expr);
    forEachDirect(expr, (child) => this.markUnevaluatedRepeatOperand(child, budget));
  }

  compoundReceiverFirst(expr: Expr & { kind: 'compoundAssign' }): boolean {
    const type = expr.target.ty;
    return this.operators.has(expr) || (type !== undefined && isBuiltin(normalize(shallow(type)), 'String'));
  }
}
