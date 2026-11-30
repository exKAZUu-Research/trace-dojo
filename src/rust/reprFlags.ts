import { compileError } from './items';
import { layoutOf } from './natives/layout';
import { type AdtDef, childTypes, shallow, type Type } from './types';

/**
 * What an item's `#[repr]` hints tell its layout: `C` keeps a struct's fields in order, `transparent` allows one field
 * with a size, and `packed`, `align(N)` or an enum's `C` or integer tag change the layout in ways this environment does
 * not compute.
 */
export function reprFlags(
  hints: readonly string[] | undefined,
  kind: AdtDef['kind']
): Pick<AdtDef, 'isReprC' | 'isReprTransparent' | 'reprAdjustsLayout'> {
  const tagged = kind === 'enum' && hints?.some((hint) => hint === 'C' || /^[iu](?:8|16|32|64|128|size)$/.test(hint));
  return {
    isReprC: kind === 'struct' ? hints?.includes('C') : undefined,
    isReprTransparent: kind === 'struct' ? hints?.includes('transparent') : undefined,
    reprAdjustsLayout: tagged || hints?.some((hint) => hint === 'packed' || hint === 'align'),
  };
}

/**
 * Requires a `#[repr(transparent)]` struct to have at most one field with a size or an alignment (E0690), judged by
 * the field types' layouts: a program's own unit struct and `[u8; 0]` have neither, and a type parameter may have both.
 */
export function checkTransparentFields(def: AdtDef): void {
  if (!def.isReprTransparent) return;
  const nontrivial = (def.variants[0]?.fields ?? []).filter((field) => !isTrivial(field.type));
  if (nontrivial.length > 1) {
    compileError(
      def.span,
      '#[repr(transparent)] の構造体には、大きさのあるフィールドを一つだけ書いてください（E0690）。'
    );
  }
}

function isTrivial(type: Type): boolean {
  if (mentionsParam(type)) return false;
  const { size, align } = layoutOf(type);
  return size === 0 && align <= 1;
}

function mentionsParam(type: Type): boolean {
  const t = shallow(type);
  return t.kind === 'param' || childTypes(t).some(mentionsParam);
}
