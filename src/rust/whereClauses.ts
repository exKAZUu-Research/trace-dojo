import { CompileError } from '../interpreter/diagnostics';
import type { BoundAst, Generics } from './ast';
import { compileError, lowerBoundIfTrait, lowerType, type TypeScope } from './items';
import { checkFnSugarBounds } from './lifetimeElision';
import { checkConstParamType } from './typeParams';
import type { TraitRef, Type, TypeParam } from './types';

type LoweringStep = () => void;

/** Lowers the bounds of generic parameters and of their `where` clause. */
export function lowerGenericBounds(params: TypeParam[], generics: Generics, scope: TypeScope): void {
  lowerInAnyOrder([...typeParamBoundSteps(params, generics, scope), ...wherePredicateSteps(generics, scope)]);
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
    checkConstParamType(param, scope);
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
  onOtherType?: (type: Type, bounds: TraitRef[]) => void
): LoweringStep[] {
  return generics.where.map((predicate) => () => {
    const type = lowerType(predicate.type, scope);
    if (type.kind !== 'param') {
      // A function's bound on another type (`Vec<T>: Debug`) is checked at each call and assumed in its body.
      if (!onOtherType) {
        compileError(
          predicate.span,
          '型や impl の where 節で、型引数でない型に付ける境界は、この採点環境では使えません。'
        );
      }
      onOtherType(
        type,
        predicate.bounds.flatMap((bound) => lowerBoundIfTrait(bound, scope, type))
      );
      return;
    }
    if (predicate.bounds.some((bound) => bound.kind === 'maybeSized')) type.param.maybeUnsized = true;
    const bounds = predicate.bounds.flatMap((bound) => lowerBoundIfTrait(bound, scope, type));
    checkFnSugarBounds(bounds, predicate.span);
    if (elsewhere?.(type.param, bounds)) return;
    recordLifetimes(type.param, predicate.bounds);
    type.param.bounds.push(...bounds);
  });
}

function recordLifetimes(param: TypeParam, bounds: BoundAst[]): void {
  for (const bound of bounds) {
    if (bound.kind === 'lifetime' && !bound.capture) (param.outlives ??= []).push(bound.name);
  }
}
