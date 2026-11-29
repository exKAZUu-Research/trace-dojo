// code-gauge-allow-file fileNcss -- Evaluates typed Rust constants with shared projection and cycle state.
import { ExecutionBudget } from '../interpreter/limits';
import type { Block, Expr, FnItem, PathAst, Span, TypeAst } from './ast';
import { forEachDirect } from './astWalk';
import { FLOAT_LIMITS, floatConstant } from './floatLimits';
import { Unifier } from './infer';
import {
  compileError,
  lookupScalarConstant,
  lookupType,
  lookupValue,
  lowerType,
  resolveTraitPath,
  type TypeScope,
} from './items';
import { castValue, floatArith, intArith, wrap } from './ops';
import { RustPanic } from './runtime';
import { TraitSolver } from './traits';
import {
  adt,
  BOOL,
  CHAR,
  type ConstDef,
  F32,
  F64,
  freshVar,
  INT_NAMES,
  integerConst,
  intMax,
  intMin,
  type IntName,
  intType,
  REF_STR,
  sameType,
  shallow,
  substitute,
  type Type,
  USIZE,
} from './types';
import { utf8Length } from './utf8';

export function constInteger(expr: Expr, scope: TypeScope, expected = USIZE): bigint | undefined {
  const value = constScalarValue(expr, scope, expected);
  return typeof value === 'bigint' ? value : undefined;
}

/**
 * A constant integer a program requires (an array's length, a discriminant), refused with the unsupported diagnostic
 * when it needs a `const fn` body or a block this environment does not evaluate (a loop, an assignment), or with
 * `message` otherwise.
 */
export function requiredConstInteger(
  expr: Expr,
  scope: TypeScope,
  span: Span,
  message: string,
  expected: Type = USIZE
): bigint {
  const value = constScalarValue(expr, scope, expected);
  if (typeof value === 'bigint') return value;
  const refused = unfollowedSyntax(expr, scope, new Set());
  if (refused?.fn) compileError(span, `const fn ${refused.fn} を定数の式で呼ぶことは、この採点環境では使えません。`);
  if (refused) compileError(span, 'この書き方の定数の式は、この採点環境では使えません。');
  return compileError(span, message);
}

/** Where a constant expression uses what the evaluation does not follow: in a `const fn`'s body, or in itself. */
interface Refusal {
  fn?: string;
}

/** The expressions the constant evaluation follows; a block, a method call and an `if` are checked further. */
const FOLLOWED_KINDS = new Set([
  'int',
  'float',
  'char',
  'str',
  'bool',
  'path',
  'cast',
  'unary',
  'binary',
  'field',
  'index',
  'call',
  'block',
  'if',
  'methodCall',
]);

/**
 * Whether a constant expression, or the body of a `const fn` it calls, uses what the evaluation does not follow
 * (a `match`, a loop, an assignment, a method other than `len`), decided from its syntax alone, so that one which
 * fails for another reason (a runtime variable, a non-`const` function) keeps the message asking for a constant.
 */
function unfollowedSyntax(expr: Expr, scope: TypeScope, seen: Set<FnItem>): Refusal | undefined {
  if (!FOLLOWED_KINDS.has(expr.kind)) return {};
  if (expr.kind === 'methodCall' && (expr.method !== 'len' || expr.args.length > 0)) return {};
  if (expr.kind === 'if' && !expr.else) return {};
  if (expr.kind === 'block' && (expr.items.length > 0 || expr.isUnsafe || !expr.stmts.every(evaluatedStmt))) return {};
  const fn = expr.kind === 'call' ? constFnOf(expr, scope) : undefined;
  if (fn && !seen.has(fn.ast)) {
    seen.add(fn.ast);
    // The const fn that holds the construct is named, through the calls that reach it.
    const inBody = unfollowedSyntax(fn.ast.body!, fn.scope, seen);
    if (inBody) return { fn: inBody.fn ?? fn.ast.name };
  }
  let found: Refusal | undefined;
  forEachDirect(expr, (child) => {
    found ??= unfollowedSyntax(child, scope, seen);
  });
  return found;
}

export function constScalarValue(expr: Expr, scope: TypeScope, expected: Type): bigint | boolean | string | undefined {
  const evaluatingLengths = scope.evaluatingLengths ?? new Set<Expr>();
  if (evaluatingLengths.has(expr) || evaluatingLengths.size >= 64) return;
  evaluatingLengths.add(expr);
  try {
    const scalar = constScalar(
      expr,
      { ...scope, evaluatingLengths },
      {
        visiting: new Set(),
        values: new Map(),
        hints: new WeakMap(),
        unifier: new Unifier(),
        projections: new Set(),
        locals: new WeakMap(),
        calls: 0,
        budget: new ExecutionBudget(),
      },
      expected
    );
    if (!scalar || !sameType(scalar.type, expected) || typeof scalar.value === 'number') return undefined;
    return scalar.value;
  } catch (error) {
    if (error instanceof RustPanic) return undefined;
    throw error;
  } finally {
    evaluatingLengths.delete(expr);
  }
}

interface ConstScalar {
  value: bigint | number | string | boolean;
  type: Type;
}

interface ConstEvaluation {
  visiting: Set<ConstDef>;
  values: Map<ConstDef, ConstScalar | undefined>;
  hints: WeakMap<Expr, Type | undefined>;
  unifier: Unifier;
  projections: Set<Expr>;
  /** The variables a `const fn` body or a block binds, by the scope that sees them. */
  locals: WeakMap<TypeScope, Map<string, ConstScalar>>;
  calls: number;
  /** What evaluating `const fn` calls may spend, as rustc stops a constant that takes too long. */
  budget: ExecutionBudget;
}

// code-gauge-allow functionCognitiveComplexity -- Each scalar expression has its own constant evaluation rule.
// code-gauge-allow functionNcss -- Keep the scalar expression dispatch in one switch.
function constScalar(
  expr: Expr,
  scope: TypeScope,
  state: ConstEvaluation,
  expected?: Type,
  evaluate = true
): ConstScalar | undefined {
  switch (expr.kind) {
    case 'int': {
      const type = expr.suffix ? intType(expr.suffix as IntName) : expected?.kind === 'int' ? expected : intType('i32');
      return checkedLiteral(expr.value, type);
    }
    case 'float': {
      const f32 = expr.suffix === 'f32' || (!expr.suffix && expected?.kind === 'float' && expected.name === 'f32');
      return { value: f32 ? expr.f32 : expr.value, type: f32 ? F32 : F64 };
    }
    case 'char': {
      return { value: expr.value, type: CHAR };
    }
    case 'str': {
      return { value: expr.value, type: REF_STR };
    }
    case 'bool': {
      return { value: expr.value, type: BOOL };
    }
    case 'path': {
      return constScalarPath(expr.path, scope, state);
    }
    case 'cast': {
      return constScalarCast(expr, scope, state, evaluate);
    }
    case 'unary': {
      return constScalarUnary(expr, scope, state, expected, evaluate);
    }
    case 'binary': {
      return constScalarBinary(expr, scope, state, expected, evaluate);
    }
    case 'field':
    case 'index': {
      return projectedScalar(expr, scope, state, expected, evaluate);
    }
    case 'methodCall': {
      if (expr.method !== 'len' || expr.args.length > 0 || expr.turbofish) return;
      const length = constLength(expr.receiver, scope, state);
      return length === undefined ? undefined : { type: USIZE, value: length };
    }
    case 'call': {
      return constFnCall(expr, scope, state, evaluate);
    }
    case 'block': {
      return constBlock(expr, scope, state, expected, evaluate);
    }
    case 'if': {
      return constIf(expr, scope, state, expected, evaluate);
    }
    default: {
      return undefined;
    }
  }
}

/** A call of a non-generic `const fn` whose body binds its values with `let` and yields one through `if`. */
function constFnCall(
  expr: Extract<Expr, { kind: 'call' }>,
  scope: TypeScope,
  state: ConstEvaluation,
  evaluate: boolean
): ConstScalar | undefined {
  const { args } = expr;
  const callee = constFnOf(expr, scope);
  if (!callee || state.calls >= 64) return;
  const { ast: fn, scope: body } = callee;
  const locals = new Map<string, ConstScalar>();
  for (const [index, { pattern, type }] of fn.params.entries()) {
    if (pattern.kind !== 'binding' || pattern.sub || pattern.byRef) return;
    const declared = lowerType(type, body);
    const value = constScalar(args[index], scope, state, declared, evaluate);
    if (!value || !sameType(value.type, declared)) return;
    locals.set(pattern.name, value);
  }
  state.locals.set(body, locals);
  return constFnBody(fn, body, state, evaluate);
}

/** The non-generic `const fn` a call names, with the scope its body is in. */
function constFnOf(
  expr: Extract<Expr, { kind: 'call' }>,
  scope: TypeScope
): { ast: FnItem; scope: TypeScope } | undefined {
  const { callee, args } = expr;
  if (callee.kind !== 'path' || callee.path.segments.length !== 1 || callee.path.segments[0].args) return;
  const binding = lookupValue(scope.module, callee.path.segments[0].name, callee.span);
  const def = binding?.kind === 'fn' ? binding.def : undefined;
  const fn = def?.ast;
  if (!fn?.isConst || !fn.body || !fn.ret || fn.generics.params.length > 0 || fn.params.length !== args.length) return;
  return { ast: fn, scope: { module: def!.module as TypeScope['module'], params: new Map(), selfType: undefined } };
}

/** A `const fn`'s body with its arguments bound in `scope`. */
function constFnBody(fn: FnItem, scope: TypeScope, state: ConstEvaluation, evaluate: boolean): ConstScalar | undefined {
  state.budget.spend();
  state.calls++;
  try {
    const ret = lowerType(fn.ret!, scope);
    const result = constScalar(fn.body!, scope, state, ret, evaluate);
    return result && sameType(result.type, ret) ? result : undefined;
  } finally {
    state.calls--;
  }
}

function constBlock(
  block: Block,
  scope: TypeScope,
  state: ConstEvaluation,
  expected: Type | undefined,
  evaluate: boolean
): ConstScalar | undefined {
  if (!block.tail || block.items.length > 0 || block.isUnsafe) return;
  // Statements other than `let name = value;` (an assignment, a loop, `let mut`) are beyond this evaluation.
  if (!block.stmts.every(evaluatedStmt)) return;
  let current: TypeScope | undefined = scope;
  for (const stmt of block.stmts) {
    if (stmt.kind === 'let' && current) current = constLet(stmt, current, state, expected, evaluate);
  }
  return current && constScalar(block.tail, current, state, expected, evaluate);
}

function evaluatedStmt(stmt: Block['stmts'][number]): boolean {
  if (stmt.kind === 'empty') return true;
  if (stmt.kind !== 'let' || !stmt.init || stmt.else) return false;
  const { pattern } = stmt;
  return pattern.kind === 'wild' || (pattern.kind === 'binding' && !pattern.sub && !pattern.byRef && !pattern.mutable);
}

/**
 * The scope after a `let` binding a name to a constant value. An untyped one takes the type the block gives its
 * result, as rustc infers an untyped literal from where it goes (`{ let v = 2; v + 0 }` as a length), or else its own.
 */
function constLet(
  stmt: Extract<Block['stmts'][number], { kind: 'let' }>,
  scope: TypeScope,
  state: ConstEvaluation,
  inferred: Type | undefined,
  evaluate: boolean
): TypeScope | undefined {
  const declared = stmt.type && lowerType(stmt.type, scope);
  const value = declared
    ? constScalar(stmt.init!, scope, state, declared, evaluate)
    : (typedScalar(stmt.init!, scope, state, inferred, evaluate) ??
      constScalar(stmt.init!, scope, state, undefined, evaluate));
  if (!value || (declared && !sameType(declared, value.type))) return;
  // `let _ = value;` evaluates the value and binds nothing.
  if (stmt.pattern.kind !== 'binding') return scope;
  const next = { ...scope };
  state.locals.set(next, new Map([...(state.locals.get(scope) ?? []), [stmt.pattern.name, value]]));
  return next;
}

/** A value evaluated as of `type`, if it is one of that type. */
function typedScalar(
  expr: Expr,
  scope: TypeScope,
  state: ConstEvaluation,
  type: Type | undefined,
  evaluate: boolean
): ConstScalar | undefined {
  if (!type) return undefined;
  try {
    const value = constScalar(expr, scope, state, type, evaluate);
    return value && sameType(value.type, type) ? value : undefined;
  } catch (error) {
    if (error instanceof RustPanic) return undefined;
    throw error;
  }
}

function constIf(
  expr: Extract<Expr, { kind: 'if' }>,
  scope: TypeScope,
  state: ConstEvaluation,
  expected: Type | undefined,
  evaluate: boolean
): ConstScalar | undefined {
  if (expr.cond.kind !== 'expr' || !expr.else) return;
  const condition = constScalar(expr.cond.expr, scope, state, BOOL, evaluate);
  if (!condition || typeof condition.value !== 'boolean') return;
  return constScalar(condition.value ? expr.consequent : expr.else, scope, state, expected, evaluate);
}

function localScalar(path: PathAst, scope: TypeScope, state: ConstEvaluation): ConstScalar | undefined {
  const [segment] = path.segments;
  return path.segments.length === 1 && !segment.args ? state.locals.get(scope)?.get(segment.name) : undefined;
}

function projectedScalar(
  expr: Expr,
  scope: TypeScope,
  state: ConstEvaluation,
  expected: Type | undefined,
  evaluate: boolean
): ConstScalar | undefined {
  return evaluateProjection(expr, scope, state, (source) => {
    const declared = locationType(source) ?? expr.ty;
    const scalar = constScalar(source.expr, source.scope, state, declared ?? expected, evaluate);
    return scalar && (!declared || sameType(declared, scalar.type)) ? scalar : undefined;
  });
}

function constLength(expr: Expr, scope: TypeScope, state: ConstEvaluation): bigint | undefined {
  switch (expr.kind) {
    case 'str': {
      return BigInt(utf8Length(expr.value));
    }
    case 'array': {
      return constantArrayType(expr, scope, state, expr.ty) ? BigInt(expr.elems.length) : undefined;
    }
    case 'arrayRepeat': {
      const type = constantArrayType(expr, scope, state, expr.ty);
      return type ? BigInt(type.len) : undefined;
    }
    case 'ref': {
      return !expr.mutable ? constLength(expr.operand, scope, state) : undefined;
    }
    case 'path': {
      return constPathLength(expr.path, scope, state);
    }
    case 'field':
    case 'index': {
      return evaluateProjection(expr, scope, state, (value) => {
        const declared = value.type && withoutRefs(value.type);
        if (declared?.kind === 'array') return lengthValue(declared.len, value.scope, state);
        const resolved = value.resolved && withoutRefTypes(value.resolved);
        if (resolved?.kind === 'array') return BigInt(resolved.len);
        return constLength(value.expr, value.scope, state);
      });
    }
    default: {
      return undefined;
    }
  }
}

interface ConstLocation {
  expr: Expr;
  scope: TypeScope;
  type?: TypeAst;
  resolved?: Type;
}

function evaluateProjection<T>(
  expr: Expr,
  scope: TypeScope,
  state: ConstEvaluation,
  use: (location: ConstLocation) => T | undefined
): T | undefined {
  if (state.projections.has(expr) || state.projections.size >= 64) return;
  state.projections.add(expr);
  try {
    const location = constantLocation(expr, scope, state);
    return location && use(location);
  } finally {
    state.projections.delete(expr);
  }
}

function constantLocation(
  expr: Expr,
  scope: TypeScope,
  state: ConstEvaluation,
  type?: TypeAst
): ConstLocation | undefined {
  switch (expr.kind) {
    case 'path': {
      const found = scalarConstant(expr.path, scope, state);
      const initializer = found?.def.ast.value;
      if (!found || !initializer || state.visiting.has(found.def) || state.visiting.size >= 64) return;
      const { def, selfType } = found;
      state.visiting.add(def);
      try {
        return constantLocation(initializer, constantScope(def, selfType, scope), state, def.ast.type);
      } finally {
        state.visiting.delete(def);
      }
    }
    case 'ref': {
      return expr.mutable
        ? undefined
        : constantLocation(expr.operand, scope, state, type?.kind === 'ref' ? type.target : type);
    }
    case 'index': {
      const operand = constantLocation(expr.operand, scope, state);
      const index = lengthValue(expr.index, scope, state);
      return operand && index !== undefined ? indexConstant(operand, index, state) : undefined;
    }
    case 'field': {
      const operand = constantLocation(expr.operand, scope, state);
      return operand && fieldConstant(operand, expr.name, state);
    }
    default: {
      return { expr, scope, type };
    }
  }
}

function indexConstant(operand: ConstLocation, index: bigint, state: ConstEvaluation): ConstLocation | undefined {
  const { expr, scope, type, resolved } = operand;
  const declared = type && withoutRefs(type);
  const concrete = resolved && withoutRefTypes(resolved);
  const element = {
    type: declared?.kind === 'array' || declared?.kind === 'slice' ? declared.elem : undefined,
    resolved: concrete?.kind === 'array' || concrete?.kind === 'slice' ? concrete.elem : undefined,
  };
  if (expr.kind === 'array') {
    return index < BigInt(expr.elems.length) ? { expr: expr.elems[Number(index)], scope, ...element } : undefined;
  }
  if (expr.kind === 'arrayRepeat') {
    const length = lengthValue(expr.count, scope, state);
    return length !== undefined && index < length ? { expr: expr.value, scope, ...element } : undefined;
  }
}

function fieldConstant(operand: ConstLocation, field: string, state: ConstEvaluation): ConstLocation | undefined {
  const { expr, scope, type } = operand;
  if (expr.kind === 'tuple') return tupleFieldConstant(operand, expr, Number(field));
  if (expr.kind === 'struct') {
    const child = expr.fields.find(({ name }) => name === field)?.value;
    if (child) return { expr: child, scope, resolved: structFieldType(operand, expr.path, field) };
    if (expr.base) {
      const base = constantLocation(expr.base, scope, state, type);
      if (base) return fieldConstant(base, field, state);
    }
  }
  if (expr.kind === 'call' && expr.callee.kind === 'path') {
    const child = expr.args[Number(field)];
    const projected = child && structFieldType(operand, expr.callee.path, field);
    return projected ? { expr: child, scope, resolved: projected } : undefined;
  }
}

function tupleFieldConstant(
  operand: ConstLocation,
  expr: Extract<Expr, { kind: 'tuple' }>,
  index: number
): ConstLocation | undefined {
  const { scope, type, resolved } = operand;
  const declared = type && withoutRefs(type);
  const child = expr.elems[index];
  const concrete = resolved && withoutRefTypes(resolved);
  return (
    child && {
      expr: child,
      scope,
      type: declared?.kind === 'tuple' ? declared.elems[index] : undefined,
      resolved: concrete?.kind === 'tuple' ? concrete.elems[index] : undefined,
    }
  );
}

function structFieldType(operand: ConstLocation, path: PathAst, field: string): Type | undefined {
  const declared =
    locationType(operand) ??
    lowerType({ kind: 'path', path, span: path.span }, { ...operand.scope, allowInfer: true, inferOmittedArgs: true });
  const instance = withoutRefTypes(declared);
  if (instance.kind !== 'adt' || instance.def.kind !== 'struct') return;
  const { def, args } = instance;
  const written = def.writtenFields?.find(({ name }) => name === field);
  if (!written) return;
  const type = lowerType(written.type, {
    module: def.module as TypeScope['module'],
    params: new Map(def.params.map((param) => [param.name, param])),
    selfType: instance,
    evaluatingLengths: operand.scope.evaluatingLengths,
  });
  return substitute(type, new Map(def.params.map((param, index) => [param, args[index]])));
}

function locationType(location: ConstLocation): Type | undefined {
  return location.resolved ?? (location.type && lowerType(location.type, location.scope));
}

function withoutRefTypes(type: Type): Type {
  let value = shallow(type);
  while (value.kind === 'ref') value = shallow(value.target);
  return value;
}

function constantArrayType(
  expr: Extract<Expr, { kind: 'array' | 'arrayRepeat' }>,
  scope: TypeScope,
  state: ConstEvaluation,
  expected?: Type
): Extract<Type, { kind: 'array' }> | undefined {
  const entries = expr.kind === 'array' ? expr.elems : [expr.value];
  const type = expected ? shallow(expected) : undefined;
  const hint = type?.kind === 'array' ? type.elem : entries.map((item) => scalarHint(item, scope, state)).find(Boolean);
  const elem = hint ?? freshVar();
  for (const item of entries) {
    const actual = constantValueType(item, scope, state, shallow(elem));
    if (!actual || !state.unifier.tryUnify(actual, elem)) return;
  }
  const length = expr.kind === 'array' ? BigInt(entries.length) : lengthValue(expr.count, scope, state);
  if (length === undefined || length > BigInt(Number.MAX_SAFE_INTEGER)) return;
  return { kind: 'array', len: Number(length), elem };
}

function constantValueType(expr: Expr, scope: TypeScope, state: ConstEvaluation, expected: Type): Type | undefined {
  if (expr.kind === 'array' || expr.kind === 'arrayRepeat') return constantArrayType(expr, scope, state, expected);
  if (expr.kind === 'tuple') {
    const types = expr.elems.map((item, index) =>
      constantValueType(item, scope, state, expected.kind === 'tuple' ? (expected.elems[index] ?? expected) : expected)
    );
    return types.every((type) => type !== undefined) ? { kind: 'tuple', elems: types } : undefined;
  }
  if (expr.kind === 'call' && expr.callee.kind === 'path') {
    return constantConstructorType(expr.callee.path, expr.args, scope, state, expected);
  }
  if (expr.kind === 'path') {
    const constructed = constantConstructorType(expr.path, [], scope, state, expected);
    if (constructed) return constructed;
  }
  return constScalar(expr, scope, state, expected)?.type;
}

function constantConstructorType(
  path: PathAst,
  fields: Expr[],
  scope: TypeScope,
  state: ConstEvaluation,
  expected: Type
): Type | undefined {
  const [segment] = path.segments;
  if (path.segments.length !== 1) return;
  const binding = lookupValue(scope.module, segment.name, path.span);
  if (binding?.kind !== 'ctor') return;
  const { def, variant } = binding;
  const declaration = def.variants[variant];
  if (declaration.shape === 'named' || declaration.fields.length !== fields.length) return;
  const written = segment.args?.map((arg) => lowerType(arg, scope));
  if (written && written.length !== def.params.length) return;
  const args =
    written ?? (expected.kind === 'adt' && expected.def === def ? expected.args : def.params.map(() => freshVar()));
  const subst = new Map(def.params.map((param, index) => [param, args[index]]));
  for (const [index, field] of declaration.fields.entries()) {
    const type = shallow(substitute(field.type, subst));
    const actual = constantValueType(fields[index], scope, state, type);
    if (!actual || !state.unifier.tryUnify(type, actual)) return;
  }
  return adt(def, args);
}

function lengthValue(expr: Expr, scope: TypeScope, state: ConstEvaluation): bigint | undefined {
  const length = constScalar(expr, scope, state, USIZE);
  return length && sameType(length.type, USIZE) && typeof length.value === 'bigint' ? length.value : undefined;
}

function constPathLength(path: PathAst, scope: TypeScope, state: ConstEvaluation): bigint | undefined {
  const found = scalarConstant(path, scope, state);
  if (!found || state.visiting.has(found.def) || state.visiting.size >= 64) return;
  const { def, selfType } = found;
  const initializer = def.ast.value;
  if (!initializer) return;
  const context = constantScope(def, selfType, scope);
  state.visiting.add(def);
  try {
    const declared = withoutRefs(def.ast.type);
    if (declared.kind === 'array') return lengthValue(declared.len, context, state);
    if (declared.kind !== 'slice' && !isStrType(declared)) return;
    return constLength(initializer, context, state);
  } finally {
    state.visiting.delete(def);
  }
}

function withoutRefs(type: TypeAst): TypeAst {
  let current = type;
  while (current.kind === 'ref') current = current.target;
  return current;
}

function isStrType(type: TypeAst): boolean {
  return type.kind === 'path' && type.path.segments.length === 1 && type.path.segments[0].name === 'str';
}

// code-gauge-allow functionCognitiveComplexity -- Signed literals, integer overflow and boolean negation follow different rules.
function constScalarUnary(
  expr: Extract<Expr, { kind: 'unary' }>,
  scope: TypeScope,
  state: ConstEvaluation,
  expected: Type | undefined,
  evaluate: boolean
): ConstScalar | undefined {
  if (expr.op === '-' && expr.operand.kind === 'int') {
    const { suffix, value } = expr.operand;
    const type = suffix ? intType(suffix as IntName) : (expected ?? intType('i32'));
    return type.kind === 'int' && type.name.startsWith('i') ? checkedLiteral(-value, type) : undefined;
  }
  const operand = constScalar(expr.operand, scope, state, expected, evaluate);
  if (!operand) return;
  const { value, type } = operand;
  if (expr.op === '-' && type.kind === 'int' && type.name.startsWith('i')) {
    return { type, value: evaluate ? intArith('-', type.name, 0n, value as bigint, expr.span) : 0n };
  }
  if (expr.op === '-' && typeof value === 'number') return { type, value: -value };
  if (expr.op === '!' && typeof value === 'boolean') return { type, value: !value };
  if (expr.op === '!' && typeof value === 'bigint' && type.kind === 'int')
    return { type, value: wrap(type.name, ~value) };
  return undefined;
}

function constScalarCast(
  expr: Extract<Expr, { kind: 'cast' }>,
  scope: TypeScope,
  state: ConstEvaluation,
  evaluate: boolean
): ConstScalar | undefined {
  const source = constScalar(expr.operand, scope, state, undefined, evaluate);
  if (!source) return;
  const type = lowerType(expr.type, scope);
  const numeric = source.type.kind === 'int' || source.type.kind === 'float';
  if (type.kind === 'int' && (numeric || source.type.kind === 'bool' || source.type.kind === 'char')) {
    return castScalar(source, type);
  }
  if (type.kind === 'float' && numeric) return castScalar(source, type);
  if (type.kind === 'char' && source.type.kind === 'int' && source.type.name === 'u8') {
    return castScalar(source, type);
  }
}

function castScalar(source: ConstScalar, type: Type): ConstScalar {
  return { type, value: castValue(source.value, type) as ConstScalar['value'] };
}

const COMPARISONS = new Set(['==', '!=', '<', '<=', '>', '>=']);
const ARITHMETIC = new Set(['+', '-', '*', '/', '%']);
const BITWISE = new Set(['&', '|', '^']);

function constScalarBinary(
  expr: Extract<Expr, { kind: 'binary' }>,
  scope: TypeScope,
  state: ConstEvaluation,
  expected: Type | undefined,
  evaluate: boolean
): ConstScalar | undefined {
  const { left, right, op } = expr;
  const logical = op === '&&' || op === '||';
  const compare = COMPARISONS.has(op);
  const shift = op === '<<' || op === '>>';
  const typeHint = logical
    ? BOOL
    : (scalarHint(left, scope, state) ??
      (shift ? undefined : scalarHint(right, scope, state)) ??
      (compare ? undefined : expected));
  const lhs = constScalar(left, scope, state, typeHint, evaluate);
  if (!lhs) return;
  const skip = logical && (op === '&&' ? lhs.value === false : lhs.value === true);
  const rhs = constScalar(right, scope, state, shift ? undefined : lhs.type, evaluate && !skip);
  if (!rhs || (!shift && !sameType(lhs.type, rhs.type))) return;
  return binaryValue(expr, lhs, rhs, evaluate);
}

function binaryValue(
  expr: Extract<Expr, { kind: 'binary' }>,
  { type, value: a }: ConstScalar,
  { value: b }: ConstScalar,
  evaluate: boolean
): ConstScalar | undefined {
  const { op } = expr;
  if (COMPARISONS.has(op)) {
    return type.kind === 'ref' ? undefined : { type: BOOL, value: compareScalars(op, a, b) };
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') {
    const value = booleanOperation(op, a, b);
    return value === undefined ? undefined : { type, value };
  }
  if (
    type.kind === 'int' &&
    typeof a === 'bigint' &&
    typeof b === 'bigint' &&
    (ARITHMETIC.has(op) || BITWISE.has(op) || op === '<<' || op === '>>')
  ) {
    return { type, value: evaluate ? intArith(op, type.name, a, b, expr.span) : 0n };
  }
  if (type.kind === 'float' && typeof a === 'number' && typeof b === 'number' && ARITHMETIC.has(op)) {
    return { type, value: floatArith(op, a, b, type.name === 'f32') };
  }
}

function booleanOperation(op: string, a: boolean, b: boolean): boolean | undefined {
  if (op === '&&' || op === '&') return a && b;
  if (op === '||' || op === '|') return a || b;
  if (op === '^') return a !== b;
}

function compareScalars(op: string, a: ConstScalar['value'], b: ConstScalar['value']): boolean {
  if (op === '==') return a === b;
  if (op === '!=') return a !== b;
  const left = orderedScalar(a);
  const right = orderedScalar(b);
  if (op === '<') return left < right;
  if (op === '<=') return left <= right;
  if (op === '>') return left > right;
  return left >= right;
}

function orderedScalar(value: ConstScalar['value']): number | bigint {
  if (typeof value === 'string') return value.codePointAt(0) ?? 0;
  return typeof value === 'boolean' ? Number(value) : value;
}

function checkedLiteral(value: bigint, type: Type): ConstScalar | undefined {
  if (type.kind !== 'int' || value < intMin(type.name) || value > intMax(type.name)) return;
  return { type, value };
}

function scalarHint(expr: Expr, scope: TypeScope, state: ConstEvaluation): Type | undefined {
  if (state.hints.has(expr)) return state.hints.get(expr);
  const hint = inferScalarHint(expr, scope, state);
  state.hints.set(expr, hint);
  return hint;
}

// code-gauge-allow functionCognitiveComplexity -- Literal suffixes and arithmetic operands contribute different type hints.
function inferScalarHint(expr: Expr, scope: TypeScope, state: ConstEvaluation): Type | undefined {
  switch (expr.kind) {
    case 'int': {
      return expr.suffix ? intType(expr.suffix as IntName) : undefined;
    }
    case 'float': {
      return expr.suffix ? (expr.suffix === 'f32' ? F32 : F64) : undefined;
    }
    case 'cast': {
      return lowerType(expr.type, scope);
    }
    case 'path': {
      const builtin = builtinScalar(expr.path, scope);
      if (builtin) return builtin.type;
      const local = localScalar(expr.path, scope, state);
      if (local) return local.type;
      const entry = scalarConstant(expr.path, scope, state);
      return entry && declaredScalarType(entry.def);
    }
    case 'unary': {
      return scalarHint(expr.operand, scope, state);
    }
    case 'binary': {
      if (COMPARISONS.has(expr.op) || expr.op === '&&' || expr.op === '||') return BOOL;
      return (
        scalarHint(expr.left, scope, state) ??
        (expr.op === '<<' || expr.op === '>>' ? undefined : scalarHint(expr.right, scope, state))
      );
    }
    default: {
      return undefined;
    }
  }
}

function builtinScalar(path: PathAst, scope: TypeScope): ConstScalar | undefined {
  const { segments } = path;
  if (segments.length === 2 && (INT_NAMES as string[]).includes(segments[0].name)) {
    const name = segments[0].name as IntName;
    const constant = segments[1].name;
    const value = integerConst(`${name}::${constant}`);
    if (value !== undefined) return { type: intType(constant === 'BITS' ? 'u32' : name), value };
  }
  if (segments.length === 2) {
    const primitive = lookupType(scope.module, segments[0].name, path.span);
    const type = primitive?.kind === 'prim' ? primitive.type : undefined;
    const value = FLOAT_LIMITS[segments[1].name];
    if (type?.kind === 'float' && value) return { type, value: value[type.name] };
  }
}

function constScalarPath(path: PathAst, scope: TypeScope, state: ConstEvaluation): ConstScalar | undefined {
  const builtin = builtinScalar(path, scope) ?? localScalar(path, scope, state);
  if (builtin) return builtin;
  const found = scalarConstant(path, scope, state);
  if (!found || state.visiting.has(found.def) || state.visiting.size >= 64) return;
  const { def, selfType } = found;
  const cached = !def.impl?.params.length && !def.trait;
  if (cached && state.values.has(def)) return state.values.get(def);
  const result = evaluateNamedScalar(def, selfType, state, scope);
  if (cached) state.values.set(def, result);
  return result;
}

/** The constant a path names: a local variable shadows it, and `<T as Trait>::NAME` names the one of that impl. */
function scalarConstant(
  path: PathAst,
  scope: TypeScope,
  state: ConstEvaluation
): { def: ConstDef; selfType: Type | undefined } | undefined {
  if (localScalar(path, scope, state)) return;
  const qualified = path.segments[0].qualified;
  if (!qualified) return lookupScalarConstant(path, scope);
  if (path.segments.length !== 2) return;
  const selfType = lowerType(qualified.self, scope);
  const name = path.segments[1].name;
  if (!qualified.trait) {
    const unqualified = { ...path, segments: [{ name: 'Self', args: undefined, span: path.span }, path.segments[1]] };
    return lookupScalarConstant(unqualified, { ...scope, selfType });
  }
  const { trait, args } = resolveTraitPath(qualified.trait, scope, selfType);
  const solver = new TraitSolver(scope.module.program, new Unifier());
  const impl = scope.module.program.impls.find(
    (candidate) => candidate.trait?.trait === trait && solver.matchImpl(candidate, selfType, args)
  );
  const def = impl?.consts.get(name) ?? (impl && trait.consts.get(name));
  return def && { def, selfType };
}

function declaredScalarType(def: ConstDef): Type | undefined {
  const declared = def.ast.type;
  const binding =
    declared.kind === 'path' && declared.path.segments.length === 1
      ? lookupType(def.module, declared.path.segments[0].name, declared.span)
      : undefined;
  return binding?.kind === 'prim' ? binding.type : undefined;
}

function evaluateNamedScalar(
  def: ConstDef,
  selfType: Type | undefined,
  state: ConstEvaluation,
  scope: TypeScope
): ConstScalar | undefined {
  const expected = declaredScalarType(def);
  const value = def.ast.value;
  if (!value) {
    if (expected?.kind !== 'float') return;
    const constant = floatConstant(def.name, expected.name);
    return constant === undefined ? undefined : { type: expected, value: constant };
  }
  state.visiting.add(def);
  try {
    const result = constScalar(value, constantScope(def, selfType, scope), state, expected);
    return result && (!expected || sameType(result.type, expected)) ? result : undefined;
  } finally {
    state.visiting.delete(def);
  }
}

function constantScope(def: ConstDef, selfType: Type | undefined, scope: TypeScope): TypeScope {
  return {
    module: def.module,
    params: new Map(def.impl?.params.map((param) => [param.name, param])),
    selfType,
    evaluatingLengths: scope.evaluatingLengths,
  };
}
