import type { LocalVar } from './annotations';
import type { Span, TypeAst } from './ast';
import type { LoanError } from './loanGraph';
import { type Layout, layoutOf, NONE, regionsOf, relate, type RVar } from './regions';
import type { Regions } from './signatureInstance';
import type { ClosureType } from './types';

/**
 * Which regions of a closure's parameters its result may hold: `[param, region of the param, region of the result]`;
 * `capturedRegions` likewise for the regions of the variables it captures, and `captures` lists the regions of the
 * result that may hold borrows of what the closure itself holds.
 */
export interface ClosureSummary {
  edges: [number, number, number][];
  capturedRegions: [LocalVar, number, number][];
  captures: number[];
  /** `[param, region of the param]` for the regions of its parameters that a variable it captures may hold. */
  escapes: [number, number][];
  /** The closure's body, where rustc reports a parameter's borrow that escapes the call. */
  body: Span;
}

export interface ClosureBody {
  outlives: readonly (readonly [RVar, RVar])[];
  ret: RVar[];
  params: RVar[][];
  captures: [LocalVar, RVar[]][];
  captureLoans: RVar[];
  span: Span;
}

export interface SummaryCall {
  args: Layout[];
  result: Layout;
  callee: RVar;
  higherRanked: boolean[];
  higherRankedResult: ReadonlySet<RVar>;
  /** A region of a variable the closure captures, as the caller reaches it. */
  captured: (local: LocalVar, region: number) => RVar | undefined;
}

export function summarizeClosure(body: ClosureBody): ClosureSummary {
  const reached = reachedRegions(body.outlives, body.ret);
  const reachedCaptured = reachedRegions(
    body.outlives,
    body.captures.flatMap(([, regions]) => regions)
  );
  const summary: ClosureSummary = { edges: [], capturedRegions: [], captures: [], escapes: [], body: body.span };
  for (const [param, regions] of body.params.entries()) {
    for (const [index, region] of regions.entries()) {
      for (const retRegion of reached([region])) summary.edges.push([param, index, retRegion]);
      if (reachedCaptured([region]).length > 0) summary.escapes.push([param, index]);
    }
  }
  for (const [local, regions] of body.captures) {
    for (const [index, region] of regions.entries()) {
      for (const retRegion of reached([region])) summary.capturedRegions.push([local, index, retRegion]);
    }
  }
  summary.captures = reached(body.captureLoans);
  return summary;
}

/**
 * Reports a result borrowed through a lifetime that a parameter's annotation leaves out (`|v: &Vec<String>| &v[0]`,
 * `|s: &&str| *s`), or such a borrow stored in a variable the closure captures (`|x: &i32| store.push(x)`), and
 * returns the summary: without an expected signature to take it from, rustc takes such a
 * lifetime for every lifetime, which the result cannot name. `params` lists the closure's parameters that have no
 * expected signature, `regions` their regions in the closure's body.
 */
export function checkAnnotatedParams(
  summary: ClosureSummary,
  {
    params,
    regions,
    staticRegion,
  }: { params: readonly { type: TypeAst | undefined }[]; regions: readonly RVar[][]; staticRegion: RVar | undefined },
  errors: LoanError[]
): ClosureSummary {
  const higherRanked = ([param, region]: readonly [number, number, ...number[]]): boolean => {
    const type = params[param]?.type;
    if (!type) return false;
    // A lifetime the enclosing item names may be the result's own, so only the elided ones are checked then: by their
    // positions when the type's references are laid out plainly, else only the outermost.
    if (namesLifetime(type)) {
      const elided = elidedRegions(type);
      if (elided?.length === regions[param]?.length) return elided?.[region] === true;
      return region === 0 && type.kind === 'ref' && !isNamed(type.lifetime);
    }
    return regions[param]?.[region] !== staticRegion;
  };
  if (summary.edges.some(higherRanked)) errors.push({ span: summary.body, message: HIGHER_RANKED_RESULT });
  if (summary.escapes.some(higherRanked)) errors.push({ span: summary.body, message: HIGHER_RANKED_ESCAPE });
  return summary;
}

const HIGHER_RANKED_RESULT =
  'このクロージャーは、引数の参照から借りた値を返せません（呼び出すたびに違う寿命の参照を受け取るため）。';
const HIGHER_RANKED_ESCAPE =
  'このクロージャーは、引数の参照から借りた値を、捕捉した変数にしまえません（呼び出すたびに違う寿命の参照を受け取るため）。';

/** Whether a type names a lifetime other than `'_` and `'static`. */
function namesLifetime(type: TypeAst): boolean {
  switch (type.kind) {
    case 'ref': {
      return isNamed(type.lifetime) || namesLifetime(type.target);
    }
    case 'path': {
      return type.path.segments.some(
        (segment) => (segment.lifetimes ?? []).some(isNamed) || (segment.args ?? []).some(namesLifetime)
      );
    }
    case 'tuple': {
      return type.elems.some(namesLifetime);
    }
    case 'array':
    case 'slice': {
      return namesLifetime(type.elem);
    }
    case 'dyn': {
      return isNamed(type.lifetime);
    }
    default: {
      return false;
    }
  }
}

/**
 * For each region of a type made of references, tuples, arrays and slices, in the order its layout has them, whether
 * its lifetime is elided; undefined for a type whose regions come from a path's own lifetimes or arguments.
 */
function elidedRegions(type: TypeAst): boolean[] | undefined {
  switch (type.kind) {
    case 'ref': {
      const target = elidedRegions(type.target);
      // Behind a named reference (`&'a &str`), the elided lifetimes are implied to outlive it, so a result of `'a`
      // through them is fine.
      if (isNamed(type.lifetime)) return target && [false, ...target.map(() => false)];
      return target && [type.lifetime !== "'static", ...target];
    }
    case 'tuple': {
      const elems = type.elems.map(elidedRegions);
      return elems.every((elem) => elem !== undefined) ? elems.flat() : undefined;
    }
    case 'array':
    case 'slice': {
      return elidedRegions(type.elem);
    }
    case 'path': {
      // A type's own written lifetimes come first, then its arguments' regions (`Option<&str>` has its `&str`'s).
      const parts = type.path.segments.flatMap((segment) => [
        (segment.lifetimes ?? []).map((lifetime) => !isNamed(lifetime) && lifetime !== "'static"),
        ...(segment.args ?? []).map(elidedRegions),
      ]);
      return parts.every((part) => part !== undefined) ? parts.flat() : undefined;
    }
    case 'pointer': {
      return elidedRegions(type.target);
    }
    case 'dyn': {
      // A trait object's one region is its own lifetime, never an elided reference's.
      return [false];
    }
    case 'fnPointer':
    case 'never': {
      return [];
    }
    default: {
      return undefined;
    }
  }
}

function isNamed(lifetime: string | undefined): boolean {
  return lifetime !== undefined && lifetime !== "'_" && lifetime !== "'static";
}

/** The indexes of the target regions that the given regions reach through the outlives relations. */
function reachedRegions(outlives: readonly (readonly [RVar, RVar])[], targets: RVar[]): (from: RVar[]) => number[] {
  const edges = outlivesEdges(outlives);
  return (from) => {
    const seen = new Set(from);
    const stack = [...from];
    while (stack.length > 0) {
      for (const next of edges.get(stack.pop() as RVar) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    return targets.flatMap((region, index) => (seen.has(region) ? [index] : []));
  };
}

/** The regions each region outlives directly. */
function outlivesEdges(outlives: readonly (readonly [RVar, RVar])[]): Map<RVar, RVar[]> {
  const edges = new Map<RVar, RVar[]>();
  for (const [sup, sub] of outlives) {
    const list = edges.get(sup);
    if (list) list.push(sub);
    else edges.set(sup, [sub]);
  }
  return edges;
}

export function relateSummaryCall(
  closure: ClosureType,
  summary: ClosureSummary,
  call: SummaryCall,
  regions: Regions,
  errors: LoanError[]
): void {
  const params = closure.params.map((type) => layoutOf(type, regions.fresh, regions.staticRegion));
  const ret = layoutOf(closure.ret, regions.fresh);
  for (const [index, arg] of call.args.entries()) relate(regions.outlives, arg, params[index] ?? NONE);
  relate(regions.outlives, ret, call.result);
  const retRegions = regionsOf(ret);
  for (const [param, region, retRegion] of summary.edges) {
    // A bound `F: FnMut(&T) -> K` takes every lifetime of its reference, which `K` cannot name.
    if (call.higherRanked[param] && region === 0) errors.push({ span: summary.body, message: HIGHER_RANKED_RESULT });
    const from = regionsOf(params[param] ?? NONE)[region];
    if (from !== undefined && retRegions[retRegion] !== undefined) regions.outlives(from, retRegions[retRegion]);
  }
  relateCaptures(summary, call, retRegions, regions);
}

/** Relates the regions of what a closure captures, and of what it holds, to those of its result that may hold them. */
function relateCaptures(summary: ClosureSummary, call: SummaryCall, retRegions: RVar[], regions: Regions): void {
  const resultRegions = regionsOf(call.result);
  const captured = (from: RVar, retRegion: number): void => {
    if (retRegions[retRegion] === undefined) return;
    regions.outlives(from, retRegions[retRegion]);
    if (call.higherRankedResult.has(resultRegions[retRegion])) regions.outlives(from, regions.staticRegion());
  };
  for (const [local, region, retRegion] of summary.capturedRegions) {
    const from = call.captured(local, region);
    if (from !== undefined) captured(from, retRegion);
  }
  for (const retRegion of summary.captures) captured(call.callee, retRegion);
}
