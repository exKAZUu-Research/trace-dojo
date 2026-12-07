import type { Designation, Expression, Pattern, Position, Subpattern } from './ast';
import type { BoundDeconstruct, BoundExpression, BoundPattern, OperandKind, PatternMember } from './bound';
import { isEnum, isNumeric } from './conversions';
import type { BindContext } from './convertBinder';
import { ExpressionBinder } from './expressionBinder';
import { PatternSpaces, type Space } from './patternSpace';
import { LocalScope } from './scopes';
import {
  displayType,
  ERROR_TYPE,
  isDynamicType,
  LocalSymbol,
  type NamedType,
  nullableUnderlying,
  sameType,
  specialOf,
  substitute,
  substitutionOf,
  type Type,
} from './types';

/** Binds patterns, checking that each can match its input's type. */
export abstract class PatternBinder extends ExpressionBinder {
  /** The values of patterns, for the switch cases and arms that earlier ones handle. */
  protected readonly patternSpaces = new PatternSpaces((sub, sup) =>
    ['identity', 'reference', 'boxing'].includes(this.conversions.implicit(sub, sup) ?? '')
  );

  protected checkArmReachable(
    handled: Space,
    arm: { pattern: BoundPattern; guard: unknown },
    position: Position
  ): void {
    if (this.patternSpaces.isSubsumed(handled, arm.pattern))
      this.error(
        position,
        'CS8510',
        'このパターンには到達できません。これは、switch 式の以前のアームによって既に処理されたか、一致させることができません。'
      );
    if (!arm.guard) handled.push(...this.patternSpaces.under(arm.pattern));
  }

  // code-gauge-allow functionNcss -- One case per kind of pattern.
  bindPattern(pattern: Pattern, inputType: Type, context: BindContext): BoundPattern {
    switch (pattern.kind) {
      case 'constantPattern': {
        return this.bindConstantPattern(pattern, inputType, context);
      }
      case 'declarationPattern': {
        const type = this.resolveType(pattern.type, context.fn.typeContext);
        this.checkPatternType(type, inputType, pattern);
        return {
          kind: 'type',
          testType: type,
          local: this.patternVariable(pattern.designation, type, context),
          inputType,
        };
      }
      case 'typePattern': {
        const type = this.resolveType(pattern.type, context.fn.typeContext);
        this.checkPatternType(type, inputType, pattern);
        return { kind: 'type', testType: type, local: undefined, inputType };
      }
      case 'varPattern': {
        if (pattern.designation.kind === 'parenthesized')
          return this.bindVarDeconstruction(pattern.designation, inputType, context);
        return { kind: 'any', local: this.patternVariable(pattern.designation, inputType, context), inputType };
      }
      case 'discardPattern': {
        return { kind: 'any', local: undefined, inputType };
      }
      case 'relationalPattern': {
        return this.bindRelationalPattern(pattern, inputType, context);
      }
      case 'notPattern': {
        const saved = this.noPatternVariables;
        // Roslyn permits variables under `not` in an `is` pattern, as `if (o is not int i) return;` declares `i`.
        if (!this.isUnderIsPattern) this.noPatternVariables = true;
        try {
          return { kind: 'not', pattern: this.bindPattern(pattern.pattern, inputType, context), inputType };
        } finally {
          this.noPatternVariables = saved;
        }
      }
      case 'andPattern': {
        const left = this.bindPattern(pattern.left, inputType, context);
        const narrowed = this.narrowedType(left, inputType);
        return { kind: 'and', left, right: this.bindPattern(pattern.right, narrowed, context), inputType };
      }
      case 'orPattern': {
        const saved = this.noPatternVariables;
        this.noPatternVariables = true;
        try {
          return {
            kind: 'or',
            left: this.bindPattern(pattern.left, inputType, context),
            right: this.bindPattern(pattern.right, inputType, context),
            inputType,
          };
        } finally {
          this.noPatternVariables = saved;
        }
      }
      case 'recursivePattern': {
        return this.bindRecursivePattern(pattern, inputType, context);
      }
      case 'listPattern': {
        return this.bindListPattern(pattern, inputType, context);
      }
      case 'slicePattern': {
        this.error(
          pattern,
          'CS8980',
          'スライス パターンは、1 回限り、リスト パターン内で直接使用される可能性があります。'
        );
        return { kind: 'any', local: undefined, inputType };
      }
    }
  }

  /**
   * Binds a list pattern (C# spec §11.2.11): its input must be countable through `Length` or `Count` and indexable by
   * an int, and sliceable for a slice pattern with a pattern. The length, an element, and a slice are read through
   * hidden locals, which matching sets for each element in turn.
   */
  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  private bindListPattern(
    pattern: Extract<Pattern, { kind: 'listPattern' }>,
    inputType: Type,
    context: BindContext
  ): BoundPattern {
    const position = { row: pattern.row, column: pattern.column };
    const type = nullableUnderlying(inputType) ?? inputType;
    const scope = new LocalScope(context.scope, context.fn);
    const inner: BindContext = { scope, fn: context.fn };
    const hidden = (name: string, localType: Type): LocalSymbol => {
      const local = new LocalSymbol(`\0${name}`, localType, pattern.row, pattern.column);
      local.isHidden = true;
      context.fn.addLocal(local);
      scope.variables.set(local.name, local);
      return local;
    };
    const list = hidden('list', type);
    const index = hidden('index', this.intType);
    const start = hidden('start', this.intType);
    const end = hidden('end', this.intType);
    const name = (local: LocalSymbol): Expression => ({
      kind: 'name',
      name: local.name,
      typeArgs: undefined,
      ...position,
    });
    const member = (memberName: string): Expression => ({
      kind: 'memberAccess',
      target: name(list),
      name: memberName,
      typeArgs: undefined,
      nameRow: pattern.row,
      ...position,
    });
    const access = (value: Expression): Expression => ({
      kind: 'elementAccess',
      target: name(list),
      args: [{ name: undefined, modifier: undefined, value, ...position }],
      ...position,
    });
    const isCountable = (memberName: string): boolean => {
      const { found } = this.lookupMember(type, memberName, context.fn.typeContext);
      return found?.kind === 'property' && specialOf(found.property.type) === 'int';
    };
    const lengthName =
      type.kind === 'array' || isCountable('Length') ? 'Length' : isCountable('Count') ? 'Count' : undefined;
    if (!lengthName && type.kind !== 'error') {
      this.error(
        pattern,
        'CS8985',
        `リスト パターンは、型 '${displayType(type)}' の値には使用できません。適切な 'Length' または 'Count' プロパティが見つかりませんでした。`
      );
    }
    const length = lengthName
      ? this.bindValue(member(lengthName), inner)
      : { kind: 'default' as const, type: ERROR_TYPE, row: pattern.row };
    const element = this.bindValue(access(name(index)), inner);
    const slices = pattern.elements.filter((sub) => sub.kind === 'slicePattern');
    for (const extra of slices.slice(1))
      this.error(extra, 'CS8980', 'スライス パターンは、1 回限り、リスト パターン内で直接使用される可能性があります。');
    const sliceAt = pattern.elements.findIndex((sub) => sub.kind === 'slicePattern');
    const bindElements = (elements: Pattern[]): BoundPattern[] =>
      elements.filter((sub) => sub.kind !== 'slicePattern').map((sub) => this.bindPattern(sub, element.type, context));
    const before = bindElements(sliceAt === -1 ? pattern.elements : pattern.elements.slice(0, sliceAt));
    const sliceNode =
      sliceAt === -1 ? undefined : (pattern.elements[sliceAt] as Extract<Pattern, { kind: 'slicePattern' }>);
    let slice: Extract<BoundPattern, { kind: 'list' }>['slice'];
    if (sliceNode?.pattern) {
      const range: Expression = { kind: 'range', start: name(start), end: name(end), ...position };
      const value = this.bindValue(access(range), inner);
      slice = { value, pattern: this.bindPattern(sliceNode.pattern, value.type, context) };
    }
    const after = sliceAt === -1 ? [] : bindElements(pattern.elements.slice(sliceAt + 1));
    const local = pattern.designation ? this.patternVariable(pattern.designation, type, context) : undefined;
    return {
      kind: 'list',
      inputType,
      list,
      index,
      start,
      end,
      length,
      element,
      before,
      after,
      hasSlice: sliceAt !== -1,
      slice,
      local,
    };
  }

  /** Set inside `not` and `or`, where a pattern may not declare variables. */
  private noPatternVariables = false;

  private patternVariable(designation: Designation, type: Type, context: BindContext): LocalSymbol | undefined {
    if (designation.kind !== 'single') return undefined;
    if (this.noPatternVariables) {
      this.error(designation, 'CS8780', "'not' または 'or' パターン内で変数を宣言することはできません。");
      return undefined;
    }
    return this.declareLocal(designation.name, type, designation, context);
  }

  /** The type a pattern narrows its input to, which `and` passes to its right side. */
  private narrowedType(pattern: BoundPattern, inputType: Type): Type {
    if (pattern.kind === 'type') return pattern.testType;
    if (pattern.kind === 'recursive') return pattern.narrowedType;
    // `a and b` narrows to what `b` narrows its input to, which `a` has already narrowed.
    if (pattern.kind === 'and') return this.narrowedType(pattern.right, pattern.right.inputType);
    return inputType;
  }

  /** A pattern's value that is no constant: Roslyn names the type it expects unless the input is `object`. */
  private reportNotConstant(pattern: Position, inputType: Type): void {
    const target = nullableUnderlying(inputType) ?? inputType;
    if (specialOf(target) === 'object' || target.kind === 'typeParameter')
      this.error(pattern, 'CS0150', '定数値が必要です');
    else this.error(pattern, 'CS9135', `型 '${displayType(target)}' の定数値が必要です`);
  }

  private checkPatternType(type: Type, inputType: Type, position: Position): void {
    if (type.kind === 'error' || inputType.kind === 'error' || this.isTypeTestOperator) return;
    if (type.kind === 'named' && type.symbol.special === 'nullable') {
      this.error(
        position,
        'CS8116',
        `パターンで Null 許容型 '${displayType(type)}' を使用することはできません。代わりに基になる型 '${displayType(type.args[0])}' をご使用ください。`
      );
      return;
    }
    const input = nullableUnderlying(inputType) ?? inputType;
    if (!this.conversions.explicit(input, type) && !this.conversions.explicit(inputType, type)) {
      this.error(
        position,
        'CS8121',
        `種類 '${displayType(inputType)}' の式は、種類 '${displayType(type)}' のパターンで処理することができません。`
      );
    }
  }

  private bindConstantPattern(
    pattern: Extract<Pattern, { kind: 'constantPattern' }>,
    inputType: Type,
    context: BindContext
  ): BoundPattern {
    const bound = this.bindExpression(pattern.value, context);
    if (bound.kind === 'typeRef') {
      this.checkPatternType(bound.type, inputType, pattern);
      return { kind: 'type', testType: bound.type, local: undefined, inputType };
    }
    const value = this.toValue(bound, pattern);
    if (value.type.kind === 'null') {
      if (
        inputType.kind !== 'error' &&
        !this.isReference(inputType) &&
        !nullableUnderlying(inputType) &&
        inputType.kind !== 'typeParameter'
      ) {
        this.error(
          pattern,
          'CS0037',
          `Null 非許容の値型であるため、Null を '${displayType(inputType)}' に変換できません`
        );
      }
      return { kind: 'constant', value, inputType, type: inputType };
    }
    if (value.type.kind === 'error') return { kind: 'constant', value, inputType, type: ERROR_TYPE };
    if (value.kind !== 'constant') {
      this.reportNotConstant(pattern, inputType);
      return { kind: 'constant', value, inputType, type: ERROR_TYPE };
    }
    const target = nullableUnderlying(inputType) ?? inputType;
    // Against `object`, `dynamic`, an interface, or a type parameter, a constant tests the input's type and keeps its
    // own, so `(object)1 is 1` holds while `(object)1L is 1` does not.
    if (
      specialOf(target) === 'object' ||
      isDynamicType(target) ||
      target.kind === 'typeParameter' ||
      (target.kind === 'named' && target.symbol.kind === 'interface')
    ) {
      return { kind: 'constant', value, inputType, type: value.type };
    }
    // C# matches a span against a string constant by its characters, which a span's value comparison does not.
    if (
      target.kind === 'named' &&
      ['System.Span`1', 'System.ReadOnlySpan`1'].includes(target.symbol.fullName) &&
      specialOf(value.type) === 'string'
    )
      this.unsupported(pattern, `${displayType(target)} に対する文字列の定数パターン`);
    if (this.implicitConversionOf(value, target))
      return { kind: 'constant', value: this.convert(value, target, pattern), inputType, type: target };
    this.error(
      pattern,
      'CS0029',
      `型 '${displayType(value.type, true)}' を '${displayType(inputType, true)}' に暗黙的に変換できません`
    );
    return { kind: 'constant', value, inputType, type: ERROR_TYPE };
  }

  private bindRelationalPattern(
    pattern: Extract<Pattern, { kind: 'relationalPattern' }>,
    inputType: Type,
    context: BindContext
  ): BoundPattern {
    const value = this.bindValue(pattern.value, context);
    const target = nullableUnderlying(inputType) ?? inputType;
    if (value.type.kind === 'error' || target.kind === 'error')
      return { kind: 'relational', operator: pattern.operator, value, operandKind: 'int', inputType };
    if (value.kind !== 'constant') {
      this.reportNotConstant(pattern, inputType);
      return { kind: 'relational', operator: pattern.operator, value, operandKind: 'int', inputType };
    }
    const comparedType = isNumeric(target) || isEnum(target) ? target : value.type;
    if (!isNumeric(comparedType) && !isEnum(comparedType)) {
      this.error(
        pattern,
        'CS8781',
        `リレーショナル パターンは、'${displayType(comparedType)}' 型の値に使用することはできません。`
      );
      return { kind: 'relational', operator: pattern.operator, value, operandKind: 'int', inputType };
    }
    const converted = this.convert(value, comparedType, pattern);
    return {
      kind: 'relational',
      operator: pattern.operator,
      value: converted,
      operandKind: operandKindOf(comparedType),
      inputType,
    };
  }

  private bindVarDeconstruction(
    designation: Extract<Designation, { kind: 'parenthesized' }>,
    inputType: Type,
    context: BindContext
  ): BoundPattern {
    const { elementTypes, deconstruct } = this.deconstructionOf(
      inputType,
      designation.elements.length,
      undefined,
      designation,
      context
    );
    const positional = designation.elements.map((element, index): BoundPattern => {
      const type = elementTypes[index] ?? ERROR_TYPE;
      if (element.kind === 'parenthesized') return this.bindVarDeconstruction(element, type, context);
      return { kind: 'any', local: this.patternVariable(element, type, context), inputType: type };
    });
    return {
      kind: 'recursive',
      testType: undefined,
      inputType,
      narrowedType: inputType,
      deconstruct,
      isTuple: deconstruct === undefined,
      positional,
      properties: [],
      local: undefined,
    };
  }

  private bindRecursivePattern(
    pattern: Extract<Pattern, { kind: 'recursivePattern' }>,
    inputType: Type,
    context: BindContext
  ): BoundPattern {
    const testType = pattern.type ? this.resolveType(pattern.type, context.fn.typeContext) : undefined;
    if (testType) this.checkPatternType(testType, inputType, pattern);
    const narrowed = testType ?? nullableUnderlying(inputType) ?? inputType;
    let positional: BoundPattern[] = [];
    let deconstruct: BoundDeconstruct | undefined;
    let isTuple = false;
    // An `object` has no Deconstruct, so C# matches its positional pattern through ITuple, which tuples implement.
    const isITuple = pattern.positional !== undefined && specialOf(narrowed) === 'object';
    if (isITuple) {
      positional = (pattern.positional ?? []).map((sub) => this.bindPattern(sub.pattern, narrowed, context));
    } else if (pattern.positional) {
      const result = this.deconstructionOf(narrowed, pattern.positional.length, undefined, pattern, context);
      deconstruct = result.deconstruct;
      isTuple = deconstruct === undefined;
      positional = pattern.positional.map((sub, index) =>
        this.bindPattern(sub.pattern, result.elementTypes[index] ?? ERROR_TYPE, context)
      );
    }
    const properties = (pattern.properties ?? []).map((sub) => this.bindPropertySubpattern(sub, narrowed, context));
    const local = pattern.designation ? this.patternVariable(pattern.designation, narrowed, context) : undefined;
    return {
      kind: 'recursive',
      testType,
      inputType,
      narrowedType: narrowed,
      deconstruct,
      isTuple,
      isITuple,
      positional,
      properties,
      local,
    };
  }

  private bindPropertySubpattern(
    sub: Subpattern,
    type: Type,
    context: BindContext
  ): BoundPattern extends never ? never : Extract<BoundPattern, { kind: 'recursive' }>['properties'][number] {
    const members: PatternMember[] = [];
    const owners: NamedType[] = [];
    let current = type;
    for (const name of sub.names ?? []) {
      const read = this.subpatternMember(current, name, sub, context);
      if (!read) return { members: [], owners: [], pattern: this.bindPattern(sub.pattern, ERROR_TYPE, context) };
      members.push(read.member);
      owners.push(read.owner);
      current = read.type;
    }
    return { members, owners, pattern: this.bindPattern(sub.pattern, current, context) };
  }

  /**
   * A member that a property pattern reads of a value of a type, with its owner and type, or undefined after reporting
   * a name that names none.
   */
  private subpatternMember(
    current: Type,
    name: string,
    sub: Subpattern,
    context: BindContext
  ): { member: PatternMember; owner: NamedType; type: Type } | undefined {
    const { found, inaccessible } = this.lookupMember(current, name, context.fn.typeContext);
    const read = found ? undefined : this.extensionPropertyRead(current, name, sub, context);
    if (read) return { member: { read }, owner: current as NamedType, type: read.type };
    if (!found || (found.kind !== 'field' && found.kind !== 'property')) {
      if (inaccessible) this.reportInaccessible(inaccessible, sub);
      else this.error(sub, 'CS0117', `'${displayType(current)}' に '${name}' の定義がありません`);
      return undefined;
    }
    const member = found.kind === 'field' ? found.field : found.property;
    const memberType = substitute(member.type, substitutionOf(found.owner));
    // A pattern reads a property as any expression does, through its get accessor.
    if (found.kind === 'property') {
      const receiver: BoundExpression = { kind: 'default', type: current, row: sub.row };
      this.checkReadable(
        {
          kind: 'property',
          receiver,
          property: found.property,
          args: [],
          owner: found.owner,
          type: memberType,
          row: sub.row,
        },
        sub,
        context
      );
    }
    return { member, owner: found.owner, type: memberType };
  }

  /**
   * How a property pattern reads a C# 14 extension property of the matched value, if one of the name applies: as member
   * access reads it, through its extension block's getter.
   */
  private extensionPropertyRead(
    type: Type,
    name: string,
    sub: Subpattern,
    context: BindContext
  ): BoundExpression | undefined {
    if (this.lookupExtensionProperties(name, context.fn.typeContext).length === 0) return undefined;
    const value: BoundExpression = { kind: 'compoundOperand', type, row: sub.row };
    return this.toValue(this.bindInstanceMember(value, name, undefined, sub, context), sub);
  }

  /** Whether a pattern matches every value of its input type, which makes later cases unreachable. */
  isIrrefutable(pattern: BoundPattern, inputType: Type): boolean {
    switch (pattern.kind) {
      case 'any': {
        return true;
      }
      case 'type': {
        return !this.isReference(inputType) && !nullableUnderlying(inputType) && sameType(pattern.testType, inputType);
      }
      case 'or': {
        return this.isIrrefutable(pattern.left, inputType) || this.isIrrefutable(pattern.right, inputType);
      }
      case 'and': {
        return this.isIrrefutable(pattern.left, inputType) && this.isIrrefutable(pattern.right, inputType);
      }
      case 'recursive': {
        return (
          pattern.testType === undefined &&
          !this.isReference(inputType) &&
          !nullableUnderlying(inputType) &&
          pattern.positional.every((sub) => this.isIrrefutable(sub, sub.inputType)) &&
          pattern.properties.every((sub) => this.isIrrefutable(sub.pattern, sub.pattern.inputType))
        );
      }
      default: {
        return false;
      }
    }
  }

  /** The constant a pattern compares with, for duplicate case labels. */
  constantOfPattern(pattern: BoundPattern): BoundExpression | undefined {
    return pattern.kind === 'constant' && pattern.value.kind === 'constant' ? pattern.value : undefined;
  }
}

function operandKindOf(type: Type): OperandKind {
  if (isEnum(type)) return 'enum';
  const special = specialOf(type);
  if (
    special === 'uint' ||
    special === 'long' ||
    special === 'ulong' ||
    special === 'float' ||
    special === 'double' ||
    special === 'decimal'
  )
    return special;
  return 'int';
}
