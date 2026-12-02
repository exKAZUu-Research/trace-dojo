import type { LocalVar } from './annotations';
import { projectionOf } from './assocTypes';
import type { Expr, Span } from './ast';
import type { Checker } from './checker';
import { collectionKeyTraits } from './collectionBounds';
import { normalize } from './infer';
import { compileError, visibleFrom } from './items';
import { autoderefSteps, derefOnce, lookupMethod } from './methods';
import { unknownOperand } from './operatorImpls';
import { indexesByBorrowedKey } from './traitBuiltins';
import { RANGE_TYPES } from './traits';
import {
  type AdtDef,
  allSupertraits,
  type DerefKind,
  type FieldDef,
  freshVar,
  ref,
  resolve,
  sameType,
  shallow,
  STR,
  substitute,
  type Type,
  typeToString,
  UNIT,
  USIZE,
} from './types';

/** While a match guard is checked, the bindings of its arm (and of the arms around it), which it may only read. */
// Closures in the guard are checked as bodies of their own, so this is not kept per body.
const guardLocals = new Set<LocalVar>();

/** Requires a place to be mutable: rooted in a `mut` variable or behind a `&mut` reference. */
export function requireMutablePlace(c: Checker, place: Expr, purpose: string, derefs: readonly DerefKind[] = []): void {
  const root = throughDerefs(c, place, derefs);
  if (root.kind === 'temporary') return;
  if (root.kind === 'sharedRef') {
    compileError(
      place.span,
      root.message ?? `& の参照の先は書き換えられません（${purpose}には &mut の参照が要ります）。`
    );
  }
  if (root.kind === 'mutRef') return;
  const { local } = root;
  if (guardLocals.has(local)) compileError(place.span, guardMessage(local));
  if (local.mutable) return;
  if (local.mode === 'refMut') return;
  if (local.mode === 'ref') {
    compileError(place.span, `${local.name} は参照なので、書き換えられません。`);
  }
  const isWhole = place.kind === 'path';
  if (isWhole && purpose === '代入する') {
    // Assigning a variable declared without an initializer is its initialization, which the borrow checker checks.
    return;
  }
  compileError(
    place.span,
    `変数 ${local.name} は mut ではないので、${isWhole ? '書き換えられません' : '中身を書き換えられません'}（let mut ${local.name} と宣言してください）。`
  );
}

export function rejectGuardMove(local: LocalVar, span: Span): void {
  if (guardLocals.has(local)) {
    compileError(
      span,
      `match のガード（if）の中では、パターンの変数 ${local.name} をムーブできません（E0507）。& を付けて参照にするか、.clone() で複製してください。`
    );
  }
}

export function withGuardLocals(locals: LocalVar[], run: () => void): void {
  const added = locals.filter((local) => !guardLocals.has(local));
  for (const local of added) guardLocals.add(local);
  try {
    run();
  } finally {
    for (const local of added) guardLocals.delete(local);
  }
}

/**
 * Rejects a use of a guard's `&mut` binding (a `ref mut` binding's) where `&mut` or `*mut` is expected (`bump(k)` for
 * `x: &mut i32`, `mem::take(s)`, `k as *mut i32`): the guard sees it only as shared, so it cannot lend it mutably (E0596).
 */
export function rejectGuardMutReborrow(local: LocalVar, span: Span, expected: Type | undefined): void {
  if (isGuardMutBinding(local)) rejectMutTarget(local, span, expected);
}

/** Whether a variable is a `&mut` binding of the match guard being checked. */
export function isGuardMutBinding(local: LocalVar): boolean {
  const t = shallow(local.type);
  return t.kind === 'ref' && t.mutable && guardLocals.has(local);
}

/** Rejects lending a guard's `&mut` binding as `&mut` or `*mut`, which a cast's inferred target may decide later. */
export function rejectMutTarget(local: LocalVar, span: Span, target: Type | undefined): void {
  const wanted = target && normalize(shallow(resolve(target)));
  const mutPointer = wanted?.kind === 'adt' && wanted.def.builtin === 'MutPtr';
  if ((wanted?.kind === 'ref' && wanted.mutable) || mutPointer) compileError(span, guardMessage(local));
}

function guardMessage(local: LocalVar): string {
  return `${local.name} は、match のガードの中では書き換えられません（ガードは束縛を読むことしかできません）。`;
}

type PlaceRoot =
  | { kind: 'local'; local: LocalVar }
  | { kind: 'mutRef' }
  /** A place only read through, with `message` saying why when it is not a `&` reference. */
  | { kind: 'sharedRef'; message?: string }
  | { kind: 'temporary' };

// code-gauge-allow functionCognitiveComplexity -- Follows the type checking rules of rustc case by case.
function placeRoot(c: Checker, place: Expr): PlaceRoot {
  switch (place.kind) {
    case 'path': {
      const res = c.annotations.paths.get(place);
      if (res?.kind === 'local' || res?.kind === 'capture') return { kind: 'local', local: res.local };
      if (res?.kind === 'const' && res.def.ast.isStatic)
        return res.def.ast.isMutable
          ? { kind: 'mutRef' }
          : {
              kind: 'sharedRef',
              message: `static ${res.def.name} は mut ではないので、書き換えられません（static mut と宣言してください）。`,
            };
      return { kind: 'temporary' };
    }
    case 'field': {
      const field = c.annotations.fields.get(place);
      return throughDerefs(c, place.operand, field?.derefs ?? []);
    }
    case 'index': {
      return indexRoot(c, place);
    }
    case 'unary': {
      return place.op === '*' ? derefRoot(c, place.operand) : { kind: 'temporary' };
    }
    case 'methodCall': {
      const type = normalize(shallow(place.ty ?? UNIT));
      if (type.kind === 'ref') return type.mutable ? { kind: 'mutRef' } : { kind: 'sharedRef' };
      return { kind: 'temporary' };
    }
    default: {
      return { kind: 'temporary' };
    }
  }
}

function indexRoot(c: Checker, place: Extract<Expr, { kind: 'index' }>): PlaceRoot {
  const index = c.annotations.indexes.get(place);
  if (index?.container === 'map') return { kind: 'sharedRef' };
  if (index?.implTypes) {
    const check = (): void => requireMutableIndex(c, place);
    if (unknownOperand(index.implTypes[1])) c.deferredChecks.push(check);
    else check();
  }
  return throughDerefs(c, place.operand, index?.derefs ?? []);
}

/** The root of `*operand`: what a raw pointer points to, or what the reference or owner derefs to. */
function derefRoot(c: Checker, operand: Expr): PlaceRoot {
  const type = normalize(shallow(operand.ty ?? UNIT));
  if (type.kind === 'adt' && type.def.builtin === 'MutPtr') return { kind: 'mutRef' };
  if (type.kind === 'adt' && type.def.builtin === 'ConstPtr') return { kind: 'sharedRef' };
  const deref = type.kind === 'ref' ? (type.mutable ? 'mutRef' : 'ref') : (derefOnce(c.program, type)?.kind ?? 'own');
  return throughDerefs(c, operand, [deref]);
}

function throughDerefs(c: Checker, operand: Expr, derefs: readonly DerefKind[]): PlaceRoot {
  if (derefs.includes('ref')) return { kind: 'sharedRef' };
  let type = operand.ty ?? UNIT;
  let throughMutRef = false;
  for (const step of derefs) {
    // The program's `Deref` gives a place to write to only through its `DerefMut`.
    if (step === 'user' && c.solver.implements(type, { trait: c.program.traitDef('DerefMut'), args: [] }) === 'no') {
      const message = `${typeToString(type)} は DerefMut を実装していないので、参照の先を書き換えられません。`;
      return { kind: 'sharedRef', message };
    }
    const current = normalize(shallow(type));
    if (step === 'mutRef') throughMutRef = true;
    type = derefOnce(c.program, current)?.type ?? type;
  }
  const base = placeRoot(c, operand);
  if (base.kind === 'local' && guardLocals.has(base.local)) return base;
  return base.kind !== 'sharedRef' && throughMutRef ? { kind: 'mutRef' } : base;
}

export function isPlaceExpr(c: Checker, expr: Expr): boolean {
  if (expr.kind === 'path') {
    const res = c.annotations.paths.get(expr);
    if (res?.kind === 'const' && res.def.ast.isStatic) return true;
    return res?.kind === 'local' || res?.kind === 'capture' || res?.kind === 'discard';
  }
  if (expr.kind === 'field' || expr.kind === 'index') return true;
  return expr.kind === 'unary' && expr.op === '*';
}

/** Whether this field is the one an assignment writes, which only it is: the place the field is in is read. */
function takeUnionWrite(c: Checker): boolean {
  const writing = c.body.writingUnionField === true;
  c.body.writingUnionField = false;
  return writing;
}

export function checkField(c: Checker, expr: Extract<Expr, { kind: 'field' }>): Type {
  const writing = takeUnionWrite(c);
  const operandType = fieldOperandType(c, expr, writing);
  for (const step of autoderefSteps(c.program, operandType)) {
    const t = normalize(shallow(step.type));
    if (t.kind === 'var')
      compileError(expr.span, `型が決まらないので、フィールド ${expr.name} を読めません（変数の型を書いてください）。`);
    if (t.kind === 'tuple' && /^\d+$/.test(expr.name)) {
      return tupleField(c, expr, t, step);
    }
    if (t.kind === 'adt' && t.def.kind === 'struct') {
      const field = structField(c, expr, t, step, writing);
      if (field) return field;
    }
  }
  const t = typeToString(resolve(operandType));
  const method = lookupMethod(c.program, c.solver, operandType, expr.name);
  if (method && method !== 'ambiguous') {
    compileError(expr.nameSpan, `${expr.name} はメソッドなので、${expr.name}() と書いてください。`);
  }
  return compileError(expr.nameSpan, `${t} にフィールド ${expr.name} がありません。`);
}

function tupleField(
  c: Checker,
  expr: Extract<Expr, { kind: 'field' }>,
  t: Extract<Type, { kind: 'tuple' }>,
  step: DerefStep
): Type {
  const index = Number(expr.name);
  if (index >= t.elems.length) compileError(expr.nameSpan, `タプルに ${index} 番目の要素はありません。`);
  c.annotations.fields.set(expr, { derefs: step.derefs, index, range: false });
  return t.elems[index];
}

function structField(
  c: Checker,
  expr: Extract<Expr, { kind: 'field' }>,
  t: Extract<Type, { kind: 'adt' }>,
  step: DerefStep,
  writing: boolean
): Type | undefined {
  const variant = t.def.variants[0];
  const index = variant?.fields.findIndex((field) => field.name === expr.name) ?? -1;
  if (index < 0) return undefined;
  const field = variant.fields[index];
  checkFieldVisible(c, t.def, field, expr.nameSpan);
  // Only the union field a raw borrow names is not read; one it projects further (`&raw const u.a.0`) is.
  if (t.def.isUnion && !writing && c.body.rawBorrowing !== expr)
    c.requireUnsafe(expr.span, '共用体のフィールドを読むこと');
  const subst = new Map(t.def.params.map((param, i) => [param, t.args[i]]));
  c.annotations.fields.set(expr, {
    derefs: step.derefs,
    index,
    range: RANGE_TYPES.has(t.def.builtin as string),
    union: t.def.isUnion ? t : undefined,
  });
  return substitute(field.type, subst);
}

/** The type of a field's operand; a write to a field of a union's field (`u.p.x = 3`) writes into it, unread. */
function fieldOperandType(c: Checker, expr: Extract<Expr, { kind: 'field' }>, writing: boolean): Type {
  c.body.writingUnionField = writing && expr.operand.kind === 'field';
  try {
    return c.settled(c.expr(expr.operand, undefined));
  } finally {
    c.body.writingUnionField = false;
  }
}

export function checkFieldVisible(c: Checker, def: AdtDef, field: FieldDef, span: Span): void {
  if (!visibleFrom(field.visibleWithin, c.body.module)) {
    compileError(span, `${def.name} のフィールド ${field.name} は非公開です。`);
  }
}

function requireMutableIndex(c: Checker, place: Extract<Expr, { kind: 'index' }>): void {
  const index = c.annotations.indexes.get(place);
  if (index?.container === 'map') compileError(place.span, 'マップの [ ] で得た参照の先は書き換えられません。');
  if (!index?.implTypes) return;
  const [self, indexType] = index.implTypes;
  c.require(self, { trait: c.program.traitDef('IndexMut'), args: [indexType] }, place.span);
}

export function checkIndex(c: Checker, expr: Extract<Expr, { kind: 'index' }>): Type {
  const operandType = c.settled(c.expr(expr.operand, undefined));
  const steps = autoderefSteps(c.program, operandType);
  const written = steps.filter(({ type }) => hasWrittenIndex(c, type, freshVar()));
  const index = c.expr(expr.index, written.length > 0 ? undefined : builtinIndexHint(steps));

  if (written.length > 0 && unknownOperand(index)) {
    const result = freshVar();
    recordIndexImpl(c, expr, written[0], [written[0].type, index]);
    c.deferredChecks.push(() => c.unifyOrError(expr.span, result, selectIndex(c, expr, index, steps, written)));
    return result;
  }
  return selectIndex(c, expr, index, steps, written);
}

type DerefStep = ReturnType<typeof autoderefSteps>[number];

function selectIndex(
  c: Checker,
  expr: Extract<Expr, { kind: 'index' }>,
  index: Type,
  steps: DerefStep[],
  written: DerefStep[]
): Type {
  for (const [i, step] of steps.entries()) {
    const t = normalize(shallow(step.type));
    if (t.kind === 'var')
      compileError(expr.span, '型が決まらないので、[ ] で要素を取り出せません（変数の型を書いてください）。');
    if (isMap(t)) return indexMap(c, expr, t, step, index);
    const output = selectedIndexImpl(c, expr, step, index, written);
    if (output) return output;
    if (isSequence(t) && !hasSliceIndex(c, t, written, index))
      return indexSequence(c, expr, t, step, indexesThroughDeref(steps[i - 1]?.type), index);
  }
  return compileError(expr.span, `${typeToString(resolve(steps[0].type))} は [ ] で要素を取り出せません。`);
}

function selectedIndexImpl(
  c: Checker,
  expr: Extract<Expr, { kind: 'index' }>,
  step: DerefStep,
  index: Type,
  written: DerefStep[]
): Type | undefined {
  const t = normalize(shallow(step.type));
  if (t.kind !== 'param' && !(written.includes(step) && hasWrittenIndex(c, t, index))) return undefined;
  return resolveIndexImpl(c, expr, t, step, index);
}

function indexesThroughDeref(previous: Type | undefined): boolean {
  return previous?.kind === 'adt' && (previous.def.builtin === 'Vec' || previous.def.builtin === 'String');
}

function hasSliceIndex(c: Checker, t: Type, written: DerefStep[], index: Type): boolean {
  return (
    t.kind === 'array' && written.some((step) => step.type.kind === 'slice' && hasWrittenIndex(c, step.type, index))
  );
}

function isMap(t: Type): t is Extract<Type, { kind: 'adt' }> {
  return t.kind === 'adt' && (t.def.builtin === 'HashMap' || t.def.builtin === 'BTreeMap');
}

function builtinIndexHint(steps: DerefStep[]): Type | undefined {
  for (const { type } of steps) {
    const t = normalize(shallow(type));
    if (isMap(t)) return ref(t.args[0]);
    if (isSequence(t)) return USIZE;
    if (t.kind === 'param') return undefined;
  }
  return undefined;
}

function isSequence(t: Type): boolean {
  return (
    t.kind === 'slice' || t.kind === 'array' || t.kind === 'str' || (t.kind === 'adt' && t.def.builtin === 'VecDeque')
  );
}

function hasWrittenIndex(c: Checker, self: Type, index: Type): boolean {
  const snapshot = c.unifier.snapshot();
  const answer = c.solver.implAnswer(c.program.traitDef('Index'), self, [index]);
  c.unifier.rollback(snapshot);
  return answer !== 'no';
}

function resolveIndexImpl(
  c: Checker,
  expr: Extract<Expr, { kind: 'index' }>,
  t: Type,
  step: DerefStep,
  indexType: Type
): Type | undefined {
  const trait = c.program.traitDef('Index');
  // A parameter's bounds, with their supertraits (`IndexMut<usize>` brings `Index<usize>`), may name one index type.
  if (t.kind === 'param') {
    const indexes = allSupertraits(t.param.bounds, t).filter((bound) => bound.trait === trait);
    const [first] = indexes;
    if (first && indexes.every((bound) => sameType(bound.args[0], first.args[0])))
      c.unifier.tryUnify(indexType, first.args[0]);
  }
  const ref = { trait, args: [indexType] };
  if (c.solver.implements(t, ref) === 'no') return undefined;
  c.require(t, ref, expr.span);
  recordIndexImpl(c, expr, step, [t, indexType]);
  return projectionOf(trait, 'Output', t, [indexType]);
}

function recordIndexImpl(
  c: Checker,
  expr: Extract<Expr, { kind: 'index' }>,
  step: DerefStep,
  implTypes: [Type, Type]
): void {
  c.annotations.indexes.set(expr, {
    container: 'user',
    range: false,
    derefs: step.derefs,
    overloaded: true,
    implTypes,
  });
}

function indexMap(
  c: Checker,
  expr: Extract<Expr, { kind: 'index' }>,
  map: Type & { kind: 'adt' },
  step: DerefStep,
  indexType: Type
): Type {
  if (!unknownOperand(indexType)) return selectMapIndex(c, expr, map, step, indexType);
  const result = freshVar();
  recordIndexImpl(c, expr, step, [map, indexType]);
  c.deferredChecks.push(() => c.unifyOrError(expr.span, result, selectMapIndex(c, expr, map, step, indexType)));
  return result;
}

function selectMapIndex(
  c: Checker,
  expr: Extract<Expr, { kind: 'index' }>,
  map: Type & { kind: 'adt' },
  step: DerefStep,
  indexType: Type
): Type {
  const [keyType, valueType] = map.args;
  if (indexesByBorrowedKey(c.solver, map, normalize(shallow(indexType))) === 'no') {
    const output = resolveIndexImpl(c, expr, map, step, indexType);
    if (output) return output;
  }
  // A key whose type is not known yet is a reference whose target the `Borrow` bound settles later.
  if (normalize(shallow(indexType)).kind === 'var') c.unifier.tryUnify(indexType, ref(freshVar()));
  const it = normalize(shallow(indexType));
  if (it.kind !== 'ref')
    compileError(expr.index.span, `${map.def.name} の [ ] には、キーの参照（&key）を書いてください。`);
  c.require(keyType, { trait: c.program.traitDef('Borrow'), args: [it.target] }, expr.index.span);
  // `Index` asks of the map's key and of the key looked up what the map's own lookups do.
  for (const bound of collectionKeyTraits(map.def.builtin)) {
    c.requireTrait(keyType, bound, expr.span);
    c.requireTrait(it.target, bound, expr.index.span);
  }
  c.annotations.indexes.set(expr, {
    container: 'map',
    range: false,
    derefs: step.derefs,
    overloaded: true,
  });
  return valueType;
}

function indexSequence(
  c: Checker,
  expr: Extract<Expr, { kind: 'index' }>,
  t: Type,
  step: DerefStep,
  overloaded: boolean,
  indexType: Type
): Type {
  const isStr = t.kind === 'str';
  const isDeque = t.kind === 'adt';
  const it = normalize(shallow(indexType));
  if (it.kind === 'adt' && RANGE_TYPES.has(it.def.builtin as string)) {
    if (it.args[0]) c.unifyOrError(expr.index.span, USIZE, it.args[0]);
    c.annotations.indexes.set(expr, {
      container: isStr ? 'str' : 'slice',
      range: true,
      derefs: step.derefs,
      overloaded,
    });
    if (isDeque) compileError(expr.span, 'VecDeque は範囲で切り出せません。');
    return isStr ? STR : { kind: 'slice', elem: (t as { elem: Type }).elem };
  }
  if (isStr) {
    compileError(
      expr.span,
      '文字列は [i] で1文字を取り出せません（s.chars().nth(i) か、s.as_bytes()[i] を使ってください）。'
    );
  }
  if (!c.unifier.tryUnify(indexType, USIZE)) {
    compileError(
      expr.index.span,
      `添字は usize にしてください（${typeToString(resolve(indexType))} です。as usize で変換できます）。`
    );
  }
  c.annotations.indexes.set(expr, {
    container: isDeque ? 'vecDeque' : 'slice',
    range: false,
    derefs: step.derefs,
    overloaded: overloaded || isDeque,
  });
  return t.kind === 'adt' ? t.args[0] : (t as { elem: Type }).elem;
}
