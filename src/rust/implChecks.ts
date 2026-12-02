import type { ExecutionBudget } from '../interpreter/limits';
import type { ImplItem, SelfParam } from './ast';
import { containsFreeLifetime } from './boundLifetimes';
import { lifetimeOutlives } from './boundOutlives';
import { compileError, lowerType, type Module, type TypeScope } from './items';
import { STD_TRAITS_LEARNERS_IMPLEMENT } from './stdNames';
import { type FnDef, type ImplDef, sameType, type TraitDef, type Type, typeToString } from './types';

export function checkMethodQualifiers(fn: FnDef, decl: FnDef, trait: TraitDef, budget: ExecutionBudget): void {
  const span = fn.ast!.span;
  if (fn.selfMode !== decl.selfMode || fn.selfWrapper !== decl.selfWrapper) {
    compileError(span, `メソッド ${fn.name} の self の受け取り方が、トレイト ${trait.name} の宣言と違います。`);
  }
  checkMethodLifetimeBounds(fn, decl, trait, budget);
  if (!acceptsReceiverLifetime(fn, decl, trait)) {
    compileError(
      span,
      `メソッド ${fn.name} の self が要求するライフタイムは、トレイト ${trait.name} の宣言より長いです（E0308）。`
    );
  }
  if (Boolean(fn.ast?.isUnsafe) !== Boolean(decl.ast?.isUnsafe)) {
    compileError(span, `メソッド ${fn.name} の unsafe 指定が、トレイト ${trait.name} の宣言と違います（E0053）。`);
  }
}

function checkMethodLifetimeBounds(fn: FnDef, decl: FnDef, trait: TraitDef, budget: ExecutionBudget): void {
  const actual = fn.ast?.generics;
  const declared = decl.ast?.generics;
  const actualBinders = earlyBoundLifetimes(fn, budget);
  const declaredBinders = earlyBoundLifetimes(decl, budget);
  if (actualBinders.length !== declaredBinders.length) {
    compileError(
      fn.ast!.span,
      `メソッド ${fn.name} のライフタイム引数が、トレイト ${trait.name} の宣言と違います（E0195）。`
    );
  }
  if (!actual?.lifetimeBounds?.length || !declared) return;
  const names = new Map(trait.lifetimes.map((name, index) => [name, fn.impl?.traitLifetimeArgs?.[index]]));
  for (const [index, name] of declaredBinders.entries()) names.set(name, actualBinders[index]);
  const rename = (name: string): string => names.get(name) ?? name;
  const permitted = (declared.lifetimeBounds ?? []).map(({ name, outlives }) => ({
    name: rename(name),
    outlives: outlives.map(rename),
  }));
  const holds = lifetimeOutlives([...permitted, ...(fn.impl?.lifetimeBounds ?? [])], budget);
  for (const bound of actual.lifetimeBounds) {
    if (bound.outlives.every((shorter) => holds(bound.name, shorter))) continue;
    compileError(
      fn.ast!.span,
      `メソッド ${fn.name} のライフタイム境界は、トレイト ${trait.name} の宣言より厳しいです（E0276）。`
    );
  }
}

export function earlyBoundLifetimes(fn: FnDef, budget: ExecutionBudget): string[] {
  const uses = fn.ast?.lifetimeUses;
  if (!uses || !fn.ast) return [];
  if (uses.output.length === 0) return uses.bounds;
  const bound = new Set(uses.bounds);
  for (const name of uses.output) if (!constrainsInputLifetime(fn, name, budget)) bound.add(name);
  return fn.ast.generics.lifetimes.filter((name) => bound.has(name));
}

function constrainsInputLifetime(fn: FnDef, name: string, budget: ExecutionBudget): boolean {
  if (fn.ast?.selfParam?.lifetime === name) return true;
  return containsFreeLifetime(fn.paramTypes, name, budget, true);
}

function acceptsReceiverLifetime(fn: FnDef, decl: FnDef, trait: TraitDef): boolean {
  const required = fn.ast?.selfParam?.lifetime;
  if (!required || required === "'_" || fn.ast?.generics.lifetimes.includes(required)) return true;
  const offered = decl.ast?.selfParam?.lifetime;
  if (!offered || offered === "'_") return false;
  if (lifetimeOutlives(decl.ast?.generics.lifetimeBounds ?? [])(offered, "'static")) return true;
  const index = trait.lifetimes.indexOf(offered);
  const actual = fn.impl?.traitLifetimeArgs?.[index];
  return !!actual && lifetimeOutlives(fn.impl?.lifetimeBounds ?? [])(actual, required);
}

/** An `unsafe trait` needs an `unsafe impl` (E0200), and only it may have one (E0199). */
export function checkImplSafety(item: ImplItem, trait: TraitDef): void {
  if (trait.isUnsafe && !item.isUnsafe) {
    compileError(item.span, `トレイト ${trait.name} は unsafe なので、unsafe impl と書いてください（E0200）。`);
  }
  if (!trait.isUnsafe && item.isUnsafe) {
    compileError(item.span, `トレイト ${trait.name} は unsafe ではないので、unsafe impl にはできません（E0199）。`);
  }
}

/**
 * Requires each method of a trait impl to be one the trait declares. std's traits have more provided methods
 * (`Iterator::nth`, `Error::description`, ...) than they declare here, which an impl may not override in this
 * interpreter; telling those from a misspelled name would need std's whole surface, so one message covers both.
 */
export function checkImplMethods(item: ImplItem, trait: TraitDef): void {
  for (const method of item.methods) {
    if (trait.methods.has(method.name)) continue;
    if ((trait.module as Module | undefined)?.isStd) {
      compileError(
        method.span,
        `${trait.name} の ${method.name} を上書きすることは、この採点環境では使えません（${trait.name} にないメソッドなら、名前を確かめてください）。`
      );
    }
    compileError(method.span, `メソッド ${method.name} は、トレイト ${trait.name} にありません。`);
  }
}

export function resolveReceiver(def: FnDef, receiver: SelfParam | undefined, scope: TypeScope): void {
  const self = scope.selfType;
  if (!receiver?.type || !self) return;
  const type = lowerType(receiver.type, scope);
  if (sameType(type, self)) return;
  if (type.kind === 'ref' && sameType(type.target, self)) {
    def.selfMode = type.mutable ? 'mutRef' : 'ref';
    receiver.lifetime = type.lifetime;
    return;
  }
  if (type.kind === 'adt') {
    const wrapper = type.def.builtin;
    const target = type.args[0];
    if ((wrapper === 'Box' || wrapper === 'Rc' || wrapper === 'Arc') && sameType(target, self)) {
      def.selfWrapper = wrapper;
      return;
    }
    if (wrapper === 'Pin' && target.kind === 'ref' && target.mutable && sameType(target.target, self)) {
      def.selfWrapper = wrapper;
      receiver.lifetime = target.lifetime;
      return;
    }
  }
  compileError(receiver.span, `型を書いた self（self: ${typeToString(type)}）は、この採点環境では使えません。`);
}

/** Rejects impls of the standard library's traits that learning programs do not implement here. */
export function checkStdTraitImpl(item: ImplItem, impl: ImplDef, trait: TraitDef): void {
  const traitModule = trait.module as Module;
  if (!traitModule.isStd || (impl.module as Module).isStd) return;
  if (!STD_TRAITS_LEARNERS_IMPLEMENT.has(trait.name)) {
    compileError(item.span, `標準ライブラリのトレイト ${trait.name} の実装は、この採点環境では使えません。`);
  }
  if ((trait.name === 'Index' || trait.name === 'IndexMut') && isBuiltinSequence(impl.selfType)) {
    compileError(item.span, `標準のシーケンス型への ${trait.name} の実装は、この採点環境では使えません。`);
  }
}

function isBuiltinSequence(type: Type): boolean {
  if (type.kind === 'array' || type.kind === 'slice') return true;
  return type.kind === 'adt' && (type.def.builtin === 'Vec' || type.def.builtin === 'VecDeque');
}
