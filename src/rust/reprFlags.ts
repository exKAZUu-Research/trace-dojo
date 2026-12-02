import { compileError, type Module } from './items';
import { builtinLayout, layoutOf } from './natives/layout';
import { type AdtDef, childTypes, INT_NAMES, shallow, type Type, type TypeParam } from './types';
import { usageOf } from './unusedParams';

export function reprFlags(
  hints: readonly string[] | undefined,
  kind: AdtDef['kind']
): Pick<AdtDef, 'isReprC' | 'isReprTransparent' | 'explicitEnumTag'> {
  const tag = hints && (INT_NAMES.find((name) => hints.includes(name)) ?? (hints.includes('C') ? 'C' : undefined));
  return {
    isReprC: kind === 'struct' ? hints?.includes('C') : undefined,
    isReprTransparent: hints?.includes('transparent'),
    explicitEnumTag: kind === 'enum' ? tag : undefined,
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
  if (t.def.explicitEnumTag) return true;
  const isStd = (t.def.module as Module | undefined)?.isStd;
  let usage: ReturnType<typeof usageOf> | undefined;
  for (const [index, arg] of t.args.entries()) {
    if (!layoutUnknown(arg, seen, bound)) continue;
    if (isStd || !t.def.params[index]?.constType) return true;
    usage ??= usageOf(t.def);
    if (usage.params[index]) return true;
  }
  if (isStd) return builtinLayout(t.def.builtin, t.args) === undefined;
  if (seen.has(t.def)) return false;
  seen.add(t.def);
  return t.def.variants.some((variant) =>
    variant.fields.some((field) => layoutUnknown(field.type, seen, t.def.params))
  );
}
