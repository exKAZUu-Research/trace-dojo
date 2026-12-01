import { CompileError } from '../interpreter/diagnostics';
import type { BoundAst, Generics } from './ast';
import { compileError, lowerBoundIfTrait, lowerType, type TypeScope } from './items';
import { checkFnSugarBounds } from './lifetimeElision';
import type { FnDef, TraitRef, Type, TypeParam, TypePredicate } from './types';

type LoweringStep = () => void;

/** Lowers the bounds of generic parameters and of their `where` clause. */
export function lowerGenericBounds(params: TypeParam[], generics: Generics, scope: TypeScope): void {
  lowerInAnyOrder([...typeParamBoundSteps(params, generics, scope), ...wherePredicateSteps(generics, scope)]);
}

export function lowerAssocGenericBounds(params: TypeParam[], generics: Generics, scope: TypeScope): TypePredicate[] {
  for (const { bounds } of [...generics.params, ...generics.where]) {
    for (const bound of bounds) {
      if ('boundLifetimes' in bound && bound.boundLifetimes?.length)
        compileError(bound.span, '高階の境界を持つ関連型の型引数は、この採点環境では使えません。');
      if (generics.params.length > 0 && bound.kind === 'lifetime' && !bound.capture)
        compileError(bound.span, '型引数に名前付きライフタイム境界を持つ関連型は、この採点環境では使えません。');
    }
  }
  const outer: TypePredicate[] = [];
  const own = new Set(params);
  lowerInAnyOrder([
    ...typeParamBoundSteps(params, generics, scope),
    ...wherePredicateSteps(generics, scope, (param, bounds) => {
      if (own.has(param)) return false;
      for (const bound of bounds) outer.push({ type: { kind: 'param', param }, bound });
      return true;
    }),
  ]);
  return outer;
}

/**
 * Runs each step, retrying the ones that fail once the others have run: a bound may name an associated type of a
 * parameter whose bound comes later (`F: Fn(I::Item), I: Iterator`), which rustc accepts in any order.
 */
export function lowerInAnyOrder(steps: LoweringStep[]): void {
  let pending = steps;
  while (pending.length > 0) {
    const failed: { step: LoweringStep; error: CompileError }[] = [];
    for (const step of pending) {
      try {
        step();
      } catch (error) {
        if (!(error instanceof CompileError)) throw error;
        failed.push({ step, error });
      }
    }
    if (failed.length === pending.length) throw failed[0].error;
    pending = failed.map(({ step }) => step);
  }
}

export function typeParamBoundSteps(params: TypeParam[], generics: Generics, scope: TypeScope): LoweringStep[] {
  return generics.params.map((param, index) => () => {
    const target = params[index];
    target.constType?.();
    const bounds = param.bounds.flatMap((bound) => lowerBoundIfTrait(bound, scope, { kind: 'param', param: target }));
    checkFnSugarBounds(bounds, param.span);
    recordLifetimes(target, param.bounds);
    target.bounds.unshift(...bounds);
  });
}

/**
 * The steps adding the bounds of a `where` clause to the type parameters they constrain, unless `elsewhere` takes
 * them (a method's bounds on its impl's parameters).
 */
export function wherePredicateSteps(
  generics: Generics,
  scope: TypeScope,
  elsewhere?: (param: TypeParam, bounds: TraitRef[]) => boolean,
  onOtherType?: (type: Type, bounds: TraitRef[]) => void,
  fn?: FnDef
): LoweringStep[] {
  return generics.where.map((predicate) => () => {
    const type = lowerType(predicate.type, scope);
    const bounds = predicate.bounds.flatMap((bound) => lowerBoundIfTrait(bound, scope, type));
    if (type.kind === 'param') checkFnSugarBounds(bounds, predicate.span);
    if (fn) recordMethodOutlives(fn, type, predicate.bounds);
    if (type.kind !== 'param') {
      // A function's bound on another type (`Vec<T>: Debug`) is checked at each call and assumed in its body.
      if (!onOtherType) {
        compileError(
          predicate.span,
          '型や impl の where 節で、型引数でない型に付ける境界は、この採点環境では使えません。'
        );
      }
      onOtherType(type, bounds);
      return;
    }
    applyParameterBounds(type.param, predicate.bounds, bounds, elsewhere);
  });
}

function applyParameterBounds(
  param: TypeParam,
  written: BoundAst[],
  bounds: TraitRef[],
  elsewhere?: (param: TypeParam, bounds: TraitRef[]) => boolean
): void {
  if (written.some((bound) => bound.kind === 'maybeSized')) param.maybeUnsized = true;
  if (elsewhere?.(param, bounds)) return;
  recordLifetimes(param, written);
  param.bounds.push(...bounds);
}

function recordMethodOutlives(fn: FnDef, type: Type, bounds: BoundAst[]): void {
  for (const lifetime of outlivesBounds(bounds)) (fn.whereOutlives ??= []).push({ type, lifetime });
}

export function outlivesBounds(bounds: BoundAst[]): string[] {
  return bounds.flatMap((bound) => {
    if (bound.kind === 'static') return ["'static"];
    return bound.kind === 'lifetime' && !bound.capture ? [bound.name] : [];
  });
}

function recordLifetimes(param: TypeParam, bounds: BoundAst[]): void {
  for (const bound of bounds) {
    if (bound.kind === 'lifetime' && !bound.capture) (param.outlives ??= []).push(bound.name);
  }
}
