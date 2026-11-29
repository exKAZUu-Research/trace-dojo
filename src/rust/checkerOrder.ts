import { childTypes, type FnDef, shallow, type Type } from './types';

/**
 * The functions in the order their bodies are checked: those returning `impl Trait` first, so that a caller declared
 * above one sees its hidden type, whose auto traits (`Unpin`) the opaque type leaks.
 */
export function opaqueResultsFirst(fns: FnDef[]): FnDef[] {
  return [...fns.filter((fn) => hasOpaque(fn.ret)), ...fns.filter((fn) => !hasOpaque(fn.ret))];
}

export function hasOpaque(type: Type): boolean {
  const t = shallow(type);
  return t.kind === 'opaque' || childTypes(t).some(hasOpaque);
}
