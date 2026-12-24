// code-gauge-allow-file fileNcss -- the file holds one layer of the compiler, whose parts share its state.
import { AnnotationCompiler } from './annotationCompiler';
import { annotationSite, functionAnnotationSite } from './annotationSites';
import { arrayComponentOf } from './arrayTypes';
import type { ClassDecl, Expression, FunctionDecl, LambdaExpression, ReferenceCall, Statement } from './ast';
import { restartingOnTailCalls } from './bodyCompiler';
import type { Candidate } from './callCompiler';
import {
  checkNotNull,
  coerce,
  type Compiled,
  convertRepr,
  type Eval,
  FunctionContext,
  OverloadAmbiguity,
  ReceiverSymbol,
  reprOf,
  Scope,
  typeMismatchMessage,
} from './compilerBase';
import type { ClassBinding, MemberRef } from './compilerCore';
import { unavailableMessage } from './convertSupport';
import type { ClassEntry } from './declarationCompiler';
import { returnRepr, runtimeClassOf } from './dispatch';
import { ExtensionPropertyAmbiguity, type FreeProperty } from './expressionCompiler';
import { lambdaValue } from './lambdaValue';
import { classReference } from './natives/reflection';
import { mentionsReified, runtimeType } from './reified';
import { type Frame, LocalEnv, localEnvOf, MISSING, type Suspension, UNASSIGNED } from './runtime';
import type { Exec } from './statementCompiler';
import { type ClassSymbol, FunctionSymbol, type PropertySymbol, type VariableSymbol } from './symbols';
import { tailCallsOf } from './tailCalls';
import { isSubtype } from './typeRelations';
import {
  type ClassType,
  type CommonClassContract,
  type FunctionType,
  hasOpenVariables,
  isNonNullClass,
  isNullable,
  isPlatform,
  type KType,
  mayBeNull,
  nonNull,
  NOTHING,
  resolved,
  substitute,
} from './types';
import { type CallableReference, KObject, UNIT, type Value } from './values';

/** What is written before `::`, as the compiler reads it. */
type ReferenceTarget =
  | { kind: 'free'; staticName?: string }
  | { kind: 'unbound'; type: KType; inferReceiverArguments: boolean }
  | { kind: 'bound'; receiver: Compiled; slot: number };

/** The signature of what a reference names, which gives the reference its type without an expected one. */
interface ReferencedSignature {
  kind: 'function' | 'property';
  symbol: FunctionSymbol | PropertySymbol;
  params: KType[];
  returnType: KType;
  isMutable: boolean;
  spread?: ReferenceSpread;
  freeProperty?: FreeProperty;
}

interface ReferenceCompetition {
  functions: Candidate[];
  expected: KType | undefined;
  expectedFunction: FunctionType | undefined;
  reflective: ClassType | undefined;
  functionFilter?: (symbol: FunctionSymbol) => boolean;
}

interface ReferenceSpread {
  index: number;
  names: string[];
}

const REFERENCE_PARAMETER = '\0reference';
const BOUND_RECEIVER = '\0boundReceiver';

/**
 * Compiles what refers to code as a value: callable references, anonymous functions, and the declarations of
 * function bodies.
 */
export abstract class LocalCompiler extends AnnotationCompiler {
  // Callable references.

  private readonly functionInvokeDeclaration = new FunctionSymbol('invoke');

  protected compileReference(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'reference' }>,
    expected: KType | undefined
  ): Compiled {
    if (expression.isClassLiteral) return this.compileClassReference(scope, context, expression);
    const referenceScope = new Scope(scope, context);
    const target = this.referenceTarget(referenceScope, context, expression, expected);
    return this.compileReferenceTarget(referenceScope, context, target, expression, expected);
  }

  // code-gauge-allow functionCognitiveComplexity -- The inferred signature selects the accessors, receiver and callable identity together.
  private compileReferenceTarget(
    referenceScope: Scope,
    context: FunctionContext,
    target: ReferenceTarget,
    expression: Extract<Expression, { kind: 'reference' }>,
    expected: KType | undefined
  ): Compiled {
    const { row, name } = expression;
    const reflective = this.reflectiveFunctionSignature(expected);
    const expectedFunction = this.expectedFunctionType(expected, reflective !== undefined);
    const functions = this.referenceFunctions(referenceScope, target, name, row);
    const competition: ReferenceCompetition = {
      functions,
      expected,
      expectedFunction,
      reflective,
    };
    const preferProperty = this.preferReferenceProperty(referenceScope, context, target, expression, competition);
    const invokeReference = this.compileFunctionValueReference(referenceScope, context, target, expression, {
      expected: expectedFunction,
      reflective: reflective !== undefined,
    });
    if (invokeReference) return invokeReference;
    if (!preferProperty && expectedFunction && functions.length > 0)
      return this.compileTypedFunctionReference(
        referenceScope,
        context,
        target,
        expression,
        expectedFunction,
        reflective,
        undefined,
        competition.functionFilter
      );
    const signature = this.referencedSignature(
      referenceScope,
      target,
      name,
      row,
      preferProperty ? [] : functions,
      preferProperty || undefined
    );
    const params = target.kind === 'unbound' ? [target.type, ...signature.params] : signature.params;
    const suspendReference = signature.symbol.kind === 'function' && signature.symbol.isSuspend;
    const propertyAccess = signature.kind === 'property' ? referenceAccess(target, name, row) : undefined;
    if (propertyAccess && signature.freeProperty) this.referenceProperties.set(propertyAccess, signature.freeProperty);
    const getter = this.compileLambda(
      referenceScope,
      context,
      referenceLambda(target, name, params.length, row, propertyAccess, signature.spread),
      {
        kind: 'function',
        receiver: undefined,
        params,
        returnType: signature.returnType,
        nullable: false,
        isSuspend: suspendReference,
      },
      false,
      false,
      true
    );
    if (!propertyAccess) {
      return this.withReferenceIdentity(
        referenceScope,
        context,
        target,
        suspendReference
          ? this.suspendFunctionReferenceObject(getter, name, row)
          : this.functionReferenceObject(getter, params, signature.returnType, name, row),
        signature.symbol
      );
    }
    const receiverTypes = target.kind === 'unbound' ? [target.type] : [];
    const setter = signature.isMutable
      ? this.compileLambda(
          referenceScope,
          context,
          referenceSetterLambda(target, propertyAccess, row),
          {
            kind: 'function',
            receiver: undefined,
            params: [...receiverTypes, signature.returnType],
            returnType: this.unitType,
            nullable: false,
          },
          false,
          false,
          true
        )
      : undefined;
    const arity = receiverTypes.length;
    const kind = `${signature.isMutable ? 'Mutable' : ''}PropertyReference${arity}`;
    const typeName = `K${signature.isMutable ? 'Mutable' : ''}Property${arity}`;
    return this.withReferenceIdentity(
      referenceScope,
      context,
      target,
      this.referenceObject(
        kind,
        typeName,
        [...receiverTypes, signature.returnType],
        setter ? [getter, setter] : [getter],
        name,
        row
      ),
      signature.symbol,
      { propertyReceiver: signature.freeProperty && this.freePropertyReceiver(signature.freeProperty, context) }
    );
  }

  // code-gauge-allow functionCognitiveComplexity -- Candidate scope and expected type jointly determine ambiguity.
  // code-gauge-allow functionNcss -- Candidate visibility, scope and expected type jointly determine ambiguity.
  private preferReferenceProperty(
    scope: Scope,
    context: FunctionContext,
    target: ReferenceTarget,
    expression: Extract<Expression, { kind: 'reference' }>,
    options: ReferenceCompetition
  ): FreeProperty | false {
    const { name, row } = expression;
    if (options.functions.length === 0 && target.kind !== 'free') return false;
    if (target.kind === 'free' && (target.staticName || this.localFunctionLevels(scope, name).length > 0)) return false;
    const receiverType =
      target.kind === 'free' ? undefined : target.kind === 'unbound' ? target.type : target.receiver.type;
    let property: (MemberRef<PropertySymbol> & { higherPriority?: boolean }) | undefined;
    try {
      property =
        target.kind === 'free'
          ? this.competingFreeProperty(scope, context, expression, options)
          : this.referenceProperty(scope, target, name, row);
    } catch (error) {
      if (!(error instanceof ExtensionPropertyAmbiguity)) throw error;
      const outranksGetters = (symbol: FunctionSymbol): boolean =>
        error.candidates.every((getter) => this.extensionReferencePriority(name, symbol, getter) < 0);
      const { expectedFunction, reflective } = options;
      if (!expectedFunction) {
        if (options.functions.some(({ symbol }) => outranksGetters(symbol))) return false;
        throw error;
      }
      let preferred = false;
      const fits = this.referenceIsApplicable(context, (probe) => {
        this.compileTypedFunctionReference(scope, probe, target, expression, expectedFunction, reflective, (symbol) => {
          preferred = outranksGetters(symbol);
        });
      });
      if (fits && preferred) return false;
      throw error;
    }
    if (!property || !this.isVisible(scope, property.symbol, receiverType)) return false;
    const visibleFunctions = options.functions.filter(({ symbol }) => this.isVisible(scope, symbol, receiverType));
    if (visibleFunctions.length === 0) return property;
    const expected = options.expected && resolved(options.expected);
    const propertyClass = this.findQualifiedClass(['kotlin', 'reflect', 'KProperty']);
    if (expected?.kind === 'class' && propertyClass && expected.cls.isSubclassOf(propertyClass)) return property;
    const signature: FunctionType = {
      kind: 'function',
      receiver: undefined,
      params: target.kind === 'unbound' ? [target.type] : [],
      returnType: substitute(this.ensurePropertyType(property.symbol, row), property.substitution),
      nullable: false,
    };
    const { expectedFunction, reflective } = options;
    const propertyFits = !expectedFunction || this.referenceSignatureFits(expression, signature, expectedFunction);
    if (property.higherPriority) return propertyFits && property;
    if (property.symbol.extensionReceiver && target.kind !== 'free') {
      if (!propertyFits) return false;
      const getter = property;
      const competesWithGetter = (symbol: FunctionSymbol): boolean =>
        this.extensionReferencePriority(name, symbol, getter) <= 0;
      const rejectCompetingExtensions = (): never => {
        throw new OverloadAmbiguity(row, unavailableMessage('同じ名前の拡張関数と拡張プロパティの参照'));
      };
      if (expectedFunction) {
        const fits = this.referenceIsApplicable(context, (probe) => {
          this.compileTypedFunctionReference(
            scope,
            probe,
            target,
            expression,
            expectedFunction,
            reflective,
            (symbol) => {
              if (this.extensionReferencePriority(name, symbol, getter) === 0) rejectCompetingExtensions();
            },
            competesWithGetter
          );
        });
        if (!fits) return property;
        options.functionFilter = competesWithGetter;
        return false;
      }
      const priority = this.extensionReferencePriority(name, visibleFunctions[0].symbol, property);
      if (priority < 0) return false;
      if (priority > 0) return property;
      return rejectCompetingExtensions();
    }
    if (
      !visibleFunctions.some(({ symbol }) => {
        const functionOwner = symbol.owner;
        const propertyOwner = property.symbol.owner;
        if (functionOwner && propertyOwner && !symbol.extensionReceiver && !property.symbol.extensionReceiver) {
          return (
            target.kind !== 'free' ||
            this.receiversOf(scope).some(
              ({ cls }) => cls?.isSubclassOf(functionOwner) && cls.isSubclassOf(propertyOwner)
            )
          );
        }
        return functionOwner === propertyOwner && symbol.packageName === property.symbol.packageName;
      })
    )
      return false;
    if (expectedFunction && propertyFits && visibleFunctions.every(({ symbol }) => symbol.params.length > 0))
      return property;
    let usesValueArguments = false;
    const functionFits =
      !expectedFunction ||
      this.referenceIsApplicable(context, (probe) => {
        this.compileTypedFunctionReference(scope, probe, target, expression, expectedFunction, reflective, (symbol) => {
          usesValueArguments = symbol.params.length > 0;
        });
      });
    if (propertyFits && usesValueArguments) return property;
    if (propertyFits && functionFits)
      throw new OverloadAmbiguity(row, `${name} の参照が、関数かプロパティか決められません。`);
    return propertyFits && !functionFits && property;
  }

  private extensionReferencePriority(name: string, symbol: FunctionSymbol, getter: MemberRef<PropertySymbol>): number {
    if (!symbol.extensionReceiver) return -1;
    const functionLevel = this.topLevelFunctions(name, true).findIndex((level) => level.includes(symbol));
    const propertyLevel = this.topLevelProperties(name, true).findIndex((level) => level.includes(getter.symbol));
    return functionLevel - propertyLevel;
  }

  private competingFreeProperty(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'reference' }>,
    {
      functions,
      expectedFunction,
      reflective,
    }: { functions: Candidate[]; expectedFunction?: FunctionType; reflective?: ClassType }
  ): (MemberRef<PropertySymbol> & { higherPriority?: boolean }) | undefined {
    if (expectedFunction && (expectedFunction.params.length > 0 || expectedFunction.receiver)) return undefined;
    const { name, row } = expression;
    const properties = this.topLevelProperties(name, true);
    const levels = this.topLevelFunctions(name, true);
    if (
      functions.some(({ symbol }) => symbol.owner) ||
      !properties.some((level) => level.some((symbol) => !symbol.extensionReceiver))
    )
      return this.freeProperty(scope, name, row);
    for (const [index, level] of levels.entries()) {
      const candidates = level.filter(
        (symbol) => !symbol.extensionReceiver && this.isVisible(scope, symbol, undefined)
      );
      const getters =
        properties[index]?.filter((symbol) => !symbol.extensionReceiver && this.isVisible(scope, symbol, undefined)) ??
        [];
      const signatureFits = (symbol: PropertySymbol): boolean =>
        !expectedFunction ||
        this.referenceSignatureFits(
          expression,
          {
            kind: 'function',
            receiver: undefined,
            params: [],
            nullable: false,
            returnType: this.ensurePropertyType(symbol, row),
          },
          expectedFunction
        );
      const matches = getters.filter(signatureFits);
      if (matches.length > 1) throw new OverloadAmbiguity(row, `${name} が、どの宣言を指すか決められません。`);
      const [getter] = matches;
      if (getter) {
        const direct = candidates.filter((symbol) => symbol.params.length === 0 || !expectedFunction);
        const competing =
          direct.length > 0 &&
          this.freeReferenceFunctionsFit(scope, context, direct, expression, expectedFunction, reflective);
        if (competing) throw new OverloadAmbiguity(row, `${name} の参照が、関数かプロパティか決められません。`);
        return { symbol: getter, substitution: new Map(), higherPriority: true };
      }
      if (
        candidates.length > 0 &&
        this.freeReferenceFunctionsFit(scope, context, candidates, expression, expectedFunction, reflective)
      )
        return undefined;
    }
    return undefined;
  }

  private freeReferenceFunctionsFit(
    scope: Scope,
    context: FunctionContext,
    functions: FunctionSymbol[],
    expression: Extract<Expression, { kind: 'reference' }>,
    expected: FunctionType | undefined,
    reflective: ClassType | undefined
  ): boolean {
    if (!expected) return true;
    return this.referenceIsApplicable(context, (probe) => {
      const local = new Scope(scope, probe);
      const staticName = `\0reference:${expression.name}`;
      local.functions.set(staticName, functions);
      this.compileTypedFunctionReference(local, probe, { kind: 'free', staticName }, expression, expected, reflective);
    });
  }

  // code-gauge-allow functionCognitiveComplexity -- The intrinsic signature and its adaptations determine both applicability and the reference object.
  private compileFunctionValueReference(
    scope: Scope,
    context: FunctionContext,
    target: ReferenceTarget,
    expression: Extract<Expression, { kind: 'reference' }>,
    { expected, reflective }: { expected: FunctionType | undefined; reflective: boolean }
  ): Compiled | undefined {
    const { name, row } = expression;
    if (name !== 'invoke' || target.kind === 'free') return undefined;
    const type = resolved(target.kind === 'bound' ? target.receiver.type : target.type);
    if (type.kind !== 'function' || type.nullable) return undefined;
    const inputs = type.receiver ? [type.receiver, ...type.params] : type.params;
    const params = target.kind === 'unbound' ? [target.type, ...inputs] : inputs;
    const coercesToUnit =
      !reflective &&
      isNonNullClass(expected?.returnType, this.core.unit) &&
      !isNonNullClass(type.returnType, this.core.unit);
    const adaptsToSuspend = !reflective && expected?.isSuspend === true && !type.isSuspend;
    const signature: FunctionType = {
      kind: 'function',
      params,
      receiver: undefined,
      returnType: coercesToUnit ? this.unitType : type.returnType,
      isSuspend: adaptsToSuspend || type.isSuspend || undefined,
      nullable: false,
    };
    if (expected && !this.referenceSignatureFits(expression, signature, expected)) return undefined;
    const callable = this.compileLambda(
      scope,
      context,
      referenceLambda(target, undefined, params.length, row),
      signature,
      false,
      false,
      true
    );
    const adaptation = coercesToUnit || adaptsToSuspend ? `${coercesToUnit}:${adaptsToSuspend}` : undefined;
    const reference =
      adaptation === undefined
        ? this.typedReferenceObject(callable, callable.type as FunctionType, 'invoke', row, reflective || !expected)
        : undefined;
    return this.withReferenceIdentity(scope, context, target, reference ?? callable, this.functionInvokeDeclaration, {
      adaptation,
    });
  }

  private compileTypedFunctionReference(
    scope: Scope,
    context: FunctionContext,
    target: ReferenceTarget,
    expression: Extract<Expression, { kind: 'reference' }>,
    expected: FunctionType,
    reflective: ClassType | undefined,
    selected?: (symbol: FunctionSymbol) => void,
    functionFilter?: (symbol: FunctionSymbol) => boolean
  ): Compiled {
    const { name, row } = expression;
    const fitted = this.fitReferenceParameters(target, expected);
    if (target.kind === 'unbound' && fitted.params.length === 0)
      this.error(row, `${name} の参照には、レシーバーを受け取る引数が必要です。`);
    const referenceCall: ReferenceCall = { typed: true, source: expression };
    if (functionFilter) this.referenceFunctionFilters.set(referenceCall, functionFilter);
    if (target.kind === 'unbound')
      this.referenceReceiverTypes.set(referenceCall, this.referenceLookupType(target, fitted.params[0]));
    if (reflective) this.reflectiveReferenceResults.set(referenceCall, fitted.returnType);
    const lambda = referenceLambda(target, name, fitted.params.length, row, undefined, undefined, referenceCall);
    const inferred = this.fitProjectedReference(scope, context, { lambda, referenceCall }, fitted, target, reflective);
    const getter = this.compileLambda(scope, context, lambda, inferred, false, false, true);
    const { calledFunction: declaration, referenceArguments, ...callable } = getter;
    if (!declaration) return this.withReferenceIdentity(scope, context, target, callable);
    selected?.(declaration);
    const coercesToUnit =
      isNonNullClass(fitted.returnType, this.core.unit) &&
      (declaration.isConstructor || !isNonNullClass(declaration.returnType, this.core.unit));
    const adaptsToSuspend = fitted.isSuspend && !declaration.isSuspend;
    const adapted = coercesToUnit || adaptsToSuspend || referenceArguments?.direct === false;
    if (!adapted) referenceCall.forwardsVarargArray = true;
    const adaptation = adapted
      ? `${coercesToUnit ? 'unit' : ''}:${adaptsToSuspend ? 'suspend' : ''}:${referenceArguments?.key ?? ''}`
      : undefined;
    const type = callable.type as FunctionType;
    const reference = adapted
      ? undefined
      : this.typedReferenceObject(callable, type, name, row, reflective !== undefined);
    const result = reference ?? callable;
    return this.withReferenceIdentity(scope, context, target, result, declaration, { adaptation });
  }

  private referenceLookupType(
    { type, inferReceiverArguments }: Extract<ReferenceTarget, { kind: 'unbound' }>,
    expected: KType | undefined
  ): KType {
    if (!inferReceiverArguments || type.kind !== 'class' || !expected) return type;
    const fitted = this.supertypeAs(expected, type.cls);
    if (!fitted) return type;
    return {
      ...type,
      args: type.args.map((argument, index) =>
        argument.variance === 'star' ? (fitted.args[index] ?? argument) : argument
      ),
    };
  }

  private typedReferenceObject(
    callable: Compiled,
    type: FunctionType,
    name: string,
    row: number,
    reflective: boolean
  ): Compiled | undefined {
    if (type.isSuspend) return this.suspendFunctionReferenceObject(callable, name, row);
    if (type.params.length >= this.core.functionInterfaces.length) return undefined;
    const reference = this.functionReferenceObject(callable, type.params, type.returnType, name, row);
    return reflective ? reference : { ...reference, type };
  }

  private fitProjectedReference(
    scope: Scope,
    context: FunctionContext,
    { lambda, referenceCall }: { lambda: LambdaExpression; referenceCall: ReferenceCall },
    fitted: FunctionType,
    target: ReferenceTarget,
    reflective: ClassType | undefined
  ): FunctionType {
    const projections = reflective?.args.slice(0, -1) ?? [];
    const receivers = Number(target.kind === 'unbound');
    const unresolved = projections.slice(receivers).some((projection) => projection.variance === 'star');
    if (!unresolved) return fitted;
    this.projectedReferenceCalls.set(referenceCall, {});
    let argumentTypes: KType[] | undefined;
    const error = this.probeApplicability(context, (probe) => {
      const getter = this.compileLambda(scope, probe, lambda, fitted, false, false, true);
      argumentTypes = getter.referenceArguments?.types;
    });
    if (error) throw error;
    const params = fitted.params.map((type, index) =>
      index >= receivers && projections[index]?.variance === 'star'
        ? (argumentTypes?.[index - receivers] ?? type)
        : type
    );
    return { ...fitted, params };
  }

  private expectedFunctionType(expected: KType | undefined, reflective = false): FunctionType | undefined {
    const actual = expected && resolved(expected);
    if (actual?.kind === 'function') return actual;
    if (actual?.kind !== 'class') return undefined;
    if (!reflective && !this.core.functionInterfaces.includes(actual.cls)) return undefined;
    const types = actual.args.map((argument, index) => {
      if (argument.variance !== 'star') return argument.type;
      return reflective && index < actual.args.length - 1 ? this.projectedReferenceInput : this.anyNullableType;
    });
    return {
      kind: 'function',
      receiver: undefined,
      params: types.slice(0, -1),
      returnType: types.at(-1) as KType,
      nullable: actual.nullable,
    };
  }

  private get anyNullableType(): KType {
    return { ...this.core.any.type, nullable: true };
  }

  /**
   * The parameters the reference's lambda takes: the expected ones, where an unbound reference's receiver is the type
   * written before `::` unless the expected type already fixes it.
   */
  private fitReferenceParameters(target: ReferenceTarget, expected: FunctionType): FunctionType {
    const params = expected.receiver ? [expected.receiver, ...expected.params] : expected.params;
    if (target.kind !== 'unbound' || params.length === 0) return { ...expected, receiver: undefined, params };
    const [first, ...rest] = params;
    return {
      ...expected,
      receiver: undefined,
      params: [hasOpenVariables(first) || first === this.projectedReferenceInput ? target.type : first, ...rest],
    };
  }

  private referenceTarget(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'reference' }>,
    expected: KType | undefined
  ): ReferenceTarget {
    const { receiver } = expression;
    if (!receiver) return this.freeReferenceTarget(scope, context, expression, expected);
    if (receiver.kind === 'type') {
      const type = resolved(this.resolveType(scope, receiver.type, true));
      const inferArguments = receiver.type.kind === 'named' && receiver.type.parts.at(-1)?.args.length === 0;
      return inferArguments
        ? this.typeReferenceTarget(scope, context, type, expression, expected, true)
        : { kind: 'unbound', type, inferReceiverArguments: false };
    }
    const prepared =
      this.referenceInference?.expression === expression && this.referenceInference.boundReferenceReceiver;
    if (prepared) return this.boundTarget(scope, context, prepared, expression.row);
    const qualifier = this.compileReferenceQualifier(scope, receiver.expression);
    if (qualifier?.kind === 'functionType')
      return { kind: 'unbound', type: qualifier.type, inferReceiverArguments: false };
    if (qualifier?.kind === 'class') {
      const type = this.referenceClassType(qualifier, expression.row);
      return this.typeReferenceTarget(scope, context, type, expression, expected, !qualifier.alias);
    }
    return this.boundTarget(
      scope,
      context,
      this.compileExpression(scope, context, receiver.expression),
      expression.row
    );
  }

  protected compileBoundReferenceReceiver(
    scope: Scope,
    context: FunctionContext,
    reference: Extract<Expression, { kind: 'reference' }>
  ): Compiled | undefined {
    const { receiver } = reference;
    if (receiver?.kind !== 'expression') return undefined;
    const prepare = (): Compiled | undefined =>
      this.compileReferenceQualifier(scope, receiver.expression)
        ? undefined
        : this.compileExpression(scope, context, receiver.expression);
    return reference.annotations?.length
      ? this.withOptIns(this.optInsOf(scope, reference.annotations), prepare)
      : prepare();
  }

  private freeReferenceTarget(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'reference' }>,
    expected: KType | undefined
  ): ReferenceTarget {
    const { name, row } = expression;
    if (this.localFunctionLevels(scope, name).length > 0) return { kind: 'free' };
    const receivers = this.receiversOf(scope);
    const fits = (compiled: Compiled): boolean =>
      !expected ||
      this.referenceIsApplicable(context, (probe) => {
        const probeScope = new Scope(scope, probe);
        const target = this.boundTarget(probeScope, probe, compiled, row);
        this.expectType(this.compileReferenceTarget(probeScope, probe, target, expression, expected), expected, row);
      });
    for (const receiver of receivers) {
      const type = this.receiverTypeOf(receiver);
      if (!this.hasVisibleReferenceMember(scope, type, name)) continue;
      const compiled = {
        type,
        repr: reprOf(this.core, type),
        eval: this.receiverAccess(context, receiver),
        thisOf: receiver,
      };
      if (fits(compiled)) return this.boundTarget(scope, context, compiled, row);
    }
    for (const receiver of receivers) {
      const companion = receiver.cls?.companion && this.singletonType(receiver.cls);
      if (!companion || !this.hasVisibleReferenceMember(scope, companion, name)) continue;
      const compiled = this.singletonValue(companion);
      if (fits(compiled)) return this.boundTarget(scope, context, compiled, row);
    }
    return { kind: 'free' };
  }

  protected abstract enumFunction(cls: ClassSymbol, name: 'values' | 'valueOf'): FunctionSymbol;

  private typeReferenceTarget(
    scope: Scope,
    context: FunctionContext,
    type: KType,
    expression: Extract<Expression, { kind: 'reference' }>,
    expected: KType | undefined,
    inferReceiverArguments: boolean
  ): ReferenceTarget {
    const { name, row } = expression;
    const unbound: ReferenceTarget = { kind: 'unbound', type, inferReceiverArguments };
    if (type.kind !== 'class') return unbound;
    const fits = (candidate: ReferenceTarget, required: KType): boolean => {
      try {
        return this.referenceIsApplicable(context, (probe) => {
          this.expectType(
            this.compileReferenceTarget(new Scope(scope, probe), probe, candidate, expression, required),
            required,
            row
          );
        });
      } catch (error) {
        if (!(error instanceof ExtensionPropertyAmbiguity)) throw error;
        const signature = this.expectedFunctionType(required, !!this.reflectiveFunctionSignature(required));
        if (
          signature &&
          !error.candidates.some(({ symbol, substitution }) =>
            this.referenceSignatureFits(
              expression,
              {
                kind: 'function',
                receiver: undefined,
                nullable: false,
                params: candidate.kind === 'unbound' ? [candidate.type] : [],
                returnType: substitute(this.ensurePropertyType(symbol, row), substitution),
              },
              signature
            )
          )
        )
          return false;
        throw error;
      }
    };
    if (type.cls.kind === 'enum' && (name === 'values' || name === 'valueOf')) {
      const staticName = `${type.cls.kotlinName}.${name}`;
      scope.functions.set(staticName, [this.enumFunction(type.cls, name)]);
      const target: ReferenceTarget = { kind: 'free', staticName };
      if (!expected || fits(target, expected)) return target;
    }
    const singleton = this.singletonType(type.cls, type.commonContract);
    if (!singleton || this.inaccessibleNestedClass(scope, singleton.cls, singleton.commonContract)) return unbound;
    if (!type.cls.isObject) {
      if (expected ? fits(unbound, expected) : this.hasQualifiedReference(scope, type, name, row)) return unbound;
      if (!this.hasQualifiedReference(scope, singleton, name, row)) return unbound;
    }
    this.checkNestedAccessible(scope, singleton.cls, row, singleton.commonContract, true);
    return this.boundTarget(scope, context, this.singletonValue(singleton), row);
  }

  private referenceIsApplicable(context: FunctionContext, check: (probe: FunctionContext) => void): boolean {
    const failure = this.withUseSiteChecksDeferred(true, () => this.probeApplicability(context, check));
    if (failure instanceof OverloadAmbiguity) throw failure;
    return !failure;
  }

  private hasQualifiedReference(scope: Scope, type: KType, name: string, row: number): boolean {
    return (
      this.receiverFunctions(scope, type, name, row).some(({ symbol }) => this.isVisible(scope, symbol, type)) ||
      this.findProperty(type, name, row, scope) !== undefined
    );
  }

  private referenceClassType({ cls, contract, alias }: ClassBinding, row: number): ClassType {
    if (alias) {
      const type = resolved(this.checkTypeAliasUse(alias, row));
      if (alias.typeParameters.length > 0) this.error(row, `型の別名 ${alias.name} の型引数の数が違います。`);
      if (type.kind === 'class') return type;
    }
    if (cls.typeParameters.length > 0)
      this.error(row, `型 ${cls.name} には型引数が ${cls.typeParameters.length} 個要ります。`);
    return this.starredClassType(cls, contract);
  }

  protected bindsClassReference(
    scope: Scope,
    qualifier: ClassBinding,
    reference: Extract<Expression, { kind: 'reference' }>,
    expected?: KType
  ): boolean {
    if (!scope.context) return false;
    let bound = false;
    this.probeApplicability(scope.context, (probe) => {
      const type = this.referenceClassType(qualifier, reference.row);
      bound =
        this.typeReferenceTarget(new Scope(scope, probe), probe, type, reference, expected, !qualifier.alias).kind ===
        'bound';
    });
    return bound;
  }

  private hasVisibleReferenceMember(scope: Scope, type: KType, name: string): boolean {
    return (['function', 'property'] as const).some((kind) =>
      this.membersOf<FunctionSymbol | PropertySymbol>(type, name, kind).some(
        ({ symbol }) => !symbol.extensionReceiver && !this.isHidden(symbol) && this.isVisible(scope, symbol, type)
      )
    );
  }

  /** A reference bound to a receiver, which is evaluated once, when the reference is created. */
  private boundTarget(scope: Scope, context: FunctionContext, compiled: Compiled, row: number): ReferenceTarget {
    const variable = this.newVariable(scope, context, BOUND_RECEIVER, compiled.type, false, row, false);
    variable.thisOf = compiled.thisOf;
    this.flow.assigned.add(variable);
    const { write } = this.variableAccess(context, variable);
    // The variable holds the receiver as its type holds values, as an Int's raw number, which reads of it expect.
    const repr = reprOf(this.core, compiled.type);
    const value = coerce(compiled, repr);
    const store: Eval = (frame) => {
      const receiver = value(frame);
      write(frame, receiver);
      return receiver;
    };
    return {
      kind: 'bound',
      receiver: { ...compiled, repr: 'ref', eval: convertRepr(store, repr, 'ref') },
      slot: variable.slot,
    };
  }

  /** A class written without its type arguments, as `List` of `List::size`, whose arguments are stars. */
  protected starredClassType(cls: ClassSymbol, commonContract?: CommonClassContract): ClassType {
    return this.typeInSource({
      kind: 'class',
      cls,
      args: cls.typeParameters.map(() => ({ variance: 'star' })),
      nullable: false,
      commonContract,
    });
  }

  // code-gauge-allow functionCognitiveComplexity -- Reference identity, receiver capture, and callable type share the selected declaration.
  private withReferenceIdentity(
    scope: Scope,
    context: FunctionContext,
    target: ReferenceTarget,
    reference: Compiled,
    declaration?: CallableReference['declaration'],
    { adaptation, propertyReceiver }: { adaptation?: string; propertyReceiver?: Compiled } = {}
  ): Compiled {
    const memberOwner = declaration?.owner;
    const constructor = declaration?.kind === 'function' && declaration.isConstructor;
    const implicit =
      target.kind === 'free' && memberOwner && !constructor
        ? this.implicitReferenceReceiver(scope, memberOwner)
        : undefined;
    const captured = propertyReceiver
      ? coerce(propertyReceiver, 'ref')
      : target.kind === 'bound'
        ? target.receiver.eval
        : implicit
          ? convertRepr(this.receiverAccess(context, implicit), reprOf(this.core, implicit.type), 'ref')
          : target.kind === 'free' && memberOwner?.isObject && !constructor
            ? this.objectInstance(memberOwner)
            : undefined;
    if (!captured && !declaration) return reference;
    const receiverType =
      target.kind === 'bound'
        ? target.receiver.type
        : target.kind === 'unbound'
          ? target.type
          : (propertyReceiver?.type ?? implicit?.type);
    const receiverClass = receiverType && resolved(receiverType);
    const owner = memberOwner && receiverClass?.kind === 'class' ? receiverClass.cls : memberOwner;
    const create = reference.eval;
    return {
      ...reference,
      eval: (frame) => {
        try {
          const binding: CallableReference['binding'] = captured ? { receiver: captured(frame) } : undefined;
          const value = create(frame);
          if (value instanceof KObject && declaration)
            value.callableReference = {
              declaration: this.implementationMemberOf(declaration),
              owner,
              binding,
              adaptation,
            };
          return value;
        } finally {
          if (target.kind === 'bound') frame.locals[target.slot] = UNASSIGNED;
        }
      },
    };
  }

  private implicitReferenceReceiver(scope: Scope, owner: ClassSymbol): ReceiverSymbol | undefined {
    return this.receiversOf(scope).find((receiver) => receiver.cls?.isSubclassOf(owner));
  }

  private functionReferenceObject(
    getter: Compiled,
    params: KType[],
    returnType: KType,
    name: string,
    row: number
  ): Compiled {
    return this.referenceObject(
      `FunctionReference${params.length}`,
      `KFunction${params.length}`,
      [...params, returnType],
      [getter],
      name,
      row
    );
  }

  private suspendFunctionReferenceObject(callable: Compiled, name: string, row: number): Compiled {
    const type = callable.type as FunctionType;
    const reference = this.referenceObject('SuspendFunctionReference', 'KFunction', [type.returnType], [], name, row);
    const reflectiveInterface = (reference.type as ClassType).cls;
    return {
      ...reference,
      type: { ...type, reflectiveInterface },
      eval: (frame) => {
        const target = callable.eval(frame) as KObject;
        return frame.runtime.withNativeRoots([target], () => {
          const value = reference.eval(frame) as KObject;
          value.suspendFunction = target.suspendFunction;
          value.env = target.env;
          return value;
        });
      },
    };
  }

  /** Creates a `KFunctionN` or `KPropertyN` reference object around the lambdas that read and write the target. */
  private referenceObject(
    implementation: string,
    typeName: string,
    typeArgs: KType[],
    accessors: Compiled[],
    name: string,
    row: number
  ): Compiled {
    const cls = this.findQualifiedClass(['kotlin', 'reflect', typeName]);
    const implementationClass = this.findQualifiedClass(['kotlin', 'reflect', implementation]);
    const constructor = implementationClass?.constructors[0];
    if (!cls || !constructor) return this.unavailable(row, `${typeName} の参照`);
    const evaluators = accessors.map((accessor) => accessor.eval);
    return {
      type: { kind: 'class', cls, args: typeArgs.map((type) => ({ variance: 'inv', type })), nullable: false },
      repr: 'ref',
      eval: (frame) => {
        const values = evaluators.map((evaluate) => evaluate(frame));
        return (constructor.invoke as NonNullable<FunctionSymbol['invoke']>)(
          frame,
          undefined,
          [name, ...values],
          undefined
        );
      },
    };
  }

  private referenceFunctions(scope: Scope, target: ReferenceTarget, name: string, row: number): Candidate[] {
    if (target.kind === 'free') return this.freeFunctions(scope, target.staticName ?? name, row);
    const receiverType = target.kind === 'unbound' ? target.type : target.receiver.type;
    return this.receiverFunctions(scope, receiverType, name, row);
  }

  private referenceProperty(
    scope: Scope,
    target: ReferenceTarget,
    name: string,
    row: number
  ): MemberRef<PropertySymbol> | undefined {
    if (target.kind === 'free') return this.freeProperty(scope, name, row);
    return this.findProperty(target.kind === 'unbound' ? target.type : target.receiver.type, name, row, scope);
  }

  /** What a reference names without an expected function type: one function, or a property. */
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private referencedSignature(
    scope: Scope,
    target: ReferenceTarget,
    name: string,
    row: number,
    candidates: Candidate[],
    selectedProperty?: FreeProperty
  ): ReferencedSignature {
    const receiverType =
      target.kind === 'free' ? undefined : target.kind === 'unbound' ? target.type : target.receiver.type;
    const functions = candidates.filter(({ symbol }) => this.isVisible(scope, symbol, receiverType));
    if (functions.length === 0 && candidates.length > 0)
      this.checkAccessible(scope, candidates[0].symbol, row, receiverType);
    if (functions.length > 1)
      throw new OverloadAmbiguity(
        row,
        `${name} は多重定義されているので、参照の型を書いて、どれを使うかを決めてください。`
      );
    const [candidate] = functions;
    if (candidate) {
      const { symbol, substitution } = candidate;
      if (symbol.typeParameters.length > 0 && !candidate.symbol.isConstructor)
        this.error(row, `型引数を持つ関数 ${name} の参照には、型を書いてください。`);
      const returnType = symbol.isConstructor
        ? this.constructedType(candidate, row)
        : substitute(this.ensureReturnType(symbol, row), substitution);
      return {
        kind: 'function',
        symbol,
        params: symbol.params.map((param) => {
          const type = substitute(param.type, substitution);
          return param.isVararg ? this.varargArrayOf(param, type) : type;
        }),
        returnType,
        isMutable: false,
        spread: referenceSpread(symbol),
      };
    }
    const freeProperty = receiverType ? undefined : (selectedProperty ?? this.freeProperty(scope, name, row));
    const property = receiverType ? this.findQualifiedProperty(receiverType, name, row, scope) : freeProperty;
    if (!property) {
      if (!receiverType && this.findVariable(scope, name)) this.error(row, 'ローカル変数は :: で参照できません。');
      // A name of what this environment does not run is unavailable, as its call and its value are.
      if (!receiverType) this.rejectUnavailableLibraryReference(name, row);
      return this.error(row, `${name} が見つかりません。`);
    }
    const { symbol, substitution } = property;
    const implicit = !receiverType && symbol.owner ? this.implicitReferenceReceiver(scope, symbol.owner) : undefined;
    return {
      kind: 'property',
      symbol,
      freeProperty,
      params: [],
      returnType: substitute(this.ensurePropertyType(symbol, row), substitution),
      isMutable: symbol.isVar && this.isVisible(scope, symbol, receiverType ?? implicit?.type, symbol.setterVisibility),
    };
  }

  /** The type a constructor creates, which a reference to a generic class's constructor cannot infer. */
  private constructedType({ symbol, commonContract, substitution }: Candidate, row: number): KType {
    const cls = symbol.owner as ClassSymbol;
    if (cls.typeParameters.length > 0)
      this.error(row, `型引数を持つクラス ${cls.name} のコンストラクタの参照には、型を書いてください。`);
    return this.typeInSource(substitute({ ...cls.selfType, commonContract }, substitution));
  }

  private receiverFunctions(scope: Scope, receiverType: KType, name: string, row: number): Candidate[] {
    const members = this.memberCandidates(receiverType, name);
    const inner = this.innerClassOf(receiverType, name);
    if (inner) members.push(...this.innerConstructors(inner.cls, receiverType, row, inner.contract));
    const levels = [
      uniqueRoots(members),
      ...this.localExtensionCandidateLevels(scope, receiverType, name),
      ...this.extensionCandidateLevels(receiverType, name),
    ];
    for (const level of levels) {
      const visible = level.filter(({ symbol }) => this.isVisible(scope, symbol, receiverType));
      if (visible.length > 0) return visible;
    }
    return levels.find((level) => level.length > 0) ?? [];
  }

  private freeFunctions(scope: Scope, name: string, row: number): Candidate[] {
    const local = this.localFunctionLevels(scope, name)[0] ?? [];
    if (local.length > 0)
      return local.map((symbol) => ({ symbol, kind: 'function', substitution: new Map(), receiverType: undefined }));
    let inaccessible: Candidate[] | undefined;
    for (const receiver of this.receiversOf(scope)) {
      const type = this.receiverTypeOf(receiver);
      const members = this.memberCandidates(type, name);
      const visible = members.filter(({ symbol }) => this.isVisible(scope, symbol, type));
      if (visible.length > 0) return uniqueRoots(visible);
      if (members.length > 0) inaccessible ??= members;
    }
    const level = this.topLevelFunctions(name).find((functions) =>
      functions.some((symbol) => !symbol.extensionReceiver)
    );
    if (level) {
      return level
        .filter((symbol) => !symbol.extensionReceiver)
        .map((symbol) => ({ symbol, kind: 'function', substitution: new Map(), receiverType: undefined }));
    }
    const cls = this.findClass(scope, name);
    if (!cls) return inaccessible ?? [];
    const alias = this.findTypeAlias(scope, name);
    return this.aliasConstructors(
      alias,
      this.constructorCandidates(cls, row, this.commonContractOf(alias ?? cls)),
      row
    );
  }

  private freeProperty(scope: Scope, name: string, row: number): FreeProperty | undefined {
    for (const receiver of this.receiversOf(scope)) {
      const member = this.findProperty(this.receiverTypeOf(receiver), name, row, scope);
      if (member) return { ...member, receiver };
    }
    const companion = this.findCompanionProperty(scope, name, row);
    if (companion) return { ...companion.property, singleton: companion.holder.cls };
    const symbol = this.topLevelPlainProperty(name, row);
    return symbol && { symbol, substitution: new Map() };
  }

  // code-gauge-allow functionNcss -- the parts of the construct this function compiles follow one another, and splitting them would only rename them.
  // code-gauge-allow functionCognitiveComplexity -- Access and receiver checks share the property being tested.
  protected compileIsInitialized(
    scope: Scope,
    context: FunctionContext,
    reference: Extract<Expression, { kind: 'reference' }>
  ): Compiled {
    const { receiver, name, row } = reference;
    let declaration = context;
    while (declaration.isProbeRoot && declaration.parent) declaration = declaration.parent;
    if (declaration.inlineDeclaration) this.error(row, 'inline 関数の本体では isInitialized を使えません。');
    let property: PropertySymbol | undefined;
    let receiverEval: Eval | undefined;
    if (!receiver) {
      const member = this.freeProperty(scope, name, row);
      property = member?.symbol;
      if (member?.receiver) receiverEval = this.receiverAccess(context, member.receiver);
      else if (member?.singleton) receiverEval = this.objectInstance(member.singleton);
      if (!property && this.findVariable(scope, name)) this.error(row, 'ローカル変数は :: で参照できません。');
    } else if (receiver.kind === 'expression') {
      const compiled = this.compileExpression(scope, context, receiver.expression);
      property = this.findQualifiedProperty(compiled.type, name, row, scope)?.symbol;
      if (property) this.requirePropertyReceiver(compiled, property, row);
      receiverEval = coerce(compiled, 'ref');
    }
    if (!property) return this.error(row, `${name} が見つかりません。`);
    this.checkDeprecated(property, row);
    this.requireMemberOptIn(property, row);
    if (!property.isLateinit) this.error(row, 'isInitialized は、lateinit のプロパティにだけ使えます。');
    const accessible = property.owner
      ? this.enclosingClasses(scope).includes(property.owner)
      : this.entryOfProperty.get(property)?.file === this.file;
    if (!accessible) this.error(row, `ここからは ${name} のバッキングフィールドを参照できません。`);
    const symbol = property;
    const readReceiver = receiverEval;
    return {
      type: this.booleanType,
      repr: 'ref',
      eval: (frame) => {
        const slot = symbol.slot as number;
        if (!readReceiver) return frame.runtime.globals[slot] !== undefined;
        return (readReceiver(frame) as KObject).fields[slot] !== undefined;
      },
    };
  }

  /** `X::class` and `value::class`, which tell a class's names. */
  private compileClassReference(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'reference' }>
  ): Compiled {
    const { receiver, row } = expression;
    const kClass = this.findQualifiedClass(['kotlin', 'reflect', 'KClass']) as ClassSymbol;
    const typed = (type: KType, variance: 'inv' | 'out'): KType => ({
      kind: 'class',
      cls: kClass,
      args: [{ variance, type }],
      nullable: false,
    });
    const marker = context.isAnnotationValue && context.isProbe && this.libraryMarkerClass(scope, expression);
    if (marker)
      return { type: typed(marker.type, 'inv'), repr: 'ref', eval: () => classReference(marker), isClassLiteral: true };
    if (!receiver) return this.error(row, '::class の前に、クラスか値を書いてください。');
    const qualifier = receiver.kind === 'expression' ? this.compileQualifier(scope, receiver.expression) : undefined;
    const simpleName =
      receiver.kind === 'expression' &&
      receiver.expression.kind === 'name' &&
      !this.findVariable(scope, receiver.expression.name)
        ? receiver.expression.name
        : undefined;
    if (simpleName === 'Nothing' && !this.findClass(scope, simpleName) && !this.findTypeParameter(scope, simpleName)) {
      const value = classReference('java.lang.Void');
      return { type: typed(NOTHING, 'inv'), repr: 'ref', eval: () => value, isClassLiteral: true };
    }
    const typeParameter = simpleName === undefined ? undefined : this.findTypeParameter(scope, simpleName);
    if (receiver.kind === 'type' || qualifier?.kind === 'class' || typeParameter)
      return this.compileTypeClassReference(scope, receiver, qualifier, typeParameter, row, typed);
    const compiled = this.compileExpression(scope, context, receiver.expression);
    if (isNullable(resolved(compiled.type))) this.error(row, 'null かもしれない値には ::class を使えません。');
    const boxed = reprOf(this.core, compiled.type) === 'ref';
    const raw = coerce(compiled, 'ref');
    const value = isPlatform(resolved(compiled.type)) ? checkNotNull(raw) : raw;
    return {
      type: typed(nonNull(compiled.type), 'out'),
      repr: 'ref',
      eval: (frame) => this.classReferenceOfValue(value(frame), boxed),
    };
  }

  private compileTypeClassReference(
    scope: Scope,
    receiver: NonNullable<Extract<Expression, { kind: 'reference' }>['receiver']>,
    qualifier: ReturnType<LocalCompiler['compileQualifier']>,
    typeParameter: ReturnType<LocalCompiler['findTypeParameter']>,
    row: number,
    typed: (type: KType, variance: 'inv' | 'out') => KType
  ): Compiled {
    const type = this.classReferenceTargetType(scope, receiver, qualifier, typeParameter, row);
    if (type.kind === 'param' && !type.param.isReified)
      this.error(row, `型引数 ${type.param.name} は reified ではないので、::class を使えません。`);
    if (type.nullable) this.error(row, '::class の前には、null かもしれない型を書けません。');
    if (type.kind === 'nothing') {
      const value = classReference('java.lang.Void');
      return { type: typed(type, 'inv'), repr: 'ref', eval: () => value, isClassLiteral: true };
    }
    if (type.kind === 'param' && mentionsReified(type)) {
      return {
        type: typed(type, 'inv'),
        repr: 'ref',
        eval: (frame) => this.reifiedClass(frame, resolved(runtimeType(type, frame))),
      };
    }
    if (type.kind !== 'class')
      return this.error(row, `${receiver.kind === 'type' ? '型引数' : '関数の型'} には ::class を使えません。`);
    this.checkWrittenClassLiteralType(receiver, type, row);
    const value = classReference(arrayComponentOf(this.core, type));
    const staticType = qualifier?.kind === 'class' && qualifier.alias ? this.projectAliasClassLiteralType(type) : type;
    return { type: typed(staticType, 'inv'), repr: 'ref', eval: () => value, isClassLiteral: true };
  }

  private classReferenceTargetType(
    scope: Scope,
    receiver: NonNullable<Extract<Expression, { kind: 'reference' }>['receiver']>,
    qualifier: ReturnType<LocalCompiler['compileQualifier']>,
    typeParameter: ReturnType<LocalCompiler['findTypeParameter']>,
    row: number
  ): KType {
    if (typeParameter) return { kind: 'param', param: typeParameter, nullable: false };
    if (receiver.kind === 'type') return resolved(this.resolveType(scope, receiver.type, true));
    if (qualifier?.kind === 'class' && qualifier.alias) return resolved(this.checkTypeAliasUse(qualifier.alias, row));
    return this.starredClassType((qualifier as { cls: ClassSymbol }).cls);
  }

  private projectAliasClassLiteralType(type: ClassType): ClassType {
    return {
      ...type,
      outer: type.outer && this.projectAliasClassLiteralType(type.outer),
      args: type.args.map((argument) => {
        if (argument.variance === 'star') return argument;
        const actual = resolved(argument.type);
        if (actual.kind === 'param') return { variance: 'star' };
        return actual.kind === 'class' ? { ...argument, type: this.projectAliasClassLiteralType(actual) } : argument;
      }),
    };
  }

  private checkWrittenClassLiteralType(
    receiver: NonNullable<Extract<Expression, { kind: 'reference' }>['receiver']>,
    type: ClassType,
    row: number
  ): void {
    if (
      receiver.kind === 'type' &&
      receiver.type.kind === 'named' &&
      receiver.type.parts.some(({ args }) => args.length > 0) &&
      !this.isClassLiteralType(type)
    )
      this.error(row, 'この型には ::class を使えません。');
  }

  private isClassLiteralType(type: KType): boolean {
    const actual = resolved(type);
    if (actual.kind === 'param') return actual.param.isReified;
    if (actual.kind !== 'class') return false;
    if (actual.cls !== this.core.array) {
      for (let part: ClassType | undefined = actual; part; part = part.outer) {
        if (part.args.length > 0) return false;
      }
      return true;
    }
    const [element] = actual.args;
    return element !== undefined && element.variance !== 'star' && this.isClassLiteralType(element.type);
  }

  private classReferenceOfValue(instance: Value, boxed: boolean): Value {
    if (instance instanceof KObject && instance.cls === this.core.array) {
      return classReference({ arrayOf: instance.arrayComponent ?? this.core.any });
    }
    return classReference(runtimeClassOf(instance), boxed);
  }

  private reifiedClass(frame: Frame, type: KType): Value {
    if (type.kind === 'class') return classReference(arrayComponentOf(this.core, type), true);
    if (type.kind === 'nothing') return classReference('java.lang.Void');
    if (type.kind === 'function') {
      const arity = type.params.length + Number(type.receiver !== undefined) + Number(type.isSuspend === true);
      return classReference(this.core.functionInterfaces[arity] ?? 'kotlin.jvm.functions.FunctionN');
    }
    return frame.runtime.throwError(
      frame,
      'java.lang.UnsupportedOperationException',
      '型のクラス参照は、この採点環境では使えません。'
    );
  }

  // Anonymous functions.

  protected compileAnonymousFunction(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'anonymousFunction' }>,
    expectedType: KType | undefined
  ): Compiled {
    const { decl } = expression;
    const expected = this.expectedFunctionType(expectedType);
    const { functionContext, functionScope, receiverType, params } = this.functionValueHeader(
      scope,
      context,
      expression,
      expected
    );
    const declared = decl.returnType ? this.resolveType(functionScope, decl.returnType) : undefined;
    const expectedReturn =
      expected && !hasOpenVariables(expected.returnType) ? resolved(expected.returnType) : undefined;
    const outerFlow = this.flow;
    this.flow = outerFlow.copy();
    if (decl.body)
      this.forgetAssignedIn(scope, decl.body.kind === 'block' ? decl.body.block.statements : decl.body.expression);
    const variables = params.map((param) => {
      const variable = this.newParameter(functionScope, functionContext, param.name, param.type, param.row);
      this.flow.assigned.add(variable);
      return variable;
    });
    let body: Eval;
    let returnType: KType;
    try {
      ({ body, returnType } = this.compileFunctionValueBody(
        functionScope,
        functionContext,
        decl,
        declared ?? (decl.body?.kind === 'block' ? this.unitType : expectedReturn),
        declared !== undefined || decl.body?.kind === 'block'
      ));
    } finally {
      this.flow = outerFlow;
    }
    const hasReceiver = receiverType !== undefined;
    const type: FunctionType = {
      kind: 'function',
      receiver: receiverType,
      params: params.map((param) => param.type),
      returnType,
      nullable: false,
    };
    const evaluate = lambdaValue({
      captureBuilder: this.captureBuilder(context, functionContext),
      info: functionContext.info,
      arity: params.length + (hasReceiver ? 1 : 0),
      hasReceiver,
      receiverIsUnboxed: hasReceiver && reprOf(this.core, receiverType) !== 'ref',
      paramReprs: variables.map((variable) => reprOf(this.core, variable.type)),
      nonNullParameters: [receiverType, ...variables.map((variable) => variable.type)]
        .filter((each) => each !== undefined)
        .map((each) => !mayBeNull(resolved(each))),
      resultEval: body,
      functionClass: this.core.function,
    });
    return { type, repr: 'ref', eval: evaluate };
  }

  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private functionValueHeader(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'anonymousFunction' }>,
    expected: FunctionType | undefined
  ): {
    functionContext: FunctionContext;
    functionScope: Scope;
    receiverType: KType | undefined;
    params: { name: string; type: KType; row: number }[];
  } {
    const { decl, label } = expression;
    const functionContext = new FunctionContext(
      context,
      false,
      decl.name || 'anonymous',
      context.info.isLibrary,
      undefined
    );
    Object.defineProperty(functionContext, 'returnTarget', { value: functionContext });
    const receiverLabel = label ?? (decl.name || undefined);
    functionContext.label = receiverLabel ?? expression.implicitReturnLabel;
    const functionScope = new Scope(scope, functionContext);
    const receiverType = decl.receiver ? this.resolveType(functionScope, decl.receiver) : undefined;
    if (receiverType)
      functionScope.receiver = new ReceiverSymbol(receiverType, functionContext, undefined, receiverLabel);
    let expectedParams = expected?.params;
    if (expected && receiverType && !expected.receiver) expectedParams = expected.params.slice(1);
    if (expected?.receiver && !receiverType) expectedParams = [expected.receiver, ...expected.params];
    if (expectedParams && expectedParams.length !== decl.params.length)
      this.error(decl.row, `この関数には引数が ${expectedParams.length} 個要ります。`);
    this.rejectDuplicateNames(decl.params);
    this.rejectMultipleVarargs(decl.params, decl.row);
    const params = decl.params.map((param, index) => {
      this.validateAnnotations(functionScope, param.modifiers, annotationSite(['VALUE_PARAMETER']));
      const written = param.type ? this.resolveType(functionScope, param.type) : undefined;
      const fromExpected = expectedParams?.[index];
      if (!written && !fromExpected) this.error(param.row, `引数 ${param.name} の型を書いてください。`);
      if (written && fromExpected && !isSubtype(fromExpected, written))
        this.error(param.row, typeMismatchMessage(written, fromExpected));
      const type = written ?? (fromExpected as KType);
      const isVararg = param.modifiers.keywords.has('vararg');
      if (isVararg) this.checkVarargElement(type, param.row);
      this.checkFunctionParameterModifiers(param, { type, isVararg }, false);
      if (param.defaultValue) this.error(param.row, '無名関数の引数には、デフォルト値を書けません。');
      return { name: param.name, type, row: param.row };
    });
    return { functionContext, functionScope, receiverType, params };
  }

  /** A function value's body, which returns its result as a reference, as function values do. */
  private compileFunctionValueBody(
    scope: Scope,
    context: FunctionContext,
    decl: FunctionDecl,
    returnType: KType | undefined,
    isDeclared: boolean
  ): { body: Eval; returnType: KType } {
    const body = decl.body;
    if (!body) return this.error(decl.row, '関数に本体を書いてください。');
    context.returnRepr = 'ref';
    if (body.kind === 'block') {
      const type = returnType ?? this.unitType;
      context.returnType = type;
      const compiled = this.compileStatementsValue(scope, context, body.block.statements, undefined, true, false);
      if (!isNonNullClass(type, this.core.unit) && !this.flow.isDead)
        this.error(body.block.endRow, '関数の最後に return を書いてください。');
      const evaluate = compiled.eval;
      return { body: (frame) => (evaluate(frame), UNIT), returnType: type };
    }
    if (isDeclared) context.returnType = returnType;
    const compiled = this.compileExpression(scope, context, body.expression, returnType);
    if (!isDeclared) this.rejectDirectReturn(context, body.expression.row);
    const type = returnType && isDeclared ? returnType : this.inferredResultType(compiled);
    const misfit = context.returnedTypes.find((returned) => !isSubtype(returned, type));
    if (misfit) this.error(body.expression.row, typeMismatchMessage(type, misfit));
    for (const settle of context.inferredReturns) settle('ref');
    context.returnType = type;
    return {
      body: convertRepr(this.expectType(compiled, type, body.expression.row), reprOf(this.core, type), 'ref'),
      returnType: type,
    };
  }

  // Local functions.

  /**
   * Declares a local function, which calls find from the scope it is declared in. Running the declaration captures
   * what the function reads, in a slot of the frame declaring it, which a call finds by following the frames that
   * created the caller's frame.
   */
  protected compileLocalFunction(scope: Scope, context: FunctionContext, decl: FunctionDecl): Exec {
    this.checkInlineLocalDeclaration(context, decl);
    const { annotations } = decl.modifiers;
    const symbol = new FunctionSymbol(decl.name);
    symbol.optInMarkers = this.optInMarkersOf(scope, annotations);
    return this.withOptIns(this.optInsOf(scope, annotations), () =>
      this.compileLocalFunctionOpted(scope, context, decl, symbol)
    );
  }

  // code-gauge-allow functionNcss -- the parts of the construct this function compiles follow one another, and splitting them would only rename them.
  private compileLocalFunctionOpted(
    scope: Scope,
    context: FunctionContext,
    decl: FunctionDecl,
    symbol: FunctionSymbol
  ): Exec {
    this.validateLocalFunctionDeclaration(scope, decl);
    symbol.deprecation = this.deprecationLevel(scope, decl.modifiers);
    symbol.isSuspend = decl.modifiers.keywords.has('suspend');
    symbol.row = decl.row;
    symbol.isLibrary = context.info.isLibrary;
    symbol.isInfix = decl.modifiers.keywords.has('infix');
    symbol.isOperator = decl.modifiers.keywords.has('operator');
    symbol.isTailrec = decl.modifiers.keywords.has('tailrec');
    const functionContext = new FunctionContext(context, false, decl.name, context.info.isLibrary, undefined);
    Object.defineProperty(functionContext, 'returnTarget', { value: functionContext });
    functionContext.label = decl.name;
    const functionScope = new Scope(scope, functionContext);
    symbol.typeParameters = this.declareTypeParameters(functionScope, decl.typeParameters);
    if (decl.receiver) {
      symbol.extensionReceiver = this.resolveType(functionScope, decl.receiver);
      functionScope.receiver = new ReceiverSymbol(symbol.extensionReceiver, functionContext, undefined, decl.name);
    }
    symbol.params = decl.params.map((param) => this.declareParameter(functionScope, param, symbol.isInline));
    if (!symbol.isLibrary) this.checkFunctionModifiers(decl, symbol, undefined);
    this.rejectDuplicateNames(decl.params);
    if (decl.returnType) symbol.returnType = this.resolveType(functionScope, decl.returnType);
    else if (decl.body?.kind !== 'expression') symbol.returnType = this.unitType;
    if (!decl.body) this.error(decl.row, `関数 ${decl.name} に本体を書いてください。`);
    if (symbol.isTailrec)
      functionContext.tailrec = {
        symbol,
        calls: tailCallsOf(decl.body, symbol.name, isNonNullClass(symbol.returnType, this.core.unit)),
        receiver: functionScope.receiver,
        dispatch: undefined,
      };
    this.registerLocalFunction(scope, symbol, decl.row);
    const envVariable = this.newVariable(
      scope,
      context,
      `\0localFunction:${decl.name}:${decl.row}`,
      this.anyNullableType,
      false,
      decl.row,
      false
    );
    symbol.localEnv = envVariable;
    const outerFlow = this.flow;
    this.flow = outerFlow.copy();
    this.forgetAssignedIn(scope, decl.body.kind === 'block' ? decl.body.block.statements : decl.body.expression);
    let run: Eval | undefined;
    let suspendRun: ((frame: Frame) => Suspension) | undefined;
    if (!symbol.returnType) this.inferringLocalFunctions.add(symbol);
    try {
      if (symbol.isSuspend) suspendRun = this.compileLocalSuspendBody(functionScope, functionContext, decl, symbol);
      else run = this.compileLocalFunctionBody(functionScope, functionContext, decl, symbol);
      this.validateOperatorResult(decl, symbol);
      // A local function has no slots besides its arguments that a call passes.
      if (run && functionContext.tailrec) run = restartingOnTailCalls(run, symbol.params.length);
    } finally {
      this.inferringLocalFunctions.delete(symbol);
      this.flow = outerFlow;
    }
    const build = this.captureBuilder(context, functionContext);
    symbol.defaultsInfo = functionContext.info;
    bindLocalFunction(
      symbol,
      { declaringInfo: context.info, info: functionContext.info, envVariable },
      run,
      suspendRun
    );
    return storeLocalEnv(envVariable.slot, build);
  }

  private validateLocalFunctionDeclaration(scope: Scope, decl: FunctionDecl): void {
    const { modifiers, row } = decl;
    const { annotations, keywords } = modifiers;
    if (keywords.has('expect') || keywords.has('actual'))
      this.error(row, 'expect・actual 修飾子はローカル関数には書けません。');
    this.checkJvmStaticPlacement(scope, annotations, undefined);
    this.validateAnnotations(scope, modifiers, functionAnnotationSite(decl));
    this.publishedApi(scope, modifiers, 'local');
    this.rejectLocalModifiers(keywords, row, 'ローカル関数');
    if (keywords.has('inline')) this.error(row, 'ローカル関数には inline 修飾子を付けられません。');
  }

  private registerLocalFunction(scope: Scope, symbol: FunctionSymbol, row: number): void {
    const existing = scope.functions.get(symbol.name) ?? [];
    this.checkDuplicateFunction(existing, symbol, row);
    scope.functions.set(symbol.name, [...existing, symbol]);
  }

  private compileLocalFunctionBody(
    scope: Scope,
    context: FunctionContext,
    decl: FunctionDecl,
    symbol: FunctionSymbol
  ): Eval {
    const variables = symbol.params.map((param, index) => {
      const variable = this.newParameter(
        scope,
        context,
        param.name,
        this.parameterValueType(param),
        decl.params[index].row,
        param.inlineMode
      );
      this.flow.assigned.add(variable);
      return variable;
    });
    const defaults = this.compileParameterDefaults(decl.params, symbol.params, variables, scope, context);
    const body = decl.body as NonNullable<FunctionDecl['body']>;
    let evaluate: Eval;
    if (body.kind === 'expression') {
      evaluate = this.compileExpressionBody(symbol, body.expression, scope, context);
    } else {
      const returnType = symbol.returnType as KType;
      context.returnType = returnType;
      context.returnRepr = returnRepr(symbol);
      const compiled = this.compileStatementsValue(scope, context, body.block.statements, undefined, true, false);
      if (!isNonNullClass(returnType, this.core.unit) && !this.flow.isDead)
        this.error(body.block.endRow, `関数 ${symbol.name} の最後に return を書いてください。`);
      const statements = compiled.eval;
      evaluate = (frame) => (statements(frame), UNIT);
    }
    if (!defaults.some((each) => each !== undefined)) return evaluate;
    return (frame) => {
      for (const [index, fill] of defaults.entries()) {
        if (fill && frame.locals[index] === MISSING) frame.locals[index] = fill(frame);
      }
      return evaluate(frame);
    };
  }

  protected compileLocalClass(scope: Scope, context: FunctionContext, decl: ClassDecl): Exec {
    this.checkInlineLocalDeclaration(context, decl);
    if (decl.classKind === 'object') this.error(decl.row, '関数の中には、名前のある object を宣言できません。');
    if (decl.classKind === 'enum') this.error(decl.row, '関数の中には、enum class を宣言できません。');
    if (decl.classKind === 'interface') this.error(decl.row, '関数の中には、インターフェースを宣言できません。');
    const misplaced = [...decl.modifiers.keywords].find((keyword) => LOCAL_CLASS_FORBIDDEN_MODIFIERS.has(keyword));
    if (misplaced) this.error(decl.row, `ローカルクラスには ${misplaced} 修飾子を付けられません。`);
    if (scope.classes.has(decl.name)) this.error(decl.row, `クラス ${decl.name} が2回宣言されています。`);
    return this.compileClassHere(scope, context, decl, false).store;
  }

  private checkInlineLocalDeclaration(context: FunctionContext, decl: FunctionDecl | ClassDecl): void {
    for (
      let current: FunctionContext | undefined = context;
      current && !current.isClassCapture;
      current = current.parent
    ) {
      if (current.inlineDeclaration) {
        const kind = decl.kind === 'function' ? 'ローカル関数' : 'ローカルクラス';
        this.error(decl.row, `inline 関数の中には、${kind}を宣言できません。`);
      }
    }
  }

  /** `object : Base(), I { ... }`, which declares an anonymous class and creates its one instance. */
  protected compileObjectExpression(
    scope: Scope,
    context: FunctionContext,
    expression: Extract<Expression, { kind: 'object' }>
  ): Compiled {
    const { entry, store } = this.compileClassHere(scope, context, expression.decl, true);
    const ctor = entry.constructorSymbol as FunctionSymbol;
    const { row } = expression;
    return {
      type: entry.symbol.type,
      repr: 'ref',
      eval: (frame) => {
        store(frame);
        return (ctor.invoke as NonNullable<FunctionSymbol['invoke']>)(frame, undefined, [], row);
      },
      isCreation: true,
    };
  }

  /**
   * Declares and compiles a class where a function body or an object expression declares it. Running `store` captures
   * what the class's members read, in a slot of the frame running the declaration, from which instances take it.
   */
  private compileClassHere(
    scope: Scope,
    context: FunctionContext,
    decl: ClassDecl,
    isAnonymous: boolean
  ): { entry: ClassEntry; store: Exec } {
    const captureContext = new FunctionContext(context, false, decl.name, context.info.isLibrary, undefined);
    captureContext.isClassCapture = true;
    const envVariable = this.newVariable(
      scope,
      context,
      `\0localClass:${decl.name}:${decl.row}`,
      this.anyNullableType,
      false,
      decl.row,
      false
    );
    const local = { context: captureContext, declaringInfo: context.info, envVariable, optIns: this.currentOptIns };
    const entries = this.declareClassInScope(decl, scope, isAnonymous, (declared) => {
      for (const each of declared) {
        if (each !== declared[0] && !each.symbol.isInner)
          this.error(each.decl.row, 'ローカルクラスの中には、inner でないクラスを宣言できません。');
        this.localClasses.set(each.symbol, local);
        each.symbol.localEnv = envVariable;
      }
    });
    this.compileClassesInScope(entries);
    const build = this.captureBuilder(context, captureContext);
    return { entry: entries[0], store: storeLocalEnv(envVariable.slot, build) };
  }

  protected abstract compileLocalSuspendBody(
    scope: Scope,
    context: FunctionContext,
    decl: FunctionDecl,
    symbol: FunctionSymbol
  ): (frame: Frame) => Suspension;

  /** Rejects the modifiers that a declaration in a function body cannot have. */
  protected rejectLocalModifiers(keywords: ReadonlySet<string>, row: number, what: string): void {
    const misplaced = [...keywords].find((keyword) => LOCAL_FORBIDDEN_MODIFIERS.has(keyword));
    if (misplaced) this.error(row, `${what}には ${misplaced} 修飾子を付けられません。`);
  }
}

/** The modifiers kotlinc rejects on a class declared in a function body. */
const LOCAL_CLASS_FORBIDDEN_MODIFIERS = new Set([
  'private',
  'protected',
  'internal',
  'public',
  'inner',
  'sealed',
  'companion',
  'annotation',
  'value',
  'const',
  'lateinit',
  'override',
]);

/** The modifiers kotlinc rejects on a function or class declared in a function body. */
const LOCAL_FORBIDDEN_MODIFIERS = new Set([
  'private',
  'protected',
  'internal',
  'public',
  'open',
  'abstract',
  'override',
  'final',
  'const',
  'lateinit',
  'inner',
  'companion',
]);

/**
 * Runs the declaration of a local function or class: it stores what it makes before building what the code captures,
 * so that the code, which captures it to call itself, sees it.
 */
function storeLocalEnv(slot: number, build: (frame: Frame) => unknown[]): Exec {
  return (frame) => {
    const env = new LocalEnv(frame);
    frame.locals[slot] = env as unknown as Value;
    env.captured = build(frame);
  };
}

/** A local function's calls, which run its body with what its declaration captured in the frame that ran it. */
function bindLocalFunction(
  symbol: FunctionSymbol,
  {
    declaringInfo,
    info,
    envVariable,
  }: { declaringInfo: Frame['info']; info: Frame['info']; envVariable: VariableSymbol },
  run: Eval | undefined,
  suspendRun: ((frame: Frame) => Suspension) | undefined
): void {
  const declared = (caller: Frame): { declaring: Frame; env: unknown[] } => {
    const { captured, declaring } = localEnvOf(caller, envVariable, declaringInfo, envVariable.slot);
    return { declaring, env: captured };
  };
  if (suspendRun) {
    symbol.invokeSuspend = (caller, receiver, args, callRow) => {
      const { declaring, env } = declared(caller);
      return caller.runtime.callSuspend(info, caller, env, receiver, args, callRow, suspendRun, declaring);
    };
    return;
  }
  const body = run as Eval;
  symbol.invoke = (caller, receiver, args, callRow) => {
    const { declaring, env } = declared(caller);
    return caller.runtime.call(info, caller, env, receiver, args, callRow, body, declaring);
  };
}

/** The candidates that are not overridden by another one, as a class's override hides what it overrides. */
function uniqueRoots(candidates: Candidate[]): Candidate[] {
  const seen = new Set<unknown>();
  return candidates.filter(({ symbol }) => {
    if (seen.has(symbol.root)) return false;
    seen.add(symbol.root);
    return true;
  });
}

function parameterName(index: number): string {
  return `${REFERENCE_PARAMETER}${index}`;
}

/** The lambda a reference stands for, which calls or reads its target with the lambda's parameters. */
// code-gauge-allow functionParameterCount -- The receiver, argument and return types, and call body are independently needed to construct the adapter.
function referenceLambda(
  target: ReferenceTarget,
  name: string | undefined,
  arity: number,
  row: number,
  propertyAccess?: Expression,
  spread?: ReferenceSpread,
  referenceCall?: ReferenceCall
): LambdaExpression {
  const names = Array.from({ length: arity }, (_, index) => parameterName(index));
  const argument = (parameter: string): Expression => ({ kind: 'name', row, name: parameter });
  const values = target.kind === 'unbound' ? names.slice(1) : names;
  const body: Expression = propertyAccess ?? {
    kind: 'call',
    row,
    callee: referenceAccess(target, name, row),
    referenceCall: referenceCall ?? (spread ? { typed: false, forwardsVarargArray: true } : undefined),
    typeArgs: [],
    args: values.map((value, index) => ({
      row,
      name: spread && index > spread.index ? spread.names[index] : undefined,
      value: argument(value),
      isSpread: index === spread?.index,
    })),
    trailingLambda: undefined,
  };
  return syntheticLambda(names, [{ kind: 'expressionStatement', row, expression: body }], row);
}

function referenceSpread(symbol: FunctionSymbol): ReferenceSpread | undefined {
  const index = symbol.params.findIndex((param) => param.isVararg);
  return index === -1 ? undefined : { index, names: symbol.params.map((param) => param.name) };
}

function referenceAccess(target: ReferenceTarget, name: string | undefined, row: number): Expression {
  if (target.kind === 'free' && target.staticName) return { kind: 'name', name: target.staticName, row };
  const receiver = target.kind === 'unbound' ? parameterName(0) : target.kind === 'bound' ? BOUND_RECEIVER : undefined;
  return receiver && name !== undefined
    ? { kind: 'member', row, receiver: { kind: 'name', row, name: receiver }, name, isSafe: false }
    : { kind: 'name', row, name: receiver ?? (name as string) };
}

/** The lambda that assigns a mutable property's reference, as `set` of a `KMutableProperty` does. */
function referenceSetterLambda(target: ReferenceTarget, place: Expression, row: number): LambdaExpression {
  const arity = target.kind === 'unbound' ? 2 : 1;
  const names = Array.from({ length: arity }, (_, index) => parameterName(index));
  return syntheticLambda(
    names,
    [
      {
        kind: 'assignment',
        row,
        operator: '=',
        target: place,
        value: { kind: 'name', row, name: names.at(-1) as string },
        isReferenceSetter: true,
      },
    ],
    row
  );
}

function syntheticLambda(names: string[], statements: Statement[], row: number): LambdaExpression {
  return {
    kind: 'lambda',
    row,
    label: undefined,
    params: names.map((name) => ({ row, name, type: undefined })),
    statements,
  };
}
