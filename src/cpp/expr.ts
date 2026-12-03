import type { Eval, Frame, Temporary } from './runtime';
import type { Syntax } from './syntax';
import type { ClassInfo, FieldInfo, FunctionInfo, Type } from './types';
import type { ArrayStore, CObject, Ptr, Value } from './values';

export type ReferenceLifetime = CObject | 'full-expression';
export type TemporaryBinding = (frame: Frame, retain?: (temporary: Temporary) => void) => Ptr;
export type InitializerTarget = ArrayStore | CObject;
export type ConstantMembers = ReadonlyMap<FieldInfo, number | bigint>;
export type MemberConstant = (members: ConstantMembers) => number | bigint | undefined;
export const NO_CONSTANT_MEMBERS: ConstantMembers = new Map();
export type LibraryConstant = true | { stringLength: number };
export interface ConstantLocation {
  index: number;
  length: number;
}
interface ConstantValue {
  memberConstant?: MemberConstant;
  /** A value clang++ folds when generating code but which C++ constant expressions cannot read. */
  foldedValue?: number | bigint;
  constantStringLength?: number;
  constantPointee?: ConstantLocation;
}

export type Initializer = ((
  frame: Frame,
  target?: InitializerTarget,
  zeroInitialize?: boolean,
  referenceLifetime?: ReferenceLifetime
) => Value) & { isConstant?: boolean } & ConstantValue;

export function initializerWithConstancy(run: Initializer, isConstant: boolean, value?: ConstantValue): Initializer {
  if (isConstant) run.isConstant = true;
  if (value?.memberConstant) run.memberConstant = value.memberConstant;
  if (value?.foldedValue !== undefined) run.foldedValue = value.foldedValue;
  if (value?.constantStringLength !== undefined) run.constantStringLength = value.constantStringLength;
  if (value?.constantPointee) run.constantPointee = value.constantPointee;
  return run;
}

/**
 * A compiled expression. A glvalue evaluates to the location it designates (a `Ptr`); a prvalue evaluates to its
 * value. The type is never a reference type: a reference denotes the object it refers to, as an lvalue.
 */
export interface Expr extends ConstantValue {
  isAssignmentList?: boolean;
  /** The type a bit-field's value promotes to when int (or unsigned int) holds every value its width allows. */
  bitFieldPromotion?: Extract<Type, { kind: 'int' }>;
  /** The object and the pointer to a member function of `(object.*member)`, which only a call may use. */
  boundMember?: { object: Expr; member: Expr };
  /** Whether the lvalue designates a bit-field, which has no address and no non-const reference binds to. */
  isBitField?: boolean;
  type: Type;
  isLvalue: boolean;
  isXvalue?: boolean;
  run: (
    frame: Frame,
    zeroInitialize?: boolean,
    destination?: CObject,
    referenceLifetime?: ReferenceLifetime
  ) => Value | Ptr;
  row: number;
  /** The value of a constant expression of arithmetic type, which array lengths and `case` labels need. */
  constant?: number | bigint;
  isThis?: boolean;
  /** Reads a static member's integral constant without requiring its addressable definition. */
  readConstant?: Eval<Value>;
  /** Whether the expression is a null pointer constant: `nullptr`, or an integer literal whose value is zero. */
  isNullConstant?: boolean;
  /** An lvalue location or pointer value that can be formed before dynamic initialization. */
  staticAddress?: boolean;
  /** The lvalue can be evaluated in a constant expression, even when its address and stored value are not constant. */
  constantDesignation?: boolean;
  /** A stable reference binding whose runtime location can still require its local frame. */
  constantReferenceBinding?: boolean;
  constantPointerValue?: boolean;
  constantInitialization?: boolean;
  constantLocation?: ConstantLocation;
  /** The bytes of a string literal, which may initialize a `char` array. */
  literalBytes?: string;
  /** The functions a name denotes, which a call resolves among. */
  functions?: FunctionCandidates;
  /** Whether the expression only calls functions or creates objects, whose own steps show what it did. */
  onlyCalls?: boolean;
  /** Whether evaluating the expression creates a new object (a prvalue of class type), which needs no copy. */
  isTemporaryObject?: boolean;
  /** The braced list of an argument (`f({1, 2})`), which converts to a parameter's type by list-initialization. */
  braced?: Syntax;
  /** The member an expression names, for messages such as "assigning to a const member". */
  description?: string;
  /** The type a data member that a member access names was declared with, which `decltype` gives (C++20 [dcl.type.decltype]). */
  memberType?: Type;
  /**
   * Locates a temporary or its subobject and optionally retains its owner for a reference's lifetime.
   */
  temporaryBinding?: TemporaryBinding;
}

/** A name that denotes functions: free functions, or the member functions of an object. */
export interface FunctionCandidates {
  name: string;
  candidates: FunctionInfo[];
  /** The object of a member function call, evaluated as an lvalue or a prvalue. */
  object?: Expr;
  /** The class whose members were looked up, which access checks name (C++20 [class.access.base]). */
  namingClass?: ClassInfo;
  /** Whether the call must not dispatch virtually, as a qualified call does. */
  isQualified?: boolean;
  templateArgs?: Type[];
  /** Whether the name is `&C::f`, which converts to a pointer to one of its member functions. */
  isMemberAddress?: boolean;
}

export function constantExpr(type: Type, value: number | bigint, row: number): Expr {
  return { type, isLvalue: false, run: () => value, row, constant: value };
}

/** The literal `0`, which a comparison category compares with. */
export function zeroLiteral(row: number): Expr {
  return { ...constantExpr({ kind: 'int', name: 'int' }, 0, row), isNullConstant: true };
}

export function memberConstantOf(expr: Expr): MemberConstant | undefined {
  const value = expr.constant;
  return value === undefined ? expr.memberConstant : () => value;
}

export function constantLocationOf(expr: Expr): ConstantLocation | undefined {
  return expr.constantLocation ?? (expr.constantInitialization ? { index: 0, length: 1 } : undefined);
}

export function offsetConstantLocation(
  location: ConstantLocation | undefined,
  offset: number | bigint | undefined,
  sign: 1 | -1 = 1
): ConstantLocation | undefined {
  if (!location || offset === undefined || !Number.isSafeInteger(Number(offset))) return;
  const index = location.index + sign * Number(offset);
  if (index >= 0 && index <= location.length) return { index, length: location.length };
}

/** Whether a constant expression may evaluate an object expression whose value it does not read: one naming an object. */
export function evaluatesWithoutSideEffects(expr: Expr): boolean {
  return expr.constantDesignation === true || expr.staticAddress === true;
}

export function hasConstantObject(location: ConstantLocation | undefined): boolean {
  return location !== undefined && location.index < location.length;
}

export function mapMemberConstants(
  operands: Expr[],
  operation: (values: (number | bigint)[]) => number | bigint | undefined
): MemberConstant | undefined {
  if (!operands.some((operand) => operand.memberConstant)) return;
  const inputs = operands.map(memberConstantOf);
  if (inputs.some((input) => !input)) return;
  return (members) => {
    const values: (number | bigint)[] = [];
    for (const input of inputs) {
      const value = input?.(members);
      if (value === undefined) return;
      values.push(value);
    }
    return operation(values);
  };
}
