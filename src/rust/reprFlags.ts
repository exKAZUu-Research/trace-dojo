import type { AdtDef } from './types';

/** What a struct's `#[repr]` hints tell its layout. */
export function reprFlags(hints: readonly string[] | undefined): Pick<AdtDef, 'isReprC' | 'reprAdjustsLayout'> {
  return {
    isReprC: hints?.includes('C'),
    reprAdjustsLayout: hints?.some((hint) => hint === 'packed' || hint === 'align'),
  };
}
