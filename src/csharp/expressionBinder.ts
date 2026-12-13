import type { Designation, Expression, MemberInitializer, Pattern, Position, TypeNode } from './ast';
import { bindAwaitPattern } from './awaitPattern';
import type { TypeContext } from './binderBase';
import {
  type BoundDeconstruct,
  type BoundDeconstructTarget,
  type BoundExpression,
  type BoundLValue,
  type BoundMemberInit,
  type BoundPattern,
  isBaseReceiver,
} from './bound';
import type { ArgumentInfo, ResolvedCall } from './callBinder';
import { isEnum, isNumeric } from './conversions';
import type { BindContext, ConversionMode } from './convertBinder';
import { CsDecimal } from './decimal';
import { isDelegateType } from './declarations';
import { deconstructExtensions, missingDeconstruct } from './deconstructionErrors';
import { bindFormattable, type InterpolationParts } from './interpolatedConversions';
import { discardResult, LambdaBinder, typeIdentityKey } from './lambdaBinder';
import type { MethodCandidate } from './lookup';
import { type BindResult, IMPLICIT_INDEX_VARIABLE, isNonValue, type NonValue } from './memberBinder';
import { ASSIGNMENT_OPERATOR_NAMES, checkedOperatorName } from './natives';
import { bindTupleEqualityOperator, isNullableTuple } from './nullableTupleEquality';
import { variableOperands } from './operands';
import { paramsCollectionOf } from './paramsCollections';
import type { Space } from './patternSpace';
// code-gauge-allow-file fileNcss -- The expressionBinder module keeps one stage of the C# interpreter together.
import { PRIMITIVE_SIZES, sizeOf } from './pointers';
import { desugarQuery } from './queries';
import { type FunctionScope, LocalScope, ScopeWeakMap } from './scopes';
import {
  allInterfacesOf,
  arrayType,
  displayMethod,
  displayType,
  ERROR_TYPE,
  FieldSymbol,
  isDynamicType,
  isPointerType,
  isReferenceType,
  isRefLikeType,
  isSpecial,
  isValueType,
  isVoidPointer,
  LocalSymbol,
  MethodSymbol,
  type NamedType,
  namedType,
  NULL_TYPE,
  nullableUnderlying,
  outlives,
  type ParameterSymbol,
  pointeeOf,
  PropertySymbol,
  type SafeContext,
  sameType,
  specialOf,
  substitute,
  substitutionOf,
  type Type,
  TypeSymbol,
  VOID_TYPE,
} from './types';
import type { CsObject } from './values';
import { isFixedBufferAccess, isFixedVariable, isVariable, referentDepth } from './variables';

type Unbound = Extract<BoundExpression, { kind: 'unbound' }>;

/**
 * The elements that a tuple equality compares of one operand, with the hidden locals that evaluate it first; an element
 * that is a tuple literal without a natural type, as `(G(), null)`, is an operand of its own, evaluated with this one.
 */
export interface TupleEqualityOperand {
  elements: TupleEqualityElement[];
  locals: LocalSymbol[];
  sideEffects: BoundExpression[];
  /** The nested literal itself, which a comparison with an element that is no tuple converts to report the error. */
  literal?: BoundExpression;
}

export type TupleEqualityElement = BoundExpression | TupleEqualityOperand;

export function isTupleEqualityOperand(element: TupleEqualityElement): element is TupleEqualityOperand {
  return !('kind' in element);
}

/**
 * The types of a deconstruction's targets: a type, the targets of a nested tuple, or undefined for one that takes the
 * value's (`var x`, `_`).
 */
export type DeconstructTargets = (Type | DeconstructTargets | undefined)[];

/**
 * How a `ref x` operand is used: a ref local's initializer, a `return ref`, `r = ref x`, a ref field's declared
 * initializer, or a ref field that an object initializer sets.
 */
export type RefTargetUse = 'local' | 'return' | 'reassign' | 'fieldInitializer' | 'member';

/** Binds every kind of expression, and the target-typed ones once their targets are known. */
export abstract class ExpressionBinder extends LambdaBinder {
  /** Binds a pattern against an input type, declaring its variables in the context's scope. */
  abstract bindPattern(pattern: Pattern, inputType: Type, context: BindContext): BoundPattern;
  abstract bindRefTarget(
    operand: Expression,
    isReadonly: boolean,
    context: BindContext,
    use: RefTargetUse
  ): BoundLValue;
  abstract checkRefType(actual: Type, expected: Type, position: Position): void;
  abstract refScopeOf(target: BoundLValue, fn: FunctionScope): 'return' | 'local';
  abstract refContextOf(target: BoundLValue, fn: FunctionScope): SafeContext;
  abstract valueContextOf(value: BoundExpression, fn: FunctionScope): SafeContext;

  /** Binds a pattern on an input, whose variables of a ref struct type may refer to what the input refers to. */
  protected bindPatternOn(pattern: Pattern, input: BoundExpression, context: BindContext): BoundPattern {
    const firstLocal = context.fn.locals.length;
    const bound = this.bindPattern(pattern, input.type, context);
    if (input.kind !== 'unbound' && isRefLikeType(input.type)) {
      const inputContext = this.valueContextOf(input, context.fn);
      for (const local of context.fn.locals.slice(firstLocal))
        if (isRefLikeType(local.type)) local.valueContext = inputContext;
    }
    return bound;
  }
  abstract checkValueEscape(value: BoundExpression, required: SafeContext, context: BindContext): void;
  abstract checkReadonlyField(
    field: FieldSymbol,
    context: BindContext,
    position: Position,
    use: 'assign' | 'ref' | 'out' | 'compound' | 'initializer'
  ): void;

  /** Reports a switch arm whose pattern the earlier arms handle, then adds an unguarded arm's values to them. */
  protected abstract checkArmReachable(
    handled: Space,
    arm: { pattern: BoundPattern; guard: unknown },
    position: Position
  ): void;

  /** The anonymous types by shape, which share one type per list of member names and types. */
  private readonly anonymousTypes = new Map<string, TypeSymbol>();

  bindExpression(node: Expression, context: BindContext): BindResult {
    return this.withOperatorScope(
      context.fn.typeContext,
      () =>
        this.bindPrimaryExpression(node, context) ??
        this.bindCreationExpression(node, context) ??
        this.bindOperatorExpression(node, context) ??
        this.bindOtherExpression(node, context)
    );
  }

  /** `field` in a property's accessor, or in a lambda or local function there (C# 14): the property's backing field. */
  private bindFieldKeyword(node: Expression, context: BindContext): BoundExpression {
    let fn: FunctionScope | undefined = context.fn;
    while (fn && !fn.method.property) fn = fn.outer;
    const field = fn?.method.property?.keywordField;
    // An interface's instance property has no field to name, which its declaration already reports (CS0525).
    if (!field) return { kind: 'default', type: ERROR_TYPE, row: node.row };
    if (field.isStatic)
      return { kind: 'staticField', field, owner: field.owner.declaredType, type: field.type, row: node.row };
    return { kind: 'field', receiver: this.thisValue(context, node), field, type: field.type, row: node.row };
  }

  // code-gauge-allow functionNcss -- One case per kind of primary expression.
  private bindPrimaryExpression(node: Expression, context: BindContext): BindResult | undefined {
    const row = node.row;
    switch (node.kind) {
      case 'literal': {
        return this.bindLiteral(node);
      }
      case 'interpolated': {
        return this.bindInterpolated(node, context);
      }
      case 'name': {
        if (node.isFieldKeyword) return this.bindFieldKeyword(node, context);
        if (node.unboundArity !== undefined) {
          const unbound = this.bindUnboundGenericName(node, node.unboundArity, context);
          if (unbound) return unbound;
        }
        return this.namingMemberOf(node, () => this.bindSimpleName(node.name, node.typeArgs, node, context));
      }
      case 'aliasQualified': {
        return this.bindAliasQualified(node, context);
      }
      case 'checked': {
        return this.inCheckedContext(node.isChecked, () => this.bindExpression(node.operand, context));
      }
      case 'predefinedTypeName': {
        return {
          kind: 'typeRef',
          type: this.resolveType(
            { kind: 'predefinedType', name: node.name, row, column: node.column },
            context.fn.typeContext
          ),
          row,
        };
      }
      case 'this': {
        const value = this.thisValue(context, node);
        return value.kind === 'this' ? { ...value, isWritten: true } : value;
      }
      case 'base': {
        this.error(node, 'CS0175', "キーワード 'base' をこのコンテキストで使用することはできません");
        return { kind: 'default', type: ERROR_TYPE, row };
      }
      case 'memberAccess': {
        const access = this.bindMemberAccess(node, context);
        if (!node.isUnsafe && isFixedBufferAccess(access)) this.reportOutsideUnsafe(node);
        return access;
      }
      case 'conditionalAccess': {
        return this.bindConditionalAccess(node, context);
      }
      case 'conditionalReceiver': {
        const receiver = this.conditionalReceivers.at(-1);
        if (!receiver) throw new Error('A conditional receiver outside a conditional access');
        return receiver;
      }
      case 'invocation': {
        return this.bindInvocation(node, context);
      }
      case 'elementAccess': {
        return this.bindElementAccessExpression(node, context);
      }
      case 'tuple': {
        return this.bindTuple(node, context);
      }
      case 'declaration': {
        this.error(node, 'CS8185', '宣言はこのコンテキストでは許可されていません。');
        return { kind: 'default', type: ERROR_TYPE, row };
      }
      default: {
        return this.bindLessCommonPrimary(node, context);
      }
    }
  }

  /** `a[i]`: of a pointer, a `dynamic` value, an index from the end or a range, or an array or indexer. */
  private bindElementAccessExpression(
    node: Extract<Expression, { kind: 'elementAccess' }>,
    context: BindContext
  ): BindResult {
    const allowed = this.allowsMovableFixedBuffer;
    this.allowsMovableFixedBuffer = node.target.kind === 'memberAccess' || node.target.kind === 'name';
    const target = this.bindTypedValue(node.target, context);
    this.allowsMovableFixedBuffer = allowed;
    // `p[i]` is `*(p + i)`.
    if (isPointerType(target.type) && node.args.length === 1) {
      const index = this.bindValue(node.args[0].value, context);
      return this.dereference(this.bindBinary('+', target, index, node.row), node);
    }
    // Arguments bound once serve every check below: binding them again in each check, at each level of nested
    // subscripts, would grow exponentially with their depth.
    const bound = this.bindsArgumentsOnce(target, node, context)
      ? node.args.map((arg) => this.bindValue(arg.value, context))
      : undefined;
    const late = this.lateElementAccess(node, target, context, bound);
    if (late) return late;
    return (
      this.bindImplicitIndexOrRange(target, node, context, bound?.[0]) ??
      this.bindElementAccess(target, node.args, node, context, bound)
    );
  }

  /**
   * Whether an access binds its arguments whatever it turns out to be, so that they may bind before it is decided: on
   * an array of their number, a `dynamic` value or a type with indexers, with arguments by value, unnamed, and neither
   * `^e` nor a range, which bind as their own syntax.
   */
  private bindsArgumentsOnce(
    target: BoundExpression,
    node: Extract<Expression, { kind: 'elementAccess' }>,
    context: BindContext
  ): boolean {
    if (this.isLateBinding) return false;
    if (node.args.some((arg) => arg.name || arg.modifier || arg.value.kind === 'fromEnd' || arg.value.kind === 'range'))
      return false;
    if (target.type.kind === 'array') return target.type.rank === node.args.length;
    return isDynamicType(target.type) || this.lookupIndexers(target.type, context.fn.typeContext).length > 0;
  }

  /** The primary expressions beyond the ones learners write first: `await`, `typeof`, pointers, indices and ranges. */
  private bindLessCommonPrimary(node: Expression, context: BindContext): BindResult | undefined {
    const row = node.row;
    switch (node.kind) {
      case 'await': {
        return this.bindAwait(node, context);
      }
      case 'typeof': {
        return {
          kind: 'typeOf',
          target: this.typeofTarget(node.type, context),
          type: namedType(this.library.typeNamed('System.Type')),
          row,
        };
      }
      case 'sizeof': {
        return this.bindSizeof(node, context);
      }
      case 'addressOf': {
        return this.bindAddressOf(node, context, false);
      }
      case 'deref': {
        if (!node.isUnsafe) this.reportOutsideUnsafe(node);
        return this.dereference(this.bindValue(node.operand, context), node);
      }
      case 'stackalloc': {
        if (!node.isUnsafe) return this.unsupported(node, 'Span への `stackalloc`');
        return this.bindNestedStackalloc(node, context);
      }
      case 'makeRef':
      case 'refType':
      case 'refValue': {
        return this.bindTypedReference(node, context);
      }
      case 'refExpression': {
        // A ref local's initializer, a `return ref`, and `r = ref x` take `ref x` apart; elsewhere it is not run.
        return this.unsupported(node, 'この場所の `ref` 式');
      }
      case 'fromEnd':
      case 'range': {
        return this.bindIndexOrRange(node, context);
      }
      default: {
        return undefined;
      }
    }
  }

  /** `^n`, a `System.Index` from the end, or `a..b`, a `System.Range` whose omitted ends are the start and the end. */
  private bindIndexOrRange(
    node: Extract<Expression, { kind: 'fromEnd' | 'range' }>,
    context: BindContext
  ): BoundExpression {
    const row = node.row;
    if (node.kind === 'fromEnd') {
      const operand = this.bindAs(node.operand, this.intType, context);
      return this.libraryCreation('System.Index', [operand, this.constant(true, this.boolType, row)], node);
    }
    const index = namedType(this.library.typeNamed('System.Index'));
    const end = (written: Expression | undefined, fromEnd: boolean): BoundExpression =>
      written
        ? this.bindAs(written, index, context)
        : this.libraryCreation(
            'System.Index',
            [this.constant(0, this.intType, row), this.constant(fromEnd, this.boolType, row)],
            node
          );
    return this.libraryCreation('System.Range', [end(node.start, false), end(node.end, true)], node);
  }

  // code-gauge-allow functionNcss -- One case per kind of creation expression: `new`, target-typed forms, `default`, arrays, anonymous objects, and `with`.
  private bindCreationExpression(node: Expression, context: BindContext): BindResult | undefined {
    const row = node.row;
    switch (node.kind) {
      case 'new': {
        const type = this.resolveType(node.type, context.fn.typeContext);
        if (isDynamicType(type)) {
          this.error(node, 'CS8386', '無効なオブジェクト作成');
          return { kind: 'default', type: ERROR_TYPE, row };
        }
        if (
          node.type.kind === 'nullableType' &&
          type.kind === 'named' &&
          !nullableUnderlying(type) &&
          isReferenceType(type)
        ) {
          this.error(node, 'CS8628', 'オブジェクト作成では Null 許容参照型を使用できません。');
        }
        return this.bindCreation(type, node.args, node.initializer, node, context, node.type);
      }
      case 'implicitNew':
      case 'collection':
      case 'lambda': {
        if (node.kind === 'lambda' && this.checkedContext !== undefined)
          this.lambdaCheckedContexts.set(node, this.checkedContext);
        return { kind: 'unbound', node, context, type: ERROR_TYPE, row };
      }
      case 'default': {
        if (!node.type) return { kind: 'unbound', node, context, type: ERROR_TYPE, row };
        const type = this.resolveType(node.type, context.fn.typeContext);
        return this.defaultValue(type, row);
      }
      case 'newArray': {
        return this.bindNewArray(node, context);
      }
      case 'implicitNewArray': {
        return this.bindImplicitArray(node, context);
      }
      case 'arrayInitializer': {
        this.error(
          node,
          'CS0623',
          '配列初期化子は変数かフィールド初期化子の中でのみ使用できます。new 式を使用してください。'
        );
        return { kind: 'default', type: ERROR_TYPE, row };
      }
      case 'anonymousObject': {
        return this.bindAnonymousObject(node, context);
      }
      case 'with': {
        return this.bindWith(node, context);
      }
      default: {
        return undefined;
      }
    }
  }

  // code-gauge-allow functionNcss -- One case per kind of operator expression.
  private bindOperatorExpression(node: Expression, context: BindContext): BindResult | undefined {
    const row = node.row;
    switch (node.kind) {
      case 'unary': {
        const operand = this.bindValue(node.operand, context);
        if (node.operator === '-' && operand.kind === 'constant' && node.operand.kind === 'literal')
          return this.negatedLiteral(node, operand);
        return this.bindUnary(node.operator, operand, row);
      }
      case 'increment': {
        return this.bindIncrement(node, context);
      }
      case 'nullForgiving': {
        return this.bindExpression(node.operand, context);
      }
      case 'binary': {
        const chain = interpolatedChain(node);
        if (chain) return this.bindInterpolatedChain(chain, node, context);
        return this.bindBinaryExpression(node, context);
      }
      case 'assign': {
        return this.bindAssignment(node, context);
      }
      case 'conditional': {
        if (node.whenTrue.kind === 'refExpression' || node.whenFalse.kind === 'refExpression')
          return this.bindRefConditional(node, context);
        return (
          this.bindConditional(node, context, undefined) ?? { kind: 'unbound', node, context, type: ERROR_TYPE, row }
        );
      }
      case 'cast': {
        const type = this.resolveType(node.type, context.fn.typeContext);
        const operand = this.bindValue(node.operand, context);
        return this.convert(operand, type, node, 'explicit');
      }
      case 'as': {
        return this.bindAs2(node, context);
      }
      case 'is': {
        const operand = this.isOrAsOperand(node.operand, context);
        if (operand.kind === 'unbound' || operand.type.kind === 'void') {
          this.error(
            node,
            'CS0837',
            "'is' または 'as' 演算子の最初のオペランドとして、ラムダ式、匿名メソッド、またはメソッド グループを使用することはできません"
          );
          return { kind: 'default', type: this.boolType, row };
        }
        // `x is T` is the type-testing operator, which only warns (CS0184) when T can never match.
        const isTypeTest = node.pattern.kind === 'constantPattern' || node.pattern.kind === 'typePattern';
        const saved = this.isTypeTestOperator;
        const savedUnderIs = this.isUnderIsPattern;
        this.isTypeTestOperator = isTypeTest;
        this.isUnderIsPattern = true;
        try {
          const pattern = this.bindPatternOn(node.pattern, operand, context);
          return { kind: 'is', operand, pattern, type: this.boolType, row };
        } finally {
          this.isTypeTestOperator = saved;
          this.isUnderIsPattern = savedUnderIs;
        }
      }
      default: {
        return undefined;
      }
    }
  }

  private bindOtherExpression(node: Expression, context: BindContext): BindResult {
    const row = node.row;
    switch (node.kind) {
      case 'switch': {
        return (
          this.bindSwitchExpression(node, context, undefined) ?? {
            kind: 'unbound',
            node,
            context,
            type: ERROR_TYPE,
            row,
          }
        );
      }
      case 'throw': {
        if (!this.allowsThrowExpression) {
          this.error(node, 'CS8115', 'このコンテキストではスロー式は許可されていません。');
        }
        const value = this.bindThrowValue(node.value, context, node);
        return { kind: 'throw', value, type: NULL_TYPE, row };
      }
      case 'query': {
        return this.bindExpression(desugarQuery(node), context);
      }
      default: {
        throw new Error(`Unexpected expression ${node.kind}`);
      }
    }
  }

  protected bindThrowValue(node: Expression, context: BindContext, position: Position): BoundExpression {
    const value = this.bindValue(node, context);
    const exception = namedType(this.library.specials.get('exception') as TypeSymbol);
    if (
      value.type.kind !== 'null' &&
      value.type.kind !== 'error' &&
      !this.conversions.implicit(value.type, exception)
    ) {
      this.error(position, 'CS0029', `型 '${displayType(value.type)}' を 'System.Exception' に暗黙的に変換できません`);
    }
    return value;
  }

  /** Binds an operand where a `throw` expression may stand. */
  private bindAllowingThrow(node: Expression, context: BindContext): BoundExpression {
    const saved = this.allowsThrowExpression;
    this.allowsThrowExpression = true;
    try {
      return this.bindValue(node, context);
    } finally {
      this.allowsThrowExpression = saved;
    }
  }

  private bindLiteral(node: Extract<Expression, { kind: 'literal' }>): BoundExpression {
    const { value } = node;
    const row = node.row;
    switch (value.type) {
      case 'int': {
        return this.integerLiteral(value.value, value.suffix, node, false);
      }
      case 'real': {
        return this.realLiteral(value.text, value.suffix, node);
      }
      case 'char': {
        return this.constant(value.value, this.specialType('char'), row);
      }
      case 'string': {
        return this.constant(value.value, this.stringType, row);
      }
      case 'bool': {
        return this.constant(value.value, this.boolType, row);
      }
      case 'utf8': {
        return this.utf8Literal(value.value, row);
      }
      default: {
        return { kind: 'constant', value: undefined, type: NULL_TYPE, row };
      }
    }
  }

  /** A UTF-8 string literal, whose string must have no lone surrogate, which UTF-8 cannot encode. */
  utf8Literal(text: string, row: number): BoundExpression {
    const type = namedType(this.library.typeNamed('System.ReadOnlySpan', 1), [this.specialType('byte')]);
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.exec(text);
    if (lone) {
      const code = (lone[0].codePointAt(0) as number).toString(16).toUpperCase();
      this.error(
        row,
        'CS9026',
        `入力文字列を同等の UTF-8 バイト表現に変換できません。Unable to translate Unicode character \\\\u${code} at index ${lone.index} to specified code page.`
      );
    }
    return { kind: 'utf8', bytes: [...new TextEncoder().encode(text)], type, row };
  }

  /** The type of an integer literal: the first of its suffix's types that holds its value. */
  private integerLiteral(
    value: bigint,
    suffix: '' | 'u' | 'l' | 'ul',
    position: Position,
    isNegated: boolean
  ): BoundExpression {
    const candidates = {
      '': ['int', 'uint', 'long', 'ulong'],
      u: ['uint', 'ulong'],
      l: ['long', 'ulong'],
      ul: ['ulong'],
    }[suffix] as ('int' | 'uint' | 'long' | 'ulong')[];
    const ranges = {
      int: 2_147_483_647n,
      uint: 4_294_967_295n,
      long: 9_223_372_036_854_775_807n,
      ulong: 18_446_744_073_709_551_615n,
    };
    for (const candidate of candidates) {
      const limit = ranges[candidate] + (isNegated && (candidate === 'int' || candidate === 'long') ? 1n : 0n);
      if (value <= limit) {
        const special = candidate;
        const literal = special === 'long' || special === 'ulong' ? value : Number(value);
        return this.constant(literal, this.specialType(special), position.row);
      }
    }
    this.error(position, 'CS1021', '整数定数が大きすぎます');
    return this.constant(0, this.intType, position.row);
  }

  private realLiteral(text: string, suffix: '' | 'f' | 'd' | 'm', position: Position): BoundExpression {
    if (suffix === 'm') {
      const value = CsDecimal.parse(text);
      if (!value) {
        this.error(position, 'CS0594', "浮動小数点定数が型 'decimal' の範囲外です");
        return this.constant(CsDecimal.ZERO, this.specialType('decimal'), position.row);
      }
      return this.constant(value, this.specialType('decimal'), position.row);
    }
    const number = suffix === 'f' ? Math.fround(Number(text)) : Number(text);
    if (!Number.isFinite(number)) {
      const type = suffix === 'f' ? 'float' : 'double';
      this.error(position, 'CS0594', `浮動小数点定数が型 '${type}' の範囲外です`);
      return this.constant(0, this.specialType(type), position.row);
    }
    if (suffix === 'f') return this.constant(number, this.specialType('float'), position.row);
    const literal = this.constant(number, this.specialType('double'), position.row) as BoundExpression & {
      isLiteral?: boolean;
    };
    literal.isLiteral = true;
    return literal;
  }

  /** `-2147483648` is an int, since the literal's value is negated before it is typed. */
  private negatedLiteral(
    node: Extract<Expression, { kind: 'unary' }>,
    operand: Extract<BoundExpression, { kind: 'constant' }>
  ): BoundExpression {
    const literal = (node.operand as Extract<Expression, { kind: 'literal' }>).value;
    if (
      literal.type === 'int' &&
      literal.suffix === '' &&
      (literal.value === 2_147_483_648n || literal.value === 9_223_372_036_854_775_808n)
    ) {
      const typed = this.integerLiteral(literal.value, '', node, true) as Extract<
        BoundExpression,
        { kind: 'constant' }
      >;
      const value = typeof typed.value === 'bigint' ? -typed.value : -(typed.value as number);
      return this.constant(value, typed.type, node.row);
    }
    const result = this.bindUnary('-', operand, node.row);
    if (result.kind === 'constant' && (operand as { isLiteral?: boolean }).isLiteral)
      (result as { isLiteral?: boolean }).isLiteral = true;
    return result;
  }

  /**
   * A `+` chain of interpolated strings, which C# takes as one interpolated string (C# 10) of the concatenation's text,
   * and which, unlike one, converts to no FormattableString or IFormattable.
   */
  private bindInterpolatedChain(
    chain: Extract<Expression, { kind: 'interpolated' }>[],
    node: Expression,
    context: BindContext
  ): BoundExpression {
    const parts = chain.flatMap(
      (part) => this.interpolations.get(this.bindInterpolated(part, context)) as InterpolationParts
    );
    return this.interpolatedValue(parts, node.row);
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private bindInterpolated(node: Extract<Expression, { kind: 'interpolated' }>, context: BindContext): BoundExpression {
    const parts: InterpolationParts = [];
    for (const part of node.parts) {
      if (part.text !== undefined) {
        parts.push(part.text);
        continue;
      }
      const hole = part.hole as NonNullable<typeof part.hole>;
      let value = this.bindValue(hole.expression, context);
      // A method group or a lambda with a natural type formats as its delegate, and a conditional without a common
      // type as the object that the hole takes.
      if (value.kind === 'unbound' && (this.naturalTypeOf(value) || value.node.kind === 'conditional'))
        value = this.convert(value, this.objectType, hole.expression);
      if (value.kind === 'unbound' || value.type.kind === 'void') {
        this.error(
          hole.expression,
          'CS0029',
          `型 '${value.type.kind === 'void' ? 'void' : 'ラムダ式'}' を 'object' に暗黙的に変換できません`
        );
      }
      // The handler formats a ref struct by its generic `AppendFormatted<T>`, which takes no ref struct, except a
      // `ReadOnlySpan<char>`, which it has its own overload for.
      if (isRefLikeType(value.type) && !this.isCharSpan(value.type))
        this.checkTypeArgumentKind(
          value.type,
          'T',
          'DefaultInterpolatedStringHandler.AppendFormatted<T>(T)',
          hole.expression.row
        );
      let alignment: number | undefined;
      if (hole.alignment) {
        const bound = this.bindAs(hole.alignment, this.intType, context);
        if (bound.kind !== 'constant') this.error(hole.alignment, 'CS0150', '定数値が必要です');
        else alignment = bound.value as number;
      }
      parts.push({ value, alignment, format: hole.format });
    }
    const bound = this.interpolatedValue(parts, node.row);
    this.interpolations.set(bound, parts);
    return bound;
  }

  /** An interpolated string, a constant when each hole is a constant string without alignment or format (C# 10). */
  private interpolatedValue(parts: InterpolationParts, row: number): BoundExpression {
    const texts = parts.map((part) =>
      typeof part === 'string'
        ? part
        : part.alignment === undefined &&
            part.format === undefined &&
            part.value.kind === 'constant' &&
            isSpecial(part.value.type, 'string')
          ? ((part.value.value as string | undefined) ?? '')
          : undefined
    );
    return texts.every((text) => text !== undefined)
      ? this.constant(texts.join(''), this.stringType, row)
      : { kind: 'interpolated', parts, type: this.stringType, row };
  }

  protected bindInterpolationConversion(parts: InterpolationParts, target: NamedType, row: number): BoundExpression {
    return bindFormattable(this, parts, target, row);
  }

  private isCharSpan(type: Type): boolean {
    return (
      type.kind === 'named' &&
      type.symbol.isLibrary &&
      type.symbol.fullName === 'System.ReadOnlySpan`1' &&
      isSpecial(type.args[0], 'char')
    );
  }

  private readonly conditionalReceivers: BoundExpression[] = [];

  /** Binds `a?.b`, which evaluates `b` on `a` only when `a` is not null, with a nullable type for value results. */
  private bindConditionalAccess(
    node: Extract<Expression, { kind: 'conditionalAccess' }>,
    context: BindContext
  ): BoundExpression {
    const receiver = this.bindTypedValue(node.target, context);
    if (receiver.type.kind === 'error') return { kind: 'default', type: ERROR_TYPE, row: node.row };
    const underlying = nullableUnderlying(receiver.type);
    if (!underlying && isValueType(receiver.type)) {
      this.error(node, 'CS0023', `演算子 '?' は '${displayType(receiver.type)}' 型のオペランドに適用できません`);
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    const temporary = new LocalSymbol('\0receiver', underlying ?? receiver.type, node.row, node.column);
    temporary.isHidden = true;
    context.fn.addLocal(temporary);
    this.conditionalReceivers.push({ kind: 'local', local: temporary, type: temporary.type, row: node.row });
    let access: BoundExpression;
    try {
      access = this.bindValue(node.access, context);
    } finally {
      this.conditionalReceivers.pop();
    }
    const wrapsNullable = isValueType(access.type) && !nullableUnderlying(access.type) && access.type.kind !== 'void';
    const type = wrapsNullable ? this.nullableOf(access.type) : access.type;
    return { kind: 'conditionalAccess', receiver, access, temporary, wrapsNullable, type, row: node.row };
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private bindBinaryExpression(node: Extract<Expression, { kind: 'binary' }>, context: BindContext): BoundExpression {
    const { operator } = node;
    const row = node.operatorRow;
    if (operator === '&&' || operator === '||') return this.bindLogical(node, operator, context);
    if (operator === '??') return this.bindCoalesce(node, context);
    let left = this.bindValue(node.left, context);
    let right = this.bindValue(node.right, context);
    // `string + object` takes a conditional without a common type opposite a string as its object operand.
    if (operator === '+') {
      if (isTypelessConditional(left) && isStringValue(right)) left = this.convert(left, this.objectType, node.left);
      if (isTypelessConditional(right) && isStringValue(left)) right = this.convert(right, this.objectType, node.right);
    }
    // `d + lambda` and `d - Method` combine delegates, converting the untyped operand to the other's delegate type.
    const other = left.kind === 'unbound' ? right : left;
    const combinesDelegates =
      (operator === '+' || operator === '-') &&
      other.kind !== 'unbound' &&
      other.type.kind === 'named' &&
      other.type.symbol.kind === 'delegate';
    if ((operator === '==' || operator === '!=') && this.isTupleOperand(left) && this.isTupleOperand(right)) {
      return bindTupleEqualityOperator(this, operator, left, right, node.row, context);
    }
    for (const [operand, syntax] of [
      [left, node.left],
      [right, node.right],
    ] as const) {
      if (operand.kind === 'unbound' && !combinesDelegates && !(syntax.kind === 'default' && !syntax.type)) {
        this.reportBinary(operator, left, right, row);
        return { kind: 'default', type: ERROR_TYPE, row: node.row };
      }
    }
    if (left.kind === 'unbound' || right.kind === 'unbound') {
      const typed = left.kind === 'unbound' ? right : left;
      const converted = (operand: BoundExpression): BoundExpression =>
        operand.kind === 'unbound' ? this.convert(operand, typed.type, row) : operand;
      return this.bindBinary(operator, converted(left), converted(right), row);
    }
    const result = this.bindBinary(operator, left, right, row);
    return { ...result, row: node.row } as BoundExpression;
  }

  private bindLogical(
    node: Extract<Expression, { kind: 'binary' }>,
    operator: '&&' | '||',
    context: BindContext
  ): BoundExpression {
    const row = node.operatorRow;
    const leftValue = this.bindValue(node.left, context);
    const rightValue = this.bindValue(node.right, context);
    // Roslyn resolves `&&` as an operator on bool, so operands that are no bool fail as its operands.
    const isBool = (operand: BoundExpression): boolean =>
      operand.kind === 'unbound' ||
      operand.type.kind === 'error' ||
      this.implicitConversionOf(operand, this.boolType) !== undefined;
    // A user-defined `&` or `|` of an operand's type comes before the predefined operator that a conversion to bool
    // would reach, as overload resolution takes user-defined candidates first.
    if (isUserTyped(leftValue) || isUserTyped(rightValue) || !isBool(leftValue) || !isBool(rightValue)) {
      const userDefined = this.bindUserLogical(operator, leftValue, rightValue, node.row);
      if (userDefined) return userDefined;
    }
    if (!isBool(leftValue) || !isBool(rightValue)) {
      this.reportBinary(operator, leftValue, rightValue, row);
      return { kind: 'default', type: this.boolType, row: node.row };
    }
    const left = this.convert(leftValue, this.boolType, node.left);
    const right = this.convert(rightValue, this.boolType, node.right);
    if (left.kind === 'constant' && right.kind === 'constant') {
      return this.constant(
        operator === '&&'
          ? (left.value as boolean) && (right.value as boolean)
          : (left.value as boolean) || (right.value as boolean),
        this.boolType,
        node.row
      );
    }
    return { kind: 'logical', operator, left, right, type: this.boolType, row: node.row };
  }

  /**
   * Binds `x && y` or `x || y` on a type with user-defined `&` or `|` and `true` and `false` (C# spec §12.14.3), which
   * evaluates as `T.false(x) ? x : T.&(x, y)` or `T.true(x) ? x : T.|(x, y)`.
   */
  private bindUserLogical(
    operator: '&&' | '||',
    leftValue: BoundExpression,
    rightValue: BoundExpression,
    row: number
  ): BoundExpression | undefined {
    if (leftValue.kind === 'unbound' || rightValue.kind === 'unbound') return undefined;
    const combine = this.userOperator(
      operator === '&&' ? 'op_BitwiseAnd' : 'op_BitwiseOr',
      [leftValue, rightValue],
      row
    );
    if (combine?.kind !== 'call') return undefined;
    const type = combine.type;
    // The operator must return the type of its parameters, which its result is tested and combined as (CS0217).
    const { method } = combine;
    if (method.parameters.some((parameter) => !sameType(parameter.type, method.returnType))) {
      this.error(
        row,
        'CS0217',
        `short circuit 演算子として適用するためには、ユーザー定義の論理演算子 ('${displayMethod(method)}') が同じ戻り値の型とパラメーター型を持つ必要があります`
      );
      return { kind: 'default', type: ERROR_TYPE, row };
    }
    const operand: BoundExpression = { kind: 'compoundOperand', type, row };
    const test = this.userOperator(operator === '&&' ? 'op_False' : 'op_True', [operand], row);
    if (test?.kind !== 'call') {
      this.error(
        row,
        'CS0218',
        `'${displayMethod(method)}' が short circuit 演算子として適用されるためには、宣言する型 '${displayType(method.owner.declaredType)}' で true 演算子と false 演算子を定義する必要があります`
      );
      return { kind: 'default', type: ERROR_TYPE, row };
    }
    return {
      kind: 'userLogical',
      left: this.convert(leftValue, type, row),
      test,
      combine: { ...combine, args: [operand, combine.args[1]] },
      type,
      row,
    };
  }

  private isTuple(type: Type): type is NamedType {
    return type.kind === 'named' && type.symbol.special === 'valueTuple';
  }

  /** Whether the pattern being bound is the type of an `x is T` operator. */
  protected isTypeTestOperator = false;

  /** Whether the pattern being bound is an `is` expression's rather than a switch's. */
  protected isUnderIsPattern = false;

  /**
   * Binds `==` or `!=` of two tuples, which compares their elements in order after evaluating both tuples, stopping at
   * the first element that decides the result (C# spec §12.12.11).
   */

  bindTupleEquality(
    operator: '==' | '!=',
    left: TupleEqualityElement,
    right: TupleEqualityElement,
    row: number,
    context: BindContext
  ): BoundExpression {
    return this.compareTupleOperands(
      operator,
      this.tupleEqualityOperand(left, row, context),
      this.tupleEqualityOperand(right, row, context),
      row,
      context
    );
  }

  /** Compares the elements of two tuple equality operands, after evaluating what each operand still has to. */
  compareTupleOperands(
    operator: '==' | '!=',
    leftOperand: TupleEqualityOperand,
    rightOperand: TupleEqualityOperand,
    row: number,
    context: BindContext
  ): BoundExpression {
    if (leftOperand.elements.length !== rightOperand.elements.length) {
      this.error(
        row,
        'CS8384',
        `演算子 == または != のオペランドとして使用するタプルの型は、カーディナリティが一致している必要があります。しかし、この演算子は、左辺のタプルの型のカーディナリティが ${leftOperand.elements.length} で、右辺が ${rightOperand.elements.length} です。`
      );
      return { kind: 'default', type: ERROR_TYPE, row };
    }
    const comparisons = leftOperand.elements.map((element, index) =>
      this.compareTupleElements(operator, element, rightOperand.elements[index], row, context)
    );
    let value = comparisons[0];
    for (const comparison of comparisons.slice(1)) {
      value = {
        kind: 'logical',
        operator: operator === '==' ? '&&' : '||',
        left: value,
        right: comparison,
        type: this.boolType,
        row,
      };
    }
    return {
      kind: 'sequence',
      // The operands' hidden locals leave scope with the comparison, so they hold nothing the program has let go.
      locals: [...leftOperand.locals, ...rightOperand.locals],
      sideEffects: [...leftOperand.sideEffects, ...rightOperand.sideEffects],
      value,
      type: this.boolType,
      row,
    };
  }

  /**
   * The typeless elements of a tuple equality, as `c ? null : default`, which run in their place in the source: the
   * assignment of each to its hidden local, whose type the other operand's element gives it (typeDeferredElement).
   */
  private readonly deferredElements = new ScopeWeakMap<
    BoundExpression,
    { local: LocalSymbol; temporary: BoundExpression; assignment: BoundExpression }
  >();

  /** A typeless element that may have effects, evaluated in order into a hidden local whose type comes later. */
  private deferredElement(
    value: BoundExpression,
    row: number,
    context: BindContext,
    locals: LocalSymbol[],
    sideEffects: BoundExpression[]
  ): BoundExpression {
    const local = new LocalSymbol('\0tuple', ERROR_TYPE, row, 0);
    local.isHidden = true;
    context.fn.addLocal(local);
    locals.push(local);
    const temporary: BoundExpression = { kind: 'local', local, type: ERROR_TYPE, row };
    const assignment: BoundExpression = {
      kind: 'assign',
      target: temporary as BoundLValue,
      value,
      type: ERROR_TYPE,
      row,
    };
    sideEffects.push(assignment);
    this.deferredElements.set(value, { local, temporary, assignment });
    return value;
  }

  /**
   * A typeless element converted to the other element's type, or to its nullable when only that takes it (as `b ? null
   * : 2` against an `int`, which compares lifted), read from its hidden local when it was deferred.
   */
  private typeDeferredElement(element: BoundExpression, type: Type, row: number): BoundExpression {
    const lifted =
      this.isNonNullableValueType(type) &&
      !this.implicitConversionOf(element, type) &&
      this.implicitConversionOf(element, this.nullableOf(type)) !== undefined;
    const converted = this.convert(element, lifted ? this.nullableOf(type) : type, row);
    const deferred = this.deferredElements.get(element);
    if (!deferred) return converted;
    const { local, temporary, assignment } = deferred;
    local.type = converted.type;
    Object.assign(temporary, { type: converted.type });
    Object.assign(assignment, { value: converted, type: converted.type });
    return temporary;
  }

  /** Compares one pair of elements of two tuple equality operands. */
  private compareTupleElements(
    operator: '==' | '!=',
    element: TupleEqualityElement,
    other: TupleEqualityElement,
    row: number,
    context: BindContext
  ): BoundExpression {
    // A nested tuple compares as one at the top does, lifted when it is nullable.
    if (this.isTupleOperand(element) && this.isTupleOperand(other))
      return bindTupleEqualityOperator(this, operator, element, other, row, context);
    const a = isTupleEqualityOperand(element) ? (element.literal as BoundExpression) : element;
    const b = isTupleEqualityOperand(other) ? (other.literal as BoundExpression) : other;
    // An element without a type, as `null` in `t == (1, null)`, takes the other element's type, as an operand does.
    if (a.kind === 'unbound' && b.kind !== 'unbound')
      return this.bindBinary(operator, this.typeDeferredElement(a, b.type, row), b, row);
    if (b.kind === 'unbound' && a.kind !== 'unbound')
      return this.bindBinary(operator, a, this.typeDeferredElement(b, a.type, row), row);
    return this.bindBinary(operator, a, b, row);
  }

  /** A tuple, or a tuple literal without a natural type, as `(1, null)`. */
  private isTupleOperand(operand: TupleEqualityElement): boolean {
    if (isTupleEqualityOperand(operand)) return true;
    return (
      this.isTuple(operand.type) ||
      isNullableTuple(operand.type) ||
      (operand.kind === 'unbound' && operand.node.kind === 'tuple')
    );
  }

  /**
   * The elements that a tuple equality compares of one operand, which it evaluates first into hidden locals: a tuple's
   * fields, or each element of a tuple literal without a natural type, whose typeless elements stay unbound.
   */
  // code-gauge-allow functionCognitiveComplexity -- Covers the forms of a tuple equality operand: a tuple literal, whose elements may nest or be deferred, and a tuple value.
  tupleEqualityOperand(operand: TupleEqualityElement, row: number, context: BindContext): TupleEqualityOperand {
    if (isTupleEqualityOperand(operand)) return operand;
    const locals: LocalSymbol[] = [];
    const sideEffects: BoundExpression[] = [];
    const temporaryOf = (value: BoundExpression): BoundExpression => {
      const local = new LocalSymbol('\0tuple', value.type, row, 0);
      local.isHidden = true;
      context.fn.addLocal(local);
      locals.push(local);
      const temporary: BoundExpression = { kind: 'local', local, type: value.type, row };
      sideEffects.push({ kind: 'assign', target: temporary as BoundLValue, value, type: value.type, row });
      return temporary;
    };
    if (operand.kind === 'unbound' && operand.node.kind === 'tuple') {
      const elements = operand.node.elements.map((element): TupleEqualityElement => {
        const value = this.bindValue(element.value, context);
        // A nested literal without a natural type has its elements evaluated now, in their place in the source.
        if (value.kind === 'unbound' && value.node.kind === 'tuple') {
          const nested = this.tupleEqualityOperand(value, row, context);
          locals.push(...nested.locals);
          sideEffects.push(...nested.sideEffects);
          return { elements: nested.elements, locals: [], sideEffects: [], literal: value };
        }
        if (value.kind === 'unbound' && (value.node.kind === 'conditional' || value.node.kind === 'switch'))
          return this.deferredElement(value, row, context, locals, sideEffects);
        return value.kind === 'unbound' || value.kind === 'constant' ? value : temporaryOf(value);
      });
      return { elements, locals, sideEffects };
    }
    const type = operand.type as NamedType;
    const tuple = temporaryOf(operand);
    const elements = type.args.map((elementType, index): BoundExpression => ({
      kind: 'field',
      receiver: tuple,
      field: type.symbol.fields.find((field) => field.name === `Item${index + 1}`) as FieldSymbol,
      type: elementType,
      row,
    }));
    return { elements, locals, sideEffects };
  }

  private bindCoalesce(node: Extract<Expression, { kind: 'binary' }>, context: BindContext): BoundExpression {
    const left = this.bindTypedValue(node.left, context);
    const right = this.bindAllowingThrow(node.right, context);
    if (left.type.kind === 'error') return { kind: 'default', type: ERROR_TYPE, row: node.row };
    const underlying = nullableUnderlying(left.type);
    if (
      !underlying &&
      !this.isReference(left.type) &&
      left.type.kind !== 'typeParameter' &&
      left.type.kind !== 'null'
    ) {
      this.error(
        node.operatorRow,
        'CS0019',
        `演算子 '??' を '${displayType(left.type)}' と '${displayType(right.type)}' 型のオペランドに適用することはできません`
      );
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    if (right.kind === 'throw')
      return {
        kind: 'coalesce',
        left,
        right,
        unwrapLeft: underlying !== undefined,
        type: underlying ?? left.type,
        row: node.row,
      };
    if (underlying && this.implicitConversionOf(right, underlying)) {
      return {
        kind: 'coalesce',
        left,
        right: this.convert(right, underlying, node),
        unwrapLeft: true,
        type: underlying,
        row: node.row,
      };
    }
    if (this.implicitConversionOf(right, left.type)) {
      return {
        kind: 'coalesce',
        left,
        right: this.convert(right, left.type, node),
        unwrapLeft: false,
        type: left.type,
        row: node.row,
      };
    }
    const leftType = underlying ?? left.type;
    if (right.kind !== 'unbound' && this.conversions.implicit(leftType, right.type)) {
      const toNullable = nullableUnderlying(right.type) !== undefined;
      return {
        kind: 'coalesce',
        left: this.convert(left, toNullable ? right.type : left.type, node),
        right,
        unwrapLeft: underlying !== undefined && !toNullable,
        leftConversion: toNullable
          ? undefined
          : this.convert({ kind: 'compoundOperand', type: leftType, row: node.row }, right.type, node),
        type: right.type,
        row: node.row,
      };
    }
    this.error(
      node.operatorRow,
      'CS0019',
      `演算子 '??' を '${displayType(left.type)}' と '${displayType(right.type)}' 型のオペランドに適用することはできません`
    );
    return { kind: 'default', type: ERROR_TYPE, row: node.row };
  }

  /** Binds `c ? a : b`, with the natural type of its branches, or with a target type when they have none. */
  private readonly conditionalParts = new ScopeWeakMap<
    Expression,
    { scope: LocalScope; condition: BoundExpression; whenTrue: BoundExpression; whenFalse: BoundExpression }
  >();

  /**
   * `c ? ref a : ref b`, a variable of the type both sides have. Each side is bound as a variable the program may only
   * read; using the whole as a writable one checks both sides then.
   */
  private bindRefConditional(
    node: Extract<Expression, { kind: 'conditional' }>,
    context: BindContext
  ): BoundExpression {
    const condition = this.bindAs(node.condition, this.specialType('bool'), context);
    const { whenTrue, whenFalse } = node;
    if (whenTrue.kind !== 'refExpression' || whenFalse.kind !== 'refExpression') {
      this.bindValue(whenTrue.kind === 'refExpression' ? whenTrue.operand : whenTrue, context);
      this.bindValue(whenFalse.kind === 'refExpression' ? whenFalse.operand : whenFalse, context);
      this.error(
        node,
        'CS8326',
        '条件演算子の両辺の値は、両方とも ref 値にするか、両方とも ref 以外の値にする必要があります'
      );
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    const first = this.bindRefTarget(whenTrue.operand, true, context, 'local');
    const second = this.bindRefTarget(whenFalse.operand, true, context, 'local');
    if (first.kind === 'discard' || second.kind === 'discard')
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    if (!sameType(first.type, second.type)) {
      this.error(
        whenFalse,
        'CS8327',
        `式は、代替 ref 値と一致するために、型 '${displayType(first.type)}' である必要があります`
      );
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    return { kind: 'refConditional', condition, whenTrue: first, whenFalse: second, type: first.type, row: node.row };
  }

  private bindConditional(
    node: Extract<Expression, { kind: 'conditional' }>,
    context: BindContext,
    target: Type | undefined
  ): BoundExpression | undefined {
    // A conditional without a natural type binds again once its target is known, reusing its parts so that the
    // variables its condition declares (`out int n`) are declared once.
    let parts = this.conditionalParts.get(node);
    // A lambda's body binds once per candidate delegate type, each time in a new scope, which binds anew.
    if (parts?.scope !== context.scope) {
      parts = {
        scope: context.scope,
        condition: this.bindCondition(node.condition, context),
        whenTrue: this.bindAllowingThrow(node.whenTrue, context),
        whenFalse: this.bindAllowingThrow(node.whenFalse, context),
      };
      this.conditionalParts.set(node, parts);
    }
    const { condition, whenTrue, whenFalse } = parts;
    const type = target ?? this.bestCommonType([whenTrue, whenFalse], true);
    // Without a common type the conditional takes its target's (C# 9), so it waits for one; CS0173 is reported if
    // none comes.
    if (!type) return undefined;
    const convert = (branch: BoundExpression, syntax: Expression): BoundExpression =>
      branch.kind === 'throw' ? branch : this.convert(branch, type, syntax);
    const result: BoundExpression = {
      kind: 'conditional',
      condition,
      whenTrue: convert(whenTrue, node.whenTrue),
      whenFalse: convert(whenFalse, node.whenFalse),
      type,
      row: node.row,
    };
    if (condition.kind === 'constant' && result.whenTrue.kind === 'constant' && result.whenFalse.kind === 'constant') {
      return condition.value ? result.whenTrue : result.whenFalse;
    }
    return result;
  }

  protected reportConditionalWithoutType(node: Expression): void {
    const parts = this.conditionalParts.get(node);
    const [whenTrue, whenFalse] = [parts?.whenTrue, parts?.whenFalse];
    // Branches that each convert to the other's type have no best of the two (CS0172), unlike ones that do not.
    if (
      whenTrue &&
      whenFalse &&
      whenTrue.kind !== 'unbound' &&
      whenFalse.kind !== 'unbound' &&
      // Two branches of one type, as `null` and `null`, are no pair that converts both ways.
      !sameType(whenTrue.type, whenFalse.type) &&
      this.implicitConversionOf(whenTrue, whenFalse.type) !== undefined &&
      this.implicitConversionOf(whenFalse, whenTrue.type) !== undefined
    ) {
      this.error(
        node,
        'CS0172',
        `'${branchTypeText(whenTrue)}' と '${branchTypeText(whenFalse)}' が暗黙的に変換し合うため、条件式の型がわかりません`
      );
      return;
    }
    this.error(
      node,
      'CS0173',
      `'${branchTypeText(parts?.whenTrue)}' と '${branchTypeText(parts?.whenFalse)}' の間に暗黙的な変換がないため、条件式の型がわかりません`
    );
  }

  /**
   * The type that every expression converts to among their own types, as `?:`, `switch`, and `new[]` choose.
   *
   * @param byExpression Whether an expression's own conversions count, as a constant's do, which C# allows a
   *   conditional's branches; an array's elements, a switch expression's arms, and a lambda's returns count by type.
   */
  protected bestCommonType(expressions: BoundExpression[], byExpression = false): Type | undefined {
    const typed = expressions.filter(
      (expression) => expression.kind !== 'unbound' && expression.type.kind !== 'null' && expression.kind !== 'throw'
    );
    const candidates = typed
      .map((expression) => expression.type)
      .filter((type, index, list) => list.findIndex((other) => sameType(other, type)) === index);
    if (candidates.some((type) => type.kind === 'error')) return ERROR_TYPE;
    const viable = candidates.filter((candidate) =>
      expressions.every(
        (expression) =>
          expression.kind === 'throw' ||
          this.implicitConversionOf(
            byExpression || expression.kind === 'unbound' || expression.type.kind === 'null'
              ? expression
              : { kind: 'compoundOperand', type: expression.type, row: expression.row },
            candidate
          ) !== undefined
      )
    );
    if (viable.length === 0) {
      // `cond ? 1 : null` has no common type among its operands' types, but converts both to `int?` as a target.
      return undefined;
    }
    // The unique candidate that every other converts to implicitly, a user-defined conversion included (C# spec
    // §12.6.3.15), or among candidates identical up to tuple names or dynamic, the first.
    const converts = (from: Type, to: Type): boolean =>
      this.implicitConversionOf({ kind: 'compoundOperand', type: from, row: 0 }, to) !== undefined;
    const best = viable.filter((candidate) =>
      viable.every((other) => other === candidate || converts(other, candidate))
    );
    if (best.length === 1) return best[0];
    const isStandardBothWays = (a: Type, b: Type): boolean =>
      this.conversions.implicit(a, b) !== undefined && this.conversions.implicit(b, a) !== undefined;
    if (best.length > 1 && best.every((candidate) => isStandardBothWays(candidate, best[0]))) return best[0];
    return undefined;
  }

  private bindAs2(node: Extract<Expression, { kind: 'as' }>, context: BindContext): BoundExpression {
    const operand = this.isOrAsOperand(node.operand, context);
    const type = this.resolveType(node.type, context.fn.typeContext);
    if (operand.kind === 'unbound') {
      this.error(
        node,
        'CS0837',
        "'is' または 'as' 演算子の最初のオペランドとして、ラムダ式、匿名メソッド、またはメソッド グループを使用することはできません"
      );
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    if (type.kind === 'error' || operand.type.kind === 'error') return { kind: 'default', type, row: node.row };
    if (isValueType(type) && !nullableUnderlying(type)) {
      this.error(
        node,
        'CS0077',
        `as 演算子は参照型または null 許容型で使用してください ('${displayType(type)}' は null 非許容の値型です)`
      );
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    const conversion = this.conversions.explicit(operand.type, type);
    if (operand.type.kind !== 'null' && (!conversion || conversion === 'numeric' || conversion === 'enumNumeric')) {
      this.error(
        node,
        'CS0039',
        `参照の変換、ボックス変換、アンボックス変換、折り返しの変換、または null 型の変換で、型 '${displayType(operand.type)}' を '${displayType(type)}' に変換できません`
      );
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    return { kind: 'as', operand, targetType: type, type, row: node.row };
  }

  private bindNewArray(node: Extract<Expression, { kind: 'newArray' }>, context: BindContext): BoundExpression {
    const type = this.resolveType(node.type, context.fn.typeContext);
    if (type.kind !== 'array') return { kind: 'default', type: ERROR_TYPE, row: node.row };
    const sizes = node.sizes
      .filter((size): size is Expression => size !== undefined)
      .map((size) => {
        const bound = this.bindValue(size, context);
        const special = specialOf(bound.type);
        const converted = this.convert(
          bound,
          special === 'long' || special === 'uint' || special === 'ulong' ? bound.type : this.intType,
          size
        );
        if (converted.kind === 'constant' && typeof converted.value === 'number' && converted.value < 0)
          this.error(size, 'CS0248', '負のサイズで配列を作成することはできません');
        return converted;
      });
    if (!node.initializer) {
      if (sizes.length === 0) {
        this.error(node, 'CS1586', '配列を作成するには、配列のサイズまたは配列の初期化子を指定する必要があります');
        return { kind: 'default', type: ERROR_TYPE, row: node.row };
      }
      return { kind: 'newArray', arrayType: type, sizes, elements: undefined, type, row: node.row };
    }
    return this.bindArrayInitializer(node.initializer, type, context, sizes);
  }

  /** Binds `{ ... }` as the elements of an array of a type, flattening the elements of a multidimensional one. */
  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  bindArrayInitializer(
    initializer: Extract<Expression, { kind: 'arrayInitializer' }>,
    type: Type,
    context: BindContext,
    sizes: BoundExpression[] = [],
    /** Elements already bound, as an implicitly typed array binds them to find its type, which bind only once. */
    bound?: Map<Expression, BoundExpression>
  ): BoundExpression {
    if (type.kind !== 'array') {
      if (type.kind !== 'error')
        this.error(
          initializer,
          'CS0622',
          '配列型を割り当てるには配列初期化子式だけを使用してください。new 式を使用してください。'
        );
      return { kind: 'default', type: ERROR_TYPE, row: initializer.row };
    }
    const lengths: number[] = [];
    const elements: BoundExpression[] = [];
    const visit = (node: Extract<Expression, { kind: 'arrayInitializer' }>, depth: number): void => {
      if (lengths[depth] === undefined) lengths[depth] = node.elements.length;
      else if (lengths[depth] !== node.elements.length)
        this.error(node, 'CS0847', `長さが '${lengths[depth]}' の配列初期化子が必要です`);
      for (const element of node.elements) {
        if (depth + 1 < type.rank) {
          if (element.kind !== 'arrayInitializer') {
            this.error(element, 'CS0846', '入れ子になった配列初期化子が必要です');
            continue;
          }
          visit(element, depth + 1);
        } else if (element.kind === 'arrayInitializer') {
          elements.push(this.bindArrayInitializer(element, type.element, context));
        } else {
          const value = bound?.get(element);
          elements.push(
            value ? this.convert(value, type.element, element) : this.bindAs(element, type.element, context)
          );
        }
      }
    };
    visit(initializer, 0);
    for (const [index, size] of sizes.entries()) {
      if (size.kind !== 'constant') this.error(size.row, 'CS0150', '定数値が必要です');
      else if (Number(size.value) !== (lengths[index] ?? 0))
        this.error(size.row, 'CS0847', `長さが '${Number(size.value)}' の配列初期化子が必要です`);
    }
    const lengthNodes = Array.from({ length: type.rank }, (_unused, index) =>
      this.constant(lengths[index] ?? 0, this.intType, initializer.row)
    );
    return { kind: 'newArray', arrayType: type, sizes: lengthNodes, elements, type, row: initializer.row };
  }

  private bindImplicitArray(
    node: Extract<Expression, { kind: 'implicitNewArray' }>,
    context: BindContext
  ): BoundExpression {
    if (node.rank > 1) return this.bindImplicitMatrix(node, context);
    const values = node.initializer.elements.map((element) =>
      element.kind === 'arrayInitializer' ? undefined : this.bindValue(element, context)
    );
    const typed = values.filter((value): value is BoundExpression => value !== undefined);
    const element = this.bestCommonType(typed);
    if (element) this.withoutDynamicArgument(arrayType(element), node);
    if (!element || element.kind === 'error') {
      if (!element) this.error(node, 'CS0826', '暗黙的に型指定された配列の最適な型が見つかりませんでした');
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    const type = arrayType(element);
    const elements = typed.map((value) => this.convert(value, element, value.row));
    return {
      kind: 'newArray',
      arrayType: type,
      sizes: [this.constant(elements.length, this.intType, node.row)],
      elements,
      type,
      row: node.row,
    };
  }

  /**
   * Binds `new[,] { ... }`: its element type is the best common type of the innermost elements, after which the
   * initializer binds as that of an explicitly typed array of the rank, which checks its shape.
   */
  private bindImplicitMatrix(
    node: Extract<Expression, { kind: 'implicitNewArray' }>,
    context: BindContext
  ): BoundExpression {
    const leaves: Expression[] = [];
    const collect = (initializer: Extract<Expression, { kind: 'arrayInitializer' }>, depth: number): void => {
      for (const element of initializer.elements) {
        if (depth + 1 < node.rank && element.kind === 'arrayInitializer') collect(element, depth + 1);
        else if (element.kind !== 'arrayInitializer') leaves.push(element);
      }
    };
    collect(node.initializer, 0);
    const bound = new Map(leaves.map((leaf) => [leaf, this.bindValue(leaf, context)]));
    const element = this.bestCommonType([...bound.values()]);
    if (element) this.withoutDynamicArgument(arrayType(element), node);
    if (!element || element.kind === 'error') {
      if (!element) this.error(node, 'CS0826', '暗黙的に型指定された配列の最適な型が見つかりませんでした');
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    return this.bindArrayInitializer(node.initializer, arrayType(element, node.rank), context, [], bound);
  }

  private bindTuple(node: Extract<Expression, { kind: 'tuple' }>, context: BindContext): BoundExpression {
    if (node.elements.length < 2) {
      this.error(node, 'CS8124', 'タプルには 2 つ以上の要素が必要です。');
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    const elements = node.elements.map((element) => this.bindValue(element.value, context));
    if (elements.some((element) => element.kind === 'unbound' || element.type.kind === 'null'))
      return { kind: 'unbound', node, context, type: ERROR_TYPE, row: node.row };
    const names = node.elements.map((element) => element.name ?? inferredTupleName(element.value));
    const explicitNames = node.elements.map((element) => element.name);
    const uniqueNames = names.map((name, index) =>
      name && names.indexOf(name) === index && !/^Item\d+$/.test(name) ? name : explicitNames[index]
    );
    if (elements.some((element) => element.type.kind === 'void')) {
      this.error(node, 'CS8210', "タプルに 'void' 型の値を含めることはできません。");
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    const type = this.withoutDynamicArgument(
      this.tupleType(
        elements.map((element) => element.type),
        uniqueNames,
        node.row
      ),
      node
    );
    return { kind: 'tuple', elements, type, row: node.row };
  }

  protected bindUnbound(
    expression: Unbound,
    target: Type,
    mode: ConversionMode,
    report: boolean
  ): BoundExpression | undefined {
    const node = expression.node;
    const context = expression.context as BindContext;
    // A method group or a lambda converts to `object` or `Delegate` through its natural type (C# 10), though not to
    // `dynamic`, whose conversion from object Roslyn does not apply to a natural type.
    if (
      (expression.methodGroup || node.kind === 'lambda') &&
      !isDelegateType(target) &&
      !isDynamicType(target) &&
      target.kind !== 'error'
    ) {
      const natural = this.naturalTypeOf(expression);
      if (natural && this.conversions.implicit(natural, target) === 'reference') {
        const bound = this.bindUnbound(expression, natural, mode, report);
        return bound && this.convert(bound, target, expression.row);
      }
    }
    if (expression.methodGroup)
      return this.bindMethodGroupConversion(
        expression.methodGroup as Extract<NonValue, { kind: 'methodGroup' }>,
        target,
        report,
        expression.row
      );
    switch (node.kind) {
      case 'lambda': {
        return this.bindLambdaTo(node, context, target, report);
      }
      case 'implicitNew': {
        return this.attempt(report, () => this.bindCreation(target, node.args, node.initializer, node, context));
      }
      case 'default': {
        return this.defaultValue(target, node.row);
      }
      case 'collection': {
        return this.attempt(report, () => this.bindCollectionExpression(node, target, context));
      }
      case 'conditional': {
        return this.attempt(report, () => this.bindConditional(node, context, target));
      }
      case 'switch': {
        return this.attempt(report, () => this.bindSwitchExpression(node, context, target));
      }
      case 'tuple': {
        return this.bindTupleTo(node, context, target, mode, report);
      }
      case 'stackalloc': {
        return this.convertNestedStackalloc(expression, target, report);
      }
      default: {
        return undefined;
      }
    }
  }

  /** Binds, discarding the result and its diagnostics when it fails unless `report`. */
  private attempt(report: boolean, bind: () => BoundExpression | undefined): BoundExpression | undefined {
    if (report) return bind();
    const saved = this.diagnostics.length;
    const result = bind();
    const failed = this.diagnostics.length > saved;
    this.diagnostics.length = saved;
    return failed ? undefined : result;
  }

  private bindTupleTo(
    node: Extract<Expression, { kind: 'tuple' }>,
    context: BindContext,
    target: Type,
    mode: ConversionMode,
    report: boolean
  ): BoundExpression | undefined {
    if (target.kind !== 'named' || specialOf(target) !== 'valueTuple' || target.args.length !== node.elements.length) {
      if (report)
        this.error(
          node,
          'CS0029',
          `型 '${this.tupleDisplay(node, context)}' を '${displayType(target, true)}' に暗黙的に変換できません`
        );
      return undefined;
    }
    return this.attempt(report, () => ({
      kind: 'tuple',
      elements: node.elements.map((element, index) =>
        this.convert(this.bindValue(element.value, context), target.args[index], element, mode)
      ),
      type: target,
      row: node.row,
    }));
  }

  private tupleDisplay(node: Extract<Expression, { kind: 'tuple' }>, context: BindContext): string {
    return `(${node.elements
      .map((element) => {
        const value = this.bindValue(element.value, context);
        return value.type.kind === 'null' ? '<null>' : value.kind === 'unbound' ? '?' : displayType(value.type);
      })
      .join(', ')})`;
  }

  /** The default value of a type: null for references and nullables, zero for numbers, an empty struct. */
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  defaultValue(type: Type, row: number): BoundExpression {
    const special = specialOf(type);
    if (type.kind === 'named' && !nullableUnderlying(type)) {
      if (special === 'bool') return this.constant(false, type, row);
      if (special === 'decimal') return this.constant(CsDecimal.ZERO, type, row);
      if (special === 'long' || special === 'ulong') return this.constant(0n, type, row);
      if (special && isNumeric(type)) return this.constant(0, type, row);
      if (isEnum(type)) {
        const underlying = specialOf(type.symbol.enumUnderlying as Type);
        return this.constant(underlying === 'long' || underlying === 'ulong' ? 0n : 0, type, row);
      }
    }
    if (this.isReference(type) || nullableUnderlying(type)) return this.constant(undefined, type, row);
    return { kind: 'default', type, row };
  }

  /** Binds `[a, b, ..c]` as an array, a list, or another collection type of its target. */
  // code-gauge-allow functionNcss -- Each kind of collection that a collection expression creates.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private bindCollectionExpression(
    node: Extract<Expression, { kind: 'collection' }>,
    target: Type,
    context: BindContext
  ): BoundExpression | undefined {
    // A span of the elements is one over an array of them, which Roslyn may put on the stack instead.
    if (target.kind === 'named' && target.symbol.fullName === 'System.ReadOnlySpan`1') {
      const elements = this.bindCollectionExpression(node, arrayType(target.args[0]), context);
      return elements && this.convert(elements, target, node);
    }
    // `[]` only constructs its target, so it needs no element type to add with, as `Dictionary<string, int> d = []`.
    const isEmptyConstruction = node.elements.length === 0 && target.kind === 'named' && isConstructible(target);
    const elementType = this.collectionElementType(target) ?? (isEmptyConstruction ? this.objectType : undefined);
    if (!elementType && target.kind === 'named' && isConstructible(target))
      this.unsupported(node, `型 '${displayType(target)}' を作るコレクション式`);
    if (!elementType) {
      this.error(
        node,
        'CS9174',
        `型が構築可能でないため、コレクション式で型 '${displayType(target)}' を初期化できません。`
      );
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    const elements = this.bindCollectionElements(node, target, elementType, context);
    const row = node.row;
    const listType = namedType(this.library.typeNamed('System.Collections.Generic.List', 1), [elementType]);
    const createType =
      target.kind === 'array' || (target.kind === 'named' && target.symbol.kind === 'interface') ? listType : target;
    const temporary = new LocalSymbol('\0collection', createType, row, node.column);
    temporary.isHidden = true;
    context.fn.addLocal(temporary);
    const receiver: BoundExpression = { kind: 'local', local: temporary, type: createType, row };
    const sideEffects: BoundExpression[] = [];
    // Roslyn reports a lone constructor that needs arguments as the collection's, rather than the call's CS7036.
    if (needsConstructorArguments(createType)) {
      this.error(
        node,
        'CS9214',
        'コレクション式の型には、引数なしで呼び出すことができる適用可能なコンストラクターが必要です。'
      );
      return { kind: 'default', type: ERROR_TYPE, row };
    }
    const created = this.bindCreation(createType, [], undefined, node, context);
    sideEffects.push({ kind: 'assign', target: receiver as BoundLValue, value: created, type: createType, row });
    const isList = sameType(createType, listType);
    // A type with no `Add` at all reports its missing member as the first element's call does.
    if (elements.length > 0 && this.addArity(createType, context) === 'other') {
      this.error(
        node,
        'CS9215',
        `コレクション式の型 '${displayType(target)}' には、1 つの引数で呼び出すことができるインスタンスメソッドまたは拡張メソッド 'Add' が必要です。`
      );
      return { kind: 'default', type: ERROR_TYPE, row };
    }
    for (const element of elements) {
      const added = this.addElement(receiver, element, elementType, isList, node, context);
      if (!added) return { kind: 'default', type: ERROR_TYPE, row };
      sideEffects.push(added);
    }
    let value: BoundExpression = receiver;
    if (target.kind === 'array') {
      const toArray = this.bindInstanceMember(receiver, 'ToArray', undefined, node, context);
      if (toArray.kind === 'methodGroup') value = this.invokeMethodGroup(toArray, [], node);
    } else if (createType !== target) {
      value = this.convert(receiver, target, node);
    }
    return { kind: 'sequence', locals: [temporary], sideEffects, value, type: target, row };
  }

  /**
   * Reports a `params` class or struct (C# 13) that `new T()` cannot create, as the collection expression of its
   * arguments would, or whose `Add` no element may call.
   */
  protected checkParamsCollections(parameters: readonly ParameterSymbol[], context: BindContext): void {
    for (const parameter of parameters) if (parameter.isParams) this.checkParamsCollection(parameter, context);
  }

  private checkParamsCollection(parameter: ParameterSymbol, context: BindContext): void {
    const collection = paramsCollectionOf(parameter.type, this.objectType);
    if (collection?.kind !== 'constructible') return;
    const { type } = collection;
    const position = parameter.position ?? { row: 0, column: 0 };
    if (!type.symbol.isLibrary)
      this.unsupported(position, `プログラムで定義した型 '${displayType(type)}' の params コレクション`);
    if (needsConstructorArguments(type)) {
      this.error(
        position,
        'CS9228',
        '配列 params コレクション以外の種類には、引数なしで呼び出すことができる適用可能なコンストラクターが必要です。'
      );
      return;
    }
    const saved = this.diagnostics.length;
    this.bindCreation(type, [], undefined, position, context);
    if (this.diagnostics.length > saved) return;
    const arity = this.addArity(type, context);
    if (arity === 'none') this.error(position, 'CS0117', `'${displayType(type)}' に 'Add' の定義がありません`);
    else if (arity === 'other')
      this.error(
        position,
        'CS9215',
        `コレクション式の型 '${displayType(type)}' には、1 つの引数で呼び出すことができるインスタンスメソッドまたは拡張メソッド 'Add' が必要です。`
      );
  }

  /**
   * Whether a type's `Add` methods, which a collection expression adds each element by, include one that one argument
   * may call, only others, or none at all.
   */
  private addArity(type: Type, context: BindContext): 'one' | 'other' | 'none' {
    const { found } = this.lookupMember(type, 'Add', context.fn.typeContext, 0, true);
    const instance = found?.kind === 'methods' ? found.candidates.filter(({ method }) => !method.isStatic) : [];
    const extensions = this.lookupExtensionMethods('Add', context.fn.typeContext);
    if (
      instance.some(({ method }) => takesOneArgument(method.parameters)) ||
      extensions.some(({ method }) => takesOneArgument(method.parameters.slice(1)))
    )
      return 'one';
    return instance.length > 0 || extensions.length > 0 ? 'other' : 'none';
  }

  /** The call that adds an element or a spread to a collection expression's collection, or undefined after an error. */
  private addElement(
    receiver: BoundExpression,
    element: { spread: boolean; value: BoundExpression },
    elementType: Type,
    isList: boolean,
    node: Extract<Expression, { kind: 'collection' }>,
    context: BindContext
  ): BoundExpression | undefined {
    const listItems = namedType(this.library.typeNamed('System.Collections.Generic.IEnumerable', 1), [elementType]);
    // A list adds a spread of its own element type by AddRange, and any other spread one element at a time.
    if (element.spread && (!isList || !this.implicitConversionOf(element.value, listItems)))
      return this.addSpread(receiver, element.value, elementType, node, context);
    const group = this.bindInstanceMember(receiver, element.spread ? 'AddRange' : 'Add', undefined, node, context);
    if (group.kind !== 'methodGroup') return undefined;
    return this.invokeMethodGroup(
      group,
      [{ expression: element.value, name: undefined, refKind: undefined, row: node.row, target: undefined }],
      node
    );
  }

  /**
   * Adds a spread's elements to a collection other than a list one by one, as Roslyn's `foreach` with `Add` does: an
   * ICollection<T> through its own `Add`, and another collection through the `Add` that a delegate of the element type
   * takes; one whose `Add` no such delegate takes is unavailable.
   */
  private addSpread(
    collection: BoundExpression,
    items: BoundExpression,
    elementType: Type,
    node: Expression,
    context: BindContext
  ): BoundExpression | undefined {
    const enumerable = (element: Type): NamedType =>
      namedType(this.library.typeNamed('System.Collections.Generic.IEnumerable', 1), [element]);
    const target = namedType(this.library.typeNamed('System.Collections.Generic.ICollection', 1), [elementType]);
    if (this.implicitConversionOf(collection, target) && this.implicitConversionOf(items, enumerable(elementType)))
      return this.addAll(collection, items, elementType, node);
    // Each element goes to the collection's Add as a `foreach` with `Add` passes it, converted as the call converts it:
    // `(c, x) => c.Add(x)`, typed by the collection and the spread's own element type.
    const source = this.enumeratedElementType(items.type) ?? elementType;
    const position = { row: node.row, column: node.column };
    const name = (text: string): Expression => ({ kind: 'name', name: text, typeArgs: undefined, ...position });
    const lambda: Expression = {
      kind: 'lambda',
      parameters: [
        { name: '\0collection', type: undefined, modifier: undefined, ...position },
        { name: '\0item', type: undefined, modifier: undefined, ...position },
      ],
      body: {
        kind: 'invocation',
        target: {
          kind: 'memberAccess',
          target: name('\0collection'),
          name: 'Add',
          typeArgs: undefined,
          nameRow: node.row,
          ...position,
        },
        args: [{ name: undefined, modifier: undefined, value: name('\0item'), ...position }],
        ...position,
      },
      isStatic: true,
      returnType: undefined,
      ...position,
    };
    const action = namedType(this.library.typeNamed('System.Action', 2), [collection.type, source]);
    const count = this.diagnostics.length;
    const fits = this.quietly(() => {
      const add = this.convert(this.bindValue(lambda, context), action, node);
      return add.type.kind !== 'error' && this.diagnostics.length === count;
    });
    if (!fits || !this.implicitConversionOf(items, enumerable(source))) {
      // A collection without any `Add` is reported as the member is missing, as a literal element reports it.
      if (
        this.quietly(() => this.bindInstanceMember(collection, 'Add', undefined, node, context))?.kind !== 'methodGroup'
      ) {
        this.bindInstanceMember(collection, 'Add', undefined, node, context);
        return undefined;
      }
      // Roslyn reports an element its Add does not take as an element that has no implicit conversion, an explicit
      // one notwithstanding.
      this.error(
        node,
        'CS0029',
        `型 '${displayType(source, true)}' を '${displayType(elementType, true)}' に暗黙的に変換できません`
      );
      return undefined;
    }
    const added = this.convert(this.bindValue(lambda, context), action, node);
    return this.collectionBuilderCall(
      'AddEach',
      [collection, this.convert(items, enumerable(source), node), added],
      [collection.type, source],
      node.row
    );
  }

  /** A call of the library's `CollectionBuilder` helper that fills a collection expression's collection. */
  private collectionBuilderCall(name: string, args: BoundExpression[], typeArgs: Type[], row: number): BoundExpression {
    const builder = this.library.typeNamed('System.Linq.Internal.CollectionBuilder');
    const method = builder.methods.find((candidate) => candidate.name === name) as MethodSymbol;
    return {
      kind: 'call',
      method,
      receiver: undefined,
      args,
      typeArgs,
      owner: builder.declaredType,
      isVirtual: false,
      type: VOID_TYPE,
      row,
    };
  }

  private addAll(
    collection: BoundExpression,
    items: BoundExpression,
    elementType: Type,
    position: Position
  ): BoundExpression {
    const enumerable = namedType(this.library.typeNamed('System.Collections.Generic.IEnumerable', 1), [elementType]);
    const target = namedType(this.library.typeNamed('System.Collections.Generic.ICollection', 1), [elementType]);
    return this.collectionBuilderCall(
      'AddAll',
      [this.convert(collection, target, position), this.convert(items, enumerable, position)],
      [elementType],
      position.row
    );
  }

  /** The elements of a collection expression, each converted to the element type. */
  private bindCollectionElements(
    node: Extract<Expression, { kind: 'collection' }>,
    target: Type,
    elementType: Type,
    context: BindContext
  ): { spread: boolean; value: BoundExpression }[] {
    return node.elements.map((element) => {
      if (element.spread) return { spread: true, value: this.bindSpreadOperand(element.value, context) };
      return { spread: false, value: this.bindAs(element.value, elementType, context) };
    });
  }

  /** Binds what `..` spreads, which must be enumerable as `foreach` enumerates it. */
  private bindSpreadOperand(node: Expression, context: BindContext): BoundExpression {
    const value = this.bindValue(node, context);
    const type = value.type;
    if (isDynamicType(type)) this.unsupported(node, 'dynamic の値のスプレッド');
    if (
      type.kind === 'error' ||
      type.kind === 'array' ||
      this.hasMethod(type, 'GetEnumerator', context) ||
      this.hasPatternExtension(type, 'GetEnumerator', node, context)
    )
      return value;
    const display = displayType(type);
    this.error(
      node,
      'CS9212',
      `'${display}' が 'GetEnumerator' のパブリック インスタンス定義または拡張機能定義を含んでいないため、スプレッド演算子 '..' は型 '${display}' の変数に対して使用できません。`
    );
    return { kind: 'default', type: ERROR_TYPE, row: node.row };
  }

  /** Whether a type has an accessible method of the name, which `foreach`, `..`, and some of their errors look for. */
  protected hasMethod(type: Type, name: string, context: BindContext): boolean {
    return this.lookupMember(type, name, context.fn.typeContext).found?.kind === 'methods';
  }

  /** Whether an extension method of the name in scope applies to a value of a type without other arguments. */
  protected hasPatternExtension(type: Type, name: string, position: Position, context: BindContext): boolean {
    const extensions = this.lookupExtensionMethods(name, context.fn.typeContext);
    return (
      extensions.length > 0 &&
      this.quietly(() => this.resolvePatternExtension(type, extensions, 0, position)) !== undefined
    );
  }

  protected collectionElementValues(expression: Unbound): BoundExpression[] {
    const node = expression.node as Extract<Expression, { kind: 'collection' }>;
    const context = expression.context as BindContext;
    return node.elements.flatMap((element) => {
      const value = this.quietly(() => this.bindValue(element.value, context));
      if (!value || !element.spread) return value ? [value] : [];
      // A spread gives the elements that enumerating its source gives, whatever the source's type.
      const iterated = this.collectionElementType(value.type) ?? this.enumeratedElementType(value.type);
      return iterated ? [{ kind: 'default' as const, type: iterated, row: value.row }] : [];
    });
  }

  /** The element type that enumerating a value of a type gives: an array's, or the `T` of its `IEnumerable<T>`. */
  private enumeratedElementType(type: Type): Type | undefined {
    if (type.kind === 'array') return type.element;
    if (type.kind !== 'named') return undefined;
    // allInterfacesOf lists an interface among its own, once.
    const faces = [...(type.symbol.kind === 'interface' ? [] : [type]), ...allInterfacesOf(type, () => [])].filter(
      (face) => face.symbol.fullName === 'System.Collections.Generic.IEnumerable`1'
    );
    if (faces.length === 1) return faces[0].args[0];
    // An enumerable of the non-generic IEnumerable alone enumerates objects.
    const isNonGeneric =
      type.symbol.fullName === 'System.Collections.IEnumerable' ||
      allInterfacesOf(type, () => []).some((face) => face.symbol.fullName === 'System.Collections.IEnumerable');
    return faces.length === 0 && isNonGeneric ? this.objectType : undefined;
  }

  /** The element type of a collection expression's target: an array's, or a generic collection's type argument. */
  protected collectionElementType(target: Type): Type | undefined {
    if (target.kind === 'array' && target.rank === 1) return target.element;
    if (target.kind !== 'named') return undefined;
    const name = target.symbol.fullName;
    const supported = [
      'System.Collections.Generic.List`1',
      'System.Collections.Generic.IEnumerable`1',
      'System.Collections.Generic.IList`1',
      'System.Collections.Generic.ICollection`1',
      'System.Collections.Generic.IReadOnlyList`1',
      'System.Collections.Generic.IReadOnlyCollection`1',
      'System.Collections.Generic.HashSet`1',
      'System.Collections.Generic.LinkedList`1',
      'System.Collections.Generic.SortedSet`1',
      'System.Collections.Generic.Queue`1',
      'System.Collections.Generic.Stack`1',
    ];
    return supported.includes(name) ? target.args[0] : undefined;
  }

  private bindAnonymousObject(
    node: Extract<Expression, { kind: 'anonymousObject' }>,
    context: BindContext
  ): BoundExpression {
    const members = node.members.map((member) => {
      const name = member.name ?? inferredTupleName(member.value);
      if (!name)
        this.error(
          member.value,
          'CS0746',
          '匿名型のメンバー宣言子が無効です。メンバー代入、簡易名、またはメンバー アクセスを使用して、匿名型メンバーを宣言する必要があります。'
        );
      const value = this.bindValue(member.value, context);
      if (value.type.kind === 'null' || value.kind === 'unbound' || value.type.kind === 'void') {
        this.error(
          member.value,
          'CS0828',
          `'${value.type.kind === 'null' ? '<null>' : value.type.kind === 'void' ? 'void' : 'ラムダ式'}' を匿名型のプロパティに割り当てることはできません`
        );
      }
      return { name: name ?? '?', value };
    });
    const symbol = this.anonymousTypeOf(members.map((member) => ({ name: member.name, type: member.value.type })));
    const type = namedType(symbol, []);
    const args = members.map((member) => member.value);
    return {
      kind: 'new',
      constructor: symbol.constructors[0],
      objectType: type,
      args,
      initializer: undefined,
      type,
      row: node.row,
    };
  }

  /** The anonymous type with members of the names and types, which `new { ... }` creates. */
  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  private anonymousTypeOf(members: { name: string; type: Type }[]): TypeSymbol {
    const key = members.map((member) => `${member.name}:${typeIdentityKey(member.type)}`).join(';');
    let symbol = this.anonymousTypes.get(key);
    if (symbol) return symbol;
    symbol = new TypeSymbol(`<>f__AnonymousType${this.anonymousTypes.size}`, 'class', '', undefined);
    symbol.isSealed = true;
    symbol.access = 'internal';
    symbol.baseType = this.objectType;
    symbol.runtimeNameOverride = `<>f__AnonymousType${this.anonymousTypes.size}\`${members.length}`;
    symbol.anonymousDisplay = `<anonymous type: ${members.map((member) => `${displayType(member.type)} ${member.name}`).join(', ')}>`;
    const constructor = new MethodSymbol('.ctor', symbol, 'constructor');
    constructor.access = 'public';
    constructor.parameters = members.map((member): ParameterSymbol => ({
      name: member.name,
      type: member.type,
      refKind: undefined,
      isParams: false,
    }));
    constructor.native = (call, receiver, args) => call.frame.runtime.anonymousConstruct(receiver, args);
    symbol.constructors.push(constructor);
    for (const [index, member] of members.entries()) {
      const property = new PropertySymbol(member.name, member.type, symbol, false);
      property.access = 'public';
      const getter = new MethodSymbol(`get_${member.name}`, symbol, 'getter');
      getter.access = 'public';
      getter.property = property;
      getter.returnType = member.type;
      getter.native = (_call, receiver) => (receiver as CsObject).fields[index];
      property.getter = getter;
      // A backing field, which only a `with` expression assigns.
      const field = new FieldSymbol(`<${member.name}>i__Field`, member.type, symbol);
      field.slot = index;
      field.isReadonly = true;
      field.property = property;
      field.access = 'private';
      property.backingField = field;
      symbol.fields.push(field);
      symbol.properties.push(property);
    }
    symbol.instanceFieldCount = members.length;
    for (const name of ['ToString', 'Equals', 'GetHashCode']) {
      const method = new MethodSymbol(name, symbol, 'method');
      method.access = 'public';
      method.isOverride = true;
      method.returnType = name === 'ToString' ? this.stringType : name === 'Equals' ? this.boolType : this.intType;
      method.parameters =
        name === 'Equals' ? [{ name: 'value', type: this.objectType, refKind: undefined, isParams: false }] : [];
      method.native = (call, receiver, args) => call.frame.runtime.recordMember(call, name, receiver, args);
      const objectMethod = this.objectType.symbol.methods.find(
        (candidate) => candidate.name === name && candidate.parameters.length === method.parameters.length
      );
      method.overridden = objectMethod;
      symbol.methods.push(method);
    }
    this.anonymousTypes.set(key, symbol);
    return symbol;
  }

  /**
   * Binds the operand of `is` or `as`, leaving a lambda or a method group unbound for the operator's CS0837 and giving
   * any other value its natural type.
   */
  private isOrAsOperand(node: Expression, context: BindContext): BoundExpression {
    const operand = this.bindValue(node, context);
    if (operand.kind === 'unbound' && (operand.node.kind === 'lambda' || operand.methodGroup)) return operand;
    return this.typedValue(operand, node);
  }

  /** Binds `x with { P = v }`, which copies a record or struct and assigns members of the copy. */
  private bindWith(node: Extract<Expression, { kind: 'with' }>, context: BindContext): BoundExpression {
    const value = this.bindTypedValue(node.value, context);
    const type = value.type;
    if (type.kind === 'error') return { kind: 'default', type: ERROR_TYPE, row: node.row };
    const isRecord =
      type.kind === 'named' &&
      (type.symbol.isRecord || type.symbol.kind === 'struct' || type.symbol.anonymousDisplay !== undefined);
    if (!isRecord) {
      this.error(
        node,
        'CS8858',
        `レシーバーの種類 '${displayType(type)}' は有効なレコード型でも構造体型でもありません。`
      );
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    const temporary = new LocalSymbol('\0with', type, node.row, node.column);
    temporary.isHidden = true;
    context.fn.addLocal(temporary);
    const receiver: BoundExpression = { kind: 'local', local: temporary, type, row: node.row };
    const assignments: BoundMemberInit[] = node.members.map((member) => {
      const name = member.kind === 'memberAssign' ? member.name : '';
      const found = this.lookupMember(type, name, context.fn.typeContext).found;
      if (!found || (found.kind !== 'field' && found.kind !== 'property')) {
        this.error(member, 'CS0117', `'${displayType(type)}' に '${name}' の定義がありません`);
        return {
          kind: 'memberInit',
          target: { kind: 'discard', type: ERROR_TYPE, row: member.row },
          value: undefined,
          nested: undefined,
        };
      }
      // A `with` expression of an anonymous type sets the members, which have no setters, through their fields.
      const anonymousField =
        found.kind === 'property' &&
        type.kind === 'named' &&
        type.symbol.runtimeNameOverride?.startsWith('<>f__AnonymousType')
          ? found.property.backingField
          : undefined;
      const target: BoundLValue = anonymousField
        ? { kind: 'field', receiver, field: anonymousField, type: anonymousField.type, row: member.row }
        : this.checkAssignable(this.memberAccessOn(receiver, found, member, context), member, context, 'initializer');
      return {
        kind: 'memberInit',
        target,
        value: this.bindAs(member.value as Expression, target.type, context),
        nested: undefined,
      };
    });
    return { kind: 'with', value, clone: undefined, assignments, temporary, type, row: node.row };
  }

  /** `d[i]` of a `dynamic` value or with a `dynamic` index, whose indexer is found when it runs. */
  private lateElementAccess(
    node: Extract<Expression, { kind: 'elementAccess' }>,
    target: BoundExpression,
    context: BindContext,
    bound: BoundExpression[] | undefined
  ): BoundExpression | undefined {
    if (target.type.kind === 'error' || node.args.some((arg) => arg.modifier !== undefined)) return undefined;
    const peek = bound ?? node.args.map((arg) => this.quietly(() => this.bindValue(arg.value, context)));
    if (!isDynamicType(target.type) && !peek.some((value) => value && isDynamicType(value.type))) return undefined;
    if (!isDynamicType(target.type) && !this.takesDynamicIndices(target.type, node, context, bound)) return undefined;
    const indices = bound ?? node.args.map((arg) => this.bindValue(arg.value, context));
    const syntax: Expression = {
      ...node,
      target: this.lateOperand(0, node.target),
      args: node.args.map((arg, index) => ({ ...arg, value: this.lateOperand(index + 1, arg) })),
    };
    return this.late(syntax, [target, ...indices], context, { receiver: 0 });
  }

  /**
   * Whether a statically typed receiver's indexers may take `dynamic` indices when the access runs, as Roslyn checks
   * first: an array's access, and one no indexer can take (CS0021, CS1501), bind statically, as Roslyn's do.
   */
  private takesDynamicIndices(
    type: Type,
    node: Extract<Expression, { kind: 'elementAccess' }>,
    context: BindContext,
    bound: BoundExpression[] | undefined
  ): boolean {
    if (type.kind === 'array') return false;
    const indexers = this.lookupIndexers(type, context.fn.typeContext);
    const args =
      (bound
        ? bound.map((value, index) => this.valueArgument(node.args[index], value))
        : this.quietly(() => this.bindArguments(node.args, context))) ?? [];
    const candidates = indexers.map(({ property, owner }) => ({ method: this.indexerSignature(property), owner }));
    return this.hasApplicable(candidates, args, undefined);
  }

  /** `d.X = v`, `d[i] += v`: an assignment to a member of a `dynamic` value, which binds when it runs. */
  private lateAssignment(
    node: Extract<Expression, { kind: 'assign' }>,
    context: BindContext
  ): BoundExpression | undefined {
    if (node.target.kind !== 'memberAccess' && node.target.kind !== 'elementAccess') return undefined;
    const probe = this.quietly(() => this.bindExpression(node.target, context));
    if (probe?.kind !== 'late') return undefined;
    const saved = this.diagnostics.length;
    const target = this.bindExpression(node.target, context) as Extract<BoundExpression, { kind: 'late' }>;
    // A lambda or method group has no type to bind at run time, which converting it to dynamic reports (CS1660),
    // unless the target already has an error.
    const bound = this.bindValue(node.value, context);
    const hasTargetError = this.diagnostics.length > saved;
    const value =
      bound.kind !== 'unbound'
        ? bound
        : hasTargetError
          ? ({ kind: 'default', type: ERROR_TYPE, row: bound.row } as BoundExpression)
          : this.convert(bound, this.dynamicType, node.value);
    const syntax: Expression = {
      ...node,
      target: target.syntax,
      value: this.lateOperand(target.operands.length, node.value),
    };
    return this.late(syntax, [...target.operands, value], context, { receiver: 0, isStatement: true });
  }

  /** `r = ref x`: a ref local, or a ref parameter, refers to another variable from then on. */
  private bindRefAssignment(
    node: Extract<Expression, { kind: 'assign' }>,
    value: Extract<Expression, { kind: 'refExpression' }>,
    context: BindContext
  ): BoundExpression {
    const left = this.toValue(this.bindExpression(node.target, context), node.target);
    if (left.kind === 'field' && left.field.byRef) return this.bindRefFieldAssignment(node, left, value, context);
    const local =
      left.kind === 'local' && (left.local.isRefLocal || left.local.refKind !== undefined) ? left.local : undefined;
    const target = this.bindRefTarget(value.operand, local?.refKind === 'in', context, 'reassign');
    if (!local) {
      if (left.type.kind !== 'error') this.error(node, 'CS8373', 'ref 代入の左辺は ref 変数である必要があります。');
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    if (local.isRefFixed) return this.reportFixedReference(local, node);
    if (target.kind === 'discard') return { kind: 'default', type: ERROR_TYPE, row: node.row };
    this.checkRefType(target.type, local.type, value);
    this.checkRefLocalTarget(local, target, value.operandText, node, context);
    return { kind: 'refAssign', local, target, type: local.type, row: node.row };
  }

  /** Reports `r = ref x` of a variable that dies sooner than the one the reference referred to. */
  private checkRefLocalTarget(
    local: LocalSymbol,
    target: BoundLValue,
    targetText: string,
    node: Position,
    context: BindContext
  ): void {
    const required = local.isRefLocal ? local.refContext : 'return';
    const targetContext = this.refContextOf(target, context.fn);
    // A local of a block inside the one the ref local's initializer refers to dies before the ref local does.
    const isInnerLocal = referentDepth(target) > local.refScopeDepth;
    if (!isInnerLocal && outlives(targetContext, required)) return;
    this.reportNarrowRefTarget(node, targetText, local.name, !isInnerLocal && targetContext === 'return');
  }

  /** Reports `holder = ref name` of a variable that dies before the holder, or that escapes only by a return. */
  private reportNarrowRefTarget(position: Position, name: string, holder: string, escapesByReturn: boolean): void {
    if (escapesByReturn)
      this.refSafetyError(
        position,
        'CS9079',
        `'${name}' は return ステートメントを介してのみ現在のメソッドをエスケープできるため、'${name}' を '${holder}' に ref 割り当てすることはできません。`
      );
    else
      this.refSafetyError(
        position,
        'CS8374',
        `'${name}' を '${holder}' に ref 割り当てすることはできません。'${name}' のエスケープ スコープが '${holder}' より狭いためです。`
      );
  }

  /** Reports `x = ref y` of a foreach variable, which refers to its element throughout the iteration. */
  private reportFixedReference(local: LocalSymbol, node: Extract<Expression, { kind: 'assign' }>): BoundExpression {
    this.error(
      node.target,
      'CS1656',
      `'${local.name}' は '${local.readonlyReason}' であるため、これに割り当てることはできません`
    );
    return { kind: 'default', type: ERROR_TYPE, row: node.row };
  }

  /** `r.F = ref x`: a ref field refers to another variable, which must outlive the ref struct holding the field. */
  private bindRefFieldAssignment(
    node: Extract<Expression, { kind: 'assign' }>,
    left: Extract<BoundExpression, { kind: 'field' }>,
    value: Extract<Expression, { kind: 'refExpression' }>,
    context: BindContext
  ): BoundExpression {
    const { field } = left;
    // `readonly ref` forbids pointing the field elsewhere outside constructors, as `readonly` forbids assigning.
    this.checkReadonlyField(field, context, node.target, 'assign');
    const target = this.bindRefTarget(value.operand, field.byRef === 'readonly', context, 'reassign');
    if (target.kind === 'discard') return { kind: 'default', type: ERROR_TYPE, row: node.row };
    this.checkRefType(target.type, left.type, value);
    this.checkRefFieldTarget(target, field, this.valueContextOf(left.receiver, context.fn), node, context);
    return { kind: 'refFieldAssign', field: left, target, type: left.type, row: node.row };
  }

  /** Reports a variable that a ref field may not refer to, as it dies before the ref struct holding the field. */
  checkRefFieldTarget(
    target: BoundLValue,
    field: FieldSymbol,
    holder: SafeContext,
    position: Position,
    context: BindContext
  ): void {
    const targetContext = this.refContextOf(target, context.fn);
    if (outlives(targetContext, holder)) return;
    const name = target.kind === 'local' ? target.local.name : this.describeRefTarget(target);
    this.reportNarrowRefTarget(position, name, field.name, targetContext === 'return');
  }

  describeRefTarget(target: BoundLValue): string {
    return target.kind === 'field' ? target.field.name : displayType(target.type);
  }

  private bindAssignment(node: Extract<Expression, { kind: 'assign' }>, context: BindContext): BoundExpression {
    const { operator } = node;
    if (operator === '=' && node.target.kind === 'tuple') return this.bindDeconstructionAssignment(node, context);
    const lateAssignment = this.lateAssignment(node, context);
    if (lateAssignment) return lateAssignment;
    if (operator === '=' && node.value.kind === 'refExpression')
      return this.bindRefAssignment(node, node.value, context);
    if (operator === '=') return this.bindSimpleAssignment(node, context);
    if (operator === '??=') return this.bindCoalesceAssignment(node, context);
    return this.bindCompoundAssignment(node, context);
  }

  /** `x = y`, or `_ = y`, which takes the value's own type. */
  private bindSimpleAssignment(node: Extract<Expression, { kind: 'assign' }>, context: BindContext): BoundExpression {
    const target = this.bindLValue(node.target, context, 'assign');
    const value = this.bindValue(node.value, context);
    if (target.kind === 'discard') {
      discardResult(value, false);
      if (value.kind === 'unbound') return this.convert(value, this.naturalTypeOf(value) ?? ERROR_TYPE, node);
      return { kind: 'assign', target: { ...target, type: value.type }, value, type: value.type, row: node.row };
    }
    const converted = this.convert(value, target.type, node.value);
    // A ref struct variable may take no value that refers to variables dying sooner than the ones it may refer to.
    if (isRefLikeType(target.type)) this.checkValueEscape(converted, this.valueContextOf(target, context.fn), context);
    return { kind: 'assign', target, value: converted, type: target.type, row: node.row };
  }

  /** `e += h` or `e -= h` of an event with `add` and `remove` accessors, which calls the accessor. */
  private callEventAccessor(
    target: BoundLValue,
    method: MethodSymbol,
    node: Extract<Expression, { kind: 'assign' }>,
    context: BindContext
  ): BoundExpression {
    const receiver = target.kind === 'field' ? target.receiver : undefined;
    return {
      kind: 'call',
      method,
      receiver,
      args: [this.bindAs(node.value, target.type, context)],
      typeArgs: [],
      owner:
        target.kind === 'staticField'
          ? target.owner
          : ((receiver?.type as NamedType | undefined) ?? method.owner.declaredType),
      // `base.E += h` calls the base's accessor itself, as `base.M()` does.
      isVirtual: !isBaseReceiver(receiver) && (method.isVirtual || method.isOverride || method.isAbstract),
      type: VOID_TYPE,
      row: node.row,
    };
  }

  /** `x op= y`: an event's accessor, a C# 14 instance operator, or `x = (T)(x op y)` (C# spec §12.21.4). */
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private bindCompoundAssignment(node: Extract<Expression, { kind: 'assign' }>, context: BindContext): BoundExpression {
    const { operator } = node;
    const binaryOperator = operator.slice(0, -1);
    const saved = this.subscriptionTarget;
    this.subscriptionTarget = binaryOperator === '+' || binaryOperator === '-' ? node.target : undefined;
    let target: BoundLValue;
    try {
      target = this.bindLValue(node.target, context, 'compound');
    } finally {
      this.subscriptionTarget = saved;
    }
    const eventAccessors =
      target.kind === 'field' || target.kind === 'staticField'
        ? (target.field.eventAccessors ?? target.field.virtualEventAccessors)
        : undefined;
    if (eventAccessors && (binaryOperator === '+' || binaryOperator === '-'))
      return this.callEventAccessor(
        target,
        binaryOperator === '+' ? eventAccessors.add : eventAccessors.remove,
        node,
        context
      );
    if (target.kind === 'field' && target.field.isEvent && (binaryOperator === '+' || binaryOperator === '-')) {
      const value = this.bindAs(node.value, target.type, context);
      if (context.fn.typeContext.type !== target.field.owner)
        return { kind: 'eventAccessor', target, isAdd: binaryOperator === '+', value, type: VOID_TYPE, row: node.row };
    }
    const value = this.bindValue(node.value, context);
    const instanceOperator = this.bindAssignmentOperator(operator, target, [value], node.row, context);
    if (instanceOperator) return instanceOperator;
    const operand: BoundExpression = { kind: 'compoundOperand', type: target.type, row: node.row };
    // `s += c` with a conditional c without a common type is `string + object` as in a binary `+`.
    const valueTarget =
      binaryOperator === '+' && isTypelessConditional(value) && isStringValue(operand) ? this.objectType : target.type;
    const resolvedValue = value.kind === 'unbound' ? this.convert(value, valueTarget, node) : value;
    const operation = this.bindBinary(binaryOperator, operand, resolvedValue, node.row, operator);
    if (operation.type.kind === 'error') return { kind: 'default', type: ERROR_TYPE, row: node.row };
    // The runtime binder converts a late-bound compound assignment's result back explicitly.
    const converted =
      operation.kind === 'late' && !isDynamicType(target.type)
        ? this.convert(operation, target.type, node, 'explicit')
        : this.implicitConversionOf(operation, target.type) || operation.kind !== 'binary'
          ? this.convert(operation, target.type, node)
          : this.compoundConversion(operation, target.type, resolvedValue, node);
    return { kind: 'compoundAssign', target, operation: converted, type: target.type, row: node.row };
  }

  /** Binds `await operand` (C# spec §12.9.8), whose awaiter a `dynamic` operand finds only as it runs. */
  private bindAwait(node: Extract<Expression, { kind: 'await' }>, context: BindContext): BoundExpression {
    this.checkAwaitContext(node, context.fn);
    const operand = this.bindTypedValue(node.operand, context);
    if (operand.type.kind === 'void') this.error(node, 'CS4008', "void' を待機することができません");
    if (operand.type.kind === 'error' || operand.type.kind === 'void')
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    if (isDynamicType(operand.type)) return this.bindDynamicAwait(node, operand, context);
    return bindAwaitPattern(this, node, operand, context);
  }

  /** Reports an `await` where no await may be: those of checkAsyncContext, and an unsafe context (CS4004). */
  private checkAwaitContext(node: Extract<Expression, { kind: 'await' }>, fn: BindContext['fn']): void {
    if (!node.isLowered) this.checkAsyncContext(node, fn);
    this.reportUnsafeAwait(node);
  }

  /**
   * Reports an await, of an expression, `await using`, or `await foreach`, in a query clause (CS1995), outside an async
   * function (CS4032, CS4033, CS4034), in a `lock` (CS1996), or in a catch filter (CS7094).
   */
  protected checkAsyncContext(node: Position, fn: BindContext['fn']): void {
    if (fn.isQuery)
      this.error(
        node,
        'CS1995',
        "await' 演算子は、最初の 'from' 句の最初のコレクション式、または 'join' 句のコレクション式に含まれるクエリ式でのみ使用できます"
      );
    else if (!fn.method.isAsync) {
      if (fn.kind === 'lambda') {
        const what = fn.isAnonymousMethod ? '匿名メソッド' : 'ラムダ式';
        this.error(
          node,
          'CS4034',
          `await' 演算子は、非同期の ${what} でのみ使用できます。この ${what} を 'async' 修飾子でマークすることを検討してください。`
        );
      } else if (fn.method.returnType.kind === 'void')
        this.error(
          node,
          'CS4033',
          "await' 演算子は、非同期メソッド内でのみ使用できます。このメソッドに 'async' 修飾子を指定し、戻り値の型を 'Task' に変更することを検討してください。"
        );
      else
        this.error(
          node,
          'CS4032',
          `await' 演算子は、非同期メソッド内でのみ使用できます。このメソッドを 'async' 修飾子でマークし、戻り値の型を 'Task<${displayType(fn.method.returnType)}>' に変更することを検討してください。`
        );
    }
    if (fn.lockDepth > 0) this.error(node, 'CS1996', 'lock ステートメントの本体で待機することはできません');
    if (fn.filterDepth > 0) this.error(node, 'CS7094', 'catch 句のフィルター式を待機することはできません');
  }

  protected reportUnsafeAwait(node: Position & { awaitsUnsafely?: true }): void {
    if (node.awaitsUnsafely) this.error(node, 'CS4004', 'unsafe コンテキストで待機することはできません');
  }

  /** `await d` of a `dynamic` value, whose awaiter, `IsCompleted`, and `GetResult()` bind when they run. */
  private bindDynamicAwait(
    node: Extract<Expression, { kind: 'await' }>,
    operand: BoundExpression,
    context: BindContext
  ): BoundExpression {
    const { row } = node;
    const member = (name: string): Extract<Expression, { kind: 'memberAccess' }> => ({
      kind: 'memberAccess',
      target: this.lateOperand(0, node),
      name,
      typeArgs: undefined,
      nameRow: row,
      row,
      column: node.column,
    });
    const call = (name: string): Expression => ({
      kind: 'invocation',
      target: member(name),
      args: [],
      row,
      column: node.column,
    });
    const dynamicOperand: BoundExpression = { kind: 'compoundOperand', type: this.dynamicType, row };
    const options = { receiver: 0, isStatement: true };
    const getAwaiter = this.late(call('GetAwaiter'), [dynamicOperand], context, options);
    const isCompleted = this.convert(
      this.late(member('IsCompleted'), [dynamicOperand], context, { receiver: 0 }),
      this.boolType,
      node
    );
    const getResult = this.late(call('GetResult'), [dynamicOperand], context, options);
    return { kind: 'await', operand, getAwaiter, isCompleted, getResult, type: this.dynamicType, row };
  }

  /**
   * `List<>` outside `typeof` and `nameof`, which lacks its type arguments (CS0305) and goes on as the definition, so
   * that `List<>.Count` is also CS0120 as in Roslyn.
   */
  private bindUnboundGenericName(
    node: Extract<Expression, { kind: 'name' }>,
    arity: number,
    context: BindContext
  ): BindResult | undefined {
    const symbol = this.findTypeInScope(node.name, arity, context.fn.typeContext);
    if (!symbol) return undefined;
    this.construct(node, symbol, []);
    return { kind: 'typeRef', type: symbol.declaredType, row: node.row };
  }

  /** The type of `typeof`, where an unbound generic type (`List<>`) stands for its definition. */
  private typeofTarget(node: TypeNode, context: BindContext): Type {
    const type = this.unboundDefinition(node, context.fn.typeContext) ?? this.resolveType(node, context.fn.typeContext);
    // `dynamic` is `object` to the runtime, whose Type no `typeof` gives it (CS1962).
    if (isDynamicType(type)) {
      this.error(node, 'CS1962', '動的な型では typeof 演算子を使用できません');
      return ERROR_TYPE;
    }
    return type;
  }

  /**
   * The definition that a type name with an unbound generic part names, as `List<>`, `N.List<>`, or `Outer<>.Inner`,
   * a nested type of an unbound one being unbound as well; undefined for a name without one.
   */
  private unboundDefinition(node: TypeNode, typeContext: TypeContext): Type | undefined {
    if (node.kind === 'namedType' && node.unboundArity !== undefined)
      return this.findTypeInScope(node.name, node.unboundArity, typeContext)?.declaredType;
    if (node.kind === 'aliasQualifiedType' && node.unboundArity !== undefined)
      return this.resolveQualifiedType(node, typeContext);
    if (node.kind !== 'qualifiedType') return undefined;
    const outer = this.unboundDefinition(node.left, typeContext);
    if (outer?.kind === 'named' && !node.typeArgs) {
      const { nested } = this.findNestedType(outer, node.name, node.unboundArity ?? 0, typeContext);
      return nested?.symbol.declaredType;
    }
    return node.unboundArity === undefined ? undefined : this.resolveQualifiedType(node, typeContext);
  }

  /** `sizeof` of a type with a size the language defines (C# spec §23.6.9); others need an unsafe context. */
  private bindSizeof(node: Extract<Expression, { kind: 'sizeof' }>, context: BindContext): BoundExpression {
    const type = this.resolveType(node.type, context.fn.typeContext);
    const size = sizeOfType(type);
    if (size !== undefined) return this.constant(size, this.intType, node.row);
    // In unsafe code, sizeof gives any unmanaged type's size, as .NET lays it out.
    if (node.isUnsafe && type.kind === 'named' && (isPointerType(type) || isValueType(type))) {
      if (!isPointerType(type)) this.checkLayout(type, node, 'の sizeof');
      return this.constant(sizeOf(type), this.intType, node.row);
    }
    // The size of an `unmanaged` type parameter's argument is known only as the code runs, which sizes nothing here.
    if (node.isUnsafe && type.kind === 'typeParameter' && type.symbol.hasUnmanagedConstraint)
      this.unsupported(node, '型パラメーターの sizeof');
    if (type.kind !== 'error')
      this.error(
        node,
        'CS0233',
        `'${displayType(type)}' には定義済みのサイズが指定されていないため、sizeof は unsafe コンテキストでのみ使用できます`
      );
    return { kind: 'default', type: this.intType, row: node.row };
  }

  /** `__makeref(x)`, `__reftype(r)`, and `__refvalue(r, T)`, which make and read a `TypedReference`. */
  private bindTypedReference(
    node: Extract<Expression, { kind: 'makeRef' | 'refType' | 'refValue' }>,
    context: BindContext
  ): BoundExpression {
    const typedReference = namedType(this.library.typeNamed('System.TypedReference'));
    const row = node.row;
    if (node.kind === 'makeRef')
      return { kind: 'makeRef', target: this.bindLValue(node.operand, context, 'ref'), type: typedReference, row };
    const operand = this.bindAs(node.operand, typedReference, context);
    if (node.kind === 'refType')
      return { kind: 'refType', operand, type: namedType(this.library.typeNamed('System.Type')), row };
    if (node.type.kind === 'varType') {
      this.error(
        node.type,
        'CS0825',
        "コンテキスト キーワード 'var' は、ローカル変数宣言内またはスクリプト コード内でのみ有効です"
      );
      return { kind: 'default', type: ERROR_TYPE, row };
    }
    return { kind: 'refValue', operand, type: this.resolveType(node.type, context.fn.typeContext), row };
  }

  pointerTo(type: Type, position: Position | number): NamedType {
    this.checkLayout(type, position, 'へのポインター');
    return namedType(this.library.typeNamed('System.Runtime.CompilerServices.__Pointer', 1), [type]);
  }

  /** A fixed-size buffer, which a movable variable gives only to be indexed or fixed (CS1666). */
  protected fixedBufferAccess(access: BoundExpression, elementType: Type, position: Position): BoundExpression {
    if (!this.allowsMovableFixedBuffer && !isFixedVariable(access))
      this.error(
        position,
        'CS1666',
        'fixed でない式に含まれる固定サイズ バッファーは使用できません。fixed ステートメントを使用してください。'
      );
    return {
      kind: 'addressOf',
      target: access as BoundLValue,
      type: this.pointerTo(elementType, position),
      row: position.row,
    };
  }

  /** `*p`, the variable a pointer points to. */
  dereference(pointer: BoundExpression, position: Position): BoundExpression {
    if (pointer.type.kind === 'error') return { kind: 'default', type: ERROR_TYPE, row: position.row };
    if (!isPointerType(pointer.type)) {
      this.error(position, 'CS0193', '* または -> 演算子はポインターに対して使用してください');
      return { kind: 'default', type: ERROR_TYPE, row: position.row };
    }
    if (isVoidPointer(pointer.type)) {
      this.error(position, 'CS0242', '問題の操作は void ポインターで定義されていません');
      return { kind: 'default', type: ERROR_TYPE, row: position.row };
    }
    return { kind: 'deref', pointer, type: pointeeOf(pointer.type) as Type, row: position.row };
  }

  /**
   * `&x` of a variable, or of a method for a function pointer. Only a fixed variable (a local, or a field of a struct
   * that is one, or what a pointer points to) has an address outside a `fixed` statement's initializer (CS0212),
   * which takes the address of a movable one only (CS0213).
   */
  bindAddressOf(node: Extract<Expression, { kind: 'addressOf' }>, context: BindContext, inFixed: boolean): BindResult {
    if (!node.isUnsafe) this.reportOutsideUnsafe(node);
    const bound = this.bindExpression(node.operand, context);
    if (bound.kind === 'methodGroup') return { ...bound, isAddressOf: true };
    const value = this.toValue(bound, node.operand);
    if (value.type.kind === 'error') return { kind: 'default', type: ERROR_TYPE, row: node.row };
    if (holdingVariable(value).kind === 'implicitIndex') this.unsupported(node, IMPLICIT_INDEX_VARIABLE);
    if (!['local', 'field', 'staticField', 'element', 'deref'].includes(value.kind)) {
      this.error(node, 'CS0211', '式のアドレスを取得できません');
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    if (value.kind === 'local' && value.local.owner !== context.fn.method) {
      this.error(
        node,
        'CS1686',
        `ローカル '${value.local.name}' またはそのメンバーは、アドレスを与えることも、匿名メソッドまたはラムダ式の内部で使用されることもできません`
      );
    }
    // An iterator's locals live in its state machine's fields, which can move.
    if (value.kind === 'local' && context.fn.iteratorElementType !== undefined)
      this.error(node, 'CS9239', "'&' 演算子は、反復子メソッドのパラメーターまたはローカル変数では使用できません。");
    const isFixed = isFixedVariable(value);
    if (!isFixed && !inFixed)
      this.error(node, 'CS0212', 'fixed ステートメントの初期化子内の fixed でない式のアドレスのみを取得できます');
    if (isFixed && inFixed) {
      this.error(
        node,
        'CS0213',
        '既に fixed が使用されている式のアドレスを取得するために、fixed ステートメントを使用することはできません'
      );
      // The rejected address converts to no pointer, which would report it again.
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    return { kind: 'addressOf', target: value as BoundLValue, type: this.pointerTo(value.type, node), row: node.row };
  }

  /** A `stackalloc` that no pointer local takes as its initializer, which is then a Span of its elements. */
  private bindNestedStackalloc(node: Extract<Expression, { kind: 'stackalloc' }>, context: BindContext): Unbound {
    const bound = this.bindStackalloc(node, undefined, context) as Extract<BoundExpression, { kind: 'stackalloc' }>;
    return { kind: 'unbound', node, context, spanElement: bound.elementType, type: ERROR_TYPE, row: node.row };
  }

  /** Converts a Span's `stackalloc`, which only a pointer local's initializer makes a pointer (CS8346). */
  private convertNestedStackalloc(expression: Unbound, target: Type, report: boolean): undefined {
    if (!isPointerType(target)) return this.unsupported(expression.node, 'Span への `stackalloc`');
    if (report)
      this.error(
        expression.node,
        'CS8346',
        `型 '${displayType(expression.spanElement ?? ERROR_TYPE)}' の stackalloc 式を型 '${displayType(target)}' に変換することはできません。`
      );
    return undefined;
  }

  /** `stackalloc T[n]` or `stackalloc[] { ... }`, as a pointer to a new buffer of its elements. */
  bindStackalloc(
    node: Extract<Expression, { kind: 'stackalloc' }>,
    targetElement: Type | undefined,
    context: BindContext
  ): BoundExpression {
    const values = node.initializer?.map((value) => this.bindValue(value, context));
    let elementType = node.elementType ? this.resolveType(node.elementType, context.fn.typeContext) : targetElement;
    elementType ??= this.bestCommonType(values ?? []) ?? ERROR_TYPE;
    const element = elementType;
    const length = node.count
      ? this.bindAs(node.count, this.intType, context)
      : this.constant(values?.length ?? 0, this.intType, node.row);
    // A size beside an initializer must be a constant of the initializer's length, as an array creation's is.
    if (node.count && values) {
      if (length.kind !== 'constant') this.error(length.row, 'CS0150', '定数値が必要です');
      else if (Number(length.value) !== values.length)
        this.error(length.row, 'CS0847', `長さが '${Number(length.value)}' の配列初期化子が必要です`);
    }
    return {
      kind: 'stackalloc',
      elementType: element,
      length,
      values: values?.map((value, index) => this.convert(value, element, node.initializer?.[index] ?? node)),
      type: this.pointerTo(element, node),
      row: node.row,
    };
  }

  /** `new T(args)` of a library struct whose constructor takes exactly the arguments' types. */
  private libraryCreation(fullName: string, args: BoundExpression[], node: Position): BoundExpression {
    const type = namedType(this.library.typeNamed(fullName));
    const constructor = type.symbol.constructors.find(
      (candidate) =>
        candidate.parameters.length === args.length &&
        candidate.parameters.every((parameter, index) => sameType(parameter.type, args[index].type))
    );
    return { kind: 'new', constructor, objectType: type, args, initializer: undefined, type, row: node.row };
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one kind of receiver of the C# rule.
  /**
   * The argument of `a[i]` when C# lowers the access by the Index or Range it is (C# spec §12.8.12.3): a target with
   * a length and an int indexer or a slice method, and no indexer of its own that takes the Index or the Range.
   */
  // code-gauge-allow functionNcss -- The checks follow C#'s conditions for implicit Index and Range support in order: argument type, countable and sliceable target, and no indexer of its own.
  private implicitIndexArgument(
    target: BoundExpression,
    node: Extract<Expression, { kind: 'elementAccess' }>,
    context: BindContext,
    bound: BoundExpression | undefined
  ): { value: BoundExpression; isRange: boolean; isFaulty: boolean; countName: 'Length' | 'Count' } | undefined {
    const [arg] = node.args;
    // The runtime binder that a `dynamic` access binds by lowers no Index or Range.
    if (this.isLateBinding) return undefined;
    if (node.args.length !== 1 || arg.name || arg.modifier || target.type.kind === 'error') return undefined;
    const syntax = arg.value;
    const indexType = namedType(this.library.typeNamed('System.Index'));
    const rangeType = namedType(this.library.typeNamed('System.Range'));
    const isIndexOrRange = (type: Type): boolean => sameType(type, indexType) || sameType(type, rangeType);
    let isRangeSyntax = syntax.kind === 'range';
    // Any argument of type Index or Range takes the lowering, whatever its syntax.
    if (syntax.kind !== 'fromEnd' && syntax.kind !== 'range') {
      const peeked = bound ?? this.quietly(() => this.bindValue(syntax, context));
      if (!peeked || !isIndexOrRange(peeked.type)) return undefined;
      isRangeSyntax = sameType(peeked.type, rangeType);
    }
    // Without a length property and either a slice method or an int indexer, the access binds as written, which
    // reports the argument's type.
    const countName =
      target.type.kind === 'array' || specialOf(target.type) === 'string'
        ? 'Length'
        : this.countName(target.type, context);
    const isSliceable =
      target.type.kind === 'array' ||
      specialOf(target.type) === 'string' ||
      (countName !== undefined &&
        (isRangeSyntax
          ? this.hasIntSlice(target.type, context)
          : this.lookupIndexers(target.type, context.fn.typeContext).some(
              (indexer) =>
                indexer.property.parameters.length === 1 && specialOf(indexer.property.parameters[0].type) === 'int'
            )));
    if (!isSliceable || countName === undefined) return undefined;
    // A type whose own indexer takes the Index or the Range uses it.
    const indexers = target.type.kind === 'array' ? [] : this.lookupIndexers(target.type, context.fn.typeContext);
    if (
      indexers.some(
        (indexer) => indexer.property.parameters.length === 1 && isIndexOrRange(indexer.property.parameters[0].type)
      )
    )
      return undefined;
    if (bound) return { value: bound, isRange: isRangeSyntax, isFaulty: false, countName };
    const reported = this.diagnostics.length;
    // The lowering binds a written range's ends itself, so this binding, which only tells the argument's type, declares
    // its pattern and `out` variables in a scope of its own.
    const isWrittenRange = syntax.kind === 'range' && target.type.kind !== 'array';
    let value = this.bindValue(
      syntax,
      isWrittenRange ? { scope: new LocalScope(context.scope, context.fn), fn: context.fn } : context
    );
    const isFaulty = this.diagnostics.length > reported;
    // A faulty range is reported as it binds where it is written, as CS0128 for a name the block already declares.
    if (isWrittenRange && isFaulty) {
      this.diagnostics.length = reported;
      value = this.bindValue(syntax, context);
    }
    if (!isIndexOrRange(value.type)) return undefined;
    return { value, isRange: sameType(value.type, rangeType), isFaulty, countName };
  }

  /**
   * The property that counts a type for an implicit Index or Range: `Length`, else `Count`, either an instance `int`
   * returned by value with a getter the code may call, as Roslyn requires of a countable type.
   */
  private countName(type: Type, context: BindContext): 'Length' | 'Count' | undefined {
    return (['Length', 'Count'] as const).find((name) => {
      const found = this.lookupMember(type, name, context.fn.typeContext).found;
      if (found?.kind !== 'property') return false;
      const { property } = found;
      return (
        !property.isStatic &&
        property.returnsByRef === undefined &&
        !property.isRefReadonly &&
        property.getter !== undefined &&
        this.isAccessible(property.getter.access, property.owner, context.fn.typeContext, type) &&
        // The declared type, as .NET counts by no `T Length` that a base closes to `int`.
        specialOf(property.type) === 'int'
      );
    });
  }

  /** Whether a type has an instance `Slice` of two `int` values, which a range's lowering calls. */
  private hasIntSlice(type: Type, context: BindContext): boolean {
    const found = this.lookupMember(type, 'Slice', context.fn.typeContext, 0, true).found;
    return (
      found?.kind === 'methods' &&
      found.candidates.some(
        ({ method }) =>
          !method.isStatic &&
          method.parameters.length === 2 &&
          method.parameters.every((parameter) => parameter.refKind === undefined && specialOf(parameter.type) === 'int')
      )
    );
  }

  protected override bindIndexInitializerTarget(
    placeholder: BoundExpression,
    member: Extract<MemberInitializer, { kind: 'indexAssign' }>,
    context: BindContext
  ): BoundExpression {
    // `[^1] = v` (C# 13) indexes from the end of the object's member, as `x[^1]` does.
    const node: Extract<Expression, { kind: 'elementAccess' }> = {
      kind: 'elementAccess',
      target: { kind: 'this', row: member.row, column: member.column },
      args: member.args,
      row: member.row,
      column: member.column,
    };
    return (
      this.bindImplicitIndexOrRange(placeholder, node, context, undefined) ??
      this.bindElementAccess(placeholder, member.args, member, context)
    );
  }

  /**
   * Binds `x[^i]` and `x[a..b]` on a type without an indexer that takes an Index or a Range, by C# spec §12.8.12's
   * implicit support: the receiver and the index are evaluated once into hidden locals, and the access becomes
   * `x[i.GetOffset(x.Length)]` (or `Count`), and for a range `x.Slice(offset, length)`, `Substring` on a string, or
   * `RuntimeHelpers.GetSubArray` on an array.
   */
  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  private bindImplicitIndexOrRange(
    target: BoundExpression,
    node: Extract<Expression, { kind: 'elementAccess' }>,
    context: BindContext,
    bound: BoundExpression | undefined
  ): BoundExpression | undefined {
    const argument = this.implicitIndexArgument(target, node, context, bound);
    if (!argument) return undefined;
    const { value, isRange, countName: lengthName } = argument;
    // The lowering binds a written range's ends again, which would report the argument's errors twice.
    if (argument.isFaulty) return { kind: 'default', type: ERROR_TYPE, row: node.row };
    const scope = new LocalScope(context.scope, context.fn);
    const inner: BindContext = { scope, fn: context.fn };
    const locals: LocalSymbol[] = [];
    const setup: BoundExpression[] = [];
    const hold = (name: string, held: BoundExpression): Expression => {
      const local = new LocalSymbol(`\0${name}`, held.type, node.row, node.column);
      local.isHidden = true;
      context.fn.addLocal(local);
      scope.variables.set(local.name, local);
      locals.push(local);
      setup.push({
        kind: 'assign',
        target: { kind: 'local', local, type: held.type, row: node.row },
        value: held,
        type: held.type,
        row: node.row,
      });
      return { kind: 'name', name: local.name, typeArgs: undefined, row: node.row, column: node.column };
    };
    // A struct variable is held by reference, so that the indexer or Slice changes it rather than a copy.
    const holdByReference = (held: BoundExpression): Expression => {
      const local = new LocalSymbol('\0receiver', held.type, node.row, node.column);
      local.isHidden = true;
      local.isRefLocal = true;
      local.refKind = 'ref';
      context.fn.addLocal(local);
      scope.variables.set(local.name, local);
      locals.push(local);
      setup.push({ kind: 'refAssign', local, target: held as BoundLValue, type: held.type, row: node.row });
      return { kind: 'name', name: local.name, typeArgs: undefined, row: node.row, column: node.column };
    };
    const position = { row: node.row, column: node.column };
    const receiver = this.holdsByReference(target, node) ? holdByReference(target) : hold('receiver', target);
    const written = node.args[0].value;
    // Roslyn computes the offsets of a written `^e` or range from its int operands, without making an Index or a
    // Range, so a negative operand fails in the receiver's own check; an array's range still goes through a Range.
    const isWrittenIndex = !isRange && written.kind === 'fromEnd';
    const isWrittenRange = isRange && written.kind === 'range' && target.type.kind !== 'array';
    const index = isWrittenIndex || isWrittenRange ? undefined : hold('index', value);
    const member = (on: Expression, name: string): Expression => ({
      kind: 'memberAccess',
      target: on,
      name,
      typeArgs: undefined,
      nameRow: node.row,
      ...position,
    });
    const call = (callee: Expression, args: Expression[]): Expression => ({
      kind: 'invocation',
      target: callee,
      args: args.map((argument) => ({ name: undefined, modifier: undefined, value: argument, ...position })),
      ...position,
    });
    const isArray = target.type.kind === 'array';
    const isString = specialOf(target.type) === 'string';
    const minus = (left: Expression, right: Expression): Expression => ({
      kind: 'binary',
      operator: '-',
      left,
      right,
      operatorRow: node.row,
      ...position,
    });
    let access: BoundExpression;
    if (!isRange) {
      const offset =
        index === undefined
          ? minus(
              member(receiver, lengthName),
              // The operand as `^e` bound it, the first argument of its Index.
              hold('index', (value as Extract<BoundExpression, { kind: 'new' }>).args[0] as BoundExpression)
            )
          : call(member(index, 'GetOffset'), [member(receiver, lengthName)]);
      access = this.bindValue(
        {
          kind: 'elementAccess',
          target: receiver,
          args: [{ name: undefined, modifier: undefined, value: offset, ...position }],
          ...position,
        },
        inner
      );
    } else if (isArray) {
      const system: Expression = {
        kind: 'aliasQualified',
        alias: 'global',
        name: 'System',
        typeArgs: undefined,
        ...position,
      };
      const helpers = member(
        member(member(member(system, 'Runtime'), 'CompilerServices'), 'RuntimeHelpers'),
        'GetSubArray'
      );
      access = this.bindValue(call(helpers, [receiver, index as Expression]), inner);
    } else {
      // Roslyn computes both ends' offsets and passes their difference, leaving a reversed range to the slice method.
      const length = hold('length', this.bindValue(member(receiver, lengthName), inner));
      const endOffset = (end: Expression | undefined, missing: Expression): BoundExpression => {
        if (end === undefined) return this.bindValue(missing, inner);
        // The written ends bind where the access is, so their variables stay in scope after it.
        if (end.kind === 'fromEnd')
          return this.bindValue(minus(length, hold('operand', this.bindAs(end.operand, this.intType, context))), inner);
        const bound = this.bindValue(end, context);
        // An end held as an Index gives its offset as Index does.
        if (sameType(bound.type, namedType(this.library.typeNamed('System.Index'))))
          return this.bindValue(call(member(hold('end', bound), 'GetOffset'), [length]), inner);
        return bound;
      };
      const zero: Expression = {
        kind: 'literal',
        value: { type: 'int', value: 0n, suffix: '', text: '0' },
        ...position,
      };
      const start = hold(
        'start',
        index === undefined
          ? endOffset((written as { start: Expression | undefined }).start, zero)
          : this.bindValue(call(member(member(index, 'Start'), 'GetOffset'), [length]), inner)
      );
      const end = hold(
        'end',
        index === undefined
          ? endOffset((written as { end: Expression | undefined }).end, length)
          : this.bindValue(call(member(member(index, 'End'), 'GetOffset'), [length]), inner)
      );
      const difference: Expression = {
        kind: 'binary',
        operator: '-',
        left: end,
        right: start,
        operatorRow: node.row,
        ...position,
      };
      access = this.bindValue(call(member(receiver, isString ? 'Substring' : 'Slice'), [start, difference]), inner);
    }
    if (access.type.kind === 'error') return access;
    return { kind: 'implicitIndex', setup, access, locals, type: access.type, row: node.row };
  }

  /** Whether an implicit Index or Range holds its receiver by reference, as a struct variable; a `^` element has none. */
  private holdsByReference(target: BoundExpression, position: Position): boolean {
    if (!isValueType(target.type) || !isVariable(target, true)) return false;
    if (target.kind === 'implicitIndex') this.unsupported(position, IMPLICIT_INDEX_VARIABLE);
    return true;
  }

  /**
   * Binds a compound assignment or `++`/`--` to the target type's C# 14 instance operator (`void operator +=(T x)`),
   * which changes the target in place; the expression's value is the target afterwards.
   */
  private bindAssignmentOperator(
    operator: string,
    target: BoundLValue,
    values: BoundExpression[],
    row: number,
    context: BindContext
  ): BoundExpression | undefined {
    const name = ASSIGNMENT_OPERATOR_NAMES[operator];
    const type = target.type;
    if (!name || type.kind !== 'named' || type.symbol.special !== undefined) return undefined;
    // An instance operator changes its target in place, which C# 14 offers to a variable only, of a class or struct.
    if (!isVariable(target as BoundExpression, false)) return undefined;
    const find = (candidateName: string): MethodCandidate[] => {
      const own = this.lookupOperators(type, candidateName).filter((candidate) => !candidate.method.isStatic);
      return own.length > 0 ? own : this.lookupExtensionAssignmentOperators(type, candidateName);
    };
    const checkedCandidates = this.checkedContext ? find(checkedOperatorName(name)) : [];
    const candidates = checkedCandidates.length > 0 ? checkedCandidates : find(name);
    if (candidates.length === 0) return undefined;
    // A target with operands, as `a[i++]`, is evaluated once and held by reference for the call and the result.
    const held = this.holdTargetByReference(target, row, context);
    if (held) target = held.target;
    const args: ArgumentInfo[] = values.map((value) => ({
      expression: value,
      name: undefined,
      refKind: undefined,
      row,
      target: undefined,
    }));
    // An extension block's operator takes the target as its receiver argument, by reference for a `ref` receiver.
    const isExtension = candidates[0].method.extensionAssignmentOf !== undefined;
    const receiver: ArgumentInfo = {
      expression: target as BoundExpression,
      name: undefined,
      refKind: undefined,
      row,
      target,
      isReceiver: true,
    };
    // When no instance operator applies, the assignment uses the binary operator, as `b += other` does.
    const saved = this.diagnostics.length;
    const resolved = this.resolveCall(candidates, isExtension ? [receiver, ...args] : args, undefined, row, {
      name,
      kind: 'operator',
      isExtension,
    });
    if (!resolved) {
      this.diagnostics.length = saved;
      return undefined;
    }
    const { method } = resolved.candidate;
    const call: BoundExpression = {
      kind: 'call',
      method,
      receiver: isExtension ? undefined : (target as BoundExpression),
      args: resolved.args,
      typeArgs: resolved.typeArgs,
      owner: resolved.candidate.owner,
      isVirtual: method.isVirtual || method.isAbstract,
      type: VOID_TYPE,
      row,
    };
    return {
      kind: 'sequence',
      locals: held ? [held.local] : [],
      sideEffects: held ? [held.bind, call] : [call],
      value: target as BoundExpression,
      type,
      row,
    };
  }

  /** A variable with operands held by a hidden ref local, which the binding of it evaluates once. */
  private holdTargetByReference(
    target: BoundLValue,
    row: number,
    context: BindContext
  ): { local: LocalSymbol; bind: BoundExpression; target: BoundLValue } | undefined {
    if (variableOperands(target).length === 0) return undefined;
    const local = new LocalSymbol('\0target', target.type, row, 0);
    local.isHidden = true;
    local.isRefLocal = true;
    local.refKind = 'ref';
    context.fn.addLocal(local);
    return {
      local,
      bind: { kind: 'refAssign', local, target, type: target.type, row },
      target: { kind: 'local', local, type: target.type, row },
    };
  }

  /** `b += 1` on a byte converts the int result back explicitly, which C# allows when the operand converts implicitly. */
  private compoundConversion(
    operation: BoundExpression,
    type: Type,
    value: BoundExpression,
    node: Position
  ): BoundExpression {
    if (
      this.conversions.explicit(operation.type, type) &&
      (this.implicitConversionOf(value, type) ||
        ['<<', '>>', '>>>'].includes((operation as { operator?: string }).operator ?? ''))
    ) {
      return this.convert(operation, type, node, 'explicit');
    }
    // A constant that the target cannot hold, as in `s += 70000` for a short, is what Roslyn reports (CS0031).
    if (value.kind === 'constant' && this.conversions.explicit(operation.type, type)) {
      this.convert(value, type, node);
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    return this.convert(operation, type, node);
  }

  private bindCoalesceAssignment(node: Extract<Expression, { kind: 'assign' }>, context: BindContext): BoundExpression {
    const target = this.bindLValue(node.target, context, 'compound');
    const underlying = nullableUnderlying(target.type);
    if (
      !underlying &&
      !this.isReference(target.type) &&
      target.type.kind !== 'typeParameter' &&
      target.type.kind !== 'error'
    ) {
      this.error(
        node,
        'CS0019',
        `演算子 '??=' を '${displayType(target.type)}' と '${displayType(this.bindValue(node.value, context).type)}' 型のオペランドに適用することはできません`
      );
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    const value = this.bindAllowingThrow(node.value, context);
    const operand: BoundExpression = { kind: 'compoundOperand', type: target.type, row: node.row };
    // `a ??= b` on a nullable `a` has the underlying type when `b` converts to it, and the nullable type otherwise, as
    // for `int? b` or `null` (C# spec §12.22.1).
    const isUnderlying =
      underlying !== undefined &&
      (value.kind === 'throw' || this.implicitConversionOf(value, underlying) !== undefined);
    const resultType = isUnderlying ? (underlying as Type) : target.type;
    const right = value.kind === 'throw' ? value : this.convert(value, resultType, node);
    const coalesce: BoundExpression = {
      kind: 'coalesce',
      left: operand,
      right: isUnderlying ? this.convert(right, target.type, node) : right,
      unwrapLeft: false,
      type: target.type,
      row: node.row,
    };
    return { kind: 'compoundAssign', target, operation: coalesce, type: resultType, row: node.row };
  }

  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private bindIncrement(node: Extract<Expression, { kind: 'increment' }>, context: BindContext): BoundExpression {
    const readonlyRef = node.operand.kind === 'name' ? context.scope.lookup(node.operand.name)?.local : undefined;
    if (readonlyRef?.isRefLocal && readonlyRef.refKind === 'in' && !readonlyRef.isReadonly) {
      this.error(
        node,
        'CS1059',
        'インクリメント演算子またはデクリメント演算子のオペランドには、変数、プロパティ、またはインデクサーを指定してください'
      );
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    if (node.operand.kind === 'memberAccess' || node.operand.kind === 'elementAccess') {
      const probe = this.quietly(() => this.bindExpression(node.operand, context));
      if (probe?.kind === 'late') {
        const late = this.bindExpression(node.operand, context) as Extract<BoundExpression, { kind: 'late' }>;
        return this.late({ ...node, operand: late.syntax }, late.operands, context, { receiver: 0, isStatement: true });
      }
    }
    const target = this.bindLValue(node.operand, context, 'compound');
    if (target.type.kind === 'error') return { kind: 'default', type: ERROR_TYPE, row: node.row };
    if (isDynamicType(target.type)) {
      // The runtime binder applies `++` or `--` to the value's own type, as a char stays a char.
      const operand: BoundExpression = { kind: 'compoundOperand', type: target.type, row: node.row };
      const operation = this.late({ ...node, prefix: true, operand: this.lateOperand(0, node) }, [operand], context);
      return { kind: 'increment', target, isPrefix: node.prefix, operation, type: target.type, row: node.row };
    }
    const operand: BoundExpression = { kind: 'compoundOperand', type: target.type, row: node.row };
    const underlying = nullableUnderlying(target.type) ?? target.type;
    const special = specialOf(underlying);
    const isNumericTarget = (special !== undefined && isNumeric(underlying)) || isEnum(underlying);
    let operation: BoundExpression;
    if (isPointerType(target.type))
      operation = this.bindBinary(
        node.operator === '++' ? '+' : '-',
        operand,
        this.constant(1, this.intType, node.row),
        node.row
      );
    else if (isNumericTarget) {
      operation = {
        kind: 'unary',
        operator: node.operator,
        operand,
        operandKind: (isEnum(underlying) ? 'enum' : special) as never,
        isLifted: nullableUnderlying(target.type) !== undefined,
        type: target.type,
        row: node.row,
      };
    } else {
      // A postfix `x++` whose value is used needs the value before the change, which an instance operator lacks.
      const instanceOperator =
        node.prefix || this.unusedValue === node
          ? this.bindAssignmentOperator(node.operator, target, [], node.row, context)
          : undefined;
      if (instanceOperator) return instanceOperator;
      const userDefined = this.bindUnary(node.operator, operand, node.row);
      if (userDefined.type.kind === 'error') return userDefined;
      operation = this.convert(userDefined, target.type, node);
    }
    return { kind: 'increment', target, isPrefix: node.prefix, operation, type: target.type, row: node.row };
  }

  /** Binds `(a, b) = value`, deconstructing a tuple or a value with a `Deconstruct` method. */
  private bindDeconstructionAssignment(
    node: Extract<Expression, { kind: 'assign' }>,
    context: BindContext
  ): BoundExpression {
    const target = node.target as Extract<Expression, { kind: 'tuple' }>;
    const targetTypes = this.quietly(() => this.deconstructTargetTypes(target, context)) ?? [];
    const value = this.deconstructedValue(node.value, context, targetTypes);
    if (!value) this.reportTypelessTargets(target, context);
    const valueType = value?.type ?? ERROR_TYPE;
    const targets = this.bindDeconstructTargets(target, valueType, value, context, node);
    return {
      kind: 'deconstructAssign',
      targets,
      value: !value || value.kind === 'unbound' ? { kind: 'default', type: ERROR_TYPE, row: node.row } : value,
      type: valueType,
      row: node.row,
    };
  }

  /**
   * Binds the value a deconstruction takes apart. A tuple literal's elements convert to the types of their targets
   * where the targets have them, as in `(x, s) = (1, null)`, and otherwise need types of their own; undefined for a
   * value without a type, as `var (a, b) = default` (CS8131), or a tuple literal that some element leaves without
   * one, as `var (a, b) = (null, 1)`, whose targets the caller reports.
   */
  protected deconstructedValue(
    node: Expression,
    context: BindContext,
    targets: DeconstructTargets = []
  ): BoundExpression | undefined {
    const value = this.bindValue(node, context);
    if (value.kind === 'unbound' && value.node.kind === 'tuple') {
      const type = this.mergedTupleType(value.node, targets, context);
      if (!type) return undefined;
      if (type.kind === 'error') return { kind: 'default', type: ERROR_TYPE, row: node.row };
      return this.convert(value, type, node);
    }
    if (!this.isTypelessInDeconstruction(value)) return this.typedValue(value, node);
    if (value.kind === 'unbound' && value.node.kind !== 'lambda' && !value.methodGroup)
      this.reportWithoutNaturalType(value, node);
    this.error(node, 'CS8131', '分解の代入には、右側の型を持つ式が必要です。');
    return undefined;
  }

  /**
   * The type a tuple literal takes from the targets it is deconstructed into, each element its target's type or else
   * its own, or undefined when an element has neither: Roslyn's merged tuple type, which counts a lambda, `null`, or
   * `default` as typeless even where it has a natural type.
   */
  private mergedTupleType(
    node: Extract<Expression, { kind: 'tuple' }>,
    targets: DeconstructTargets,
    context: BindContext
  ): Type | undefined {
    const types = node.elements.map((element, index) => this.mergedElementType(element.value, targets[index], context));
    if (types.includes(undefined)) return undefined;
    const known = types as Type[];
    return known.some((type) => type.kind === 'error')
      ? ERROR_TYPE
      : this.withoutDynamicArgument(this.tupleType(known), node);
  }

  /** The type of one element of a deconstructed tuple literal, or undefined when it leaves no type. */
  private mergedElementType(
    value: Expression,
    target: DeconstructTargets[number] | undefined,
    context: BindContext
  ): Type | undefined {
    if (target && !Array.isArray(target) && target.kind !== 'error') return target;
    if (value.kind === 'tuple' && value.elements.length >= 2)
      return this.mergedTupleType(value, Array.isArray(target) ? target : [], context);
    const bound = this.quietly(() => this.bindValue(value, context));
    if (bound && this.isTypelessInDeconstruction(bound)) return undefined;
    const typed = this.quietly(() => this.bindTypedValue(value, context));
    if (typed && typed.type.kind !== 'error') return typed.type;
    return this.bindTypedValue(value, context).type;
  }

  private isTypelessInDeconstruction(value: BoundExpression): boolean {
    if (value.kind !== 'unbound') return value.type.kind === 'null';
    return value.node.kind === 'lambda' || value.methodGroup !== undefined || !this.naturalTypeOf(value);
  }

  /** The types of the targets of `(a, (b, c)) = value`, each undefined where a target takes the value's. */
  private deconstructTargetTypes(
    syntax: Extract<Expression, { kind: 'tuple' }>,
    context: BindContext
  ): DeconstructTargets {
    return syntax.elements.map(({ value }) => {
      if (value.kind === 'tuple') return this.deconstructTargetTypes(value, context);
      if (value.kind === 'declaration')
        return value.type.kind === 'varType' ? undefined : this.resolveType(value.type, context.fn.typeContext);
      if (value.kind === 'name' && value.name === '_' && !context.scope.lookup('_')) return;
      return this.bindLValue(value, context, 'assign').type;
    });
  }

  /** Reports each target of `(a, var b) = (null, 1)` that takes its type from a value that leaves it without one. */
  private reportTypelessTargets(syntax: Extract<Expression, { kind: 'tuple' }>, context: BindContext): void {
    for (const { value } of syntax.elements) {
      if (value.kind === 'tuple') this.reportTypelessTargets(value, context);
      else if (value.kind === 'declaration' && value.type.kind === 'varType')
        this.reportTypelessDesignation(value.designation);
      else if (value.kind === 'name' && value.name === '_' && !context.scope.lookup('_'))
        this.reportTypelessDesignation({ ...value, kind: 'discard' });
    }
  }

  /** Reports each variable of `var (a, b) = (null, 1)`, which a value that leaves it without a type cannot type. */
  protected reportTypelessDesignation(designation: Designation): void {
    if (designation.kind === 'parenthesized') {
      for (const element of designation.elements) this.reportTypelessDesignation(element);
      return;
    }
    if (designation.kind === 'single' && designation.type) return;
    const name = designation.kind === 'single' ? designation.name : '_';
    this.error(designation, 'CS8130', `暗黙的に型指定された分解変数 '${name}' の型を推論できません。`);
    if (designation.kind === 'discard')
      this.error(designation, 'CS8183', '暗黙的に型指定された破棄の型を推論できません。');
  }

  private bindDeconstructTargets(
    node: Extract<Expression, { kind: 'tuple' }>,
    type: Type,
    value: BoundExpression | undefined,
    context: BindContext,
    position: Position
  ): BoundDeconstructTarget {
    const count = node.elements.length;
    const { elementTypes, deconstruct } = this.deconstructionOf(type, count, value, position, context);
    const elements = node.elements.map((element, index): BoundDeconstructTarget => {
      const elementType = elementTypes[index] ?? ERROR_TYPE;
      const syntax = element.value;
      if (syntax.kind === 'tuple') return this.bindDeconstructTargets(syntax, elementType, undefined, context, syntax);
      if (syntax.kind === 'declaration')
        return this.declareDeconstructed(
          syntax.designation,
          syntax.type.kind === 'varType' ? undefined : this.resolveType(syntax.type, context.fn.typeContext),
          elementType,
          context
        );
      if (syntax.kind === 'name' && syntax.name === '_' && !context.scope.lookup('_'))
        return { kind: 'single', target: undefined, conversion: undefined };
      const target = this.bindLValue(syntax, context, 'assign');
      const conversion = this.convert(
        { kind: 'compoundOperand', type: elementType, row: syntax.row },
        target.type,
        syntax
      );
      return { kind: 'single', target, conversion };
    });
    return { kind: 'nested', elements, deconstruct, elementTypes };
  }

  /** Declares the variables of `var (a, b) = value` or `(int a, var b) = value`. */
  declareDeconstructed(
    designation: Designation,
    declaredType: Type | undefined,
    elementType: Type,
    context: BindContext
  ): BoundDeconstructTarget {
    if (designation.kind === 'discard') return { kind: 'single', target: undefined, conversion: undefined };
    if (designation.kind === 'parenthesized') {
      const { elementTypes, deconstruct } = this.deconstructionOf(
        elementType,
        designation.elements.length,
        undefined,
        designation,
        context
      );
      return {
        kind: 'nested',
        elements: designation.elements.map((element, index) => {
          const inner = elementTypes[index];
          if (!inner && elementType.kind !== 'error' && !declaredType && element.kind === 'single' && !element.type) {
            this.error(element, 'CS8130', `暗黙的に型指定された分解変数 '${element.name}' の型を推論できません。`);
          }
          return this.declareDeconstructed(element, declaredType, inner ?? ERROR_TYPE, context);
        }),
        deconstruct,
        elementTypes,
      };
    }
    const type = designation.type
      ? this.resolveType(designation.type, context.fn.typeContext)
      : (declaredType ?? elementType);
    const local = this.declareLocal(designation.name, type, designation, context);
    const target: BoundLValue = { kind: 'local', local, type, row: designation.row };
    return {
      kind: 'single',
      target,
      conversion: this.convert({ kind: 'compoundOperand', type: elementType, row: designation.row }, type, designation),
    };
  }

  /**
   * The element types of a deconstruction: a tuple's elements, or the `out` parameters of a `Deconstruct` method, an
   * instance one or else an extension one in scope.
   */
  protected deconstructionOf(
    type: Type,
    count: number,
    value: BoundExpression | undefined,
    position: Position,
    context: BindContext
  ): { elementTypes: Type[]; deconstruct: BoundDeconstruct | undefined } {
    if (type.kind === 'error') return { elementTypes: [], deconstruct: undefined };
    if (type.kind === 'named' && specialOf(type) === 'valueTuple') {
      if (type.args.length !== count) {
        this.error(
          position,
          'CS8132',
          `'${type.args.length}' 要素のタプルを '${count}' 変数に分解することはできません。`
        );
        // Roslyn still types the variables that the tuple has elements for.
        return { elementTypes: type.args.slice(0, count), deconstruct: undefined };
      }
      return { elementTypes: type.args, deconstruct: undefined };
    }
    if (value?.kind === 'unbound' && value.node.kind === 'tuple') {
      this.unsupported(position, '型のないタプルの分解');
    }
    const { found } = this.lookupMember(type, 'Deconstruct', context.fn.typeContext);
    const candidate =
      found?.kind === 'methods'
        ? found.candidates.find(
            (option) =>
              option.method.parameters.length === count &&
              option.method.parameters.every((parameter) => parameter.refKind === 'out')
          )
        : undefined;
    if (candidate) {
      const substitution = substitutionOf(candidate.owner);
      return {
        elementTypes: candidate.method.parameters.map((parameter) => substitute(parameter.type, substitution)),
        deconstruct: { method: candidate.method, typeArgs: [] },
      };
    }
    const extensions = deconstructExtensions(type, this.lookupExtensionMethods('Deconstruct', context.fn.typeContext));
    const extension = extensions.length > 0 ? this.extensionDeconstruct(type, count, extensions, position) : undefined;
    if (extension) return extension;
    if (extensions.length === 0) {
      const missing = missingDeconstruct(displayType(type), count, found?.kind === 'methods');
      this.error(position, missing.code, missing.message);
    }
    this.error(
      position,
      'CS8129',
      `${count} out パラメーターと void 戻り値の型を持つ、型 '${displayType(type)}' の適切な分解インスタンスまたは拡張メソッドが見つかりませんでした。`
    );
    return { elementTypes: [], deconstruct: undefined };
  }

  /**
   * The extension `Deconstruct` that `value.Deconstruct(out var _, ...)` calls, which overload resolution chooses,
   * inferring type arguments from the value alone, and reports when none applies.
   */
  private extensionDeconstruct(
    type: Type,
    count: number,
    extensions: MethodCandidate[],
    position: Position
  ): { elementTypes: Type[]; deconstruct: BoundDeconstruct } | undefined {
    const resolved = this.resolvePatternExtension(type, extensions, count, position);
    if (!resolved) return undefined;
    const substitution = this.callSubstitution(resolved.candidate, resolved.typeArgs);
    const { method } = resolved.candidate;
    return {
      elementTypes: method.parameters.slice(1).map((parameter) => substitute(parameter.type, substitution)),
      deconstruct: { method, typeArgs: resolved.typeArgs },
    };
  }

  /**
   * The extension method among candidates that a pattern, as deconstruction's or foreach's (C# 9), calls on a value of
   * a type with `out var` arguments of a count, which overload resolution chooses and reports when none applies.
   */
  protected resolvePatternExtension(
    type: Type,
    extensions: MethodCandidate[],
    outCount: number,
    position: Position
  ): ResolvedCall | undefined {
    const { row } = position;
    const receiver: ArgumentInfo = {
      expression: { kind: 'compoundOperand', type, row },
      name: undefined,
      refKind: undefined,
      row,
      target: undefined,
      isReceiver: true,
    };
    const outs = Array.from({ length: outCount }, (): ArgumentInfo => ({
      expression: { kind: 'default', type: ERROR_TYPE, row },
      name: undefined,
      refKind: 'out',
      row,
      target: undefined,
      isOutVar: true,
      declareOut: (elementType) => ({ kind: 'discard', type: elementType, row }),
    }));
    const name = extensions[0]?.method.name ?? '';
    return this.resolveCall(extensions, [receiver, ...outs], undefined, row, {
      name,
      kind: 'method',
      isExtension: true,
    });
  }

  private readonly switchParts = new ScopeWeakMap<
    Expression,
    {
      scope: LocalScope;
      value: BoundExpression;
      arms: {
        pattern: BoundPattern;
        guard: BoundExpression | undefined;
        value: BoundExpression;
        locals: LocalSymbol[];
        row: number;
        syntax: Expression;
      }[];
    }
  >();

  /** Binds `value switch { ... }`, with the natural type of its arms or the target type. */
  protected bindSwitchExpression(
    node: Extract<Expression, { kind: 'switch' }>,
    context: BindContext,
    target: Type | undefined
  ): BoundExpression | undefined {
    // A switch without a natural type binds again once its target is known, reusing its parts so that the variables
    // its patterns declare are declared once (see bindConditional).
    let parts = this.switchParts.get(node);
    if (parts?.scope !== context.scope) {
      const value = this.bindTypedValue(node.value, context);
      const handled: Space = [];
      const arms = node.arms.map((arm) => {
        const scope = new LocalScope(context.scope, context.fn);
        const armContext: BindContext = { scope, fn: context.fn };
        const pattern = this.bindPatternOn(arm.pattern, value, armContext);
        const guard = arm.guard ? this.bindAs(arm.guard, this.boolType, armContext) : undefined;
        if (value.type.kind !== 'error') this.checkArmReachable(handled, { pattern, guard }, arm.pattern);
        const result = this.bindAllowingThrow(arm.value, armContext);
        return { pattern, guard, value: result, locals: scope.locals, row: arm.row, syntax: arm.value };
      });
      parts = { scope: context.scope, value, arms };
      this.switchParts.set(node, parts);
    }
    const { value, arms } = parts;
    if (arms.length === 0) {
      this.error(node, 'CS8506', 'switch 式に最適な型が見つかりませんでした。');
      return { kind: 'default', type: ERROR_TYPE, row: node.row };
    }
    const type = target ?? this.bestCommonType(arms.map((arm) => arm.value));
    // Without a natural type the switch converts its arms to its target (C# spec §12.11), which a later binding knows.
    if (!type) return undefined;
    return {
      kind: 'switch',
      value,
      arms: arms.map((arm) => ({
        pattern: arm.pattern,
        guard: arm.guard,
        value: arm.value.kind === 'throw' ? arm.value : this.convert(arm.value, type, arm.syntax),
        locals: arm.locals,
        row: arm.row,
      })),
      type,
      row: node.row,
    };
  }

  protected defaultArgument(parameter: ParameterSymbol, type: Type, row: number): BoundExpression {
    if (parameter.defaultValue) {
      const value = parameter.defaultValue.value;
      return value === undefined ? this.defaultValue(type, row) : this.constant(value, type, row);
    }
    if (parameter.defaultSyntax) {
      const bound = this.bindParameterDefault(parameter, type);
      return { ...bound, row };
    }
    return this.defaultValue(type, row);
  }

  /** Binds a parameter's default value, which must be a constant, `default`, or `new S()` of a value type. */
  protected abstract bindParameterDefault(parameter: ParameterSymbol, type: Type): BoundExpression;

  protected isReferenceTypeOrArray(type: Type): boolean {
    return isReferenceType(type) || type.kind === 'array';
  }

  protected isFieldOf(field: FieldSymbol, type: Type): boolean {
    return type.kind === 'named' && field.owner === type.symbol;
  }
}

/** The name a tuple element or an anonymous type member takes from its expression: `x` from `x`, `Name` from `p.Name`. */
function inferredTupleName(expression: Expression): string | undefined {
  if (expression.kind === 'name' && !expression.typeArgs) return expression.name;
  if (expression.kind === 'memberAccess' && !expression.typeArgs) return expression.name;
  if (expression.kind === 'conditionalAccess') return inferredTupleName(expression.access);
  return undefined;
}

export { isNonValue };

/** How Roslyn names a conditional branch's type, a branch without one by what it is. */
function branchTypeText(branch: BoundExpression | undefined): string {
  if (!branch || branch.type.kind === 'null') return '<null>';
  if (branch.kind !== 'unbound') return displayType(branch.type);
  if (branch.methodGroup) return 'メソッド グループ';
  return TYPELESS_NAMES[branch.node.kind] ?? '<null>';
}

const TYPELESS_NAMES: Partial<Record<Expression['kind'], string>> = {
  default: 'default',
  lambda: 'ラムダ式',
  implicitNew: 'new()',
  collection: 'コレクション式',
};

function isTypelessConditional(value: BoundExpression): boolean {
  return value.kind === 'unbound' && value.node.kind === 'conditional';
}

function isStringValue(value: BoundExpression): boolean {
  return value.kind !== 'unbound' && value.type.kind === 'named' && value.type.symbol.special === 'string';
}

function sizeOfType(type: Type): number | undefined {
  if (type.kind !== 'named') return undefined;
  const special = type.symbol.kind === 'enum' ? type.symbol.enumUnderlying?.symbol.special : type.symbol.special;
  return special ? PRIMITIVE_SIZES[special] : undefined;
}

/** Whether one argument may call a method of the parameters. */
function takesOneArgument(parameters: readonly ParameterSymbol[]): boolean {
  return parameters.length > 0 && parameters.slice(1).every(isOptionalParameter);
}

/** Whether a call may leave out a parameter's argument: an optional parameter's or a `params` one's. */
function isOptionalParameter(parameter: ParameterSymbol): boolean {
  return parameter.defaultValue !== undefined || parameter.defaultSyntax !== undefined || parameter.isParams;
}

/** The interpolated strings of a `+` chain made of them only, from left to right, or undefined for another expression. */
function interpolatedChain(node: Expression): Extract<Expression, { kind: 'interpolated' }>[] | undefined {
  if (node.kind === 'interpolated') return [node];
  if (node.kind !== 'binary' || node.operator !== '+') return undefined;
  const left = interpolatedChain(node.left);
  const right = left && interpolatedChain(node.right);
  return left && right ? [...left, ...right] : undefined;
}

/** Whether a class has a lone public constructor that needs arguments, which a collection cannot be created by. */
function needsConstructorArguments(type: Type): boolean {
  if (type.kind !== 'named' || type.symbol.kind !== 'class') return false;
  const constructors = type.symbol.constructors.filter((constructor) => constructor.access === 'public');
  return constructors.length === 1 && !constructors[0].parameters.every(isOptionalParameter);
}

/**
 * Whether a collection expression could target a class or struct, one that is not abstract and is enumerable, which
 * outside the library collection types the grader lists is unavailable rather than not constructible (CS9174).
 */
function isConstructible(target: NamedType): boolean {
  const { symbol } = target;
  if ((symbol.kind !== 'class' && symbol.kind !== 'struct') || symbol.isAbstract) return false;
  return allInterfacesOf(target, () => []).some(
    (face) =>
      face.symbol.fullName === 'System.Collections.Generic.IEnumerable`1' ||
      face.symbol.fullName === 'System.Collections.IEnumerable'
  );
}

/** Whether an operand has a type the program declares, whose own operators come before predefined ones. */
function isUserTyped(operand: BoundExpression): boolean {
  return (
    operand.kind !== 'unbound' &&
    operand.type.kind === 'named' &&
    !operand.type.symbol.isLibrary &&
    !isDynamicType(operand.type)
  );
}

/** The variable that a value lives in, through the struct fields it is in, as `&a[^1].X` points into `a[^1]`. */
function holdingVariable(value: BoundExpression): BoundExpression {
  let current = value;
  while (current.kind === 'field' && isValueType(current.receiver.type)) current = current.receiver;
  return current;
}
