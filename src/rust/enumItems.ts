import type { EnumItem } from './ast';
import { constInteger, requiredConstInteger } from './constExpressions';
import { compileError, type TypeScope } from './items';
import { adt, type AdtDef, intMax, intMin, type IntName, intType } from './types';

/** The variant that `#[derive(Default)]` makes, marked `#[default]`, checked as rustc does. */
export function defaultVariant(item: EnumItem): number | undefined {
  const deriveDefault = item.attrs.derives.find((derive) => derive.name === 'Default');
  const defaults = item.variants.filter((variant) => variant.isDefault);
  if (!deriveDefault) {
    if (defaults.length > 0)
      compileError(defaults[0].span, '#[default] は、#[derive(Default)] を付けた列挙型の中にだけ書けます。');
    return undefined;
  }
  if (defaults.length === 0) {
    compileError(deriveDefault.span, '列挙型の #[derive(Default)] には、選択肢の1つに #[default] を付けてください。');
  }
  if (defaults.length > 1) compileError(defaults[1].span, '#[default] は、選択肢の1つにだけ付けてください。');
  if (defaults[0].shape !== 'unit') {
    compileError(defaults[0].span, '#[default] は、フィールドのない選択肢にだけ付けられます。');
  }
  return item.variants.indexOf(defaults[0]);
}

export function checkVariantNames(item: EnumItem): void {
  const names = new Set<string>();
  for (const variant of item.variants) {
    if (names.has(variant.name)) compileError(variant.span, `列挙子 ${variant.name} が2回宣言されています。`);
    names.add(variant.name);
  }
}

const unsettledDiscriminants = new WeakMap<AdtDef, () => void>();
const settlingDiscriminants = new WeakSet<AdtDef>();

/**
 * Leaves an enum's discriminants to {@link settleDiscriminants}: a constant can cast another enum's variant
 * (`A::X as isize`) whatever order the enums are lowered in, so each is evaluated when first needed.
 */
export function deferDiscriminants(def: AdtDef, item: EnumItem, module: TypeScope['module']): void {
  const params = new Map(def.params.map((param) => [param.name, param]));
  const scope: TypeScope = {
    module,
    params,
    selfType: adt(
      def,
      def.params.map((param) => ({ kind: 'param', param }))
    ),
  };
  unsettledDiscriminants.set(def, () => {
    settlingDiscriminants.add(def);
    try {
      for (const [index, discriminant] of discriminants(item, scope).entries())
        def.variants[index].discriminant = discriminant;
    } finally {
      settlingDiscriminants.delete(def);
    }
  });
}

export function settleDiscriminants(def: AdtDef): void {
  const settle = unsettledDiscriminants.get(def);
  unsettledDiscriminants.delete(def);
  settle?.();
}

/** A variant's discriminant, or `undefined` while its enum's own discriminants are being evaluated (a cycle). */
export function settledDiscriminant(def: AdtDef, variant: number): bigint | undefined {
  settleDiscriminants(def);
  return settlingDiscriminants.has(def) ? undefined : def.variants[variant].discriminant;
}

/**
 * The variants' discriminants: each written one a constant expression of the enum's `#[repr]` integer type (`isize`
 * without one), the others one more than the last.
 */
function discriminants(item: EnumItem, scope: TypeScope): bigint[] {
  const repr = item.attrs.repr ?? 'isize';
  let next = 0n;
  const seen = new Set<bigint>();
  const hasPayloadVariant = item.variants.some((variant) => variant.shape !== 'unit');
  return item.variants.map((variant) => {
    if (variant.discriminant && hasPayloadVariant) {
      // rustc takes them with a `#[repr]` integer type (E0732 without one), which this interpreter does not lay out.
      compileError(
        variant.discriminant.span,
        item.attrs.repr
          ? 'フィールドを持つ列挙子がある列挙型の、列挙子の値は、この採点環境では使えません。'
          : 'フィールドを持つ列挙子がある列挙型の列挙子に値を書くには、#[repr(u8)] などで整数の型を指定してください（E0732）。'
      );
    }
    const written = variant.discriminant;
    const message = `列挙子の値には、${repr} の定数の式を書いてください。`;
    // A written value that overflows the type evaluates as a wider integer, to report its range, not its form.
    const wide = written && constInteger(written, scope, intType('i128'));
    const discriminant =
      written && wide === undefined
        ? requiredConstInteger(written, scope, written.span, message, intType(repr))
        : (wide ?? next);
    checkDiscriminantRange(variant, discriminant, repr);
    if (seen.has(discriminant)) {
      compileError(item.span, `列挙型 ${item.name} の判別値 ${discriminant} が2回使われています（E0081）。`);
    }
    seen.add(discriminant);
    next = discriminant + 1n;
    return discriminant;
  });
}

function checkDiscriminantRange(variant: EnumItem['variants'][number], discriminant: bigint, repr: IntName): void {
  if (discriminant >= intMin(repr) && discriminant <= intMax(repr)) return;
  // One counted on from the previous variant is E0370; rustc reports a written one as an overflowing literal.
  const code = variant.discriminant ? '' : '（E0370）';
  compileError(
    variant.discriminant?.span ?? variant.span,
    `列挙子 ${variant.name} の値が ${repr} の範囲外です${code}。`
  );
}
