import type { Span } from './ast';
import { compileError, type Module, visibilityScope, visibleFrom } from './items';
import type { TraitSolver } from './traits';
import { type ConstDef, type Subst, substituteTraitRef, type TraitDef, type TraitRef, type Type } from './types';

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
