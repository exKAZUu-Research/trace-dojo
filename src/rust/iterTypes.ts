import type { Span } from './ast';
import type { Checker } from './checker';
import { normalize, Unifier } from './infer';
import { compileError, type Module, type Program } from './items';
import { projectionBounds } from './methods';
import { matchConcrete } from './runtimeTypes';
import { TraitSolver } from './traits';
import {
  adt,
  allSupertraits,
  CHAR,
  freshVar,
  hasVars,
  type ImplDef,
  ref,
  resolve,
  shallow,
  substitute,
  substituteTraitRef,
  type TraitRef,
  type Type,
  type TypeParam,
} from './types';

/** The shapes of the iterators that `IntoIterator` makes of a collection: by shared reference, by `&mut`, by value. */
const COLLECTION_SHAPES: Record<string, [string, string | undefined, string]> = {
  Vec: ['SliceIterShape', 'SliceIterMutShape', 'VecIntoIterShape'],
  VecDeque: ['VecDequeIterShape', 'VecDequeIterMutShape', 'VecDequeIntoIterShape'],
  BinaryHeap: ['BinaryHeapIterShape', undefined, 'BinaryHeapIntoIterShape'],
  HashSet: ['HashSetIterShape', undefined, 'HashSetIntoIterShape'],
  BTreeSet: ['BTreeSetIterShape', undefined, 'BTreeSetIntoIterShape'],
  HashMap: ['HashMapIterShape', 'HashMapIterMutShape', 'HashMapIntoIterShape'],
  BTreeMap: ['BTreeMapIterShape', 'BTreeMapIterMutShape', 'BTreeMapIntoIterShape'],
  Option: ['OptionIterShape', 'OptionIterShape', 'OptionIterShape'],
  Result: ['OptionIterShape', 'OptionIterShape', 'OptionIterShape'],
};

const RANGE_SHAPES: Record<string, string> = {
  Range: 'RangeShape',
  RangeInclusive: 'RangeInclusiveShape',
  RangeFrom: 'RangeFromShape',
};

// code-gauge-allow functionNcss -- Follows std's `IntoIterator` impls case by case.
export function intoIterItem(type: Type): Type | undefined {
  const t = normalize(shallow(type));
  const dynamic = dynIteratorTarget(t);
  if (dynamic) return iterationBound(dynamic)?.item;
  if (boundedType(t)) {
    const bound = iterationBound(t);
    return bound && (bound.item ?? adt((bound.trait.module as Module).program.adtDef('IntoItem'), [t]));
  }
  if (t.kind === 'array') return t.elem;
  if (t.kind === 'ref') return borrowedIterItem(t);
  if (t.kind !== 'adt') return undefined;
  if (!t.def.builtin) return userIteratorItem(t);
  switch (t.def.builtin) {
    case 'CaseIter': {
      return CHAR;
    }
    case 'EscapeDefault':
    case 'EscapeUnicode': {
      return CHAR;
    }
    case 'HashMap':
    case 'BTreeMap': {
      return { kind: 'tuple', elems: t.args };
    }
    case 'Vec':
    case 'VecDeque':
    case 'HashSet':
    case 'BTreeSet':
    case 'BinaryHeap':
    case 'Iter':
    case 'Option':
    case 'Result':
    case 'Receiver': {
      return t.args[0];
    }
    case 'Box': {
      const content = normalize(shallow(t.args[0]));
      return content.kind === 'slice' ? content.elem : iteratorItem(content);
    }
    case 'Range':
    case 'RangeInclusive':
    case 'RangeFrom': {
      return rangeItem(t);
    }
    default: {
      return undefined;
    }
  }
}

export function unavailableIteration(type: Type, span?: Span): string | undefined {
  const t = normalize(shallow(type));
  if (t.kind !== 'adt' || t.def.builtin !== 'Box' || normalize(shallow(t.args[0])).kind !== 'array') return;
  const message = 'Box<[T; N]> の所有権を移す繰り返しは、この採点環境では使えません。';
  if (span) compileError(span, message);
  return message;
}

function boxedElement(t: Type): Type | undefined {
  if (t.kind !== 'adt' || t.def.builtin !== 'Box') return undefined;
  const content = normalize(shallow(t.args[0]));
  return content.kind === 'slice' || content.kind === 'array' ? content.elem : undefined;
}

function borrowedIterItem(type: Extract<Type, { kind: 'ref' }>): Type | undefined {
  const target = normalize(shallow(type.target));
  // Only `&Receiver` iterates (`for x in &rx`); a `&mut` of one is no iterator.
  if (target.kind === 'adt' && target.def.builtin === 'Receiver' && !type.mutable) return target.args[0];
  // `impl Iterator for &mut I` of std makes a `&mut` of an iterator one too.
  const forwarded = type.mutable ? iteratorItem(target) : undefined;
  if (forwarded) return forwarded;
  if (target.kind === 'array' || target.kind === 'slice') return ref(target.elem, type.mutable);
  return target.kind === 'adt' ? borrowedCollectionItem(target, type.mutable) : undefined;
}

/** The items of a type that is an iterator itself, not only a collection that makes one. */
function iteratorItem(type: Type): Type | undefined {
  const abstract = type.kind === 'param' || type.kind === 'opaque';
  const iterates = abstract ? iterationBound(type)?.trait.builtin === 'Iterator' : isIterator(type);
  return iterates ? intoIterItem(type) : undefined;
}

function rangeItem(range: Extract<Type, { kind: 'adt' }>): Type | undefined {
  // A range iterates by `Step`, which integers and `char`s have and floats do not.
  const idx = normalize(shallow(range.args[0]));
  const steps = idx.kind === 'int' || idx.kind === 'char' || (idx.kind === 'var' && idx.v.literal !== 'float');
  return steps ? range.args[0] : undefined;
}

function borrowedCollectionItem(target: Extract<Type, { kind: 'adt' }>, mutable: boolean): Type | undefined {
  switch (target.def.builtin) {
    case 'Vec':
    case 'VecDeque': {
      return ref(target.args[0], mutable);
    }
    case 'Box': {
      const elem = boxedElement(target);
      return elem && ref(elem, mutable);
    }
    case 'HashSet':
    case 'BTreeSet':
    case 'BinaryHeap': {
      // Sets and heaps do not let their elements change in place, so `&mut` of them is no iterable.
      return mutable ? undefined : ref(target.args[0]);
    }
    case 'HashMap':
    case 'BTreeMap': {
      return { kind: 'tuple', elems: [ref(target.args[0]), ref(target.args[1], mutable)] };
    }
    case 'Option':
    case 'Result': {
      return ref(target.args[0], mutable);
    }
    default: {
      return undefined;
    }
  }
}

// code-gauge-allow functionCognitiveComplexity -- One case per kind of iterable type.
// code-gauge-allow functionNcss -- One case per kind of iterable type.
export function intoIterShape(program: Program, type: Type): Type | undefined {
  const t = normalize(shallow(type));
  const dynamic = dynIteratorTarget(t);
  if (dynamic) return program.shapeType('DynIteratorShape', [dynamic]);
  if (boundedType(t)) return iterationBound(t) && adt(program.adtDef('IntoShape'), [t]);
  if (t.kind === 'array') return program.shapeType('ArrayIntoIterShape', [t.elem]);
  if (t.kind === 'adt' && t.def.builtin === 'Box') {
    const content = normalize(shallow(t.args[0]));
    if (content.kind === 'slice') return program.shapeType('ArrayIntoIterShape', [content.elem]);
  }
  if (isUserIterator(t)) return program.shapeType('UserIterShape', [t]);
  const receiver = t.kind === 'ref' ? normalize(shallow(t.target)) : t;
  if (receiver.kind === 'adt' && receiver.def.builtin === 'Receiver') return program.shapeType('ReceiverShape');
  if (t.kind === 'ref') return borrowedIterShape(program, t.target, t.mutable);
  if (t.kind !== 'adt') return undefined;
  if (t.def.builtin === 'Iter') return t.args[1];
  if (t.def.builtin === 'CaseIter') return program.shapeType('CaseMappingShape');
  if (t.def.builtin === 'EscapeDefault' || t.def.builtin === 'EscapeUnicode')
    return program.shapeType('EscapeDefaultShape');
  const range = RANGE_SHAPES[t.def.builtin as string];
  if (range) return program.shapeType(range, [t.args[0]]);
  const shapes = COLLECTION_SHAPES[t.def.builtin as string];
  if (!shapes) return;
  const name = shapes[2];
  const args = ['Vec', 'VecDeque', 'BinaryHeap', 'Option', 'Result'].includes(t.def.builtin as string)
    ? [t.args[0]]
    : [];
  return program.shapeType(name, args);
}

function borrowedIterShape(program: Program, type: Type, mutable: boolean): Type | undefined {
  const target = normalize(shallow(type));
  if (target.kind === 'array' || target.kind === 'slice' || boxedElement(target)) {
    return program.shapeType(mutable ? 'SliceIterMutShape' : 'SliceIterShape');
  }
  if (target.kind !== 'adt') return undefined;
  if (target.def.builtin === 'Iter') return mutable ? program.shapeType('ByRefShape', [target.args[1]]) : undefined;
  const range = RANGE_SHAPES[target.def.builtin as string];
  if (range) return mutable ? program.shapeType('ByRefShape', [program.shapeType(range, [target.args[0]])]) : undefined;
  const name = COLLECTION_SHAPES[target.def.builtin as string]?.[mutable ? 1 : 0];
  if (!name) return;
  return program.shapeType(name, name === 'OptionIterShape' ? [ref(target.args[0], mutable)] : []);
}

export function inferredIteratorItem(c: Checker, type: Type, span: Span): Type | undefined {
  if (!hasVars(type)) return;
  const self = userIteratorTarget(type);
  if (!self) return;
  const candidates = iteratorCandidates(c, self);
  const item = freshVar();
  const apply = (impl: ImplDef): boolean => constrainIteratorItem(c, impl, self, item, span);
  if (candidates.length === 1) return apply(candidates[0]) ? item : undefined;
  if (candidates.length === 0) return;
  c.fallbackChecks.push(() => {
    resolve(self, true);
    if (hasVars(self) || !candidates.some(apply)) compileError(span, '繰り返すものの Iterator 実装が決まりません。');
  });
  return item;
}

function constrainIteratorItem(c: Checker, impl: ImplDef, self: Type, item: Type, span: Span): boolean {
  const subst = c.solver.matchImpl(impl, self);
  const associated = impl.assocTypes.get('Item');
  if (!subst || !associated) return false;
  c.unifyOrError(span, item, substitute(associated, subst));
  for (const [param, arg] of subst) {
    for (const bound of param.bounds) c.require(arg, substituteTraitRef(bound, subst), span);
    if (!param.maybeUnsized) c.requireTrait(arg, 'Sized', span);
  }
  return true;
}

function userIteratorTarget(type: Type): Type | undefined {
  const target = type.kind === 'ref' && type.mutable ? shallow(type.target) : type;
  const self = target.kind === 'adt' && target.def.builtin === 'Box' ? shallow(target.args[0]) : target;
  return self.kind === 'adt' && !self.def.builtin ? self : undefined;
}

function iteratorCandidates(c: Checker, self: Type): ImplDef[] {
  return c.program.impls.filter((impl) => {
    if (impl.trait?.trait.builtin !== 'Iterator') return false;
    const snapshot = c.unifier.snapshot();
    const matches = c.solver.matchImpl(impl, self) !== undefined;
    c.unifier.rollback(snapshot);
    return matches;
  });
}

/** The `Iterator` impl the program writes for a type of its own, with the impl's parameters bound for the type. */
export function userIteratorImpl(type: Type): { impl: ImplDef; subst: Map<TypeParam, Type> } | undefined {
  const t = normalize(shallow(type));
  if (t.kind !== 'adt' || t.def.builtin) return undefined;
  const program = (t.def.module as Module | undefined)?.program;
  for (const impl of program?.impls ?? []) {
    if (impl.trait?.trait.builtin !== 'Iterator') continue;
    const subst = new Map<TypeParam, Type>();
    const matches = matchConcrete(impl.selfType, t, new Set(impl.params), subst);
    if (matches && !surelyUnbounded(program as Program, impl, subst)) return { impl, subst };
  }
  return undefined;
}

/** Whether a type argument surely lacks a trait the impl's bounds require of it, so the impl does not apply. */
function surelyUnbounded(program: Program, impl: ImplDef, subst: Map<TypeParam, Type>): boolean {
  const solver = new TraitSolver(program, new Unifier());
  return impl.params.some((param) =>
    param.bounds.some((bound) => {
      const arg = subst.get(param);
      return arg !== undefined && solver.implements(arg, substituteTraitRef(bound, subst)) === 'no';
    })
  );
}

function userIteratorItem(type: Type): Type | undefined {
  const found = userIteratorImpl(type);
  const item = found?.impl.assocTypes.get('Item');
  return found && item && substitute(item, found.subst);
}

export const ITERATOR_BUILTINS: ReadonlySet<string> = new Set([
  'Iter',
  'Range',
  'RangeInclusive',
  'RangeFrom',
  'CaseIter',
  'EscapeDefault',
  'EscapeUnicode',
]);

/** Whether a type is an iterator itself, not only a collection that makes one: `IterImpl`, a range, or `&mut` of one. */
export function isIterator(type: Type): boolean {
  if (dynIteratorTarget(type)) return true;
  const shown = normalize(shallow(type));
  const t = shown.kind === 'ref' && shown.mutable ? normalize(shallow(shown.target)) : shown;
  if (t.kind === 'param' || t.kind === 'opaque') return true;
  if (isUserIterator(t)) return true;
  // A `Box` of an iterator is one too (`impl<I: Iterator> Iterator for Box<I>`).
  if (t.kind === 'adt' && t.def.builtin === 'Box') return isIterator(t.args[0]);
  return t.kind === 'adt' && ITERATOR_BUILTINS.has(t.def.builtin as string);
}

/** The program's iterator inside `&mut`s and `Box`es (`&mut Box<&mut C>` gives `C`), and whether a `&mut` reaches it. */
export function innerUserIterator(type: Type): { iterator: Type; borrowed: boolean } | undefined {
  let t = normalize(shallow(type));
  let borrowed = false;
  while ((t.kind === 'ref' && t.mutable) || (t.kind === 'adt' && t.def.builtin === 'Box')) {
    borrowed ||= t.kind === 'ref';
    t = normalize(shallow(t.kind === 'ref' ? t.target : t.args[0]));
  }
  return isUserIterator(t) ? { iterator: t, borrowed } : undefined;
}

export function isUserIterator(type: Type): boolean {
  const t = normalize(shallow(type));
  if (t.kind === 'ref') return t.mutable && userIteratorImpl(t.target) !== undefined;
  return userIteratorImpl(t) !== undefined;
}

/** The iterator that `&mut I` or `Box<I>` (whose `I` may be a trait object) forwards `Iterator`'s methods to. */
export function forwardedIterator(self: Type): Type | undefined {
  const t = normalize(shallow(self));
  if (t.kind === 'ref' && t.mutable) return t.target;
  if (t.kind === 'adt' && t.def.builtin === 'Box') return t.args[0];
  return undefined;
}

/**
 * A type known by its bounds: a type parameter, an `impl Trait`, or a projection, which has the bounds its trait
 * declares for the associated type (`type Iter: Iterator;`).
 */
export function boundedType(t: Type): boolean {
  return t.kind === 'param' || t.kind === 'opaque' || (t.kind === 'adt' && t.def.projection !== undefined);
}

export function iterationBound(type: Type): TraitRef | undefined {
  const bounds =
    type.kind === 'param'
      ? type.param.bounds
      : type.kind === 'opaque'
        ? type.opaque.bounds
        : type.kind === 'dyn'
          ? [type.trait]
          : type.kind === 'adt' && type.def.projection
            ? projectionBounds(type)
            : undefined;
  if (!bounds) return;
  const inherited = allSupertraits(bounds, type);
  return (
    inherited.find((bound) => bound.trait.builtin === 'Iterator') ??
    inherited.find((bound) => bound.trait.builtin === 'IntoIterator')
  );
}

export function dynIteratorTarget(type: Type): Extract<Type, { kind: 'dyn' }> | undefined {
  let t = normalize(shallow(type));
  while ((t.kind === 'ref' && t.mutable) || (t.kind === 'adt' && t.def.builtin === 'Box')) {
    t = normalize(shallow(t.kind === 'ref' ? t.target : t.args[0]));
  }
  return t.kind === 'dyn' && iterationBound(t)?.trait.builtin === 'Iterator' ? t : undefined;
}
