// code-gauge-allow-file fileNcss -- One rule per trait of the standard library.
import { collectionKeyAnswer } from './collectionBounds';
import { isPseudo, normalize } from './infer';
import type { Module } from './items';
import { debugOperands, supportsDebug } from './iterDebug';
import { intoIterItem, isIterator, unavailableIteration } from './iterTypes';
import { derefOnce } from './methods';
import { arrayTryFrom, conversionExists, inferNumericSource, intoConversion } from './traitConversions';
import { doubleEndedSearcher, iteratorCapability } from './traitIterators';
import type { Answer, TraitSolver } from './traits';
import {
  childTypes,
  constValueOf,
  constValueType,
  freshVar,
  intType,
  isBuiltin,
  isIteratorShape,
  isSigned,
  ref,
  resolve,
  sameType,
  shallow,
  substitute,
  type TraitRef,
  type Type,
  USIZE,
} from './types';

const U8 = intType('u8');

interface Goal {
  solver: TraitSolver;
  t: Type;
  ref: TraitRef;
  name: string;
  /** Whether every type implements the trait asked about, with its arguments. */
  all: (types: Type[]) => Answer;
}

type AdtType = Type & { kind: 'adt' };

type Rule = (goal: Goal) => Answer;

const CLONE_CONTAINERS = new Set([
  'Vec',
  'HashMap',
  'HashSet',
  'BTreeMap',
  'BTreeSet',
  'VecDeque',
  'BinaryHeap',
  'Option',
  'Result',
  'Range',
  'RangeInclusive',
  'RangeFrom',
  'RangeTo',
  'RangeToInclusive',
  'Reverse',
]);

const DEBUG_TYPES = new Set([
  'Stdin',
  'StdinLock',
  'Stdout',
  'StdoutLock',
  'Stderr',
  'StderrLock',
  'BufReader',
  'BufWriter',
  'OpenOptions',
  'CStr',
  'Pin',
  'Arc',
  'Mutex',
  'RwLock',
  'MutexGuard',
  'RwLockReadGuard',
  'RwLockWriteGuard',
  'Duration',
  'Thread',
  'Sender',
  'Receiver',
  'JoinHandle',
  'Path',
  'PathBuf',
  'PathDisplay',
  'File',
  'IoErrorKind',
  'Cell',
  'Rc',
  'Weak',
  'RefCell',
  'Ref',
  'RefMut',
  'String',
  'Vec',
  'HashMap',
  'HashSet',
  'BTreeMap',
  'BTreeSet',
  'VecDeque',
  'BinaryHeap',
  'Box',
  'Option',
  'Result',
  'Ordering',
  'Reverse',
  'Range',
  'RangeInclusive',
  'RangeFrom',
  'RangeTo',
  'RangeToInclusive',
  'RangeFull',
  'ParseIntError',
  'ParseFloatError',
  'TryFromIntError',
  'TryFromSliceError',
  'Utf8Error',
  'FromUtf8Error',
  'FmtError',
  'CaseIter',
  'EscapeDefault',
  'EscapeUnicode',
  'Entry',
  'OccupiedEntry',
]);

/**
 * Types whose `Debug` hides what they hold (`(Weak)`, `Sender { .. }`, `Poisoned(..)`), so it needs nothing of it. A
 * raw pointer's would show its address, which the formatter reports as unsupported whatever the pointee.
 */
const OPAQUE_DEBUG_TYPES = new Set([
  'SendError',
  'PoisonError',
  'TryLockError',
  'Weak',
  'Sender',
  'Receiver',
  'JoinHandle',
  'ScopedJoinHandle',
  'Condvar',
  'ConstPtr',
  'MutPtr',
]);

const DEFAULT_TYPES = new Set([
  'Duration',
  'Weak',
  'String',
  'PathBuf',
  'Vec',
  'HashMap',
  'HashSet',
  'BTreeMap',
  'BTreeSet',
  'VecDeque',
  'BinaryHeap',
  'Option',
]);

export const ERROR_TYPES = new Set([
  'ParseIntError',
  'ParseFloatError',
  'ParseBoolError',
  'ParseCharError',
  'TryFromIntError',
  'TryFromSliceError',
  'CharTryFromError',
  'TryFromCharError',
  'Utf8Error',
  'FromUtf8Error',
  'FmtError',
  'Infallible',
]);

const TUPLE_TRAITS = new Set(['Debug', 'PartialEq', 'Eq', 'PartialOrd', 'Ord', 'Hash', 'Default']);

export const RANGE_TYPES = new Set([
  'Range',
  'RangeInclusive',
  'RangeFrom',
  'RangeTo',
  'RangeToInclusive',
  'RangeFull',
]);

const DEREF_TYPES = new Set([
  'Rc',
  'Ref',
  'RefMut',
  'Box',
  'String',
  'Vec',
  'PathBuf',
  'Arc',
  'MutexGuard',
  'RwLockReadGuard',
  'RwLockWriteGuard',
]);
const DEREF_MUT_TYPES = new Set(['RefMut', 'Box', 'String', 'Vec', 'PathBuf', 'MutexGuard', 'RwLockWriteGuard']);

const RULES: Record<string, Rule> = {
  Sized: sized,
  Static: () => 'yes',
  Send: autoTrait,
  Sync: autoTrait,
  Unpin: unpin,
  Copy: copy,
  Clone: clone,
  Debug: debug,
  Display: display,
  ToString: ({ solver, t }) => solver.implements(t, { trait: solver.program.traitDef('Display'), args: [] }),
  PartialEq: comparison,
  Eq: comparison,
  PartialOrd: comparison,
  Ord: comparison,
  Hash: comparison,
  Default: defaultValue,
  Error: stdError,
  Integer: ({ t }) => (t.kind === 'int' ? 'yes' : 'no'),
  AsRef: asRef,
  SliceIndex: sliceIndex,
  SignedInteger: signedness,
  UnsignedInteger: signedness,
  Float: ({ t }) => (t.kind === 'float' ? 'yes' : 'no'),
  FromStr: fromStr,
  DoubleEndedPattern: doubleEndedPattern,
  Pattern: pattern,
  StringPart: ({ t }) => (isStringPart(t) ? 'yes' : 'no'),
  SliceOf: sliceOf,
  JoinSeparator: joinSeparator,
  ToOwned: ({ solver, t }) => solver.implements(t, { trait: solver.program.traitDef('Clone'), args: [] }),
  RangeBounds: rangeBounds,
  Borrow: borrow,
  FromIterator: ({ solver, t, ref }) => fromIterator(solver, t, ref.args[0]),
  DoubleEndedIterator: (goal) => iteratorWithCapability(goal, 'back'),
  ExactSizeIterator: (goal) => iteratorWithCapability(goal, 'exact'),
  DoubleEndedSearcher: ({ t }) => doubleEndedSearcher(t),
  Iterator: iterator,
  IntoIterator: iterator,
  ExtendInto: (goal) => extendInto(goal, false),
  MapExtendInto: (goal) => extendInto(goal, true),
  PairOf: ({ solver, t, ref }) => (solver.unifier.tryUnify(t, { kind: 'tuple', elems: ref.args }) ? 'yes' : 'no'),
  TryFoldResult: ({ solver, t, ref }) => {
    if (t.kind !== 'adt') return 'no';
    const item =
      t.def.builtin === 'ControlFlow'
        ? t.args[1]
        : ['Option', 'Result'].includes(t.def.builtin as string)
          ? t.args[0]
          : undefined;
    return item && solver.unifier.tryUnify(item, ref.args[0]) ? 'yes' : 'no';
  },
  Extend: extend,
  Sum: sum,
  Product: sum,
  From: fromInto,
  Into: fromInto,
  TryFrom: tryFrom,
  TryInto: tryFrom,
  ...Object.fromEntries(
    ['Add', 'Sub', 'Mul', 'Div', 'Rem', 'BitAnd', 'BitOr', 'BitXor', 'Shl', 'Shr'].flatMap((name): [string, Rule][] => [
      [name, (goal) => numericOperator(goal, name, false)],
      [`${name}Assign`, (goal) => numericOperator(goal, name, true)],
    ])
  ),
  Deref: (goal) => derefTrait(goal, false),
  DerefMut: (goal) => derefTrait(goal, true),
  // A reference is what it refers to is, which a parameter bounded by `AsRef` answers through the solver.
  AsPath: ({ solver, t, ref }) => (t.kind === 'ref' ? solver.implements(t.target, ref) : isPathLike(t) ? 'yes' : 'no'),
  AsBytes: ({ solver, t, ref }) =>
    t.kind === 'ref' ? solver.implements(t.target, ref) : isBytesLike(solver, t) ? 'yes' : 'no',
  Index: (goal) => indexes(goal, false),
  IndexMut: (goal) => indexes(goal, true),
  Neg: ({ t }) => {
    const n = operatorNumber(t);
    return n && (n.kind === 'float' || (n.kind === 'int' && n.name.startsWith('i'))) ? 'yes' : 'no';
  },
  Not: ({ t }) => {
    const n = operatorNumber(t);
    return n && (n.kind === 'int' || n.kind === 'bool') ? 'yes' : 'no';
  },
};

/**
 * std's `Index<usize>` (and `IndexMut<usize>`) of arrays, slices, `Vec` and `VecDeque`, and `Index<&K>` of maps,
 * whose `Output` the projection gives.
 */
function indexes({ solver, t, ref }: Goal, mutable: boolean): Answer {
  const index = ref.args[0] && normalize(shallow(ref.args[0]));
  // A range of `usize` indexes a slice of what a slice-like type holds, and of a string's text.
  const sliceLike = t.kind === 'array' || t.kind === 'slice' || isBuiltin(t, 'Vec');
  if (index && isUsizeRange(solver, index) && (sliceLike || t.kind === 'str' || isBuiltin(t, 'String'))) return 'yes';
  if (sliceLike || isBuiltin(t, 'VecDeque')) return indexesByUsize(solver, index);
  if (mutable || t.kind !== 'adt' || (t.def.builtin !== 'HashMap' && t.def.builtin !== 'BTreeMap')) return 'no';
  return indexesByBorrowedKey(solver, t, index);
}

export function indexesByBorrowedKey(solver: TraitSolver, t: AdtType, index: Type | undefined): Answer {
  if (!index || index.kind === 'var') return 'unknown';
  if (index.kind !== 'ref' || index.mutable) return 'no';
  const key = t.args[0];
  const answers = new Set([
    collectionKeyAnswer(solver, t),
    collectionKeyAnswer(solver, t, index.target),
    solver.implements(key, { trait: solver.program.traitDef('Borrow'), args: [index.target] }),
  ]);
  if (answers.has('no')) return 'no';
  return answers.has('unknown') ? 'unknown' : 'yes';
}

function isUsizeRange(solver: TraitSolver, index: Type): boolean {
  if (index.kind !== 'adt' || !(RANGE_TYPES.has(index.def.builtin ?? '') || index.def.builtin === 'RangeFull'))
    return false;
  return index.args.every((arg) => solver.unifier.tryUnify(arg, USIZE));
}

function indexesByUsize(solver: TraitSolver, index: Type | undefined): Answer {
  if (!index) return 'yes';
  if (index.kind === 'var') return solver.unifier.tryUnify(index, USIZE) ? 'yes' : 'no';
  return index.kind === 'int' && index.name === 'usize' ? 'yes' : 'no';
}

function isPathLike(type: Type): boolean {
  const t = normalize(shallow(type));
  if (t.kind === 'ref') return isPathLike(t.target);
  if (t.kind === 'str') return true;
  return t.kind === 'adt' && ['String', 'Path', 'PathBuf'].includes(t.def.builtin ?? '');
}

/** What `fs::write` writes: text, or bytes in a slice, an array, a `Vec` or a `Box<[u8]>`, or a reference to one. */
function isBytesLike(solver: TraitSolver, type: Type): boolean {
  const t = normalize(shallow(type));
  if (t.kind === 'ref') return isBytesLike(solver, t.target);
  // `Box<T>` is `AsRef<T>` only, so of the boxes just `Box<[u8]>` holds bytes.
  if (t.kind === 'adt' && t.def.builtin === 'Box') {
    const inner = normalize(shallow(t.args[0]));
    return inner.kind === 'slice' && solver.unifier.tryUnify(inner.elem, U8);
  }
  if (t.kind === 'str' || (t.kind === 'adt' && t.def.builtin === 'String')) return true;
  const elem =
    t.kind === 'slice' || t.kind === 'array'
      ? t.elem
      : t.kind === 'adt' && t.def.builtin === 'Vec'
        ? t.args[0]
        : undefined;
  // As `AsRef<[u8]>` does in rustc, the bytes' type infers an integer literal's.
  return elem !== undefined && solver.unifier.tryUnify(elem, U8);
}

/** A number or `bool`, or a shared reference to one, which std's operator impls take. */
function operatorNumber(type: Type | undefined): (Type & { kind: 'int' | 'float' | 'bool' }) | undefined {
  const t = type && normalize(shallow(type));
  if (t?.kind === 'ref' && !t.mutable) {
    const target = normalize(shallow(t.target));
    return target.kind === 'int' || target.kind === 'float' || target.kind === 'bool' ? target : undefined;
  }
  return t?.kind === 'int' || t?.kind === 'float' || t?.kind === 'bool' ? t : undefined;
}

/**
 * std's impls of the arithmetic, bitwise, and shift operators (and their assignments) for numbers: both sides of one
 * type (through `&` too), except shifts, which take any integer on the right; `String + &str` and `String += &str`.
 */
// code-gauge-allow functionCognitiveComplexity -- Follows std's operator impls for numbers and String case by case.
function numericOperator({ solver, t, ref }: Goal, name: string, assign: boolean): Answer {
  if (assign && t.kind === 'ref') return 'no';
  const rhs = ref.args[0] && normalize(shallow(ref.args[0]));
  if (t.kind === 'adt' && t.def.builtin === 'String' && name === 'Add') return stringAdd(solver, rhs);
  const literal = untypedLeft(solver, t, rhs, name);
  if (literal) return literal;
  const left = operatorNumber(t);
  if (!left || !numberTakes(left, name)) return 'no';
  const untyped = untypedRight(solver, left, rhs, name);
  if (untyped) return untyped;
  const right = operatorNumber(rhs);
  if (!right) return 'no';
  if (name === 'Shl' || name === 'Shr') return left.kind === 'int' && right.kind === 'int' ? 'yes' : 'no';
  return solver.unifier.tryUnify(left, right) ? 'yes' : 'no';
}

/**
 * The answer for a right side not known yet: a number literal, or `&` of one (`1i32.add(&2)`), takes the left side's
 * type; anything else (the argument of `a.add(&b)`) may still be a reference. Undefined for a right side known.
 */
function untypedRight(solver: TraitSolver, left: Type, rhs: Type | undefined, name: string): Answer | undefined {
  const shift = name === 'Shl' || name === 'Shr';
  if (!rhs) return 'yes';
  const target = rhs.kind === 'ref' && !rhs.mutable ? normalize(shallow(rhs.target)) : rhs;
  if (target.kind !== 'var') return undefined;
  // A shift takes any integer on the right, so its untyped right side (`a.shl(&3)`) waits for its own type.
  if (shift || !target.v.literal) return 'unknown';
  return solver.unifier.tryUnify(target, left) ? 'yes' : 'no';
}

/**
 * The answer for an untyped number on the left, or `&` of one (`Add::add(&2, x)`): it takes the type of a number of
 * its kind on the right, as std's impls take one type on both sides; a shift's right side tells nothing. Undefined
 * for a left side known.
 */
function untypedLeft(solver: TraitSolver, t: Type, rhs: Type | undefined, name: string): Answer | undefined {
  const target = t.kind === 'ref' && !t.mutable ? normalize(shallow(t.target)) : t;
  if (target.kind !== 'var' || !target.v.literal) return undefined;
  const right = operatorNumber(rhs);
  if (!right || right.kind !== target.v.literal || name === 'Shl' || name === 'Shr') return 'unknown';
  return solver.unifier.tryUnify(target, right) ? 'yes' : 'no';
}

/** `String + &str`, which settles a right side not known yet as `&str`. */
function stringAdd(solver: TraitSolver, rhs: Type | undefined): Answer {
  if (rhs?.kind === 'var') {
    return solver.unifier.tryUnify(rhs, { kind: 'ref', mutable: false, target: { kind: 'str' } }) ? 'yes' : 'no';
  }
  return rhs?.kind === 'ref' && normalize(shallow(rhs.target)).kind === 'str' ? 'yes' : 'no';
}

/** Whether std implements the operator for numbers of this kind: floats have no bit operations, and `bool` only them. */
function numberTakes(left: Type, name: string): boolean {
  if (left.kind === 'float') return !['BitAnd', 'BitOr', 'BitXor', 'Shl', 'Shr'].includes(name);
  return left.kind !== 'bool' || ['BitAnd', 'BitOr', 'BitXor'].includes(name);
}

export function builtinImplements(solver: TraitSolver, t: Type, ref: TraitRef): Answer {
  const name = ref.trait.builtin as string;
  // std implements these for tuples of up to 12 elements.
  if (t.kind === 'tuple' && t.elems.length > 12 && TUPLE_TRAITS.has(name)) return 'no';
  const rule = RULES[name] as Rule | undefined;
  if (!rule) return 'no';
  const all = (types: Type[]): Answer => {
    let result: Answer = 'yes';
    for (const type of types) {
      const answer = solver.implements(type, { trait: ref.trait, args: ref.args });
      if (answer === 'no') return 'no';
      if (answer === 'unknown') result = 'unknown';
    }
    return result;
  };
  return rule({ solver, t, ref, name, all });
}

function sized({ solver, t, all }: Goal): Answer {
  if (t.kind === 'tuple') return all(t.elems);
  if (t.kind === 'array') return all([t.elem]);
  if (t.kind === 'adt' && t.def.kind === 'struct' && (!t.def.builtin || ['Path', 'CStr'].includes(t.def.builtin))) {
    const tail = t.def.variants[0]?.fields.at(-1)?.type;
    if (!tail) return 'yes';
    const subst = new Map(t.def.params.map((param, index) => [param, t.args[index]]));
    return solver.sizedTail(t, substitute(tail, subst), all);
  }
  return t.kind === 'str' || t.kind === 'slice' || t.kind === 'dyn' ? 'no' : 'yes';
}

function autoTrait({ solver, t, name, all }: Goal): Answer {
  if (t.kind === 'dyn') return 'no';
  if (t.kind === 'ref') {
    const bound = name === 'Send' && t.mutable ? 'Send' : 'Sync';
    return solver.implements(t.target, { trait: solver.program.traitDef(bound), args: [] });
  }
  if (t.kind === 'tuple') return all(t.elems);
  if (t.kind === 'array' || t.kind === 'slice') return all([t.elem]);
  // A closure holds what it captures by reference as `&T` or `&mut T`, which need `T: Sync` and `T: Send` to send.
  if (t.kind === 'closure') return all(capturedTypes(t));
  // An `impl Trait` leaks the auto traits of its hidden type, as `unpin` explains.
  if (t.kind === 'opaque') return solver.opaqueAutoTrait(t, all);
  if (t.kind !== 'adt') return 'yes';
  return adtAutoTrait(solver, t, name, all);
}

function adtAutoTrait(solver: TraitSolver, t: AdtType, name: string, all: Goal['all']): Answer {
  if (t.def.builtin === 'AsyncFuture') return all([t.args[1]]);
  if (t.def.builtin) return builtinAutoTrait(solver, t, name, all);
  // std's types written here without fields, such as an iterator's shape (`MapShape<S, F>`), hold their arguments.
  const module = t.def.module as Module | undefined;
  if (module?.isStd) return module.path === 'std::future' && t.def.name === 'Pending' ? 'yes' : all(typeArguments(t));
  return programAdtAutoTrait(t, name, all);
}

function builtinAutoTrait(solver: TraitSolver, t: AdtType, name: string, all: Goal['all']): Answer {
  const builtin = t.def.builtin ?? '';
  if (builtin === 'JoinHandle') return 'yes';
  if (builtin === 'ScopedJoinHandle') return implementsAll(solver, t.args[0], ['Send']);
  // `Arc<T>` and its `Weak<T>` share `T` between threads, which needs it both `Send` and `Sync`.
  const syncWeak = builtin === 'Weak' && (t.def.module as Module | undefined)?.path === 'std::sync';
  if (builtin === 'Arc' || syncWeak) return implementsAll(solver, t.args[0], ['Send', 'Sync']);
  // `Rc` shares its count between threads unsynchronized, and `Cell`, `RefCell`, and their guards may not be shared.
  if (['Rc', 'Weak', 'ConstPtr', 'MutPtr', 'Context', 'StdoutLock', 'StderrLock'].includes(builtin)) return 'no';
  // `RwLock<T>` lends `&T` to several threads at once, so sharing it also needs `T: Sync`.
  if (builtin === 'RwLock' && name === 'Sync') return implementsAll(solver, t.args[0], ['Send', 'Sync']);
  if (['Mutex', 'RwLock'].includes(builtin)) return implementsAll(solver, t.args[0], ['Send']);
  if (
    name === 'Send' &&
    ['MutexGuard', 'RwLockReadGuard', 'RwLockWriteGuard', 'Ref', 'RefMut', 'StdinLock'].includes(builtin)
  ) {
    return 'no';
  }
  // `Sender<T>` may be shared between threads whenever `T` may be sent (since Rust 1.72).
  if (name === 'Sync' && builtin === 'Sender') return implementsAll(solver, t.args[0], ['Send']);
  if (name === 'Sync' && ['Receiver', 'Cell', 'RefCell', 'Ref', 'RefMut'].includes(builtin)) return 'no';
  return all(t.args);
}

/**
 * The goals of the program's types whose auto traits are being decided, which a recursive type assumes of itself, as
 * rustc does; a goal of another trait, definition or arguments (`W<Rc<i32>>` inside `W<i32>`) is decided on its own.
 */
const autoTraitGoals: { trait: string; t: AdtType }[] = [];

/**
 * How deep one definition may nest in its own fields before the answer is no, as rustc gives up on a type that keeps
 * growing (`W<T>` holding a `W<Vec<T>>`, E0275); a type inside the outermost goal's (`W<W<F>>` inside `W<W<W<F>>>`)
 * is finite and is decided at any depth.
 */
const MAX_AUTO_TRAIT_NESTING = 64;

/** A program's struct or enum implements an auto trait when every field of every variant does. */
function programAdtAutoTrait(t: AdtType, trait: string, all: (types: Type[]) => Answer): Answer {
  const same = autoTraitGoals.filter((goal) => goal.trait === trait && goal.t.def === t.def);
  if (same.some((goal) => sameType(resolve(goal.t), resolve(t)))) return 'yes';
  if (same.length >= MAX_AUTO_TRAIT_NESTING && !containsType(resolve(same[0].t), resolve(t))) return 'no';
  autoTraitGoals.push({ trait, t });
  try {
    const subst = new Map(t.def.params.map((param, index) => [param, t.args[index]]));
    return all(t.def.variants.flatMap((variant) => variant.fields.map((field) => substitute(field.type, subst))));
  } finally {
    autoTraitGoals.pop();
  }
}

function containsType(outer: Type, inner: Type): boolean {
  return sameType(outer, inner) || childTypes(outer).some((child) => containsType(resolve(child), inner));
}

function unpin({ solver, t, all }: Goal): Answer {
  if (t.kind === 'dyn') return 'no';
  if (t.kind === 'tuple') return all(t.elems);
  if (t.kind === 'array' || t.kind === 'slice') return all([t.elem]);
  if (t.kind === 'closure') return all(capturedTypes(t));
  if (t.kind === 'opaque') return solver.opaqueAutoTrait(t, all);
  if (t.kind !== 'adt' || ['Box', 'Pin', 'Rc', 'Arc', 'ConstPtr', 'MutPtr'].includes(t.def.builtin ?? '')) return 'yes';
  if (!t.def.builtin) return programAdtAutoTrait(t, 'Unpin', all);
  if (t.def.builtin === 'Ready') return 'yes';
  return t.def.builtin === 'AsyncFuture' ? 'no' : all(t.args);
}

function copy(goal: Goal): Answer {
  const { t, all } = goal;
  const plain = plainCopy(goal);
  if (plain) return plain;
  if (t.kind !== 'adt') return 'no';
  if (t.def.builtin === 'RangeFull' || t.def.builtin === 'RangeTo' || t.def.builtin === 'RangeToInclusive')
    return all(t.args);
  return derived(goal) ?? 'no';
}

/** What `Copy` and `Clone` share: primitives, shared references, and what is made of copies. */
function plainCopy({ t, all }: Goal): Answer | undefined {
  if (isPrimitive(t) || t.kind === 'fn' || t.kind === 'never') return 'yes';
  if (t.kind === 'adt' && t.def.builtin === 'Duration') return 'yes';
  if (t.kind === 'adt' && (t.def.builtin === 'ConstPtr' || t.def.builtin === 'MutPtr')) return 'yes';
  if (t.kind === 'ref') return t.mutable ? 'no' : 'yes';
  if (t.kind === 'tuple') return all(t.elems);
  if (t.kind === 'array') return all([t.elem]);
  if (t.kind === 'closure') return closureCaptures(t, all);
  return undefined;
}

function clone(goal: Goal): Answer {
  const plain = plainCopy(goal);
  if (plain) return plain;
  return goal.t.kind === 'adt' ? cloneAdt(goal, goal.t) : 'no';
}

const NON_CLONE_ITERATORS = new Set([
  'IoLinesShape',
  'ReceiverShape',
  'ChunksMutShape',
  'ChunksExactMutShape',
  'RChunksMutShape',
  'RChunksExactMutShape',
  'ByRefShape',
  'SliceIterMutShape',
  'VecDrainShape',
  'StringDrainShape',
  'VecDequeIterMutShape',
  'VecDequeDrainShape',
  'BinaryHeapDrainShape',
  'HashMapIterMutShape',
  'HashMapValuesMutShape',
  'HashMapIntoKeysShape',
  'HashMapIntoValuesShape',
  'HashMapIntoIterShape',
  'HashMapDrainShape',
  'HashSetDrainShape',
  'HashSetIntoIterShape',
  'BTreeMapIterMutShape',
  'BTreeMapValuesMutShape',
  'BTreeMapIntoKeysShape',
  'BTreeMapIntoValuesShape',
  'BTreeMapIntoIterShape',
  'BTreeSetIntoIterShape',
]);

// code-gauge-allow functionCognitiveComplexity -- One case per kind of owning type.
function cloneAdt(goal: Goal, t: AdtType): Answer {
  const { all } = goal;
  const d = derived(goal);
  if (d) return d;
  if (t.def.builtin === 'Iter') return all([t.args[1]]);
  if (['Rc', 'Weak', 'PathBuf', 'Arc', 'Sender', 'Duration', 'Thread', 'Metadata'].includes(t.def.builtin ?? '')) {
    return 'yes';
  }
  if (t.def.builtin === 'RefCell') return all(t.args);
  if (t.def.builtin === 'Cell') {
    return goal.solver.implements(t.args[0], { trait: goal.solver.program.traitDef('Copy'), args: [] });
  }
  if (isIteratorShape(t.def)) return NON_CLONE_ITERATORS.has(t.def.name) ? 'no' : all(typeArguments(t));
  if (CLONE_CONTAINERS.has(t.def.builtin as string)) return all(t.args);
  if (
    t.def.builtin === 'String' ||
    t.def.builtin === 'EscapeDefault' ||
    t.def.builtin === 'EscapeUnicode' ||
    ERROR_TYPES.has(t.def.builtin as string)
  )
    return 'yes';
  if (t.def.builtin === 'Box') {
    const inner = shallow(t.args[0]);
    if (inner.kind === 'dyn') return 'no';
    if (inner.kind === 'str') return 'yes';
    return all([inner.kind === 'slice' ? inner.elem : inner]);
  }
  return 'no';
}

function debug(goal: Goal): Answer {
  const { t, all } = goal;
  if (isPrimitive(t) || t.kind === 'str' || t.kind === 'never') return 'yes';
  if (t.kind === 'ref') return all([t.target]);
  if (t.kind === 'tuple') return all(t.elems);
  if (t.kind === 'array' || t.kind === 'slice') return all([t.elem]);
  if (t.kind === 'dyn') return dynImplies(goal.solver, t, 'Debug');
  if (t.kind !== 'adt') return 'no';
  const d = derived(goal);
  if (d) return d;
  if (OPAQUE_DEBUG_TYPES.has(t.def.builtin as string)) return 'yes';
  if (t.def.builtin === 'Iter') {
    return supportsDebug(t.args[1]) ? all(debugOperands(t.args[0], t.args[1], t.def)) : 'no';
  }
  // `Cell`'s `Debug` copies its value out to show it.
  if (t.def.builtin === 'Cell')
    return bothAnswers(all(t.args), goal.solver.implements(t.args[0], copyRef(goal.solver)));
  if (DEBUG_TYPES.has(t.def.builtin as string)) return all(t.args);
  return 'no';
}

function copyRef(solver: TraitSolver): TraitRef {
  return { trait: solver.program.traitDef('Copy'), args: [] };
}

function bothAnswers(a: Answer, b: Answer): Answer {
  if (a === 'no' || b === 'no') return 'no';
  return a === 'yes' && b === 'yes' ? 'yes' : 'unknown';
}

function derefTrait({ t, solver, ref }: Goal, mutable: boolean): Answer {
  if (t.kind === 'ref') return !mutable || t.mutable ? 'yes' : 'no';
  if (t.kind !== 'adt') return 'no';
  if (t.def.builtin !== 'Pin') return (mutable ? DEREF_MUT_TYPES : DEREF_TYPES).has(t.def.builtin ?? '') ? 'yes' : 'no';
  const pointer = t.args[0];
  const answer = solver.implements(pointer, ref);
  if (answer !== 'yes' || !mutable) return answer;
  const target = derefOnce(solver.program, pointer)?.type;
  return target ? solver.implements(target, { trait: solver.program.traitDef('Unpin'), args: [] }) : 'no';
}

function display({ solver, t, all }: Goal): Answer {
  if (isPrimitive(t) || t.kind === 'str' || t.kind === 'never') return 'yes';
  if (t.kind === 'ref') return all([t.target]);
  if (t.kind === 'dyn') return dynImplies(solver, t, 'Display');
  if (t.kind !== 'adt') return 'no';
  if (
    [
      'String',
      'CaseIter',
      'EscapeDefault',
      'EscapeUnicode',
      'PathDisplay',
      'IoError',
      'IoErrorKind',
      'SendError',
      'RecvError',
      'PoisonError',
      'TryLockError',
      'TryRecvError',
    ].includes(t.def.builtin as string) ||
    ERROR_TYPES.has(t.def.builtin as string)
  )
    return 'yes';
  if (
    ['Box', 'Pin', 'Rc', 'Ref', 'RefMut', 'Arc', 'MutexGuard', 'RwLockReadGuard', 'RwLockWriteGuard'].includes(
      t.def.builtin ?? ''
    )
  ) {
    return all(t.args);
  }
  return 'no';
}

function dynImplies(solver: TraitSolver, t: Type & { kind: 'dyn' }, trait: string): Answer {
  return solver.boundsImply([t.trait], { trait: solver.program.traitDef(trait), args: [] }) ? 'yes' : 'no';
}

function comparison(goal: Goal): Answer {
  const { t, ref, name, all } = goal;
  const partial = name === 'PartialEq' || name === 'PartialOrd';
  if (partial && ref.args[0]) return comparisonWithRhs(goal, ref.args[0]);
  if (t.kind === 'float') return partial ? 'yes' : 'no';
  if (isPrimitive(t) || t.kind === 'str' || t.kind === 'never') return 'yes';
  if (t.kind === 'ref') return all([t.target]);
  if (t.kind === 'tuple') return all(t.elems);
  if (t.kind === 'array' || t.kind === 'slice') return all([t.elem]);
  if (t.kind === 'adt') return comparisonAdt(goal, t);
  return 'no';
}

function comparisonWithRhs({ solver, t, ref, name }: Goal, expected: Type): Answer {
  const rhs = normalize(shallow(expected));
  // The item of an iterator not known yet (`IntoItem<_>`) is decided once that iterator's type is.
  if (rhs.kind === 'adt' && isPseudo(rhs.def)) return 'unknown';
  if (t.kind === 'ref' && rhs.kind === 'ref') {
    if (name === 'PartialOrd' && t.mutable && !rhs.mutable) return 'no';
    return solver.implements(t.target, { trait: ref.trait, args: [rhs.target] });
  }
  if (name === 'PartialEq') {
    if (stringsCompare(t, rhs)) return 'yes';
    const sequence = sequenceEquality(solver, ref, t, rhs);
    if (sequence !== undefined) return sequence;
  }
  return solver.unifier.tryUnify(t, expected) ? builtinImplements(solver, t, { trait: ref.trait, args: [] }) : 'no';
}

function sequenceEquality(solver: TraitSolver, ref: TraitRef, left: Type, right: Type): Answer | undefined {
  const sequences = equalitySequences(left, right);
  if (!sequences) return undefined;
  const { leftElement, rightElement, lengths } = sequences;
  return lengths === 'yes' ? solver.implements(leftElement, { trait: ref.trait, args: [rightElement] }) : lengths;
}

function equalitySequences(
  left: Type,
  right: Type
): { leftElement: Type; rightElement: Type; lengths: Answer } | undefined {
  const a = sequenceSide(left);
  const b = sequenceSide(right);
  if (!a || !b || !SEQUENCE_EQ.has(`${a.kind}=${b.kind}`)) return undefined;
  const lengths = a.len !== undefined && b.len !== undefined ? sameLength(a.len, b.len) : 'yes';
  return { leftElement: a.elem, rightElement: b.elem, lengths };
}

/** Lengths of arrays, a const parameter (`N`) matching only itself, and one not inferred yet matching any. */
function sameLength(a: Type, b: Type): Answer {
  if (sameType(a, b)) return 'yes';
  return shallow(a).kind === 'var' || shallow(b).kind === 'var' ? 'unknown' : 'no';
}

/** The pairs of sequence kinds std implements `PartialEq` between, with `&` for a shared or mutable reference. */
const SEQUENCE_EQ = new Set([
  'array=array',
  'array=slice',
  'array=&slice',
  'slice=array',
  '&slice=array',
  'slice=slice',
  'slice=Vec',
  '&slice=Vec',
  'Vec=Vec',
  'Vec=&slice',
  'Vec=slice',
  'Vec=array',
  'Vec=&array',
  'VecDeque=VecDeque',
  'VecDeque=Vec',
  'VecDeque=&slice',
  'VecDeque=array',
  'VecDeque=&array',
]);

function sequenceSide(type: Type): { kind: string; elem: Type; len?: Type } | undefined {
  const isRef = type.kind === 'ref';
  const t = isRef ? normalize(shallow(type.target)) : type;
  const prefix = isRef ? '&' : '';
  if (t.kind === 'array')
    return { kind: `${prefix}array`, elem: t.elem, len: isRef ? undefined : (t.lenType ?? constValueType(t.len)) };
  if (t.kind === 'slice') return { kind: `${prefix}slice`, elem: t.elem };
  if (isRef || t.kind !== 'adt') return undefined;
  if (t.def.builtin === 'Vec' || t.def.builtin === 'VecDeque') return { kind: t.def.builtin, elem: t.args[0] };
  return undefined;
}

function stringsCompare(left: Type, right: Type): boolean {
  const a = stringKind(left);
  const b = stringKind(right);
  return a !== undefined && b !== undefined && a !== b && (a === 'String' || b === 'String');
}

function stringKind(t: Type): 'String' | 'str' | '&str' | undefined {
  if (t.kind === 'adt' && t.def.builtin === 'String') return 'String';
  if (t.kind === 'str') return 'str';
  if (t.kind === 'ref' && normalize(shallow(t.target)).kind === 'str') return '&str';
  return undefined;
}

/** std types this environment does not compare (`Path`, `PathBuf`, `CStr`): comparing them is reported as unsupported. */
export const UNCOMPARED_STD_TYPES: ReadonlySet<string> = new Set(['Path', 'PathBuf', 'CStr']);

/**
 * std types whose `Debug` this environment does not give: an `fs::Metadata`'s std form shows platform fields, and a
 * `thread::Scope`'s shows how many spawned threads are still running.
 */
const UNDEBUGGED_STD_TYPES: ReadonlySet<string> = new Set(['Metadata', 'ThreadScope']);

/**
 * The unsupported diagnostic for a trait a std type has but this environment does not give it: comparing a `Path`,
 * `PathBuf` or `CStr`, or `{:?}` of an `fs::Metadata` or `thread::Scope`.
 */
export function unsupportedStdHint(type: Type, trait: string): string | undefined {
  if (trait === 'IntoIterator') return unavailableIteration(type);
  if (trait === 'Debug') {
    const name = heldStdType(type, UNDEBUGGED_STD_TYPES);
    return name && `${name} の {:?} は、この採点環境では使えません。`;
  }
  const name = ['PartialEq', 'Eq', 'PartialOrd', 'Ord'].includes(trait) ? uncomparedStdType(type, trait) : undefined;
  return name && `${name} を比べることは、この採点環境では使えません。`;
}

export function uncomparedOperands(left: Type, right: Type, trait: string): string | undefined {
  if (sameType(left, right)) return uncomparedStdType(left, trait);
  if (left.kind === 'ref' && right.kind === 'ref' && (trait !== 'PartialOrd' || !left.mutable || right.mutable)) {
    return uncomparedOperands(normalize(shallow(left.target)), normalize(shallow(right.target)), trait);
  }
  const sequences = trait === 'PartialEq' ? equalitySequences(left, right) : undefined;
  if (sequences?.lengths === 'yes') {
    return uncomparedOperands(
      normalize(shallow(sequences.leftElement)),
      normalize(shallow(sequences.rightElement)),
      trait
    );
  }
  return uncomparedStdType(left, '');
}

/** The std type in `type`, at any depth, that this environment does not compare, if it holds one. */
function uncomparedStdType(type: Type, derivedTrait: string): string | undefined {
  // One held in what compares its parts (`Vec<PathBuf>`, `[&CStr; 1]`) is not compared either.
  return heldStdType(type, UNCOMPARED_STD_TYPES, derivedTrait);
}

/** The name of a std type among `builtins` that `type` holds at any depth (`Option<Metadata>`, `&Scope`), if any. */
function heldStdType(type: Type, builtins: ReadonlySet<string>, derivedTrait?: string): string | undefined {
  const t = normalize(shallow(type));
  if (t.kind === 'adt') {
    if (builtins.has(t.def.builtin ?? '')) return t.def.name;
    if (!t.def.builtin && derivedTrait !== undefined && !t.def.derives.has(derivedTrait)) return undefined;
  }
  for (const part of childTypes(t)) {
    const name = heldStdType(part, builtins, derivedTrait);
    if (name) return name;
  }
  return undefined;
}

// code-gauge-allow functionCognitiveComplexity -- Each standard collection has its own comparison trait bounds.
function comparisonAdt(goal: Goal, t: AdtType): Answer {
  const { name, all } = goal;
  const d = derived(goal);
  if (d) return d;
  const builtin = t.def.builtin as string;
  const equality = name === 'PartialEq' || name === 'Eq';
  if (['String', 'Ordering', 'ConstPtr', 'MutPtr', 'Duration'].includes(builtin)) return 'yes';
  if (UNCOMPARED_STD_TYPES.has(builtin)) return name === 'Hash' ? 'yes' : 'no';
  if (ERROR_TYPES.has(builtin)) return equality ? 'yes' : 'no';
  if (builtin === 'HashMap' || builtin === 'HashSet') return equality ? hashCollectionEquality(goal, t) : 'no';
  if (builtin === 'BTreeMap' || builtin === 'BTreeSet') return all(t.args);
  if (['Vec', 'VecDeque', 'Box', 'Option', 'Result', 'Reverse', 'Rc', 'RefCell', 'Arc'].includes(builtin)) {
    return name === 'Hash' && builtin === 'RefCell' ? 'no' : all(t.args);
  }
  if (builtin === 'Cell') return cellComparison(goal, t);
  if (RANGE_TYPES.has(builtin)) return equality || name === 'Hash' ? all(t.args) : 'no';
  return 'no';
}

/** A `HashMap` or `HashSet` compares for equality by its keys, which must hash, and its values. */
function hashCollectionEquality({ solver, all }: Goal, t: AdtType): Answer {
  const keys = collectionKeyAnswer(solver, t);
  const values = all(t.args.slice(1));
  if (keys === 'yes') return values;
  return values === 'no' ? 'no' : keys;
}

/** `Cell<T>` compares the values it holds, which it copies out, so `T` must be `Copy`. */
function cellComparison({ solver, name, all }: Goal, t: AdtType): Answer {
  if (name !== 'PartialEq' && name !== 'Eq' && name !== 'PartialOrd' && name !== 'Ord') return 'no';
  const copy = implementsAll(solver, t.args[0], ['Copy']);
  return copy === 'yes' ? all(t.args) : copy;
}

function defaultValue(goal: Goal): Answer {
  const { t, all } = goal;
  if (isPrimitive(t)) return 'yes';
  if (t.kind === 'tuple') return all(t.elems);
  if (t.kind === 'array') return defaultArray(t, all);
  if (t.kind === 'ref') return ['str', 'slice'].includes(shallow(t.target).kind) ? 'yes' : 'no';
  if (t.kind !== 'adt') return 'no';
  const d = derived(goal);
  if (d) return d;
  const builtin = t.def.builtin as string;
  if (DEFAULT_TYPES.has(builtin)) return 'yes';
  if (builtin === 'Box' || builtin === 'Rc' || builtin === 'Arc') {
    // std gives `Box<str>`, `Rc<[T]>` and the like an empty default.
    const content = normalize(shallow(t.args[0]));
    return content.kind === 'str' || content.kind === 'slice' ? 'yes' : all([content]);
  }
  if (['RefCell', 'Cell', 'Mutex', 'RwLock'].includes(builtin)) return all(t.args);
  return 'no';
}

function defaultArray(t: Extract<Type, { kind: 'array' }>, all: Goal['all']): Answer {
  const length = t.lenType ? constValueOf(t.lenType) : BigInt(t.len);
  if (length === undefined) return shallow(t.lenType!).kind === 'var' ? 'unknown' : 'no';
  if (length === 0n) return 'yes';
  return length <= 32n ? all([t.elem]) : 'no';
}

function stdError({ t, all }: Goal): Answer {
  // `io::Error` is an error, though unlike the others it is neither `Clone` nor `PartialEq`.
  if (t.kind === 'adt') {
    return ERROR_TYPES.has(t.def.builtin as string) ||
      ['IoError', 'SendError', 'RecvError', 'PoisonError', 'TryLockError', 'TryRecvError'].includes(t.def.builtin ?? '')
      ? 'yes'
      : 'no';
  }
  if (t.kind === 'ref') return all([t.target]);
  return 'no';
}

/** `String` and `str` as `str`, and `Vec`s, arrays, and slices as slices; through references too. */
function asRef({ solver, t, ref }: Goal): Answer {
  const target = normalize(shallow(ref.args[0]));
  if (t.kind === 'ref') return solver.implements(t.target, ref);
  const isString = t.kind === 'str' || (t.kind === 'adt' && t.def.builtin === 'String');
  // Strings and paths are paths, which std's file functions take as `AsRef<Path>`.
  if (target.kind === 'adt' && target.def.builtin === 'Path') return isString || isPathType(t) ? 'yes' : 'no';
  // Strings are also their UTF-8 bytes.
  const bytes: Type = { kind: 'slice', elem: { kind: 'int', name: 'u8' } };
  if (isString) {
    return solver.unifier.tryUnify(target, { kind: 'str' }) || solver.unifier.tryUnify(target, bytes) ? 'yes' : 'no';
  }
  const elem = sequenceElement(t);
  if (!elem) return 'no';
  return solver.unifier.tryUnify(target, { kind: 'slice', elem }) ? 'yes' : 'no';
}

function isPathType(t: Type): boolean {
  return t.kind === 'adt' && (t.def.builtin === 'Path' || t.def.builtin === 'PathBuf');
}

/** The element of an array, a slice or a `Vec`, which is `AsRef` of a slice of it. */
function sequenceElement(t: Type): Type | undefined {
  if (t.kind === 'array' || t.kind === 'slice') return t.elem;
  return t.kind === 'adt' && t.def.builtin === 'Vec' ? t.args[0] : undefined;
}

function sliceIndex({ solver, t }: Goal): Answer {
  if (t.kind === 'int') return t.name === 'usize' ? 'yes' : 'no';
  if (t.kind !== 'adt' || !RANGE_TYPES.has(t.def.builtin as string)) return t.kind === 'var' ? 'unknown' : 'no';
  return t.args.every((arg) => solver.unifier.tryUnify(arg, USIZE)) ? 'yes' : 'no';
}

function signedness({ t, name }: Goal): Answer {
  return t.kind === 'int' && isSigned(t.name) === (name === 'SignedInteger') ? 'yes' : 'no';
}

function fromStr({ t }: Goal): Answer {
  if (t.kind === 'int' || t.kind === 'float' || t.kind === 'bool' || t.kind === 'char') return 'yes';
  return t.kind === 'adt' && t.def.builtin === 'String' ? 'yes' : 'no';
}

/** A pattern whose searcher finds the same matches from either end: not a string (`DoubleEndedSearcher`). */
function doubleEndedPattern({ solver, t }: Goal): Answer {
  const target = t.kind === 'ref' ? normalize(shallow(t.target)) : undefined;
  if (target && (target.kind === 'str' || target.kind === 'ref' || isBuiltin(target, 'String'))) return 'no';
  return builtinImplements(solver, t, { trait: solver.program.traitDef('Pattern'), args: [] });
}

function pattern(goal: Goal): Answer {
  const { solver, t } = goal;
  if (t.kind === 'char') return 'yes';
  if (t.kind === 'fn') {
    return t.params.length === 1 &&
      solver.unifier.tryUnify(t.params[0], { kind: 'char' }) &&
      solver.unifier.tryUnify(t.ret, { kind: 'bool' })
      ? 'yes'
      : 'no';
  }
  if (t.kind === 'closure') {
    return solver.implements(t, {
      trait: solver.program.traitDef('FnMut'),
      args: [],
      fnSig: { params: [{ kind: 'char' }], ret: { kind: 'bool' } },
    });
  }
  // std's string patterns are shared references (`&str`, `&String`, `&[char]`); a `&mut` one is none.
  if (t.kind === 'ref') return t.mutable ? 'no' : referencePattern(goal, shallow(t.target));
  if (t.kind === 'array' && shallow(t.elem).kind === 'char') return 'yes';
  return 'no';
}

function referencePattern({ solver, ref }: Goal, target: Type): Answer {
  if (target.kind === 'str') return 'yes';
  if (target.kind === 'var') return 'unknown';
  if (target.kind === 'adt' && target.def.builtin === 'String') return 'yes';
  if (target.kind === 'ref') return builtinImplements(solver, target, ref);
  if ((target.kind === 'array' || target.kind === 'slice') && shallow(target.elem).kind === 'char') return 'yes';
  return 'no';
}

/** What implements `Borrow<[T]>`, as `Concat` and `Join` take it: arrays, vectors, and slices by reference. */
function sliceOf({ solver, t, ref }: Goal): Answer {
  const elem = borrowedSliceElem(t);
  if (elem === 'unknown') return 'unknown';
  return elem && solver.unifier.tryUnify(elem, ref.args[0]) ? 'yes' : 'no';
}

function joinSeparator({ solver, t, ref }: Goal): Answer {
  if (t.kind !== 'ref') return t.kind === 'var' ? 'unknown' : 'no';
  const target = normalize(shallow(t.target));
  return solver.unifier.tryUnify(target.kind === 'slice' ? target.elem : target, ref.args[0]) ? 'yes' : 'no';
}

function rangeBounds({ solver, t, ref }: Goal): Answer {
  if (t.kind === 'tuple' && t.elems.length === 2) {
    const bound = solver.program.builtinType('Bound', [ref.args[0]]);
    return solver.unifier.tryUnify(t, { kind: 'tuple', elems: [bound, bound] }) ? 'yes' : 'no';
  }
  if (t.kind !== 'adt') return 'no';
  if (!RANGE_TYPES.has(t.def.builtin as string)) return 'no';
  if (t.def.builtin === 'RangeFull') return 'yes';
  return solver.unifier.tryUnify(t.args[0], ref.args[0]) ? 'yes' : 'no';
}

function borrow({ solver, t, ref }: Goal): Answer {
  const [q] = ref.args;
  // The type a key is looked up by comes from the argument (`set.contains(&[1][..])` by `[i32]`).
  const target = shallow(q);
  if (target.kind === 'var' && !target.v.literal) return 'unknown';
  if (solver.unifier.tryUnify(t, q)) return 'yes';
  if (t.kind === 'adt' && t.def.builtin === 'String' && target.kind === 'str') return 'yes';
  if (t.kind === 'adt' && t.def.builtin === 'Vec' && target.kind === 'slice') {
    return solver.unifier.tryUnify(t.args[0], target.elem) ? 'yes' : 'no';
  }
  if (t.kind === 'ref' && solver.unifier.tryUnify(t.target, q)) return 'yes';
  if (t.kind === 'adt' && t.def.builtin === 'Box' && solver.unifier.tryUnify(t.args[0], q)) return 'yes';
  return 'no';
}

function iterator({ solver, t, ref, name }: Goal): Answer {
  if (t.kind === 'var') return 'unknown';
  if (name === 'Iterator' && !isIterator(t)) return 'no';
  const item = intoIterItem(t);
  if (!item) return 'no';
  return !ref.item || solver.unifier.tryUnify(item, ref.item) ? 'yes' : 'no';
}

function iteratorWithCapability(goal: Goal, capability: 'back' | 'exact'): Answer {
  const hasCapability = iteratorCapability(goal.t, capability, goal.solver);
  return hasCapability === 'yes' && goal.ref.item ? iterator(goal) : hasCapability;
}

/** What a collection extends from: its items, or (as std's `Extend` of `Copy` items) a `&T`, or a map's `(&K, &V)`. */
function extendInto({ solver, t, ref }: Goal, map: boolean): Answer {
  const [target] = ref.args;
  if (solver.unifier.tryUnify(t, target)) return 'yes';
  const snapshot = solver.unifier.snapshot();
  if (map ? copiesPairFrom(solver, t, target) : copiesFrom(solver, t, target)) return 'yes';
  solver.unifier.rollback(snapshot);
  return 'no';
}

function copiesFrom(solver: TraitSolver, t: Type, target: Type): boolean {
  return t.kind === 'ref' && !t.mutable && solver.unifier.unify(t.target, target) && solver.isCopy(t.target);
}

function copiesPairFrom(solver: TraitSolver, t: Type, target: Type): boolean {
  const pair = shallow(target);
  if (t.kind !== 'tuple' || t.elems.length !== 2 || pair.kind !== 'tuple' || pair.elems.length !== 2) return false;
  return t.elems.every((elem, index) => copiesFrom(solver, shallow(elem), pair.elems[index]));
}

/** Collections of `Copy` elements also extend from references to them. */
function extend({ solver, t, ref }: Goal): Answer {
  if (t.kind === 'adt' && ['Box', 'Result', 'Option'].includes(t.def.builtin as string)) return 'no';
  const item = shallow(ref.args[0]);
  if (item.kind === 'ref' && t.kind === 'adt' && t.args.length === 1) {
    const snapshot = solver.unifier.snapshot();
    if (solver.unifier.unify(item.target, t.args[0]) && solver.isCopy(item.target))
      return collectionKeyAnswer(solver, t);
    solver.unifier.rollback(snapshot);
  }
  return fromIterator(solver, t, ref.args[0]);
}

function sum(goal: Goal): Answer {
  const { solver, t, ref } = goal;
  const [item] = ref.args;
  if (t.kind === 'adt' && (t.def.builtin === 'Result' || t.def.builtin === 'Option')) return fallibleSum(goal, t);
  // `Duration` sums `Duration`s and `&Duration`s, and has no `Product`.
  const duration = isBuiltin(t, 'Duration') && ref.trait.builtin === 'Sum';
  if (t.kind !== 'int' && t.kind !== 'float' && !duration) return 'no';
  const element = shallow(item);
  // std sums `T`s and `&T`s, but not `&mut T`s.
  if (element.kind === 'ref' && element.mutable) return 'no';
  const inner = element.kind === 'ref' ? shallow(element.target) : element;
  if (inner.kind === 'var') return solver.unifier.tryUnify(inner, t) ? 'yes' : 'unknown';
  return solver.unifier.tryUnify(inner, t) ? 'yes' : 'no';
}

/** `Result<T, E>` sums `Result<U, E>`s and `Option<T>` sums `Option<U>`s when `T` sums `U`s, stopping at an error. */
function fallibleSum({ solver, ref }: Goal, t: AdtType): Answer {
  const element = normalize(shallow(ref.args[0]));
  if (element.kind === 'var') return 'unknown';
  if (element.kind !== 'adt' || element.def !== t.def) return 'no';
  if (t.def.builtin === 'Result' && !solver.unifier.tryUnify(t.args[1], element.args[1])) return 'no';
  return solver.implements(t.args[0], { trait: ref.trait, args: [element.args[0]] });
}

function fromInto({ solver, t, ref }: Goal): Answer {
  if (ref.trait.builtin === 'Into') {
    const target = ref.args[0];
    return solver.implements(target, { trait: solver.program.traitDef('From'), args: [t] });
  }
  const source = normalize(shallow(ref.args[0]));
  if (source.kind === 'var') return inferNumericSource(solver, source, t);
  if (source.kind === 'adt' && ['ParseError', 'Unsigned', 'Signed', 'Indexed'].includes(source.def.builtin as string))
    return 'unknown';
  if (solver.unifier.tryUnify(t, source)) return 'yes';
  return conversionExists(solver, source, t);
}

/** The integer types std converts a `char` to with a check; wider ones convert without one. */
const CHECKED_FROM_CHAR = new Set(['u8', 'u16']);

// code-gauge-allow functionCognitiveComplexity -- Checked conversions have distinct applicability and element bounds.
function tryFrom({ solver, t, ref, name }: Goal): Answer {
  const other = normalize(shallow(ref.args[0]));
  const [source, target] = name === 'TryFrom' ? [other, t] : [t, other];
  if (source.kind === 'var' || target.kind === 'var') return unresolvedTryFrom(source, target);
  if (name === 'TryInto')
    return solver.implements(target, { trait: solver.program.traitDef('TryFrom'), args: [source] });
  const array = arrayTryFrom(source, target);
  if (array) {
    if (!solver.unifier.tryUnify(array.elem, array.array.elem)) return 'no';
    if (array.mode !== 'copy') return 'yes';
    return solver.implements(array.elem, { trait: solver.program.traitDef('Copy'), args: [] });
  }
  if (source.kind === 'int' && (target.kind === 'int' || target.kind === 'bool')) return 'yes';
  if (target.kind === 'char' && source.kind === 'int' && source.name === 'u32') return 'yes';
  if (source.kind === 'char' && target.kind === 'int' && CHECKED_FROM_CHAR.has(target.name)) return 'yes';
  return intoConversion(solver, source, target);
}

/** A conversion from or to a type not known yet, which no float literal has. */
function unresolvedTryFrom(source: Type, target: Type): Answer {
  const literal = source.kind === 'var' ? source.v.literal : target.kind === 'var' ? target.v.literal : undefined;
  return literal === 'float' ? 'no' : 'unknown';
}

function fromIterator(solver: TraitSolver, t: Type, item: Type): Answer {
  if (t.kind !== 'adt') return 'no';
  const element = shallow(item);
  switch (t.def.builtin) {
    case 'Vec':
    case 'VecDeque':
    case 'HashSet':
    case 'BTreeSet':
    case 'BinaryHeap': {
      return solver.unifier.tryUnify(t.args[0], item) ? collectionKeyAnswer(solver, t) : 'no';
    }
    case 'Box': {
      return boxFromIterator(solver, shallow(t.args[0]), item, element);
    }
    case 'String': {
      return stringFromIterator(element);
    }
    case 'HashMap':
    case 'BTreeMap': {
      return solver.unifier.tryUnify({ kind: 'tuple', elems: t.args }, item) ? collectionKeyAnswer(solver, t) : 'no';
    }
    case 'Result':
    case 'Option': {
      const inner = freshVar();
      const args = t.def.builtin === 'Result' ? [inner, t.args[1]] : [inner];
      if (!solver.unifier.tryUnify(item, solver.program.builtinType(t.def.builtin, args))) return 'no';
      return solver.implements(t.args[0], { trait: solver.program.traitDef('FromIterator'), args: [inner] });
    }
    default: {
      return 'no';
    }
  }
}

function stringFromIterator(element: Type): Answer {
  if (element.kind === 'var') return 'unknown';
  if (element.kind === 'char') return 'yes';
  return isStringPart(element) ? 'yes' : 'no';
}

function boxFromIterator(solver: TraitSolver, inner: Type, item: Type, element: Type): Answer {
  if (inner.kind === 'slice') return solver.unifier.tryUnify(inner.elem, item) ? 'yes' : 'no';
  if (inner.kind === 'str') return element.kind === 'var' ? 'unknown' : isStringPart(element) ? 'yes' : 'no';
  return 'no';
}

/** A derive bounds every type parameter by the trait, as `#[derive]` does. */
function derived({ t, name, all }: Goal): Answer | undefined {
  if (t.kind !== 'adt') return undefined;
  // A derived `Default` of an enum gives a variant without fields, which needs nothing of the type's parameters.
  if (name === 'Default' && t.def.kind === 'enum' && t.def.derives.has(name)) return 'yes';
  return t.def.derives.has(name) ? all(typeArguments(t)) : undefined;
}

function typeArguments(t: AdtType): Type[] {
  return t.args.filter((_, index) => !t.def.params[index]?.constType);
}

function isPrimitive(t: Type): boolean {
  return t.kind === 'int' || t.kind === 'float' || t.kind === 'bool' || t.kind === 'char';
}

function capturedTypes(t: Type & { kind: 'closure' }): Type[] {
  return (t.closure.captures ?? []).map(({ type, mode }) => (mode === 'value' ? type : ref(type, mode === 'mut')));
}

/**
 * Whether a closure is `Copy` (or `Clone`), which it is when what it captures is: a shared reference always, a
 * `&mut` never, a value when its type is.
 */
function closureCaptures(t: Type & { kind: 'closure' }, all: (types: Type[]) => Answer): Answer {
  const captures = t.closure.captures ?? [];
  if (captures.some((capture) => capture.mode === 'mut')) return 'no';
  const answer = all(captures.filter((capture) => capture.mode === 'value').map((capture) => capture.type));
  return answer === 'yes' && t.closure.unsettled ? 'unknown' : answer;
}

/**
 * What `String` (and `Box<str>`) collect from and extend with: `char`s, `&char`s, `&str`s, `String`s, and `Box<str>`s,
 * but not `&String`s.
 */
function isStringPart(type: Type): boolean {
  const t = normalize(shallow(type));
  if (t.kind === 'char') return true;
  if (t.kind === 'adt')
    return t.def.builtin === 'String' || (t.def.builtin === 'Box' && shallow(t.args[0]).kind === 'str');
  // std builds strings from `&str` and `&char`, not from mutable references.
  if (t.kind !== 'ref' || t.mutable) return false;
  const target = normalize(shallow(t.target));
  return target.kind === 'str' || target.kind === 'char';
}

function borrowedSliceElem(type: Type): Type | 'unknown' | undefined {
  if (type.kind === 'var') return 'unknown';
  if (type.kind === 'array') return type.elem;
  if (type.kind === 'adt' && type.def.builtin === 'Vec') return type.args[0];
  if (type.kind === 'adt' && type.def.builtin === 'Box') {
    const inner = normalize(shallow(type.args[0]));
    return inner.kind === 'slice' ? inner.elem : undefined;
  }
  if (type.kind !== 'ref') return undefined;
  const target = normalize(shallow(type.target));
  if (target.kind === 'var') return 'unknown';
  return target.kind === 'slice' ? target.elem : undefined;
}

function implementsAll(solver: TraitSolver, type: Type, traits: string[]): Answer {
  const answers = traits.map((trait) => solver.implements(type, { trait: solver.program.traitDef(trait), args: [] }));
  return answers.includes('no') ? 'no' : answers.every((answer) => answer === 'yes') ? 'yes' : 'unknown';
}
