import type { ExecutionBudget } from '../interpreter/limits';
import type { Span, TypeAliasItem } from './ast';
import { callableBinders, containsFreeLifetime } from './boundLifetimes';
import { argumentFor } from './genericArgs';
import { compileError, lowerType, type Module, type TypeScope } from './items';
import { checkFieldLifetimes, checkFnSugarElision } from './lifetimeElision';
import { declareTypeParams } from './typeParams';
import { mapChildren, shallow, type Subst, substitute, type Type, type TypeParam } from './types';

/**
 * A type alias's parameters and the type it stands for, lowered once when first asked for, which reports an alias
 * that uses itself (E0391).
 */
export function typeAlias(item: TypeAliasItem, module: Module): { params: TypeParam[]; resolve: () => Type } {
  let resolved: Type | undefined;
  let resolving = false;
  const params = declareTypeParams(item.generics, module);
  const scope: TypeScope = { module, params: new Map(params.map((param) => [param.name, param])), selfType: undefined };
  const resolve = (): Type => {
    if (resolved) return resolved;
    if (resolving) compileError(item.span, `型の別名 ${item.name} が、自分自身を使っています（E0391）。`);
    resolving = true;
    try {
      for (const [index, param] of item.generics.params.entries()) {
        if (!param.defaultType) continue;
        const written = argumentFor(param.defaultType, params[index]);
        const type = lowerType(written, scope);
        validateAliasType(type, written.span, item.generics.lifetimes);
        params[index].defaultType = type;
      }
      const type = lowerType(item.type, scope);
      validateAliasType(type, item.span, item.generics.lifetimes);
      resolved = type;
    } finally {
      resolving = false;
    }
    return resolved;
  };
  return { params, resolve };
}

function validateAliasType(type: Type, span: Span, declared: string[]): void {
  checkFieldLifetimes(type, span, declared, '型の別名');
  checkFnSugarElision(type, span);
}

export function instantiateBoundType(
  type: Type,
  names: ReadonlyMap<string, string | undefined>,
  subst: Subst,
  span: Span,
  budget: ExecutionBudget
): Type {
  if (names.size === 0 && subst.size === 0) return type;
  return renameType(type, { rename: (name) => (names.has(name) ? names.get(name) : name) }, subst, span, budget);
}

interface BinderScope {
  rename: (name: string) => string | undefined;
  checkArgument?: (type: Type) => void;
}

function renameType(source: Type, scope: BinderScope, subst: Subst, span: Span, budget: ExecutionBudget): Type {
  budget.spend();
  const type = shallow(source);
  if (type.kind === 'param') {
    const argument = subst.get(type.param);
    if (argument) scope.checkArgument?.(argument);
    return argument ?? type;
  }
  if (type.kind === 'opaque' || type.kind === 'closure') return substitute(type, subst);
  const binders = callableBinders(type);
  const inner = binders?.length ? underBinders(binders, scope, span, budget) : scope;
  const mapped = mapChildren(type, (child) => renameType(child, inner, subst, span, budget));
  if (mapped.kind === 'dyn' && mapped.trait.lifetimes) {
    const lifetimes = mapped.trait.lifetimes.map((name) => inner.rename(name) ?? "'_");
    return renameDirectLifetimes({ ...mapped, trait: { ...mapped.trait, lifetimes } }, scope.rename);
  }
  return renameDirectLifetimes(mapped, scope.rename);
}

function renameDirectLifetimes(mapped: Type, rename: BinderScope['rename']): Type {
  if (mapped.kind === 'ref' && mapped.lifetime) return { ...mapped, lifetime: rename(mapped.lifetime) };
  if (mapped.kind === 'dyn' && mapped.lifetime) {
    const lifetime = rename(mapped.lifetime) ?? "'_";
    return { ...mapped, lifetime, objectLifetime: lifetime === "'static" ? 'static' : undefined };
  }
  if (mapped.kind === 'adt' && mapped.lifetimes) {
    const lifetimes = mapped.lifetimes.map((name) => rename(name) ?? "'_");
    return { ...mapped, lifetimes };
  }
  return mapped;
}

function underBinders(binders: string[], outer: BinderScope, span: Span, budget: ExecutionBudget): BinderScope {
  budget.spend(binders.length);
  const bound = new Set(binders);
  const checked = new Set<Type>();
  return {
    rename(name) {
      if (bound.has(name)) return name;
      const result = outer.rename(name);
      if (result && bound.has(result)) captureError(result, span);
      return result;
    },
    checkArgument(type) {
      if (checked.has(type)) return;
      checked.add(type);
      outer.checkArgument?.(type);
      for (const name of bound) if (containsFreeLifetime([type], name, budget)) captureError(name, span);
    },
  };
}

function captureError(name: string, span: Span): never {
  return compileError(
    span,
    `型に渡すライフタイム ${name} が for<...> の名前と重なる型は、この採点環境では使えません。`
  );
}
