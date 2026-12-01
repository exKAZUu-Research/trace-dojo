import type { TypeAliasItem } from './ast';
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

export function renameAliasLifetimes(type: Type, names: ReadonlyMap<string, string | undefined>): Type {
  const mapped = mapChildren(type, (child) => renameAliasLifetimes(child, names));
  const rename = (name: string): string | undefined => (names.has(name) ? names.get(name) : name);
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
