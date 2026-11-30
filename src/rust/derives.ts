import type { Span } from './ast';
import { compileError } from './items';

/**
 * The traits a type derives, rejecting one derived twice as rustc does (E0119); a union's fields cannot be visited, so
 * it derives only `Clone` and `Copy`, as in rustc.
 */
export function derivedTraits(derives: readonly { name: string; span: Span }[], isUnion = false): Set<string> {
  const names = new Set<string>();
  for (const { name, span } of derives) {
    if (names.has(name)) compileError(span, `${name} を2回 derive しています。`);
    if (isUnion && name !== 'Clone' && name !== 'Copy') compileError(span, `共用体には ${name} を derive できません。`);
    names.add(name);
  }
  // A union's derived `Clone` copies it, which needs `Copy`; this reads the derive, not an `impl Copy` written apart.
  const clone = derives.find(({ name }) => name === 'Clone');
  if (isUnion && clone && !names.has('Copy')) {
    compileError(clone.span, '共用体に Clone を derive するには、Copy も derive してください（E0277）。');
  }
  return names;
}
