import { compileError, type Module } from './items';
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
  if (layoutUnknown(type, new Set())) return false;
  const { size, align } = layoutOf(type);
  return size === 0 && align <= 1;
}

/**
 * Whether a type's layout is not what `layoutOf` gives: a type parameter's, a layout a `#[repr]` adjusts, or std's
 * types, whose declarations here leave out their storage (`Stdin { inner: () }`) and none of which is zero-sized.
 */
function layoutUnknown(type: Type, seen: Set<AdtDef>): boolean {
  const t = shallow(type);
  if (t.kind === 'param') return true;
  if (t.kind === 'adt') {
    if ((t.def.module as Module | undefined)?.isStd || t.def.reprAdjustsLayout) return true;
    if (seen.has(t.def)) return false;
    seen.add(t.def);
    const fields = t.def.variants.flatMap((variant) => variant.fields.map((field) => field.type));
    return [...t.args, ...fields].some((child) => layoutUnknown(child, seen));
  }
  return childTypes(t).some((child) => layoutUnknown(child, seen));
}
