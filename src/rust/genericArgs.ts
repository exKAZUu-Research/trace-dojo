import type { Expr, Span, TypeAst } from './ast';
import {
  bracedExpression,
  constInteger,
  constScalarValue,
  refuseConstInType,
  requiredConstInteger,
} from './constExpressions';
import { compileError, lookupScalarConstant, lookupType, lowerType, type TypeScope } from './items';
import {
  type AdtDef,
  arrayOfLength,
  constValueType,
  intType,
  sameType,
  shallow,
  substitute,
  type Type,
  type TypeParam,
  typeToString,
  USIZE,
} from './types';

export function lowerArrayType(ast: Extract<TypeAst, { kind: 'array' }>, scope: TypeScope): Type {
  const lengthParam = constParamOf(ast.len, scope);
  if (lengthParam) return arrayOfLength(lowerType(ast.elem, scope), forwardedConst(lengthParam, USIZE, ast.span));
  const length = requiredConstInteger(
    ast.len,
    scope,
    ast.span,
    '配列の長さには、整数のリテラルか定数の式を書いてください。'
  );
  if (length < 0n) compileError(ast.span, '配列の長さには、整数のリテラルか定数の式を書いてください。');
  return { kind: 'array', elem: lowerType(ast.elem, scope), len: Number(length) };
}

/** A value given to a const parameter: a const parameter, a `bool` or `char` literal, or an integer constant. */
export function lowerConstArg(ast: Extract<TypeAst, { kind: 'constArg' }>, scope: TypeScope): Type {
  const param = constParamOf(ast.value, scope);
  const expected = ast.type?.();
  if (param) return forwardedConst(param, expected, ast.span);
  const expr = bracedExpression(ast.value);
  if (expr.kind === 'bool' || expr.kind === 'char') {
    if (expected && shallow(expected).kind !== expr.kind) {
      compileError(ast.span, `型が合いません（${typeToString(expected)} が必要ですが、${expr.kind} です）。`);
    }
    return constValueType(expr.value);
  }
  // The value has the type of the const parameter it is given to (`usize` where that is not known yet).
  const value = constScalarValue(expr, scope, expected ?? USIZE);
  if (value === undefined) {
    const written = expected && writtenTypeName(expr, scope, shallow(expected));
    if (written) compileError(ast.span, `型が合いません（${typeToString(expected)} が必要ですが、${written} です）。`);
    if (expected) checkConstArgRange(expr, scope, expected, ast.span);
    refuseConstInType(expr, scope, ast.span, '定数の型引数には、リテラルか定数の式を書いてください。');
  }
  return constValueType(value);
}

function forwardedConst(param: TypeParam, expected: Type | undefined, span: Span): Type {
  if (expected && param.constType) {
    const actual = param.constType();
    if (!sameType(actual, expected)) {
      compileError(span, `型が合いません（${typeToString(expected)} が必要ですが、${typeToString(actual)} です）。`);
    }
  }
  return { kind: 'param', param };
}

/** A value that overflows its parameter's integer type, evaluated as a wider integer to report its range. */
function checkConstArgRange(expr: Expr, scope: TypeScope, expected: Type, span: Span): void {
  if (shallow(expected).kind !== 'int') return;
  const wide = constInteger(expr, scope, intType('i128'));
  if (wide !== undefined) compileError(span, `定数の型引数 ${wide} は、${typeToString(expected)} の範囲外です。`);
}

/**
 * The type of a const argument that is a literal or a named constant of another type than its parameter's (`T<1>` of
 * `const B: bool`, `T<"hi">` of `const N: usize`), which is a type mismatch rather than a non-constant.
 */
function writtenTypeName(expr: Expr, scope: TypeScope, expected: Type): string | undefined {
  if (expr.kind === 'str') return '&str';
  if (expr.kind === 'float') return expr.suffix ?? 'float';
  if (expr.kind === 'int') return expected.kind === 'int' ? undefined : (expr.suffix ?? 'integer');
  if (expr.kind !== 'path') return undefined;
  const constant = lookupScalarConstant(expr.path, scope);
  return constant && !sameType(constant.def.type, expected) ? typeToString(constant.def.type) : undefined;
}

/**
 * In a generic argument list, a lone name first resolves in the type namespace. A const parameter's default is
 * already in expression position, so it does not take an argument scope.
 */
export function argumentFor(arg: TypeAst, param: TypeParam | undefined, scope?: TypeScope): TypeAst {
  if (!param?.constType) return arg;
  if (arg.kind === 'constArg') return { ...arg, type: param.constType };
  if (arg.kind === 'infer' && !arg.typeSyntax) return arg;
  if (arg.kind !== 'path' || arg.typeSyntax || arg.path.segments.length !== 1 || arg.path.segments[0].args)
    compileError(arg.span, '定数引数には型ではなく値を書いてください（E0747）。');
  const name = arg.path.segments[0].name;
  if (scope && namesType(name, scope, arg.span))
    compileError(
      arg.span,
      `定数引数に型 ${name} が書かれています。定数を使うには { ${name} } と書いてください（E0747）。`
    );
  const value = { kind: 'path', path: arg.path, span: arg.span } as Expr;
  return { kind: 'constArg', value, span: arg.span, type: param.constType };
}

function namesType(name: string, scope: TypeScope, span: Span): boolean {
  const param = scope.params.get(name);
  return !!((param && !param.constType) || (name === 'Self' && scope.selfType) || lookupType(scope.module, name, span));
}

export function withDefaultArgs(def: AdtDef, written: Type[]): Type[] {
  return def.builtin ? written : withDefaults(def.params, written);
}

/** The written arguments followed by the defaults of the parameters they leave out, when every one has one. */
export function withDefaults(
  params: TypeParam[],
  written: Type[],
  instantiate: typeof substitute = substitute
): Type[] {
  if (written.length >= params.length) return written;
  const missing = params.slice(written.length);
  if (!missing.every((param) => lowerDefault(param))) return written;
  const subst = new Map(params.slice(0, written.length).map((param, index) => [param, written[index]]));
  const args = [...written];
  for (const param of missing) {
    const template = param.defaultType as Type;
    const type = instantiate(template, subst);
    subst.set(param, type);
    args.push(type);
  }
  return args;
}

const pendingDefaults = new WeakMap<TypeParam, () => Type>();

/**
 * Lowers a parameter's default when a type first leaves it out, so a default can name a type declared after it that
 * leaves out its own defaulted arguments (`struct A<T = B>` before `struct B<U = i32>`); the returned step lowers it
 * when nothing has.
 */
export function deferDefault(param: TypeParam, lower: () => Type): () => void {
  pendingDefaults.set(param, lower);
  return () => lowerDefault(param);
}

function lowerDefault(param: TypeParam): Type | undefined {
  const lower = pendingDefaults.get(param);
  // Deleted first, so that a default naming its own type finds no default instead of recursing.
  pendingDefaults.delete(param);
  if (lower) param.defaultType = lower();
  return param.defaultType;
}

export function constParamOf(expr: Expr, scope: Pick<TypeScope, 'params'>): TypeParam | undefined {
  const inner = bracedExpression(expr);
  if (inner.kind !== 'path' || inner.path.segments.length !== 1) return undefined;
  const param = scope.params.get(inner.path.segments[0].name);
  return param?.constType ? param : undefined;
}
