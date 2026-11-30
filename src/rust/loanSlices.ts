import type { Pattern } from './ast';
import { normalize } from './infer';
import { shallow } from './types';

/**
 * The element a slice pattern's element matches, as rustc's `ConstantIndex` and `Subslice` projections do: an array's
 * elements count from its start, and a slice's after a `..` from its end. `[]` (an indexing expression) is any element.
 */
type ElementProjection =
  | { kind: 'index'; offset: number; minLength: number; fromEnd: boolean }
  | { kind: 'subslice'; from: number; to: number; fromEnd: boolean };

const INDEX = /^\[(-?)(\d+)\/(\d+)\]$/u;
const SUBSLICE = /^\[(\d+)\.\.(-?)(\d+)\]$/u;

/** Each element of a slice pattern with its projection from the place the pattern matches. */
export function slicePatternElements(pattern: Extract<Pattern, { kind: 'slice' }>): [Pattern, string][] {
  let t = pattern.ty && normalize(shallow(pattern.ty));
  while (t?.kind === 'ref') t = normalize(shallow(t.target));
  const { elems, restIndex } = pattern;
  const length = t?.kind === 'array' && t.len >= 0 ? t.len : undefined;
  const exact = length !== undefined;
  const minLength = length ?? elems.length - (restIndex === undefined ? 0 : 1);
  const projection = (index: number): string => {
    if (restIndex === undefined || index < restIndex) return `[${index}/${minLength}]`;
    const suffix = elems.length - index - 1;
    if (index === restIndex) return exact ? `[${index}..${minLength - suffix}]` : `[${index}..-${suffix}]`;
    return exact ? `[${minLength - suffix - 1}/${minLength}]` : `[-${suffix + 1}/${minLength}]`;
  };
  return elems.map((elem, index) => [elem, projection(index)]);
}

export function isSubsliceProjection(elem: string): boolean {
  return SUBSLICE.test(elem);
}

/** Whether two projections of the same place reach disjoint parts, as rustc's `place_projection_conflict` decides. */
export function disjointProjections(a: string, b: string): boolean {
  if (a === b || a === '[]' || b === '[]') return false;
  const left = parse(a);
  const right = parse(b);
  if (!left || !right) return true;
  if (left.kind === 'subslice' && right.kind === 'subslice') {
    // An array's subslices are disjoint when their ranges are; rustc assumes a slice's may overlap.
    return !left.fromEnd && !right.fromEnd && (left.to <= right.from || right.to <= left.from);
  }
  if (left.kind === 'subslice') return right.kind === 'index' && indexOutsideSubslice(right, left);
  if (right.kind === 'subslice') return indexOutsideSubslice(left, right);
  if (left.fromEnd === right.fromEnd) return left.offset !== right.offset;
  const [begin, end] = left.fromEnd ? [right, left] : [left, right];
  return begin.offset < Math.max(begin.minLength, end.minLength) - end.offset;
}

function parse(elem: string): ElementProjection | undefined {
  const index = INDEX.exec(elem);
  if (index) return { kind: 'index', offset: Number(index[2]), minLength: Number(index[3]), fromEnd: index[1] === '-' };
  const subslice = SUBSLICE.exec(elem);
  if (subslice)
    return { kind: 'subslice', from: Number(subslice[1]), to: Number(subslice[3]), fromEnd: subslice[2] === '-' };
  return undefined;
}

function indexOutsideSubslice(
  index: Extract<ElementProjection, { kind: 'index' }>,
  subslice: Extract<ElementProjection, { kind: 'subslice' }>
): boolean {
  if (!subslice.fromEnd) return index.offset < subslice.from || index.offset >= subslice.to;
  return index.fromEnd ? index.offset <= subslice.to : index.offset < subslice.from;
}
