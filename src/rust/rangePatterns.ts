import type { Pattern } from './ast';
import type { Checker } from './checker';
import { endValue } from './exhaustiveness';
import { compileError } from './items';
import { intMin, resolve, type Type } from './types';

/** A range pattern runs forwards: `a..=b` with `a <= b` (E0030), and `a..b` with `a < b` (E0579). */
export function checkRangeOrder(c: Checker, pattern: Extract<Pattern, { kind: 'range' }>): void {
  if (!pattern.end) return;
  const lo = pattern.start ? rangeEnd(c, pattern.start) : minimumBound(resolve(pattern.end.ty!, true));
  const hi = rangeEnd(c, pattern.end);
  if (lo === undefined || hi === undefined || (pattern.inclusive ? lo <= hi : lo < hi)) return;
  compileError(
    pattern.span,
    pattern.inclusive
      ? '範囲のパターンの始まりは、終わり以下にしてください（E0030）。'
      : '終わりを含まない範囲のパターンの始まりは、終わりより小さくしてください（E0579）。'
  );
}

function minimumBound(type: Type): bigint | number | undefined {
  if (type.kind === 'int') return intMin(type.name);
  if (type.kind === 'float') return Number.NEGATIVE_INFINITY;
  if (type.kind === 'char') return 0n;
}

/** The value an end of a range pattern stands for: an integer, a code point, or a float. */
function rangeEnd(c: Checker, end: Pattern): bigint | number | undefined {
  if (end.kind === 'lit' && end.expr.kind === 'float') {
    const type = resolve(end.expr.ty!, true);
    return type.kind === 'float' && type.name === 'f32' ? end.expr.f32 : end.expr.value;
  }
  const value = c.annotations.constPatterns.get(end);
  if (typeof value === 'number') return value;
  return endValue(end, c.annotations);
}
