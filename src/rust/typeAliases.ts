import type { Span, TypeAliasItem } from './ast';
import { argumentFor } from './genericArgs';
import { compileError, lowerType, type Module, type TypeScope } from './items';
import { checkFieldLifetimes } from './lifetimeElision';
import { declareTypeParams } from './typeParams';
import { mapChildren, type Type, type TypeParam } from './types';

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
        if (param.defaultType)
          params[index].defaultType = lowerType(argumentFor(param.defaultType, params[index]), scope);
      }
      resolved = lowerType(item.type, scope);
      checkFieldLifetimes(resolved, item.span, item.generics.lifetimes, '型の別名');
    } finally {
      resolving = false;
    }
    return resolved;
  };
  return { params, resolve };
}

export function renameAliasLifetimes(type: Type, names: ReadonlyMap<string, string | undefined>, span: Span): Type {
  return renameType(type, (name) => (names.has(name) ? names.get(name) : name), span);
}

type RenameLifetime = (name: string) => string | undefined;

function renameType(type: Type, rename: RenameLifetime, span: Span): Type {
  const binders =
    type.kind === 'dyn' ? type.trait.boundLifetimes : type.kind === 'fn' ? type.boundLifetimes : undefined;
  const inner = binders?.length ? underBinders(binders, rename, span) : rename;
  const mapped = mapChildren(type, (child) => renameType(child, inner, span));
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

function underBinders(binders: string[], rename: RenameLifetime, span: Span): RenameLifetime {
  const bound = new Set(binders);
  return (name) => {
    if (bound.has(name)) return name;
    const result = rename(name);
    if (result && bound.has(result)) {
      compileError(
        span,
        `型の別名に渡すライフタイム ${result} が for<...> の名前と重なる型は、この採点環境では使えません。`
      );
    }
    return result;
  };
}
