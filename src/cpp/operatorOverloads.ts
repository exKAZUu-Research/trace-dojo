import { CompileError } from '../interpreter/diagnostics';
import {
  bestOf,
  compareSequences,
  compareTemplates,
  type ConversionSequence,
  needsSubsumption,
  Rank,
  SUBSUMPTION,
  unbeaten,
} from './conversions';
import { constantExpr, type Expr } from './expr';
import type { ExpressionCompiler } from './expressionCompiler';
import type { MatchingOverload } from './objectCompiler';
import { type ClassInfo, type FunctionInfo, INT, type Type } from './types';

/** The operators C++ requires to be member functions (C++20 [over.oper]). */
const MEMBER_ONLY = new Set(['=', '()', '[]', '->']);

/**
 * A candidate of an overloaded operator, with the conversions of every operand, the object's first for a member;
 * without `match` for the class's implicit or defaulted copy or move assignment, which calls no declared function.
 */
interface Candidate {
  match?: MatchingOverload;
  isMember: boolean;
  sequences: (ConversionSequence | undefined)[];
}

/**
 * Calls the operator function the program declares for `operands` (C++20 [over.match.oper]): a member of the first
 * operand's class or a non-member function. Undefined when no operand has a class or enumeration type, or when no
 * declared operator function takes the operands or `implicitAssignment` (the right operand's conversion to the parameter
 * of the class's implicit or defaulted assignment) is the best candidate; `ranks` are the ranks of the call's
 * conversions of the operands.
 */
export function overloadedOperator(
  compiler: ExpressionCompiler,
  symbol: string,
  operands: Expr[],
  row: number,
  isPostfix = false,
  implicitAssignment?: ConversionSequence,
  /** The library's or the built-in operator, which beats declared ones that convert an operand by a constructor. */
  standardOperator?: () => Expr | undefined
): { expr: Expr; ranks: Rank[] } | undefined {
  if (!operands.some((operand) => hasUserType(operand.type))) return undefined;
  const name = `operator${symbol}`;
  const [first, ...rest] = operands;
  const extra: Expr[] = isPostfix ? [constantExpr(INT, 0, row)] : [];
  const candidates: Candidate[] = [];
  const members =
    first.type.kind === 'class' && !first.type.cls.library ? compiler.memberFunctions(first, name, row) : undefined;
  for (const match of compiler.matchingOverloads(members?.candidates ?? [], [...rest, ...extra], members?.object)) {
    candidates.push({ match, isMember: true, sequences: [match.objectConversion, ...match.conversions] });
  }
  if (!MEMBER_ONLY.has(symbol)) {
    const nonMembers = compiler.nonMemberOperators(name, operands);
    for (const match of compiler.matchingOverloads(nonMembers, [...operands, ...extra])) {
      candidates.push({ match, isMember: false, sequences: match.conversions });
    }
  }
  if (candidates.length === 0) return undefined;
  if (implicitAssignment) candidates.push({ isMember: true, sequences: [undefined, implicitAssignment] });
  const best = bestOf(candidates, compareCandidates);
  // The library's or the built-in operator needs no user-defined conversion, which beats declared ones that do.
  const leading = best ? [best] : unbeaten(candidates, compareCandidates);
  const allConvertByUser = leading.every((candidate) =>
    candidate.sequences.some((sequence) => sequence !== undefined && sequence.rank >= Rank.UserDefined)
  );
  const standard = allConvertByUser ? standardOperator?.() : undefined;
  if (standard) return { expr: standard, ranks: operands.map(() => Rank.Exact) };
  if (!best) {
    const functions = leading.flatMap((candidate) => candidate.match?.fn ?? []);
    if (needsSubsumption(functions)) return compiler.unsupported(row, SUBSUMPTION);
    return compiler.error(row, `演算子 ${symbol} の呼び出しに合うものが複数あり、どれを呼ぶのか決まりません。`);
  }
  if (!best.match) return undefined;
  const { fn } = best.match;
  const ranks = operands.map((_, index) => best.sequences[index]?.rank ?? Rank.Exact);
  if (fn.isDeleted) compiler.error(row, `削除された関数 ${fn.displayName} は呼び出せません。`);
  compiler.checkDefined(fn, row);
  if (best.isMember && members) {
    const { namingClass, object } = members;
    if (fn.owner && !fn.native && namingClass)
      compiler.checkAccess(fn.access, fn.owner, namingClass, row, fn.name, namingClass);
    return { expr: compiler.callExpr(best.match, [...rest, ...extra], object, row), ranks };
  }
  return { expr: compiler.callExpr(best.match, [...operands, ...extra], undefined, row), ranks };
}

export function memberOperators(cls: ClassInfo, name: string): FunctionInfo[] {
  for (let current: ClassInfo | undefined = cls; current; current = current.base) {
    const methods = current.methods.get(name);
    if (methods) return methods;
  }
  return [];
}

export function hasUserType(type: Type): boolean {
  return type.kind === 'class' || (type.kind === 'int' && type.enumeration !== undefined);
}

function compareCandidates(a: Candidate, b: Candidate): number {
  let aBetter = false;
  let bBetter = false;
  for (const [index, left] of a.sequences.entries()) {
    const right = b.sequences[index];
    if (!left || !right) continue;
    const order = compareSequences(left, right);
    if (order > 0) aBetter = true;
    if (order < 0) bBetter = true;
  }
  if (aBetter !== bBetter) return aBetter ? 1 : -1;
  if (aBetter) return 0;
  const isTemplate = [a, b].map((candidate) => Boolean(candidate.match?.fn.isTemplate));
  if (isTemplate[0] !== isTemplate[1]) return isTemplate[0] ? -1 : 1;
  return a.match && b.match ? compareTemplates(a.match.fn, b.match.fn) : 0;
}

/**
 * Applies an operator with the operator functions the program declares and the library's or the built-in one,
 * ranking a declared function against the built-in operator, which converts every operand of a program's class with a
 * user-defined conversion (C++20 [over.match.oper]p3).
 */
export function withOverloads(
  compiler: ExpressionCompiler,
  symbol: string,
  operands: Expr[],
  row: number,
  builtin: () => Expr,
  isPostfix = false
): Expr {
  const overloaded = overloadedOperator(compiler, symbol, operands, row, isPostfix, undefined, () =>
    standardOperator(operands, builtin)
  );
  return overloaded ? rankWithBuiltin(compiler, symbol, operands, row, builtin, overloaded) : builtin();
}

/** Ranks a resolved declared operator against the built-in operator on the same operands. */
export function rankWithBuiltin(
  compiler: ExpressionCompiler,
  symbol: string,
  operands: Expr[],
  row: number,
  builtin: () => Expr,
  overloaded: { expr: Expr; ranks: Rank[] }
): Expr {
  // The built-in operator converts an operand of a program's class by a conversion function, and the rest by
  // standard conversions.
  const isProgramClass = operands.map(isProgramClassOperand);
  const { expr, ranks } = overloaded;
  const convertsByUser = ranks.some((rank) => rank >= Rank.UserDefined);
  const isBetterOnEach = ranks.every(
    (rank, index) => rank === Rank.Exact || (isProgramClass[index] && rank < Rank.UserDefined)
  );
  if (!convertsByUser && (isBetterOnEach || !isProgramClass.includes(true))) return expr;
  let builtinExpr: Expr;
  try {
    builtinExpr = builtin();
  } catch (error) {
    if (error instanceof CompileError) return expr;
    throw error;
  }
  if (!isProgramClass.includes(true)) return builtinExpr;
  // Ranking a declared operator against a built-in one that converts by a conversion function is left out.
  return compiler.unsupported(
    row,
    `変換関数で使える組み込みの演算子 ${symbol} と、宣言された演算子 ${symbol} のどちらを使うかの判断`
  );
}

function isProgramClassOperand({ type }: Expr): boolean {
  return type.kind === 'class' && !type.cls.library && !type.cls.isLibrarySource;
}

/** The library's or the built-in operator on operands of no program class, undefined when it does not apply. */
export function standardOperator(operands: Expr[], builtin: () => Expr): Expr | undefined {
  if (operands.some(isProgramClassOperand)) return undefined;
  try {
    return builtin();
  } catch (error) {
    if (error instanceof CompileError) return undefined;
    throw error;
  }
}
