import { ExecutionLimitError } from '../interpreter/limits';
import type { PathAst, Span, TypeAst } from './ast';
import { argumentFor } from './genericArgs';
import { compileError, lowerType, type Module, resolveTraitPath, type TypeScope } from './items';
import { intoIterItem, iterationBound } from './iterTypes';
import type { TraitSolver } from './traits';
import {
  adt,
  type AdtDef,
  allSupertraits,
  type AssocTypeDef,
  freshVar,
  type ImplDef,
  MAX_TRAIT_DEPTH,
  newTypeParam,
  sameTraitInputs,
  sameType,
  shallow,
  type Subst,
  substitute,
  substituteTraitRef,
  type TraitDef,
  type TraitRef,
  traitRefToString,
  type Type,
  type TypeParam,
  type TypePredicate,
  typeToString,
} from './types';

export function lowerAssocItemPath(path: PathAst, owner: TypeParam, scope: TypeScope): Type {
  const last = path.segments.at(-1)!;
  return assocTypeOf({ kind: 'param', param: owner }, last.name, undefined, scope, path.span, last.args);
}

/** `<T as Trait>::Name` or `<T>::Name`. */
export function lowerQualifiedPath(
  path: PathAst,
  qualified: NonNullable<PathAst['segments'][number]['qualified']>,
  scope: TypeScope
): Type {
  if (path.segments.length !== 2) compileError(path.span, '<T as Trait>:: の後には、関連型の名前を1つ書いてください。');
  const self = lowerType(qualified.self, scope);
  const written = qualified.trait && resolveTraitPath(qualified.trait, scope, self);
  // A parameter's own bound (`<T as Super>::Out` where `T: Super`) gives the same type as `T::Out`.
  const t = shallow(self);
  const own =
    written && t.kind === 'param' ? t.param.bounds.find((bound) => sameTraitInputs(bound, written)) : undefined;
  const trait = own ?? written;
  const item = path.segments[1];
  return assocTypeOf(self, item.name, trait, scope, path.span, item.args);
}

export const ITERATION_TRAITS = new Set(['Iterator', 'IntoIterator', 'DoubleEndedIterator', 'ExactSizeIterator']);

/**
 * The associated type `name` of a type, of the trait given or else of the bounds or the impl it has: what a bound sets
 * (`T: Add<Output = T>`), a type parameter added for it in a signature, or the projection `<T as Trait>::Name`, which
 * resolves once the type is known. A generic associated type takes `args` after the trait's (`Self::Item<T>`).
 */
// code-gauge-allow functionCognitiveComplexity -- Follows rustc's resolution of associated types case by case.
export function assocTypeOf(
  self: Type,
  name: string,
  trait: TraitRef | undefined,
  scope: TypeScope,
  span: Span,
  written: TypeAst[] = []
): Type {
  const t = shallow(self);
  const bound = trait ?? boundWithAssoc(self, name, scope, span);
  const assoc = bound.trait.assocTypes.get(name);
  const args = lowerAssocArguments(name, written, assoc?.params ?? [], scope, span);
  const iteration = ITERATION_TRAITS.has(bound.trait.builtin ?? '');
  // Only the function's own parameter gets its `Item` as a parameter of the signature: an impl's or a trait's `I`
  // keeps its bound, which every use of the impl checks, and its `I::Item` is a projection.
  const ownParam = t.kind === 'param' && !t.param.isSelf && scope.ownParams?.includes(t.param) !== false;
  const set = (name === 'Item' ? bound.item : undefined) ?? bound.assoc?.get(name) ?? declaredAssocType(t, bound, name);
  if (set) return resolveDeclaredEqualities(set);
  if (name === 'Item' && iteration && ownParam) {
    const item = assocItem(t.param, scope, bound.trait);
    if (item) return item;
  }
  // The iterator types std's collections make are pseudo-types of this environment, which no projection names.
  if (bound.trait.builtin === 'IntoIterator' && name === 'IntoIter') {
    compileError(span, `${typeToString(self)}::IntoIter は、この採点環境では使えません。`);
  }
  if (!assoc) {
    if (name === 'Item' && iteration) return iterationItem(self, bound.trait.name, span);
    return compileError(span, `トレイト ${bound.trait.name} に関連型 ${name} がありません。`);
  }
  if (args.length > 0) return projectionOf(bound.trait, name, self, [...bound.args, ...args]);
  if (ownParam && scope.assocParams && t.param.bounds.includes(bound)) {
    return assocParam(t.param, bound, assoc, scope.assocParams);
  }
  return projectionOf(bound.trait, name, self, bound.args);
}

function lowerAssocArguments(
  name: string,
  written: TypeAst[],
  params: TypeParam[],
  scope: TypeScope,
  span: Span
): Type[] {
  if (params.length !== written.length)
    compileError(span, `関連型 ${name} には、型引数を ${params.length} 個書いてください（E0107）。`);
  return written.map((arg, index) => {
    const param = params[index];
    const value = lowerType(argumentFor(arg, param, scope), scope);
    const constant =
      value.kind === 'param' ? !!value.param.constType : value.kind === 'adt' && value.def.builtin === 'ConstValue';
    if (constant !== !!param.constType)
      compileError(arg.span, `関連型 ${name} の型引数 ${param.name} の種類が違います（E0747）。`);
    return value;
  });
}

function resolveDeclaredEqualities(type: Type): Type {
  let result = shallow(type);
  const seen = new Set<Type>();
  while (result.kind === 'adt' && result.def.projection) {
    if (seen.has(result)) break;
    if (seen.size >= MAX_TRAIT_DEPTH) throw new ExecutionLimitError('operations');
    seen.add(result);
    const { trait, name } = result.def.projection;
    const [self, ...args] = result.args;
    if (args.length !== trait.params.length) break;
    const next = declaredAssocType(shallow(self), { trait, args }, name);
    if (!next) break;
    result = shallow(next);
  }
  return result;
}

function declaredAssocType(self: Type, bound: TraitRef, name: string): Type | undefined {
  if (self.kind !== 'param') return undefined;
  return boundAssocType(allSupertraits(self.param.bounds, self), self, bound, name);
}

/** The one bound of the type (or the impl's trait for `Self`) whose trait has the associated type. */
function boundWithAssoc(self: Type, name: string, scope: TypeScope, span: Span): TraitRef {
  const t = shallow(self);
  const ofSelf = scope.implTrait && ((t.kind === 'param' && t.param.isSelf) || sameSelf(self, scope.selfType));
  const bounds = ofSelf ? [scope.implTrait as TraitRef] : t.kind === 'param' ? t.param.bounds : [];
  const candidates = allSupertraits(bounds, self).filter((candidate) => candidate.trait.assocTypes.has(name));
  if (candidates.some((candidate) => !sameTraitInputs(candidate, candidates[0])))
    compileError(span, `関連型 ${name} が、複数のトレイトにあります（<T as Trait>::${name} と書いてください）。`);
  if (!candidates[0]) {
    // The std traits declare only the associated types the environment supports (`FromStr` has no `Err`).
    if (allSupertraits(bounds, self).some(({ trait }) => (trait.module as Module | undefined)?.isStd))
      compileError(span, `${typeToString(self)}::${name} は、この採点環境では使えません。`);
    compileError(span, `${typeToString(self)} に関連型 ${name} がありません。`);
  }
  return candidates[0];
}

/** In a signature, the associated type of a parameter's bound becomes a parameter of its own that callers infer. */
function assocParam(owner: TypeParam, bound: TraitRef, assoc: AssocTypeDef, assocParams: TypeParam[]): Type {
  const { name } = assoc;
  const param = newTypeParam(`${owner.name}::${name}`);
  param.maybeUnsized = assoc.maybeUnsized;
  if (assoc.outlives.includes("'static")) param.outlivesStatic = true;
  assocParams.push(param);
  (bound as { assoc?: Map<string, Type> }).assoc = new Map([...(bound.assoc ?? []), [name, { kind: 'param', param }]]);
  const subst = new Map<TypeParam, Type>([
    [bound.trait.self, { kind: 'param', param: owner }],
    ...bound.trait.params.map((traitParam, index): [TypeParam, Type] => [traitParam, bound.args[index]]),
  ]);
  param.bounds = assoc.bounds.map((ref) => substituteTraitRef(ref, subst));
  return { kind: 'param', param };
}

function sameSelf(a: Type, b: Type | undefined): boolean {
  return b !== undefined && shallow(a) === shallow(b);
}

/**
 * The `Item` of an iteration trait's projection; a known type without one is no iterator
 * (`<i32 as IntoIterator>::Item`).
 */
function iterationItem(self: Type, trait: string, span: Span): Type {
  const item = intoIterItem(self);
  if (item) return item;
  if (!['param', 'opaque', 'var'].includes(shallow(self).kind)) {
    compileError(span, `${typeToString(self)} は ${trait} ではありません（繰り返せません）。`);
  }
  return freshVar();
}

export function boundAssocType(
  candidates: TraitRef[],
  self: Type,
  requested: TraitRef,
  name: string
): Type | undefined {
  for (const bound of candidates) {
    if (!sameTraitInputs(bound, requested)) {
      // A bound may set an associated type of a supertrait (`IndexMut<usize, Output = i32>` sets `Index`'s).
      const inherited = bound.assoc?.get(name);
      if (
        inherited &&
        !bound.trait.assocTypes.has(name) &&
        allSupertraits([bound], self).some((parent) => sameTraitInputs(parent, requested))
      )
        return inherited;
      continue;
    }
    const set = bound.assoc?.get(name) ?? (name === 'Item' ? bound.item : undefined);
    if (set) return set;
  }
  return undefined;
}

/** The pseudo-type that stands for an associated type of a trait on a type. */
export function projectionDef(trait: TraitDef, name: string, module: Module, associated: TypeParam[]): AdtDef {
  return {
    name: `${trait.name}::${name}`,
    path: `${trait.path}::${name}`,
    kind: 'struct',
    params: [trait.self, ...trait.params, ...associated],
    variants: [],
    derives: new Set(),
    span: trait.span ?? { row: 0, col: 1 },
    builtin: 'Projection',
    projection: { trait, name },
    module,
  };
}

export function projectionOf(trait: TraitDef, name: string, self: Type, args?: Type[]): Type {
  const assoc = trait.assocTypes.get(name);
  if (!assoc) throw new Error(`Unknown associated type ${trait.name}::${name}`);
  return adt(assoc.projection, [
    self,
    ...(args ?? assoc.projection.params.slice(1).map((param): Type => ({ kind: 'param', param }))),
  ]);
}

/** `I::Item` of a type parameter bounded by `Iterator` or `IntoIterator`. */
export function assocItem(param: TypeParam, scope: TypeScope, requested?: TraitDef): Type | undefined {
  const paramType: Type = { kind: 'param', param };
  const bound = iterationBound(paramType);
  if (!bound || (requested?.builtin === 'Iterator' && bound.trait.builtin !== 'Iterator')) return undefined;
  const set = boundItem(param.bounds, paramType, bound);
  if (set) return resolveDeclaredEqualities(set);
  // Only a bound the parameter itself has (not a supertrait's, made afresh) is checked at a call, which settles it.
  if (!bound.item && scope.assocParams && param.bounds.includes(bound)) {
    const item = newTypeParam(`${param.name}::Item`);
    scope.assocParams.push(item);
    bound.item = { kind: 'param', param: item };
  }
  return bound.item ?? intoIterItem(paramType);
}

/**
 * The `Item` that a bound sets on an iteration trait or on a subtrait of one, which the first iteration bound need not
 * carry (`I: DoubleEndedIterator + ExactSizeIterator<Item = u8>`, `T: Mine<Item = u8>` where `Mine: Iterator`).
 */
function boundItem(bounds: TraitRef[], self: Type, owner: TraitRef): Type | undefined {
  const candidates = allSupertraits(bounds, self);
  const declared = boundAssocType(candidates, self, owner, 'Item');
  if (declared) return declared;
  for (const ref of candidates) {
    if (ref.item && allSupertraits([ref], self).some((parent) => parent.trait === owner.trait)) return ref.item;
  }
  return undefined;
}

/** Whether `Trait<IntoIter = T>` binds std's `IntoIterator::IntoIter`: on it, or on a trait over it not declaring one. */
export function bindsIntoIter(def: TraitDef): boolean {
  if (def.builtin === 'IntoIterator') return true;
  if (def.assocTypes.has('IntoIter')) return false;
  return allSupertraits([{ trait: def, args: def.params.map((param): Type => ({ kind: 'param', param })) }]).some(
    (bound) => bound.trait.builtin === 'IntoIterator'
  );
}

/**
 * Whether `Trait<Item = T>` gives the `Item` of `Iterator`: on an iteration trait, or on a trait that inherits it
 * without declaring an `Item` of its own (`trait MyIter: Iterator {}`).
 */
export function bindsIteratorItem(def: TraitDef): boolean {
  if (ITERATION_TRAITS.has(def.builtin ?? '')) return true;
  return (
    !def.assocTypes.has('Item') &&
    allSupertraits([{ trait: def, args: def.params.map((param): Type => ({ kind: 'param', param })) }]).some(
      (bound) => bound.trait.builtin === 'Iterator'
    )
  );
}

export function checkAssocTypeBounds(
  solver: TraitSolver,
  impl: ImplDef,
  trait: TraitRef,
  self: Type,
  checkWritten: (type: Type) => void
): void {
  const subst: Subst = new Map([
    ...trait.trait.params.map((param, i): [TypeParam, Type] => [param, trait.args[i]]),
    [trait.trait.self, self],
  ]);
  for (const [name, assoc] of trait.trait.assocTypes) {
    const written = impl.assocTypes.get(name);
    if (!written) continue;
    const { params, outer, span } = impl.assocTypeGenerics!.get(name)!;
    const bindings: Subst = new Map(subst);
    for (const [index, param] of params.entries()) {
      const declared = assoc.params[index];
      checkGatParameter(assoc.name, declared, param, span);
      bindings.set(declared, { kind: 'param', param });
    }
    const assumptions = checkGatPredicates(solver, assoc, params, bindings, outer, span);
    solver.withAssumptions(assumptions, () => {
      checkWritten(written);
      const bounds = assoc.maybeUnsized
        ? assoc.bounds
        : [...assoc.bounds, { trait: solver.program.traitDef('Sized'), args: [] }];
      for (const bound of bounds) {
        const required = substituteTraitRef(bound, bindings);
        if (solver.implements(written, required) === 'no') {
          compileError(
            impl.span,
            `関連型 ${name} の ${typeToString(written)} に ${traitRefToString(required)} が実装されていません（E0277）。`
          );
        }
      }
    });
  }
}

function checkGatParameter(name: string, declared: TypeParam, param: TypeParam, span: Span): void {
  const expected = declared.constType?.();
  const actual = param.constType?.();
  if (!!expected !== !!actual)
    compileError(span, `関連型 ${name} の型引数 ${param.name} の種類がトレイトの宣言と違います。`);
  if (expected && actual && !sameType(expected, actual))
    compileError(
      span,
      `関連型 ${name} の const 引数 ${param.name} には ${typeToString(expected)} が必要ですが、${typeToString(actual)} です。`
    );
  if (!!param.maybeUnsized !== !!declared.maybeUnsized)
    compileError(span, `関連型 ${name} の型引数 ${param.name} の Sized 制約がトレイトの宣言と違います。`);
}

function checkGatPredicates(
  solver: TraitSolver,
  assoc: AssocTypeDef,
  params: TypeParam[],
  bindings: Subst,
  written: TypePredicate[],
  span: Span
): TypePredicate[] {
  const required = (assoc.outerPredicates ?? []).map(({ type, bound }) => ({
    type: substitute(type, bindings),
    bound: substituteTraitRef(bound, bindings),
  }));
  const declared = assoc.params.map((p) => p.bounds.map((bound) => substituteTraitRef(bound, bindings)));
  const implBounds = params.map((p) => p.bounds);
  const goals = (bounds: TraitRef[][]): TypePredicate[] =>
    bounds.flatMap((group, index) =>
      group.map((bound) => ({ type: { kind: 'param' as const, param: params[index] }, bound }))
    );
  checkGatEntailment(solver, written, [...required, ...goals(declared)], span, 'E0277');
  for (const [index, param] of params.entries()) param.bounds = declared[index];
  checkGatEntailment(solver, required, [...written, ...goals(implBounds)], span, 'E0276');
  return required;
}

function checkGatEntailment(
  solver: TraitSolver,
  assumed: TypePredicate[],
  goals: TypePredicate[],
  span: Span,
  code: string
): void {
  solver.withAssumptions(assumed, () => {
    for (const { type, bound } of goals) {
      solver.program.budget.spend();
      const answer = solver.implements(type, bound);
      if (answer === 'unknown') compileError(span, 'この関連型の境界の証明は、この採点環境では使えません。');
      if (answer === 'no')
        compileError(
          span,
          `関連型の型引数の制約 ${typeToString(type)}: ${traitRefToString(bound)} がトレイトの宣言と合いません（${code}）。`
        );
    }
  });
}
