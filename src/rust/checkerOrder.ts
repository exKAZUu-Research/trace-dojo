import type { Obligation } from './checker';
import { compileError } from './items';
import type { Answer, TraitSolver } from './traits';
import { childTypes, type FnDef, shallow, type TraitRef, type Type, type TypeParam } from './types';

/**
 * The functions in the order their bodies are checked: those returning `impl Trait` first, so that a caller declared
 * above one sees its hidden type, whose auto traits (`Unpin`) the opaque type leaks.
 */
export function opaqueResultsFirst(fns: FnDef[]): FnDef[] {
  return [...fns.filter((fn) => hasOpaque(fn.ret)), ...fns.filter((fn) => !hasOpaque(fn.ret))];
}

export function hasOpaque(type: Type): boolean {
  const t = shallow(type);
  return t.kind === 'opaque' || childTypes(t).some(hasOpaque);
}

export class OpaqueObligations {
  bodyBounds: ReadonlyMap<TraitRef, TypeParam> = new Map();
  private readonly pending: (() => void)[] = [];

  inFunction(solver: TraitSolver, def: FnDef, run: () => void): void {
    const previous = this.bodyBounds;
    const bounds = new Map(def.extraBounds?.map(({ param, bound }) => [bound, param]));
    this.bodyBounds = bounds;
    try {
      withExtraBounds(bounds, () => solver.withAssumptions(def.wherePredicates, run));
    } finally {
      this.bodyBounds = previous;
    }
  }

  check(solver: TraitSolver, obligation: Obligation, unsatisfied: () => never): Answer | 'deferred' {
    solver.waitingForOpaque = false;
    const answer = solver.implements(obligation.type, obligation.ref);
    if (answer !== 'unknown' || !solver.waitingForOpaque) return answer;
    const bounds = this.bodyBounds;
    const { assumptions } = solver;
    this.pending.push(() =>
      withExtraBounds(bounds, () =>
        solver.withAssumptions(assumptions, () => {
          const final = solver.implements(obligation.type, obligation.ref);
          if (final === 'no') unsatisfied();
          if (final === 'unknown')
            compileError(
              obligation.span,
              '具体型の定まらない impl Trait の自動トレイト判定は、この採点環境では使えません。'
            );
        })
      )
    );
    return 'deferred';
  }

  finish(): void {
    for (const check of this.pending.splice(0)) check();
  }
}

function withExtraBounds(bounds: ReadonlyMap<TraitRef, TypeParam>, run: () => void): void {
  for (const [bound, param] of bounds) param.bounds.push(bound);
  try {
    run();
  } finally {
    for (const param of bounds.values()) param.bounds.pop();
  }
}
