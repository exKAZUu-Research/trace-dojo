import type { Generics, TypeAst } from './ast';
import { compileError } from './items';
import { INT_NAMES, newTypeParam, type TypeParam } from './types';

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
    if (param.constType && !isConstParamType(param.constType)) {
      compileError(param.span, `const の型引数 ${param.name} の型には、整数・bool・char だけを書けます（E0741）。`);
    }
    names.add(param.name);
  }
  return generics.params.map((param) => {
    const declared = newTypeParam(param.name);
    if (param.constType) declared.constType = param.constType;
    if (param.bounds.some((bound) => bound.kind === 'maybeSized')) declared.maybeUnsized = true;
    return declared;
  });
}

/** Whether a const parameter's type is one stable Rust allows: an integer, `bool` or `char`. */
function isConstParamType(type: TypeAst): boolean {
  const segments = type.kind === 'path' ? type.path.segments : [];
  const name = segments.length === 1 && !segments[0].args ? segments[0].name : undefined;
  return name !== undefined && ((INT_NAMES as readonly string[]).includes(name) || name === 'bool' || name === 'char');
}
