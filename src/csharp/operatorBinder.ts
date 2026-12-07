// code-gauge-allow-file fileNcss -- The operatorBinder module keeps one stage of the C# interpreter together.
import type { Expression } from './ast';
import type { BoundExpression, OperandKind } from './bound';
import { isEnum, isIntegral, isNumeric } from './conversions';
import { ConversionBinder } from './convertBinder';
import { CsDecimal } from './decimal';
import type { MethodCandidate } from './lookup';
import { checkedOperatorName, OPERATOR_NAMES, UNARY_OPERATOR_NAMES } from './natives';
import {
  arithmetic,
  booleanOperation,
  compareNumeric,
  convertNumeric,
  type NumericValue,
  PendingException,
  unaryNumeric,
} from './numeric';
import { sizeOf } from './pointers';
import {
  baseTypeOf,
  displayType,
  ERROR_TYPE,
  isDynamicType,
  isPointerType,
  isReferenceType,
  isRefLikeType,
  isVoidPointer,
  type NamedType,
  nullableUnderlying,
  pointeeOf,
  sameType,
  specialOf,
  type SpecialType,
  substitute,
  substitutionOf,
  type Type,
  type TypeSymbol,
} from './types';

const ARITHMETIC = new Set(['+', '-', '*', '/', '%']);
const SHIFTS = new Set(['<<', '>>', '>>>']);
const BITWISE = new Set(['&', '|', '^']);
const EQUALITY = new Set(['==', '!=']);
const RELATIONAL = new Set(['<', '>', '<=', '>=']);

/** The kinds of the predefined numeric operators, in the order that binary numeric promotion prefers. */
const PROMOTED: ReadonlySet<SpecialType> = new Set<SpecialType>([
  'int',
  'uint',
  'long',
  'ulong',
  'float',
  'double',
  'decimal',
]);

/** Resolves C#'s predefined and user-defined operators, folding operations on constants. */
export abstract class OperatorBinder extends ConversionBinder {
  /** Resolves the user-defined operators of the operand types among candidates, returning the call if one applies. */
  protected abstract bindOperatorCall(
    candidates: MethodCandidate[],
    operands: BoundExpression[],
    row: number
  ): BoundExpression | undefined;

  bindUnary(operator: string, operand: BoundExpression, row: number): BoundExpression {
    if (operand.type.kind === 'error') return { ...operand, type: ERROR_TYPE };
    if (isDynamicType(operand.type)) {
      const position = { row, column: 0 };
      return this.late(
        { kind: 'unary', operator: operator as '-', operand: this.lateOperand(0, position), ...position },
        [operand],
        { fn: { typeContext: undefined } }
      );
    }
    // An operand type's own operator comes before the predefined ones, and an extension block's only after them.
    const userDefined = this.userOperator(UNARY_OPERATOR_NAMES[operator], [operand], row, true, 'own');
    if (userDefined) return userDefined;
    const predefined = (value: BoundExpression): BoundExpression => this.bindPredefinedUnary(operator, value, row);
    return (
      this.withoutErrors(() => predefined(operand)) ??
      this.throughImplicitConversions([operand], row, ([converted]) => predefined(converted)) ??
      this.userOperator(UNARY_OPERATOR_NAMES[operator], [operand], row, true, 'extension') ??
      predefined(operand)
    );
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private bindPredefinedUnary(operator: string, operand: BoundExpression, row: number): BoundExpression {
    const underlying = nullableUnderlying(operand.type);
    const type = underlying ?? operand.type;
    const special = specialOf(type);
    if (operator === '!') {
      if (special === 'bool')
        return this.unaryNode('!', operand, 'bool', underlying ? operand.type : this.boolType, !!underlying, row);
    } else if (isEnum(type) && operator === '~') {
      return this.unaryNode('~', operand, 'enum', operand.type, !!underlying, row);
    } else if (special && isNumeric(type)) {
      const kind = this.unaryKind(operator, special);
      if (kind) {
        const resultType = this.specialType(kind);
        const converted = underlying ? operand : this.convert(operand, resultType, row);
        return this.unaryNode(
          operator,
          converted,
          kind,
          underlying ? this.nullableOf(resultType) : resultType,
          !!underlying,
          row
        );
      }
    }
    this.error(row, 'CS0023', `演算子 '${operator}' は '${displayType(operand.type)}' 型のオペランドに適用できません`);
    return { ...operand, type: ERROR_TYPE };
  }

  private unaryKind(operator: string, special: SpecialType): SpecialType | undefined {
    if (operator === '~') {
      if (['float', 'double', 'decimal'].includes(special)) return undefined;
      return special === 'uint' || special === 'long' || special === 'ulong' ? special : 'int';
    }
    if (operator === '-') {
      if (special === 'ulong') return undefined;
      if (special === 'uint') return 'long';
    }
    return ['uint', 'long', 'ulong', 'float', 'double', 'decimal'].includes(special) ? special : 'int';
  }

  private unaryNode(
    operator: string,
    operand: BoundExpression,
    kind: OperandKind | SpecialType,
    type: Type,
    isLifted: boolean,
    row: number
  ): BoundExpression {
    if (operand.kind === 'constant' && !isLifted && operand.value !== undefined) {
      if (kind === 'bool') return this.constant(!(operand.value as boolean), type, row);
      if (kind !== 'enum') {
        // Constant expressions are evaluated in checked mode outside `unchecked`, as binary ones are in foldBinary.
        try {
          return this.constant(
            unaryNumeric(operator, kind as OperandKind, operand.value as NumericValue, this.checkedContext !== false),
            type,
            row
          );
        } catch (error) {
          if (!(error instanceof PendingException)) throw error;
          this.error(row, 'CS0220', 'この操作はチェック モードでコンパイルしたときにオーバーフローします');
        }
      }
    }
    return {
      kind: 'unary',
      operator,
      operand,
      operandKind: kind as OperandKind,
      isLifted,
      type,
      row,
    };
  }

  /**
   * The pointer operators of C# spec §24.6: a pointer plus or minus an integer, the difference of two pointers, and
   * comparisons of pointers (or a pointer and null) by address. `void*` has none but the comparisons (CS0242).
   */
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private bindPointerOperator(
    operator: string,
    left: BoundExpression,
    right: BoundExpression,
    row: number
  ): BoundExpression | undefined {
    const leftPointer = isPointerType(left.type);
    const rightPointer = isPointerType(right.type);
    if (!leftPointer && !rightPointer) return undefined;
    if (['==', '!=', '<', '>', '<=', '>='].includes(operator)) {
      if (!isPointerOperand(left) || !isPointerOperand(right)) return undefined;
      return { kind: 'pointerCompare', operator, left, right, type: this.boolType, row };
    }
    if (operator !== '+' && operator !== '-') return undefined;
    const pointer = leftPointer ? left : right;
    const other = leftPointer ? right : left;
    if (isVoidPointer(pointer.type)) {
      this.error(row, 'CS0242', '問題の操作は void ポインターで定義されていません');
      return { kind: 'default', type: ERROR_TYPE, row };
    }
    const elementSize = sizeOf(pointeeOf(pointer.type) as Type);
    if (operator === '-' && leftPointer && rightPointer) {
      if (!sameType(left.type, right.type)) return undefined;
      return { kind: 'pointerDiff', left, right, elementSize, type: this.specialType('long'), row };
    }
    if (!isIntegral(other.type) || specialOf(other.type) === 'char' || (operator === '-' && !leftPointer))
      return undefined;
    return {
      kind: 'pointerArith',
      pointer,
      offset: other,
      elementSize,
      isSubtract: operator === '-',
      type: pointer.type,
      row,
    };
  }

  /**
   * Binds a binary operator other than `&&`, `||`, and `??`.
   *
   * @param shownOperator The operator that an error names, such as `-=` for a compound assignment's `-`.
   */
  bindBinary(
    operator: string,
    left: BoundExpression,
    right: BoundExpression,
    row: number,
    shownOperator = operator
  ): BoundExpression {
    if (left.type.kind === 'error' || right.type.kind === 'error')
      return { kind: 'binary', operator, left, right, operandKind: 'int', isLifted: false, type: ERROR_TYPE, row };
    if (
      (isDynamicType(left.type) || isDynamicType(right.type)) &&
      left.kind !== 'unbound' &&
      right.kind !== 'unbound'
    ) {
      const position = { row, column: 0 };
      return this.late(
        {
          kind: 'binary',
          operator,
          left: this.lateOperand(0, position),
          right: this.lateOperand(1, position),
          operatorRow: row,
          ...position,
        },
        [left, right],
        { fn: { typeContext: undefined } },
        { shownOperator }
      );
    }
    const special =
      this.utf8Concatenation(operator, left, right, row) ?? this.bindPointerOperator(operator, left, right, row);
    if (special) return special;
    // An operand type's own operator comes before the predefined ones, and an extension block's only after them.
    const userDefined = this.userOperator(OPERATOR_NAMES[operator], [left, right], row, true, 'own');
    if (userDefined) return userDefined;
    // Concatenation takes a string over the object of an operand that converts to string (better conversion target).
    if (operator === '+' && (this.isString(left.type) || this.isString(right.type)))
      return this.concatenation(this.asStringOperand(left, row), this.asStringOperand(right, row), row);
    const predefined = (a: BoundExpression, b: BoundExpression): BoundExpression =>
      this.bindPredefinedBinary(operator, a, b, row, shownOperator);
    // An operand that converts to string through a user-defined conversion makes `+` a concatenation, as one of type
    // string does.
    const converted = ([a, b]: BoundExpression[]): BoundExpression =>
      operator === '+' && (this.isString(a.type) || this.isString(b.type))
        ? this.concatenation(this.asStringOperand(a, row), this.asStringOperand(b, row), row)
        : predefined(a, b);
    return (
      this.withoutErrors(() => predefined(left, right)) ??
      this.throughImplicitConversions([left, right], row, converted) ??
      this.userOperator(OPERATOR_NAMES[operator], [left, right], row, true, 'extension') ??
      predefined(left, right)
    );
  }

  /** The predefined operators on the operands as they are: equality, delegates, enums, and numbers. */
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private bindPredefinedBinary(
    operator: string,
    left: BoundExpression,
    right: BoundExpression,
    row: number,
    shownOperator: string
  ): BoundExpression {
    if (EQUALITY.has(operator)) {
      const equality = this.bindEquality(operator, left, right, row);
      if (equality) return equality;
    }
    const delegateOperation = this.bindDelegateOperator(operator, left, right, row);
    if (delegateOperation) return delegateOperation;
    const enumOperation = this.bindEnumOperator(operator, left, right, row);
    if (enumOperation) return enumOperation;
    const leftUnderlying = nullableUnderlying(left.type);
    const rightUnderlying = nullableUnderlying(right.type);
    const isLifted =
      leftUnderlying !== undefined ||
      rightUnderlying !== undefined ||
      left.type.kind === 'null' ||
      right.type.kind === 'null';
    // A `null` operand takes the other operand's type, as a lifted operator's null.
    const leftType = leftUnderlying ?? (left.type.kind === 'null' ? (rightUnderlying ?? right.type) : left.type);
    const rightType = rightUnderlying ?? (right.type.kind === 'null' ? (leftUnderlying ?? left.type) : right.type);
    if (
      (BITWISE.has(operator) || EQUALITY.has(operator)) &&
      specialOf(leftType) === 'bool' &&
      specialOf(rightType) === 'bool'
    ) {
      return this.finishBinary(operator, left, right, 'bool', this.specialType('bool'), isLifted, row);
    }
    // A non-negative int constant converts to uint or ulong, so `u - 1` takes the unsigned operator; a shift's count
    // stays an int.
    const kind = SHIFTS.has(operator)
      ? this.shiftKind(leftType, rightType)
      : this.promotedKind(asUnsigned(left, leftType, rightType), asUnsigned(right, rightType, leftType));
    if (kind === 'ambiguous') {
      this.error(
        row,
        'CS0034',
        `型 '${displayType(left.type)}' および '${displayType(right.type)}' のオペランドの演算子 '${operator}' があいまいです`
      );
      return {
        kind: 'binary',
        operator,
        left,
        right,
        operandKind: 'int',
        isLifted: false,
        type: ERROR_TYPE,
        row,
      };
    }
    if (
      kind &&
      (ARITHMETIC.has(operator) ||
        SHIFTS.has(operator) ||
        EQUALITY.has(operator) ||
        RELATIONAL.has(operator) ||
        (BITWISE.has(operator) && !['float', 'double', 'decimal'].includes(kind)))
    ) {
      const operandType = this.specialType(kind);
      const rightTarget = SHIFTS.has(operator) ? this.intType : operandType;
      return this.finishBinary(operator, left, right, kind, operandType, isLifted, row, rightTarget);
    }
    this.reportBinary(shownOperator, left, right, row);
    return {
      kind: 'binary',
      operator,
      left,
      right,
      operandKind: 'int',
      isLifted: false,
      type: ERROR_TYPE,
      row,
    };
  }

  /** What a binding gives when it reports nothing, discarding what it reports otherwise. */
  private withoutErrors(bind: () => BoundExpression): BoundExpression | undefined {
    const count = this.diagnostics.length;
    return this.quietly(() => {
      const result = bind();
      return this.diagnostics.length === count && result.type.kind !== 'error' ? result : undefined;
    });
  }

  /** An operand of a concatenation, converted to string when its own implicit conversion gives one. */
  private asStringOperand(operand: BoundExpression, row: number): BoundExpression {
    const target = this.implicitTargetsOf(operand.type).find((type) => this.isString(type));
    return target ? this.convert(operand, target, row) : operand;
  }

  /**
   * A predefined operator that applies only once an operand of a program's type converts by one of its own implicit
   * conversions to a library type, lifted for a nullable one (C# spec §12.4.5): of the operators that bind, the one
   * whose parameter types are each no worse a conversion target for its operand, and one better, than every other's.
   */
  private throughImplicitConversions(
    operands: BoundExpression[],
    row: number,
    bind: (operands: BoundExpression[]) => BoundExpression
  ): BoundExpression | undefined {
    // Each operand of a program's type takes one of its conversions; the others go as they are.
    const options = operands.map((operand) => {
      const targets = this.implicitTargetsOf(operand.type);
      return targets.length > 0 ? targets.map((target) => this.convert(operand, target, row)) : [operand];
    });
    if (options.every((choices, index) => choices[0] === operands[index])) return undefined;
    const bound: { expression: BoundExpression; types: Type[]; choice: BoundExpression[] }[] = [];
    for (const choice of combinations(options)) {
      const expression = this.withoutErrors(() => bind(choice));
      if (!expression) continue;
      const types = this.parameterTypesOf(expression, choice);
      // Two conversions reaching the same operator are one candidate, through the most specific user-defined
      // conversion to its parameter type (C# spec §10.5.5): the one to that type itself, or else to the most
      // encompassing target.
      const same = bound.findIndex((other) => other.types.every((type, index) => sameType(type, types[index])));
      if (same === -1) bound.push({ expression, types, choice });
      else if (
        choice.every((operand, index) => sameType(operand.type, types[index])) ||
        (!bound[same].choice.every((operand, index) => sameType(operand.type, types[index])) &&
          choice.every(
            (operand, index) => this.conversions.implicit(bound[same].choice[index].type, operand.type) !== undefined
          ))
      )
        bound[same] = { expression, types, choice };
    }
    const originals = operands.map((operand) => operand.type);
    const best = bound.find((candidate) =>
      bound.every((other) => other === candidate || this.isBetterOperator(candidate.types, other.types, originals))
    );
    return best?.expression;
  }

  /**
   * The parameter types of the operator a binding chose, as candidates are ranked by them: a concatenation's are the
   * predefined operator's, `string` for a string operand and `object` for another.
   */
  private parameterTypesOf(bound: BoundExpression, operands: BoundExpression[]): Type[] {
    if (bound.kind === 'binary') return [bound.left.type, bound.right.type];
    if (bound.kind === 'unary') return [bound.operand.type];
    if (bound.kind === 'concat')
      return operands.map((operand) => (this.isString(operand.type) ? this.stringType : this.objectType));
    return operands.map((operand) => operand.type);
  }

  /** Whether one operator's parameter types are better than another's for operands of the given types. */
  private isBetterOperator(types: Type[], others: Type[], operandTypes: Type[]): boolean {
    let isBetter = false;
    for (const [index, type] of types.entries()) {
      const comparison = this.compareConversionTargets(operandTypes[index], type, others[index]);
      if (comparison < 0) return false;
      if (comparison > 0) isBetter = true;
    }
    return isBetter;
  }

  /** 1 when `a` is the better conversion target for a value of type `from`, -1 when `b` is, 0 when neither is. */
  private compareConversionTargets(from: Type, a: Type, b: Type): number {
    if (sameType(a, b)) return 0;
    if (sameType(from, a)) return 1;
    if (sameType(from, b)) return -1;
    const aToB = this.conversions.implicit(a, b) !== undefined;
    const bToA = this.conversions.implicit(b, a) !== undefined;
    if (aToB !== bToA) return aToB ? 1 : -1;
    // Of a signed and an unsigned integral type that neither converts to, the signed one is better (C# spec §12.6.4.7).
    if (isSigned(a) && isUnsigned(b)) return 1;
    if (isUnsigned(a) && isSigned(b)) return -1;
    return 0;
  }

  /**
   * The library types that a program's type converts to by its own implicit conversion operators, and a nullable one
   * to their nullable forms, as a lifted conversion takes it.
   */
  private implicitTargetsOf(type: Type): Type[] {
    const underlying = nullableUnderlying(type);
    if (underlying) {
      return this.implicitTargetsOf(underlying).map((target) =>
        isValueTypeOf(target) && !nullableUnderlying(target) ? this.nullableOf(target) : target
      );
    }
    if (type.kind !== 'named' || type.symbol.isLibrary) return [];
    const targets: Type[] = [];
    for (let current: NamedType | undefined = type; current && !current.symbol.isLibrary; current = baseTypeOf(current))
      targets.push(...ownImplicitTargets(current));
    return targets;
  }

  /** Reports a conditional whose branches have no common type and that no target type gives one either. */
  protected abstract reportConditionalWithoutType(node: Expression): void;

  protected reportBinary(operator: string, left: BoundExpression, right: BoundExpression, row: number): void {
    // An operand that is a conditional without a common type has no type for an operator to take, as Roslyn reports.
    const conditional = [left, right].find(
      (operand) => operand.kind === 'unbound' && operand.node.kind === 'conditional'
    );
    if (conditional?.kind === 'unbound') {
      this.reportConditionalWithoutType(conditional.node);
      return;
    }
    this.error(
      row,
      'CS0019',
      `演算子 '${operator}' を '${operandDisplay(left)}' と '${operandDisplay(right)}' 型のオペランドに適用することはできません`
    );
  }

  /** Converts the operands, computes the result type, and folds constants. */
  // code-gauge-allow functionParameterCount -- The values that the operation needs, which share no object.
  private finishBinary(
    operator: string,
    left: BoundExpression,
    right: BoundExpression,
    kind: OperandKind | SpecialType,
    operandType: Type,
    isLifted: boolean,
    row: number,
    rightTarget: Type = operandType
  ): BoundExpression {
    const leftTarget = isLifted ? this.nullableOf(operandType) : operandType;
    const convertedLeft = this.convert(left, leftTarget, row);
    const convertedRight = this.convert(right, isLifted ? this.nullableOf(rightTarget) : rightTarget, row);
    const isComparison = EQUALITY.has(operator) || RELATIONAL.has(operator);
    const resultType = isComparison ? this.boolType : isLifted ? this.nullableOf(operandType) : operandType;
    const node: BoundExpression = {
      kind: 'binary',
      operator,
      left: convertedLeft,
      right: convertedRight,
      operandKind: kind as OperandKind,
      isLifted,
      type: resultType,
      row,
    };
    return this.foldBinary(node);
  }

  /** Computes an operation on constants, reporting what overflows or divides by zero, as constant expressions are checked. */
  protected foldBinary(node: Extract<BoundExpression, { kind: 'binary' }>): BoundExpression {
    const { left, right, operator, operandKind, row } = node;
    if (
      left.kind !== 'constant' ||
      right.kind !== 'constant' ||
      node.isLifted ||
      left.value === undefined ||
      right.value === undefined
    )
      return node;
    try {
      if (operandKind === 'bool')
        return this.constant(booleanOperation(operator, left.value as boolean, right.value as boolean), node.type, row);
      if (operandKind === 'enum') return this.foldEnum(node, left.value as NumericValue, right.value as NumericValue);
      if (operandKind === 'string' || operandKind === 'object' || operandKind === 'delegate') {
        if (operandKind === 'string' && EQUALITY.has(operator))
          return this.constant((left.value === right.value) === (operator === '=='), node.type, row);
        return node;
      }
      return this.foldNumeric(node, left.value as NumericValue, right.value as NumericValue);
    } catch (error) {
      if (!(error instanceof PendingException)) throw error;
      this.error(row, 'CS0220', 'この操作はチェック モードでコンパイルしたときにオーバーフローします');
      return node;
    }
  }

  /** The enum whose member initializer is being bound, where its members stand for underlying values (C# spec §19.4). */
  protected enumMemberOwner: TypeSymbol | undefined;

  /** An operation on enum constants, which C# folds as one on their underlying values, as `Read | Write`. */
  private foldEnum(
    node: Extract<BoundExpression, { kind: 'binary' }>,
    left: NumericValue,
    right: NumericValue
  ): BoundExpression {
    const enumType = [node.left.type, node.right.type].find(isEnum) as NamedType | undefined;
    const underlying = enumType ? specialOf(enumType.symbol.enumUnderlying as Type) : undefined;
    if (!underlying) return node;
    const kind = ['long', 'ulong', 'uint'].includes(underlying) ? (underlying as OperandKind) : 'int';
    if (EQUALITY.has(node.operator) || RELATIONAL.has(node.operator))
      return this.constant(compareNumeric(node.operator, kind, left, right), node.type, node.row);
    const value = arithmetic(node.operator, kind, left, right, this.checkedContext !== false);
    // A constant the enum cannot hold is an error outside an unchecked context, as a constant conversion's is; in the
    // enum's own member initializers, whose members are of the underlying type, the conversion to that type fails.
    if (this.checkedContext !== false && !this.constantFits(value, kind, underlying) && enumType) {
      if (this.enumMemberOwner === enumType.symbol)
        this.error(
          node.row,
          'CS0031',
          `定数値 '${String(value)}' を '${displayType(enumType.symbol.enumUnderlying as Type)}' に変換できません`
        );
      else
        this.error(
          node.row,
          'CS0221',
          `定数値 '${String(value)}' は '${displayType(node.type)}' に変換できません (unchecked 構文を使ってオーバーライドしてください)`
        );
    }
    return this.constant(convertNumeric(value, kind, underlying), node.type, node.row);
  }

  private foldNumeric(
    node: Extract<BoundExpression, { kind: 'binary' }>,
    left: NumericValue,
    right: NumericValue
  ): BoundExpression {
    const { operator, operandKind, row } = node;
    if (EQUALITY.has(operator) || RELATIONAL.has(operator))
      return this.constant(compareNumeric(operator, operandKind, left, right), node.type, row);
    const isIntegralKind = !['float', 'double', 'decimal'].includes(operandKind);
    if ((operator === '/' || operator === '%') && isIntegralKind && (right === 0 || right === 0n)) {
      this.error(row, 'CS0020', '定数 0 による除算です');
      return node;
    }
    if (operandKind === 'decimal' && (operator === '/' || operator === '%') && (right as CsDecimal).isZero()) {
      this.error(row, 'CS0020', '定数 0 による除算です');
      return node;
    }
    return this.constant(arithmetic(operator, operandKind, left, right, this.checkedContext !== false), node.type, row);
  }

  /** The operand kind that binary numeric promotion chooses for two numeric types, if any. */
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  promotedKind(left: Type, right: Type): SpecialType | 'ambiguous' | undefined {
    const a = specialOf(left);
    const b = specialOf(right);
    if (!a || !b || !isNumeric(left) || !isNumeric(right)) return undefined;
    if (a === 'decimal' || b === 'decimal')
      return a === 'float' || a === 'double' || b === 'float' || b === 'double' ? undefined : 'decimal';
    if (a === 'double' || b === 'double') return 'double';
    if (a === 'float' || b === 'float') return 'float';
    if (a === 'ulong' || b === 'ulong') return signed(a) || signed(b) ? 'ambiguous' : 'ulong';
    if (a === 'long' || b === 'long') return 'long';
    if ((a === 'uint' && signed(b)) || (b === 'uint' && signed(a))) return 'long';
    if (a === 'uint' || b === 'uint') return 'uint';
    return 'int';
  }

  private shiftKind(left: Type, right: Type): SpecialType | undefined {
    const a = specialOf(left);
    if (!a || !isIntegral(left) || !isIntegral(right)) return undefined;
    if (specialOf(right) === 'uint' || specialOf(right) === 'long' || specialOf(right) === 'ulong') return undefined;
    return PROMOTED.has(a) ? a : 'int';
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private bindEquality(
    operator: string,
    left: BoundExpression,
    right: BoundExpression,
    row: number
  ): BoundExpression | undefined {
    const leftType = left.type;
    const rightType = right.type;
    if (isNull(leftType) && isNull(rightType)) return this.constant(operator === '==', this.boolType, row);
    // `x == null` on a nullable value type tests HasValue, and on a reference compares references.
    for (const [value, other] of [
      [left, right],
      [right, left],
    ] as const) {
      if (
        isNull(other.type) &&
        (nullableUnderlying(value.type) || this.isReference(value.type) || value.type.kind === 'typeParameter')
      ) {
        return {
          kind: 'binary',
          operator,
          left: value,
          right: this.constant(undefined, value.type, row),
          operandKind: 'object',
          isLifted: false,
          type: this.boolType,
          row,
        };
      }
    }
    if (this.isString(leftType) && this.isString(rightType)) {
      return this.foldBinary({
        kind: 'binary',
        operator,
        left,
        right,
        operandKind: 'string',
        isLifted: false,
        type: this.boolType,
        row,
      });
    }
    const leftReference = this.isReference(leftType) || isNull(leftType);
    const rightReference = this.isReference(rightType) || isNull(rightType);
    if (leftReference && rightReference) {
      if (
        !this.conversions.isReferenceConvertible(leftType, rightType) &&
        !this.conversions.isReferenceConvertible(rightType, leftType) &&
        !isNull(leftType) &&
        !isNull(rightType) &&
        !this.isInterfaceComparable(leftType, rightType)
      ) {
        return undefined;
      }
      const kind: OperandKind =
        leftType.kind === 'named' && leftType.symbol.kind === 'delegate' ? 'delegate' : 'object';
      return {
        kind: 'binary',
        operator,
        left,
        right,
        operandKind: kind,
        isLifted: false,
        type: this.boolType,
        row,
      };
    }
    return undefined;
  }

  private isInterfaceComparable(a: Type, b: Type): boolean {
    return (isInterface(a) && !isSealedClass(b)) || (isInterface(b) && !isSealedClass(a));
  }

  private bindDelegateOperator(
    operator: string,
    left: BoundExpression,
    right: BoundExpression,
    row: number
  ): BoundExpression | undefined {
    if (operator !== '+' && operator !== '-') return undefined;
    const delegateType = [left.type, right.type].find(
      (type) => type.kind === 'named' && type.symbol.kind === 'delegate'
    );
    if (!delegateType) return undefined;
    const convertedLeft = this.convert(left, delegateType, row);
    const convertedRight = this.convert(right, delegateType, row);
    return {
      kind: 'binary',
      operator,
      left: convertedLeft,
      right: convertedRight,
      operandKind: 'delegate',
      isLifted: false,
      type: delegateType,
      row,
    };
  }

  // code-gauge-allow functionCognitiveComplexity -- Each operator that enums define has its own operand types.
  private bindEnumOperator(
    operator: string,
    left: BoundExpression,
    right: BoundExpression,
    row: number
  ): BoundExpression | undefined {
    const leftType = nullableUnderlying(left.type) ?? left.type;
    const rightType = nullableUnderlying(right.type) ?? right.type;
    const isLifted = nullableUnderlying(left.type) !== undefined || nullableUnderlying(right.type) !== undefined;
    const leftEnum = isEnum(leftType);
    const rightEnum = isEnum(rightType);
    if (!leftEnum && !rightEnum) return undefined;
    const enumType = (leftEnum ? leftType : rightType) as NamedType;
    const underlying = enumType.symbol.enumUnderlying as NamedType;
    const lift = (type: Type): Type => (isLifted ? this.nullableOf(type) : type);
    const node = (leftOperandType: Type, rightOperandType: Type, resultType: Type): BoundExpression =>
      this.foldBinary({
        kind: 'binary',
        operator,
        left: this.convert(left, lift(leftOperandType), row),
        right: this.convert(right, lift(rightOperandType), row),
        operandKind: 'enum',
        isLifted,
        type: resultType,
        row,
      });
    const isCompatible = (): boolean =>
      sameType(leftType, rightType) ||
      (leftEnum && this.implicitConversionOf(right, enumType) !== undefined) ||
      (rightEnum && this.implicitConversionOf(left, enumType) !== undefined);
    if ((EQUALITY.has(operator) || RELATIONAL.has(operator)) && isCompatible())
      return node(enumType, enumType, this.boolType);
    if (BITWISE.has(operator) && isCompatible()) return node(enumType, enumType, lift(enumType));
    if (operator === '+' && leftEnum !== rightEnum) {
      if (!this.implicitConversionOf(leftEnum ? right : left, underlying)) return undefined;
      return leftEnum ? node(enumType, underlying, lift(enumType)) : node(underlying, enumType, lift(enumType));
    }
    if (operator !== '-') return undefined;
    if (leftEnum && rightEnum && sameType(leftType, rightType)) return node(enumType, enumType, lift(underlying));
    if (leftEnum && !rightEnum && this.implicitConversionOf(right, underlying))
      return node(enumType, underlying, lift(enumType));
    return undefined;
  }

  /** `+` of UTF-8 string literals, which C# allows of literals alone and joins at compile time, not of other spans. */
  private utf8Concatenation(
    operator: string,
    left: BoundExpression,
    right: BoundExpression,
    row: number
  ): BoundExpression | undefined {
    if (operator !== '+' || (left.kind !== 'utf8' && right.kind !== 'utf8') || !sameType(left.type, right.type))
      return undefined;
    if (left.kind === 'utf8' && right.kind === 'utf8')
      return { kind: 'utf8', bytes: [...left.bytes, ...right.bytes], type: left.type, row };
    this.error(
      row,
      'CS9047',
      `演算子 '+' は、UTF-8 バイト表現ではない型 '${displayType(left.type)}' および '${displayType(right.type)}' のオペランドには適用できません`
    );
    return { kind: 'default', type: ERROR_TYPE, row };
  }

  /** `+` with a string operand concatenates, calling `ToString()` on the other operand. */
  private concatenation(left: BoundExpression, right: BoundExpression, row: number): BoundExpression {
    const parts = [left, right].flatMap((part) => (part.kind === 'concat' ? part.parts : [part]));
    if (
      parts.every(
        (part) =>
          part.kind === 'constant' &&
          (typeof part.value === 'string' || part.value === undefined) &&
          this.isString(part.type)
      )
    ) {
      return this.constant(
        parts.map((part) => (part as { value: string | undefined }).value ?? '').join(''),
        this.stringType,
        row
      );
    }
    // A ref struct operand would have to be boxed to call its `ToString()`.
    if (isRefLikeType(left.type) || isRefLikeType(right.type)) this.reportBinary('+', left, right, row);
    for (const part of parts) {
      if (part.kind === 'unbound' || part.type.kind === 'void') {
        this.error(
          row,
          'CS0019',
          `演算子 '+' を '${displayType(left.type)}' と '${displayType(right.type)}' 型のオペランドに適用することはできません`
        );
      }
    }
    return { kind: 'concat', parts, type: this.stringType, row };
  }

  isString(type: Type): boolean {
    return specialOf(type) === 'string';
  }

  /**
   * Binds a user-defined operator of either operand's type, if one applies; a checked context prefers its checked form.
   * With `from`, only the operand types' own operators or only those extension blocks declare.
   */
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  protected userOperator(
    name: string | undefined,
    operands: BoundExpression[],
    row: number,
    tryChecked = true,
    from: 'own' | 'extension' | 'either' = 'either'
  ): BoundExpression | undefined {
    if (!name) return undefined;
    if (this.checkedContext && tryChecked) {
      const checkedForm = this.userOperator(checkedOperatorName(name), operands, row, false, from);
      if (checkedForm) return checkedForm;
    }
    const candidates: MethodCandidate[] = [];
    for (const operand of operands) {
      const type = nullableUnderlying(operand.type) ?? operand.type;
      if (type.kind === 'typeParameter') {
        for (const candidate of this.lookupOperators(type, name, from))
          if (!candidates.some((existing) => existing.method === candidate.method)) candidates.push(candidate);
        continue;
      }
      if (type.kind !== 'named' && type.kind !== 'array') continue;
      // A string's or a number's operators are the language's own, which only extension blocks add to.
      const isPredefined = isPredefinedOperand(type);
      if (isPredefined && from === 'own') continue;
      for (const candidate of this.lookupOperators(type, name, isPredefined ? 'extension' : from)) {
        if (!candidates.some((existing) => existing.method === candidate.method)) candidates.push(candidate);
      }
    }
    if (candidates.length === 0) return undefined;
    return this.bindOperatorCall(candidates, operands, row);
  }

  /** The type of a user-defined operator's parameter in the constructed type that declares it. */
  protected operatorParameterType(candidate: MethodCandidate, index: number): Type {
    return substitute(candidate.method.parameters[index].type, substitutionOf(candidate.owner));
  }

  protected isReferenceOrNull(type: Type): boolean {
    return isReferenceType(type) || type.kind === 'null' || type.kind === 'array';
  }

  /** The decimal value of a numeric constant, for folding. */
  protected decimalOf(value: number | bigint): CsDecimal {
    return CsDecimal.fromBigInt(BigInt(value));
  }
}

function signed(type: SpecialType): boolean {
  return ['sbyte', 'short', 'int', 'long'].includes(type);
}

function isNull(type: Type): boolean {
  return type.kind === 'null';
}

function isInterface(type: Type): boolean {
  return type.kind === 'named' && type.symbol.kind === 'interface';
}

function isSealedClass(type: Type): boolean {
  return type.kind === 'named' && type.symbol.isSealed;
}

function asUnsigned(operand: BoundExpression, type: Type, other: Type): Type {
  const target = specialOf(other);
  // A non-negative long constant converts implicitly to ulong only, never to uint (C# spec §10.2.11).
  const takes = target === 'ulong' || (target === 'uint' && specialOf(operand.type) !== 'long');
  return takes && isNonNegativeIntConstant(operand) ? other : type;
}

function isNonNegativeIntConstant(operand: BoundExpression): boolean {
  if (operand.kind !== 'constant' || !['int', 'long', 'short', 'sbyte'].includes(specialOf(operand.type) ?? ''))
    return false;
  const value = operand.value as number | bigint;
  return value >= 0;
}

/** Whether an operand may be compared as a pointer: a pointer, or null. */
function isPointerOperand(operand: BoundExpression): boolean {
  return isPointerType(operand.type) || operand.type.kind === 'null';
}

/** An operand's type as Roslyn names it: a `stackalloc` that no pointer local takes is a Span, which has no operators. */
function operandDisplay(operand: BoundExpression): string {
  return operand.kind === 'unbound' && operand.spanElement
    ? `Span<${displayType(operand.spanElement)}>`
    : displayType(operand.type);
}

/** Every choice of one value from each list, in order. */
function combinations<T>(lists: T[][]): T[][] {
  let chosen: T[][] = [[]];
  for (const list of lists) chosen = chosen.flatMap((prefix) => list.map((value) => [...prefix, value]));
  return chosen;
}

function isLibraryType(type: Type): boolean {
  return type.kind === 'named' && type.symbol.isLibrary;
}

function isValueTypeOf(type: Type): boolean {
  return type.kind === 'named' && type.symbol.isValueType;
}

/** The library types that a type's own implicit conversion operators convert it to. */
function ownImplicitTargets(type: NamedType): Type[] {
  const substitution = substitutionOf(type);
  return type.symbol.methods
    .filter((method) => method.name === 'op_Implicit')
    .filter((method) => sameType(substitute(method.parameters[0].type, substitution), type))
    .map((method) => substitute(method.returnType, substitution))
    .filter(isLibraryType);
}

function isSigned(type: Type): boolean {
  return ['sbyte', 'short', 'int', 'long'].includes(specialOf(type) ?? '');
}

function isUnsigned(type: Type): boolean {
  return ['byte', 'ushort', 'uint', 'ulong'].includes(specialOf(type) ?? '');
}

/** Whether a type is a string or a predefined numeric type, whose operators the language itself gives. */
function isPredefinedOperand(type: Type): boolean {
  return (
    type.kind === 'named' &&
    (type.symbol.special === 'string' ||
      (type.symbol.special !== undefined && type.symbol.special !== 'decimal' && isNumeric(type)))
  );
}
