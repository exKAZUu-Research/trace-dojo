import type { ExecutionBudget } from '../interpreter/limits';
import type { FnItem, Span } from './ast';
import {
  callableBinders,
  directLifetimes,
  traitArgumentTypes,
  traitBoundTypes,
  writtenAliasArguments,
} from './boundLifetimes';
import { compileError, type Module } from './items';
import { type AdtDef, borrowsSelf, childTypes, type FnDef, shallow, type TraitRef, type Type } from './types';

// The public arity differs for these wrappers whose modeled storage omits borrow lifetimes.
const STD_WRITTEN_LIFETIMES: Readonly<Record<string, number>> = {
  'std::fmt::Formatter': 1,
  'std::fmt::DebugStruct': 2,
  'std::fmt::DebugTuple': 2,
  'std::fmt::DebugList': 2,
  'std::fmt::DebugSet': 2,
  'std::fmt::DebugMap': 2,
  'std::io::StdinLock': 1,
  'std::io::StdoutLock': 1,
  'std::io::StderrLock': 1,
  'std::thread::Scope': 2,
};

/**
 * Requires a lifetime that the return type leaves out to be decided by the parameters, as rustc does (E0106): it is
 * that of `&self` or `&mut self`, or else of the only place for a lifetime in the parameters' types.
 */
export function checkElidedReturnLifetime(fn: FnDef, ast: FnItem): void {
  for (const [index, type] of fn.paramTypes.entries()) checkFnSugarElision(type, ast.params[index].span);
  checkFnSugarElision(fn.ret, ast.ret?.span ?? ast.span);
  // An argument of `impl Fn() -> &str` is a type parameter with the bound.
  for (const param of fn.params) checkFnSugarBounds(param.bounds, ast.span);
  if (ast.captureWithoutElided) checkInputCapture(fn, ast.selfParam, ast.captureWithoutElided);
  if (borrowsSelf(fn)) return;
  if (lifetimePlaces(fn.ret, true) === 0) return;
  const elision = inputElision(fn.paramTypes);
  if (elision.kind === 'one') return;
  compileError(
    ast.ret?.span ?? ast.span,
    elision.kind === 'none'
      ? '戻り値の型の参照には、ライフタイムを書いてください（引数に参照がないので、借りる元がありません）（E0106）。'
      : '戻り値の型の参照には、ライフタイムを書いてください（引数の参照が1つではないので、どの引数から借りた値を返すのか決まりません）（E0106）。'
  );
}

type InputElision = { kind: 'none' | 'ambiguous' } | { kind: 'one'; index: number; lifetime: string | undefined };

export function inputElision(types: readonly Type[], budget?: ExecutionBudget): InputElision {
  let candidate: InputElision = { kind: 'none' };
  for (const [index, type] of types.entries()) {
    let lifetime: string | undefined;
    const count = lifetimePlaces(type, false, true, {
      budget,
      found: (name) => (lifetime = name),
    });
    if (count === 0) continue;
    if (count > 1 || candidate.kind === 'one') return { kind: 'ambiguous' };
    candidate = { kind: 'one', index, lifetime };
  }
  return candidate;
}

function checkInputCapture(fn: FnDef, receiver: FnItem['selfParam'], span: Span): void {
  const elidedSelf = borrowsSelf(fn) && (!receiver?.lifetime || receiver.lifetime === "'_");
  if (elidedSelf || fn.paramTypes.some(hasAnonymousInputLifetime)) {
    compileError(span, '一部のライフタイムや型引数だけを捕まえる use<...> の境界は、この採点環境では使えません。');
  }
}

function hasAnonymousInputLifetime(type: Type): boolean {
  return lifetimePlaces(type, true) > 0 || lifetimePlaces(type, true, false) > 0;
}

type CountLifetime = (name: string | undefined, boundNames: readonly string[]) => number;

interface LifetimeWalk {
  count: CountLifetime;
  aliasArguments?: typeof writtenAliasArguments;
  budget?: ExecutionBudget;
}

function lifetimePlaces(
  type: Type,
  onlyElided: boolean,
  written = true,
  report?: { budget?: ExecutionBudget; found: (name: string | undefined) => void }
): number {
  const named = new Set<string>();
  const count: CountLifetime = (name, bound) => {
    if (name === undefined || name === "'_") {
      report?.found(undefined);
      return 1;
    }
    if (onlyElided || bound.includes(name) || named.has(name)) return 0;
    named.add(name);
    report?.found(name);
    return 1;
  };
  const walk = { count, aliasArguments: written ? writtenAliasArguments : undefined, budget: report?.budget };
  return countTypeLifetimes(type, walk, []);
}

function countTypeLifetimes(type: Type, walk: LifetimeWalk, bound: readonly string[]): number {
  walk.budget?.spend();
  const alias = walk.aliasArguments?.(type);
  if (alias) {
    const own = alias.lifetimes.reduce((total, name) => total + walk.count(name, bound), 0);
    return alias.types.reduce((total, arg) => total + countTypeLifetimes(arg, walk, bound), own);
  }
  const t = shallow(type);
  if (t.kind === 'fn') return 0;
  if (t.kind === 'dyn' || t.kind === 'opaque') return objectLifetimePlaces(t, walk, bound);
  let places = t.kind === 'ref' ? walk.count(t.lifetime, bound) : 0;
  if (t.kind === 'adt') {
    const count = walk.aliasArguments ? writtenAdtLifetimeCount(t.def) : (t.def.lifetimeParams?.length ?? 0);
    for (let index = 0; index < count; index++) places += walk.count(t.lifetimes?.[index], bound);
  }
  const parts = t.kind === 'ref' ? [t.target] : t.kind === 'adt' ? t.args : childTypesOf(t);
  for (const part of parts) places += countTypeLifetimes(part, walk, bound);
  return places;
}

function objectLifetimePlaces(
  t: Extract<Type, { kind: 'dyn' | 'opaque' }>,
  walk: LifetimeWalk,
  bound: readonly string[]
): number {
  const object = t.kind === 'dyn' && t.lifetime !== undefined ? walk.count(t.lifetime, bound) : 0;
  const bounds = t.kind === 'dyn' ? [t.trait] : t.opaque.bounds;
  return bounds.reduce((total, trait) => total + traitLifetimePlaces(trait, walk, bound), object);
}

function traitLifetimePlaces(trait: TraitRef, walk: LifetimeWalk, outer: readonly string[]): number {
  const bound = trait.boundLifetimes?.length ? [...outer, ...trait.boundLifetimes] : outer;
  let places = 0;
  for (const [index] of trait.trait.lifetimes.entries()) places += walk.count(trait.lifetimes?.[index], bound);
  for (const part of traitArgumentTypes(trait)) places += countTypeLifetimes(part, walk, bound);
  return places;
}

/**
 * Requires the output of each `Fn(..) -> ..` bound and `fn(..) -> ..` pointer in a type to elide its lifetimes from
 * its own inputs, as rustc does whatever the function around it has: `Fn() -> &str` and `fn(&str, &str) -> &str` are
 * E0106.
 */
export function checkFnSugarElision(type: Type, span: Span): void {
  const alias = writtenAliasArguments(type);
  if (alias) {
    for (const arg of alias.types) checkFnSugarElision(arg, span);
    return;
  }
  const t = shallow(type);
  if (t.kind === 'fn') {
    checkOwnElision(t, span, 'fn');
    for (const part of [...t.params, t.ret]) checkFnSugarElision(part, span);
    return;
  }
  if (t.kind === 'dyn' || t.kind === 'opaque') {
    checkFnSugarBounds(t.kind === 'dyn' ? [t.trait] : t.opaque.bounds, span);
    return;
  }
  const parts = t.kind === 'ref' ? [t.target] : t.kind === 'adt' ? t.args : childTypesOf(t);
  for (const part of parts) checkFnSugarElision(part, span);
}

export function checkFnSugarBounds(bounds: readonly TraitRef[], span: Span): void {
  for (const bound of bounds) {
    if (bound.fnSig) checkOwnElision(bound.fnSig, span, 'Fn');
    for (const part of traitBoundTypes(bound)) checkFnSugarElision(part, span);
  }
}

function checkOwnElision(sig: { params: readonly Type[]; ret: Type }, span: Span, form: 'fn' | 'Fn'): void {
  if (lifetimePlaces(sig.ret, true) === 0) return;
  const inputs = sig.params.reduce((places, param) => places + lifetimePlaces(param, false), 0);
  if (inputs !== 1) compileError(span, `${form}(..) -> .. の戻り値の参照には、ライフタイムを書いてください（E0106）。`);
}

function childTypesOf(t: Type): Type[] {
  if (t.kind === 'tuple') return t.elems;
  return t.kind === 'array' || t.kind === 'slice' ? [t.elem] : [];
}

/**
 * Requires an associated type's value in an impl to name its lifetimes, which no function's signature elides them
 * from: `type Out = &str;` is an error.
 */
export function checkAssocTypeLifetimes(type: Type, span: Span, declared: string[]): void {
  checkFnSugarElision(type, span);
  checkFieldLifetimes(type, span, declared, '関連型');
}

/**
 * Requires each lifetime of a type that an item defines (a field's, a type alias's, an associated type's) to be written
 * and declared, as rustc does.
 */
export function checkFieldLifetimes(type: Type, span: Span, declared: string[], what = 'フィールドの型'): void {
  const alias = writtenAliasArguments(type);
  if (alias) {
    for (const lifetime of alias.lifetimes) checkFieldLifetime(lifetime, span, declared, what);
    for (const arg of alias.types) checkFieldLifetimes(arg, span, declared, what);
    return;
  }
  checkStoredType(type, span, declared, what);
}

function checkStoredType(type: Type, span: Span, declared: string[], what: string): void {
  const t = shallow(type);
  if (t.kind === 'ref') checkFieldLifetime(t.lifetime, span, declared, what);
  if (t.kind === 'dyn' && t.lifetime) checkFieldLifetime(t.lifetime, span, declared, what);
  if (t.kind === 'adt') checkAdtLifetimes(t, span, declared, what);
  // A function pointer's references are its own parameters' and result's, which it elides by its own rules; a lifetime
  // it names is one its `for<'a>` binds or the item declares.
  if (t.kind === 'fn') {
    const known = [...declared, ...(t.boundLifetimes ?? [])];
    for (const part of [...t.params, t.ret]) checkNamedLifetimes(part, span, known);
    return;
  }
  if (t.kind === 'dyn') {
    checkStoredTrait(t.trait, span, declared, what);
    return;
  }
  for (const child of childTypes(t)) checkFieldLifetimes(child, span, declared, what);
}

function checkStoredTrait(trait: TraitRef, span: Span, declared: string[], what: string): void {
  const known = [...declared, ...(trait.boundLifetimes ?? [])];
  if (!trait.lifetimes && trait.trait.lifetimes.length > 0)
    compileError(
      span,
      `${what} の ${trait.trait.name} には、ライフタイムを ${trait.trait.lifetimes.length} 個書いてください（E0106）。`
    );
  for (const lifetime of trait.lifetimes ?? []) checkFieldLifetime(lifetime, span, known, what);
  for (const child of traitArgumentTypes(trait)) checkFieldLifetimes(child, span, known, what);
  if (trait.fnSig) for (const part of [...trait.fnSig.params, trait.fnSig.ret]) checkNamedLifetimes(part, span, known);
}

function checkAdtLifetimes(t: Extract<Type, { kind: 'adt' }>, span: Span, declared: string[], what: string): void {
  const expected = writtenAdtLifetimeCount(t.def);
  const lifetimes = t.lifetimes ?? [];
  // IterImpl also models owning iterators, which have no borrow lifetime at all.
  if (t.def.builtin === 'Iter' && lifetimes.length === 0) return;
  if (lifetimes.length !== expected) {
    compileError(span, `${what} ${t.def.name} には、ライフタイムを ${expected} 個書いてください（E0106）。`);
  }
  for (const lifetime of lifetimes) checkFieldLifetime(lifetime, span, declared, what);
}

export function writtenAdtLifetimeCount(def: AdtDef): number {
  const module = def.module as Module | undefined;
  const publicCount = module?.isStd ? STD_WRITTEN_LIFETIMES[`${module.path}::${def.name}`] : undefined;
  return publicCount ?? def.lifetimeParams?.length ?? 0;
}

/** Requires each lifetime a type names to be declared, leaving those it leaves out alone. */
function checkNamedLifetimes(type: Type, span: Span, declared: string[]): void {
  const alias = writtenAliasArguments(type);
  if (alias) {
    checkExplicitNames(alias.lifetimes, span, declared);
    for (const arg of alias.types) checkNamedLifetimes(arg, span, declared);
    return;
  }
  const t = shallow(type);
  checkExplicitNames(directLifetimes(t), span, declared);
  const known = [...declared, ...(callableBinders(t) ?? [])];
  if (t.kind === 'dyn') checkExplicitNames(t.trait.lifetimes ?? [], span, known);
  const children = t.kind === 'dyn' ? traitBoundTypes(t.trait) : childTypes(t);
  for (const child of children) checkNamedLifetimes(child, span, known);
}

function checkExplicitNames(names: (string | undefined)[], span: Span, declared: string[]): void {
  for (const name of names) if (name && name !== "'_") checkFieldLifetime(name, span, declared);
}

function checkFieldLifetime(
  lifetime: string | undefined,
  span: Span,
  declared: string[],
  what = 'フィールドの型'
): void {
  if (!lifetime || lifetime === "'_") compileError(span, `${what}には、ライフタイムを書いてください（E0106）。`);
  if (lifetime !== "'static" && !declared.includes(lifetime)) {
    compileError(span, `ライフタイム ${lifetime} が宣言されていません。`);
  }
}
