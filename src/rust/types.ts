// code-gauge-allow-file fileNcss -- Defines Rust types, their substitutions and their shared structural operations.
import type { ConstItem, FieldAst, FnItem, Span } from './ast';
import type { Module } from './items';

/** The maximum nesting of trait goals, including the associated equalities used to resolve a goal. */
export const MAX_TRAIT_DEPTH = 64;

export type DerefKind = 'ref' | 'mutRef' | 'own' | 'user';

export type IntName = 'i8' | 'i16' | 'i32' | 'i64' | 'i128' | 'isize' | 'u8' | 'u16' | 'u32' | 'u64' | 'u128' | 'usize';
export type FloatName = 'f32' | 'f64';

export type Type =
  | { kind: 'int'; name: IntName }
  | { kind: 'float'; name: FloatName }
  | { kind: 'bool' }
  | { kind: 'char' }
  | { kind: 'str' }
  | { kind: 'never' }
  | { kind: 'tuple'; elems: Type[] }
  /**
   * `lenType`: for an array whose length is a const parameter (`[T; N]`) or not inferred yet, that parameter or
   * variable, while `len` is -1; once it is a `ConstValue`, the length is `len`.
   */
  | { kind: 'array'; elem: Type; len: number; lenType?: Type }
  | { kind: 'slice'; elem: Type }
  | { kind: 'ref'; mutable: boolean; target: Type; lifetime?: string }
  | { kind: 'adt'; def: AdtDef; args: Type[]; lifetimes?: string[] }
  | { kind: 'param'; param: TypeParam }
  | { kind: 'var'; v: TypeVar }
  | {
      kind: 'fn';
      params: Type[];
      ret: Type;
      item?: FnDef | VariantDef;
      isUnsafe?: boolean;
      boundLifetimes?: string[];
    }
  | { kind: 'closure'; closure: ClosureType }
  | {
      kind: 'dyn';
      trait: TraitRef;
      autoTraits?: TraitDef[];
      objectLifetime?: 'static' | 'reference';
      lifetime?: string;
    }
  | { kind: 'opaque'; opaque: OpaqueType };

export interface TypeVar {
  id: number;
  binding: Type | undefined;
  /** An integer or float literal's variable, which only a type of that kind may bind and which has a default. */
  literal: 'int' | 'float' | undefined;
  fallback?: Type;
}

export interface TypeParam {
  name: string;
  id: number;
  bounds: TraitRef[];
  defaultType?: Type;
  isSelf?: boolean;
  /** For a const parameter (`const N: usize`), its type as written, which makes it a value in expressions. */
  constType?: () => Type;
  maybeUnsized?: boolean;
  outlives?: string[];
  /**
   * The `'static` an associated type's declaration bounds it by, for the parameter a signature's `T::R` stands as:
   * the trait solver takes it as `'static`, while its region stays its own, which `t.get()` of type `T::R` shares.
   */
  outlivesStatic?: true;
}

export interface ClosureType {
  id: number;
  params: Type[];
  ret: Type;
  /** The closure trait the closure implements: `FnOnce` when it moves a capture out, `FnMut` when it mutates one. */
  kind: 'Fn' | 'FnMut' | 'FnOnce';
  /** Where an `FnOnce` closure first moves a capture out, which rustc reports when it needs `Fn` or `FnMut`. */
  movedAt?: { name: string; span: Span };
  span?: Span;
  /** How the closure captures each variable, which decides whether it is `Copy` and `Clone`. */
  captures?: { type: Type; mode: 'ref' | 'mut' | 'value' }[];
  /**
   * Present while a captured variable's type is not inferred yet, which leaves open whether using it moves it: `kind`
   * can still rise to `FnOnce` and a `ref` capture can still become `value`. Holds what to update once it is settled.
   */
  unsettled?: (() => void)[];
}

export function settleClosure(closure: ClosureType): void {
  const dependents = closure.unsettled ?? [];
  closure.unsettled = undefined;
  for (const update of dependents) update();
}

export interface OpaqueType {
  id: number;
  args: Type[];
  bounds: TraitRef[];
  /** The lifetimes its bounds write (`+ 'a`), which the hidden type outlives. */
  outlives: string[];
  hidden: Type | undefined;
  method?: FnDef;
}

export interface FieldDef {
  name: string;
  type: Type;
  visibleWithin: Module | undefined;
  span: Span;
}

export interface VariantDef {
  name: string;
  index: number;
  shape: 'named' | 'tuple' | 'unit';
  fields: FieldDef[];
  discriminant: bigint;
}

export type BuiltinAdt =
  | 'Bound'
  | 'String'
  | 'Vec'
  | 'HashMap'
  | 'HashSet'
  | 'BTreeMap'
  | 'BTreeSet'
  | 'VecDeque'
  | 'BinaryHeap'
  | 'Box'
  | 'Option'
  | 'Result'
  | 'Ordering'
  | 'Reverse'
  | 'Turtle'
  | 'Iter'
  | 'Range'
  | 'RangeInclusive'
  | 'RangeFrom'
  | 'RangeTo'
  | 'RangeToInclusive'
  | 'RangeFull'
  | 'CaseIter'
  | 'ControlFlow'
  | 'EscapeDefault'
  | 'EscapeUnicode'
  | 'PathDisplay'
  | 'ParseError'
  | 'Unsigned'
  | 'Signed'
  | 'Indexed'
  | 'TryFromError'
  | 'CharTryFromError'
  | 'TryFromCharError'
  | 'IterItem'
  | 'IterShape'
  | 'IterTarget'
  | 'IntoItem'
  | 'IntoShape'
  | 'Formatter'
  | 'FmtError'
  | 'IoError'
  | 'Stdout'
  | 'StdoutLock'
  | 'Stderr'
  | 'StderrLock'
  | 'ParseIntError'
  | 'IntErrorKind'
  | 'ParseFloatError'
  | 'ParseBoolError'
  | 'ParseCharError'
  | 'TryFromIntError'
  | 'TryFromSliceError'
  | 'Utf8Error'
  | 'FromUtf8Error'
  | 'Entry'
  | 'OccupiedEntry'
  | 'Infallible'
  /** `<Self as Trait>::Name`, an associated type, whose arguments are `Self` and then the trait's arguments. */
  | 'Projection'
  | 'Rc'
  | 'Weak'
  | 'RefCell'
  | 'Ref'
  | 'RefMut'
  | 'Cell'
  | 'ConstPtr'
  | 'MutPtr'
  | 'ConstValue'
  | 'Stdin'
  | 'StdinLock'
  | 'BufReader'
  | 'BufWriter'
  | 'File'
  | 'OpenOptions'
  | 'Metadata'
  | 'Path'
  | 'PathBuf'
  | 'IoErrorKind'
  | 'Arc'
  | 'Mutex'
  | 'MutexGuard'
  | 'RwLock'
  | 'RwLockReadGuard'
  | 'RwLockWriteGuard'
  | 'Sender'
  | 'SendError'
  | 'RecvError'
  | 'PoisonError'
  | 'TryLockError'
  | 'TryRecvError'
  | 'Receiver'
  | 'JoinHandle'
  | 'ScopedJoinHandle'
  | 'Thread'
  | 'Duration'
  | 'ThreadScope'
  | 'Pin'
  | 'AsyncFuture'
  | 'Ready'
  | 'Context'
  | 'Waker'
  | 'Poll'
  | 'Condvar'
  | 'CStr';

export type SelfWrapper = 'Box' | 'Rc' | 'Arc' | 'Pin';

export interface AdtDef {
  name: string;
  /** The path learners know the type by, for messages (`std::collections::HashMap`). */
  path: string;
  kind: 'struct' | 'enum';
  params: TypeParam[];
  /** A struct's single variant, or an enum's variants. */
  variants: VariantDef[];
  writtenFields?: readonly FieldAst[];
  derives: Set<string>;
  span: Span;
  builtin?: BuiltinAdt;
  lifetimeParams?: string[];
  lifetimeBounds?: { name: string; outlives: string[] }[];
  module?: unknown;
  defaultVariant?: number;
  isUnion?: boolean;
  /** A struct with `#[repr(C)]`, whose fields stay in declaration order. */
  isReprC?: boolean;
  /** A struct or single-variant enum with `#[repr(transparent)]`. */
  isReprTransparent?: boolean;
  /** A `#[repr]` that changes the layout in a way this environment does not compute (`packed`, an enum's `i16`). */
  reprAdjustsLayout?: 'enumTag' | 'alignment';
  projection?: { trait: TraitDef; name: string };
}

export interface TypePredicate {
  type: Type;
  bound: TraitRef;
}

export interface AssocTypeDef {
  outerPredicates?: TypePredicate[];
  name: string;
  /** The bounds every impl's type for it must meet, with `Self` the implementing type. */
  bounds: TraitRef[];
  projection: AdtDef;
  /** The type parameters of a generic associated type, whose arguments follow the trait's in a projection. */
  params: TypeParam[];
  /** Declared `?Sized`, so a projection of it may be `str` or a slice. */
  maybeUnsized?: boolean;
  /** The lifetimes its declaration bounds it by (`type R: 'static;`), which every projection of it outlives. */
  outlives: string[];
}

export interface TraitDef {
  isUnsafe?: boolean;
  name: string;
  path: string;
  span?: Span;
  params: TypeParam[];
  self: TypeParam;
  methods: Map<string, FnDef>;
  supertraits: TraitRef[];
  builtin?: string;
  module?: unknown;
  assocTypes: Map<string, AssocTypeDef>;
  consts: Map<string, ConstDef>;
  lifetimes: string[];
  lifetimeBounds?: { name: string; outlives: string[] }[];
}

export interface TraitRef {
  lifetimes?: string[];
  boundLifetimes?: string[];
  trait: TraitDef;
  args: Type[];
  fnSig?: { params: Type[]; ret: Type };
  item?: Type;
  assoc?: ReadonlyMap<string, Type>;
}

export interface ImplDef {
  traitLifetimeArgs?: string[];
  params: TypeParam[];
  trait: TraitRef | undefined;
  selfType: Type;
  methods: Map<string, FnDef>;
  consts: Map<string, ConstDef>;
  /** The associated types of a trait impl (`type Item = u32;`), lowered once the impl's types are. */
  assocTypes: Map<string, Type>;
  assocTypeGenerics?: Map<string, { params: TypeParam[]; outer: TypePredicate[]; span: Span }>;
  lifetimeBounds?: { name: string; outlives: string[] }[];
  module: unknown;
  span: { row: number; col: number };
}

export interface ConstDef {
  name: string;
  type: Type;
  ast: ConstItem;
  module: Module;
  impl: ImplDef | undefined;
  /** For a constant a trait declares, the trait, whose `Self` the constant's uses give as their first type argument. */
  trait?: TraitDef;
}

export interface FnDef {
  name: string;
  /** The type parameters of the function, after those of its impl or trait, which calls bind in this order. */
  params: TypeParam[];
  parentParamCount: number;
  selfMode: 'value' | 'ref' | 'mutRef' | undefined;
  paramTypes: Type[];
  ret: Type;
  ast: FnItem | undefined;
  impl: ImplDef | undefined;
  trait: TraitDef | undefined;
  module: unknown;
  compiled?: unknown;
  /** Whether the function's self type is the `Self` of the declaring trait (a default method). */
  isDefault?: boolean;
  nativeKey?: string;
  selfWrapper?: SelfWrapper;
  /** Bounds that a method's `where` clause puts on its impl's or trait's type parameters. */
  extraBounds?: { param: TypeParam; bound: TraitRef }[];
  /** The bounds a `where` clause puts on a type that is not a parameter (`Vec<T>: Debug`). */
  wherePredicates?: TypePredicate[];
  whereOutlives?: { type: Type; lifetime: string }[];
}

const intTypes = new Map<string, Type>();
export function intType(name: IntName): Type {
  let type = intTypes.get(name);
  if (!type) {
    type = { kind: 'int', name };
    intTypes.set(name, type);
  }
  return type;
}

export const INT_NAMES: IntName[] = [
  'i8',
  'i16',
  'i32',
  'i64',
  'i128',
  'isize',
  'u8',
  'u16',
  'u32',
  'u64',
  'u128',
  'usize',
];
export const I32 = intType('i32');
export const USIZE = intType('usize');
export const F64: Type = { kind: 'float', name: 'f64' };
export const F32: Type = { kind: 'float', name: 'f32' };
export const BOOL: Type = { kind: 'bool' };
export const CHAR: Type = { kind: 'char' };
export const STR: Type = { kind: 'str' };
export const UNIT: Type = { kind: 'tuple', elems: [] };
export const NEVER: Type = { kind: 'never' };
export const REF_STR: Type = { kind: 'ref', mutable: false, target: STR };

export function borrowsSelf(fn: Pick<FnDef, 'selfMode' | 'selfWrapper'>): boolean {
  return fn.selfMode === 'ref' || fn.selfMode === 'mutRef' || fn.selfWrapper === 'Pin';
}

export function ref(target: Type, mutable = false): Type {
  return { kind: 'ref', mutable, target };
}

export function adt(def: AdtDef, args: Type[] = []): Type {
  return { kind: 'adt', def, args };
}

let nextVarId = 0;
export function freshVar(literal?: 'int' | 'float'): Type {
  return { kind: 'var', v: { id: nextVarId++, binding: undefined, literal } };
}

export function freshDivergingVar(): Type {
  return { kind: 'var', v: { id: nextVarId++, binding: undefined, literal: undefined, fallback: NEVER } };
}

let nextParamId = 0;
export function newTypeParam(name: string, isSelf = false): TypeParam {
  return { name, id: nextParamId++, bounds: [], isSelf };
}

let nextClosureId = 0;
export function newClosureType(params: Type[], ret: Type): Extract<Type, { kind: 'closure' }> {
  return { kind: 'closure', closure: { id: nextClosureId++, params, ret, kind: 'Fn' } };
}

export function callableSignature(type: Type): { params: Type[]; ret: Type } | undefined {
  const t = shallow(type);
  switch (t.kind) {
    case 'fn': {
      return { params: t.params, ret: t.ret };
    }
    case 'closure': {
      return { params: t.closure.params, ret: t.closure.ret };
    }
    case 'dyn': {
      return t.trait.fnSig;
    }
    case 'param': {
      return t.param.bounds.find((bound) => bound.fnSig)?.fnSig;
    }
    case 'opaque': {
      return t.opaque.bounds.find((bound) => bound.fnSig)?.fnSig;
    }
    case 'ref': {
      return callableSignature(t.target);
    }
    case 'adt': {
      return t.def.builtin === 'Box' ? callableSignature(t.args[0]) : undefined;
    }
    default: {
      return undefined;
    }
  }
}

let nextOpaqueId = 0;
export function newOpaque(args: Type[]): OpaqueType {
  return { id: nextOpaqueId++, args, bounds: [], outlives: [], hidden: undefined };
}

export function shallow(type: Type): Type {
  let current = type;
  while (current.kind === 'var' && current.v.binding) current = current.v.binding;
  return current;
}

/** A type with each type directly inside it replaced by `f`'s result; closures and opaque types stay as they are. */
export function mapChildren(t: Type, f: (child: Type) => Type): Type {
  switch (t.kind) {
    case 'tuple': {
      return { kind: 'tuple', elems: t.elems.map(f) };
    }
    case 'array': {
      if (!t.lenType) return { kind: 'array', elem: f(t.elem), len: t.len };
      return arrayOfLength(f(t.elem), f(t.lenType));
    }
    case 'slice': {
      return { kind: 'slice', elem: f(t.elem) };
    }
    case 'ref': {
      return { ...t, target: f(t.target) };
    }
    case 'adt': {
      return t.args.length === 0 ? t : { ...t, args: t.args.map(f) };
    }
    case 'fn': {
      return { ...t, params: t.params.map(f), ret: f(t.ret) };
    }
    case 'dyn': {
      return { ...t, trait: mapTraitRef(t.trait, f) };
    }
    default: {
      return t;
    }
  }
}

function mapTraitRef(ref: TraitRef, f: (type: Type) => Type): TraitRef {
  return {
    ...ref,
    args: ref.args.map(f),
    fnSig: ref.fnSig && { params: ref.fnSig.params.map(f), ret: f(ref.fnSig.ret) },
    item: ref.item && f(ref.item),
    ...(ref.assoc && { assoc: new Map([...ref.assoc].map(([name, type]) => [name, f(type)])) }),
  };
}

/** The types directly inside a type, including a closure's signature and an opaque type's captured arguments. */
export function childTypes(t: Type): Type[] {
  switch (t.kind) {
    case 'tuple': {
      return t.elems;
    }
    case 'array': {
      return t.lenType ? [t.elem, t.lenType] : [t.elem];
    }
    case 'slice': {
      return [t.elem];
    }
    case 'ref': {
      return [t.target];
    }
    case 'adt': {
      return t.args;
    }
    case 'fn': {
      return [...t.params, t.ret];
    }
    case 'closure': {
      return [...t.closure.params, t.closure.ret, ...(t.closure.captures?.map(({ type }) => type) ?? [])];
    }
    case 'dyn': {
      return [...t.trait.args, ...(t.trait.fnSig?.params ?? [])];
    }
    case 'opaque': {
      return t.opaque.args;
    }
    default: {
      return [];
    }
  }
}

export function resolve(type: Type, defaults = false): Type {
  const t = shallow(type);
  if (t.kind === 'var') {
    if (defaults) t.v.binding = t.v.fallback ?? literalDefault(t.v.literal);
    return t.v.binding ?? t;
  }
  if (t.kind === 'closure') {
    const { closure } = t;
    closure.params = closure.params.map((p) => resolve(p, defaults));
    closure.ret = resolve(closure.ret, defaults);
    return t;
  }
  if (t.kind === 'opaque') {
    for (const arg of t.opaque.args) resolve(arg, defaults);
    return t;
  }
  return mapChildren(t, (child) => resolve(child, defaults));
}

function literalDefault(literal: TypeVar['literal']): Type | undefined {
  if (literal === 'int') return I32;
  if (literal === 'float') return F64;
}

export function resolveTraitRef(ref: TraitRef, defaults = false): TraitRef {
  return mapTraitRef(ref, (type) => resolve(type, defaults));
}

export function hasVars(type: Type): boolean {
  const t = shallow(type);
  if (t.kind === 'var') return true;
  return childTypes(t).some(hasVars);
}

export type Subst = Map<TypeParam, Type>;

export function substitute(type: Type, subst: Subst): Type {
  if (subst.size === 0) return type;
  const t = shallow(type);
  if (t.kind === 'param') return subst.get(t.param) ?? t;
  if (t.kind === 'closure') {
    const { closure } = t;
    const captures = (): ClosureType['captures'] =>
      closure.captures?.map((capture) => ({ ...capture, type: substitute(capture.type, subst) }));
    const copy: ClosureType = {
      ...closure,
      params: closure.params.map((param) => substitute(param, subst)),
      ret: substitute(closure.ret, subst),
      captures: captures(),
      unsettled: closure.unsettled && [],
    };
    closure.unsettled?.push(() => {
      Object.assign(copy, { kind: closure.kind, movedAt: closure.movedAt, captures: captures() });
      settleClosure(copy);
    });
    return { kind: 'closure', closure: copy };
  }
  if (t.kind === 'opaque') {
    const opaque = t.opaque;
    const args = opaque.args.map((arg) => substitute(arg, subst));
    if (sameTypeList(args, opaque.args)) return t;
    return {
      kind: 'opaque',
      opaque: {
        id: opaque.id,
        args,
        method: opaque.method,
        outlives: opaque.outlives,
        get bounds() {
          return opaque.bounds.map((bound) => substituteTraitRef(bound, subst));
        },
        get hidden() {
          const hidden = opaque.hidden;
          return hidden && substitute(hidden, subst);
        },
      },
    };
  }
  return mapChildren(t, (child) => substitute(child, subst));
}

export function substituteTraitRef(ref: TraitRef, subst: Subst): TraitRef {
  if (subst.size === 0) return ref;
  return mapTraitRef(ref, (type) => substitute(type, subst));
}

export function defaultTraitArguments(trait: TraitDef, written: Type[], self?: Type): Type[] {
  const args = [...written];
  const subst = new Map<TypeParam, Type>();
  if (self) subst.set(trait.self, self);
  for (const [index, param] of trait.params.entries()) {
    if (index >= args.length) {
      if (!param.defaultType) break;
      const type = substitute(param.defaultType, subst);
      if (!self && type.kind === 'param' && type.param === trait.self) break;
      args.push(type);
    }
    subst.set(param, args[index]);
  }
  return args;
}

export function supertraitsOf(ref: TraitRef, self?: Type): TraitRef[] {
  const subst = new Map(ref.trait.params.map((param, index) => [param, ref.args[index]]));
  if (self) subst.set(ref.trait.self, self);
  return ref.trait.supertraits.map((bound) => {
    const parent = substituteTraitRef(bound, subst);
    return ref.item && parent.trait.builtin === 'Iterator' ? { ...parent, item: ref.item } : parent;
  });
}

export function allSupertraits(bounds: TraitRef[], self?: Type): TraitRef[] {
  const queue = bounds.map((bound) => ({ bound, ancestors: [] as TraitDef[] }));
  const result: TraitRef[] = [];
  for (const { bound, ancestors } of queue) {
    if (ancestors.includes(bound.trait) || result.some((other) => sameTraitRef(bound, other))) continue;
    result.push(bound);
    const next = [...ancestors, bound.trait];
    for (const parent of supertraitsOf(bound, self)) queue.push({ bound: parent, ancestors: next });
  }
  return result;
}

function sameTraitRef(a: TraitRef, b: TraitRef): boolean {
  if (!sameTraitInputs(a, b)) return false;
  if (a.fnSig && b.fnSig) {
    if (!sameTypeList(a.fnSig.params, b.fnSig.params) || !sameType(a.fnSig.ret, b.fnSig.ret)) return false;
  } else if (a.fnSig || b.fnSig) return false;
  if ((a.assoc?.size ?? 0) !== (b.assoc?.size ?? 0)) return false;
  for (const [name, type] of a.assoc ?? []) {
    const other = b.assoc?.get(name);
    if (!other || !sameType(type, other)) return false;
  }
  return a.item && b.item ? sameType(a.item, b.item) : a.item === b.item;
}

export function sameTraitInputs(a: TraitRef, b: TraitRef): boolean {
  return a.trait === b.trait && sameTypeList(a.args, b.args);
}

function sameTypeList(a: Type[], b: Type[]): boolean {
  return a.length === b.length && a.every((type, i) => sameType(type, b[i]));
}

export function hasParams(type: Type): boolean {
  const t = shallow(type);
  if (t.kind === 'param') return true;
  return childTypes(t).some(hasParams);
}

// code-gauge-allow functionNcss -- One case per kind of type.
export function sameType(a: Type, b: Type): boolean {
  const x = shallow(a);
  const y = shallow(b);
  if (x === y) return true;
  if (x.kind !== y.kind) return false;
  switch (x.kind) {
    case 'int':
    case 'float': {
      return x.name === (y as typeof x).name;
    }
    case 'tuple': {
      const other = y as typeof x;
      return x.elems.length === other.elems.length && x.elems.every((elem, i) => sameType(elem, other.elems[i]));
    }
    case 'array': {
      const other = y as typeof x;
      if (x.lenType || other.lenType) {
        return (
          sameType(x.lenType ?? constValueType(x.len), other.lenType ?? constValueType(other.len)) &&
          sameType(x.elem, other.elem)
        );
      }
      return x.len === other.len && sameType(x.elem, other.elem);
    }
    case 'slice': {
      return sameType(x.elem, (y as typeof x).elem);
    }
    case 'ref': {
      const other = y as typeof x;
      return x.mutable === other.mutable && sameType(x.target, other.target);
    }
    case 'adt': {
      const other = y as typeof x;
      return x.def === other.def && x.args.every((arg, i) => sameType(arg, other.args[i]));
    }
    case 'param': {
      return x.param === (y as typeof x).param;
    }
    case 'var': {
      return x.v === (y as typeof x).v;
    }
    case 'fn': {
      const other = y as typeof x;
      return (
        (x.isUnsafe ?? false) === (other.isUnsafe ?? false) &&
        x.params.length === other.params.length &&
        x.params.every((p, i) => sameType(p, other.params[i])) &&
        sameType(x.ret, other.ret)
      );
    }
    case 'closure': {
      return x.closure.id === (y as typeof x).closure.id;
    }
    case 'dyn': {
      const other = y as typeof x;
      return sameTraitRef(x.trait, other.trait) && sameAutoTraits(x, other);
    }
    case 'opaque': {
      const other = (y as typeof x).opaque;
      return x.opaque.id === other.id && sameTypeList(x.opaque.args, other.args);
    }
    default: {
      return true;
    }
  }
}

export function sameAutoTraits(a: Extract<Type, { kind: 'dyn' }>, b: Extract<Type, { kind: 'dyn' }>): boolean {
  const left = a.autoTraits ?? [];
  const right = b.autoTraits ?? [];
  return left.length === right.length && left.every((trait) => right.includes(trait));
}

/** A type as rustc writes it in messages, with `{integer}` and `_` for variables. */
// code-gauge-allow functionNcss -- One case per kind of type.
export function typeToString(type: Type): string {
  const t = shallow(type);
  switch (t.kind) {
    case 'int':
    case 'float': {
      return t.name;
    }
    case 'bool':
    case 'char':
    case 'str': {
      return t.kind;
    }
    case 'never': {
      return '!';
    }
    case 'tuple': {
      if (t.elems.length === 1) return `(${typeToString(t.elems[0])},)`;
      return `(${t.elems.map(typeToString).join(', ')})`;
    }
    case 'array': {
      return `[${typeToString(t.elem)}; ${t.lenType ? typeToString(t.lenType) : t.len}]`;
    }
    case 'slice': {
      return `[${typeToString(t.elem)}]`;
    }
    case 'ref': {
      return `&${t.mutable ? 'mut ' : ''}${typeToString(t.target)}`;
    }
    case 'adt': {
      return adtToString(t);
    }
    case 'param': {
      return t.param.name;
    }
    case 'var': {
      return t.v.literal === 'int' ? '{integer}' : t.v.literal === 'float' ? '{float}' : '_';
    }
    case 'fn': {
      return fnToString(t);
    }
    case 'closure': {
      return 'クロージャ';
    }
    case 'dyn': {
      return `dyn ${[traitRefToString(t.trait), ...(t.autoTraits ?? []).map((trait) => trait.name)].join(' + ')}`;
    }
    case 'opaque': {
      return `impl ${t.opaque.bounds.map(traitRefToString).join(' + ')}`;
    }
  }
}

function adtToString(t: Type & { kind: 'adt' }): string {
  if (t.def.projection) {
    const { trait, name } = t.def.projection;
    const [self, ...rest] = t.args;
    const args = rest.slice(0, trait.params.length);
    const own = rest.slice(trait.params.length);
    const traitText = args.length === 0 ? trait.name : traitRefToString({ trait, args });
    const ownText = own.length === 0 ? '' : `<${own.map(typeToString).join(', ')}>`;
    return `<${typeToString(self)} as ${traitText}>::${name}${ownText}`;
  }
  if (t.def.builtin === 'ConstPtr' || t.def.builtin === 'MutPtr') {
    return `*${t.def.builtin === 'MutPtr' ? 'mut' : 'const'} ${typeToString(t.args[0])}`;
  }
  if (t.def.builtin === 'Iter') {
    // An iterator is the std type its shape stands for.
    const shape = shallow(t.args[1]);
    return shape.kind === 'adt' ? typeToString(shape) : `impl Iterator<Item = ${typeToString(t.args[0])}>`;
  }
  const name = isIteratorShape(t.def) ? shapeName(t.def.name) : t.def.name;
  if (t.args.length === 0) return name;
  return `${name}<${t.args.map(typeToString).join(', ')}>`;
}

function fnToString(t: Type & { kind: 'fn' }): string {
  const unsafe = isUnsafeFn(t) ? 'unsafe ' : '';
  return `${unsafe}fn(${t.params.map(typeToString).join(', ')})${isUnit(t.ret) ? '' : ` -> ${typeToString(t.ret)}`}`;
}

export function isUnsafeFn(t: Type & { kind: 'fn' }): boolean {
  return !!(t.isUnsafe || (t.item && 'ast' in t.item && t.item.ast?.isUnsafe));
}

export function traitRefToString(ref: TraitRef): string {
  if (ref.fnSig) {
    const ret = isUnit(ref.fnSig.ret) ? '' : ` -> ${typeToString(ref.fnSig.ret)}`;
    return `${ref.trait.name}(${ref.fnSig.params.map(typeToString).join(', ')})${ret}`;
  }
  const args = [
    ...ref.args.map(typeToString),
    ...(ref.item ? [`Item = ${typeToString(ref.item)}`] : []),
    ...[...(ref.assoc ?? [])].map(([name, type]) => `${name} = ${typeToString(type)}`),
  ];
  if (args.length === 0) return ref.trait.name;
  return `${ref.trait.name}<${args.join(', ')}>`;
}

export function isUnit(type: Type): boolean {
  const t = shallow(type);
  return t.kind === 'tuple' && t.elems.length === 0;
}

export function outputStream(type: Type): 'stdout' | 'stderr' | undefined {
  const t = shallow(type);
  if (t.kind === 'ref') return outputStream(t.target);
  if (t.kind !== 'adt') return undefined;
  switch (t.def.builtin) {
    case 'Stdout':
    case 'StdoutLock': {
      return 'stdout';
    }
    case 'Stderr':
    case 'StderrLock': {
      return 'stderr';
    }
    default: {
      return undefined;
    }
  }
}

export function isBuiltin(type: Type, name: BuiltinAdt): boolean {
  const t = shallow(type);
  return t.kind === 'adt' && t.def.builtin === name;
}

export function isSigned(name: IntName): boolean {
  return name.startsWith('i');
}

export function intBits(name: IntName): number {
  if (name === 'isize' || name === 'usize') return 64;
  return Number(name.slice(1));
}

export function intMin(name: IntName): bigint {
  return isSigned(name) ? -(1n << BigInt(intBits(name) - 1)) : 0n;
}

export function intMax(name: IntName): bigint {
  const bits = BigInt(intBits(name));
  return isSigned(name) ? (1n << (bits - 1n)) - 1n : (1n << bits) - 1n;
}

export function integerConst(path: string): bigint | undefined {
  const [type, constant] = path.split('::') as [IntName, string];
  if (!INT_NAMES.includes(type)) return;
  if (constant === 'MAX') return intMax(type);
  if (constant === 'MIN') return intMin(type);
  if (constant === 'BITS') return BigInt(intBits(type));
}

export function stripRefs(type: Type): Type {
  let t = shallow(type);
  while (t.kind === 'ref') t = shallow(t.target);
  return t;
}

/** Whether a type is the shape of an iterator (`std::iter::shape`), which stands for an iterator type of std. */
export function isIteratorShape(def: AdtDef): boolean {
  return def.name.endsWith('Shape') && (def.module as { name?: string } | undefined)?.name === 'shape';
}

function shapeName(name: string): string {
  const renamed: Record<string, string> = {
    SliceIterShape: 'Iter',
    SliceIterMutShape: 'IterMut',
    VecIntoIterShape: 'IntoIter',
    ArrayIntoIterShape: 'IntoIter',
    VecDrainShape: 'Drain',
    StringDrainShape: 'Drain',
    OptionIterShape: 'Iter',
  };
  if (renamed[name]) return renamed[name];
  const collection = /^(?:HashMap|BTreeMap|HashSet|BTreeSet|VecDeque|BinaryHeap)(\w+)Shape$/.exec(name);
  return collection ? collection[1] : name.replace(/Shape$/, '');
}

const constValues = new Map<string, AdtDef>();

export function constValueType(value: bigint | number | boolean | string): Type {
  const name = typeof value === 'string' ? `'${value}'` : String(value);
  let def = constValues.get(name);
  if (!def) {
    def = {
      name,
      path: name,
      kind: 'struct',
      params: [],
      variants: [],
      derives: new Set(),
      span: { row: 0, col: 1 },
      builtin: 'ConstValue',
    };
    constValues.set(name, def);
  }
  return { kind: 'adt', def, args: [] };
}

export function constValueOf(type: Type): bigint | undefined {
  const value = constArgValue(type);
  return typeof value === 'bigint' ? value : undefined;
}

export function constArgValue(type: Type): bigint | boolean | string | undefined {
  const t = shallow(type);
  if (t.kind !== 'adt' || t.def.builtin !== 'ConstValue') return undefined;
  const { name } = t.def;
  if (name === 'true' || name === 'false') return name === 'true';
  return name.startsWith("'") ? name.slice(1, -1) : BigInt(name);
}

export function arrayOfLength(elem: Type, lenType: Type): Type {
  const known = constValueOf(lenType);
  return known === undefined ? { kind: 'array', elem, len: -1, lenType } : { kind: 'array', elem, len: Number(known) };
}
