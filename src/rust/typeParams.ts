import type { Generics, TypeAst } from './ast';
import { compileError } from './items';
import { newTypeParam, type TypeParam } from './types';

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

/**
 * Whether a const parameter's written type may be one stable Rust allows (an integer, `bool` or `char`): a path, which
 * an alias or `std::primitive::usize` may name, without generic arguments and other than a float, `str` or `String`.
 */
function isConstParamType(type: TypeAst): boolean {
  if (type.kind !== 'path') return false;
  const last = type.path.segments.at(-1)!;
  return !last.args && !NON_CONST_PARAM_TYPES.has(last.name);
}

const NON_CONST_PARAM_TYPES = new Set(['f32', 'f64', 'str', 'String']);
