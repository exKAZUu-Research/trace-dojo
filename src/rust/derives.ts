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
  return names;
}
