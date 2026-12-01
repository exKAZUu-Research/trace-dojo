import { compileError, type Module } from './items';
import { builtinLayout, layoutOf } from './natives/layout';
import { type AdtDef, childTypes, shallow, type Type, type TypeParam } from './types';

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
  const alignment = hints?.some((hint) => hint === 'packed' || hint === 'align');
  return {
    isReprC: kind === 'struct' ? hints?.includes('C') : undefined,
    isReprTransparent: hints?.includes('transparent'),
    reprAdjustsLayout: tagged ? 'enumTag' : alignment ? 'alignment' : undefined,
  };
}

export function checkTransparentFields(def: AdtDef): void {
  if (!def.isReprTransparent) return;
  const nontrivial = (def.variants[0]?.fields ?? []).filter((field) => !isTrivial(field.type));
  if (nontrivial.length > 1) {
    const owner = def.kind === 'enum' ? '列挙子' : '構造体';
    compileError(
      def.span,
      `#[repr(transparent)] の${owner}には、サイズが 0 でないかアラインメントが 1 より大きいフィールドを二つ以上は書けません（E0690）。`
    );
  }
}

function isTrivial(type: Type): boolean {
  if (layoutUnknown(type, new Set())) return false;
  const { size, align } = layoutOf(type);
  return size === 0 && align <= 1;
}

function layoutUnknown(type: Type, seen: Set<AdtDef>, bound: readonly TypeParam[] = []): boolean {
  const t = shallow(type);
  if (t.kind === 'param') return !bound.includes(t.param);
  if (t.kind !== 'adt') return childTypes(t).some((child) => layoutUnknown(child, seen, bound));
  if (t.def.reprAdjustsLayout) return true;
  if (t.args.some((arg) => layoutUnknown(arg, seen, bound))) return true;
  if ((t.def.module as Module | undefined)?.isStd) return builtinLayout(t.def.builtin, t.args) === undefined;
  if (seen.has(t.def)) return false;
  seen.add(t.def);
  return t.def.variants.some((variant) =>
    variant.fields.some((field) => layoutUnknown(field.type, seen, t.def.params))
  );
}
