// code-gauge-allow-file fileNcss -- expression compilation shares name resolution, call dispatch, and type inference.
import { CompileError } from '../interpreter/diagnostics';
import type { Block, Expression, LambdaExpression, ReferenceCall } from './ast';
import {
  allowsSuspendCalls,
  type ArgumentSyntax,
  CallCompiler,
  type CallLevel,
  type Candidate,
  type DeclaredCallLevel,
  type DelegateContext,
  type FunctionValueCandidate,
  type ResolvedCall,
} from './callCompiler';
import {
  coerce,
  type Compiled,
  convertRepr,
  type EnumFunctionName,
  type Eval,
  type ExpressionUse,
  Flow,
  FunctionContext,
  Handoff,
  type InlineParameterUse,
  nonNullFacts,
  nullableReceiverMessage,
  type PackageScope,
  ReceiverSymbol,
  type Repr,
  reprOf,
  Scope,
  typeMismatchMessage,
} from './compilerBase';
import { type ClassBinding, DEFAULT_IMPORTS, type MemberRef } from './compilerCore';
import { getPropertyValue, propertyRepr, receiverRepr } from './dispatch';
import {
  extensionPropertySpecificity,
  importableExtension,
  matchExtensionReceiver,
  mostSpecificReceivers,
} from './extensionResolution';
import { keyOf } from './flowKeys';
import { localRefinement, refineLocalType } from './flowWrites';
import { formatPrimitive, stringOf } from './format';
import { mostSpecificProperties } from './inheritedMembers';
import { invokeFunctionValue, lambdaValue } from './lambdaValue';
import { isKnownLibraryPackage, unavailableLibraryMember, unavailableQualifiedLibraryMember } from './libraryApi';
import { defaultIntegerKind, literalFits } from './literals';
import { cloneArray } from './natives/arrays';
import { floatRangeBounds } from './rangeBounds';
import { type Frame, KotlinThrow, LoopSignal, ReturnSignal, SuspendCall, UNASSIGNED } from './runtime';
import {
  type ClassSymbol,
  FunctionSymbol,
  type PropertySymbol,
  type TypeAliasSymbol,
  type TypeParameterSymbol,
  type VariableSymbol,
} from './symbols';
import { TailCallSignal } from './tailCalls';
import { checkedRead, convertErasedResult } from './typeChecks';
import {
  acceptsInferredUnit,
  anyType,
  approximatedReadType,
  callableParameterType,
  commonSupertype,
  declaredSupertypes,
  isSameType,
  isSubtype,
  lambdaResultHint,
  memberSubstitutionOf,
  openCallArgument,
} from './typeRelations';
import {
  type ClassType,
  classType,
  type CommonClassContract,
  type FunctionType,
  hasOpenVariables,
  isNonNullClass,
  isNullable,
  type KType,
  nonNull,
  NOTHING,
  NULL_TYPE,
  nullable,
  resolved,
  substitute,
  typeToString,
} from './types';
import { uninitializedCheck } from './uninitialized';
import { box, type KObject, NULL, UNIT, type Value } from './values';

/** A place to store a value, with its receiver and indexes evaluated. */
export interface BoundPlace {
  get(): Value;
  set(value: Value): void;
  /** For `a?.b = c` with a null `a`, which skips the assignment and the evaluation of `c`. */
  isSkipped?: true;
}

const SKIPPED_PLACE: BoundPlace = {
  get: () => NULL,
  set: () => {},
  isSkipped: true,
};

export interface Place {
  type: KType;
  readType?: KType;
  canSkip?: true;
  readsBackAfterUpdate?: true;
  repr: Repr;
  withBound: <T>(frame: Frame, use: (place: BoundPlace) => T) => T;
  checkSetterOptIn?: () => void;
  recordAssignment?: (value: Pick<Compiled, 'type' | 'stableKey'>) => void;
  selectSetterFor?: (type: KType, valueRepr?: Repr) => void;
}

export type PlaceUse = 'assignment' | 'compound' | 'increment';

type SuperExpression = Extract<Expression, { kind: 'super' }>;

export interface InitializerAccess {
  property: PropertySymbol;
  row: number;
}

export interface InitializerReads {
  read: (access: InitializerAccess, assigned: boolean) => void;
  write: (access: InitializerAccess) => void;
}

export interface FreeProperty extends MemberRef<PropertySymbol> {
  receiver?: ReceiverSymbol;
  singleton?: ClassSymbol;
}

export abstract class ExpressionCompiler extends CallCompiler {
  protected readonly referenceProperties = new WeakMap<Expression, FreeProperty>();

  protected compileDelegateExpression(
    scope: Scope,
    context: FunctionContext,
    expression: Expression,
    type: KType | undefined,
    isVar: boolean
  ): Compiled {
    if (!type || expression.kind !== 'call') return this.compileExpression(scope, context, expression);
    return this.recordExpressionExit(this.compileCall(scope, context, expression, undefined, { type, isVar }));
  }

  /** Compiles a block, whose last expression gives its value, or `Unit` when it has none. */
  abstract compileBlockValue(
    scope: Scope,
    context: FunctionContext,
    block: Block,
    expected: KType | undefined,
    use: ExpressionUse
  ): Compiled;

  /**
   * While a class's initializer compiles, the properties whose initializers come later, which kotlinc does not let it
   * read by their simple names.
   */
  protected uninitializedProperties:
    | {
        context: FunctionContext;
        properties: Set<PropertySymbol>;
        deferred?: InitializerReads;
      }
    | undefined;

  protected checkInitialized(context: FunctionContext, property: PropertySymbol, name: string, row: number): void {
    const pending = this.uninitializedProperties;
    if (pending?.context !== context.directExecutionContext()) return;
    if (pending.deferred) {
      if (!context.isProbe) pending.deferred.read({ property, row }, this.flow.assigned.has(property));
      return;
    }
    if (property.isConst) return;
    const awaitsAssignment = this.mayInitializeVal(pending.context, property) && !this.flow.assigned.has(property);
    if (awaitsAssignment || pending.properties.has(property))
      this.error(row, `プロパティ ${name} には、まだ値が入っていません。`);
  }

  protected isCurrentClassInstance(receiver: Compiled, context: FunctionContext): boolean {
    const binding = receiver.thisOf;
    return binding?.cls !== undefined && !binding.outerPath && binding.context === context.directExecutionContext();
  }

  protected abstract checkGlobalInitialized(context: FunctionContext, property: PropertySymbol, row: number): void;

  protected abstract mayInitializeVal(context: FunctionContext, symbol: PropertySymbol): boolean;

  protected isClass(type: KType, cls: ClassSymbol): boolean {
    const actual = resolved(type);
    return actual.kind === 'class' && actual.cls === cls;
  }

  protected typeOfClass(cls: ClassSymbol, nullableType = false): ClassType {
    return classType(cls, [], nullableType);
  }

  protected get unitType(): ClassType {
    return this.core.unit.type;
  }

  protected get stringType(): ClassType {
    return this.core.string.type;
  }

  protected get booleanType(): ClassType {
    return this.core.boolean.type;
  }

  protected unitValue(eval_: Eval): Compiled {
    return {
      type: this.unitType,
      repr: 'ref',
      eval: (frame) => {
        eval_(frame);
        return UNIT;
      },
    };
  }

  /** Converts an expression's value to a type the checker accepted it for. */
  convertTo(compiled: Compiled, type: KType, _row: number): Eval {
    const target = resolved(type);
    const literal = compiled.integerLiteral;
    if (literal && target.kind === 'class') {
      const kind = this.core.primitives.get(target.cls);
      if (kind && kind !== this.primitiveOf(compiled.type) && literalFits(literal, kind)) {
        const value = kind === 'Long' || kind === 'ULong' ? literal.value : Number(literal.value);
        const constant = target.nullable ? box(kind, value) : value;
        // A block ending in the literal, as `{ println("side"); 5 }`, still runs its statements.
        const evaluate = compiled.eval;
        return (frame) => {
          evaluate(frame);
          return constant;
        };
      }
    }
    return this.checkedResult(compiled, target) ?? convertRepr(compiled.eval, compiled.repr, reprOf(this.core, target));
  }

  private checkedResult(compiled: Compiled, target: KType): Eval | undefined {
    const declared = compiled.calledFunction?.returnType ?? compiled.readProperty?.type;
    if (!declared || compiled.repr !== 'ref') return undefined;
    if (resolved(declared).kind === 'param') return convertErasedResult(this.core, compiled.eval, target);
    if (this.isClass(target, this.core.array) && !isSameType(declared, target))
      return checkedRead(this.core, compiled.eval, target);
    return undefined;
  }

  protected reprConvert(eval_: Eval, from: Repr, to: Repr): Eval {
    return convertRepr(eval_, from, to);
  }

  /** Checks that an expression's value may be used where `type` is expected, and converts it. */
  protected expectType(compiled: Compiled, type: KType, row: number): Eval {
    if (!this.acceptsArgument(compiled, type)) {
      if (
        isNullable(resolved(compiled.type)) &&
        this.acceptsArgument({ ...compiled, type: nonNull(compiled.type) }, type)
      ) {
        this.error(row, `null かもしれない値は、${typeToString(resolved(type))} には使えません。`);
      }
      this.error(row, typeMismatchMessage(type, compiled.type));
    }
    return this.convertTo(compiled, type, row);
  }

  /** Compiles an expression whose value is needed. */
  compileExpression(
    scope: Scope,
    context: FunctionContext,
    expression: Expression,
    expected?: KType,
    inlineUse?: InlineParameterUse
  ): Compiled {
    const parameter = inlineUse && this.inlineParameterAt(scope, expression);
    if (inlineUse && parameter) {
      const read = (): Compiled =>
        expression.kind === 'parenthesized'
          ? this.compileExpression(scope, context, expression.expression, expected, inlineUse)
          : this.readVariable(scope, context, parameter, expression.row, inlineUse);
      return expression.annotations?.length ? this.withExpressionAnnotations(scope, expression, read) : read();
    }
    return this.compileAny(scope, context, expression, expected, false);
  }

  /** Compiles an expression whose value is thrown away, where `if` and `when` need no `else`. */
  compileForEffect(scope: Scope, context: FunctionContext, expression: Expression): Compiled {
    return this.compileAny(scope, context, expression, undefined, true);
  }

  protected compileAny(
    scope: Scope,
    context: FunctionContext,
    expression: Expression,
    expected: KType | undefined,
    use: ExpressionUse
  ): Compiled {
    const compile = (value: Expression): Compiled => {
      const compiled = this.compileExpressionKind(scope, context, value, expected, use);
      if (!this.file.isLibrary && (value.kind === 'call' || value.kind === 'member' || value.kind === 'name')) {
        const markers = new Set<ClassSymbol>();
        this.collectTypeOptIns(compiled.type, markers, new Set());
        if (markers.size > 0) this.requireOptIn([...markers], typeToString(compiled.type), value.row);
      }
      return this.recordExpressionExit(compiled);
    };
    if (!expression.annotations?.length) return compile(expression);
    return this.withExpressionAnnotations(
      scope,
      expression,
      () => compile(expression.kind === 'reference' ? expression : { ...expression, annotations: undefined }),
      expected
    );
  }

  private recordExpressionExit(compiled: Compiled): Compiled {
    const type = resolved(compiled.type);
    if (type.kind === 'nothing' && !type.nullable) this.flow.isDead = true;
    return compiled;
  }

  // code-gauge-allow functionNcss -- one case per kind of expression.
  private compileExpressionKind(
    scope: Scope,
    context: FunctionContext,
    expression: Expression,
    expected: KType | undefined,
    use: ExpressionUse
  ): Compiled {
    switch (expression.kind) {
      case 'spreadSnapshot': {
        const operand = this.compileExpression(scope, context, expression.expression, expected);
        return { type: operand.type, repr: 'ref', eval: (frame) => cloneArray(frame, operand.eval(frame)) };
      }
      case 'integer': {
        return this.compileInteger(expression, expected);
      }
      case 'real': {
        const type = this.primitiveType(expression.isFloat ? 'Float' : 'Double');
        const { value } = expression;
        return {
          type,
          repr: expression.isFloat ? 'Float' : 'Double',
          eval: () => value,
          constant: value,
        };
      }
      case 'char': {
        const { value } = expression;
        return {
          type: this.primitiveType('Char'),
          repr: 'Char',
          eval: () => value,
          constant: value,
        };
      }
      case 'boolean': {
        const { value } = expression;
        return {
          type: this.booleanType,
          repr: 'ref',
          eval: () => value,
          constant: value,
        };
      }
      case 'null': {
        return {
          type: NULL_TYPE,
          repr: 'ref',
          eval: () => {},
          constant: undefined,
        };
      }
      case 'unit': {
        return { type: this.unitType, repr: 'ref', eval: returnUnit };
      }
      case 'string': {
        return this.compileString(scope, context, expression);
      }
      case 'parenthesized': {
        const innerUse = use === true || use === 'discardValue' ? 'discardValue' : false;
        return this.compileAny(scope, context, expression.expression, expected, innerUse);
      }
      case 'name': {
        const property = this.referenceProperties.get(expression);
        if (property) {
          const receiver = this.freePropertyReceiver(property, context);
          return receiver
            ? this.readProperty(scope, property, receiver, expression.row)
            : this.readTopLevelProperty(context, property.symbol, expression.row);
        }
        return this.compileName(scope, context, expression.name, expression.row);
      }
      case 'this': {
        return this.compileThis(scope, context, expression.row, expression.label);
      }
      case 'super': {
        return this.error(expression.row, 'super は、super.メンバー の形で使ってください。');
      }
      case 'member': {
        return this.compileMemberAccess(scope, context, expression);
      }
      case 'call': {
        return this.isLongConstant(expression, expected)
          ? this.toLongConstant(this.compileCall(scope, context, expression, undefined))
          : this.compileCall(scope, context, expression, expected);
      }
      case 'prefix':
      case 'postfix':
      case 'binary':
      case 'infix':
      case 'in':
      case 'is':
      case 'as':
      case 'index': {
        return this.compileOperatorExpression(scope, context, expression, expected);
      }
      case 'reference': {
        return this.compileReference(scope, context, expression, expected);
      }
      case 'collectionLiteral': {
        return this.compileCollectionLiteral(scope, context, expression, expected);
      }
      case 'anonymousFunction': {
        return this.compileAnonymousFunction(scope, context, expression, expected);
      }
      case 'object': {
        return this.compileObjectExpression(scope, context, expression);
      }
      default: {
        return this.compileControl(scope, context, expression, expected, use);
      }
    }
  }

  /** Operators, indexes, and the `in`, `is`, and `as` tests. */
  private compileOperatorExpression(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<
      Expression,
      {
        kind: 'index' | 'prefix' | 'postfix' | 'binary' | 'infix' | 'in' | 'is' | 'as';
      }
    >,
    expected: KType | undefined
  ): Compiled {
    switch (expression.kind) {
      case 'index': {
        return this.resolveIndexRead(scope, context, expression, expected).compiled;
      }
      case 'prefix': {
        return this.compilePrefix(scope, context, expression, expected);
      }
      case 'postfix': {
        return this.compilePostfix(scope, context, expression);
      }
      case 'binary': {
        return this.compileBinary(scope, context, expression, expected);
      }
      case 'infix': {
        return this.compileInfix(scope, context, expression, expected);
      }
      case 'in': {
        return this.compileIn(scope, context, expression.left, expression.right, expression.negated, expression.row);
      }
      case 'is': {
        return this.compileIs(scope, context, expression);
      }
      case 'as': {
        return this.compileAs(scope, context, expression);
      }
    }
  }

  /** `if`, `when`, `try`, lambdas, and the jumps. */
  private compileControl(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<
      Expression,
      {
        kind: 'if' | 'when' | 'try' | 'lambda' | 'throw' | 'return' | 'break' | 'continue';
      }
    >,
    expected: KType | undefined,
    use: ExpressionUse
  ): Compiled {
    switch (expression.kind) {
      case 'if': {
        return this.compileIf(scope, context, expression, expected, use);
      }
      case 'when': {
        return this.compileWhen(scope, context, expression, expected, use);
      }
      case 'try': {
        return this.compileTry(scope, context, expression, expected, use);
      }
      case 'lambda': {
        const expectedFunction =
          expected && resolved(expected).kind === 'function' ? (resolved(expected) as FunctionType) : undefined;
        return this.compileLambda(scope, context, expression, expectedFunction, false);
      }
      case 'throw': {
        return this.compileThrow(scope, context, expression);
      }
      case 'return': {
        return this.compileReturn(scope, context, expression);
      }
      case 'break':
      case 'continue': {
        return this.compileJump(context, expression.kind === 'break', expression.row, expression.label);
      }
    }
  }

  // Literals.

  protected compileInteger(
    expression: Extract<Expression, { kind: 'integer' }>,
    expected: KType | undefined
  ): Compiled {
    const { value, suffix, row } = expression;
    const isUnsigned = suffix === 'u' || suffix === 'uL';
    const literal = {
      value,
      isUnsigned,
      isLong: suffix === 'L' || suffix === 'uL',
    };
    const target = expected ? resolved(expected) : undefined;
    const expectedKind = target?.kind === 'class' ? this.core.primitives.get(target.cls) : undefined;
    const kind = expectedKind && literalFits(literal, expectedKind) ? expectedKind : defaultIntegerKind(literal);
    if (kind === 'Long' && BigInt.asIntN(64, value) !== value) this.error(row, '数が大きすぎます。');
    const runtimeValue = kind === 'Long' || kind === 'ULong' ? value : Number(value);
    return {
      type: this.primitiveType(kind),
      repr: kind,
      eval: () => runtimeValue,
      constant: runtimeValue,
      integerLiteral: suffix === 'L' ? undefined : literal,
    };
  }

  private compileString(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'string' }>
  ): Compiled {
    const parts = expression.parts.map((part) => {
      if (typeof part === 'string') return () => part;
      const compiled = this.compileExpression(scope, context, part);
      return this.stringConversion(compiled);
    });
    const constant = expression.parts.every((part) => typeof part === 'string') ? expression.parts.join('') : undefined;
    if (constant !== undefined)
      return {
        type: this.stringType,
        repr: 'ref',
        eval: () => constant,
        constant,
      };
    return {
      type: this.stringType,
      repr: 'ref',
      eval: (frame) => {
        let text = '';
        for (const part of parts) text += part(frame);
        frame.runtime.allocateString(frame, text.length);
        return text;
      },
    };
  }

  /** Converts a value to a string as string templates and `toString()` do. */
  protected stringConversion(compiled: Compiled): (frame: Frame) => string {
    const { repr, eval: evaluate } = compiled;
    if (repr !== 'ref') return (frame) => formatPrimitive(repr, evaluate(frame) as number | bigint);
    return (frame) => stringOf(frame, evaluate(frame));
  }

  // Names.

  /** An implicit receiver's type where the code is, which a smart cast such as `if (this is List)` narrows. */
  protected receiverTypeOf(receiver: ReceiverSymbol): KType {
    return this.flow.narrowed.get(keyOf(receiver)) ?? receiver.type;
  }

  protected compileThis(scope: Scope, context: FunctionContext, row: number, label?: string): Compiled {
    const receivers = this.receiversOf(scope);
    const receiver = label === undefined ? receivers[0] : receivers.find((candidate) => candidate.label === label);
    if (!receiver && label === undefined && this.headerInstance)
      this.error(row, 'インスタンスの初期化が終わる前なので、this やそのメンバーは使えません。');
    if (!receiver)
      this.error(row, label === undefined ? 'ここでは this を使えません。' : `this@${label} が見つかりません。`);
    const key = keyOf(receiver);
    const narrowed = this.flow.narrowed.get(key);
    return {
      type: narrowed ?? receiver.type,
      repr: reprOf(this.core, receiver.type),
      eval: this.receiverAccess(context, receiver),
      stableKey: key,
      thisOf: receiver,
    };
  }

  protected freePropertyReceiver(property: FreeProperty, context: FunctionContext): Compiled | undefined {
    const { receiver, singleton } = property;
    if (receiver)
      return {
        type: this.receiverTypeOf(receiver),
        repr: reprOf(this.core, receiver.type),
        eval: this.receiverAccess(context, receiver),
        thisOf: receiver,
      };
    return singleton && this.singletonValue(singleton.type);
  }

  protected compileName(scope: Scope, context: FunctionContext, name: string, row: number): Compiled {
    const variable = this.findVariable(scope, name);
    if (variable) return this.readVariable(scope, context, variable, row);
    const member = this.readReceiverProperty(scope, context, name, row);
    if (member) return member;
    const staticMember = this.findStaticMember(scope, name, row);
    if (staticMember) return staticMember;
    const topLevel = this.topLevelPlainValue(name, row);
    if (topLevel) {
      if ('kind' in topLevel) return this.readTopLevelProperty(context, topLevel, row);
      this.checkNestedAccessible(scope, topLevel.owner, row, topLevel.contract);
      return this.readEnumEntry(topLevel.owner, topLevel.entry, row, topLevel.contract);
    }
    const binding = this.findClassBinding(scope, name);
    if (binding) this.checkNestedAccessible(scope, binding.cls, row, binding.contract);
    const alias = binding && this.findTypeAlias(scope, name);
    const value = binding && this.classAsValue(binding.cls, row, binding.contract);
    if (value) {
      if (alias) this.checkTypeAliasUse(alias, row);
      return value;
    }
    this.rejectHeaderMember(name, row);
    if (binding) this.error(row, `${name} はクラスなので、値としては使えません。`);
    this.rejectUnavailableLibraryReference(name, row);
    return this.error(row, `${name} が見つかりません。`);
  }

  /** Reads the property of an implicit receiver that a simple name means. */
  private readReceiverProperty(
    scope: Scope,
    context: FunctionContext,
    name: string,
    row: number
  ): Compiled | undefined {
    for (const receiver of this.receiversOf(scope)) {
      const property = this.findProperty(this.receiverTypeOf(receiver), name, row, scope);
      if (!property) continue;
      this.checkInitialized(context, property.symbol, name, row);
      const receiverCompiled: Compiled = {
        type: this.receiverTypeOf(receiver),
        repr: reprOf(this.core, receiver.type),
        eval: this.receiverAccess(context, receiver),
        stableKey: keyOf(receiver),
        thisOf: receiver,
      };
      return this.readProperty(scope, property, receiverCompiled, row);
    }
    return undefined;
  }

  /** The companion object whose property a simple name in a class's body means, with the property. */
  protected findCompanionProperty(
    scope: Scope,
    name: string,
    row: number
  ): { holder: ClassType; property: MemberRef<PropertySymbol> } | undefined {
    for (let current: Scope | undefined = scope; current; current = current.parent) {
      for (let cls = current.staticClass; cls; cls = cls.outer) {
        const holder = this.singletonType(cls);
        const property = holder && this.findProperty(holder, name, row, scope);
        if (holder && property) return { holder, property };
      }
    }
    return undefined;
  }

  /** The enum class whose body, or whose nested declarations, hold the code of a scope. */
  private enclosingEnum(scope: Scope): ClassSymbol | undefined {
    for (let current: Scope | undefined = scope; current; current = current.parent) {
      for (let cls = current.staticClass; cls; cls = cls.outer) if (cls.kind === 'enum') return cls;
    }
    return undefined;
  }

  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private findStaticMember(scope: Scope, name: string, row: number): Compiled | undefined {
    for (let current: Scope | undefined = scope; current; current = current.parent) {
      for (let cls = current.staticClass; cls; cls = cls.outer) {
        if (cls.kind === 'enum' && this.canNameEnumEntry(cls, name)) return this.readEnumEntry(cls, name, row);
        if (cls.kind === 'enum' && name === 'entries') return this.compileEnumEntries(cls);
        const holder = this.singletonType(cls);
        const property = holder && this.findProperty(holder, name, row, scope);
        if (holder && property) return this.readProperty(scope, property, this.singletonValue(holder), row);
      }
    }
    return undefined;
  }

  /** An object, a companion object through its class's name, or an enum entry used as a value. */
  protected classAsValue(cls: ClassSymbol, row: number, contract = this.commonContractOf(cls)): Compiled | undefined {
    if (!contract && !this.canName(cls)) return undefined;
    if (contract) this.checkCommonClassifierAnnotations(cls, row, contract);
    else {
      this.checkDeprecated(cls, row);
      this.requireOptIn(cls.optInMarkers, cls.name, row);
    }
    const type = this.singletonType(cls, contract);
    return type && this.singletonValue(type);
  }

  protected singletonType(cls: ClassSymbol, contract = this.commonContractOf(cls)): ClassType | undefined {
    if (cls.isObject) return this.typeInSource({ ...cls.type, commonContract: contract });
    const companion = cls.companion;
    if (!companion) return undefined;
    const companionContract = contract?.nested.get(companion.name);
    if (contract && !companionContract) return undefined;
    return this.typeInSource({ ...companion.type, commonContract: companionContract });
  }

  protected singletonValue(type: ClassType): Compiled {
    return {
      type,
      repr: 'ref',
      eval: this.objectInstance(type.cls),
      stableKey: keyOf(type.cls),
      isObjectQualifier: true,
    };
  }

  protected readEnumEntry(
    cls: ClassSymbol,
    name: string,
    row: number,
    contract = this.commonContractOf(cls)
  ): Compiled {
    this.requireClassifierOptIn(cls, row, contract);
    const companionLike = this.objectInstance(cls);
    const ordinal = cls.enumEntries.findIndex((entry) => entry.name === name);
    const annotations = this.enumEntryAnnotations(cls, name, contract);
    if (annotations) {
      this.checkDeprecationLevel(annotations.deprecation, name, row, cls.isLibrary);
      this.requireOptIn(annotations.optInMarkers, name, row);
    }
    return {
      type: this.typeInSource({ ...cls.type, commonContract: contract }),
      repr: 'ref',
      isEnumEntry: true,
      eval: (frame) => {
        companionLike(frame);
        return frame.runtime.enumEntries.get(cls)?.values[ordinal];
      },
      stableKey: `${keyOf(cls)}.${name}`,
    };
  }

  protected readVariable(
    scope: Scope,
    context: FunctionContext,
    variable: VariableSymbol,
    row: number,
    inlineUse?: InlineParameterUse
  ): Compiled {
    const inlineMode = this.file.isLibrary ? undefined : variable.inlineMode;
    if (inlineMode && !inlineUse) this.rejectInlineParameterValue(variable, row);
    if (inlineMode === 'inline' && !context.isProbe && context.directExecutionContext() !== variable.owner)
      this.error(row, `この場所でインライン引数 ${variable.name} を使うには、crossinline を付けてください。`);
    const read = this.readVariableValue(scope, context, variable, row);
    if (variable.suspendInvocable) read.suspending = true;
    if (inlineMode && inlineUse === 'argument') read.inlineArgument = variable;
    return read;
  }

  protected readVariableValue(scope: Scope, context: FunctionContext, variable: VariableSymbol, row: number): Compiled {
    const { backingField, delegateRead, localDelegate } = variable;
    const repr = reprOf(this.core, variable.type);
    if (backingField)
      return {
        type: variable.type,
        repr,
        eval: this.backingFieldAccess(context, backingField).read,
      };
    if (localDelegate) {
      const { read } = this.variableAccess(context, localDelegate.holder);
      return {
        type: variable.type,
        repr,
        eval: (frame) => localDelegate.read(frame, read(frame)),
      };
    }
    if (delegateRead) return { type: variable.type, repr, eval: delegateRead };
    if (!variable.isLateinit && !this.flow.assigned.has(variable)) {
      this.error(row, `変数 ${variable.name} に値が入っていません。`);
    }
    const key = keyOf(variable);
    const refinement = localRefinement(scope, context, variable);
    const narrowed = refineLocalType(refinement, variable, this.flow.narrowed.get(key));
    const { read: readSlot } = this.variableAccess(context, variable);
    const read: Eval = variable.isLateinit
      ? (frame) => {
          const value = readSlot(frame);
          return uninitializedCheck(frame, (value as unknown) === UNASSIGNED ? undefined : value, variable.name);
        }
      : readSlot;
    return {
      type: narrowed ?? variable.type,
      repr,
      // A local stored as a primitive always holds its type; only a reference can hold something else.
      eval: narrowed && repr === 'ref' ? checkedRead(this.core, read, narrowed) : read,
      stableKey: variable.subjectKey ?? (refinement ? key : undefined),
      thisOf: variable.thisOf,
      unnarrowedType: narrowed && variable.type,
    };
  }

  protected findQualifiedProperty(
    receiverType: KType,
    name: string,
    row: number,
    scope: Scope
  ): MemberRef<PropertySymbol> | undefined {
    const property = this.findProperty(receiverType, name, row, scope);
    if (property) return property;
    const inaccessible = this.membersOf<PropertySymbol>(receiverType, name, 'property').find(
      ({ symbol }) => !this.isHidden(symbol)
    );
    if (inaccessible) this.checkAccessible(scope, inaccessible.symbol, row, receiverType);
    return undefined;
  }

  protected findProperty(
    receiverType: KType,
    name: string,
    row: number,
    scope: Scope
  ): MemberRef<PropertySymbol> | undefined {
    const visible = (symbol: PropertySymbol): boolean => this.isVisible(scope, symbol, receiverType);
    const member = this.membersOf<PropertySymbol>(receiverType, name, 'property').find(
      ({ symbol }) => !this.isHidden(symbol) && visible(symbol)
    );
    if (member && !isNullable(resolved(receiverType))) return member;
    for (const level of this.topLevelProperties(name)) {
      const matches = this.extensionPropertyCandidates(level.filter(visible), receiverType);
      if (matches.length === 0) continue;
      const best = mostSpecificReceivers(matches, extensionPropertySpecificity);
      if (best.length > 1) this.error(row, `${name} が、どの拡張プロパティか決められません。`);
      return best[0];
    }
    return member;
  }

  private extensionPropertyCandidates(properties: PropertySymbol[], receiverType: KType): MemberRef<PropertySymbol>[] {
    const operand = openCallArgument(receiverType);
    return properties.flatMap((symbol) => {
      if (!symbol.extensionReceiver) return [];
      const substitution = matchExtensionReceiver(
        symbol.typeParameters,
        symbol.extensionReceiver,
        operand,
        this.boundsInSource
      );
      if (!substitution || !isSubtype(operand, substitute(symbol.extensionReceiver, substitution))) return [];
      return [{ symbol, substitution }];
    });
  }

  /** Reads a property on a compiled receiver, with smart casts for stable ones. */
  protected readProperty(scope: Scope, member: MemberRef<PropertySymbol>, receiver: Compiled, row: number): Compiled {
    const { symbol, substitution } = member;
    const declaredType = this.ensurePropertyType(symbol, row);
    this.checkAccessible(scope, symbol, row, receiver.type);
    this.checkPrivateVarianceReceiver(symbol, receiver, row);
    const type = approximatedReadType(substitute(declaredType, substitution));
    const receiverEval = this.memberReceiverEval(receiver, symbol);
    const isStable = receiver.stableKey !== undefined && this.isStableProperty(symbol, receiver.type);
    const key = isStable ? `${receiver.stableKey}.${keyOf(symbol)}` : undefined;
    const narrowed = key ? this.flow.narrowed.get(key) : undefined;
    return {
      type: narrowed ?? type,
      unnarrowedType: narrowed && type,
      repr: propertyRepr(symbol),
      eval: (frame) => {
        if (symbol.constantSlot === undefined) return getPropertyValue(symbol, frame, receiverEval(frame));
        if (!receiver.isObjectQualifier) receiverEval(frame);
        return frame.runtime.globals[symbol.constantSlot];
      },
      readProperty: symbol,
      stableKey: key,
    };
  }

  /** Whether a property always reads the value last stored, so that a smart cast of it holds. */
  protected isStableProperty(symbol: PropertySymbol, receiverType?: KType): boolean {
    // An open property read on a final class, such as an override there or one inherited unchanged, cannot be
    // overridden any more.
    const receiverClass = receiverType && resolved(receiverType);
    const finalReceiver = receiverClass?.kind === 'class' && !receiverClass.cls.isInheritable;
    const isOverridable = symbol.isOpen && !finalReceiver && (symbol.owner?.isInheritable ?? true);
    return !symbol.isVar && !symbol.hasCustomGetter && !isOverridable && !symbol.isAbstract && !symbol.isLibrary;
  }

  protected readTopLevelProperty(context: FunctionContext, symbol: PropertySymbol, row: number): Compiled {
    this.checkDeprecated(symbol, row);
    this.checkInlineVisibility(context, symbol, row);
    this.checkGlobalInitialized(context, symbol, row);
    const type = this.ensurePropertyType(symbol, row);
    this.requireMemberOptIn(symbol, row);
    const key = keyOf(symbol);
    const narrowed = this.isStableProperty(symbol) ? this.flow.narrowed.get(key) : undefined;
    return {
      type: narrowed ?? type,
      repr: propertyRepr(symbol),
      eval: this.topLevelPropertyRead(symbol),
      readProperty: symbol,
      stableKey: this.isStableProperty(symbol) ? key : undefined,
    };
  }

  // Members.

  protected compileMemberAccess(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'member' }>,
    consume: (member: Compiled) => Compiled = (member) => member
  ): Compiled {
    const { name, row, isSafe } = expression;
    if (name === 'isInitialized' && expression.receiver.kind === 'reference')
      return consume(this.compileIsInitialized(scope, context, expression.receiver));
    const qualified = isSafe ? undefined : this.compileQualifier(scope, expression.receiver);
    if (qualified?.kind === 'class') return consume(this.compileClassMember(scope, context, qualified, name, row));
    if (qualified) return consume(this.compilePackageMember(context, qualified, name, row));
    if (expression.receiver.kind === 'super') {
      if (expression.isSafe) this.error(row, 'super には ?. を使えません。');
      return consume(this.compileSuperProperty(scope, context, name, row, expression.receiver));
    }
    const receiver = this.compileExpression(scope, context, expression.receiver);
    return this.withSafeReceiver(receiver, isSafe, row, (target) => {
      const property = this.findQualifiedProperty(target.type, name, row, scope);
      if (!property) {
        if (this.membersOf(target.type, name, 'function').length > 0) {
          this.error(row, `${name} は関数なので、${name}() のように呼び出してください。`);
        }
        this.reportMissingMember(target.type, name, row, true);
      }
      this.requirePropertyReceiver(target, property.symbol, row);
      if (this.isCurrentClassInstance(receiver, context)) this.checkInitialized(context, property.symbol, name, row);
      return consume(this.readProperty(scope, property, target, row));
    });
  }

  protected requirePropertyReceiver(receiver: Compiled, property: PropertySymbol | undefined, row: number): void {
    const extensionReceiver = property?.extensionReceiver;
    this.requireNonNullReceiver(
      receiver,
      row,
      extensionReceiver !== undefined && isNullable(resolved(extensionReceiver))
    );
  }

  /** `C.name` for a class `C`: an enum entry, a nested class or object, a member of an object or companion, or entries. */
  private compileClassMember(
    scope: Scope,
    context: FunctionContext,
    { cls, contract, throughOrdinaryAlias }: ClassQualifier,
    name: string,
    row: number
  ): Compiled {
    if (cls.kind === 'enum' && this.canNameEnumEntry(cls, name, contract))
      return this.readEnumEntry(cls, name, row, contract);
    const nestedContract = contract?.nested.get(name);
    const nested = !throughOrdinaryAlias && (!contract || nestedContract) ? cls.nested.get(name) : undefined;
    if (nested) this.checkNestedAccessible(scope, nested, row);
    const nestedValue = nested && this.classAsValue(nested, row, nestedContract);
    if (nestedValue) return nestedValue;
    const holderType = this.singletonType(cls, contract);
    const property = holderType && this.findQualifiedProperty(holderType, name, row, scope);
    if (holderType && property) {
      // Inside the object's own initializer, `O.y` reads a later property as soon as `y` would.
      this.checkInitialized(context, property.symbol, name, row);
      return this.readProperty(scope, property, this.singletonValue(holderType), row);
    }
    if (cls.kind === 'enum' && name === 'entries') return this.compileEnumEntries(cls);
    return this.reportMissingQualifiedMember(cls, holderType?.cls, name, row);
  }

  /** `p.name` for a package `p`: a top-level property or an object. */
  private compilePackageMember(
    context: FunctionContext,
    { scope, path }: PackageQualifier,
    name: string,
    row: number
  ): Compiled {
    const property = scope?.properties
      .get(name)
      ?.find((candidate) => !candidate.extensionReceiver && !this.isHidden(candidate));
    if (property) return this.readTopLevelProperty(context, this.memberInSource(property), row);
    const cls = scope?.classes.get(name);
    const value = cls && this.classAsValue(cls, row);
    if (value) return value;
    if (!cls) this.rejectUnavailableLibraryReference(`${path}.${name}`, row);
    return this.error(row, `${name} が見つかりません。`);
  }

  protected abstract isLongConstant(expression: Expression, expected: KType | undefined): boolean;

  protected abstract toLongConstant(compiled: Compiled): Compiled;

  protected abstract compilePrefix(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'prefix' }>,
    expected: KType | undefined
  ): Compiled;

  protected abstract compilePostfix(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'postfix' }>
  ): Compiled;

  protected abstract compileBinary(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'binary' }>,
    expected: KType | undefined
  ): Compiled;

  protected abstract compileInfix(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'infix' }>,
    expected: KType | undefined
  ): Compiled;

  protected abstract compileIn(
    scope: Scope,
    context: FunctionContext,
    left: Expression,
    right: Expression,
    negated: boolean,
    row: number
  ): Compiled;

  protected abstract compileIs(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'is' }>
  ): Compiled;

  protected abstract compileAs(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'as' }>
  ): Compiled;

  protected abstract compileEnumEntries(cls: ClassSymbol): Compiled;

  /** What a qualifier such as `Color` in `Color.RED` or `kotlin.math` in `kotlin.math.PI` names, if not a value. */
  // code-gauge-allow functionCognitiveComplexity -- Package and class qualification have different visibility and alias rules.
  protected compileQualifier(scope: Scope, expression: Expression): Qualifier | undefined {
    if (expression.kind === 'name') return this.nameQualifier(scope, expression.name, expression.row);
    if (expression.kind !== 'member' || expression.isSafe) return undefined;
    const outer = this.compileQualifier(scope, expression.receiver);
    if (!outer) return undefined;
    if (outer.kind === 'class') {
      if (outer.throughOrdinaryAlias) return undefined;
      const contract = outer.contract?.nested.get(expression.name);
      const nested = (!outer.contract || contract) && outer.cls.nested.get(expression.name);
      return nested ? this.classQualifier(scope, { cls: nested, contract }, expression.row) : undefined;
    }
    const path = `${outer.path}.${expression.name}`;
    const packageScope = this.packages.get(path);
    // A library package that the prelude lacks qualifies names too, which then report as unavailable.
    if (packageScope || this.packagePrefixes.has(path) || path === 'kotlinx.coroutines' || isKnownLibraryPackage(path))
      return { kind: 'package', path, scope: packageScope };
    const alias = outer.scope?.typeAliases.get(expression.name);
    const expansion =
      alias && this.canNameTypeAlias(scope, alias)
        ? resolved(this.checkTypeAliasUse(alias, expression.row))
        : undefined;
    const cls = expansion?.kind === 'class' ? expansion.cls : outer.scope?.classes.get(expression.name);
    if (cls && (expansion || this.canName(cls)))
      return this.classQualifier(scope, { cls, contract: this.commonContractOf(alias ?? cls) }, expression.row, alias);
    this.rejectUnavailableLibraryReference(path, expression.row);
    return undefined;
  }

  /** What a simple name names as a qualifier: a class or a package, unless a value of that name hides it. */
  private nameQualifier(scope: Scope, name: string, row: number): Qualifier | undefined {
    if (this.qualifierHasValue(scope, name, row)) return undefined;
    const binding = this.findClassBinding(scope, name);
    if (binding) {
      const alias = this.findTypeAlias(scope, name);
      if (alias) this.checkTypeAliasUse(alias, row);
      return this.classQualifier(scope, binding, row, alias);
    }
    const packageScope = this.packages.get(name);
    if (packageScope || this.packagePrefixes.has(name) || name === 'java' || name === 'javax' || name === 'kotlinx')
      return { kind: 'package', path: name, scope: packageScope };
    return undefined;
  }

  private qualifierHasValue(scope: Scope, name: string, row: number): boolean {
    if (this.findVariable(scope, name)) return true;
    for (const receiver of this.receiversOf(scope)) {
      if (this.findProperty(this.receiverTypeOf(receiver), name, row, scope)) return true;
    }
    return (
      this.findStaticMember(scope, name, row) !== undefined ||
      this.topLevelProperties(name).length > 0 ||
      (this.file.importedEnumEntries.has(name) && this.topLevelPlainValue(name, row) !== undefined)
    );
  }

  private classQualifier(scope: Scope, binding: ClassBinding, row: number, alias?: TypeAliasSymbol): ClassQualifier {
    const { cls, contract } = binding;
    this.checkNestedAccessible(scope, cls, row, contract);
    if (!contract) this.requireOptIn(cls.optInMarkers, cls.name, row);
    return { kind: 'class', ...binding, throughOrdinaryAlias: !!alias && !this.commonContractOf(alias) };
  }

  /** The place of `a?.b`, which binds to nothing when `a` is null. */
  protected safePlace(receiver: Compiled, place: (holder: Compiled) => Place): Place {
    const held = new Handoff<Value>();
    const holder: Compiled = {
      type: nonNull(receiver.type),
      repr: 'ref',
      eval: () => held.get(),
    };
    const inner = place(holder);
    const receiverEval = convertRepr(this.checkedArrayReceiver(receiver, receiver.type), receiver.repr, 'ref');
    return {
      ...inner,
      canSkip: true,
      withBound: (frame, use) => {
        const value = receiverEval(frame);
        if (value === NULL) return use(SKIPPED_PLACE);
        return held.run(frame, value, () => inner.withBound(frame, use));
      },
    };
  }

  protected withSafeReceiver(
    receiver: Compiled,
    isSafe: boolean,
    row: number,
    build: (target: Compiled) => Compiled
  ): Compiled {
    // Members of `Any?`, such as `toString()`, and extensions of nullable types accept a nullable receiver; `build` checks them.
    if (!isSafe) return build(receiver);
    let held: Value;
    const target: Compiled = {
      type: nonNull(receiver.type),
      repr: receiver.repr,
      eval: () => held,
      readProperty: receiver.readProperty,
      calledFunction: receiver.calledFunction,
      stableKey: receiver.stableKey,
    };
    const skipped = this.flow.copy();
    if (receiver.stableKey) this.flow.narrowed.set(receiver.stableKey, nonNull(receiver.type));
    let result: Compiled;
    try {
      result = build(target);
    } finally {
      this.flow = Flow.merge([skipped, this.flow]);
    }
    void row;
    const resultEval = convertRepr(result.eval, result.repr, 'ref');
    const receiverEval = this.checkedArrayReceiver(receiver, receiver.type);
    const whenNonNull = nonNullFacts(receiver);
    return {
      type: nullable(result.type),
      repr: 'ref',
      whenNonNull,
      // `a?.b` is `a.b` wherever it is not null, so facts about its value, such as `a?.b != null`, hold for `a.b`.
      stableKey: result.stableKey,
      eval: (frame) => {
        const value = receiverEval(frame);
        if (value === undefined) return;
        const previous = held;
        held = value;
        try {
          return resultEval(frame);
        } finally {
          held = previous;
        }
      },
      isCall: result.isCall,
      invocationSuspends: result.invocationSuspends,
    };
  }

  protected memberReceiverEval(receiver: Compiled, symbol: FunctionSymbol | PropertySymbol): Eval {
    if (symbol.kind === 'property' || symbol.owner !== this.core.array) {
      const target = symbol.extensionReceiver ?? symbol.owner?.type;
      const checked = target && this.checkedResult(receiver, target);
      if (checked && target) return convertRepr(checked, reprOf(this.core, target), receiverRepr(symbol));
    }
    return convertRepr(this.checkedMemberReceiver(receiver, symbol), receiver.repr, receiverRepr(symbol));
  }

  protected checkedMemberReceiver(receiver: Compiled, symbol: FunctionSymbol | PropertySymbol): Eval {
    const target =
      symbol.extensionReceiver ??
      (symbol.owner === this.core.array && symbol.kind === 'function' ? receiver.type : undefined);
    return this.checkedArrayReceiver(receiver, target);
  }

  private checkedArrayReceiver(receiver: Compiled, target: KType | undefined): Eval {
    return target && this.isClass(target, this.core.array)
      ? checkedRead(this.core, receiver.eval, target)
      : receiver.eval;
  }

  /** Rejects a member access on a value that may be `null`, unless the member accepts `null`. */
  protected requireNonNullReceiver(receiver: Compiled, row: number, acceptsNull: boolean): void {
    if (!acceptsNull && isNullable(resolved(receiver.type))) {
      this.error(row, nullableReceiverMessage(receiver.type));
    }
  }

  private compileSuperProperty(
    scope: Scope,
    context: FunctionContext,
    name: string,
    row: number,
    qualifier: SuperExpression
  ): Compiled {
    const { property, receiver } = this.resolveSuperProperty(scope, context, name, row, qualifier);
    const { symbol } = property;
    return {
      type: resolved(substitute(this.ensurePropertyType(symbol, row), property.substitution)),
      repr: propertyRepr(symbol),
      eval: (frame) => getPropertyValue(symbol, frame, receiver.eval(frame), false),
    };
  }

  protected resolveSuperProperty(
    scope: Scope,
    context: FunctionContext,
    name: string,
    row: number,
    qualifier: SuperExpression
  ): {
    property: MemberRef<PropertySymbol> & { isSuper: true };
    receiver: Compiled;
  } {
    const { cls, receiver, supertypes } = this.superOf(scope, context, row, qualifier);
    const mostSpecific = mostSpecificProperties(
      supertypes.flatMap((supertype) => this.membersOf<PropertySymbol>(supertype, name, 'property'))
    );
    if (mostSpecific.length > 1) this.error(row, `super の ${name} が、どの親のプロパティか決められません。`);
    const property = mostSpecific[0];
    if (!property) this.error(row, `super には ${name} がありません。`);
    this.checkAccessible(scope, property.symbol, row, undefined);
    return {
      property: { ...property, isSuper: true },
      receiver: { type: cls.selfType, repr: 'ref', eval: receiver },
    };
  }

  /**
   * The instance `super` stands for and the supertypes it looks members up in: of the nearest class, or of the class
   * `super@Outer` names, and all its supertypes, or the one `super<Base>` names.
   */
  protected superOf(
    scope: Scope,
    context: FunctionContext,
    row: number,
    qualifier?: SuperExpression
  ): { receiver: Eval; cls: ClassSymbol; supertypes: ClassType[] } {
    const label = qualifier?.label;
    const receiver = this.receiversOf(scope).find(
      (candidate) => candidate.cls !== undefined && (label === undefined || candidate.label === label)
    );
    if (!receiver?.cls)
      this.error(row, label === undefined ? 'ここでは super を使えません。' : `super@${label} が見つかりません。`);
    const { cls } = receiver;
    for (let owner = this.publishedInlineCaller(context)?.symbol.owner; owner; owner = owner.outer) {
      if (owner === cls) this.error(row, '公開されたインライン関数から super のメンバーにはアクセスできません。');
    }
    let supertypes = cls.supertypes.length > 0 ? cls.supertypes : [anyType()];
    if (qualifier?.type) {
      const explicitArguments =
        qualifier.type.kind === 'named' && qualifier.type.parts.some(({ args }) => args.length > 0);
      const named = resolved(this.resolveType(scope, qualifier.type, !explicitArguments));
      const direct =
        named.kind === 'class'
          ? supertypes.find(
              (supertype) => supertype.cls === named.cls && (!explicitArguments || isSameType(supertype, named))
            )
          : undefined;
      if (!direct) this.error(row, `${typeToString(named)} は ${cls.name} の直接の親ではありません。`);
      supertypes = [direct];
    }
    return { receiver: this.receiverAccess(context, receiver), cls, supertypes };
  }

  // Calls.

  protected compileCall(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'call' }>,
    expected: KType | undefined,
    delegate?: DelegateContext
  ): Compiled {
    const outerTailCall = this.tailCallSite;
    const tailrec = context.tailrec;
    const owner = tailrec?.owner ?? context;
    this.tailCallSite = tailrec?.calls.has(expression)
      ? {
          symbol: tailrec.symbol,
          receiver: tailrec.receiver,
          dispatch: tailrec.dispatch,
          frameOf: this.frameAccess(context, owner),
        }
      : undefined;
    try {
      return this.compileCallSite(scope, context, expression, expected, delegate);
    } finally {
      this.tailCallSite = outerTailCall;
    }
  }

  /** A call of a `tailrec` function by itself in tail position, which `finishCall` makes restart the function. */
  private tailCallSite:
    | {
        symbol: FunctionSymbol;
        receiver: ReceiverSymbol | undefined;
        dispatch: ReceiverSymbol | undefined;
        frameOf: (frame: Frame) => Frame;
      }
    | undefined;

  private compileCallSite(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'call' }>,
    expected: KType | undefined,
    delegate?: DelegateContext
  ): Compiled {
    const { callee, row } = expression;
    const args: ArgumentSyntax[] = expression.args.map((argument) => ({
      row: argument.row,
      name: argument.name,
      value: argument.value,
      isSpread: argument.isSpread,
      preparedSpread: argument.preparedSpread,
      referenceCall: expression.referenceCall,
    }));
    if (expression.operatorSyntax) return this.compileOperatorSyntax(scope, context, expression, args);
    if (expression.referenceCall?.typed) this.referenceCalls.set(args, expression.referenceCall);
    if (expression.trailingLambda)
      args.push({
        row: expression.trailingLambda.row,
        name: undefined,
        value: expression.trailingLambda,
      });
    if (delegate) this.delegateCalls.set(args, delegate);
    const hasTrailingLambda = expression.trailingLambda !== undefined;
    const typeArgs = expression.typeArgs.map((ref) => this.resolveType(scope, ref));
    if (callee.kind === 'name') {
      return this.compileNamedCall(scope, context, callee.name, args, hasTrailingLambda, typeArgs, expected, row);
    }
    if (callee.kind === 'member') {
      if (callee.receiver.kind === 'super') {
        return this.compileSuperCall(
          scope,
          context,
          callee.receiver,
          callee,
          args,
          hasTrailingLambda,
          typeArgs,
          expected,
          row
        );
      }
      const qualified = callee.isSafe ? undefined : this.compileQualifier(scope, callee.receiver);
      if (qualified)
        return this.compileQualifiedCall(
          scope,
          context,
          qualified,
          callee.name,
          args,
          hasTrailingLambda,
          typeArgs,
          expected,
          row
        );
      const receiver = this.compileExpression(
        scope,
        context,
        callee.receiver,
        undefined,
        callee.name === 'invoke' ? 'invoke' : undefined
      );
      return this.withSafeReceiver(
        this.referenceLookupReceiver(receiver, expression.referenceCall, row),
        callee.isSafe,
        row,
        (target) =>
          this.compileMethodCall(scope, context, target, callee.name, args, hasTrailingLambda, typeArgs, expected, row)
      );
    }
    const functionValue = this.compileExpression(scope, context, callee, undefined, 'invoke');
    return this.compileInvoke(scope, context, functionValue, args, hasTrailingLambda, row);
  }

  private compileOperatorSyntax(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'call' }>,
    args: ArgumentSyntax[]
  ): Compiled {
    const { callee, row } = expression;
    if (callee.kind !== 'member') throw new Error('An operator call requires a receiver');
    const receiver = this.compileExpression(scope, context, callee.receiver);
    if (expression.operatorSyntax === 'indexedWrite') {
      const { call, compiled } = this.resolveOperator(scope, context, receiver, callee.name, args, row, '[]=');
      return { ...compiled, isCreation: call.compiledArgs.at(-1)?.isCreation };
    }
    const shown = callee.name === 'iterator' ? 'for の in' : `for の ${callee.name}`;
    return this.compileOperatorCall(scope, context, receiver, callee.name, args, row, shown);
  }

  private referenceLookupReceiver(receiver: Compiled, reference: ReferenceCall | undefined, row: number): Compiled {
    const writtenType = reference && this.referenceReceiverTypes.get(reference);
    if (!writtenType) return receiver;
    return {
      ...receiver,
      type: writtenType,
      repr: reprOf(this.core, writtenType),
      eval: this.expectType(receiver, writtenType, row),
    };
  }

  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  private compileNamedCall(
    scope: Scope,
    context: FunctionContext,
    name: string,
    args: ArgumentSyntax[],
    hasTrailingLambda: boolean,
    typeArgs: KType[],
    expected: KType | undefined,
    row: number
  ): Compiled {
    const enumCall = this.reifiedEnumCall(scope, context, name, { args, typeArgs, expected }, row);
    if (enumCall) return enumCall;
    const variable = this.findVariable(scope, name);
    const receiverLevels = [
      ...this.receiverLevels(scope, context, name, row),
      ...this.companionLevels(scope, name, row),
    ];
    const packageLevels = this.topLevelCallLevels(scope, name, row);
    const binding = this.findClassBinding(scope, name);
    const cls = binding?.cls;
    const alias = this.findTypeAlias(scope, name);
    const outer = cls?.isInner ? this.outerInstance(scope, context, cls) : undefined;
    const localLevels: CallLevel[] = [];
    for (let current: Scope | undefined = scope; current; current = current.parent) {
      const functions = current.functions.get(name)?.filter((symbol) => !this.isHidden(symbol)) ?? [];
      const candidates = this.plainFunctionCandidates(functions);
      if (candidates.length > 0) localLevels.push({ candidates, receiver: undefined });
      if (variable && current.variables.get(name) === variable && typeArgs.length === 0) {
        const refinement = localRefinement(scope, context, variable);
        const narrowed = refineLocalType(refinement, variable, this.flow.narrowed.get(keyOf(variable)));
        const type = callableParameterType(resolved(narrowed ?? variable.type));
        if (type.kind === 'function' || this.hasInvokeOperator(scope, type, row)) {
          localLevels.push({
            functionValues: [
              {
                functionValue: (caller) =>
                  caller.isProbe
                    ? { type, repr: reprOf(this.core, type), suspending: variable.suspendInvocable, eval: () => UNIT }
                    : this.readVariable(scope, caller, variable, row, 'invoke'),
              },
            ],
          });
        }
      }
    }
    const { levels: topLevels, error: constructionError } = this.resolveConstructorLevels(
      () =>
        this.withConstructors(
          scope,
          name,
          binding,
          alias,
          outer,
          receiverLevels.length + packageLevels.length === 0,
          row
        ),
      packageLevels,
      localLevels.length > 0
    );
    const levels = [
      ...localLevels,
      ...receiverLevels.filter((level) => !('inaccessible' in level)),
      ...topLevels,
      ...this.singletonInvokeLevels(scope, cls, row, binding?.contract),
      ...receiverLevels.filter((level) => 'inaccessible' in level),
    ];
    if (levels.length === 0) {
      if (cls?.isInner && !outer)
        this.error(row, `内部クラス ${cls.name} は、${cls.outer?.name} のインスタンスから作ってください。`);
      return this.compileUnresolvedCall(scope, context, name, { args, typeArgs }, variable !== undefined, row);
    }
    return this.resolveInLevels(
      scope,
      context,
      levels,
      args,
      hasTrailingLambda,
      typeArgs,
      expected,
      row,
      name,
      constructionError
    );
  }

  private resolveConstructorLevels(
    resolve: () => CallLevel[] | undefined,
    fallback: CallLevel[],
    deferError: boolean
  ): { levels: CallLevel[]; error?: CompileError } {
    try {
      return { levels: resolve() ?? fallback };
    } catch (error) {
      if (!(error instanceof CompileError) || !deferError) throw error;
      return { levels: fallback, error };
    }
  }

  protected aliasConstructors(alias: TypeAliasSymbol | undefined, candidates: Candidate[], row: number): Candidate[] {
    if (!alias || candidates.length === 0) return candidates;
    const expansion = resolved(this.typeAliasExpansion(alias, row));
    if (expansion.kind !== 'class') return candidates;
    const substitution = new Map<TypeParameterSymbol, KType>();
    for (const [index, argument] of expansion.args.entries()) {
      if (argument.variance !== 'inv') this.unavailable(row, '型投影を含む型の別名からのインスタンス生成');
      substitution.set(expansion.cls.typeParameters[index], argument.type);
    }
    return candidates.map((candidate) => ({
      ...candidate,
      substitution: new Map([...candidate.substitution, ...substitution]),
      typeAlias: { declaration: alias, parameters: alias.typeParameters, expansion },
    }));
  }

  /** The instance of the class around an inner class that an implicit receiver gives its constructor. */
  private outerInstance(scope: Scope, context: FunctionContext, cls: ClassSymbol): Compiled | undefined {
    const outerClass = cls.outer as ClassSymbol;
    for (const receiver of this.receiversOf(scope)) {
      const type = resolved(this.receiverTypeOf(receiver));
      if (!this.supertypeAs(type, outerClass)) continue;
      return { type, repr: 'ref', eval: this.receiverAccess(context, receiver), thisOf: receiver };
    }
    return undefined;
  }

  /** An inner class that a receiver's class declares, which `receiver.Inner()` constructs. */
  protected innerClassOf(type: KType, name: string): ClassQualifier | undefined {
    const actual = resolved(type);
    if (actual.kind === 'param') {
      for (const bound of this.boundsInSource(actual.param)) {
        const nested = this.innerClassOf(bound, name);
        if (nested) return nested;
      }
      return undefined;
    }
    if (actual.kind !== 'class') return undefined;
    for (let current: ClassType | undefined = actual; current;) {
      const { cls, commonContract } = current;
      const contract = commonContract?.nested.get(name);
      const nested = !commonContract || contract ? cls.nested.get(name) : undefined;
      if (nested) return nested.isInner ? { kind: 'class', cls: nested, contract } : undefined;
      if ((!commonContract || contract) && cls.typeAliases.has(name)) return undefined;
      const parent: ClassType | undefined = declaredSupertypes(current).find((candidate) => !candidate.cls.isInterface);
      current = parent && (substitute(parent, memberSubstitutionOf(current)) as ClassType);
    }
    return undefined;
  }

  protected innerConstructors(
    cls: ClassSymbol,
    outerType: KType,
    row: number,
    contract?: CommonClassContract
  ): Candidate[] {
    const owner = cls.outer && this.supertypeAs(outerType, cls.outer);
    const substitution = owner ? memberSubstitutionOf(owner) : new Map<TypeParameterSymbol, KType>();
    return this.constructorCandidates(cls, row, contract).map((candidate) => ({ ...candidate, substitution }));
  }

  private singletonInvokeLevels(
    scope: Scope,
    cls: ClassSymbol | undefined,
    row: number,
    contract?: CommonClassContract
  ): DeclaredCallLevel[] {
    const singleton = cls && this.singletonType(cls, contract);
    if (!singleton) return [];
    const receiver = this.singletonValue(singleton);
    return this.memberCallLevels(scope, receiver, 'invoke', row).flatMap((level) => {
      if (!('candidates' in level)) return [];
      const candidates = level.candidates.filter((candidate) => candidate.symbol.isOperator);
      return candidates.length > 0 ? [{ ...level, candidates }] : [];
    });
  }

  /**
   * The constructors a call of a class's name may call: none of a class that cannot be instantiated, unless nothing
   * else answers the name, which then reports it; with a companion `invoke` operator, only those visible here, as a
   * factory of a class with a private constructor is.
   */
  private callableConstructors(
    scope: Scope,
    cls: ClassSymbol,
    hasNoOtherLevel: boolean,
    row: number,
    contract = this.commonContractOf(cls)
  ): Candidate[] {
    const sam = this.samOf({ ...cls.selfType, commonContract: contract });
    if (sam) {
      const symbol = new FunctionSymbol(cls.name);
      symbol.owner = cls;
      symbol.isLibrary = cls.isLibrary;
      symbol.params = [{ name: 'function', type: sam.functionType, hasDefault: false, isVararg: false }];
      return [
        {
          symbol,
          kind: 'constructor',
          isSamConstructor: true,
          receiverType: undefined,
          substitution: new Map(),
          commonContract: contract,
        },
      ];
    }
    const instantiable = !cls.isInterface && !cls.isAbstract && cls.kind !== 'enum';
    const hasInvoke = this.singletonInvokeLevels(scope, cls, row, contract).length > 0;
    if (!instantiable) return hasNoOtherLevel && !hasInvoke ? this.constructorCandidates(cls, row, contract) : [];
    const candidates = this.constructorCandidates(cls, row, contract);
    if (!hasInvoke) return candidates;
    return candidates.filter((candidate) => this.isVisible(scope, candidate.symbol, undefined));
  }

  /** The package levels with a class's constructors at the class's own level, if it can be constructed here. */
  // code-gauge-allow functionParameterCount -- the call's scope, classifier, and enclosing receiver determine its level.
  private withConstructors(
    scope: Scope,
    name: string,
    binding: ClassBinding | undefined,
    alias: TypeAliasSymbol | undefined,
    outer: Compiled | undefined,
    hasNoOtherLevel: boolean,
    row: number
  ): CallLevel[] | undefined {
    if (!binding) return undefined;
    const { cls, contract } = binding;
    const constructors = outer
      ? this.innerConstructors(cls, outer.type, row, contract).map((candidate) => ({
          ...candidate,
          innerReceiver: outer,
        }))
      : cls.isInner
        ? []
        : this.callableConstructors(scope, cls, hasNoOtherLevel, row, contract);
    const candidates = this.aliasConstructors(alias, constructors, row);
    if (candidates.length === 0) return undefined;
    return this.topLevelCallLevels(scope, name, row, {
      candidates,
      level: this.classLevel(scope, name, alias),
    });
  }

  /** The reified enumValues<E>() and enumValueOf<E>(name), which are the enum's own values() and valueOf(name). */
  // code-gauge-allow functionCognitiveComplexity -- Reified parameter bounds and concrete enum types both choose enum operations.
  private reifiedEnumCall(
    scope: Scope,
    context: FunctionContext,
    name: string,
    { args, typeArgs, expected }: { args: ArgumentSyntax[]; typeArgs: KType[]; expected: KType | undefined },
    row: number
  ): Compiled | undefined {
    if (name !== 'enumValues' && name !== 'enumValueOf') return undefined;
    if (typeArgs.length > 1) this.error(row, `${name} の型引数の数が違います。`);
    // Without a type argument, the expected result names the enum: `E` of enumValueOf, `Array<E>` of enumValues.
    const fromExpected = expected && resolved(expected);
    const element = fromExpected?.kind === 'class' ? fromExpected.args[0] : undefined;
    const inferred = name === 'enumValueOf' ? fromExpected : element?.variance === 'star' ? undefined : element?.type;
    const argument = typeArgs.length === 1 ? resolved(typeArgs[0]) : inferred && resolved(inferred);
    // A reified type parameter names the enum only when the program runs, as `enumValues<T>()` of an inline function.
    if (argument?.kind === 'param' && argument.param.isReified) {
      // Its bound must make it an enum, as `T : Enum<T>` does, which the call's type argument then is.
      const isEnum = argument.param.bounds.some((bound) => {
        const type = resolved(bound);
        return type.kind === 'class' && type.cls.isSubclassOf(this.core.enum);
      });
      if (!isEnum) this.error(row, `型引数 ${argument.param.name} は Enum の型ではないので、${name} に渡せません。`);
      return this.compileReifiedEnumFunction(scope, context, argument.param, name, args, row);
    }
    if (argument?.kind !== 'class' || argument.cls.kind !== 'enum') return undefined;
    // The type argument names the enum, so the call passes none to the function it means.
    return this.compileEnumFunction(scope, context, argument.cls, name, { args, typeArgs: [] }, row);
  }

  private receiverLevels(scope: Scope, context: FunctionContext, name: string, row: number): CallLevel[] {
    return this.receiversOf(scope).flatMap((receiver) =>
      this.memberCallLevels(
        scope,
        {
          type: this.receiverTypeOf(receiver),
          repr: reprOf(this.core, receiver.type),
          eval: this.receiverAccess(context, receiver),
          stableKey: keyOf(receiver),
          thisOf: receiver,
        },
        name,
        row
      )
    );
  }

  private companionLevels(scope: Scope, name: string, row: number): CallLevel[] {
    return this.implicitSingletons(scope).flatMap((holder) => {
      const receiver: Compiled = {
        type: holder.type,
        repr: 'ref',
        eval: this.objectInstance(holder),
      };
      return this.memberCallLevels(scope, receiver, name, row);
    });
  }

  private implicitSingletons(scope: Scope): ClassSymbol[] {
    const holders = new Set<ClassSymbol>();
    for (let current: Scope | undefined = scope; current; current = current.parent) {
      for (let cls = current.staticClass; cls; cls = cls.outer) {
        for (const holder of staticHolders(cls)) holders.add(holder);
      }
    }
    return [...holders];
  }

  /** @param constructors A class's constructors, which join the functions of the class's own level as one overload set. */
  private topLevelCallLevels(
    scope: Scope,
    name: string,
    row: number,
    constructors?: { candidates: Candidate[]; level: number }
  ): CallLevel[] {
    const properties = this.topLevelProperties(name, true);
    const levels = this.topLevelFunctions(name, true).flatMap((functions, index) => {
      const own = this.packageCallLevels(scope, functions, properties[index], row);
      return constructors?.level === index ? this.withClassCall(own, constructors.candidates) : own;
    });
    return constructors?.level === -1
      ? [{ candidates: constructors.candidates, receiver: undefined }, ...levels]
      : levels;
  }

  private withClassCall(levels: CallLevel[], candidates: Candidate[]): CallLevel[] {
    const [first, ...rest] = levels;
    if (!first || !('candidates' in first)) return [{ candidates, receiver: undefined }, ...levels];
    return [{ candidates: [...candidates, ...first.candidates], receiver: undefined }, ...rest];
  }

  private packageCallLevels(
    scope: Scope,
    functions: FunctionSymbol[],
    properties: PropertySymbol[],
    row: number
  ): CallLevel[] {
    const candidates = this.plainFunctionCandidates(functions);
    const levels: CallLevel[] = candidates.length > 0 ? [{ candidates, receiver: undefined }] : [];
    const rawProperty = properties.find((symbol) => !symbol.extensionReceiver && !this.isHidden(symbol));
    const property = rawProperty && this.memberInSource(rawProperty);
    // A property holding a function, or a value that an invoke operator calls, such as the KFunction1 of `val h = ::f`.
    const type = property?.type && callableParameterType(resolved(property.type));
    if (property && (!type || type.kind === 'function' || this.hasInvokeOperator(scope, type, row))) {
      levels.push({
        functionValues: [
          {
            functionValue: (context) => this.readTopLevelProperty(context, property, row),
          },
        ],
      });
    }
    return levels;
  }

  private plainFunctionCandidates(functions: FunctionSymbol[]): Candidate[] {
    return functions
      .filter((symbol) => !symbol.extensionReceiver && !this.isHidden(symbol))
      .map((symbol) => ({
        symbol: this.memberInSource(symbol),
        kind: 'function',
        substitution: new Map(),
        receiverType: undefined,
      }));
  }

  /** Enum helpers and diagnostics for a name with no callable declaration. */
  private compileUnresolvedCall(
    scope: Scope,
    context: FunctionContext,
    name: string,
    { args, typeArgs }: { args: ArgumentSyntax[]; typeArgs: KType[] },
    isVariable: boolean,
    row: number
  ): Compiled {
    if (isVariable) this.error(row, `${name} は関数ではないので、呼び出せません。`);
    const enumClass = this.enclosingEnum(scope);
    if (enumClass && (name === 'values' || name === 'valueOf'))
      return this.compileEnumFunction(scope, context, enumClass, name, { args, typeArgs }, row);
    this.rejectHeaderMember(name, row);
    return this.reportUnknownFunction(name, row);
  }

  /** Reports a call of a function that the program cannot use, naming the features that this environment lacks. */
  protected abstract reportUnknownFunction(name: string, row: number): never;

  protected memberCandidates(receiverType: KType, name: string): Candidate[] {
    return this.membersOf<FunctionSymbol>(receiverType, name, 'function')
      .filter(({ symbol }) => !this.isHidden(symbol))
      .map(({ symbol, substitution }) => ({
        symbol,
        kind: 'member',
        substitution,
        receiverType,
      }));
  }

  protected extensionCandidateLevels(receiverType: KType, name: string): Candidate[][] {
    return this.topLevelFunctions(name).map((level) => this.extensionFunctionCandidates(level, receiverType));
  }

  protected localExtensionCandidateLevels(scope: Scope, receiverType: KType, name: string): Candidate[][] {
    return this.localFunctionLevels(scope, name).map((level) => this.extensionFunctionCandidates(level, receiverType));
  }

  private extensionFunctionCandidates(functions: FunctionSymbol[], receiverType: KType): Candidate[] {
    return functions.flatMap((symbol): Candidate[] => {
      const declared = symbol.extensionReceiver;
      if (!declared || !matchExtensionReceiver(symbol.typeParameters, declared, receiverType, this.boundsInSource))
        return [];
      const dispatch = symbol.owner?.isObject ? symbol.owner : undefined;
      return [
        {
          symbol,
          kind: 'extension',
          substitution: new Map(),
          receiverType,
          dispatch,
          importedDispatch: dispatch && true,
        },
      ];
    });
  }

  protected abstract constructorCandidates(cls: ClassSymbol, row: number, contract?: CommonClassContract): Candidate[];

  /** Calls a resolved function on its receiver, checking that a receiver that may be `null` is accepted. */
  // code-gauge-allow functionCognitiveComplexity -- Virtual dispatch and result handling use the same prepared call and receiver.
  protected finishCall(call: ResolvedCall, receiver: Compiled | undefined, row: number): Compiled {
    const { symbol } = call;
    if (call.candidate.isSamConstructor) {
      const sam = this.samOf(call.type);
      const lambda = call.compiledArgs[0];
      if (!sam || !lambda) throw new Error('Missing SAM constructor argument');
      return { ...this.samWrap(lambda, sam, call.type), isCreation: true, callArguments: call.callArguments };
    }
    if (call.candidate.kind === 'constructor' && symbol.owner?.isAbstract)
      this.error(row, `abstract なクラス ${symbol.owner.name} のインスタンスは作れません。`);
    const tailCall = this.tailCallSite;
    if (tailCall && symbol === tailCall.symbol) {
      if (!this.sameTailReceivers(tailCall, receiver, call.candidate.dispatch))
        this.unavailable(row, 'レシーバーを変える末尾再帰');
      this.tailCallSite = undefined;
      const { evaluateArgs } = call;
      return {
        type: NOTHING,
        repr: 'ref',
        callArguments: call.callArguments,
        eval: (frame) => {
          throw new TailCallSignal(tailCall.frameOf(frame), evaluateArgs(frame));
        },
      };
    }
    const { kind } = call.candidate;
    if (receiver && (kind === 'member' || (kind === 'constructor' && symbol.owner?.isInner))) {
      this.requireNonNullReceiver(receiver, row, false);
    }
    // A function imported from an object, as `describe` of `import demo.Config.describe`, runs on that object.
    const owner = symbol.owner;
    const holder =
      !receiver && owner?.isObject && call.candidate.kind === 'function' ? this.objectInstance(owner) : undefined;
    const receiverEval: Eval = receiver ? this.memberReceiverEval(receiver, symbol) : (holder ?? (() => NULL));
    const invoke = call.call;
    const importedDispatch = call.candidate.importedDispatch && owner ? this.objectInstance(owner) : undefined;
    const importedInvocation = importedDispatch && {
      capture: importedDispatch,
      invoke: (frame: Frame, target: Value) => invoke(frame, receiverEval(frame), target),
      precedesReceiver: true as const,
    };
    this.applyContracts(call);
    return {
      type: call.type,
      repr: call.repr,
      eval: importedInvocation
        ? (frame) => {
            const target = importedInvocation.capture(frame);
            return frame.runtime.withNativeRoots([target], () => importedInvocation.invoke(frame, target));
          }
        : (frame) => invoke(frame, receiverEval(frame)),
      functionInvocation: importedInvocation ?? (receiver || holder ? { capture: receiverEval, invoke } : undefined),
      narrowing: nullOrEmptyNarrowing(call, receiver),
      floatRangeBounds: floatRangeBounds(call, receiverEval),
      isCall: true,
      calledFunction: symbol,
      invocationSuspends: symbol.isSuspend,
      referenceArguments: call.referenceArguments,
      callArguments: call.callArguments,
      isCreation:
        call.candidate.kind === 'constructor' ||
        symbol.isConstructor ||
        (symbol.isLibrary && COLLECTION_FACTORIES.has(symbol.name) && call.argumentsCreateObjects),
    };
  }

  private sameTailReceivers(
    tailCall: NonNullable<ExpressionCompiler['tailCallSite']>,
    receiver: Compiled | undefined,
    dispatch: Candidate['dispatch']
  ): boolean {
    const binding = receiver?.thisOf;
    if (receiver && (!binding || (binding.origin ?? binding) !== tailCall.receiver)) return false;
    return dispatch instanceof ReceiverSymbol
      ? (dispatch.origin ?? dispatch) === tailCall.dispatch
      : dispatch === tailCall.dispatch?.cls;
  }

  /**
   * Applies the smart casts that the standard library's contracts promise after a call returns: the condition of
   * `require` and `check` holds, and the argument of `requireNotNull` and `checkNotNull` is not null.
   */
  private applyContracts(call: ResolvedCall): void {
    const { symbol, firstParameterArg: first } = call;
    if (!symbol.isLibrary || symbol.packageName !== 'kotlin' || symbol.extensionReceiver) return;
    if (symbol.name === 'require' || symbol.name === 'check') {
      for (const [key, type] of first?.narrowing?.whenTrue ?? []) this.flow.narrowed.set(key, type);
    }
    if ((symbol.name === 'requireNotNull' || symbol.name === 'checkNotNull') && first) this.flow.assumeNonNull(first);
  }

  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  private compileMethodCall(
    scope: Scope,
    context: FunctionContext,
    receiver: Compiled,
    name: string,
    args: ArgumentSyntax[],
    hasTrailingLambda: boolean,
    typeArgs: KType[],
    expected: KType | undefined,
    row: number
  ): Compiled {
    const levels = this.memberCallLevels(scope, receiver, name, row, true);
    if (levels.length === 0)
      return this.compileFunctionValueCall(scope, context, receiver, name, args, hasTrailingLambda, row);
    return this.resolveInLevels(scope, context, levels, args, hasTrailingLambda, typeArgs, expected, row, name);
  }

  private memberCallLevels(scope: Scope, receiver: Compiled, name: string, row: number, explicit = false): CallLevel[] {
    const memberType = nonNull(receiver.type);
    // A member extension takes the call's receiver as its extension receiver, and an implicit receiver as the instance
    // of its class, so it comes from the extensions in scope, not from the receiver's members.
    const members = this.memberCandidates(memberType, name).filter(({ symbol }) => !symbol.extensionReceiver);
    const inner = this.innerClassOf(memberType, name);
    if (inner) members.push(...this.innerConstructors(inner.cls, receiver.type, row, inner.contract));
    const memberProperty = this.membersOf<PropertySymbol>(memberType, name, 'property').find(
      ({ symbol }) => !this.isHidden(symbol)
    );
    const { visible, inaccessible } = this.partitionCandidates(members, (candidate) =>
      this.isVisible(scope, candidate.symbol, receiver.type)
    );
    const memberLevels: CallLevel[] = visible.length === 0 ? [] : [{ candidates: visible, receiver }];
    // Only the instance an initializer builds may be uninitialized: an implicit `this`, or an object, which is one.
    const building = this.uninitializedProperties?.context;
    const mayBeUninitialized = receiver.thisOf?.context === building || memberProperty?.symbol.owner?.isObject === true;
    const memberValue =
      memberProperty && this.propertyCallCandidate(scope, memberProperty, receiver, row, mayBeUninitialized);
    if (memberValue) memberLevels.push({ functionValues: [memberValue] });
    const extensionLevels = this.extensionCallLevels(scope, receiver, name, row, explicit);
    const levels = isNullable(resolved(receiver.type))
      ? [...extensionLevels, ...memberLevels]
      : [...memberLevels, ...extensionLevels];
    if (inaccessible.length > 0) levels.push({ candidates: inaccessible, receiver, inaccessible: true });
    return levels;
  }

  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private extensionCallLevels(
    scope: Scope,
    receiver: Compiled,
    name: string,
    row: number,
    explicit: boolean
  ): CallLevel[] {
    const levels: CallLevel[] = [];
    const variable = explicit ? this.findVariable(scope, name) : undefined;
    const variableType = variable && resolved(variable.type);
    if (variable && variableType?.kind === 'function' && variableType.receiver) {
      levels.push({
        functionValues: [
          {
            functionValue: (context) => this.readVariable(scope, context, variable, row),
            explicitReceiver: receiver,
          },
        ],
      });
    }
    for (const candidates of this.localExtensionCandidateLevels(scope, receiver.type, name)) {
      if (candidates.length > 0) levels.push({ candidates, receiver });
    }
    const hidden: CallLevel[] = [];
    for (const dispatch of [...this.receiversOf(scope), ...this.implicitSingletons(scope)]) {
      const candidates = this.memberExtensionCandidates(dispatch, name, receiver.type);
      const { visible, inaccessible } = this.partitionCandidates(candidates, (candidate) =>
        this.isVisible(scope, candidate.symbol, candidate.receiverType)
      );
      if (visible.length > 0) levels.push({ candidates: visible, receiver });
      if (inaccessible.length > 0) hidden.push({ candidates: inaccessible, receiver, inaccessible: true });
    }
    const properties = this.topLevelProperties(name, true);
    for (const [index, functions] of this.topLevelFunctions(name, true).entries()) {
      const candidates = this.extensionFunctionCandidates(functions, receiver.type);
      if (candidates.length > 0) levels.push({ candidates, receiver });
      const values = this.extensionPropertyCandidates(properties[index], receiver.type).flatMap((property) => {
        const value = this.propertyCallCandidate(scope, property, receiver, row);
        return value ? [value] : [];
      });
      if (values.length > 0) levels.push({ functionValues: values });
      const topLevelValue = explicit && this.extensionValueCandidate(properties[index], receiver, row);
      if (topLevelValue) levels.push({ functionValues: [topLevelValue] });
    }
    return [...levels, ...hidden];
  }

  /** The member extensions an implicit receiver's class declares for a receiver of the type, as `with(b) { 3.f() }` calls. */
  private memberExtensionCandidates(
    dispatch: ReceiverSymbol | ClassSymbol,
    name: string,
    receiverType: KType
  ): Candidate[] {
    const dispatchType = dispatch instanceof ReceiverSymbol ? this.receiverTypeOf(dispatch) : dispatch.type;
    return this.memberCandidates(dispatchType, name)
      .filter(({ symbol, substitution }) => {
        const declared = symbol.extensionReceiver && substitute(symbol.extensionReceiver, substitution);
        return (
          declared !== undefined &&
          matchExtensionReceiver(symbol.typeParameters, declared, receiverType, this.boundsInSource)
        );
      })
      .map((candidate): Candidate => ({ ...candidate, kind: 'extension', receiverType: dispatchType, dispatch }));
  }

  private extensionValueCandidate(
    properties: PropertySymbol[],
    receiver: Compiled,
    row: number
  ): FunctionValueCandidate | undefined {
    const property = properties.find((symbol) => !symbol.extensionReceiver);
    if (!property) return undefined;
    const type = property.type && callableParameterType(resolved(property.type));
    if (type && (type.kind !== 'function' || !type.receiver)) return undefined;
    return {
      functionValue: (context) => this.readTopLevelProperty(context, property, row),
      explicitReceiver: receiver,
    };
  }

  private propertyCallCandidate(
    scope: Scope,
    property: MemberRef<PropertySymbol>,
    receiver: Compiled,
    row: number,
    mayBeUninitialized = false
  ): FunctionValueCandidate | undefined {
    const { symbol } = property;
    // A property holding a function, or a value that an invoke operator calls, as `holder.adder(1)` does.
    const type = symbol.type && callableParameterType(resolved(substitute(symbol.type, property.substitution)));
    if (type && type.kind !== 'function' && (symbol.name === 'invoke' || !this.hasInvokeOperator(scope, type, row)))
      return undefined;
    return {
      specificity: symbol.extensionReceiver ? extensionPropertySpecificity(property) : undefined,
      functionValue: (context) => {
        if (!symbol.extensionReceiver) this.requireNonNullReceiver(receiver, row, false);
        if (mayBeUninitialized) this.checkInitialized(context, symbol, symbol.name, row);
        return this.readProperty(scope, property, receiver, row);
      },
    };
  }

  /**
   * `x.name(...)` without a function `name` for `x`: `invoke` of a function value, a value of a function type with a
   * receiver.
   */
  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  private compileFunctionValueCall(
    scope: Scope,
    context: FunctionContext,
    receiver: Compiled,
    name: string,
    args: ArgumentSyntax[],
    hasTrailingLambda: boolean,
    row: number
  ): Compiled {
    if (name === 'invoke' && callableParameterType(resolved(receiver.type)).kind === 'function') {
      this.requireNonNullReceiver(receiver, row, false);
      return this.compileInvoke(scope, context, receiver, args, hasTrailingLambda, row, 'invoke');
    }
    if (
      isNullable(resolved(receiver.type)) &&
      this.extensionCandidateLevels(nonNull(receiver.type), name).some((level) => level.length > 0)
    ) {
      this.requireNonNullReceiver(receiver, row, false);
    }
    return this.reportMissingMember(receiver.type, name, row);
  }

  private reportMissingMember(type: KType, name: string, row: number, isProperty = false): never {
    const importable = importableExtension(this.packages, DEFAULT_IMPORTS, type, name);
    if (importable)
      this.error(row, `${typeToString(type)} の ${name} を使うには、import ${importable}.${name} を書いてください。`);
    const unavailable = unavailableLibraryMember(type, name, isProperty);
    if (unavailable) this.unavailable(row, unavailable);
    const actual = resolved(type);
    if (actual.kind === 'class') this.rejectJavaStubMember(actual.cls, name, row);
    return this.error(row, `${typeToString(type)} には ${name} がありません。`);
  }

  private reportMissingQualifiedMember(
    cls: ClassSymbol,
    holder: ClassSymbol | undefined,
    name: string,
    row: number
  ): never {
    const label = unavailableQualifiedLibraryMember(cls, holder, name);
    if (label) this.unavailable(row, label);
    this.rejectJavaStubMember(cls, name, row);
    return this.error(row, `${cls.name}.${name} が見つかりません。`);
  }

  /**
   * The prelude declares `java.util.Locale` only as a type, so every member of it is unavailable. A JDK class it
   * declares members of, such as `PrintStream`, keeps the not-found diagnostic, which a misspelled `println` needs.
   */
  private rejectJavaStubMember(cls: ClassSymbol, name: string, row: number): void {
    if (cls.isLibrary && /^javax?\./.test(cls.kotlinName) && cls.members.size === 0)
      this.unavailable(row, `Java の ${cls.name}.${name}`);
  }

  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  private compileQualifiedCall(
    scope: Scope,
    context: FunctionContext,
    qualified: NonNullable<ReturnType<ExpressionCompiler['compileQualifier']>>,
    name: string,
    args: ArgumentSyntax[],
    hasTrailingLambda: boolean,
    typeArgs: KType[],
    expected: KType | undefined,
    row: number
  ): Compiled {
    if (qualified.kind === 'package')
      return this.compilePackageCall(scope, context, qualified, name, args, hasTrailingLambda, typeArgs, expected, row);
    const { cls, contract } = qualified;
    const holder = this.singletonType(cls, contract);
    const memberLevels = holder ? this.memberCallLevels(scope, this.singletonValue(holder), name, row) : [];
    if (cls.kind === 'enum' && (name === 'values' || name === 'valueOf')) {
      return this.compileEnumFunction(scope, context, cls, name, { args, typeArgs }, row);
    }
    const levels = this.withNestedCallables(scope, qualified, name, memberLevels, row);
    if (levels.length === 0) {
      const value = this.compileClassMember(scope, context, qualified, name, row);
      levels.push({ functionValues: [{ functionValue: () => value }] });
    }
    return this.resolveInLevels(scope, context, levels, args, hasTrailingLambda, typeArgs, expected, row, name);
  }

  private withNestedCallables(
    scope: Scope,
    { cls, contract, throughOrdinaryAlias }: ClassQualifier,
    name: string,
    levels: CallLevel[],
    row: number
  ): CallLevel[] {
    const nestedContract = contract?.nested.get(name);
    if (throughOrdinaryAlias || (contract && !nestedContract)) return levels;
    const candidateAlias = cls.typeAliases.get(name);
    const alias = candidateAlias && this.canNameTypeAlias(scope, candidateAlias) ? candidateAlias : undefined;
    const expanded = alias && resolved(this.typeAliasExpansion(alias, row));
    const nested = expanded?.kind === 'class' ? expanded.cls : cls.nested.get(name);
    if (!nested) return levels;
    const visible = !this.inaccessibleNestedClass(scope, nested);
    if (visible || levels.length === 0) this.checkNestedAccessible(scope, nested, row);
    if (nested.isInner) {
      if (levels.length === 0)
        this.error(row, `内部クラス ${nested.name} は、${cls.name} のインスタンスから作ってください。`);
      return levels;
    }
    const constructors = this.callableConstructors(scope, nested, levels.length === 0, row, nestedContract);
    const candidates = this.aliasConstructors(alias, constructors, row);
    const constructorLevel = { candidates, receiver: undefined };
    if (!visible) return candidates.length > 0 ? [...levels, constructorLevel] : levels;
    const invokes = this.singletonInvokeLevels(scope, nested, row, nestedContract);
    return this.prioritizeVisibleClassCalls(scope, [constructorLevel, ...invokes], levels);
  }

  private prioritizeVisibleClassCalls(
    scope: Scope,
    classifierLevels: DeclaredCallLevel[],
    fallback: CallLevel[]
  ): CallLevel[] {
    const preferred: DeclaredCallLevel[] = [];
    const diagnostics: DeclaredCallLevel[] = [];
    for (const { candidates, receiver } of classifierLevels) {
      const { visible, inaccessible } = this.partitionCandidates(candidates, (candidate) =>
        this.isVisible(scope, candidate.symbol, receiver?.type)
      );
      if (visible.length > 0) preferred.push({ candidates: visible, receiver });
      if (inaccessible.length > 0) diagnostics.push({ candidates: inaccessible, receiver });
    }
    return [...preferred, ...fallback, ...diagnostics];
  }

  protected partitionCandidates(
    candidates: Candidate[],
    isVisible: (candidate: Candidate) => boolean
  ): { visible: Candidate[]; inaccessible: Candidate[] } {
    const visible: Candidate[] = [];
    const inaccessible: Candidate[] = [];
    for (const candidate of candidates) {
      const level = isVisible(candidate) ? visible : inaccessible;
      level.push(candidate);
    }
    return { visible, inaccessible };
  }

  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  private compilePackageCall(
    scope: Scope,
    context: FunctionContext,
    qualified: Extract<NonNullable<ReturnType<ExpressionCompiler['compileQualifier']>>, { kind: 'package' }>,
    name: string,
    args: ArgumentSyntax[],
    hasTrailingLambda: boolean,
    typeArgs: KType[],
    expected: KType | undefined,
    row: number
  ): Compiled {
    const functions = qualified.scope?.functions.get(name) ?? [];
    const properties = qualified.scope?.properties.get(name) ?? [];
    const packageLevels = this.packageCallLevels(scope, functions, properties, row);
    const alias = qualified.scope?.typeAliases.get(name);
    const expanded =
      alias && this.canNameTypeAlias(scope, alias) ? resolved(this.typeAliasExpansion(alias, row)) : undefined;
    const declared = expanded?.kind === 'class' ? expanded.cls : qualified.scope?.classes.get(name);
    const cls = declared && (expanded?.kind === 'class' || this.canName(declared)) ? declared : undefined;
    const contract = cls && this.commonContractOf(alias ?? cls);
    const invokes = this.singletonInvokeLevels(scope, cls, row, contract);
    const constructors = cls ? this.callableConstructors(scope, cls, packageLevels.length === 0, row, contract) : [];
    const candidates = this.aliasConstructors(alias, constructors, row);
    const { visible, inaccessible } = this.partitionCandidates(candidates, (candidate) =>
      this.isVisible(scope, candidate.symbol, undefined)
    );
    const levels = visible.length > 0 ? this.withClassCall(packageLevels, visible) : packageLevels;
    levels.push(...invokes);
    if (inaccessible.length > 0) levels.push({ candidates: inaccessible, receiver: undefined });
    if (levels.length === 0) {
      this.rejectUnavailableLibraryReference(`${qualified.path}.${name}`, row);
      this.error(row, `${name} が見つかりません。`);
    }
    return this.resolveInLevels(scope, context, levels, args, hasTrailingLambda, typeArgs, expected, row, name);
  }

  protected abstract compileReifiedEnumFunction(
    scope: Scope,
    context: FunctionContext,
    param: TypeParameterSymbol,
    name: 'enumValues' | 'enumValueOf',
    args: ArgumentSyntax[],
    row: number
  ): Compiled;

  protected abstract compileEnumFunction(
    scope: Scope,
    context: FunctionContext,
    cls: ClassSymbol,
    name: EnumFunctionName,
    call: { args: ArgumentSyntax[]; typeArgs: KType[] },
    row: number
  ): Compiled;

  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  private compileSuperCall(
    scope: Scope,
    context: FunctionContext,
    qualifier: SuperExpression,
    { name, isSafe }: Pick<Extract<Expression, { kind: 'member' }>, 'name' | 'isSafe'>,
    args: ArgumentSyntax[],
    hasTrailingLambda: boolean,
    typeArgs: KType[],
    expected: KType | undefined,
    row: number
  ): Compiled {
    if (isSafe) this.error(row, 'super には ?. を使えません。');
    const { receiver, supertypes } = this.superOf(scope, context, row, qualifier);
    const candidates = supertypes
      .flatMap((type) => this.memberCandidates(type, name))
      // `super` is the receiver it names, so a member extension, which takes a receiver of its own, is not among
      // them, as kotlinc reports `super.f()` for `Int.f()` unresolved.
      .filter((candidate) => !candidate.symbol.isAbstract && !candidate.symbol.extensionReceiver)
      // Through super, a subclass may use the protected members of its parent.
      .map((candidate) => ({ ...candidate, receiverType: undefined }));
    if (candidates.length === 0) this.error(row, `super には ${name} がありません。`);
    const resolvedCall = this.resolveCall(
      scope,
      context,
      [candidates],
      args,
      hasTrailingLambda,
      typeArgs,
      expected,
      undefined,
      row,
      name
    );
    if (resolvedCall.usesDefaultArguments) this.error(row, 'super の呼び出しで引数を省略できません。');
    // `super.f()` calls the superclass's implementation itself, without dispatching on the instance's class.
    const symbol = resolvedCall.symbol;
    const { nonVirtualCall } = resolvedCall;
    const receiverEval = convertRepr(receiver, 'ref', resolvedCall.receiverRepr);
    return {
      type: resolvedCall.type,
      repr: resolvedCall.repr,
      eval: (frame) => nonVirtualCall(frame, receiverEval(frame)),
      isCall: true,
      isCreation: symbol.isConstructor,
      callArguments: resolvedCall.callArguments,
    };
  }

  /**
   * Whether values of the type can be called as functions, through an `operator fun invoke` among the candidates a
   * call of `invoke` on such a value resolves among: its members and the extensions in scope.
   */
  protected hasInvokeOperator(scope: Scope, type: KType, row: number): boolean {
    if (type.kind !== 'class' && type.kind !== 'param') return false;
    const value: Compiled = { type, repr: 'ref', eval: () => UNIT };
    return this.memberCallLevels(scope, value, 'invoke', row).some(
      (level) => 'candidates' in level && level.candidates.some(isOperator)
    );
  }

  /** Calls a value of a function type, such as a lambda held in a variable. */
  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  // code-gauge-allow functionNcss -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  protected compileInvoke(
    scope: Scope,
    context: FunctionContext,
    functionValue: Compiled,
    args: ArgumentSyntax[],
    hasTrailingLambda: boolean,
    row: number,
    receiverSyntax?: Compiled | 'invoke'
  ): Compiled {
    const explicitReceiver = receiverSyntax === 'invoke' ? undefined : receiverSyntax;
    const type = callableParameterType(resolved(functionValue.type));
    if (this.hasInvokeOperator(scope, type, row)) {
      if (explicitReceiver) return this.error(row, `${typeToString(type)} の値は呼び出せません。`);
      return this.compileOperatorInvocation(scope, context, functionValue, args, hasTrailingLambda, row);
    }
    if (type.kind !== 'function') return this.error(row, `${typeToString(type)} の値は呼び出せません。`);
    if (type.nullable) this.error(row, 'null かもしれない関数は、?.invoke() か !! を使って呼び出してください。');
    if (args.some((argument) => argument.name !== undefined))
      this.error(row, '関数型の値の呼び出しには、引数の名前を書けません。');
    const spread = args.find((argument) => argument.isSpread);
    if (spread) this.error(spread.row, '* は vararg の引数にだけ使えます。');
    // A function type with a receiver takes it before its arguments: written as `r.f(x)`, or implicit as `f(x)`.
    const receiverType = type.receiver;
    const receiver =
      receiverType &&
      (explicitReceiver ??
        (receiverSyntax !== 'invoke' && args.length === type.params.length
          ? this.implicitFunctionReceiver(scope, context, receiverType)
          : undefined));
    const receiverEval =
      receiverType && receiver
        ? convertRepr(this.expectType(receiver, receiverType, row), reprOf(this.core, receiverType), 'ref')
        : undefined;
    const params = type.receiver && !receiverEval ? [type.receiver, ...type.params] : type.params;
    if (args.length !== params.length) this.error(row, `引数の数が違います。${params.length} 個必要です。`);
    const argumentEvals = args.map((argument, index) => {
      const paramType = params[index];
      const compiled =
        argument.value.kind === 'lambda'
          ? this.compileLambda(
              scope,
              context,
              argument.value,
              resolved(paramType).kind === 'function' ? (resolved(paramType) as FunctionType) : undefined,
              false
            )
          : this.compileExpression(scope, context, argument.value, paramType);
      const converted = this.expectType(compiled, paramType, argument.row);
      return convertRepr(converted, reprOf(this.core, paramType), 'ref');
    });
    const evals = receiverEval ? [receiverEval, ...argumentEvals] : argumentEvals;
    const target = this.convertTo(functionValue, type, row);
    const suspends = type.isSuspend === true || functionValue.suspending === true;
    const receiverArgumentType = !receiverEval && receiverSyntax !== 'invoke' ? receiverType : undefined;
    if (type.isSuspend) this.checkSuspendFunctionInvocation(context, row, receiver?.thisOf, receiverArgumentType);
    if (suspends) this.noteSuspendCall(context);
    const invoke = this.functionValueInvoker(evals, suspends, type.isSuspend === true);
    return {
      type: type.returnType,
      repr: 'ref',
      eval: (frame) => invoke(frame, target(frame)),
      functionInvocation: { capture: target, invoke, precedesReceiver: explicitReceiver ? true : undefined },
      isCall: true,
      invocationSuspends: suspends,
      callArguments: { types: params, spreads: [] },
    };
  }

  private checkSuspendFunctionInvocation(
    context: FunctionContext,
    row: number,
    receiver: ReceiverSymbol | undefined,
    receiverArgumentType: KType | undefined
  ): void {
    if (this.file.isLibrary) return;
    if (!allowsSuspendCalls(context))
      this.error(row, 'suspend 関数型の値は、suspend 関数かコルーチンの中でだけ呼べます。');
    this.checkRestrictedSuspension(context, row, [receiver], receiverArgumentType);
  }

  private implicitFunctionReceiver(scope: Scope, context: FunctionContext, expected: KType): Compiled | undefined {
    return this.receiversOf(scope)
      .map((candidate): Compiled => ({
        type: this.flow.narrowed.get(keyOf(candidate)) ?? candidate.type,
        repr: reprOf(this.core, candidate.type),
        eval: this.receiverAccess(context, candidate),
        thisOf: candidate,
      }))
      .find((candidate) => isSubtype(candidate.type, expected));
  }

  private compileOperatorInvocation(
    scope: Scope,
    context: FunctionContext,
    receiver: Compiled,
    args: ArgumentSyntax[],
    hasTrailingLambda: boolean,
    row: number
  ): Compiled {
    const levels = this.syntaxCandidateLevels(scope, receiver, 'invoke', row, '()', 'isOperator');
    const call = this.resolveCall(
      scope,
      context,
      levels,
      args,
      hasTrailingLambda,
      [],
      undefined,
      receiver,
      row,
      'invoke'
    );
    return this.finishCall(call, receiver, row);
  }

  private functionValueInvoker(
    evals: Eval[],
    suspends: boolean,
    requiresSuspend: boolean
  ): (frame: Frame, value: Value) => Value {
    return (frame, value) => {
      const fn = value as KObject;
      const { temporaries } = frame;
      const mark = temporaries.length;
      temporaries.push(fn);
      try {
        const values = evals.map((evaluate) => {
          const value = evaluate(frame);
          temporaries.push(value);
          return value;
        });
        if (suspends) {
          return new SuspendCall((caller) => {
            const run = fn.suspendFunction;
            if (run) return run.call(caller, values);
            // An inline function's suspend version also receives lambdas that do not suspend.
            if (!requiresSuspend) return invokedAsStep(caller, fn, values);
            throw new Error('A suspend function value without its function');
          }) as unknown as Value;
        }
        return invokeFunctionValue(frame, fn, values);
      } finally {
        temporaries.length = mark;
      }
    };
  }

  // Operators.

  protected resolveIndexRead(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'index' }>,
    expected?: KType
  ): { call: ResolvedCall; compiled: Compiled } {
    const receiver = this.compileExpression(scope, context, expression.receiver);
    const args: ArgumentSyntax[] = expression.indices.map((index) => ({
      row: index.row,
      name: undefined,
      value: index,
    }));
    return this.resolveOperator(scope, context, receiver, 'get', args, expression.row, '[]', expected);
  }

  /** Calls an operator function such as `get` or `contains` on a compiled receiver. */
  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  protected compileOperatorCall(
    scope: Scope,
    context: FunctionContext,
    receiver: Compiled,
    name: string,
    args: ArgumentSyntax[],
    row: number,
    shown: string,
    expected?: KType
  ): Compiled {
    return this.resolveOperator(scope, context, receiver, name, args, row, shown, expected).compiled;
  }

  /** Resolves an operator call, giving both the resolved function and its compiled call. */
  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  protected resolveOperator(
    scope: Scope,
    context: FunctionContext,
    receiver: Compiled,
    name: string,
    args: ArgumentSyntax[],
    row: number,
    shown: string,
    expected?: KType
  ): { call: ResolvedCall; compiled: Compiled } {
    const levels = this.syntaxCandidateLevels(scope, receiver, name, row, shown, 'isOperator');
    const call = this.resolveCall(scope, context, levels, args, false, [], expected, receiver, row, shown);
    if (call.symbol.isSuspend && !context.isProbeRoot) this.unavailable(row, 'suspend 演算子の暗黙の呼び出し');
    return {
      call,
      compiled: { ...this.finishCall(call, receiver, row), isCall: false },
    };
  }

  /**
   * The candidates an operator or an infix call resolves among: those a call of the function on the receiver does, its
   * members first and then the extensions in scope (local, of implicit receivers, and top-level), that carry the
   * modifier. A receiver that may be null takes only extensions, whose receiver may be.
   */
  protected syntaxCandidateLevels(
    scope: Scope,
    receiver: Compiled,
    name: string,
    row: number,
    shown: string | undefined,
    modifier: 'isOperator' | 'isInfix'
  ): Candidate[][] {
    const isNullableReceiver = isNullable(resolved(receiver.type));
    const levels = this.memberCallLevels(scope, receiver, name, row).flatMap((level) =>
      'candidates' in level && (shown !== undefined || !level.inaccessible)
        ? [
            level.candidates.filter(
              (candidate) => candidate.symbol[modifier] && !(isNullableReceiver && candidate.kind === 'member')
            ),
          ]
        : []
    );
    const fitting = levels.filter((level) => level.length > 0);
    if (fitting.length > 0 || shown === undefined) return fitting;
    const members = this.memberCandidates(nonNull(receiver.type), name).filter(
      (candidate) => candidate.symbol[modifier]
    );
    if (isNullableReceiver && members.length > 0) this.requireNonNullReceiver(receiver, row, false);
    return this.error(row, `${typeToString(resolved(receiver.type))} には ${shown} を使えません。`);
  }

  // Jumps.

  private compileThrow(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'throw' }>
  ): Compiled {
    const value = this.compileExpression(scope, context, expression.value);
    if (!isSubtype(value.type, this.core.throwable.type))
      this.error(expression.row, typeMismatchMessage(this.core.throwable.type, value.type));
    const evaluate = value.eval;
    this.flow.isDead = true;
    return {
      type: NOTHING,
      repr: 'ref',
      eval: (frame) => {
        const thrown = evaluate(frame);
        if (thrown === undefined) return frame.runtime.throwError(frame, 'java.lang.NullPointerException');
        throw new KotlinThrow(thrown as KObject);
      },
    };
  }

  // code-gauge-allow functionCognitiveComplexity -- each place a return may not leave, and the value it converts, are one rule of Kotlin's.
  private compileReturn(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'return' }>
  ): Compiled {
    const labeled =
      expression.label === undefined ? undefined : this.labeledReturnTarget(context, expression.label, expression.row);
    if (labeled?.isLambda) return this.compileLambdaReturn(scope, context, labeled, expression);
    const target = this.functionReturnTarget(context, expression, labeled);
    const returnType = target.returnType;
    let evaluate: Eval = returnUnit;
    if (expression.value) {
      const operand = expression.value;
      const value = this.withReturnTailCalls(context, target, () =>
        this.compileExpression(scope, context, operand, returnType)
      );
      if (returnType) {
        evaluate = convertRepr(
          this.expectType(value, returnType, expression.value.row),
          reprOf(this.core, returnType),
          target.returnRepr ?? reprOf(this.core, returnType)
        );
      } else {
        if (!context.isProbe || target.isProbe) target.returnedTypes.push(value.type);
        let converted = value.eval;
        evaluate = (frame) => converted(frame);
        target.inferredReturns.push((to) => (converted = convertRepr(value.eval, value.repr, to)));
      }
    } else if (returnType && !isNonNullClass(returnType, this.core.unit)) {
      this.error(expression.row, 'return に値が必要です。');
    } else if (!returnType && (!context.isProbe || target.isProbe)) {
      target.returnedTypes.push(this.unitType);
    }
    const frameOf = this.frameAccess(context, target);
    if (!context.isProbe && !this.flow.isDead) target.constructorReturns?.push(this.flow.copy());
    this.flow.isDead = true;
    return {
      type: NOTHING,
      repr: 'ref',
      eval: (frame) => {
        throw new ReturnSignal(frameOf(frame), evaluate(frame));
      },
    };
  }

  protected withReturnTailCalls<T>(context: FunctionContext, target: FunctionContext, compile: () => T): T {
    if (context === target || !target.tailrec) return compile();
    const saved = context.tailrec;
    context.tailrec = { ...target.tailrec, owner: target };
    try {
      return compile();
    } finally {
      context.tailrec = saved;
    }
  }

  protected functionReturnTarget(
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'return' }>,
    labeled: FunctionContext | undefined
  ): FunctionContext {
    const target = context.isLambda ? context.returnTarget : context;
    if (labeled && labeled !== target) this.error(expression.row, `ここでは return@${expression.label} を書けません。`);
    if (!target) this.error(expression.row, 'ここでは return を書けません。ラムダ式の値は、最後の式に書いてください。');
    if (target.forbidsReturn) this.error(expression.row, 'ここでは return を書けません。');
    if (!context.isLambda) target.hasDirectReturn = true;
    return target;
  }

  /** The lambda or function that `return@label` leaves, which no lambda that is not inlined may stand between. */
  protected labeledReturnTarget(context: FunctionContext, label: string, row: number): FunctionContext {
    for (let current: FunctionContext | undefined = context; current; current = current.parent) {
      if (current.label === label) return current;
      if (!current.isLambda || !current.inlineLambda) break;
    }
    return this.error(row, `ラベル ${label}@ が見つかりません。`);
  }

  private compileLambdaReturn(
    scope: Scope,
    context: FunctionContext,
    target: FunctionContext,
    expression: Extract<Expression, { kind: 'return' }>
  ): Compiled {
    return this.compileLambdaReturnValue(
      context,
      target,
      expression,
      (expected) => expression.value && this.compileExpression(scope, context, expression.value, expected)
    );
  }

  // code-gauge-allow functionCognitiveComplexity -- checks, type inference, and the control transfer share the lambda's result contract.
  protected compileLambdaReturnValue(
    context: FunctionContext,
    target: FunctionContext,
    expression: Extract<Expression, { kind: 'return' }>,
    compileValue: (expected: KType | undefined) => Compiled | undefined
  ): Compiled {
    const result = target.lambdaResult;
    if (!result) return this.error(expression.row, `ここでは return@${expression.label} を書けません。`);
    let evaluate: Eval = returnUnit;
    const value = compileValue(result.hint);
    if (value) {
      if (result.returnsUnit && !isSubtype(value.type, this.unitType))
        this.error(expression.value?.row ?? expression.row, typeMismatchMessage(this.unitType, value.type));
      const checked = result.expected
        ? {
            ...value,
            repr: reprOf(this.core, result.expected),
            eval: this.expectType(value, result.expected, expression.row),
          }
        : value;
      if (!result.returnsUnit && (!context.isProbe || target.isProbe)) result.returned.push(value);
      evaluate = result.returnsUnit ? (frame) => (checked.eval(frame), UNIT) : coerce(checked, 'ref');
    } else if (!result.returnsUnit) {
      if (result.expected && !isNonNullClass(result.expected, this.core.unit))
        this.error(expression.row, `return@${expression.label} に値が必要です。`);
      result.returned.push({ type: this.unitType, repr: 'ref', eval: returnUnit });
    }
    const frameOf = this.frameAccess(context, target);
    if (target.invokesExactlyOnce && (!context.isProbe || target.isProbe) && !this.flow.isDead)
      result.exits.push(this.flow.copy());
    this.flow.isDead = true;
    return {
      type: NOTHING,
      repr: 'ref',
      eval: (frame) => {
        throw new ReturnSignal(frameOf(frame), evaluate(frame));
      },
    };
  }

  private compileJump(context: FunctionContext, isBreak: boolean, row: number, label: string | undefined): Compiled {
    const loop = context.loops.findLast(
      (each) => !each.conditionWritesOnly && (label === undefined || each.label === label)
    );
    if (!loop && label !== undefined) this.error(row, `ラベル ${label}@ のループが見つかりません。`);
    if (!loop) this.error(row, `${isBreak ? 'break' : 'continue'} は、ループの中に書いてください。`);
    const exits = isBreak ? loop.breaks : loop.continues;
    if (!this.flow.isDead) exits.push(this.flow.copy());
    const signal = new LoopSignal(loop.identity, isBreak);
    this.flow.isDead = true;
    return {
      type: NOTHING,
      repr: 'ref',
      eval: () => {
        throw signal;
      },
    };
  }

  // Lambdas.

  // code-gauge-allow functionNcss -- the parts of a lambda, from its parameters to its function value, which follow one another.
  // code-gauge-allow functionCognitiveComplexity -- parameter setup, body flow, and representation follow the lambda lifecycle.
  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the construct are each needed, and bundling them would only rename them.
  compileLambda(
    scope: Scope,
    context: FunctionContext,
    lambda: LambdaExpression,
    expected: FunctionType | undefined,
    isInline: boolean,
    invokesExactlyOnce = false,
    /** Whether the compiler wrote the lambda for a reference, whose frame traces leave out as a library's. */
    isSynthetic = false,
    receiverOrigin?: ReceiverSymbol
  ): Compiled {
    if (lambda.annotations?.length) {
      return this.withExpressionAnnotations(
        scope,
        lambda,
        () =>
          this.compileLambda(
            scope,
            context,
            { ...lambda, annotations: undefined },
            expected,
            isInline,
            invokesExactlyOnce,
            isSynthetic,
            receiverOrigin
          ),
        expected
      );
    }
    if (expected?.isSuspend)
      return this.compileSuspendLambda(
        scope,
        context,
        lambda,
        expected,
        isInline,
        invokesExactlyOnce,
        isSynthetic,
        receiverOrigin
      );
    // An inline function runs its lambda in place, so the lambda may suspend the coroutine that calls the function.
    if (isInline && expected && allowsSuspendCalls(context)) {
      const suspending = this.compileSuspendingInlineLambda(
        scope,
        context,
        lambda,
        expected,
        invokesExactlyOnce,
        receiverOrigin
      );
      if (suspending) return suspending;
    }
    const lambdaContext = new FunctionContext(
      context,
      true,
      'lambda',
      context.info.isLibrary || isSynthetic,
      isInline ? (context.returnTarget ?? (context.isLambda ? undefined : context)) : undefined
    );
    lambdaContext.inlineLambda = isInline;
    lambdaContext.invokesExactlyOnce = invokesExactlyOnce;
    lambdaContext.label = lambda.label;
    if (isInline) lambdaContext.loops = [...context.loops];
    const lambdaScope = new Scope(scope, lambdaContext);
    const params = this.lambdaParameters(scope, lambda, expected?.params);
    const receiverType = expected?.receiver;
    if (receiverType) lambdaScope.receiver = new ReceiverSymbol(receiverType, lambdaContext, undefined, lambda.label);
    if (lambdaScope.receiver) lambdaScope.receiver.origin = receiverOrigin;
    const outerFlow = this.flow;
    this.flow = outerFlow.copy();
    if (!invokesExactlyOnce) this.forgetAssignedIn(scope, lambda.statements);
    const variables = params.map((param) => {
      const variable = this.newParameter(lambdaScope, lambdaContext, param.name, param.type, param.row);
      this.flow.assigned.add(variable);
      return variable;
    });
    const expectedReturn = expected ? resolved(expected.returnType) : undefined;
    const returnsUnit = isNonNullClass(expectedReturn, this.core.unit);
    lambdaContext.lambdaResult = {
      expected: expectedReturn && !hasOpenVariables(expectedReturn) ? expectedReturn : undefined,
      hint: lambdaResultHint(expectedReturn),
      returnsUnit,
      returned: [],
      exits: [],
    };
    const bodyBlock: Block = {
      row: lambda.row,
      endRow: lambda.endRow,
      statements: lambda.statements,
      isBraced: true,
    };
    const body = this.literalForResult(
      this.compileBlockValue(
        lambdaScope,
        lambdaContext,
        bodyBlock,
        returnsUnit ? undefined : lambdaContext.lambdaResult.hint,
        (!isSynthetic && returnsUnit) || (acceptsInferredUnit(this.unitType, expectedReturn) ? 'inferUnit' : false)
      ),
      expectedReturn,
      lambda.row
    );
    this.finishLambdaFlow(lambdaContext, outerFlow);
    const { returned } = lambdaContext.lambdaResult;
    const resultType = returnsUnit
      ? this.unitType
      : returned.length === 0
        ? body.type
        : commonSupertype(this.joinedTypes([body, ...returned]));
    const resultEval = returnsUnit
      ? (frame: Frame): Value => {
          body.eval(frame);
          return UNIT;
        }
      : convertRepr(body.eval, body.repr, 'ref');
    const hasReceiver = receiverType !== undefined;
    const type: FunctionType = {
      kind: 'function',
      receiver: receiverType,
      params: params.map((param) => param.type),
      returnType: resultType,
      nullable: false,
    };
    const evaluate = lambdaValue({
      captureBuilder: this.captureBuilder(context, lambdaContext),
      info: lambdaContext.info,
      arity: variables.length + (hasReceiver ? 1 : 0),
      hasReceiver,
      receiverIsUnboxed: hasReceiver && reprOf(this.core, receiverType) !== 'ref',
      paramReprs: variables.map((variable) => reprOf(this.core, variable.type)),
      nonNullParameters: [receiverType, ...variables.map((variable) => variable.type)]
        .filter((type) => type !== undefined)
        .map((type) => !isNullable(resolved(type))),
      resultEval,
      functionClass: this.core.function,
    });
    return {
      type,
      repr: 'ref',
      eval: evaluate,
      calledFunction: isSynthetic ? body.calledFunction : undefined,
      referenceArguments: isSynthetic ? body.referenceArguments : undefined,
    };
  }

  /** The parameters of a lambda, declared or `it`, with the types that they declare or the expected type gives them. */
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  protected lambdaParameters(
    scope: Scope,
    lambda: LambdaExpression,
    expectedParams: KType[] | undefined
  ): { name: string | undefined; type: KType; row: number }[] {
    if (lambda.params === undefined) {
      if (expectedParams && expectedParams.length > 1)
        this.error(lambda.row, `このラムダ式には引数が ${expectedParams.length} 個要ります。`);
      return expectedParams?.length === 1 ? [{ name: 'it', type: expectedParams[0], row: lambda.row }] : [];
    }
    if (expectedParams && expectedParams.length !== lambda.params.length)
      this.error(lambda.row, `このラムダ式には引数が ${expectedParams.length} 個要ります。`);
    this.rejectDuplicateNames(lambda.params);
    return lambda.params.map((param, index) => {
      const declared = param.type ? this.resolveType(scope, param.type) : undefined;
      const expectedType = expectedParams?.[index];
      if (!declared && !expectedType)
        this.error(param.row, `ラムダ式の引数 ${param.name ?? '_'} の型を書いてください。`);
      if (declared && expectedType && !isSubtype(expectedType, declared))
        this.error(param.row, typeMismatchMessage(declared, expectedType));
      return {
        name: param.name,
        type: declared ?? (expectedType as KType),
        row: param.row,
      };
    });
  }

  protected compileLambdaProbe(
    scope: Scope,
    context: FunctionContext,
    lambda: LambdaExpression,
    type: FunctionType,
    { isInline, useExpectedResult = false }: { isInline: boolean; useExpectedResult?: boolean }
  ): KType | undefined {
    const savedFlow = this.flow.copy();
    try {
      const compiled = this.compileLambda(
        scope,
        this.probeContext(context),
        lambda,
        useExpectedResult
          ? type
          : {
              ...type,
              returnType: {
                kind: 'variable',
                variable: {
                  param: PROBE_PARAM,
                  lower: [],
                  upper: [],
                  fixed: undefined,
                },
                nullable: false,
              },
            },
        isInline
      );
      return (resolved(compiled.type) as FunctionType).returnType;
    } catch {
      return undefined;
    } finally {
      this.flow = savedFlow;
    }
  }

  /**
   * A lambda whose result is an integer literal, as `getOrPut(key) { 0 }` of a `MutableMap<String, Long>`, gives the
   * integer type its result variable is already bound to, as a literal beside such a value does.
   */
  private literalForResult(body: Compiled, expectedReturn: KType | undefined, row: number): Compiled {
    const result = expectedReturn && resolved(expectedReturn);
    if (!body.integerLiteral || result?.kind !== 'variable' || result.variable.fixed) return body;
    const bounds = result.variable.lower.map((type): Compiled => ({ type, repr: 'ref', eval: returnUnit }));
    const [type] = this.joinedTypes([body, ...bounds]);
    if (type === body.type) return body;
    return { ...body, type, repr: reprOf(this.core, type), eval: this.convertTo(body, type, row) };
  }

  /** The types of operands joined into one value, an integer literal taking its siblings' integer type. */
  protected abstract joinedTypes(operands: Compiled[]): KType[];

  /**
   * `[a, b]`, which only annotations may write: as an argument, or as the default value of an annotation class's
   * parameter, where it is the array its type gives.
   */
  private compileCollectionLiteral(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'collectionLiteral' }>,
    expected: KType | undefined
  ): Compiled {
    const actual = expected && resolved(expected);
    if (!context.isAnnotationValue || actual?.kind !== 'class' || !actual.cls.name.endsWith('Array'))
      return this.error(expression.row, '[...] は、アノテーションの引数にだけ書けます。');
    const factory =
      actual.cls === this.core.array ? 'arrayOf' : `${actual.cls.name[0].toLowerCase()}${actual.cls.name.slice(1)}Of`;
    const functions = this.packages.get('kotlin')?.functions.get(factory) ?? [];
    const candidates = this.plainFunctionCandidates(functions.filter((symbol) => symbol.isLibrary));
    return this.resolveInLevels(
      scope,
      context,
      [{ candidates, receiver: undefined }],
      expression.elements.map((value) => ({ row: value.row, name: undefined, value, isSpread: false })),
      false,
      [],
      expected,
      expression.row,
      factory
    );
  }

  /** Exactly-once lambdas guarantee assignments, while Kotlin drops their smart casts. */
  protected finishLambdaFlow(context: FunctionContext, outerFlow: Flow): void {
    if (context.invokesExactlyOnce) {
      const exits = context.lambdaResult?.exits;
      if (exits?.length) this.flow = Flow.merge([this.flow, ...exits]);
      this.flow.replaceNarrowing(outerFlow);
    } else this.flow = outerFlow;
    for (const variable of context.inlineWrites) this.flow.forget(keyOf(variable));
  }

  /** A lambda of a suspend function type, whose body runs as a coroutine's steps. */
  protected abstract compileSuspendLambda(
    scope: Scope,
    context: FunctionContext,
    lambda: LambdaExpression,
    expected: FunctionType,
    inline?: boolean,
    invokesExactlyOnce?: boolean,
    isSynthetic?: boolean,
    receiverOrigin?: ReceiverSymbol
  ): Compiled;

  /**
   * A lambda passed to an inline function that makes suspend calls, which runs as a coroutine's steps, or `undefined`
   * when it makes none.
   */
  protected abstract compileSuspendingInlineLambda(
    scope: Scope,
    context: FunctionContext,
    lambda: LambdaExpression,
    expected: FunctionType,
    invokesExactlyOnce: boolean,
    receiverOrigin?: ReceiverSymbol
  ): Compiled | undefined;

  /** `::x.isInitialized` and `this::x.isInitialized`, which tell whether a `lateinit` property has a value. */
  protected abstract compileIsInitialized(
    scope: Scope,
    context: FunctionContext,
    reference: Extract<Expression, { kind: 'reference' }>
  ): Compiled;

  /** `::f`, `Type::member`, `value::member`, `::Class`, and `X::class`. */
  protected abstract compileReference(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'reference' }>,
    expected: KType | undefined
  ): Compiled;

  protected abstract compileAnonymousFunction(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'anonymousFunction' }>,
    expected: KType | undefined
  ): Compiled;

  protected abstract compileObjectExpression(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'object' }>
  ): Compiled;

  protected abstract compileIf(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'if' }>,
    expected: KType | undefined,
    use: ExpressionUse
  ): Compiled;
  protected abstract compileWhen(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'when' }>,
    expected: KType | undefined,
    use: ExpressionUse
  ): Compiled;
  protected abstract compileTry(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'try' }>,
    expected: KType | undefined,
    use: ExpressionUse
  ): Compiled;
}

function returnUnit(): Value {
  return UNIT;
}

/** The library's functions that collect their arguments, which only create objects when every argument does. */
const COLLECTION_FACTORIES = new Set(['arrayOf', 'listOf', 'mutableListOf', 'arrayListOf', 'setOf', 'mutableSetOf']);

const PROBE_PARAM = new (class extends Object {})() as unknown as TypeParameterSymbol;

function isOperator({ symbol }: { symbol: FunctionSymbol }): boolean {
  return symbol.isOperator;
}

/** `s.isNullOrEmpty()` and `s.isNullOrBlank()` are false only for a receiver that is not null, as their contracts say. */
function nullOrEmptyNarrowing(call: ResolvedCall, receiver: Compiled | undefined): Compiled['narrowing'] {
  const { symbol } = call;
  const isNullCheck = symbol.isLibrary && (symbol.name === 'isNullOrEmpty' || symbol.name === 'isNullOrBlank');
  if (!isNullCheck || !receiver) return undefined;
  return { whenTrue: new Map(), whenFalse: nonNullFacts(receiver) };
}

/** A class or a package that a qualifier names. */
interface PackageQualifier {
  kind: 'package';
  path: string;
  scope: PackageScope | undefined;
}

interface ClassQualifier extends ClassBinding {
  throughOrdinaryAlias?: boolean;
  kind: 'class';
}
type Qualifier = ClassQualifier | PackageQualifier;

/**
 * The objects whose members the names in a class's body and in the declarations nested in it reach without a
 * qualifier: the class itself when it is an object, and its companion object.
 */
function staticHolders(cls: ClassSymbol): ClassSymbol[] {
  const holders = cls.isObject ? [cls] : [];
  if (cls.companion) holders.push(cls.companion);
  return holders;
}

/** A call of a function value that does not suspend, as a coroutine's step. */
// oxlint-disable-next-line require-yield -- a step that never suspends is still a coroutine's step.
function* invokedAsStep(caller: Frame, fn: KObject, values: Value[]): Generator<Value, Value, undefined> {
  return invokeFunctionValue(caller, fn, values);
}
