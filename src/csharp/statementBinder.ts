import type {
  Block,
  Designation,
  Expression,
  MemberInitializer,
  MethodDeclaration,
  Position,
  Statement,
  SwitchLabel,
  SwitchSection,
  TypeNode,
  VariableDeclarator,
} from './ast';
import { markOverflowChecks, type TypeContext, unavailableDotnetNamespace } from './binderBase';
import type {
  BoundArgument,
  BoundBlock,
  BoundCatch,
  BoundExpression,
  BoundLValue,
  BoundMemberInit,
  BoundStatement,
  BoundSwitchSection,
  ForeachKind,
  StepKind,
} from './bound';
import { LabelSymbol } from './bound';
import { isEnum } from './conversions';
import type { BindContext } from './convertBinder';
import { constantText } from './convertBinder';
import { displayExtensionMember } from './declarations';
import type { RefTargetUse } from './expressionBinder';
import { discardResult } from './lambdaBinder';
import type { MemberLookup } from './lookup';
import { propertyDisplay } from './memberBinder';
import { operandsOf } from './operands';
import { PatternBinder } from './patternBinder';
import type { Space } from './patternSpace';
import { TRANSPARENT_PREFIX } from './queries';
import { depthOf, FunctionScope, LocalScope, type PendingSwitch } from './scopes';
// code-gauge-allow-file fileNcss -- The statementBinder module keeps one stage of the C# interpreter together.
import { anyStatement, isStatementSyntax } from './statementSearch';
import {
  displayMethod,
  displayType,
  displayTypeSymbol,
  ERROR_TYPE,
  type FieldSymbol,
  isDynamicType,
  isPointerType,
  isReferenceType,
  isRefLikeType,
  isValueType,
  LocalSymbol,
  MethodSymbol,
  type NamedType,
  namedType,
  narrowerContext,
  nullableUnderlying,
  outlives,
  type ParameterSymbol,
  pointeeOf,
  type PropertySymbol,
  refKeyword,
  type SafeContext,
  sameType,
  specialOf,
  substitute,
  substitutionOf,
  type Type,
  type TypeParameterSymbol,
  type TypeSymbol,
  VOID_TYPE,
} from './types';
import { isFixedBufferAccess, isFixedVariable, isVariable, referentDepth } from './variables';

/** A resource of `using`, with the call of a ref struct's `Dispose()` that disposes it without `IDisposable`. */
interface UsingResource {
  declaration: BoundStatement;
  local: LocalSymbol;
  patternDispose?: BoundExpression;
}

/** What the earlier labels of a switch have covered. */
interface SwitchLabelsSeen {
  constants: unknown[];
  hasDefault: boolean;
  /** The values that the earlier unguarded case labels surely match. */
  handled: Space;
}

/** The built-in types that have literals, which may be constants and which learners write down in a trace. */
const LITERAL_TYPES = new Set<string>([
  'bool',
  'char',
  'sbyte',
  'byte',
  'short',
  'ushort',
  'int',
  'uint',
  'long',
  'ulong',
  'float',
  'double',
  'decimal',
  'string',
]);

/** The modifiers a local function may have. */
const LOCAL_FUNCTION_MODIFIERS = new Set(['static', 'async', 'unsafe', 'extern']);

const YIELD_IN_FINALLY = 'finally 句の本体で生成することはできません';

/** Binds statements and the storage that assignments write. */
export abstract class StatementBinder extends PatternBinder {
  /** Binds a constant field's initializer once, detecting constants that depend on themselves. */
  protected abstract constantValueOf(field: FieldSymbol): unknown;

  protected constantField(field: FieldSymbol, type: Type, position: Position): BoundExpression {
    const value = this.constantValueOf(field);
    // In an enum's member initializers, its other members have its underlying type (C# spec §19.4).
    const shown = field.owner === this.enumMemberOwner ? (field.owner.enumUnderlying ?? type) : type;
    return { kind: 'constant', value, type: shown, row: position.row };
  }

  protected rejectUnavailableName(name: string, position: Position, context?: TypeContext): void {
    const simple = name.slice(name.lastIndexOf('.') + 1);
    const unavailable = this.unavailableType(name, simple, context) ?? unavailableDotnetNamespace(name.split('.'));
    if (unavailable) this.unsupported(position, unavailable);
  }

  /**
   * Rejects a ref local, or a variable of a ref struct type, that a program declares in an async function or an
   * iterator, which may hold it across an `await` or a `yield`; the temporaries the compiler declares are exempt.
   */
  protected rejectInSuspendable(local: LocalSymbol, position: Position, context: BindContext): void {
    const { fn } = context;
    if (!fn.method.isAsync && fn.iteratorElementType === undefined) return;
    if (local.isRefLocal || isRefLikeType(local.type))
      this.unsupported(position, '非同期メソッドと反復子での ref ローカルと ref 構造体の変数');
  }

  declareLocal(name: string, type: Type, position: Position, context: BindContext): LocalSymbol {
    const { scope } = context;
    if (scope.variables.has(name) || scope.localFunctions.has(name)) {
      this.error(
        position,
        'CS0128',
        `'${name}' という名前のローカル変数または関数はこのスコープで既に定義されています`
      );
    } else if (scope.isDeclaredOutside(name)) {
      this.error(
        position,
        'CS0136',
        `ローカルまたはパラメーター '${name}' は、その名前が外側のローカルのスコープでローカルやパラメーターの定義に使用されているため、このスコープでは宣言できません`
      );
    }
    const local = new LocalSymbol(name, type, position.row, position.column);
    this.rejectInSuspendable(local, position, context);
    local.scopeDepth = depthOf(scope);
    context.fn.addLocal(local);
    scope.variables.set(name, local);
    scope.locals.push(local);
    scope.declaredLater.delete(name);
    return local;
  }

  /**
   * Reports a change of a member of a struct that a read-only variable holds: CS8330 for an `in` parameter's member
   * passed by `ref` or `out`, CS8332 for one otherwise changed, and CS1654 for a readonly local's, such as a foreach
   * variable's.
   */
  private reportsReadonlyLocalMember(
    receiver: BoundExpression,
    position: Position,
    use: 'assign' | 'ref' | 'out' | 'compound' | 'initializer' = 'assign'
  ): boolean {
    let holder = receiver;
    while (holder.kind === 'field' && isValueType(holder.type)) holder = holder.receiver;
    if (holder.kind !== 'local' || !isValueType(holder.type)) return false;
    const { local } = holder;
    // A `ref readonly` local refers to a struct that it may not change, which Roslyn reports as for a value.
    if (local.refKind === 'in' && local.isRefLocal && use !== 'initializer') {
      this.reportNotAssignable(position, use);
      return true;
    }
    // An `in` or `ref readonly` parameter's struct is reported as a read-only variable's.
    if (local.refKind === 'in' && (use === 'ref' || use === 'out')) {
      this.error(
        position,
        'CS8330',
        `変数 '${local.name}' のメンバーは読み取り専用の変数であるため、ref 値としても out 値としても使用できません`
      );
      return true;
    }
    if (local.refKind === 'in' && use !== 'initializer') {
      this.error(
        position,
        'CS8332',
        `変数 のメンバーに割り当てることができません。'${local.name}' は読み取り専用変数であるため、ref 割り当ての右辺として使用することはできません。`
      );
      return true;
    }
    if (!local.isReadonly) return false;
    if (use === 'ref' || use === 'out')
      this.error(
        position,
        'CS1655',
        `'${local.name}' は '${local.readonlyReason}' であるため、そのフィールドを ref 値または out 値として使用することはできません`
      );
    else
      this.error(position, 'CS1654', `'${local.name}' のメンバーは '${local.readonlyReason}' であるため変更できません`);
    return true;
  }

  // code-gauge-allow functionNcss -- Each kind of storage has its own rule for assignment.
  // code-gauge-allow functionCognitiveComplexity -- One case per kind of bound expression that may be assigned, each with its own rule.
  checkAssignable(
    target: BoundExpression,
    position: Position,
    context: BindContext,
    use: 'assign' | 'ref' | 'out' | 'compound' | 'initializer'
  ): BoundLValue {
    switch (target.kind) {
      case 'implicitIndex': {
        this.checkAssignable(target.access, position, context, use);
        return target;
      }
      case 'deref':
      case 'refValue': {
        return target;
      }
      case 'refConditional': {
        return this.checkRefConditionalAssignable(target, position, context, use);
      }
      case 'invokeDelegate': {
        return this.checkReturnedReference(target, target.returnsByRef, 'Invoke', position, use);
      }
      case 'call': {
        // A call of a method that returns by `ref` is the variable it returns.
        if (target.method.returnsByRef)
          return this.checkReturnedReference(target, target.method.returnsByRef, target.method.name, position, use);
        // An extension property without a setter stays the call of its getter.
        if (target.method.extensionProperty && (use === 'assign' || use === 'compound'))
          this.error(
            position,
            'CS0200',
            `プロパティまたはインデクサー '${displayExtensionMember(target.method, target.typeArgs)}' は読み取り専用であるため、割り当てることはできません`
          );
        else if (target.type.kind !== 'error') this.reportNotAssignable(position, use);
        return { kind: 'discard', type: ERROR_TYPE, row: position.row };
      }
      case 'local': {
        this.checkLocalAssignable(target.local, position, use);
        return target;
      }
      case 'field': {
        this.checkFieldAssignable(target, position, context, use);
        return target;
      }
      case 'staticField': {
        this.checkReadonlyField(target.field, context, position, use);
        return target;
      }
      case 'element': {
        return target;
      }
      case 'property': {
        return this.checkPropertyAssignable(target, position, context, use);
      }
      case 'this': {
        if (this.isWritableThis(target.type, context)) return target;
        if (use === 'ref' || use === 'out')
          this.error(position, 'CS1605', "'this' は読み取り専用なので、ref 値または out 値として使用できません");
        else this.error(position, 'CS1604', "読み取り専用であるため 'this' に割り当てできません");
        return { kind: 'discard', type: ERROR_TYPE, row: position.row };
      }
      default: {
        if (target.type.kind !== 'error') this.reportNotAssignable(position, use);
        return { kind: 'discard', type: ERROR_TYPE, row: position.row };
      }
    }
  }

  /** Whether `this` is a variable: a struct's in its constructors, and in its other members unless it is readonly. */
  private isWritableThis(type: Type, context: BindContext): boolean {
    return (
      type.kind === 'named' &&
      type.symbol.kind === 'struct' &&
      (context.fn.method.kind === 'constructor' || (!type.symbol.isReadonly && !context.fn.method.isReadonlyMember))
    );
  }

  /** `c ? ref a : ref b`, either side of which may be the variable, so each must be one the use may write. */
  private checkRefConditionalAssignable(
    target: Extract<BoundExpression, { kind: 'refConditional' }>,
    position: Position,
    context: BindContext,
    use: 'assign' | 'ref' | 'out' | 'compound' | 'initializer'
  ): BoundLValue {
    const before = this.diagnostics.length;
    for (const side of [target.whenTrue, target.whenFalse])
      this.checkAssignable(side as BoundExpression, position, context, use);
    if (this.diagnostics.length === before) return target;
    // Roslyn reports the conditional, which starts before its sides, ahead of them.
    const sides = this.diagnostics.splice(before);
    this.reportNotAssignable(position, use);
    this.diagnostics.push(...sides);
    return { kind: 'discard', type: ERROR_TYPE, row: position.row };
  }

  /** What a call returns by reference, which a `ref readonly` return gives only for reading. */
  private checkReturnedReference(
    target: Extract<BoundExpression, { kind: 'call' | 'invokeDelegate' }>,
    returnsByRef: 'ref' | 'readonly' | undefined,
    name: string,
    position: Position,
    use: 'assign' | 'ref' | 'out' | 'compound' | 'initializer'
  ): BoundLValue {
    if (returnsByRef === 'ref') return target;
    if (returnsByRef === 'readonly') this.reportReadonlyTarget('メソッド', name, position, use);
    else if (target.type.kind !== 'error') this.reportNotAssignable(position, use);
    return { kind: 'discard', type: ERROR_TYPE, row: position.row };
  }

  /** Reports assigning an `in` parameter, a ref readonly local, or a readonly local such as a foreach variable. */
  private checkLocalAssignable(
    local: LocalSymbol,
    position: Position,
    use: 'assign' | 'ref' | 'out' | 'compound' | 'initializer'
  ): void {
    if (local.isReadonly) {
      if (use === 'ref' || use === 'out')
        this.error(
          position,
          'CS1657',
          `'${local.name}' は '${local.readonlyReason}' であるため、ref 値または out 値として使用することはできません`
        );
      else
        this.error(
          position,
          'CS1656',
          `'${local.name}' は '${local.readonlyReason}' であるため、これに割り当てることはできません`
        );
      return;
    }
    if (local.refKind === 'in' && use !== 'initializer') {
      if (local.isRefLocal) this.reportNotAssignable(position, use);
      else this.reportReadonlyTarget('変数', local.name, position, use);
      return;
    }
  }

  /** Reports assigning a readonly field, a member of a readonly struct field, or a field of a struct value. */
  private checkFieldAssignable(
    target: Extract<BoundExpression, { kind: 'field' }>,
    position: Position,
    context: BindContext,
    use: 'assign' | 'ref' | 'out' | 'compound' | 'initializer'
  ): void {
    // Writing through a ref field writes the variable it refers to, not the ref struct holding it.
    if (target.field.byRef) {
      if (target.field.byRef === 'readonly') this.reportReadonlyTarget('フィールド', target.field.name, position, use);
      return;
    }
    this.checkReadonlyField(target.field, context, position, use);
    if (this.reportsReadonlyLocalMember(target.receiver, position, use)) return;
    const holder = target.receiver;
    // A `readonly` member's `this` holds fields it may not change, its structs' fields included.
    const path = readonlyThisPath(target);
    if (path !== undefined) {
      if (use === 'ref' || use === 'out')
        this.error(position, 'CS1605', `'${path}' は読み取り専用なので、ref 値または out 値として使用できません`);
      else this.error(position, 'CS1604', `読み取り専用であるため '${path}' に割り当てできません`);
      return;
    }
    if (
      (holder.kind === 'field' || holder.kind === 'staticField') &&
      holder.field.isReadonly &&
      isValueType(holder.field.type) &&
      !this.canAssignReadonly(holder.field, context)
    ) {
      this.error(
        position,
        'CS1648',
        `読み取り専用フィールド '${displayTypeSymbol(holder.field.owner)}.${holder.field.name}' のメンバーは変更できません (コンストラクターまたは変数初期化子では可)`
      );
      return;
    }
    if (this.reportsReadonlyConditionalSides(holder, position, context, use)) return;
    if (
      holder.type.kind === 'named' &&
      holder.type.symbol.isValueType &&
      !isVariable(holder, false) &&
      use !== 'initializer'
    )
      this.error(position, 'CS1612', `変数ではないため、'${this.describeValue(holder)}' の戻り値を変更できません`);
  }

  /**
   * Whether a member written in a struct held, through struct fields, in `c ? ref a : ref b` failed the check of the
   * sides, since such a member lives in each side; a class object's member lives in neither.
   */
  private reportsReadonlyConditionalSides(
    holder: BoundExpression,
    position: Position,
    context: BindContext,
    use: 'assign' | 'ref' | 'out' | 'compound' | 'initializer'
  ): boolean {
    let root = holder;
    while (root.kind === 'field' && isValueType(root.type)) root = root.receiver;
    if (root.kind !== 'refConditional' || !isValueType(root.type)) return false;
    const before = this.diagnostics.length;
    this.checkRefConditionalAssignable(root, position, context, use);
    return this.diagnostics.length > before;
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  // code-gauge-allow functionNcss -- The checks follow C#'s rules for assigning a property in order: by-ref property, setter or backing field, readonly member, init-only, accessor, and value-type receiver.
  private checkPropertyAssignable(
    target: Extract<BoundExpression, { kind: 'property' }>,
    position: Position,
    context: BindContext,
    use: 'assign' | 'ref' | 'out' | 'compound' | 'initializer'
  ): BoundLValue {
    const { property } = target;
    const byReference = this.refPropertyTarget(target, position, use);
    if (byReference) return byReference;
    const declared = this.setterOf(property);
    // A library property's private setter stands for .NET's explicit IList<T> indexer, which leaves it read-only.
    const setter = declared?.access === 'private' && property.owner.isLibrary ? undefined : declared;
    const display = propertyDisplay(target);
    if (!setter) {
      // A constructor assigns a getter-only property's backing field, whether the property is auto or uses `field`.
      const backingField = property.backingField ?? property.keywordField;
      if (backingField && !property.isStatic && this.isInConstructorOf(property, context)) {
        return {
          kind: 'field',
          receiver: target.receiver as BoundExpression,
          field: backingField,
          type: target.type,
          row: target.row,
        };
      }
      if (
        backingField &&
        property.isStatic &&
        context.fn.method.kind === 'staticConstructor' &&
        context.fn.method.owner === property.owner
      ) {
        return { kind: 'staticField', field: backingField, owner: target.owner, type: target.type, row: target.row };
      }
      this.reportReadonlyProperty(property, display, position);
      return { kind: 'discard', type: ERROR_TYPE, row: position.row };
    }
    // A `readonly` member may not call a setter on its read-only `this` or on a struct field of it, unless the setter is
    // `readonly` itself; a property without a setter is read-only before that (CS0200).
    const path = setter.isReadonlyMember ? undefined : readonlyThisPath(target);
    if (path !== undefined) {
      this.error(position, 'CS1604', `読み取り専用であるため '${path}' に割り当てできません`);
      return { kind: 'discard', type: ERROR_TYPE, row: position.row };
    }
    if (property.isInitOnly && use !== 'initializer' && !this.isInConstructorOf(property, context)) {
      this.error(
        position,
        'CS8852',
        `init 専用プロパティまたはインデクサー '${display}' を割り当てることができるのは、オブジェクト初期化子の中か、インスタンス コンストラクターまたは 'init' アクセサーの 'this' か 'base' 上のみです。`
      );
    }
    this.checkAccessorUse(target, property, setter, 'set', position, context);
    if (target.receiver && this.reportsReadonlyLocalMember(target.receiver, position, use))
      return target as BoundLValue;
    const holder = target.receiver ?? extensionReceiverValue(target, setter);
    if (holder && this.reportsReadonlyConditionalSides(holder, position, context, use))
      return { kind: 'discard', type: ERROR_TYPE, row: position.row };
    if (
      holder &&
      holder.type.kind === 'named' &&
      holder.type.symbol.isValueType &&
      !isVariable(holder, false) &&
      use !== 'initializer'
    ) {
      this.error(position, 'CS1612', `変数ではないため、'${this.describeValue(holder)}' の戻り値を変更できません`);
    }
    return target;
  }

  /**
   * The variable that a property returning by reference names, which a `ref readonly` one does not give as a `ref`
   * or `out` argument; its assignment reports CS8331 as a read-only property's does.
   */
  private refPropertyTarget(
    target: Extract<BoundExpression, { kind: 'property' }>,
    position: Position,
    use: string
  ): BoundLValue | undefined {
    const { property } = target;
    if (property.returnsByRef === 'ref') return target;
    if (property.returnsByRef !== 'readonly' || (use !== 'ref' && use !== 'out')) return undefined;
    this.reportReadonlyRefProperty(property, position, 'CS8329');
    return { kind: 'discard', type: ERROR_TYPE, row: position.row };
  }

  /**
   * Reports a write through a read-only variable, what a method returns by `ref readonly`, or a `ref readonly` field
   * (CS8331), or its use as a writable reference (CS8329) or return (CS8333), as Roslyn names each.
   */
  private reportReadonlyTarget(
    what: '変数' | 'メソッド' | 'フィールド',
    name: string,
    position: Position,
    use: string
  ): void {
    if (use === 'return')
      this.error(
        position,
        'CS8333',
        `${what} '${name}' は読み取り専用の変数であるため、書き込み可能な参照によって返すことはできません`
      );
    else if (use === 'ref' || use === 'out')
      this.error(
        position,
        'CS8329',
        `${what} '${name}' は、読み取り専用の変数であるため、ref 値または out 値として使用することはできません`
      );
    else
      this.error(
        position,
        'CS8331',
        `${what} に割り当てることができません。'${name}' は読み取り専用変数であるため、ref 割り当ての右辺として使用することはできません。`
      );
  }

  /**
   * Reports a `ref readonly` property used as a writable reference: an argument or a declaration's (CS8329), a ref
   * assignment's right side (CS8331), or a return (CS8333).
   */
  private reportReadonlyRefProperty(
    property: PropertySymbol,
    position: Position,
    code: 'CS8329' | 'CS8331' | 'CS8333'
  ): void {
    const name = property.isIndexer ? 'this' : property.name;
    if (code === 'CS8331')
      this.error(
        position,
        code,
        `プロパティ に割り当てることができません。'${name}' は読み取り専用変数であるため、ref 割り当ての右辺として使用することはできません。`
      );
    else if (code === 'CS8329')
      this.error(
        position,
        code,
        `プロパティ '${name}' は、読み取り専用の変数であるため、ref 値または out 値として使用することはできません`
      );
    else
      this.error(
        position,
        code,
        `プロパティ '${name}' は読み取り専用の変数であるため、書き込み可能な参照によって返すことはできません`
      );
  }

  private reportReadonlyProperty(property: PropertySymbol, display: string, position: Position): void {
    if (property.isRefReadonly)
      this.error(
        position,
        'CS8331',
        `プロパティ に割り当てることができません。'${property.isIndexer ? 'this' : property.name}' は読み取り専用変数であるため、ref 割り当ての右辺として使用することはできません。`
      );
    else
      this.error(
        position,
        'CS0200',
        `プロパティまたはインデクサー '${display}' は読み取り専用であるため、割り当てることはできません`
      );
  }

  private setterOf(property: PropertySymbol): MethodSymbol | undefined {
    for (let current: PropertySymbol | undefined = property; current; current = current.overridden)
      if (current.setter) return current.setter;
    return undefined;
  }

  private isInConstructorOf(property: PropertySymbol, context: BindContext): boolean {
    const method = context.fn.method;
    return (
      (method.kind === 'constructor' ||
        method.kind === 'staticConstructor' ||
        (method.kind === 'setter' && method.property?.isInitOnly === true)) &&
      method.owner === property.owner &&
      context.fn.kind !== 'lambda'
    );
  }

  checkReadonlyField(
    field: FieldSymbol,
    context: BindContext,
    position: Position,
    use: 'assign' | 'ref' | 'out' | 'compound' | 'initializer'
  ): void {
    if (field.isConst) {
      this.error(position, 'CS0131', '代入式の左辺には変数、プロパティ、またはインデクサーを指定してください');
      return;
    }
    if (!field.isReadonly) return;
    if (!this.canAssignReadonly(field, context)) {
      if (use === 'ref' || use === 'out')
        this.error(
          position,
          field.isStatic ? 'CS0199' : 'CS0192',
          field.isStatic
            ? '静的な読み取り専用フィールドを ref 値または out 値として使用することはできません (静的コンストラクターでは可)'
            : '読み取り専用フィールドを ref 値または out 値として使用することはできません (コンストラクターでは可)'
        );
      else if (field.isStatic)
        this.error(
          position,
          'CS0198',
          '静的読み取り専用フィールドへの割り当てはできません (静的コンストラクターまたは変数初期化子では可)'
        );
      else
        this.error(
          position,
          'CS0191',
          '読み取り専用フィールドに割り当てることはできません (フィールドが定義されている型のコンストラクターか init 専用セッター、または変数初期化子では可)'
        );
    }
  }

  /** Whether code may assign a readonly field: in its type's constructor, init accessor, or field initializer. */
  private canAssignReadonly(field: FieldSymbol, context: BindContext): boolean {
    const method = context.fn.method;
    const inConstructor =
      (field.isStatic
        ? method.kind === 'staticConstructor'
        : method.kind === 'constructor' || (method.kind === 'setter' && method.property?.isInitOnly === true)) &&
      method.owner === field.owner &&
      context.fn.kind !== 'lambda';
    return inConstructor || context.fn.kind === 'initializer';
  }

  private describeValue(expression: BoundExpression): string {
    if (expression.kind === 'property') {
      const { property, owner } = expression;
      return property.isIndexer
        ? `${displayTypeSymbol(owner.symbol, owner.args)}.this[${property.parameters.map((parameter) => displayType(substitute(parameter.type, substitutionOf(owner)))).join(', ')}]`
        : `${displayTypeSymbol(owner.symbol, owner.args)}.${property.name}`;
    }
    if (expression.kind === 'call')
      return `${displayTypeSymbol(expression.method.owner)}.${expression.method.name}(${expression.method.parameters.map((parameter) => displayType(parameter.type)).join(', ')})`;
    return displayType(expression.type);
  }

  private reportNotAssignable(position: Position, use: 'assign' | 'ref' | 'out' | 'compound' | 'initializer'): void {
    if (use === 'ref' || use === 'out')
      this.error(position, 'CS1510', 'ref または out 値は、割り当て可能な変数でなければなりません');
    else this.error(position, 'CS0131', '代入式の左辺には変数、プロパティ、またはインデクサーを指定してください');
  }

  bindLValue(node: Expression, context: BindContext, use: 'assign' | 'ref' | 'out' | 'compound'): BoundLValue {
    if (
      node.kind === 'name' &&
      node.name === '_' &&
      !context.scope.lookup('_') &&
      (use === 'assign' || use === 'out')
    ) {
      return { kind: 'discard', type: ERROR_TYPE, row: node.row };
    }
    const bound = this.bindExpression(node, context);
    if (bound.kind === 'methodGroup') {
      this.error(node, 'CS1656', `'${bound.name}' は 'メソッド グループ' であるため、これに割り当てることはできません`);
      return { kind: 'discard', type: ERROR_TYPE, row: node.row };
    }
    const value = this.toValue(bound, node);
    if ((use === 'ref' || use === 'out') && value.kind === 'property' && !value.property.returnsByRef) {
      this.error(
        node,
        'CS0206',
        '参照を返さないプロパティまたはインデクサーを out 値または ref 値として使用することはできません'
      );
      return { kind: 'discard', type: ERROR_TYPE, row: node.row };
    }
    if (use === 'compound') this.checkReadable(value, node, context);
    return this.checkAssignable(value, node, context, use);
  }

  /** Binds the body of a member, lambda, or local function in its own scope. */
  protected bindFunctionBlock(block: Block, context: BindContext): BoundBlock {
    return this.bindBlock(block, context, false);
  }

  /** Binds a block, whose locals and local functions are in scope throughout it. */
  bindBlock(block: Block, context: BindContext, newScope = true): BoundBlock {
    const scope = newScope ? new LocalScope(context.scope, context.fn) : context.scope;
    const inner: BindContext = { scope, fn: context.fn };
    this.predeclare(block.statements, inner);
    const statements = this.bindStatements(block.statements, inner);
    return { kind: 'block', statements, capturedLocals: [], locals: scope.locals, row: block.row, step: 'none' };
  }

  /**
   * Binds a while, do, or foreach loop in a scope of its own, which the variables its condition or collection
   * declares (`out int x`) belong to, as C# declares them; a block around the loop drops them when the loop ends.
   */
  private inLoopScope(context: BindContext, row: number, bind: (inner: BindContext) => BoundStatement): BoundStatement {
    const scope = new LocalScope(context.scope, context.fn);
    const loop = bind({ scope, fn: context.fn });
    if (scope.locals.length === 0) return loop;
    return { kind: 'block', statements: [loop], capturedLocals: [], locals: scope.locals, row, step: 'none' };
  }

  /** Makes a block's names known from its start: local functions to call, and locals that may not be used before their declarations. */
  protected predeclare(statements: Statement[], context: BindContext): void {
    this.declareLabels(statements, context.scope);
    this.predeclareNames(statements, context);
  }

  /** Makes a block's local functions and later-declared locals known from its start, as `predeclare` does. */
  private predeclareNames(statements: Statement[], context: BindContext): void {
    for (const statement of statements) {
      for (const name of namesDeclaredInBlock(statement)) context.scope.declaredLater.add(name);
      if (statement.kind === 'localFunction') this.declareLocalFunction(statement.declaration, context);
    }
  }

  /** Declares the labels of a block's statements, reporting one that the block or an enclosing block already has. */
  private declareLabels(statements: Statement[], scope: LocalScope): void {
    for (const statement of statements) {
      for (const labeled of labeledChain(statement)) {
        const { label } = labeled;
        const duplicate = [...scope.chain()].some((outer) => outer.owner === scope.owner && outer.labels.has(label));
        if (duplicate && scope.labels.has(label)) this.error(labeled, 'CS0140', `ラベル '${label}' が重複しています`);
        else if (duplicate)
          this.error(
            labeled,
            'CS0158',
            `スコープ内に、ラベル '${label}' と同じ名前のラベルが存在しますが、無視されます`
          );
        else scope.labels.set(label, new LabelSymbol(label, labeled.row));
      }
    }
  }

  /**
   * Binds a block's statements. A `using` declaration disposes its variables when the block ends, so the statements
   * after it form the body that it disposes them after, as `using (...) { rest }` would (C# spec §13.14).
   */
  protected bindStatements(statements: Statement[], context: BindContext): BoundStatement[] {
    const index = statements.findIndex((statement) => usingDeclarationIn(statement));
    if (index === -1) return statements.map((statement) => this.bindStatement(statement, context));
    const declaration = usingDeclarationIn(statements[index] as Statement) as Extract<
      Statement,
      { kind: 'localDeclaration' }
    >;
    // A label of the declaration is before it, where a goto from after it may not jump back to (CS8649).
    this.reportGotosAcrossUsing(statements.slice(0, index + 1), statements.slice(index + 1));
    const before = statements.slice(0, index).map((statement) => this.bindStatement(statement, context));
    const isAwait = declaration.using === 'await using';
    if (isAwait) this.checkAsyncContext(declaration, context.fn);
    const resources = this.bindUsingResources(
      { kind: 'declaration', type: declaration.type, declarators: declaration.declarators },
      declaration,
      context,
      isAwait
    );
    const rest = statements.slice(index + 1);
    const restRow = rest[0]?.row ?? declaration.row;
    const body: BoundBlock = {
      kind: 'block',
      statements: this.bindStatements(rest, context),
      capturedLocals: [],
      locals: [],
      row: restRow,
      step: 'none',
    };
    const disposing = this.nestUsings(resources, body, isAwait);
    const labels = labeledChain(statements[index] as Statement);
    if (labels.length === 0) return [...before, ...disposing];
    const block: BoundStatement = {
      kind: 'block',
      statements: disposing,
      capturedLocals: [],
      locals: [],
      row: declaration.row,
      step: 'none',
    };
    let labeled: BoundStatement = block;
    for (const { label, row } of labels.toReversed()) {
      const symbol = (this.findLabel(label, context) as { label: LabelSymbol }).label;
      labeled = { kind: 'labeled', label: symbol, statement: labeled, row, step: 'none' };
    }
    return [...before, labeled];
  }

  /**
   * A `goto` may not jump over a using declaration of its block: from before it to a label after it (CS8648), or from
   * after it back to a label before it (CS8649).
   */
  private reportGotosAcrossUsing(before: Statement[], after: Statement[]): void {
    const [earlier, later] = [labelsOf(before), labelsOf(after)];
    for (const jump of gotosIn(before))
      if (later.has(jump.label))
        this.error(jump.position, 'CS8648', 'goto は using 宣言より後の位置にはジャンプできません。');
    for (const jump of gotosIn(after))
      if (earlier.has(jump.label))
        this.error(jump.position, 'CS8649', 'goto は同じブロック内の using 宣言より前の位置にはジャンプできません。');
  }

  private bindUsingStatement(statement: Extract<Statement, { kind: 'using' }>, context: BindContext): BoundStatement {
    const scope = new LocalScope(context.scope, context.fn);
    const inner: BindContext = { scope, fn: context.fn };
    if (statement.isAwait) this.checkAsyncContext(statement, context.fn);
    const resources = this.bindUsingResources(statement.resource, statement, inner, statement.isAwait);
    const body = this.bindEmbedded(statement.body, inner);
    return {
      kind: 'block',
      statements: this.nestUsings(resources, body, statement.isAwait),
      capturedLocals: [],
      locals: scope.locals,
      row: statement.row,
      step: 'none',
    };
  }

  /** Binds the resources of a `using` statement or declaration: each declared variable, or a hidden one for a value. */
  private bindUsingResources(
    resource: Extract<Statement, { kind: 'using' }>['resource'],
    position: Position & { awaitsUnsafely?: true },
    context: BindContext,
    isAwait: boolean
  ): UsingResource[] {
    this.reportUnsafeAwait(position);
    if (resource.kind === 'expression') {
      const value = this.bindTypedValue(resource.value, context);
      const local = new LocalSymbol('\0using', value.type, position.row, position.column);
      local.isHidden = true;
      context.fn.addLocal(local);
      const patternDispose = this.disposeResourceBy(local, resource.value, isAwait, context);
      return [
        {
          declaration: { kind: 'localDeclaration', local, value, row: position.row, step: 'callsOnly' },
          local,
          patternDispose,
        },
      ];
    }
    // Each declarator binds as a declaration of its own, so the check of the whole declaration is made here.
    const isVar = resource.type.kind === 'varType' && !this.findTypeInScope('var', 0, context.fn.typeContext);
    if (isVar && resource.declarators.length > 1)
      this.error(position, 'CS0819', '暗黙的に型指定された変数は、複数の宣言子を持つことができません');
    return resource.declarators.map((declarator) => {
      const declaration = this.bindLocalDeclaration(
        {
          kind: 'localDeclaration',
          isConst: false,
          type: resource.type,
          declarators: [declarator],
          row: position.row,
          column: position.column,
        },
        context
      );
      if (!declarator.initializer)
        this.error(declarator, 'CS0210', 'fixed または using ステートメントの宣言の中に、初期化子を指定してください');
      const local = context.scope.variables.get(declarator.name) as LocalSymbol;
      local.isReadonly = true;
      local.readonlyReason = 'using 変数';
      const patternDispose = this.disposeResourceBy(local, declarator, isAwait, context);
      return { declaration: { ...declaration, row: declarator.row }, local, patternDispose };
    });
  }

  /** The resource's own instance `Dispose()`, or `DisposeAsync()` returning a task, when it has one. */
  private patternDisposeCall(
    local: LocalSymbol,
    position: Position,
    isAwait: boolean,
    context: BindContext
  ): BoundExpression | undefined {
    const call = this.quietly(() => {
      const receiver: BoundExpression = { kind: 'local', local, type: local.type, row: position.row };
      const name = isAwait ? 'DisposeAsync' : 'Dispose';
      const group = this.bindInstanceMember(receiver, name, undefined, position, context, true);
      return group.kind === 'methodGroup' ? this.invokeMethodGroup(group, [], position, context) : undefined;
    });
    if (call?.kind !== 'call' || call.method.isStatic) return undefined;
    if (!isAwait) return call;
    const shape = this.asyncShapeOf(call.type)?.kind;
    return shape === 'task' || shape === 'valueTask' ? call : undefined;
  }

  /**
   * How `using` disposes a resource: undefined for `IDisposable.Dispose` (or `IAsyncDisposable`'s), or the call of a
   * ref struct's `Dispose()` or of a `DisposeAsync()` returning a task without the interface, reporting a resource
   * that has neither.
   */
  // code-gauge-allow functionCognitiveComplexity -- Covers the ways `using` and `await using` dispose a resource and the error each form reports (CS8417, CS8410, CS8418, CS1674).
  private disposeResourceBy(
    local: LocalSymbol,
    position: Position,
    isAwait: boolean,
    context: BindContext
  ): BoundExpression | undefined {
    const type = local.type;
    if (type.kind === 'error' || type.kind === 'null') return undefined;
    const disposable = this.library.typeNamed(isAwait ? 'System.IAsyncDisposable' : 'System.IDisposable').declaredType;
    if (this.conversions.implicit(type, disposable) !== undefined) return undefined;
    // A ref struct implements an interface without converting to it, which `using` disposes it by all the same.
    if (isRefLikeType(type) && (type as NamedType).symbol.interfaces.some((face) => face.symbol === disposable.symbol))
      return undefined;
    // `await using` also takes a `DisposeAsync()` that returns a task without the interface, as `using` a ref struct's
    // `Dispose()`.
    if (isAwait || isRefLikeType(type)) {
      const call = this.patternDisposeCall(local, position, isAwait, context);
      if (call) return call;
    }
    // A type the other form disposes gets the hint to use it (CS8417, CS8418).
    const isOtherForm = this.disposesOtherWay(local, position, isAwait, context);
    if (isAwait)
      this.error(
        position,
        isOtherForm ? 'CS8417' : 'CS8410',
        `'${displayType(type)}': 非同期 using ステートメントで使用される型は、'System.IAsyncDisposable' に実装するか、適切な 'DisposeAsync' メソッドを実装する必要があります。${isOtherForm ? "'await using' ではなく 'using' ですか?" : ''}`
      );
    else
      this.error(
        position,
        isOtherForm ? 'CS8418' : 'CS1674',
        `'${displayType(type)}': using ステートメントで使用される型は 'System.IDisposable' を実装する必要があります。${isOtherForm ? "'using' ではなく 'await using' ですか?" : ''}`
      );
    return undefined;
  }

  /** Whether `using` disposes a resource that `await using` does not, or the other way around. */
  private disposesOtherWay(local: LocalSymbol, position: Position, isAwait: boolean, context: BindContext): boolean {
    const other = this.library.typeNamed(isAwait ? 'System.IDisposable' : 'System.IAsyncDisposable').declaredType;
    if (this.conversions.implicit(local.type, other) !== undefined) return true;
    return !isAwait && this.quietly(() => this.patternDisposeCall(local, position, true, context)) !== undefined;
  }

  /** The declarations of the resources, each followed by the `using` that disposes it after the rest. */
  private nestUsings(resources: UsingResource[], body: BoundStatement, isAwait: boolean): BoundStatement[] {
    let inner: BoundStatement[] = [body];
    for (const { declaration, local, patternDispose } of resources.toReversed()) {
      const disposable = this.library.typeNamed(isAwait ? 'System.IAsyncDisposable' : 'System.IDisposable');
      inner = [
        declaration,
        {
          kind: 'using',
          local,
          body:
            inner.length === 1
              ? inner[0]
              : { kind: 'block', statements: inner, capturedLocals: [], locals: [], row: body.row, step: 'none' },
          dispose: disposable.methods.find(
            (method) => method.name === (isAwait ? 'DisposeAsync' : 'Dispose')
          ) as MethodSymbol,
          ...(patternDispose ? { patternDispose } : {}),
          ...(isAwait ? { isAwait: true as const } : {}),
          disposable: disposable.declaredType,
          row: declaration.row,
          step: 'none',
        },
      ];
    }
    return inner;
  }

  bindStatement(statement: Statement, context: BindContext): BoundStatement {
    return this.withOperatorScope(context.fn.typeContext, () => this.bindStatementOfKind(statement, context));
  }

  // code-gauge-allow functionNcss -- One case per kind of statement.
  private bindStatementOfKind(statement: Statement, context: BindContext): BoundStatement {
    const row = statement.row;
    switch (statement.kind) {
      case 'block': {
        return this.bindBlock(statement, context);
      }
      case 'empty': {
        return { kind: 'empty', row, step: 'none' };
      }
      case 'expression': {
        return this.bindExpressionStatement(statement, context);
      }
      case 'localDeclaration':
      case 'deconstruction': {
        return this.bindDeclarationStatement(statement, context);
      }
      case 'localFunction': {
        this.bindLocalFunctionBody(statement.declaration, context);
        return { kind: 'empty', row, step: 'none' };
      }
      case 'if': {
        const condition = this.bindCondition(statement.condition, context);
        const consequence = this.bindEmbedded(statement.consequence, context);
        const alternative = statement.alternative ? this.bindEmbedded(statement.alternative, context) : undefined;
        return { kind: 'if', condition, consequence, alternative, row, step: 'none' };
      }
      case 'while': {
        return this.inLoopScope(context, row, (inner) => {
          const condition = this.bindCondition(statement.condition, inner);
          const body = this.inLoop(inner, () => this.bindEmbedded(statement.body, inner));
          return { kind: 'while', condition, body, row, step: 'none' };
        });
      }
      case 'do': {
        return this.inLoopScope(context, row, (inner) => {
          const body = this.inLoop(inner, () => this.bindEmbedded(statement.body, inner));
          const condition = this.bindCondition(statement.condition, inner);
          return { kind: 'do', body, condition, conditionRow: statement.conditionRow, row, step: 'none' };
        });
      }
      case 'for': {
        return this.bindFor(statement, context);
      }
      case 'foreach': {
        if (statement.isAwait) {
          this.checkAsyncContext(statement, context.fn);
          this.reportUnsafeAwait(statement);
          return this.inLoopScope(context, row, (inner) => this.bindAwaitForeach(statement, inner));
        }
        // The collection expression's declarations belong to the loop, as the iteration variable does.
        return this.inLoopScope(context, row, (inner) => this.bindForeach(statement, inner));
      }
      case 'switch': {
        return this.bindSwitch(statement, context);
      }
      // A `break` or `continue` outside a loop jumps nowhere, so the statements after it stay reachable for the
      // flow analysis, as in Roslyn.
      case 'break': {
        if (context.fn.breakDepth > 0) return { kind: 'break', row, step: 'none' };
        this.error(statement, 'CS0139', 'break または continue に対応するループがありません');
        return { kind: 'empty', row, step: 'none' };
      }
      case 'continue': {
        if (context.fn.continueDepth > 0) return { kind: 'continue', row, step: 'none' };
        this.error(statement, 'CS0139', 'break または continue に対応するループがありません');
        return { kind: 'empty', row, step: 'none' };
      }
      case 'return': {
        return this.bindReturn(statement, context);
      }
      case 'throw': {
        return this.bindThrowStatement(statement, context);
      }
      case 'try': {
        return this.bindTry(statement, context);
      }
      default: {
        return this.bindLessCommonStatement(statement, context);
      }
    }
  }

  /** The statements beyond the ones learners write first: labels, `goto`, `lock`, `checked`, `using`, `yield`, `unsafe`. */
  private bindLessCommonStatement(
    statement: Extract<
      Statement,
      { kind: 'labeled' | 'goto' | 'lock' | 'checked' | 'using' | 'yield' | 'unsafe' | 'fixed' }
    >,
    context: BindContext
  ): BoundStatement {
    const { row } = statement;
    switch (statement.kind) {
      case 'labeled': {
        const label = (this.findLabel(statement.label, context) as { label: LabelSymbol }).label;
        return {
          kind: 'labeled',
          label,
          statement: this.bindStatement(statement.statement, context),
          row,
          step: 'none',
        };
      }
      case 'goto': {
        return this.bindGoto(statement, context);
      }
      case 'lock': {
        return this.bindLock(statement, context);
      }
      case 'checked': {
        return this.inCheckedContext(statement.isChecked, () => this.bindBlock(statement.body, context));
      }
      case 'using': {
        return this.bindUsingStatement(statement, context);
      }
      case 'yield': {
        return this.bindYield(statement, context);
      }
      case 'unsafe': {
        context.fn.unsafeBlockDepth++;
        try {
          return this.bindBlock(statement.body, context);
        } finally {
          context.fn.unsafeBlockDepth--;
        }
      }
      case 'fixed': {
        return this.bindFixed(statement, context);
      }
    }
  }

  /**
   * `fixed (T* p = a, q = &o.f) body`: pointers to an array's first element, a string's first character, or a
   * movable variable, which stay valid in the body, and which the body may not assign.
   */
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  // code-gauge-allow functionNcss -- One branch per kind of fixed initializer: missing, address-of, null, array or string, and pointer.
  private bindFixed(statement: Extract<Statement, { kind: 'fixed' }>, context: BindContext): BoundStatement {
    const scope = new LocalScope(context.scope, context.fn);
    const inner: BindContext = { scope, fn: context.fn };
    // A fixed variable's type is written out: `var` is CS0821, not a type of that name.
    if (statement.type.kind === 'varType')
      this.error(statement.type, 'CS0821', '暗黙的に型指定されたローカル変数は修正できません');
    const declaredType =
      statement.type.kind === 'varType' ? ERROR_TYPE : this.resolveType(statement.type, context.fn.typeContext);
    const declarations = statement.declarators.map((declarator): BoundStatement => {
      const { initializer } = declarator;
      let value: BoundExpression | undefined;
      if (!initializer || initializer.kind === 'arrayInitializer')
        this.error(declarator, 'CS0210', 'fixed または using ステートメントの宣言の中に、初期化子を指定してください');
      else if (initializer.kind === 'addressOf')
        value = this.toValue(this.bindAddressOf(initializer, inner, true), initializer);
      else {
        const bound = this.bindFixedValue(initializer, inner);
        if (bound.type.kind === 'null') {
          this.error(initializer, 'CS8385', '指定された式を fixed ステートメントで使用することはできません');
          // Roslyn counts the pointer assigned by its rejected initializer, so its uses report nothing more.
          value = { kind: 'default', type: ERROR_TYPE, row: initializer.row };
        } else if (bound.type.kind === 'array' || specialOf(bound.type) === 'string') {
          const element = bound.type.kind === 'array' ? bound.type.element : this.specialType('char');
          value = {
            kind: 'fixedAddress',
            value: bound,
            type: this.pointerTo(element, bound.row),
            row: bound.row,
          };
        } else value = bound;
      }
      if (value) value = this.convert(value, declaredType, initializer ?? declarator);
      const local = this.declareLocal(declarator.name, declaredType, declarator, inner);
      local.isReadonly = true;
      local.readonlyReason = '固定変数';
      return { kind: 'localDeclaration', local, value, row: declarator.row, step: 'step' };
    });
    const body = this.bindEmbedded(statement.body, inner);
    return {
      kind: 'block',
      statements: [...declarations, body],
      capturedLocals: [],
      locals: scope.locals,
      row: statement.row,
      step: 'none',
    };
  }

  /** A `fixed` statement's initializer other than `&x`, which may name a movable fixed-size buffer only (CS0213). */
  private bindFixedValue(initializer: Expression, context: BindContext): BoundExpression {
    const allowed = this.allowsMovableFixedBuffer;
    // Only the buffer that the initializer names, or casts, is fixed, not one inside another operand of it.
    const named = initializer.kind === 'cast' ? initializer.operand : initializer;
    this.allowsMovableFixedBuffer = named.kind === 'memberAccess' || named.kind === 'name';
    const reported = this.diagnostics.length;
    const bound = this.bindValue(initializer, context);
    this.allowsMovableFixedBuffer = allowed;
    // A pointer is no array, string, or buffer to fix, which Roslyn reports unless the initializer already failed.
    const isBuffer = isFixedBufferAccess(bound) && initializer.kind !== 'cast';
    if (isPointerType(bound.type) && !isBuffer && this.diagnostics.length === reported) {
      this.error(initializer, 'CS8385', '指定された式を fixed ステートメントで使用することはできません');
      return { kind: 'default', type: ERROR_TYPE, row: initializer.row };
    }
    if (bound.kind === 'addressOf' && isFixedBufferAccess(bound) && isFixedVariable(bound.target as BoundExpression))
      this.error(
        initializer,
        'CS0213',
        '既に fixed が使用されている式のアドレスを取得するために、fixed ステートメントを使用することはできません'
      );
    return bound;
  }

  private reportNullCollection(collection: Expression): void {
    this.error(collection, 'CS0186', 'null はこのコンテキストでは使用できません');
  }

  private asyncLoopCount = 0;

  /**
   * Binds `await foreach` as C# spec §13.9.5 expands it: `var e = c.GetAsyncEnumerator(); try { while (await
   * e.MoveNextAsync()) { var x = e.Current; body } } finally { await e.DisposeAsync(); }`, with `e` hidden.
   */
  private bindAwaitForeach(statement: Extract<Statement, { kind: 'foreach' }>, context: BindContext): BoundStatement {
    const position = { row: statement.row, column: statement.column };
    const collectionType = this.quietly(() => this.bindTypedValue(statement.collection, context).type);
    const empty: BoundStatement = {
      kind: 'block',
      statements: [],
      capturedLocals: [],
      locals: [],
      row: statement.row,
      step: 'none',
    };
    // A collection that cannot be enumerated still has its loop's body bound, which reports its own errors.
    const withoutCollection = (): BoundStatement => {
      this.bindForeach(statement, context, { kind: 'default', type: ERROR_TYPE, row: statement.row });
      return empty;
    };
    if (collectionType?.kind === 'null') {
      this.reportNullCollection(statement.collection);
      return withoutCollection();
    }
    if (
      collectionType &&
      collectionType.kind !== 'error' &&
      !this.hasMethod(collectionType, 'GetAsyncEnumerator', context) &&
      !this.hasPatternExtension(collectionType, 'GetAsyncEnumerator', statement.collection, context)
    ) {
      const display = displayType(collectionType);
      // A collection that `foreach` could enumerate gets the hint to use it (CS8415); any other gets CS8411.
      if (this.hasMethod(collectionType, 'GetEnumerator', context))
        this.error(
          statement.collection,
          'CS8415',
          `'${display}' は 'GetAsyncEnumerator' のパブリック インスタンスまたは拡張機能の定義を含んでいないため、型 '${display}' の変数に対して非同期 foreach ステートメントを使用することはできません。'await foreach' ではなく 'foreach' ですか?`
        );
      else
        this.error(
          statement.collection,
          'CS8411',
          `'${display}' は 'GetAsyncEnumerator' の適切なパブリック インスタンスまたは拡張機能の定義を含んでいないため、型 '${display}' の変数に対して非同期 foreach ステートメントを使用することはできません`
        );
      return withoutCollection();
    }
    // Each loop's enumerator has a name of its own, which nested loops may not hide.
    const enumeratorName = `\0asyncEnumerator${this.asyncLoopCount++}`;
    const enumerator: Expression = { kind: 'name', name: enumeratorName, typeArgs: undefined, ...position };
    const call = (target: Expression, name: string): Expression => ({
      kind: 'invocation',
      target: { kind: 'memberAccess', target, name, typeArgs: undefined, nameRow: statement.row, ...position },
      args: [],
      ...position,
    });
    const current: Expression = {
      kind: 'memberAccess',
      target: enumerator,
      name: 'Current',
      typeArgs: undefined,
      nameRow: statement.row,
      ...position,
    };
    const isRef = statement.type.kind === 'refType';
    // A foreach converts each element to its variable's type explicitly.
    const element: Expression =
      isRef || statement.type.kind === 'varType'
        ? current
        : { kind: 'cast', type: statement.type, operand: current, ...position };
    const binding: Statement =
      statement.variable.kind === 'single'
        ? {
            kind: 'localDeclaration',
            isConst: false,
            type: statement.type,
            declarators: [
              {
                name: statement.variable.name,
                initializer: isRef
                  ? { kind: 'refExpression', operand: current, operandText: 'Current', ...position }
                  : element,
                ...position,
              },
            ],
            ...(isRef ? { isRefIteration: true as const } : { isIteration: true as const }),
            ...position,
          }
        : { kind: 'deconstruction', designation: statement.variable, value: current, isIteration: true, ...position };
    const block = (statements: Statement[]): Block => ({
      kind: 'block',
      statements,
      endRow: statement.row,
      ...position,
    });
    const lowered = block([
      {
        kind: 'localDeclaration',
        isConst: false,
        type: { kind: 'varType', ...position },
        declarators: [
          { name: enumeratorName, initializer: call(statement.collection, 'GetAsyncEnumerator'), ...position },
        ],
        ...position,
      },
      {
        kind: 'try',
        body: block([
          {
            kind: 'while',
            condition: { kind: 'await', operand: call(enumerator, 'MoveNextAsync'), isLowered: true, ...position },
            body: block([binding, statement.body]),
            ...position,
          },
        ]),
        catches: [],
        // An enumerator without DisposeAsync, as a struct may be, is not disposed.
        finally: this.isAsyncDisposable(call(statement.collection, 'GetAsyncEnumerator'), context)
          ? block([
              {
                kind: 'expression',
                expression: { kind: 'await', operand: call(enumerator, 'DisposeAsync'), isLowered: true, ...position },
                ...position,
              },
            ])
          : undefined,
        ...position,
      },
    ]);
    const bound = this.bindStatement(lowered, context);
    return bound;
  }

  /**
   * A local declaration or deconstruction, whose variables, when it is an `await foreach` loop's, are read-only as the
   * synchronous foreach's are.
   */
  private bindDeclarationStatement(
    statement: Extract<Statement, { kind: 'localDeclaration' | 'deconstruction' }>,
    context: BindContext
  ): BoundStatement {
    if (statement.kind === 'deconstruction') {
      const bound = this.bindDeconstruction(statement, context);
      if (statement.isIteration) this.markReadonly(designatedNames(statement.designation), context);
      return bound;
    }
    const bound = this.bindLocalDeclaration(statement, context);
    if (statement.isIteration)
      this.markReadonly(
        statement.declarators.map(({ name }) => name),
        context
      );
    return bound;
  }

  private markReadonly(names: string[], context: BindContext): void {
    for (const name of names) {
      const local = context.scope.variables.get(name);
      if (local) local.isReadonly = true;
    }
  }

  private bindYield(statement: Extract<Statement, { kind: 'yield' }>, context: BindContext): BoundStatement {
    const { fn } = context;
    const { row } = statement;
    if (fn.kind === 'lambda') {
      this.error(statement, 'CS1621', 'yield ステートメントは、匿名メソッドまたはラムダ式の内部では使用できません');
      return { kind: 'empty', row, step: 'none' };
    }
    if (!statement.value) {
      // `yield break` may stand in an unsafe block and a catch, but no more than `yield return` in a finally.
      if (fn.finallyDepth > 0) this.error(statement, 'CS1625', YIELD_IN_FINALLY);
      return { kind: 'yieldBreak', row, step: 'none' };
    }
    const value = this.bindAs(statement.value, fn.iteratorElementType ?? ERROR_TYPE, context);
    if (fn.unsafeBlockDepth > 0)
      this.error(statement, 'CS9238', "'unsafe' ブロックでは 'yield return' を使用できません");
    else if (fn.finallyDepth > 0) this.error(statement, 'CS1625', YIELD_IN_FINALLY);
    else if (fn.catchDepth > 0) this.error(statement, 'CS1631', 'catch 句の本体で値を生成することはできません');
    else if (fn.tryWithCatchDepth > 0)
      this.error(statement, 'CS1626', 'catch 句を含む try ブロックの本体で値を生成することはできません');
    return { kind: 'yieldReturn', value, row, step: 'step' };
  }

  /** Reports an iterator body whose method's return type is no iterator type (CS8403, CS1624). */
  private reportNonIteratorType(body: Block, method: MethodSymbol, returnType: Type): void {
    const name = method.name === '<Main>$' ? '<top-level-statements-entry-point>' : displayMethod(method);
    const at = method.kind === 'localFunction' || method.name === '<Main>$' ? body : method.row;
    if (!method.isAsync && this.iteratorShape(returnType, true))
      this.error(
        at,
        'CS8403',
        `反復子ブロックを伴うメソッド '${name}' が '${displayType(returnType)}' を返すには 'async' でなければなりません`
      );
    // An async method's return type that no async method has is reported as such (CS1983) instead.
    else if (returnType.kind !== 'error' && (!method.isAsync || this.asyncShapeOf(returnType)))
      this.error(
        at,
        'CS1624',
        `'${displayType(returnType)}' は反復子インターフェイス型ではないため、'${name}' の本体は反復子ブロックにできません`
      );
  }

  /**
   * Makes a body with `yield` an iterator (C# spec §15.15): its return type must be an enumerable or an enumerator
   * interface, whose element type its `yield return` values convert to, and its parameters may not be references.
   */
  private beginIterator(body: Block, context: BindContext, returnType: Type): void {
    if (!body.statements.some(containsYield)) return;
    const { fn } = context;
    const { method } = fn;
    const iterator = this.iteratorShape(returnType, method.isAsync);
    if (!iterator) {
      this.reportNonIteratorType(body, method, returnType);
      // The body is still an iterator, which reports no missing return (CS0161).
      fn.iteratorElementType = ERROR_TYPE;
      method.iterator = { elementType: ERROR_TYPE, isEnumerable: true };
      return;
    }
    for (const parameter of method.parameters)
      if (parameter.refKind)
        this.error(parameter.position ?? method.row, 'CS1623', '反復子には ref、in、out パラメーターを指定できません');
      else if (isRefLikeType(parameter.type))
        this.unsupported(
          parameter.position ?? method.row,
          '非同期メソッドと反復子での ref ローカルと ref 構造体の変数'
        );
    fn.iteratorElementType = iterator.elementType;
    method.iterator = iterator;
  }

  /** The element type of an iterator's return type, and whether it is an enumerable, if it is one of the four. */
  private iteratorShape(type: Type, isAsync: boolean): { elementType: Type; isEnumerable: boolean } | undefined {
    if (type.kind !== 'named') return undefined;
    const name = type.symbol.fullName;
    if (isAsync) {
      if (name === 'System.Collections.Generic.IAsyncEnumerable`1')
        return { elementType: type.args[0], isEnumerable: true };
      if (name === 'System.Collections.Generic.IAsyncEnumerator`1')
        return { elementType: type.args[0], isEnumerable: false };
      return undefined;
    }
    if (name === 'System.Collections.Generic.IEnumerable`1') return { elementType: type.args[0], isEnumerable: true };
    if (name === 'System.Collections.Generic.IEnumerator`1') return { elementType: type.args[0], isEnumerable: false };
    if (name === 'System.Collections.IEnumerable') return { elementType: this.objectType, isEnumerable: true };
    if (name === 'System.Collections.IEnumerator') return { elementType: this.objectType, isEnumerable: false };
    return undefined;
  }

  /** The label of a name that a `goto` in the context may jump to: one of its block's or an enclosing block's. */
  private findLabel(name: string, context: BindContext): { label: LabelSymbol; scope: LocalScope } | undefined {
    for (const scope of context.scope.chain()) {
      if (scope.owner !== context.fn) return undefined;
      const label = scope.labels.get(name);
      if (label) return { label, scope };
    }
    return undefined;
  }

  /** Whether a label's scope is inside the innermost finally block being bound, which a `goto` to it stays in. */
  private isInFinally(scope: LocalScope, context: BindContext): boolean {
    const boundary = context.fn.finallyScopes.at(-1);
    return boundary !== undefined && scope !== boundary && [...scope.chain()].includes(boundary);
  }

  // code-gauge-allow functionNcss -- Covers the three goto forms (label, `case`, `default`) with the errors each reports (CS0159, CS0157, CS0153, CS0150).
  private bindGoto(statement: Extract<Statement, { kind: 'goto' }>, context: BindContext): BoundStatement {
    const { row, target } = statement;
    const missing = (text: string): BoundStatement => {
      this.error(
        target.kind === 'case' ? target.value : { row, column: statement.column + 5 },
        'CS0159',
        `goto ステートメントのスコープに '${text}' というラベルはありません`
      );
      return { kind: 'empty', row, step: 'none' };
    };
    const leavesFinally = (): void => {
      this.error(statement, 'CS0157', 'コントロールが finally 句の本体から出られません');
    };
    if (target.kind === 'label') {
      const found = this.findLabel(target.name, context);
      if (!found) return missing(target.name);
      if (context.fn.finallyDepth > 0 && !this.isInFinally(found.scope, context)) leavesFinally();
      return { kind: 'goto', target: found.label, row, step: 'none' };
    }
    const pending = context.fn.switches.at(-1);
    if (context.fn.finallyDepth > 0 && pending?.finallyDepth !== context.fn.finallyDepth) leavesFinally();
    if (!pending) {
      this.error(statement, 'CS0153', 'goto は switch ステートメント内でのみ有効です');
      return { kind: 'empty', row, step: 'none' };
    }
    const bound: Extract<BoundStatement, { kind: 'goto' }> = { kind: 'goto', target: undefined, row, step: 'none' };
    if (target.kind === 'default') {
      pending.gotos.push({ statement: bound, value: undefined, row, text: 'default:' });
      return bound;
    }
    const value = this.gotoCaseValue(target.value, pending.governingType, context);
    if (value.kind !== 'constant') {
      if (value.type.kind !== 'error') this.error(target.value, 'CS0150', '定数値が必要です');
      return { kind: 'empty', row, step: 'none' };
    }
    pending.gotos.push({
      statement: bound,
      value: value.value,
      row: target.value.row,
      text: `case ${labelText(value.value, value.type)}:`,
    });
    return bound;
  }

  /**
   * The value of `goto case`, converted to the switch's governing type, or, where that type has no constants (as
   * `object` in a pattern switch), in its own type, which the case labels' constants match by value.
   */
  private gotoCaseValue(value: Expression, governingType: Type, context: BindContext): BoundExpression {
    const underlying = nullableUnderlying(governingType) ?? governingType;
    const special = specialOf(underlying);
    if ((special && LITERAL_TYPES.has(special)) || (underlying.kind === 'named' && underlying.symbol.kind === 'enum'))
      return this.bindAs(value, governingType, context);
    return this.bindTypedValue(value, context);
  }

  private bindLock(statement: Extract<Statement, { kind: 'lock' }>, context: BindContext): BoundStatement {
    const value = this.bindTypedValue(statement.value, context);
    if (value.type.kind === 'named' && value.type.symbol.fullName === 'System.Threading.Lock') {
      // C# picks the EnterScope pattern by the type's name, which a program's own type may also have.
      if (!value.type.symbol.isLibrary) this.unsupported(statement.value, '自作の System.Threading.Lock に対する lock');
      return this.bindLockScope(statement, value, value.type, context);
    }
    if (value.type.kind !== 'error' && !isReferenceType(value.type) && value.type.kind !== 'null')
      this.error(
        statement.value,
        'CS0185',
        `'${displayType(value.type)}' は lock ステートメントによって要求された参照型ではありません`
      );
    const body = this.bindLockBody(statement.body, context);
    return { kind: 'lock', value, body, row: statement.row, step: 'none' };
  }

  /** `lock` on a `System.Threading.Lock`, which C# 13 runs as `using (value.EnterScope()) body`. */
  private bindLockScope(
    statement: Extract<Statement, { kind: 'lock' }>,
    value: BoundExpression,
    lockType: NamedType,
    context: BindContext
  ): BoundStatement {
    const enterScope = lockType.symbol.methods.find((method) => method.name === 'EnterScope') as MethodSymbol;
    // The scope that the lock is held by is a ref struct, which no `yield` may keep, as no `await` may.
    if (anyStatement(statement.body, (inner) => inner.kind === 'yield' && inner.value !== undefined))
      this.error(
        statement.value,
        'CS4007',
        `'${displayType(enterScope.returnType, true)}' 型のインスタンスは、'await' または 'yield' 境界を越えて保持することはできません。`
      );
    const scope = new LocalScope(context.scope, context.fn);
    const local = new LocalSymbol('\0using', enterScope.returnType, statement.row, statement.column);
    local.isHidden = true;
    context.fn.addLocal(local);
    const enter: BoundExpression = {
      kind: 'call',
      method: enterScope,
      receiver: value,
      args: [],
      typeArgs: [],
      owner: lockType,
      isVirtual: false,
      type: enterScope.returnType,
      row: statement.row,
    };
    const body = this.bindLockBody(statement.body, { scope, fn: context.fn });
    const declaration: BoundStatement = {
      kind: 'localDeclaration',
      local,
      value: enter,
      row: statement.row,
      step: 'callsOnly',
    };
    return {
      kind: 'block',
      statements: this.nestUsings([{ declaration, local }], body, false),
      capturedLocals: [],
      locals: scope.locals,
      row: statement.row,
      step: 'none',
    };
  }
  /** Binds a lock's body, the locked region, in which an `await` is CS1996. */
  private bindLockBody(body: Statement, context: BindContext): BoundStatement {
    context.fn.lockDepth++;
    try {
      return this.bindEmbedded(body, context);
    } finally {
      context.fn.lockDepth--;
    }
  }

  private bindExpressionStatement(
    statement: Extract<Statement, { kind: 'expression' }>,
    context: BindContext
  ): BoundStatement {
    const expression = this.bindUnusedValue(statement.expression, context);
    // `new();` creates an object, which a statement may do, of no type that Roslyn can find (CS8754); any other value
    // without a type is no statement (CS0201).
    if (expression.kind === 'unbound' && expression.node.kind === 'implicitNew') {
      const created = this.typedValue(expression, statement.expression);
      return { kind: 'expression', expression: created, row: statement.row, step: 'none' };
    }
    const resolved =
      expression.kind === 'unbound'
        ? this.convert(expression, this.naturalTypeOf(expression) ?? ERROR_TYPE, statement)
        : expression;
    this.requireStatementExpression(resolved, statement.expression);
    return { kind: 'expression', expression: resolved, row: statement.row, step: this.expressionStepKind(resolved) };
  }

  private bindDeconstruction(
    statement: Extract<Statement, { kind: 'deconstruction' }>,
    context: BindContext
  ): BoundStatement {
    const { row } = statement;
    const typed = this.deconstructedValue(statement.value, context);
    // An erroneous value types no designation either, as `var (a, b) = missing;`.
    if (!typed || typed.type.kind === 'error') this.reportTypelessDesignation(statement.designation);
    const value = typed ?? { kind: 'default', type: ERROR_TYPE, row };
    const target = this.declareDeconstructed(statement.designation, undefined, value.type, context);
    const expression: BoundExpression = { kind: 'deconstructAssign', targets: target, value, type: VOID_TYPE, row };
    return { kind: 'expression', expression, row, step: 'step' };
  }

  private bindThrowStatement(statement: Extract<Statement, { kind: 'throw' }>, context: BindContext): BoundStatement {
    const { row } = statement;
    if (!statement.value) {
      if (context.fn.catchDepth === 0)
        this.error(statement, 'CS0156', '引数なしの throw ステートメントは catch 句以外では使えません');
      return { kind: 'throw', value: undefined, row, step: 'none' };
    }
    return {
      kind: 'throw',
      value: this.bindThrowValue(statement.value, context, statement.value),
      row,
      step: 'none',
    };
  }

  /** How an expression statement records its step: one that only calls or creates objects may leave it to its calls. */
  private expressionStepKind(expression: BoundExpression): StepKind {
    // C# removes a call of a partial method without an implementation, so it records no step.
    if (expression.kind === 'call' && expression.method.callsAreRemoved) return 'none';
    if (expression.kind === 'call' || expression.kind === 'invokeDelegate' || expression.kind === 'new')
      return 'callsOnly';
    if (
      expression.kind === 'conditionalAccess' &&
      (expression.access.kind === 'call' || expression.access.kind === 'invokeDelegate')
    )
      return 'callsOnly';
    if (expression.kind === 'assign' && isObjectCreation(expression.value)) return 'callsOnly';
    return 'step';
  }

  /** Binds the statement of an `if`, a loop, or `else`, which has its own scope for the variables its expressions declare. */
  private bindEmbedded(statement: Statement, context: BindContext): BoundStatement {
    const scope = new LocalScope(context.scope, context.fn);
    const bound = this.bindStatement(statement, { scope, fn: context.fn });
    if (scope.locals.length === 0) return bound;
    return {
      kind: 'block',
      statements: [bound],
      capturedLocals: [],
      locals: scope.locals,
      row: statement.row,
      step: 'none',
    };
  }

  private inLoop<T>(context: BindContext, bind: () => T): T {
    context.fn.breakDepth++;
    context.fn.continueDepth++;
    try {
      return bind();
    } finally {
      context.fn.breakDepth--;
      context.fn.continueDepth--;
    }
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private bindLocalDeclaration(
    statement: Extract<Statement, { kind: 'localDeclaration' }>,
    context: BindContext
  ): BoundStatement {
    for (const modifier of statement.invalidModifiers ?? [])
      this.error(statement, 'CS0106', `修飾子 '${modifier}' がこの項目に対して有効ではありません`);
    if (statement.type.kind === 'refType') return this.bindRefLocals(statement, statement.type, context);
    // `var s = stackalloc ...` makes a Span outside unsafe code, which this grader does not run, and a pointer in it.
    if (
      statement.type.kind === 'varType' &&
      statement.declarators.some(
        ({ initializer }) =>
          initializer?.kind === 'stackalloc' && !(initializer.isUnsafe && !initializer.isParenthesized)
      )
    )
      this.unsupported(statement, 'Span への `stackalloc`');
    const isVar = statement.type.kind === 'varType' && !this.findTypeInScope('var', 0, context.fn.typeContext);
    if (isVar && statement.declarators.length > 1) {
      this.error(statement, 'CS0819', '暗黙的に型指定された変数は、複数の宣言子を持つことができません');
    }
    if (isVar && statement.isConst)
      this.error(statement, 'CS0822', '暗黙的に型指定された変数を定数にすることはできません');
    const declaredType = isVar ? undefined : this.resolveType(statement.type, context.fn.typeContext);
    const statements: BoundStatement[] = statement.declarators.map((declarator) =>
      this.bindDeclarator(declarator, declaredType, statement.isConst, context)
    );
    if (statement.isScoped) this.scopeLocals(statements, statement);
    const hasInitializer = statement.declarators.some((declarator) => declarator.initializer !== undefined);
    if (!hasInitializer)
      return {
        kind: 'block',
        statements,
        capturedLocals: [],
        locals: [],
        row: statement.row,
        step: 'none',
        isDeclarationGroup: true,
      } as BoundBlock;
    const allCreations = statements.every(
      (bound) => bound.kind === 'localDeclaration' && bound.value !== undefined && isObjectCreation(bound.value)
    );
    if (statements.length === 1)
      return {
        ...(statements[0] as BoundStatement),
        row: statement.row,
        step: statement.isConst ? 'none' : allCreations ? 'callsOnly' : 'step',
      } as BoundStatement;
    return {
      kind: 'block',
      statements,
      capturedLocals: [],
      locals: [],
      row: statement.row,
      step: statement.isConst ? 'none' : allCreations ? 'callsOnly' : 'step',
      isDeclarationGroup: true,
    } as BoundBlock;
  }

  /**
   * Limits `scoped` locals (C# 11) to the method: what a ref local refers to, or what a ref struct value may refer to;
   * any other local refers to nothing (CS9048).
   */
  private scopeLocals(statements: BoundStatement[], position: Position): void {
    for (const bound of statements) {
      if (bound.kind !== 'localDeclaration') continue;
      const { local } = bound;
      local.isScoped = true;
      if (local.isRefLocal) local.refContext = 'local';
      else if (isRefLikeType(local.type)) local.valueContext = 'local';
      else this.checkScoped(position, local.type, undefined);
    }
  }

  /** `ref int r = ref x;` and `ref readonly var r = ref x;`: locals that refer to other variables. */
  private bindRefLocals(
    statement: Extract<Statement, { kind: 'localDeclaration' }>,
    refType: Extract<TypeNode, { kind: 'refType' }>,
    context: BindContext
  ): BoundStatement {
    const isVar = refType.type.kind === 'varType' && !this.findTypeInScope('var', 0, context.fn.typeContext);
    const declaredType = isVar ? undefined : this.resolveType(refType.type, context.fn.typeContext);
    const statements = statement.declarators.map((declarator): BoundStatement => {
      // A value for an initializer still initializes the local, as Roslyn takes it, so its uses report no CS0165.
      const target =
        this.bindRefLocalTarget(statement, declarator, refType.isReadonly, declaredType, context) ??
        (declarator.initializer ? ({ kind: 'discard', type: ERROR_TYPE, row: declarator.row } as const) : undefined);
      const type = declaredType ?? (target?.kind === 'discard' ? undefined : target?.type) ?? ERROR_TYPE;
      const local = this.declareLocal(declarator.name, type, declarator, context);
      local.isRefLocal = true;
      this.rejectInSuspendable(local, declarator, context);
      local.refKind = refType.isReadonly ? 'in' : 'ref';
      local.isRefFixed = statement.isRefIteration === true;
      local.isReadonly = local.isRefFixed && refType.isReadonly;
      if (target !== undefined && target.kind !== 'discard') {
        local.refContext = this.refContextOf(target, context.fn);
        local.refScopeDepth = referentDepth(target);
      }
      return {
        kind: 'localDeclaration',
        local,
        value: undefined,
        refTarget: target,
        row: declarator.row,
        step: 'none',
      };
    });
    if (statement.isScoped) this.scopeLocals(statements, statement);
    if (statements.length === 1)
      return { ...(statements[0] as BoundStatement), row: statement.row, step: 'step' } as BoundStatement;
    return {
      kind: 'block',
      statements,
      capturedLocals: [],
      locals: [],
      row: statement.row,
      step: 'step',
      isDeclarationGroup: true,
    } as BoundBlock;
  }

  /** The variable a ref local's initializer `ref x` refers to, or undefined for a missing initializer or a value. */
  private bindRefLocalTarget(
    statement: Extract<Statement, { kind: 'localDeclaration' }>,
    declarator: VariableDeclarator,
    isReadonly: boolean,
    declaredType: Type | undefined,
    context: BindContext
  ): BoundLValue | undefined {
    const { initializer } = declarator;
    if (!initializer) {
      this.error(declarator, 'CS8174', '参照渡し変数の宣言には初期化子が必要です');
      return undefined;
    }
    if (initializer.kind !== 'refExpression') {
      this.reportValueForReference(initializer, declarator, context, isReadonly);
      return undefined;
    }
    if (statement.isRefIteration)
      return this.bindRefIterationTarget(initializer.operand, isReadonly, declaredType, context);
    const target = this.bindRefTarget(initializer.operand, isReadonly, context, 'local');
    if (declaredType && target.kind !== 'discard') this.checkRefType(target.type, declaredType, initializer);
    return target;
  }

  /**
   * The variable of `ref x`: one the program may assign, or for `ref readonly` any variable. A value that is no
   * variable is an error, as Roslyn reports it for a ref local's initializer or for a `return ref`.
   */
  // code-gauge-allow functionCognitiveComplexity -- Each branch is one kind of ref target with the error Roslyn reports for it, in Roslyn's check order.
  // code-gauge-allow functionNcss -- Each branch is one kind of ref target with the error Roslyn reports for it, in Roslyn's check order.
  bindRefTarget(operand: Expression, isReadonly: boolean, context: BindContext, use: RefTargetUse): BoundLValue {
    const bound = this.toValue(this.bindExpression(operand, context), operand);
    const isVariable = isReferable(bound);
    // A typeless expression, such as `[0]`, `new()`, or `default`, has had no error, as only converting it reports one,
    // so it is reported below as the value it is.
    if (bound.type.kind === 'error' && bound.kind !== 'unbound')
      return { kind: 'discard', type: ERROR_TYPE, row: operand.row };
    // A struct's `this` is a variable of its member, which no reference returns; a class's is a value, and so is a
    // readonly struct's outside its constructors, which only a `ref readonly` refers to.
    if (bound.kind === 'this') {
      const isStruct = isValueType(bound.type);
      const isWritable = isStruct && (isReadonly || this.isWritableThis(bound.type, context));
      if (use === 'return' && isWritable)
        this.refSafetyError(
          operand,
          'CS8170',
          "構造体メンバーは 'this' または他のインスタンス メンバーを参照渡しで返すことができません"
        );
      else if (use === 'return') this.refSafetyError(operand, 'CS8354', "参照渡しで 'this' を返すことはできません。");
      else if (!isWritable && use === 'reassign')
        this.error(operand, 'CS1510', 'ref または out 値は、割り当て可能な変数でなければなりません');
      else if (!isWritable)
        this.error(operand, 'CS1605', "'this' は読み取り専用なので、ref 値または out 値として使用できません");
      else return bound as BoundLValue;
      return { kind: 'discard', type: ERROR_TYPE, row: operand.row };
    }
    if (!isVariable) {
      const message =
        '参照渡しによって渡したり返したりすることができないため、このコンテキストで使用できない式があります';
      if (use === 'return') this.refSafetyError(operand, 'CS8156', message);
      // A `ref readonly` local or field declaration may refer to no value either, which Roslyn's binder reports where it
      // stands; an object initializer's ref field takes only a variable.
      else if ((use === 'local' || use === 'fieldInitializer') && isReadonly) this.error(operand, 'CS8156', message);
      else if (bound.kind === 'property' && use !== 'member')
        this.error(
          operand,
          'CS0206',
          '参照を返さないプロパティまたはインデクサーを out 値または ref 値として使用することはできません'
        );
      else this.error(operand, 'CS1510', 'ref または out 値は、割り当て可能な変数でなければなりません');
      return { kind: 'discard', type: ERROR_TYPE, row: operand.row };
    }
    if (isReadonly) return bound as BoundLValue;
    // A rejected reference takes no further checks, as its type's against the target's, which Roslyn leaves out.
    if (this.reportsReadonlyReference(bound, operand, use))
      return { kind: 'discard', type: ERROR_TYPE, row: operand.row };
    if (use === 'return' && this.reportsReadonlyFieldReturn(bound, operand)) return bound as BoundLValue;
    if (use === 'return' && this.reportsReadonlyThisReturn(bound, operand, context))
      return { kind: 'discard', type: ERROR_TYPE, row: operand.row };
    // A `ref readonly` field refers to what it may not write, named by the role as a method's or a property's is.
    if (bound.kind === 'field' && bound.field.byRef === 'readonly') {
      this.reportReadonlyTarget('フィールド', bound.field.name, operand, readonlyTargetUse(use));
      return { kind: 'discard', type: ERROR_TYPE, row: operand.row };
    }
    return this.checkAssignable(bound, operand, context, 'ref');
  }

  /**
   * Reports a ref conditional returned by writable reference with a read-only `this` on a side, which no reference
   * returns (CS8354), and the conditional besides as an expression that cannot be returned (CS8156), telling whether it
   * did.
   */
  private reportsReadonlyThisReturn(bound: BoundExpression, operand: Position, context: BindContext): boolean {
    if (bound.kind !== 'refConditional') return false;
    const sides = [bound.whenTrue, bound.whenFalse].filter(
      (side) => side.kind === 'this' && !this.isWritableThis(side.type, context)
    );
    if (sides.length === 0) return false;
    this.refSafetyError(
      operand,
      'CS8156',
      '参照渡しによって渡したり返したりすることができないため、このコンテキストで使用できない式があります'
    );
    for (const side of sides) this.refSafetyError(side.row, 'CS8354', "参照渡しで 'this' を返すことはできません。");
    return true;
  }

  /**
   * Reports a readonly field returned by writable reference (CS8160, CS8161), and a ref conditional with one on a side
   * besides as an expression that cannot be returned (CS8156), telling whether it did.
   */
  private reportsReadonlyFieldReturn(bound: BoundExpression, operand: Position): boolean {
    if (bound.kind === 'refConditional') {
      const side = (target: BoundLValue): boolean =>
        this.reportsReadonlyFieldReturn(target as BoundExpression, { row: target.row, column: operand.column });
      const whenTrue = side(bound.whenTrue);
      const whenFalse = side(bound.whenFalse);
      if (!whenTrue && !whenFalse) return false;
      this.refSafetyError(
        operand,
        'CS8156',
        '参照渡しによって渡したり返したりすることができないため、このコンテキストで使用できない式があります'
      );
      return true;
    }
    const field = bound.kind === 'field' || bound.kind === 'staticField' ? bound.field : undefined;
    if (!field?.isReadonly) return false;
    if (field.isStatic)
      this.error(operand, 'CS8161', '静的な読み取り専用フィールドを書き込み可能な参照渡しで返すことはできません');
    else this.error(operand, 'CS8160', '読み取り専用フィールドを書き込み可能な参照渡しで返すことはできません');
    return true;
  }

  /**
   * Reports a value where a reference must be initialized with `ref x`; Roslyn also takes the value for the variable,
   * so a value that is no variable reports CS1510 besides, or CS8156 for a `ref readonly` reference.
   */
  reportValueForReference(
    initializer: Expression,
    position: Position,
    context: BindContext,
    isReadonly: boolean
  ): void {
    const bound = this.bindValue(initializer, context);
    this.error(position, 'CS8172', '値を使用して参照渡し変数を初期化することはできません');
    if (bound.type.kind === 'error' || isReferable(bound)) return;
    if (isReadonly)
      this.error(
        position,
        'CS8156',
        '参照渡しによって渡したり返したりすることができないため、このコンテキストで使用できない式があります'
      );
    else this.error(position, 'CS1510', 'ref または out 値は、割り当て可能な変数でなければなりません');
  }

  /** `F = ref x` in an object initializer, which makes a ref field refer to the variable. */
  bindRefMemberInitializer(
    target: BoundLValue,
    member: MemberInitializer,
    value: Extract<Expression, { kind: 'refExpression' }>,
    context: BindContext
  ): BoundMemberInit {
    const field = target.kind === 'field' ? target.field : undefined;
    if (!field?.byRef) {
      this.bindValue(value.operand, context);
      if (target.type.kind !== 'error') this.error(member, 'CS8373', 'ref 代入の左辺は ref 変数である必要があります。');
      const discard: BoundLValue = { kind: 'discard', type: ERROR_TYPE, row: member.row };
      return { kind: 'memberInit', target: discard, value: undefined, nested: undefined };
    }
    const refTarget = this.bindRefTarget(value.operand, field.byRef === 'readonly', context, 'member');
    if (refTarget.kind !== 'discard') this.checkRefType(refTarget.type, target.type, value);
    return { kind: 'memberInit', target, value: undefined, refTarget, nested: undefined };
  }

  /** Reports a call or property returning by `ref readonly` that a writable reference takes, telling whether it did. */
  private reportsReadonlyReference(bound: BoundExpression, operand: Position, use: RefTargetUse): boolean {
    if (this.reportsReadonlyParameterReference(bound, operand, use)) return true;
    if (bound.kind === 'property' && bound.property.returnsByRef === 'readonly') {
      this.reportReadonlyRefProperty(bound.property, operand, readonlyReferenceCode(use));
      return true;
    }
    const method =
      bound.kind === 'call' && bound.method.returnsByRef === 'readonly'
        ? bound.method.name
        : bound.kind === 'invokeDelegate' && bound.returnsByRef === 'readonly'
          ? 'Invoke'
          : undefined;
    if (method) {
      this.reportReadonlyTarget('メソッド', method, operand, readonlyTargetUse(use));
      return true;
    }
    return false;
  }

  /**
   * Reports a writable reference to an `in` or `ref readonly` parameter (CS8329, CS8333) or, returned, to a member of
   * its struct (CS8334), as Roslyn names a read-only variable; tells whether it did.
   */
  private reportsReadonlyParameterReference(bound: BoundExpression, operand: Position, use: RefTargetUse): boolean {
    let holder = bound;
    while (holder.kind === 'field' && isValueType(holder.receiver.type)) holder = holder.receiver;
    if (holder.kind !== 'local' || !holder.local.isParameter || holder.local.refKind !== 'in') return false;
    const name = holder.local.name;
    if (holder !== bound) {
      // A member referred to by a ref local is CS8330, which the assignability check reports.
      if (use !== 'return') return false;
      this.error(
        operand,
        'CS8334',
        `変数 '${name}' のメンバーは読み取り専用の変数であるため、書き込み可能な参照によって返すことはできません`
      );
    } else this.reportReadonlyTarget('変数', name, operand, readonlyTargetUse(use));
    return true;
  }

  /** Reports a variable of another type than a ref local's or a method's, which a reference may not convert. */
  checkRefType(actual: Type, expected: Type, position: Position): void {
    if (expected.kind === 'error' || actual.kind === 'error' || sameType(actual, expected)) return;
    this.error(
      position,
      'CS8173',
      `式は参照渡しで割り当てられるため、型 '${displayType(expected)}' でなければなりません`
    );
  }

  /** How long the variable a reference refers to lives: beyond the method (`return`), or only while it runs. */
  refScopeOf(target: BoundLValue, fn: FunctionScope): 'return' | 'local' {
    return this.refContextOf(target, fn) === 'local' ? 'local' : 'return';
  }

  /** How far the variable a reference refers to lives (Roslyn's ref-safe-context). */
  refContextOf(target: BoundLValue, fn: FunctionScope): SafeContext {
    switch (target.kind) {
      case 'local': {
        const { local } = target;
        if (local.isRefLocal) return local.refContext;
        return local.isParameter && !local.isScoped && (local.refKind === 'ref' || local.refKind === 'in')
          ? 'return'
          : 'local';
      }
      case 'field': {
        // A ref field refers to what the ref struct holding it may refer to.
        if (target.field.byRef) return this.valueContextOf(target.receiver, fn);
        // A field of an object lives on the heap; a field of a struct lives where the struct does.
        if (!isValueType(target.receiver.type)) return 'caller';
        const receiver = target.receiver;
        return [
          'local',
          'field',
          'staticField',
          'element',
          'implicitIndex',
          'call',
          'property',
          'deref',
          'refConditional',
          'invokeDelegate',
        ].includes(receiver.kind)
          ? this.refContextOf(receiver as BoundLValue, fn)
          : 'local';
      }
      // A pointer's target is memory the program manages, which Roslyn lets go anywhere.
      case 'staticField':
      case 'element':
      case 'deref': {
        return 'caller';
      }
      case 'refConditional': {
        return narrowerContext(this.refContextOf(target.whenTrue, fn), this.refContextOf(target.whenFalse, fn));
      }
      case 'implicitIndex': {
        return this.refContextOf(target.access as BoundLValue, fn);
      }
      case 'call':
      case 'invokeDelegate':
      case 'property': {
        // What a method returns by reference lives as long as the variables and ref struct values passed to it.
        return this.argumentsContext(this.invocationOf(target) as Invocation, fn);
      }
      default: {
        return 'local';
      }
    }
  }

  /**
   * The arguments of a call-like expression with the parameters they are passed to, and its receiver, which Roslyn's
   * method-arguments-must-match rule reads for every form alike: a call, a delegate invocation, a property or indexer,
   * and an object creation.
   */
  private invocationOf(expression: BoundExpression): Invocation | undefined {
    switch (expression.kind) {
      case 'call': {
        const { method } = expression;
        return {
          args: expression.args,
          receiver: expression.receiver,
          parameters: method.parameters,
          name: () => displayMethod(method),
        };
      }
      case 'invokeDelegate': {
        const delegate = expression.target.type;
        const invoke = delegate.kind === 'named' ? delegate.symbol.invoke : undefined;
        if (!invoke) return undefined;
        return {
          args: expression.args,
          receiver: undefined,
          parameters: invoke.parameters,
          name: () => `${displayType(delegate)}.Invoke(${displayParameters(invoke.parameters)})`,
        };
      }
      case 'property': {
        return {
          args: expression.args,
          receiver: expression.receiver,
          parameters: expression.property.parameters,
          // An indexer is named with its parameters' kinds, as `P.this[in int]`.
          name: () =>
            expression.property.parameters.length > 0
              ? `${displayType(expression.owner)}.this[${displayParameters(expression.property.parameters)}]`
              : propertyDisplay(expression),
        };
      }
      case 'new': {
        const { constructor } = expression;
        return {
          args: expression.args,
          receiver: undefined,
          parameters: constructor?.parameters ?? [],
          name: () => (constructor ? displayMethod(constructor) : ''),
        };
      }
      default: {
        return undefined;
      }
    }
  }

  /**
   * How far an argument lets what the call returns refer: a `ref` one's variable, an `in` one's variable or, for a
   * value, the temporary that holds it, and a ref struct value's own context. A `scoped` parameter keeps the call from
   * capturing its variable, and its value too unless it is passed by reference, and so does an `out` one (C# 11).
   */
  private argumentContext(arg: BoundArgument, parameter: ParameterSymbol | undefined, fn: FunctionScope): SafeContext {
    if (parameter?.refKind === 'out' || (parameter?.isScoped && !parameter.refKind)) return 'caller';
    const value = this.valueContextOf(arg.kind === 'refArgument' ? (arg.target as BoundExpression) : arg, fn);
    if (parameter?.isScoped) return value;
    if (arg.kind === 'refArgument') return narrowerContext(value, this.refContextOf(arg.target, fn));
    if (parameter?.refKind !== 'in') return value;
    const reference = isVariable(arg, false) ? this.refContextOf(arg as BoundLValue, fn) : 'local';
    return narrowerContext(value, reference);
  }

  /**
   * How far the variables that a ref struct value may refer to live (Roslyn's safe-context); a value of another type
   * refers to none, so it goes anywhere.
   */
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  // code-gauge-allow functionNcss -- One case per kind of expression whose safe context the C# ref safety rules define.
  valueContextOf(value: BoundExpression, fn: FunctionScope): SafeContext {
    if (!isRefLikeType(value.type)) return 'caller';
    const invocation = this.invocationOf(value);
    if (invocation && value.kind !== 'new') return this.argumentsContext(invocation, fn);
    switch (value.kind) {
      case 'local': {
        if (value.local.isParameter) return value.local.isScoped && !value.local.refKind ? 'local' : 'caller';
        return value.local.valueContext;
      }
      case 'this': {
        // A constructor's `this` is like an `out` parameter, which its ref parameters may outlive no further.
        return fn.method.kind === 'constructor' && fn.kind !== 'lambda' ? 'return' : 'caller';
      }
      case 'field': {
        return this.valueContextOf(value.receiver, fn);
      }
      case 'new': {
        let context = this.argumentsContext(invocation as Invocation, fn);
        for (const entry of value.initializer ?? [])
          if (entry.kind === 'memberInit') {
            if (entry.refTarget) context = narrowerContext(context, this.refContextOf(entry.refTarget, fn));
            else if (entry.value) context = narrowerContext(context, this.valueContextOf(entry.value, fn));
          }
        return context;
      }
      case 'conditional': {
        return narrowerContext(this.valueContextOf(value.whenTrue, fn), this.valueContextOf(value.whenFalse, fn));
      }
      case 'switch': {
        return this.narrowestValueContext(
          value.arms.map((arm) => arm.value),
          fn
        );
      }
      case 'sequence':
      case 'assign': {
        return this.valueContextOf(value.value, fn);
      }
      default: {
        // Any other expression refers to no more than its operands do.
        return this.narrowestValueContext(operandsOf(value), fn);
      }
    }
  }

  /** The narrowest of the values' contexts, which a value made of them refers to no further than. */
  private narrowestValueContext(values: BoundExpression[], fn: FunctionScope): SafeContext {
    let context: SafeContext = 'caller';
    for (const value of values) context = narrowerContext(context, this.valueContextOf(value, fn));
    return context;
  }

  /** How far what a call returns may refer to: no further than the variables and ref struct values passed to it. */
  private argumentsContext({ args, receiver, parameters }: Invocation, fn: FunctionScope): SafeContext {
    let context: SafeContext = receiver ? this.valueContextOf(receiver, fn) : 'caller';
    for (const [index, arg] of args.entries())
      context = narrowerContext(context, this.argumentContext(arg, parameters[index], fn));
    return context;
  }

  /** Reports a ref struct value that may refer to variables dying before `required`, where it goes. */
  checkValueEscape(value: BoundExpression, required: SafeContext, context: BindContext): void {
    if (!isRefLikeType(value.type) || outlives(this.valueContextOf(value, context.fn), required)) return;
    this.reportValueEscape(value, value.row, required, context.fn);
  }

  /**
   * Reports a ref struct value that goes too far, as Roslyn names it: a local, or the call or creation whose argument
   * (reported first) dies too soon.
   */
  private reportValueEscape(
    value: BoundExpression,
    position: Position | number,
    required: SafeContext,
    fn: FunctionScope
  ): void {
    // A conditional or switch reports the first branch or arm that goes too far.
    const branch =
      value.kind === 'conditional'
        ? [value.whenTrue, value.whenFalse]
        : value.kind === 'switch'
          ? value.arms.map((arm) => arm.value)
          : [];
    const escaping = branch.find((part) => !outlives(this.valueContextOf(part, fn), required));
    if (escaping) {
      this.reportValueEscape(escaping, position, required, fn);
      return;
    }
    if (this.reportsArgumentEscape(value, position, required, fn)) return;
    const name =
      value.kind === 'local' ? escapingLocalName(value.local) : this.describeEscapingValue(value, required, fn);
    this.refSafetyError(
      position,
      'CS8352',
      `参照される変数が宣言のスコープ外に公開される可能性があるため、このコンテキストで変数 '${name}' を使用することはできません`
    );
  }

  /**
   * Reports a call-like expression's argument, or receiver, that lets what it gives go too far, and the call itself
   * (CS8347) for an argument, as Roslyn does; tells whether one did.
   */
  private reportsArgumentEscape(
    value: BoundExpression,
    position: Position | number,
    required: SafeContext,
    fn: FunctionScope
  ): boolean {
    const invocation = this.invocationOf(value);
    if (!invocation) return false;
    const { args, receiver, parameters, name } = invocation;
    if (receiver && !outlives(this.valueContextOf(receiver, fn), required)) {
      this.reportValueEscape(receiver, position, required, fn);
      return true;
    }
    const offending = args.findIndex(
      (arg, index) => !outlives(this.argumentContext(arg, parameters[index], fn), required)
    );
    if (offending === -1) return false;
    const arg = args[offending];
    if (arg.kind === 'refArgument') this.reportRefEscape(arg.target, arg.row, fn);
    else if (parameters[offending]?.refKind === 'in' && !outlives(this.valueContextOf(arg, fn), required))
      this.reportValueEscape(arg, arg.row, required, fn);
    else if (parameters[offending]?.refKind === 'in')
      if (isVariable(arg, false)) this.reportRefEscape(arg as BoundLValue, arg.row, fn);
      else
        this.refSafetyError(
          arg.row,
          'CS8156',
          '参照渡しによって渡したり返したりすることができないため、このコンテキストで使用できない式があります'
        );
    else this.reportValueEscape(arg, arg.row, required, fn);
    this.refSafetyError(
      position,
      'CS8347',
      `パラメーター '${parameters[offending]?.name}' によって参照される変数が宣言のスコープ外に公開される可能性があるため、このコンテキストで '${name()}' の結果を使用することはできません`
    );
    return true;
  }

  /** How Roslyn names a ref struct value that goes too far: by the source of its `F = ref x` initializer, as here. */
  private describeEscapingValue(value: BoundExpression, required: SafeContext, fn: FunctionScope): string {
    const entry =
      value.kind === 'new'
        ? value.initializer?.find(
            (candidate) =>
              candidate.kind === 'memberInit' &&
              candidate.refTarget !== undefined &&
              !outlives(this.refContextOf(candidate.refTarget, fn), required)
          )
        : undefined;
    if (entry?.kind !== 'memberInit' || entry.target.kind !== 'field' || !entry.refTarget)
      return displayType(value.type);
    const target = entry.refTarget;
    const targetName = target.kind === 'local' ? target.local.name : this.describeRefTarget(target);
    return `${entry.target.field.name} = ref ${targetName}`;
  }

  /** Reports a `return ref` of a parameter, or of its member, that does not outlive the method. */
  private reportParameterEscape(local: LocalSymbol, isMember: boolean, position: Position | number): void {
    // An `out` parameter is scoped by default (C# 11), as a `scoped ref` one is.
    if ((local.isScoped || local.refKind === 'out') && local.refKind !== undefined)
      this.refSafetyError(
        position,
        isMember ? 'CS9076' : 'CS9075',
        isMember
          ? `現在のメソッドに範囲指定されているため、パラメーター '${local.name}' のメンバーを参照渡しで返すことはできません`
          : `現在のメソッドに範囲指定されているため、参照渡し '${local.name}' でパラメーターを返すことはできません`
      );
    else if (isMember)
      this.refSafetyError(
        position,
        'CS8167',
        `ref パラメーターでも out パラメーターでもないため、パラメーター '${local.name}' のメンバーを参照渡しで返すことはできません`
      );
    else
      this.refSafetyError(
        position,
        'CS8166',
        `参照 '${local.name}' は ref パラメーターではないため、パラメーターを返すことができません`
      );
  }

  /** Reports a `return ref` of a variable that does not outlive the method, as Roslyn names the variable. */
  private reportRefEscape(target: BoundLValue, position: Position | number, fn: FunctionScope): void {
    // A ref field refers to what its ref struct may, and a call returning by ref to what its arguments may, which
    // Roslyn reports as the argument and then the call (CS8347).
    if (target.kind === 'field' && target.field.byRef) this.reportValueEscape(target.receiver, position, 'return', fn);
    else if (['call', 'invokeDelegate', 'property'].includes(target.kind))
      this.reportsArgumentEscape(target as BoundExpression, position, 'return', fn);
    else if (target.kind === 'refConditional') {
      // Either side of `c ? ref a : ref b` may be the variable; Roslyn reports the first that does not escape.
      const side = [target.whenTrue, target.whenFalse].find((candidate) => this.refScopeOf(candidate, fn) !== 'return');
      if (side) this.reportRefEscape(side, position, fn);
    } else this.reportVariableEscape(target, position);
  }

  /** Reports a `return ref` of a variable of the method's own, as Roslyn names it. */
  private reportVariableEscape(target: BoundLValue, position: Position | number): void {
    let root: BoundExpression = target as BoundExpression;
    let isMember = false;
    while (root.kind === 'field' && isValueType(root.receiver.type)) {
      root = root.receiver;
      isMember = true;
    }
    if (root.kind === 'this') {
      this.refSafetyError(
        position,
        'CS8170',
        "構造体メンバーは 'this' または他のインスタンス メンバーを参照渡しで返すことができません"
      );
      return;
    }
    if (root.kind === 'local') {
      const { local } = root;
      if (local.isRefLocal) {
        this.refSafetyError(
          position,
          'CS8157',
          `'${local.name}' は参照渡しで返せない値に初期化されたため、参照渡しで返すことができません`
        );
        return;
      }
      if (local.isParameter) {
        this.reportParameterEscape(local, isMember, position);
        return;
      }
      if (isMember)
        this.refSafetyError(
          position,
          'CS8169',
          `ローカル変数 '${local.name}' は ref ローカル変数ではないため、そのメンバーを参照渡しで返すことはできません`
        );
      else
        this.refSafetyError(
          position,
          'CS8168',
          `ローカル変数 '${local.name}' は ref ローカル変数ではないため、参照渡しで返すことはできません`
        );
      return;
    }
    this.refSafetyError(
      position,
      'CS8156',
      '参照渡しによって渡したり返したりすることができないため、このコンテキストで使用できない式があります'
    );
  }

  private bindDeclarator(
    declarator: VariableDeclarator,
    declaredType: Type | undefined,
    isConst: boolean,
    context: BindContext
  ): BoundStatement {
    const { initializer } = declarator;
    const saved = this.diagnostics.length;
    const inferred = declaredType ? { type: declaredType, value: undefined } : this.implicitLocal(declarator, context);
    const { type } = inferred;
    let { value } = inferred;
    if (type.kind === 'named' && type.symbol.isStatic) {
      this.error(declarator, 'CS0723', `スタティック型 '${displayType(type)}' の変数を宣言することはできません`);
    }
    // The variable is in scope in its own initializer, where using it is an error of definite assignment.
    const local = this.declareLocal(declarator.name, type, declarator, context);
    if (
      initializer?.kind === 'stackalloc' &&
      !initializer.isParenthesized &&
      declaredType &&
      isPointerType(declaredType)
    )
      value = this.convert(
        this.bindStackalloc(initializer, pointeeOf(declaredType), context),
        declaredType,
        initializer
      );
    if (initializer?.kind === 'refExpression') {
      // Roslyn still takes the variable as initialized, so no CS0165 follows.
      this.error(declarator, 'CS8171', '参照を使用して値渡し変数を初期化することはできません');
      value ??= this.bindAs(initializer.operand, type, context);
      return { kind: 'localDeclaration', local, value, row: declarator.row, step: 'none' };
    }
    if (initializer && !value) {
      value =
        initializer.kind === 'arrayInitializer'
          ? this.bindArrayInitializer(initializer, type, context)
          : this.bindAs(initializer, type, context);
    }
    if (isConst) this.checkLocalConstant(declarator, local, value, type, this.diagnostics.length > saved);
    // A ref struct local may refer to what its initializer refers to, and later takes nothing that dies sooner.
    if (value && isRefLikeType(type)) local.valueContext = this.valueContextOf(value, context.fn);
    return { kind: 'localDeclaration', local, value, row: declarator.row, step: 'none' };
  }

  /**
   * The type of an implicitly typed local and its initializer's value when binding gives it: `var p = stackalloc ...`
   * declares a pointer in unsafe code, as Roslyn types the local `T*` there.
   */
  private implicitLocal(declarator: VariableDeclarator, context: BindContext): { type: Type; value?: BoundExpression } {
    const { initializer } = declarator;
    if (initializer?.kind !== 'stackalloc' || !initializer.isUnsafe || initializer.isParenthesized)
      return this.inferLocalType(declarator, context);
    const value = this.bindStackalloc(initializer, undefined, context);
    return { type: value.type, value };
  }

  /** The type of an implicitly typed local, from its initializer, which it binds when that gives the type. */
  private inferLocalType(
    declarator: VariableDeclarator,
    context: BindContext
  ): { type: Type; value?: BoundExpression } {
    const { initializer } = declarator;
    if (!initializer) {
      this.error(declarator, 'CS0818', '暗黙的に型指定された変数は初期化される必要があります');
      return { type: ERROR_TYPE };
    }
    if (initializer.kind === 'arrayInitializer') {
      this.error(declarator, 'CS0820', '配列初期化子で暗黙的に型指定された変数を初期化することはできません');
      return { type: ERROR_TYPE };
    }
    // `var x = ref y;` takes its type from `y`, and the declarator then reports CS8171 for the `ref`.
    if (initializer.kind === 'refExpression') {
      const operand = this.bindValue(initializer.operand, context);
      return { type: operand.type, value: operand };
    }
    const bound = this.bindValue(initializer, context);
    if (bound.type.kind === 'null' && bound.kind !== 'unbound') {
      this.error(declarator, 'CS0815', '<null> を暗黙的に型指定された変数に割り当てることはできません');
      return { type: ERROR_TYPE };
    }
    if (bound.type.kind === 'void') {
      this.error(declarator, 'CS0815', 'void を暗黙的に型指定された変数に割り当てることはできません');
      return { type: ERROR_TYPE };
    }
    if (bound.kind !== 'unbound') return { type: bound.type, value: bound };
    if (bound.methodGroup && (bound.methodGroup as { isAddressOf?: boolean }).isAddressOf) {
      this.error(declarator, 'CS0815', '&メソッド グループ を暗黙的に型指定された変数に割り当てることはできません');
      return { type: ERROR_TYPE };
    }
    const natural = this.naturalTypeOf(bound);
    if (!natural) {
      this.reportWithoutNaturalType(bound, declarator);
      return { type: ERROR_TYPE };
    }
    return { type: natural, value: this.convert(bound, natural, declarator) };
  }

  protected reportWithoutNaturalType(bound: Extract<BoundExpression, { kind: 'unbound' }>, declarator: Position): void {
    const what = bound.node.kind === 'lambda' || bound.methodGroup ? undefined : bound.node.kind;
    if (what === 'default') this.error(declarator, 'CS8716', '既定のリテラルのターゲット型がありません。');
    else if (what === 'implicitNew') this.error(declarator, 'CS8754', "'new()' のターゲット型がありません");
    else if (what === 'collection') this.error(declarator, 'CS9176', 'コレクション式のターゲット型がありません。');
    else if (what === 'switch') this.error(bound.node, 'CS8506', 'switch 式に最適な型が見つかりませんでした。');
    else if (what === 'conditional') this.reportConditionalWithoutType(bound.node);
    else if (what === 'tuple')
      this.error(declarator, 'CS0815', `(${'?'}) を暗黙的に型指定された変数に割り当てることはできません`);
    else this.error(declarator, 'CS8917', 'デリゲート型を推論できませんでした。');
  }

  private checkLocalConstant(
    declarator: VariableDeclarator,
    local: LocalSymbol,
    value: BoundExpression | undefined,
    type: Type,
    hasErrors: boolean
  ): void {
    local.isConst = true;
    // The parser rejects a constant without a value, so `value` is the initializer's. An initializer with errors, as
    // an overflow (CS0220), is no constant that Roslyn reports again.
    if (value?.kind === 'constant') local.constantValue = value.value;
    else if (value && value.type.kind !== 'error' && !hasErrors)
      this.error(declarator, 'CS0133', `'${declarator.name}' に割り当てられた式は定数でなければなりません`);
    if (type.kind !== 'error' && !this.isConstantType(type))
      this.error(declarator, 'CS0283', `型 '${displayType(type)}' を const 宣言することはできません`);
  }

  /** Whether a type may be that of a constant. */
  protected isConstantType(type: Type): boolean {
    const special = specialOf(type);
    if (special && LITERAL_TYPES.has(special)) return true;
    if (type.kind === 'named' && type.symbol.kind === 'enum') return true;
    return isReferenceType(type) && !isPointerType(type);
  }

  private bindFor(statement: Extract<Statement, { kind: 'for' }>, context: BindContext): BoundStatement {
    const scope = new LocalScope(context.scope, context.fn);
    const inner: BindContext = { scope, fn: context.fn };
    const initializers: BoundStatement[] = [];
    if (statement.initializer?.kind === 'declaration') {
      const declaration = statement.initializer;
      const bound = this.bindLocalDeclaration(
        {
          kind: 'localDeclaration',
          isConst: false,
          type: declaration.type,
          declarators: declaration.declarators,
          row: statement.row,
          column: statement.column,
        },
        inner
      );
      initializers.push(bound);
    } else if (statement.initializer?.kind === 'deconstruction') {
      initializers.push(this.bindDeconstruction(statement.initializer.statement, inner));
    } else if (statement.initializer) {
      for (const expression of statement.initializer.expressions) {
        const bound = this.bindUnusedValue(expression, inner);
        this.requireStatementExpression(bound, expression);
        initializers.push({ kind: 'expression', expression: bound, row: statement.row, step: 'none' });
      }
    }
    const condition = statement.condition ? this.bindCondition(statement.condition, inner) : undefined;
    const updates = statement.updates.map((update) => {
      const bound = this.bindUnusedValue(update, inner);
      this.requireStatementExpression(bound, update);
      return bound;
    });
    const body = this.inLoop(inner, () => this.bindEmbedded(statement.body, inner));
    return {
      kind: 'for',
      initializers,
      condition,
      updates,
      body,
      capturedLocals: [],
      locals: scope.locals,
      row: statement.row,
      step: 'step',
    };
  }

  // code-gauge-allow functionNcss -- How foreach binds its variable: by value, by deconstruction, or as a discard.
  /** Binds a foreach loop, over its collection or, for a collection already reported, over an error-typed one. */
  private bindForeach(
    statement: Extract<Statement, { kind: 'foreach' }>,
    context: BindContext,
    reported?: BoundExpression
  ): BoundStatement {
    let collection = reported ?? this.bindTypedValue(statement.collection, context);
    if (collection.type.kind === 'null') {
      this.reportNullCollection(statement.collection);
      collection = { kind: 'default', type: ERROR_TYPE, row: collection.row };
    }
    if (isDynamicType(collection.type)) this.unsupported(statement.collection, 'dynamic の値に対する foreach');
    const scope = new LocalScope(context.scope, context.fn);
    const inner: BindContext = { scope, fn: context.fn };
    const { iteration, elementType } = this.foreachIteration(statement, collection, inner);
    if (statement.type.kind === 'refType')
      return this.bindRefForeach(statement, statement.type, { collection, iteration, elementType }, inner);
    const isVar = statement.type.kind === 'varType';
    const declaredType = isVar ? elementType : this.resolveType(statement.type, context.fn.typeContext);
    let variable: LocalSymbol;
    let deconstruction: BoundExpression | undefined;
    let elementConversion: BoundExpression | undefined;
    if (statement.variable.kind === 'parenthesized') {
      variable = new LocalSymbol('\0element', elementType, statement.row, statement.column);
      variable.isHidden = true;
      context.fn.addLocal(variable);
      const targets = this.declareDeconstructed(
        statement.variable,
        isVar ? undefined : declaredType,
        elementType,
        inner
      );
      deconstruction = {
        kind: 'deconstructAssign',
        targets,
        value: { kind: 'local', local: variable, type: elementType, row: statement.row },
        type: VOID_TYPE,
        row: statement.row,
      };
      for (const local of scope.locals) {
        local.isReadonly = true;
      }
    } else if (statement.variable.kind === 'discard') {
      variable = new LocalSymbol('\0element', elementType, statement.row, statement.column);
      variable.isHidden = true;
      context.fn.addLocal(variable);
    } else {
      variable = this.declareLocal(statement.variable.name, declaredType, statement.variable, inner);
      variable.isReadonly = true;
      if (!sameType(declaredType, elementType)) {
        elementConversion = this.convert(
          { kind: 'compoundOperand', type: elementType, row: statement.row },
          declaredType,
          statement,
          'explicit'
        );
      }
    }
    const body = this.inLoop(inner, () => this.bindEmbedded(statement.body, inner));
    const storesAnswer = this.isAnswered(declaredType) || statement.variable.kind === 'parenthesized';
    return {
      kind: 'foreach',
      collection,
      iteration,
      variable,
      deconstruction,
      locals: scope.locals,
      body,
      elementConversion,
      bindingStoresAnswer: storesAnswer,
      row: statement.row,
      step: 'step',
    };
  }

  /** How foreach goes through a collection's elements, and their type: an array's, a string's, or the pattern's. */
  private foreachIteration(
    statement: Extract<Statement, { kind: 'foreach' }>,
    collection: BoundExpression,
    inner: BindContext
  ): { iteration: ForeachKind; elementType: Type } {
    const type = collection.type;
    if (type.kind === 'error') return { iteration: { kind: 'array', rank: 1 }, elementType: ERROR_TYPE };
    if (type.kind === 'array') return { iteration: { kind: 'array', rank: type.rank }, elementType: type.element };
    if (specialOf(type) === 'string') return { iteration: { kind: 'string' }, elementType: this.specialType('char') };
    const found = this.enumeratorPattern(type, statement.collection, inner);
    if (found) return { iteration: found.iteration, elementType: found.elementType };
    const display = collection.kind === 'unbound' ? 'ラムダ式' : displayType(type);
    // A type that `await foreach` would iterate gets the hint to use that instead.
    if (this.hasMethod(type, 'GetAsyncEnumerator', inner))
      this.error(
        statement.collection,
        'CS8414',
        `'${display}' は 'GetEnumerator' のパブリック インスタンスまたは拡張機能の定義を含んでいないため、型 '${display}' の変数に対して foreach ステートメントを使用することはできません。'foreach' ではなく 'await foreach' ですか?`
      );
    else
      this.error(
        statement.collection,
        'CS1579',
        `'${display}' は 'GetEnumerator' のパブリック インスタンスまたは拡張機能の定義を含んでいないため、型 '${display}' の変数に対して foreach ステートメントを使用することはできません`
      );
    return { iteration: { kind: 'array', rank: 1 }, elementType: ERROR_TYPE };
  }

  /**
   * `foreach (ref T x in e)` and `foreach (ref readonly T x in e)`, whose variable refers to the variable that the
   * enumerator's `Current` returns by reference; an array's elements or a `Current` by value give no variable.
   */
  private bindRefForeach(
    statement: Extract<Statement, { kind: 'foreach' }>,
    refType: Extract<TypeNode, { kind: 'refType' }>,
    found: { collection: BoundExpression; iteration: ForeachKind; elementType: Type },
    inner: BindContext
  ): BoundStatement {
    const { iteration, elementType } = found;
    const isVar = refType.type.kind === 'varType' && !this.findTypeInScope('var', 0, inner.fn.typeContext);
    const declaredType = isVar ? elementType : this.resolveType(refType.type, inner.fn.typeContext);
    const byRef = iteration.kind === 'enumerator' ? iteration.current.returnsByRef : undefined;
    if (elementType.kind !== 'error')
      this.checkRefIteration(byRef, refType.isReadonly, elementType, declaredType, statement.collection);
    const designation = statement.variable;
    let variable: LocalSymbol;
    if (designation.kind === 'single') variable = this.declareLocal(designation.name, declaredType, designation, inner);
    else {
      // The parser takes `ref` before a parenthesized designation for an expression, so only a discard comes here.
      variable = new LocalSymbol('\0element', declaredType, statement.row, statement.column);
      variable.isHidden = true;
      inner.fn.addLocal(variable);
    }
    variable.isRefLocal = true;
    if (!variable.isHidden) this.rejectInSuspendable(variable, statement, inner);
    variable.isRefFixed = true;
    variable.refKind = refType.isReadonly ? 'in' : 'ref';
    variable.isReadonly = refType.isReadonly;
    // What `Current` returns by reference outlives the method, as what a call without ref arguments returns does.
    variable.refContext = 'caller';
    const body = this.inLoop(inner, () => this.bindEmbedded(statement.body, inner));
    return {
      kind: 'foreach',
      collection: found.collection,
      iteration,
      variable,
      isRef: true,
      deconstruction: undefined,
      locals: inner.scope.locals,
      body,
      elementConversion: undefined,
      bindingStoresAnswer: this.isAnswered(declaredType),
      row: statement.row,
      step: 'step',
    };
  }

  /** Reports a `Current` that gives no variable a ref iteration variable of its type may refer to. */
  private checkRefIteration(
    byRef: 'ref' | 'readonly' | undefined,
    isReadonly: boolean,
    elementType: Type,
    declaredType: Type,
    position: Position
  ): boolean {
    if (!byRef) this.error(position, 'CS1510', 'ref または out 値は、割り当て可能な変数でなければなりません');
    else if (byRef === 'readonly' && !isReadonly)
      this.error(
        position,
        'CS8331',
        "メソッド に割り当てることができません。'Current.get' は読み取り専用変数であるため、ref 割り当ての右辺として使用することはできません。"
      );
    else {
      this.checkRefType(elementType, declaredType, position);
      return true;
    }
    return false;
  }

  /** The `Current` of an `await foreach` enumerator that a ref iteration variable refers to. */
  private bindRefIterationTarget(
    current: Expression,
    isReadonly: boolean,
    declaredType: Type | undefined,
    context: BindContext
  ): BoundLValue {
    const bound = this.toValue(this.bindExpression(current, context), current);
    if (bound.type.kind === 'error') return { kind: 'discard', type: ERROR_TYPE, row: current.row };
    const byRef = bound.kind === 'property' ? bound.property.returnsByRef : undefined;
    if (!this.checkRefIteration(byRef, isReadonly, bound.type, declaredType ?? bound.type, current))
      return { kind: 'discard', type: ERROR_TYPE, row: current.row };
    return bound as BoundLValue;
  }

  /**
   * Reports CS0201 for an expression that stands as a statement but is not one that may. An expression that failed to
   * bind is judged by its syntax, as Roslyn does, so that `x.Missing;` reports both errors and `Missing();` one. The
   * statement drops the expression's value.
   */
  private requireStatementExpression(expression: BoundExpression, node: Expression): void {
    discardResult(expression);
    if (expression.type.kind === 'error' ? isStatementSyntax(node) : this.isStatementExpression(expression)) return;
    // An instance compound assignment operator binds to a call followed by the target's value.
    if (expression.kind === 'sequence' && isStatementSyntax(node)) return;
    this.error(
      node,
      'CS0201',
      '代入、呼び出し、インクリメント、デクリメント、新しいオブジェクトの式のみがステートメントとして使用できます'
    );
  }

  /** Whether learners write down a variable's value in a trace: numbers, characters, booleans, and strings. */
  protected isAnswered(type: Type): boolean {
    const special = specialOf(nullableUnderlying(type) ?? type);
    if (special && LITERAL_TYPES.has(special)) return true;
    return type.kind === 'named' && type.symbol.kind === 'enum';
  }

  /** Whether the enumerator that an expression gives has a `DisposeAsync()` or implements `IAsyncDisposable`. */
  private isAsyncDisposable(getEnumerator: Expression, context: BindContext): boolean {
    const type = this.quietly(() => this.bindTypedValue(getEnumerator, context).type);
    if (!type || type.kind === 'error') return true;
    if (this.hasMethod(type, 'DisposeAsync', context)) return true;
    const disposable = this.library.typeNamed('System.IAsyncDisposable').declaredType;
    return this.conversions.implicit(type, disposable) !== undefined;
  }

  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  /**
   * The one resolver of `foreach`'s enumeration pattern (C# spec §13.9.5), whose result the loop's execution follows:
   * a public instance `GetEnumerator()`, else an implemented `IEnumerable`'s, else an extension `GetEnumerator()`; on
   * what it returns, a public instance `bool MoveNext()` and a public instance `Current` with a getter; and disposal
   * through `IDisposable` only.
   */
  private enumeratorPattern(
    type: Type,
    position: Position,
    context: BindContext
  ): { iteration: ForeachKind; elementType: Type } | undefined {
    const lookup = (receiverType: Type, name: string): MemberLookup | undefined =>
      this.lookupMember(receiverType, name, context.fn.typeContext).found;
    let getEnumerator = lookup(type, 'GetEnumerator');
    let owner: NamedType | undefined;
    let method: MethodSymbol | undefined;
    if (getEnumerator?.kind === 'methods') {
      const candidate = getEnumerator.candidates.find(
        (option) =>
          option.method.parameters.length === 0 && !option.method.isStatic && option.method.access === 'public'
      );
      if (candidate) {
        method = candidate.method;
        owner = candidate.owner;
      }
    }
    let enumeratorType: Type | undefined;
    let extensionTypeArgs: Type[] | undefined;
    const enumerable = method ? undefined : this.findImplementedEnumerable(type);
    if (enumerable) {
      getEnumerator = lookup(enumerable, 'GetEnumerator');
      if (getEnumerator?.kind !== 'methods') return undefined;
      const candidate = getEnumerator.candidates.find((option) => option.method.parameters.length === 0);
      if (!candidate) return undefined;
      method = candidate.method;
      owner = candidate.owner;
    } else if (!method) {
      // Without an instance GetEnumerator or IEnumerable, an extension GetEnumerator takes the collection (C# 9).
      const extensions = this.lookupExtensionMethods('GetEnumerator', context.fn.typeContext);
      const resolved =
        extensions.length > 0
          ? this.quietly(() => this.resolvePatternExtension(type, extensions, 0, position))
          : undefined;
      if (!resolved) return undefined;
      method = resolved.candidate.method;
      extensionTypeArgs = resolved.typeArgs;
      enumeratorType = substitute(method.returnType, this.callSubstitution(resolved.candidate, resolved.typeArgs));
    }
    enumeratorType ??= substitute(method.returnType, substitutionOf(owner as NamedType));
    const moveNext = lookup(enumeratorType, 'MoveNext');
    const current = lookup(enumeratorType, 'Current');
    // The pattern reads Current through a public instance getter, so a property without one is no Current for it.
    if (
      moveNext?.kind !== 'methods' ||
      current?.kind !== 'property' ||
      current.property.getter?.access !== 'public' ||
      current.property.isStatic
    ) {
      this.error(position, 'CS0117', `'${displayType(enumeratorType)}' に 'Current' の定義がありません`);
      return undefined;
    }
    // The pattern calls a public instance MoveNext() that returns bool.
    const moveNextMethod = moveNext.candidates.find(
      ({ method: candidate }) =>
        candidate.parameters.length === 0 &&
        !candidate.isStatic &&
        candidate.access === 'public' &&
        specialOf(candidate.returnType) === 'bool'
    )?.method;
    if (!moveNextMethod) {
      this.error(position, 'CS0117', `'${displayType(enumeratorType)}' に 'MoveNext' の定義がありません`);
      return undefined;
    }
    const elementType = substitute(current.property.type, substitutionOf(current.owner));
    const disposable = this.library.typeNamed('System.IDisposable');
    return {
      iteration: {
        kind: 'enumerator',
        getEnumerator: method,
        ...(extensionTypeArgs ? { extensionTypeArgs } : {}),
        moveNext: moveNextMethod,
        current: current.property,
        enumeratorType,
        receiverIsStruct: enumeratorType.kind === 'named' && enumeratorType.symbol.isValueType,
        dispose: disposable.methods.find((candidate) => candidate.name === 'Dispose') as MethodSymbol,
        disposable: disposable.declaredType,
      },
      elementType,
    };
  }

  /** The `IEnumerable<T>` that a type implements, or the non-generic `IEnumerable`. */
  private findImplementedEnumerable(type: Type): Type | undefined {
    const generic = this.library.typeNamed('System.Collections.Generic.IEnumerable', 1);
    const faces =
      type.kind === 'named' || type.kind === 'typeParameter'
        ? this.searchChain(type).flatMap((owner) =>
            owner.symbol.kind === 'interface' ? [owner] : this.allInterfaces(owner)
          )
        : [];
    const matches = faces.filter((face) => face.symbol === generic);
    if (matches.length === 1) return matches[0];
    const nonGeneric = this.library.typeNamed('System.Collections.IEnumerable');
    if (faces.some((face) => face.symbol === nonGeneric)) return namedType(nonGeneric);
    return undefined;
  }

  /**
   * A switch statement's value converted to its governing type (C# spec §13.8.3): a value of a type that has exactly
   * one user-defined implicit conversion to an integral type, char, or string, or a nullable one of them, goes through
   * it; any other value stays as it is, switched on by patterns.
   */
  private governingValue(value: BoundExpression, row: number): BoundExpression {
    if (value.kind === 'unbound' || isGoverningType(value.type) || value.type.kind !== 'named') return value;
    const targets = this.lookupOperators(value.type, 'op_Implicit')
      .map(({ method, owner }) => substitute(method.returnType, substitutionOf(owner)))
      .filter((type) => isConvertedGoverningType(type));
    return targets.length === 1 ? this.convert(value, targets[0], row) : value;
  }

  // code-gauge-allow functionNcss -- Binds a switch's governing value, label scope, sections, and gotos, which share the pending switch state.
  private bindSwitch(statement: Extract<Statement, { kind: 'switch' }>, context: BindContext): BoundStatement {
    const value = this.governingValue(this.bindTypedValue(statement.value, context), statement.value.row);
    const scope = new LocalScope(context.scope, context.fn);
    const temporary = new LocalSymbol('\0switch', value.type, statement.row, statement.column);
    temporary.isHidden = true;
    context.fn.addLocal(temporary);
    const seen: SwitchLabelsSeen = { constants: [], hasDefault: false, handled: [] };
    const pending: PendingSwitch = { governingType: value.type, gotos: [], finallyDepth: context.fn.finallyDepth };
    context.fn.breakDepth++;
    context.fn.switches.push(pending);
    let sections: BoundSwitchSection[];
    // Labels in a section belong to the switch block, which every section's `goto` may reach, a later one's included.
    for (const section of statement.sections) this.declareLabels(section.statements, scope);
    try {
      sections = statement.sections.map((section) => {
        const sectionScope = new LocalScope(scope, context.fn);
        const sectionContext: BindContext = { scope: sectionScope, fn: context.fn };
        const labels = section.labels.map((label) => this.bindSwitchLabel(label, value, sectionContext, seen));
        const patternLocals = new Set(sectionScope.locals);
        this.predeclareNames(section.statements, sectionContext);
        this.reportSectionUsings(section.statements);
        const statements = this.bindStatements(section.statements, sectionContext);
        // The sections of a switch share one scope for the locals their statements declare (C# spec §13.8.3), while
        // the variables of a case's patterns belong to its section.
        for (const local of sectionScope.locals) if (!patternLocals.has(local)) scope.variables.set(local.name, local);
        return {
          labels,
          statements,
          row: section.row,
          locals: sectionScope.locals,
          syntax: section,
        } as BoundSwitchSection & { syntax: SwitchSection };
      });
    } finally {
      context.fn.breakDepth--;
      context.fn.switches.pop();
    }
    this.aimSwitchGotos(pending, sections);
    // Roslyn closes a switch without `default` whose unguarded patterns together match every value of its input.
    const isComplete =
      value.type.kind !== 'error' &&
      this.patternSpaces.isSubsumed(seen.handled, { kind: 'any', local: undefined, inputType: value.type });
    return { kind: 'switch', value, sections, temporary, isComplete, row: statement.row, step: 'none' };
  }

  /** A `using` declaration directly in a switch section has no block to end its scope (CS8647). */
  private reportSectionUsings(statements: Statement[]): void {
    for (const statement of statements) {
      if (statement.kind === 'localDeclaration' && statement.using)
        this.error(
          statement,
          'CS8647',
          'using 変数を switch セクションで直接使用することはできません (波かっこの使用をご検討ください)。'
        );
      // Roslyn accepts a labeled one there but never disposes it, which this grader does not follow.
      else if (statement.kind === 'labeled' && usingDeclarationIn(statement))
        this.unsupported(statement, 'switch セクションでのラベル付きの using 宣言');
    }
  }

  /** Points each `goto case` and `goto default` of a switch at the section with that label. */
  private aimSwitchGotos(pending: PendingSwitch, sections: BoundSwitchSection[]): void {
    for (const jump of pending.gotos) {
      const target = sections.find((section) =>
        section.labels.some((label) => {
          if (label === 'default') return jump.value === undefined && jump.text === 'default:';
          const constant = label.guard ? undefined : this.constantOfPattern(label.pattern);
          return (
            constant?.kind === 'constant' &&
            jump.text !== 'default:' &&
            constantKey(constant.value) === constantKey(jump.value)
          );
        })
      );
      if (target) jump.statement.target = target;
      else this.error(jump.row, 'CS0159', `goto ステートメントのスコープに '${jump.text}' というラベルはありません`);
    }
  }

  /** Binds a case label, reporting a duplicate constant or default and a case that an earlier one covers. */
  private bindSwitchLabel(
    label: SwitchLabel,
    value: BoundExpression,
    context: BindContext,
    seen: SwitchLabelsSeen
  ): BoundSwitchSection['labels'][number] {
    if (label.kind === 'default') {
      if (seen.hasDefault)
        this.error(label, 'CS0152', "switch ステートメントに、ラベル値が 'default' の case が複数含まれています");
      seen.hasDefault = true;
      return 'default';
    }
    const pattern = this.bindPatternOn(label.pattern, value, context);
    const guard = label.guard ? this.bindAs(label.guard, this.boolType, context) : undefined;
    const constant = this.constantOfPattern(pattern);
    let isDuplicate = false;
    if (constant && !guard) {
      const constantValue = (constant as Extract<BoundExpression, { kind: 'constant' }>).value;
      const key = constantKey(constantValue);
      isDuplicate = seen.constants.includes(key);
      if (isDuplicate)
        this.error(
          label,
          'CS0152',
          `switch ステートメントに、ラベル値が '${labelText(constantValue, constant.type)}' の case が複数含まれています`
        );
      seen.constants.push(key);
    }
    if (!isDuplicate && value.type.kind !== 'error' && this.patternSpaces.isSubsumed(seen.handled, pattern))
      this.error(
        label,
        'CS8120',
        'switch ケースに到達できません。以前のケースで既に処理されたか、一致させることができません。'
      );
    if (!guard) seen.handled.push(...this.patternSpaces.under(pattern));
    return { pattern, guard };
  }

  /** `return ref x;` of a method that returns by reference, or a return that mixes up the two kinds of return. */
  private bindRefReturn(statement: Extract<Statement, { kind: 'return' }>, context: BindContext): BoundStatement {
    const { fn } = context;
    const { row } = statement;
    const written = statement.value as Expression | undefined;
    const byRef = fn.method.returnsByRef;
    if (!byRef) {
      this.error(statement, 'CS8149', '参照渡しの返却は、参照で返すメソッドでのみ使用できます');
      return { kind: 'return', value: undefined, row, step: 'none' };
    }
    if (written?.kind !== 'refExpression') {
      if (written) this.bindValue(written, context);
      this.error(statement, 'CS8150', '値渡しの返却は、値渡しで返すメソッドでのみ使用できます');
      return { kind: 'return', value: undefined, row, step: 'none' };
    }
    const target = this.bindRefTarget(written.operand, byRef === 'readonly', context, 'return');
    if (target.kind !== 'discard') {
      this.checkRefType(target.type, fn.method.returnType, written);
      if (this.refScopeOf(target, fn) !== 'return') this.reportRefEscape(target, written.operand, fn);
    }
    return { kind: 'return', value: undefined, refTarget: target, row, step: 'none' };
  }

  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private bindReturn(statement: Extract<Statement, { kind: 'return' }>, context: BindContext): BoundStatement {
    const { fn } = context;
    if (fn.finallyDepth > 0) this.error(statement, 'CS0157', 'コントロールが finally 句の本体から出られません');
    if (fn.iteratorElementType) {
      this.error(
        statement,
        'CS1622',
        '反復子から値を返すことができません。yield return ステートメントを使用して値を返すか、yield break ステートメントを使用して反復子を終了してください。'
      );
      return { kind: 'empty', row: statement.row, step: 'none' };
    }
    if (fn.returnType === undefined) {
      // A lambda whose return type is being inferred collects the types its returns return.
      if (!statement.value) return { kind: 'return', value: undefined, row: statement.row, step: 'none' };
      const value = this.withNaturalType(this.bindValue(statement.value, context), statement.value);
      fn.returnsValue = true;
      fn.returnTypes.push(value.type);
      return { kind: 'return', value, row: statement.row, step: 'none' };
    }
    const describe = (): string => (fn.kind === 'lambda' ? 'ラムダ式' : this.describeMethod(fn.method));
    const returnsByRef = fn.method.returnsByRef !== undefined;
    if (statement.value?.kind === 'refExpression' || returnsByRef) return this.bindRefReturn(statement, context);
    if (!statement.value) {
      if (fn.returnType.kind !== 'void' && fn.returnType.kind !== 'error')
        this.error(statement, 'CS0126', `'${displayType(fn.returnType)}' に変換可能な型のオブジェクトが必要です`);
      return { kind: 'return', value: undefined, row: statement.row, step: 'none' };
    }
    if (fn.returnType.kind === 'void') {
      const value = this.bindValue(statement.value, context);
      const shape = fn.method.async;
      if (shape && (shape.kind === 'task' || shape.kind === 'valueTask') && fn.kind !== 'lambda')
        this.error(
          statement,
          'CS1997',
          `'${describe()}' は '${displayType(fn.method.returnType)}' を返す非同期メソッドであるため、return キーワードの後にオブジェクト式を続けてはなりません`
        );
      else if (fn.kind === 'lambda' && shape && (shape.kind === 'task' || shape.kind === 'valueTask'))
        this.error(
          statement,
          'CS8031',
          `デリゲートを返す '${displayType(fn.method.returnType)}' に変換された非同期ラムダ式は値を返すことができません`
        );
      else if (fn.kind === 'lambda')
        this.error(statement, 'CS8030', 'void に変換されデリゲートを返す匿名関数は、値を返すことができません');
      else
        this.error(
          statement,
          'CS0127',
          `'${describe()}' は void 型を返すため、キーワード return の後にオブジェクト式を指定することはできません`
        );
      return { kind: 'return', value, row: statement.row, step: 'none' };
    }
    const bound = this.bindValue(statement.value, context);
    const value =
      this.returnedTaskError(bound, statement.value, fn.returnType, fn.method) ??
      this.convert(bound, fn.returnType, statement.value);
    this.checkValueEscape(value, 'return', context);
    return { kind: 'return', value, row: statement.row, step: 'none' };
  }

  protected describeMethod(method: MethodSymbol): string {
    return import.meta ? this.methodDisplay(method) : '';
  }

  protected abstract methodDisplay(method: MethodSymbol): string;

  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private bindTry(statement: Extract<Statement, { kind: 'try' }>, context: BindContext): BoundStatement {
    if (statement.catches.length > 0) context.fn.tryWithCatchDepth++;
    let body: BoundBlock;
    try {
      body = this.bindBlock(statement.body, context);
    } finally {
      if (statement.catches.length > 0) context.fn.tryWithCatchDepth--;
    }
    const exceptionType = namedType(this.library.specials.get('exception') as TypeSymbol);
    const caught: Type[] = [];
    const catches: BoundCatch[] = statement.catches.map((clause) => {
      const scope = new LocalScope(context.scope, context.fn);
      const inner: BindContext = { scope, fn: context.fn };
      const type = clause.type ? this.resolveType(clause.type, context.fn.typeContext) : exceptionType;
      if (type.kind !== 'error' && !this.conversions.implicit(type, exceptionType)) {
        this.error(
          clause.type ?? clause,
          'CS0155',
          'キャッチ、または スローされた型は System.Exception から派生したものでなければなりません。'
        );
      }
      const earlier = caught.find((previous) => this.conversions.implicit(type, previous) !== undefined);
      if (earlier && !clause.filter && type.kind !== 'error') {
        this.error(
          clause.type ?? clause,
          'CS0160',
          `前の catch 句はこれ、またはスーパー型 ('${displayType(earlier)}') の例外のすべてを既にキャッチしました`
        );
      }
      if (!clause.filter) caught.push(type);
      const local = clause.name ? this.declareLocal(clause.name, type, clause, inner) : undefined;
      const filter = clause.filter ? this.bindFilter(clause.filter, inner) : undefined;
      context.fn.catchDepth++;
      let catchBody: BoundBlock;
      try {
        catchBody = this.bindBlock(clause.body, inner);
      } finally {
        context.fn.catchDepth--;
      }
      return { type, local, locals: scope.locals, filter, body: catchBody, row: clause.row };
    });
    let finallyBlock: BoundBlock | undefined;
    if (statement.finally) {
      context.fn.finallyDepth++;
      context.fn.finallyScopes.push(context.scope);
      const savedBreak = context.fn.breakDepth;
      const savedContinue = context.fn.continueDepth;
      context.fn.breakDepth = 0;
      context.fn.continueDepth = 0;
      try {
        finallyBlock = this.bindBlock(statement.finally, context);
      } finally {
        context.fn.finallyDepth--;
        context.fn.finallyScopes.pop();
        context.fn.breakDepth = savedBreak;
        context.fn.continueDepth = savedContinue;
      }
    }
    return { kind: 'try', body, catches, finally: finallyBlock, row: statement.row, step: 'none' };
  }

  /** Declares a local function's signature, which its block knows from its start. */
  protected declareLocalFunction(declaration: MethodDeclaration, context: BindContext): MethodSymbol {
    const owner = context.fn.method.owner;
    const method = new MethodSymbol(declaration.name, owner, 'localFunction');
    // A local function takes only these modifiers; an access modifier, as on a method, is an error.
    for (const modifier of declaration.modifiers.set) {
      if (!LOCAL_FUNCTION_MODIFIERS.has(modifier))
        this.error(declaration.row, 'CS0106', `修飾子 '${modifier}' がこの項目に対して有効ではありません`);
    }
    method.isStatic = declaration.modifiers.set.has('static') || context.fn.isStatic;
    method.isAsync = declaration.modifiers.set.has('async');
    method.row = declaration.row;
    method.declaration = declaration;
    method.typeParameters = declaration.typeParameters.map(
      (parameter, index) => new (this.typeParameterClass())(parameter.name, method, index, undefined)
    );
    const typeContext = {
      ...context.fn.typeContext,
      methodTypeParameters: [...context.fn.typeContext.methodTypeParameters, ...method.typeParameters],
    };
    this.applyConstraints(method.typeParameters, declaration.constraints, typeContext);
    this.methodContexts.set(method, typeContext);
    method.returnType = this.resolveReturnType(declaration.returnType, typeContext, method);
    method.parameters = this.resolveParameters(declaration.parameters, typeContext, undefined);
    this.checkParamsCollections(method.parameters, context);
    if (declaration.parameters.some((parameter) => parameter.isThis))
      this.error(declaration, 'CS1106', '拡張メソッドは、非ジェネリック静的クラスで定義される必要があります');
    // A name declared again keeps meaning the first declaration, as Roslyn binds the calls to it.
    if (context.scope.localFunctions.has(declaration.name) || context.scope.variables.has(declaration.name)) {
      this.error(
        declaration,
        'CS0128',
        `'${declaration.name}' という名前のローカル変数または関数はこのスコープで既に定義されています`
      );
    } else context.scope.localFunctions.set(declaration.name, method);
    this.localFunctionScopes.set(method, context.scope);
    // A local function's attributes bind with its declaration, before the calls that their meaning changes.
    this.collectAttributes(declaration.attributes, 'method', method, typeContext, { method, return: undefined });
    this.bindPendingAttributes();
    return method;
  }

  protected abstract typeParameterClass(): typeof TypeParameterSymbol;

  private readonly localFunctionScopes = new Map<MethodSymbol, LocalScope>();

  private bindLocalFunctionBody(declaration: MethodDeclaration, context: BindContext): void {
    const method = context.scope.localFunctions.get(declaration.name);
    if (!method || method.declaration !== declaration) return;
    const typeContext = this.methodContexts.get(method) as TypeContext;
    const isStatic = declaration.modifiers.set.has('static');
    const fn = new FunctionScope(
      method,
      context.fn,
      typeContext,
      method.returnType,
      context.fn.isStatic || isStatic,
      isStatic ? undefined : context.fn.thisType,
      'localFunction'
    );
    if (isStatic) (method as { isStaticLambda?: boolean }).isStaticLambda = true;
    const scope = new LocalScope(context.scope, fn);
    const inner: BindContext = { scope, fn };
    for (const parameter of method.parameters) this.declareParameter(parameter, inner);
    method.body = this.bindMethodBody(declaration.body, inner, method.returnType);
    // A local function written in a `checked` or `unchecked` block is in its context, as lambdas are.
    if (this.checkedContext !== undefined) markOverflowChecks(method.body, this.checkedContext);
    method.captures = [...fn.captures];
    this.recordCaptureList(fn, (captures) => {
      method.captures = captures;
    });
    this.finishFunction(method, fn);
  }

  /** Declares a method's parameter as a local of its body. */
  declareParameter(parameter: ParameterSymbol, context: BindContext): LocalSymbol {
    const local = new LocalSymbol(
      parameter.name,
      parameter.type,
      parameter.position?.row ?? 0,
      parameter.position?.column ?? 0
    );
    local.isParameter = true;
    local.refKind = parameter.refKind;
    local.isScoped = parameter.isScoped === true;
    // A parameter lives as the locals of the body's block, which shares the parameters' scope.
    local.scopeDepth = depthOf(context.scope);
    if (context.scope.isDeclaredOutside(parameter.name)) {
      this.error(
        parameter.position ?? 0,
        'CS0136',
        `ローカルまたはパラメーター '${parameter.name}' は、その名前が外側のローカルのスコープでローカルやパラメーターの定義に使用されているため、このスコープでは宣言できません`
      );
    }
    local.isTransparent = parameter.name.startsWith(TRANSPARENT_PREFIX);
    // A local function's declaration checks its own, in the order of the statements.
    if (context.fn.kind !== 'localFunction') this.checkParamsCollections([parameter], context);
    context.fn.addLocal(local);
    context.scope.variables.set(parameter.name, local);
    return local;
  }

  /** Binds a method's block or expression body. */
  protected bindMethodBody(
    body: Block | Expression | undefined,
    context: BindContext,
    returnType: Type
  ): BoundBlock | undefined {
    if (!body) return undefined;
    const valueType = this.beginAsync(context, returnType);
    if (body.kind === 'block') {
      this.beginIterator(body, context, returnType);
      const block = this.bindBlock(body, context, false);
      if (context.fn.method.iterator || context.fn.method.isAsync) this.markSuspending(block);
      return block;
    }
    if (context.fn.method.isAsync) {
      const block = this.bindExpressionBody(body, context, valueType);
      if (block) this.markSuspending(block);
      return block;
    }
    return this.bindExpressionBody(body, context, returnType);
  }

  /** A catch clause's filter, a bool, in which `await` is an error (CS7094). */
  private bindFilter(filter: Expression, context: BindContext): BoundExpression {
    context.fn.filterDepth++;
    try {
      return this.bindAs(filter, this.boolType, context);
    } finally {
      context.fn.filterDepth--;
    }
  }

  /**
   * Makes an async function's body bind to the type its return type wraps, which its `return` statements give, as
   * C# spec §15.14 says; reports a return type that no async function has (CS1983), reference parameters (CS1988),
   * and ref struct parameters (CS4012).
   */
  private beginAsync(context: BindContext, returnType: Type): Type {
    const { fn } = context;
    const { method } = fn;
    if (!method.isAsync) return returnType;
    const shape = this.asyncShapeOf(returnType);
    if (!shape) {
      if (returnType.kind !== 'error')
        this.error(
          method.row,
          'CS1983',
          '非同期メソッドの戻り値の型は、void、Task、Task<T>、task-like 型、IAsyncEnumerable<T>、IAsyncEnumerator<T> でなければなりません'
        );
      method.async = { kind: 'task', resultType: ERROR_TYPE };
    } else {
      method.async = shape;
    }
    for (const parameter of method.parameters)
      if (parameter.refKind)
        this.error(
          parameter.position ?? method.row,
          'CS1988',
          '非同期メソッドには ref、in、out パラメーターを指定できません'
        );
      else this.checkAsyncParameterType(parameter.position ?? method.row, parameter.type, parameter.refKind);
    const valueType =
      method.async.kind === 'asyncEnumerable' || method.async.kind === 'asyncEnumerator'
        ? VOID_TYPE
        : method.async.resultType;
    fn.returnType = valueType;
    return valueType;
  }

  private bindExpressionBody(body: Expression, context: BindContext, returnType: Type): BoundBlock {
    const saved = this.allowsThrowExpression;
    this.allowsThrowExpression = true;
    try {
      if (returnType.kind === 'void') {
        const value = this.bindUnusedValue(body, context);
        this.requireStatementExpression(value, body);
        return blockOf(
          { kind: 'expression', expression: value, row: body.row, step: this.expressionStepKind(value) },
          body.row
        );
      }
      // `=> ref x` returns the variable of a method that returns by reference, as `return ref x;` does; any method
      // may throw instead.
      if (body.kind === 'refExpression' || (context.fn.method.returnsByRef && body.kind !== 'throw'))
        return blockOf(
          this.bindRefReturn({ kind: 'return', value: body, row: body.row, column: body.column }, context),
          body.row
        );
      // A `throw` expression converts to any return type.
      const bound = this.bindValue(body, context);
      const value =
        body.kind === 'throw'
          ? bound
          : (this.returnedTaskError(bound, body, returnType, context.fn.method) ??
            this.convert(bound, returnType, body));
      this.checkValueEscape(value, 'return', context);
      return blockOf({ kind: 'return', value, row: body.row, step: 'none' }, body.row);
    } finally {
      this.allowsThrowExpression = saved;
    }
  }

  /** Runs the checks that need a function's whole body: reachability and definite assignment. */
  protected abstract finishFunction(method: MethodSymbol, fn: FunctionScope): void;
}

/** Whether an expression only creates objects, whose constructors' steps show what creating them did. */
export function isObjectCreation(expression: BoundExpression): boolean {
  if (expression.kind === 'convert') return isObjectCreation(expression.operand);
  if (expression.kind === 'newArray')
    return (
      expression.elements !== undefined && expression.elements.length > 0 && expression.elements.every(isObjectCreation)
    );
  return expression.kind === 'new';
}

function constantKey(value: unknown): unknown {
  if (value !== undefined && typeof value === 'object') return String(value);
  return value;
}

/** A case label's constant as Roslyn shows it: a string quoted, a char as itself, `True`, and `null`. */
function labelText(value: unknown, type: Type): string {
  if (value === undefined) return 'null';
  if (typeof value === 'string') return `"${value}"`;
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (specialOf(type) === 'char') return String.fromCodePoint(value as number);
  return constantText(value);
}

/** A block of one statement, which an expression-bodied member's body becomes. */
function blockOf(statement: BoundStatement, row: number): BoundBlock {
  return { kind: 'block', statements: [statement], capturedLocals: [], locals: [], row, step: 'none' };
}

/**
 * The names a statement declares in its enclosing block: its declarators and deconstruction, and the `out` variables
 * and pattern variables of the expressions whose variables C# scopes to that block (an expression statement, a
 * declaration's initializers, and the expression of an `if`, a `switch`, a `return`, or a `throw`).
 */
function namesDeclaredInBlock(statement: Statement): string[] {
  const names: string[] = [];
  switch (statement.kind) {
    case 'localDeclaration': {
      for (const declarator of statement.declarators) names.push(declarator.name);
      collectDesignatedNames(
        statement.declarators.map((declarator) => declarator.initializer),
        names
      );
      break;
    }
    case 'deconstruction': {
      collectDesignatedNames(statement, names);
      break;
    }
    case 'labeled': {
      return namesDeclaredInBlock(statement.statement);
    }
    case 'expression': {
      collectDesignatedNames(statement.expression, names);
      break;
    }
    case 'if': {
      collectDesignatedNames(statement.condition, names);
      break;
    }
    case 'switch':
    case 'return':
    case 'throw': {
      collectDesignatedNames(statement.value, names);
      break;
    }
  }
  return names;
}

/** Adds the names of the variables a syntax node designates, outside the nodes that scope their own variables. */
function collectDesignatedNames(node: unknown, names: string[]): void {
  if (Array.isArray(node)) {
    for (const element of node) collectDesignatedNames(element, names);
    return;
  }
  if (typeof node !== 'object' || node === null) return;
  const kind = (node as { kind?: unknown }).kind;
  // A lambda, a query, and a switch expression's arms scope their own variables.
  if (kind === 'lambda' || kind === 'query') return;
  if (kind === 'switch' && 'arms' in node && 'value' in node) {
    collectDesignatedNames(node.value, names);
    return;
  }
  if (kind === 'single' && 'name' in node) names.push((node as { name: string }).name);
  for (const value of Object.values(node)) collectDesignatedNames(value, names);
}

/** Whether a statement holds a `yield` of its own function, which makes the function an iterator. */
function containsYield(statement: Statement): boolean {
  return anyStatement(statement, (inner) => inner.kind === 'yield');
}

/** The receiver of an extension property that its setter takes by value, as its first argument. */
function extensionReceiverValue(
  target: Extract<BoundExpression, { kind: 'property' }>,
  setter: MethodSymbol
): BoundExpression | undefined {
  if (!setter.extensionAccessorOf || target.property.parameters.length === 0) return undefined;
  const [receiver] = target.args;
  return receiver.kind === 'refArgument' ? undefined : receiver;
}

/** Whether an expression is a variable that a reference may refer to. */
function isReferable(bound: BoundExpression): boolean {
  // `x[^i]` refers to the element its lowered access does.
  if (bound.kind === 'implicitIndex') return isReferable(bound.access);
  return (
    ['local', 'field', 'staticField', 'element', 'deref', 'refValue', 'refConditional'].includes(bound.kind) ||
    (bound.kind === 'call' && bound.method.returnsByRef !== undefined) ||
    (bound.kind === 'invokeDelegate' && bound.returnsByRef !== undefined) ||
    (bound.kind === 'property' && bound.property.returnsByRef !== undefined)
  );
}

/** How Roslyn names a local whose ref struct value goes too far: a `scoped` parameter with its declaration. */
function escapingLocalName(local: LocalSymbol): string {
  return local.isScoped && local.isParameter ? `scoped ${displayType(local.type)} ${local.name}` : local.name;
}

/** The labels of a block's own statements. */
function labelsOf(statements: Statement[]): Set<string> {
  return new Set(statements.flatMap((statement) => labeledChain(statement).map(({ label }) => label)));
}

/** The using declaration that a statement is, under any labels. */
function usingDeclarationIn(statement: Statement): Extract<Statement, { kind: 'localDeclaration' }> | undefined {
  const chain = labeledChain(statement);
  const inner = chain.at(-1)?.statement ?? statement;
  return inner.kind === 'localDeclaration' && inner.using ? inner : undefined;
}

/** The labeled statements a statement starts with, as `L: M: statement` declares both labels. */
function labeledChain(statement: Statement): Extract<Statement, { kind: 'labeled' }>[] {
  const chain: Extract<Statement, { kind: 'labeled' }>[] = [];
  for (let current = statement; current.kind === 'labeled'; current = current.statement) chain.push(current);
  return chain;
}

/** The `goto label` statements in statements and the statements they nest, outside lambdas and local functions. */
function gotosIn(statements: Statement[]): { label: string; position: Position }[] {
  const found: { label: string; position: Position }[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) for (const item of node) visit(item);
    else if (node && typeof node === 'object') visitNode(node as { kind?: string }, found, visit);
  };
  visit(statements);
  return found;
}

function visitNode(
  node: { kind?: string },
  found: { label: string; position: Position }[],
  visit: (node: unknown) => void
): void {
  if (node.kind === 'lambda' || node.kind === 'localFunction') return;
  const jump = node as Partial<Extract<Statement, { kind: 'goto' }>>;
  if (node.kind === 'goto' && jump.target?.kind === 'label')
    found.push({ label: jump.target.name, position: jump as Position });
  else if (node.kind !== 'goto') for (const value of Object.values(node)) visit(value);
}

/** Whether a type governs a switch statement without a conversion: an integral, char, string, bool, or enum type, or a nullable one. */
function isGoverningType(type: Type): boolean {
  const underlying = nullableUnderlying(type) ?? type;
  return isEnum(underlying) || specialOf(underlying) === 'bool' || isConvertedGoverningType(type);
}

/** Whether a user-defined conversion to a type gives a switch statement its governing type: an integral type, char, or string, or a nullable one. */
function isConvertedGoverningType(type: Type): boolean {
  const special = specialOf(nullableUnderlying(type) ?? type);
  return special !== undefined && CONVERTED_GOVERNING_SPECIALS.has(special);
}

const CONVERTED_GOVERNING_SPECIALS = new Set<string>([
  'sbyte',
  'byte',
  'short',
  'ushort',
  'int',
  'uint',
  'long',
  'ulong',
  'char',
  'string',
]);

/** The names of the variables a designation declares, a deconstruction's nested ones included. */
function designatedNames(designation: Designation): string[] {
  if (designation.kind === 'single') return [designation.name];
  if (designation.kind === 'discard') return [];
  return designation.elements.flatMap((element) => designatedNames(element));
}

/** The arguments of a call-like expression, the parameters they go to, and its receiver, as invocationOf gives them. */
interface Invocation {
  args: BoundArgument[];
  receiver: BoundExpression | undefined;
  parameters: readonly ParameterSymbol[];
  /** How Roslyn names the member in CS8347. */
  name: () => string;
}

/** A method's parameters as Roslyn's diagnostics list them, such as `ref int, string`. */
function displayParameters(parameters: readonly ParameterSymbol[]): string {
  return parameters
    .map((parameter) => `${parameter.refKind ? `${refKeyword(parameter)} ` : ''}${displayType(parameter.type)}`)
    .join(', ');
}

/**
 * A field, property, or indexer reached from a `readonly` member's read-only `this` through fields of structs, named
 * as the program wrote it (`c.P`, `this.c[0]`, `field`, a primary constructor's parameter), or undefined for one of
 * other storage.
 */
function readonlyThisPath(target: Extract<BoundExpression, { kind: 'field' | 'property' }>): string | undefined {
  const last =
    target.kind === 'property'
      ? target.property.isIndexer
        ? `[${target.args.map((argument) => argumentText(argument as BoundExpression)).join(', ')}]`
        : target.property.name
      : writtenFieldName(target.field);
  const names = [last];
  let receiver = target.receiver;
  while (receiver?.kind === 'field' && isValueType(receiver.type)) {
    names.unshift(writtenFieldName(receiver.field));
    receiver = receiver.receiver;
  }
  if (receiver?.kind !== 'this' || !receiver.isReadonly || target.receiver === undefined) return undefined;
  if (receiver.isWritten) names.unshift('this');
  return names.join('.').replaceAll('.[', '[');
}

/** A field as the program names it: a primary constructor's parameter, `field`, or a property's backing by the property. */
function writtenFieldName(field: FieldSymbol): string {
  if (field.isPrimaryParameter) return field.name.replace(/^<(.*)>P$/, '$1');
  if (field.property?.keywordField === field) return 'field';
  return field.property?.name ?? field.name;
}

/** An indexer argument's text, which Roslyn's diagnostic repeats: a constant's value. */
function argumentText(argument: BoundExpression): string {
  return argument.kind === 'constant' ? String(argument.value) : '...';
}

/**
 * How Roslyn names a read-only reference that a writable one takes, by what takes it: a declaration (a ref local or a
 * ref field's initializer) a writable reference, a ref assignment (`r = ref x`, an object initializer's ref member)
 * its right side, and a return its value.
 */
function readonlyTargetUse(use: RefTargetUse): 'return' | 'ref' | 'refAssign' {
  if (use === 'return') return 'return';
  return use === 'reassign' || use === 'member' ? 'refAssign' : 'ref';
}

function readonlyReferenceCode(use: RefTargetUse): 'CS8329' | 'CS8331' | 'CS8333' {
  const kind = readonlyTargetUse(use);
  return kind === 'return' ? 'CS8333' : kind === 'refAssign' ? 'CS8331' : 'CS8329';
}
