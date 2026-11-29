import type { Generics } from './ast';
import { compileError, lowerType, type TypeScope } from './items';
import { newTypeParam, shallow, type TypeParam } from './types';

/**
 * The type parameters a generics list declares. A name may be declared once, in the list and in the item around it
 * (E0403): a later one would hide the earlier one from the lookup by name.
 */
export function declareTypeParams(generics: Generics, enclosing: readonly TypeParam[] = []): TypeParam[] {
  const names = new Set<string>();
  for (const param of generics.params) {
    if (enclosing.some((outer) => outer.name === param.name)) {
      compileError(param.span, `型引数 ${param.name} は、impl の型引数と同じ名前です。`);
    }
    if (names.has(param.name)) compileError(param.span, `型引数 ${param.name} が2回宣言されています。`);
    names.add(param.name);
  }
  return generics.params.map((param) => {
    const declared = newTypeParam(param.name);
    if (param.constType) declared.constType = param.constType;
    if (param.bounds.some((bound) => bound.kind === 'maybeSized')) declared.maybeUnsized = true;
    return declared;
  });
}

/** Rejects a const parameter whose type is not one stable Rust allows: an integer, `bool` or `char` (E0741). */
export function checkConstParamType(param: Generics['params'][number], scope: TypeScope): void {
  if (!param.constType) return;
  const type = shallow(lowerType(param.constType, scope));
  if (type.kind !== 'int' && type.kind !== 'bool' && type.kind !== 'char') {
    compileError(param.span, `const の型引数 ${param.name} の型には、整数・bool・char だけを書けます（E0741）。`);
  }
}
