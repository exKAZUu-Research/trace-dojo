import type { Generics, TypeAst } from './ast';
import { compileError, lowerType, type Module, type TypeScope } from './items';
import { newTypeParam, shallow, type Type, type TypeParam } from './types';

export function declareAssocTypeParams(
  generics: Generics,
  module: Module,
  enclosing: readonly TypeParam[]
): TypeParam[] {
  const constant = generics.params.find((param) => param.constType);
  if (constant) compileError(constant.span, '関連型自身の const 型引数は、この採点環境では使えません。');
  return declareTypeParams(generics, module, enclosing);
}

/**
 * The type parameters a generics list declares. A name may be declared once, in the list and in the item around it
 * (E0403): a later one would hide the earlier one from the lookup by name.
 */
export function declareTypeParams(
  generics: Generics,
  module: Module,
  enclosing: readonly TypeParam[] = []
): TypeParam[] {
  const names = new Set<string>();
  for (const param of generics.params) {
    if (enclosing.some((outer) => outer.name === param.name)) {
      compileError(param.span, `型引数 ${param.name} は、impl の型引数と同じ名前です。`);
    }
    if (names.has(param.name)) compileError(param.span, `型引数 ${param.name} が2回宣言されています。`);
    names.add(param.name);
  }
  const declared = generics.params.map((param) => {
    const type = newTypeParam(param.name);
    if (param.bounds.some((bound) => bound.kind === 'maybeSized')) type.maybeUnsized = true;
    return type;
  });
  let scope: TypeScope | undefined;
  for (const [index, param] of generics.params.entries()) {
    if (!param.constType) continue;
    scope ??= { module, params: new Map([...enclosing, ...declared].map((p) => [p.name, p])), selfType: undefined };
    declared[index].constType = constParamType(param.name, param.constType, scope);
  }
  return declared;
}

function constParamType(name: string, written: TypeAst, scope: TypeScope): () => Type {
  let resolved: Type | undefined;
  let resolving = false;
  return () => {
    if (resolved) return resolved;
    if (resolving) compileError(written.span, `const の型引数 ${name} の型が循環しています（E0391）。`);
    resolving = true;
    try {
      const type = shallow(lowerType(written, scope));
      if (type.kind !== 'int' && type.kind !== 'bool' && type.kind !== 'char') {
        compileError(written.span, `const の型引数 ${name} の型には、整数・bool・char だけを書けます（E0741）。`);
      }
      resolved = type;
      return type;
    } finally {
      resolving = false;
    }
  };
}
