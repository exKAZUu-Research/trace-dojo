import type { AdtDef } from './types';

/**
 * What an item's `#[repr]` hints tell its layout: `C` keeps a struct's fields in order, and `packed`, `align(N)` or an
 * enum's `C` or integer tag change the layout in ways this environment does not compute.
 */
export function reprFlags(
  hints: readonly string[] | undefined,
  kind: AdtDef['kind']
): Pick<AdtDef, 'isReprC' | 'reprAdjustsLayout'> {
  const tagged = kind === 'enum' && hints?.some((hint) => hint === 'C' || /^[iu](?:8|16|32|64|128|size)$/.test(hint));
  return {
    isReprC: kind === 'struct' ? hints?.includes('C') : undefined,
    reprAdjustsLayout: tagged || hints?.some((hint) => hint === 'packed' || hint === 'align'),
  };
}
