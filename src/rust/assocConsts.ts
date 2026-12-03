import type { ImplItem, Span } from './ast';
import { checkConstCallbackTypes } from './constCallbackTypes';
import { normalizeSignature } from './infer';
import { compileError, type Module, visibilityScope, visibleFrom } from './items';
import type { TraitSolver } from './traits';
import { instantiateBoundType } from './typeAliases';
import {
  type ConstDef,
  type ImplDef,
  sameType,
  type Subst,
  substituteTraitRef,
  type TraitDef,
  type TraitRef,
  type Type,
  typeToString,
} from './types';

/**
 * The constant `Type::NAME` names: an inherent impl's, else the one trait impl of the type, of a trait in scope, that
 * gives it, by its own constant or its trait's default (`trait` set then); two traits giving it are ambiguous, as
 * rustc reports (E0034). A trait impl's constant is as visible as its trait, which being in scope settles.
 */
export function lookupAssociatedConst(
  solver: TraitSolver,
  module: Module,
  selfType: Type,
  name: string,
  span: Span,
  inScope: (trait: TraitDef) => boolean
): { def: ConstDef; subst: Subst; trait?: TraitRef } | undefined {
  const found = module.program.impls.flatMap((impl) => {
    const def =
      impl.consts.get(name) ??
      (impl.trait?.trait.consts.get(name)?.ast.value ? impl.trait.trait.consts.get(name) : undefined);
    const subst = def && solver.matchImpl(impl, selfType);
    if (!subst) return [];
    return [{ def, subst, trait: impl.trait && substituteTraitRef(impl.trait, subst) }];
  });
  const inherent = found.find((each) => !each.trait);
  if (inherent) {
    const { ast, module: owner } = inherent.def;
    if (!owner.isStd && !visibleFrom(visibilityScope(ast.vis, owner.namedModule, ast.span), module.namedModule)) {
      compileError(span, `${name} は非公開です（pub が付いていません）。`);
    }
    return { def: inherent.def, subst: inherent.subst };
  }
  const usable = found.filter((each) => inScope(each.trait!.trait));
  if (usable.length > 1) compileError(span, `定数 ${name} が、複数のトレイトにあります（E0034）。`);
  if (found.length > 0 && usable.length === 0) {
    compileError(
      span,
      `定数 ${name} はトレイト ${found[0].trait!.trait.name} のものなので、use でトレイトを取り込んでください。`
    );
  }
  const chosen = usable[0];
  return chosen && (chosen.def.impl ? { def: chosen.def, subst: chosen.subst } : chosen);
}

/**
 * Requires each constant of a trait impl to be one of the trait's (E0438), of the type the trait declares it with
 * (E0326), which `defer` checks once the constants' types are lowered.
 */
export function checkImplConsts(
  item: ImplItem,
  impl: ImplDef,
  trait: TraitDef,
  defer: (check: () => void) => void
): void {
  for (const constant of item.consts) {
    if (!trait.consts.has(constant.name)) {
      compileError(constant.span, `定数 ${constant.name} は、トレイト ${trait.name} にありません（E0438）。`);
    }
  }
  defer(() => {
    const { budget } = (impl.module as Module).program;
    const subst: Subst = new Map([
      [trait.self, impl.selfType],
      ...trait.params.map((param, index): [TraitDef['self'], Type] => [
        param,
        impl.trait?.args[index] ?? impl.selfType,
      ]),
    ]);
    const lifetimes = new Map(
      trait.lifetimes.map((name, index): [string, string] => {
        const actual = impl.traitLifetimeArgs?.[index];
        // An anonymous lifetime supplied by the impl stays free inside a callback, whose elision would bind it.
        return [name, actual && actual !== "'_" ? actual : `'#impl${index}`];
      })
    );
    for (const [name, def] of impl.consts) {
      const declared = trait.consts.get(name);
      if (!declared) continue;
      const instantiated = instantiateBoundType(declared.type, lifetimes, subst, def.ast.span, budget);
      const expected = normalizeSignature(instantiated, budget);
      const actual = normalizeSignature(def.type, budget);
      if (!sameType(expected, actual)) {
        compileError(
          def.ast.span,
          `定数 ${name} の型が、トレイト ${trait.name} の宣言（${typeToString(expected)}）と違います（E0326）。`
        );
      }
      checkConstCallbackTypes(expected, actual, def.ast.span, budget);
    }
  });
}
