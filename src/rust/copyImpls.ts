import type { ExecutionBudget } from '../interpreter/limits';
import { adtOutlives, paramLifetimes } from './adtOutlives';
import type { Span } from './ast';
import { compileError, type Module, type Program } from './items';
import type { TraitSolver } from './traits';
import {
  type AdtDef,
  type ImplDef,
  shallow,
  type Subst,
  substituteTraitRef,
  traitRefToString,
  type Type,
} from './types';

/**
 * Rejects a type that implements both `Copy` and `Drop`, derived or written (E0184), and a union that derives `Clone`
 * without implementing `Copy`, which its derived `Clone` copies it by (E0277).
 */
export function checkCopyImpls(program: Program): void {
  const impls = program.impls.filter((impl) => !(impl.module as Module).isStd);
  const dropped = new Set(impls.filter((impl) => isImplOf(impl, 'Drop')).map(selfAdt));
  const copies: [AdtDef | undefined, Span][] = [
    ...program.adts.filter((def) => def.derives.has('Copy')).map((def): [AdtDef, Span] => [def, def.span]),
    ...impls
      .filter((impl) => isImplOf(impl, 'Copy'))
      .map((impl): [AdtDef | undefined, Span] => [selfAdt(impl), impl.span as Span]),
  ];
  for (const [def, span] of copies) {
    if (def && dropped.has(def))
      compileError(span, `Drop を実装した型 ${def.name} には、Copy を実装できません（E0184）。`);
  }
  const copied = new Set(copies.map(([def]) => def));
  const uncopiedUnion = program.adts.find((def) => def.isUnion && def.derives.has('Clone') && !copied.has(def));
  if (uncopiedUnion) {
    compileError(
      uncopiedUnion.span,
      `共用体 ${uncopiedUnion.name} に Clone を derive するには、Copy も実装してください（E0277）。`
    );
  }
}

function isImplOf(impl: ImplDef, trait: string): boolean {
  return impl.trait?.trait.builtin === trait;
}

function selfAdt(impl: ImplDef): AdtDef | undefined {
  const self = shallow(impl.selfType);
  return self.kind === 'adt' ? self.def : undefined;
}

export function checkDropReceiver(
  solver: TraitSolver,
  impl: ImplDef,
  self: Extract<Type, { kind: 'adt' }>,
  budget: ExecutionBudget
): void {
  const declared: Subst = new Map();
  for (const [i, arg] of self.args.entries()) {
    const type = shallow(arg);
    if (type.kind !== 'param' || !impl.params.includes(type.param) || declared.has(type.param)) {
      compileError(impl.span, 'Drop の実装は型の一部にだけ特殊化できません（E0366）。');
    }
    declared.set(type.param, { kind: 'param', param: self.def.params[i] });
  }
  checkDropLifetimes(impl, self, declared, budget);
  checkDropTraitBounds(solver, impl, declared);
}

function checkDropTraitBounds(solver: TraitSolver, impl: ImplDef, declared: Subst): void {
  for (const [param, type] of declared) {
    const bounds = param.bounds.map((bound) => substituteTraitRef(bound, declared));
    if (!param.maybeUnsized) bounds.push({ trait: solver.program.traitDef('Sized'), args: [] });
    for (const bound of bounds) {
      if (bound.trait.builtin === 'Static') continue;
      if (solver.implements(type, bound) !== 'yes') {
        compileError(
          impl.span,
          `Drop の実装が必要とする ${traitRefToString(bound)} 境界は型の宣言にも必要です（E0367）。`
        );
      }
    }
  }
}

function checkDropLifetimes(
  impl: ImplDef,
  self: Extract<Type, { kind: 'adt' }>,
  declared: Subst,
  budget: ExecutionBudget
): void {
  const lifetimes = self.lifetimes?.filter((name) => name !== "'_") ?? [];
  if (lifetimes.includes("'static") || new Set(lifetimes).size !== lifetimes.length) {
    compileError(impl.span, 'Drop の実装は特定のライフタイムに特殊化できません（E0366）。');
  }
  const required = [
    ...(impl.lifetimeBounds ?? []),
    ...impl.params.map((param) => ({
      name: param.name,
      outlives: paramLifetimes(param),
    })),
  ];
  if (!required.some(({ outlives }) => outlives.length > 0)) return;
  const names = new Map(self.lifetimes?.map((name, i) => [name, self.def.lifetimeParams?.[i] ?? name]));
  for (const [param, type] of declared) {
    if (type.kind === 'param') names.set(param.name, type.param.name);
  }
  const holds = adtOutlives(self.def, budget);
  for (const { name, outlives } of required) {
    for (const lifetime of outlives) {
      if (!holds(names.get(name) ?? name, names.get(lifetime) ?? lifetime))
        compileError(impl.span, `Drop の実装が必要とする ${name}: ${lifetime} 境界は型の宣言にも必要です（E0367）。`);
    }
  }
}
