// code-gauge-allow-file fileNcss -- Annotation argument and target checks share resolved symbols and declaration scopes.
import type { AnnotationSite } from './annotationSites';
import type { Annotation, Argument, Expression, Modifiers } from './ast';
import { BodyCompiler } from './bodyCompiler';
import { mapArguments } from './callCompiler';
import {
  type Compiled,
  type Eval,
  Flow,
  FunctionContext,
  ReceiverSymbol,
  Scope,
  typeMismatchMessage,
} from './compilerBase';
import type { ClassBinding } from './compilerCore';
import { isKnownLibraryAnnotation, knownLibraryDeclaration } from './libraryApi';
import { ClassSymbol, type DeprecationLevel, type ParameterSymbol, type PropertySymbol } from './symbols';
import { isSubtype } from './typeRelations';
import { classType, type KType, resolved } from './types';

/** The targets an annotation class without `@Target` applies to, as Kotlin defines them. */
const DEFAULT_TARGETS = new Set([
  'CLASS',
  'PROPERTY',
  'FIELD',
  'LOCAL_VARIABLE',
  'VALUE_PARAMETER',
  'CONSTRUCTOR',
  'FUNCTION',
  'PROPERTY_GETTER',
  'PROPERTY_SETTER',
]);

/** The target each use-site target selects. */
const USE_SITE_TARGETS: Record<string, string> = {
  file: 'FILE',
  property: 'PROPERTY',
  field: 'FIELD',
  get: 'PROPERTY_GETTER',
  set: 'PROPERTY_SETTER',
  receiver: 'VALUE_PARAMETER',
  param: 'VALUE_PARAMETER',
  setparam: 'VALUE_PARAMETER',
  delegate: 'FIELD',
};

const UNAVAILABLE_BUILTIN_ANNOTATIONS = new Set([
  'kotlin.DeprecatedSinceKotlin',
  'kotlin.DslMarker',
  'kotlin.SinceKotlin',
  'kotlin.SubclassOptInRequired',
  'kotlin.jvm.JvmField',
  'kotlin.jvm.JvmName',
  'kotlin.jvm.JvmOverloads',
  'kotlin.jvm.JvmRecord',
]);

/**
 * Checks annotations as kotlinc does: each names an annotation class, which accepts the arguments and the element it
 * is written on, and appears once unless it is `@Repeatable`.
 */
export abstract class AnnotationCompiler extends BodyCompiler {
  private readonly libraryMarkerClasses = new Map<string, ClassSymbol>();
  private readonly targetsByOrigin = new WeakMap<NonNullable<ClassSymbol['annotationOrigin']>, ReadonlySet<string>>();

  protected checkAnnotations(
    scope: Scope,
    annotations: Annotation[],
    site: AnnotationSite,
    seen = new Set<string>()
  ): void {
    const argumentScope = this.annotationArgumentScope(scope, site);
    for (const annotation of annotations) {
      const { cls, contract } = this.annotationClass(scope, annotation);
      const origin = contract?.annotationOrigin ?? cls.annotationOrigin;
      this.checkKotlinAnnotationSupport(cls, annotation, site);
      if (annotation.useSiteTarget && site.unavailableUseSites?.has(annotation.useSiteTarget))
        this.unavailable(annotation.row, `このプロパティへの @${annotation.useSiteTarget}: `);
      if (annotation.useSiteTarget && !site.useSites.has(annotation.useSiteTarget))
        this.error(annotation.row, `@${annotation.useSiteTarget}: は、ここでは使えません。`);
      const targets = this.annotationTargets(origin);
      this.checkAnnotationTarget(targets, annotation, site);
      const elements = this.annotationElements(targets, annotation.useSiteTarget, site);
      this.checkOptInMarkerTarget(cls, annotation, site, elements);
      this.checkAnnotationArguments(argumentScope, cls, annotation.args ?? [], annotation.row);
      if (!this.file.isLibrary && cls.qualifiedName === 'kotlin.Suppress')
        for (const { value } of annotation.args ?? []) this.checkSuppression(argumentScope, value);
      this.checkRepeatedAnnotation(cls, annotation, elements, seen, origin);
    }
    if (site.targets.includes('ANNOTATION_CLASS')) this.checkAnnotationDeclaration(scope, annotations);
  }

  private annotationArgumentScope(scope: Scope, site: AnnotationSite): Scope {
    const receivers = this.receiversOf(scope);
    const missing: ClassSymbol[] = [];
    for (
      let each = this.annotationReceiverClass(scope, site);
      each && !each.isObject;
      each = each.isInner ? each.outer : undefined
    ) {
      if (!receivers.some((receiver) => receiver.cls === each)) missing.push(each);
    }
    if (missing.length === 0) return scope;
    const context = new FunctionContext(undefined, false, '<annotation receivers>', this.file.isLibrary, undefined);
    for (const receiver of missing.toReversed()) {
      scope = new Scope(scope, context);
      scope.receiver = new ReceiverSymbol(this.thisTypeOf(receiver), context, receiver, receiver.name);
    }
    return scope;
  }

  private annotationReceiverClass(scope: Scope, site: AnnotationSite): ClassSymbol | undefined {
    let current: Scope | undefined = scope;
    let isHeader = site.targets.includes('CLASS') || site.targets.includes('CONSTRUCTOR');
    while (current && !current.staticClass) {
      isHeader ||= current.isConstructorHeader;
      current = current.parent;
    }
    const cls = current?.staticClass;
    const isClassType =
      current === scope && site.targets.some((target) => target === 'TYPE' || target === 'TYPE_PARAMETER');
    if (isHeader || isClassType) return cls?.isInner ? cls.outer : undefined;
    return cls;
  }

  private checkAnnotationDeclaration(scope: Scope, annotations: Annotation[]): void {
    const marker = this.builtinAnnotation(scope, annotations, 'kotlin.RequiresOptIn');
    const target = this.builtinAnnotation(scope, annotations, 'kotlin.annotation.Target');
    const targets = target ? this.annotationTargetNames(scope, target) : [];
    const targetsExpression = targets.includes('EXPRESSION');
    if (!marker && !targetsExpression) return;
    const retention = this.builtinAnnotation(scope, annotations, 'kotlin.annotation.Retention');
    const value = retention?.args?.[0]?.value;
    const retentionEnum = this.findQualifiedClass(['kotlin', 'annotation', 'AnnotationRetention']);
    const isSource = value !== undefined && this.enumEntryNames(scope, retentionEnum, value).includes('SOURCE');
    if (marker && retention && isSource)
      this.error(retention.row, 'オプトインを要求するアノテーションには SOURCE 保持を使えません。');
    if (!target) return;
    const forbidden = marker ? targets.filter((name) => FORBIDDEN_OPT_IN_DECLARATION_TARGETS.has(name)) : [];
    if (forbidden.length > 0)
      this.error(target.row, `オプトインを要求するアノテーションには ${forbidden.join('、')} を対象に指定できません。`);
    if (targetsExpression && !isSource)
      this.error(target.row, '式を対象にするアノテーションには SOURCE 保持を指定してください。');
  }

  private checkRepeatedAnnotation(
    cls: ClassSymbol,
    annotation: Annotation,
    elements: string[],
    seen: Set<string>,
    origin: ClassSymbol['annotationOrigin']
  ): void {
    for (const element of elements) {
      const key = `${cls.qualifiedName}:${element}`;
      if (seen.has(key) && !this.isRepeatable(origin))
        this.error(annotation.row, `@${annotation.name} は、同じ場所に2回書けません。`);
      seen.add(key);
    }
  }

  private checkKotlinAnnotationSupport(cls: ClassSymbol, annotation: Annotation, site: AnnotationSite): void {
    if (this.file.isLibrary) return;
    if (!cls.isLibrary) return;
    if (cls.qualifiedName === 'kotlin.jvm.Synchronized' && site.synchronizedRestriction)
      this.error(annotation.row, `@Synchronized は ${site.synchronizedRestriction} には付けられません。`);
    if (UNAVAILABLE_BUILTIN_ANNOTATIONS.has(cls.qualifiedName)) this.unavailable(annotation.row, `@${cls.name} `);
    if (
      site.mutableProperty === false &&
      (cls.qualifiedName === 'kotlin.jvm.Volatile' || cls.qualifiedName === 'kotlin.concurrent.Volatile')
    )
      this.error(annotation.row, '@Volatile は var で宣言したプロパティにだけ付けられます。');
    if (cls.qualifiedName === 'kotlin.Deprecated') {
      const accessor =
        annotation.useSiteTarget === 'get' ||
        annotation.useSiteTarget === 'set' ||
        site.targets.includes('PROPERTY_GETTER') ||
        site.targets.includes('PROPERTY_SETTER');
      if (accessor) this.unavailable(annotation.row, 'get・set への @Deprecated');
    }
  }

  private checkSuppression(scope: Scope, value: Expression): void {
    if (value.kind === 'parenthesized') return this.checkSuppression(scope, value.expression);
    const elements = this.constantArrayArguments(scope, value, classType(this.core.array, [this.stringType]));
    if (elements) {
      for (const element of elements) this.checkSuppression(scope, element.value);
      return;
    }
    const compiled = this.compileAnnotationExpression(scope, value);
    const dependencies = new Set<PropertySymbol>();
    if (!this.isConstantExpression(scope, value, compiled, dependencies))
      this.unavailable(value.row, '@Suppress の引数');
    this.constantChecks.push({ kind: 'suppression', row: value.row, evaluate: compiled.eval, dependencies });
  }

  private checkOptInMarkerTarget(
    cls: ClassSymbol,
    annotation: Annotation,
    site: AnnotationSite,
    elements: string[]
  ): void {
    if (this.file.isLibrary) return;
    const label = forbiddenOptInMarkerTarget(site, elements, annotation.useSiteTarget);
    if (label && this.isOptInMarker(cls, true))
      this.error(annotation.row, `オプトインを要求するアノテーションは ${label} には付けられません。`);
  }

  private annotationClass(scope: Scope, annotation: Annotation): ClassBinding {
    const { path, name, row } = annotation;
    const binding = this.findScopedClassBinding(scope, path);
    if (binding) {
      const { cls, contract, alias } = binding;
      if (alias) this.checkTypeAliasUse(alias, row);
      this.checkNestedAccessible(scope, cls, row, contract, true);
      if (!cls.isAnnotation) this.error(row, `${path.join('.')} はアノテーションクラスではありません。`);
      if (alias?.typeParameters.length || annotation.writtenType.parts.some((part) => part.args.length))
        this.resolveType(scope, annotation.writtenType);
      return binding;
    }
    const libraryName =
      path.length > 1
        ? path.join('.')
        : (this.importedAnnotationName(name) ?? knownLibraryDeclaration(name, this.visiblePackageLevels()));
    if (libraryName && isKnownLibraryAnnotation(libraryName)) return this.unavailable(row, `@${libraryName}`);
    return this.error(row, `${path.join('.')} 型が見つかりません。`);
  }

  private checkAnnotationTarget(allowed: ReadonlySet<string>, annotation: Annotation, site: AnnotationSite): void {
    if (!annotationTargetAllows(allowed, site, annotation.useSiteTarget))
      this.error(annotation.row, `@${annotation.name} は、ここには付けられません。`);
  }

  private annotationElements(
    allowed: ReadonlySet<string>,
    useSiteTarget: Annotation['useSiteTarget'],
    site: AnnotationSite
  ): string[] {
    const written = useSiteTarget ?? site.defaultUseSite;
    if (written !== undefined) return [written];
    const accepts = (siteName: string): boolean =>
      site.useSites.has(siteName) &&
      site.targets.includes(USE_SITE_TARGETS[siteName]) &&
      allowed.has(USE_SITE_TARGETS[siteName]);
    const elements: string[] = [];
    if (accepts('param')) elements.push('param');
    if (accepts('property')) elements.push('property');
    else if (accepts('field')) elements.push('field');
    return elements.length > 0 ? elements : [''];
  }

  /** The targets of an annotation class: those its `@Target` names, or Kotlin's defaults. */
  private annotationTargets(origin: ClassSymbol['annotationOrigin']): ReadonlySet<string> {
    if (!origin) return DEFAULT_TARGETS;
    const known = this.targetsByOrigin.get(origin);
    if (known) return known;
    const targets =
      this.withAnnotationOrigin(origin, (scope, annotations) => {
        const target = this.builtinAnnotation(scope, annotations, 'kotlin.annotation.Target');
        if (!target) return DEFAULT_TARGETS;
        return new Set(this.annotationTargetNames(scope, target));
      }) ?? DEFAULT_TARGETS;
    this.targetsByOrigin.set(origin, targets);
    return targets;
  }

  private annotationTargetNames(scope: Scope, target: Annotation): string[] {
    const enumClass = this.findQualifiedClass(['kotlin', 'annotation', 'AnnotationTarget']);
    return (target.args ?? []).flatMap(({ value }) => this.enumEntryNames(scope, enumClass, value));
  }

  private isRepeatable(origin: ClassSymbol['annotationOrigin']): boolean {
    return (
      this.withAnnotationOrigin(
        origin,
        (scope, annotations) => this.builtinAnnotation(scope, annotations, 'kotlin.annotation.Repeatable') !== undefined
      ) ?? false
    );
  }

  private checkAnnotationArguments(scope: Scope, cls: ClassSymbol, args: Argument[], row: number): void {
    const params = cls.constructors[0]?.params ?? [];
    const given = this.bindAnnotationArguments(cls, params, args);
    const isOptIn = cls.isLibrary && cls === this.findQualifiedClass(['kotlin', 'OptIn']);
    for (const param of params) {
      const values = given.get(param) ?? [];
      if (values.length === 0 && !param.hasDefault && !param.isVararg)
        this.error(row, `@${cls.name} に引数 ${param.name} を書いてください。`);
      for (const { name, isSpread, value, row: argumentRow } of values) {
        const arrayArgument = param.isVararg && (isSpread || name !== undefined);
        this.checkAnnotationValue(
          scope,
          value,
          arrayArgument ? this.varargType(param.type) : param.type,
          argumentRow,
          isOptIn && param.name === 'markerClass'
        );
      }
    }
  }

  // code-gauge-allow functionCognitiveComplexity -- Positional, named, and variadic bindings share the occupied-parameter map.
  private bindAnnotationArguments(
    cls: ClassSymbol,
    params: ParameterSymbol[],
    args: Argument[]
  ): Map<ParameterSymbol, Argument[]> {
    const given = new Map<ParameterSymbol, Argument[]>();
    let position = 0;
    for (const argument of args) {
      const { name, row } = argument;
      const target = name === undefined ? position : params.findIndex((param) => param.name === name);
      const param = params[target];
      if (!param)
        this.error(
          row,
          name === undefined
            ? `@${cls.name} の引数が多すぎるか、順番が違います。`
            : `@${cls.name} に引数 ${name} はありません。`
        );
      if (argument.isSpread && !param.isVararg)
        this.error(row, `@${cls.name} の引数 ${param.name} に * は使えません。`);
      const previous = given.get(param) ?? [];
      if (previous.length > 0 && (!param.isVararg || name !== undefined || previous[0].name !== undefined))
        this.error(row, `@${cls.name} の引数 ${param.name} は、2回以上指定できません。`);
      given.set(param, [...previous, argument]);
      if (target !== position) position = -1;
      else if (name !== undefined || !param.isVararg) position++;
    }
    return given;
  }

  protected optInMarkersOf(scope: Scope, annotations: Annotation[]): ClassSymbol[] {
    if (this.file.isLibrary) return [];
    return annotations.flatMap((annotation) => {
      const cls = this.resolvedAnnotationClass(scope, annotation);
      return this.isOptInMarker(cls) ? [cls] : [];
    });
  }

  protected optInsOf(scope: Scope, annotations: Annotation[]): ClassSymbol[] {
    if (this.file.isLibrary) return [];
    const optIn = this.builtinAnnotation(scope, annotations, 'kotlin.OptIn');
    return [...this.optInMarkersOf(scope, annotations), ...(optIn ? this.optInArguments(scope, optIn) : [])];
  }

  private isOptInMarker(cls: ClassSymbol | undefined, includeWarning = false): cls is ClassSymbol {
    if (!cls?.isAnnotation) return false;
    return (
      this.withAnnotationOrigin(
        this.commonContractOf(cls)?.annotationOrigin ?? cls.annotationOrigin,
        (scope, annotations) => {
          const requires = this.builtinAnnotation(scope, annotations, 'kotlin.RequiresOptIn');
          if (!requires || includeWarning) return requires !== undefined;
          const level = requires.args?.find(({ name }) => name === 'level') ?? requires.args?.[1];
          const enumClass = this.findQualifiedClass(['kotlin', 'RequiresOptIn', 'Level']);
          return !level || this.enumEntryNames(scope, enumClass, level.value)[0] !== 'WARNING';
        }
      ) ?? false
    );
  }

  /** The classes `@OptIn(A::class, B::class)` names, as `X::class` values or arrays of them. */
  private optInArguments(scope: Scope, annotation: Annotation): ClassSymbol[] {
    return (annotation.args ?? []).flatMap(({ value }) => this.optInMarkersInValue(scope, value));
  }

  private optInMarkersInValue(scope: Scope, value: Expression): ClassSymbol[] {
    if (value.kind === 'parenthesized') return this.optInMarkersInValue(scope, value.expression);
    const elements = this.constantArrayArguments(scope, value);
    if (elements) return elements.flatMap((element) => this.optInMarkersInValue(scope, element.value));
    const receiver = value.kind === 'reference' && value.name === 'class' ? value.receiver : undefined;
    const path = receiver?.kind === 'expression' ? qualifiedPath(receiver.expression) : undefined;
    const marker = path && this.findScopedClass(scope, path);
    return marker ? [marker] : [];
  }

  /** Checks one value of an annotation's argument, which must be a constant of the parameter's type. */
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  protected checkAnnotationValue(
    scope: Scope,
    value: Expression,
    type: KType,
    row: number,
    allowsLibraryMarker = false
  ): void {
    if (value.kind === 'parenthesized')
      return this.checkAnnotationValue(scope, value.expression, type, row, allowsLibraryMarker);
    const expected = resolved(type);
    const arrayArguments =
      value.kind === 'collectionLiteral' || allowsLibraryMarker
        ? this.constantArrayArguments(scope, value, expected)
        : undefined;
    if (
      arrayArguments &&
      this.checkExpectedAnnotationArray(scope, value, expected, arrayArguments, allowsLibraryMarker)
    ) {
      return;
    }
    const marker = value.kind === 'reference' && value.name === 'class' && this.libraryMarkerClass(scope, value);
    if (marker) {
      const kClass = this.findQualifiedClass(['kotlin', 'reflect', 'KClass']);
      if (kClass) {
        const markerType = classType(kClass, [marker.type]);
        if (!isSubtype(markerType, expected)) this.error(row, typeMismatchMessage(expected, markerType));
      }
      if (allowsLibraryMarker) return;
      this.unavailable(row, '標準ライブラリのアノテーションクラスへの参照');
    }
    const compiled = this.compileAnnotationExpression(scope, value, expected);
    // An integer literal fits only the integer types it can be, as an argument of a call does.
    if (!this.acceptsArgument(compiled, expected)) this.error(row, typeMismatchMessage(expected, compiled.type));
    if (value.kind === 'call') {
      const called = compiled.calledFunction;
      if (called?.isConstructor && called.owner?.isAnnotation) {
        this.checkAnnotationArguments(scope, called.owner, value.args, value.row);
        return;
      }
      if (this.checkAnnotationArrayCall(scope, value, compiled)) return;
    }
    if (!this.isConstantExpression(scope, value, compiled) && !isAnnotationConstant(compiled, value))
      this.error(row, 'アノテーションの引数には、定数を書いてください。');
  }

  private checkExpectedAnnotationArray(
    scope: Scope,
    value: Expression,
    expected: KType,
    args: Argument[],
    allowsLibraryMarker: boolean
  ): boolean {
    const explicitElement = value.kind === 'call' && value.typeArgs[0];
    const type = explicitElement ? classType(this.core.array, [this.resolveType(scope, explicitElement)]) : expected;
    if (!isSubtype(type, expected)) this.error(value.row, typeMismatchMessage(expected, type));
    const element = this.arrayElementType(type);
    if (!element) {
      if (value.kind !== 'collectionLiteral') return false;
      this.error(value.row, typeMismatchMessage(expected, this.anyType));
    }
    const spreadType = value.kind === 'call' ? this.varargType(element) : type;
    for (const { value: argument, isSpread, name, row } of args) {
      this.checkAnnotationValue(
        scope,
        argument,
        isSpread || name !== undefined ? spreadType : element,
        row,
        allowsLibraryMarker
      );
    }
    return true;
  }

  private constantArrayArguments(scope: Scope, value: Expression, expected?: KType): Argument[] | undefined {
    if (value.kind === 'collectionLiteral')
      return value.elements.map((element) => ({ value: element, row: element.row, name: undefined, isSpread: false }));
    if (value.kind !== 'call' || value.trailingLambda || value.typeArgs.length > 1) return undefined;
    const path = qualifiedPath(value.callee);
    const name = path?.at(-1);
    if (!path || name === undefined) return undefined;
    const functions =
      path.length > 1
        ? this.packages.get(path.slice(0, -1).join('.'))?.functions.get(name)
        : !this.findVariable(scope, name) && this.localFunctionLevels(scope, name).length === 0
          ? this.topLevelFunctions(name)[0]
          : undefined;
    if (
      !functions?.length ||
      !functions.every(
        (symbol) =>
          symbol.isLibrary &&
          symbol.packageName === 'kotlin' &&
          (symbol.name === 'arrayOf' || symbol.name === 'emptyArray')
      )
    )
      return undefined;
    if (path.length === 1) {
      const receivers = [
        ...this.receiversOf(scope).map((receiver) => receiver.type),
        ...this.implicitSingletons(scope).map((cls) => cls.type),
      ];
      if (
        receivers.some(
          (type) =>
            this.membersOf(type, name, 'function').length > 0 || this.membersOf(type, name, 'property').length > 0
        )
      ) {
        const called = this.compileAnnotationExpression(scope, value, expected, true).calledFunction;
        if (!called || !functions.includes(called)) return undefined;
      }
    }
    if (!mapArguments(functions[0].params, value.args, false))
      this.error(value.row, `${name} の引数の渡し方が正しくありません。`);
    return value.args;
  }

  private checkAnnotationArrayCall(
    scope: Scope,
    call: Extract<Expression, { kind: 'call' }>,
    compiled: Compiled
  ): boolean {
    const factory = compiled.calledFunction;
    if (!factory?.isLibrary || factory.packageName !== 'kotlin' || !isArrayFactoryName(factory.name)) return false;
    const array = resolved(compiled.type);
    const element = this.arrayElementType(array);
    if (!element) return false;
    for (const { isSpread, name, value, row } of call.args)
      this.checkAnnotationValue(scope, value, isSpread || name !== undefined ? array : element, row);
    return true;
  }

  protected readonly constantChecks: {
    kind: 'divisor' | 'suppression' | 'stringIndex';
    row: number;
    evaluate: Eval;
    dependencies: Set<PropertySymbol>;
  }[] = [];

  protected isConstantExpression(
    scope: Scope,
    expression: Expression,
    compiled?: Compiled,
    dependencies?: Set<PropertySymbol>
  ): boolean {
    const check = (part: Expression): boolean => this.isConstantExpression(scope, part, undefined, dependencies);
    const resolvedValue = (): Compiled => compiled ?? this.compileAnnotationExpression(scope, expression);
    switch (expression.kind) {
      case 'integer':
      case 'real':
      case 'char':
      case 'boolean': {
        return true;
      }
      case 'string': {
        return expression.parts.every((part) => {
          if (typeof part === 'string') return true;
          while (part.kind === 'parenthesized') part = part.expression;
          return part.kind === 'null' || check(part);
        });
      }
      case 'parenthesized': {
        return this.isConstantExpression(scope, expression.expression, compiled, dependencies);
      }
      case 'prefix': {
        return (
          ['-', '+', '!'].includes(expression.operator) &&
          check(expression.operand) &&
          this.isConstantOperator(scope, expression.operand, resolvedValue())
        );
      }
      case 'binary': {
        if (['?:', '..', '..<', '===', '!=='].includes(expression.operator) || !check(expression.left)) return false;
        const operation = resolvedValue();
        return (
          this.isConstantOperator(scope, expression.left, operation) &&
          (expression.operator === '/' || expression.operator === '%'
            ? this.checkConstantDivisor(scope, expression.right, operation, dependencies)
            : check(expression.right))
        );
      }
      case 'infix': {
        return (
          CONSTANT_INFIX_OPERATORS.has(expression.name) &&
          check(expression.left) &&
          check(expression.right) &&
          this.isConstantOperator(scope, expression.left, resolvedValue())
        );
      }
      case 'member':
      case 'name': {
        return this.checkConstantProperty(scope, expression, compiled, dependencies);
      }
      case 'index': {
        return this.checkConstantStringIndex(
          scope,
          expression.receiver,
          expression.indices,
          resolvedValue(),
          dependencies
        );
      }
      case 'call': {
        return this.isConstantCall(scope, expression, compiled, dependencies);
      }
      default: {
        return false;
      }
    }
  }

  private isConstantOperator(scope: Scope, receiver: Expression, compiled: Compiled): boolean {
    const type = resolved(this.compileAnnotationExpression(scope, receiver).type);
    if (type.kind === 'class' && this.core.primitives.get(type.cls)?.startsWith('U')) return false;
    const symbol = compiled.calledFunction;
    if (!symbol) return true;
    const { owner, extensionReceiver } = symbol;
    if (symbol.isLibrary && symbol.packageName === 'kotlin' && (symbol.name === 'mod' || symbol.name === 'floorDiv'))
      return extensionReceiver?.kind === 'class' && this.core.primitives.has(extensionReceiver.cls);
    return (
      symbol.isLibrary &&
      owner !== undefined &&
      (this.core.primitives.has(owner) || owner === this.core.boolean || owner === this.core.string)
    );
  }

  private checkConstantProperty(
    scope: Scope,
    expression: Extract<Expression, { kind: 'member' | 'name' }>,
    compiled: Compiled | undefined,
    dependencies?: Set<PropertySymbol>
  ): boolean {
    if (expression.kind === 'member' && expression.isSafe) return false;
    const property = (compiled ?? this.compileAnnotationExpression(scope, expression)).readProperty;
    if (property?.isConst) {
      if (expression.kind === 'member' && !this.compileQualifier(scope, expression.receiver)) return false;
      dependencies?.add(this.implementationMemberOf(property));
      return true;
    }
    if (expression.kind === 'member' && CONSTANT_PROPERTIES.has(expression.name) && property?.isLibrary) {
      const owner = expression.name === 'length' ? this.core.string : this.core.primitiveClasses.Char;
      return property.owner === owner && this.isConstantExpression(scope, expression.receiver, undefined, dependencies);
    }
    return false;
  }

  private isConstantCall(
    scope: Scope,
    expression: Extract<Expression, { kind: 'call' }>,
    compiled: Compiled | undefined,
    dependencies?: Set<PropertySymbol>
  ): boolean {
    const { callee, args } = expression;
    if (callee.kind !== 'member' || callee.isSafe || expression.typeArgs.length > 0 || expression.trailingLambda)
      return false;
    if (callee.name === 'get') {
      const operation = compiled ?? this.compileAnnotationExpression(scope, expression);
      return this.checkConstantStringIndex(
        scope,
        callee.receiver,
        args.map(({ value }) => value),
        operation,
        dependencies
      );
    }
    if (
      !CONSTANT_METHODS.has(callee.name) ||
      !this.isConstantExpression(scope, callee.receiver, undefined, dependencies)
    )
      return false;
    const operation = compiled ?? this.compileAnnotationExpression(scope, expression);
    if (!operation.calledFunction || !this.isConstantOperator(scope, callee.receiver, operation)) return false;
    if (CONSTANT_DIVISOR_METHODS.has(callee.name))
      return args.length === 1 && this.checkConstantDivisor(scope, args[0].value, operation, dependencies);
    return args.every(({ value }) => this.isConstantExpression(scope, value, undefined, dependencies));
  }

  private checkConstantStringIndex(
    scope: Scope,
    receiver: Expression,
    indices: Expression[],
    operation: Compiled,
    dependencies?: Set<PropertySymbol>
  ): boolean {
    const symbol = operation.calledFunction;
    if (symbol?.owner !== this.core.string || symbol.name !== 'get' || indices.length !== 1) return false;
    const inputs = new Set<PropertySymbol>();
    if (![receiver, ...indices].every((part) => this.isConstantExpression(scope, part, undefined, inputs)))
      return false;
    for (const property of inputs) dependencies?.add(property);
    this.constantChecks.push({
      kind: 'stringIndex',
      row: receiver.row,
      evaluate: operation.eval,
      dependencies: inputs,
    });
    return true;
  }

  private checkConstantDivisor(
    scope: Scope,
    expression: Expression,
    operation: Compiled,
    dependencies?: Set<PropertySymbol>
  ): boolean {
    const divisorDependencies = new Set<PropertySymbol>();
    const divisor = this.compileAnnotationExpression(scope, expression);
    if (!this.isConstantExpression(scope, expression, divisor, divisorDependencies)) return false;
    for (const property of divisorDependencies) dependencies?.add(property);
    if (operation.repr !== 'Double' && operation.repr !== 'Float')
      this.constantChecks.push({
        kind: 'divisor',
        row: expression.row,
        evaluate: divisor.eval,
        dependencies: divisorDependencies,
      });
    return true;
  }

  protected libraryMarkerClass(
    scope: Scope,
    value: Extract<Expression, { kind: 'reference' }>
  ): ClassSymbol | undefined {
    const receiver = value.receiver;
    if (receiver?.kind !== 'expression') return undefined;
    const path = qualifiedPath(receiver.expression);
    if (!path) return undefined;
    if (
      path.length === 1
        ? this.findClass(scope, path[0]) || this.findVariable(scope, path[0])
        : this.findQualifiedClass(path)
    )
      return undefined;
    const name = path.join('.');
    const libraryName =
      path.length > 1
        ? name
        : (this.importedAnnotationName(name) ?? knownLibraryDeclaration(name, this.visiblePackageLevels()));
    if (!libraryName || !isKnownLibraryAnnotation(libraryName)) return undefined;
    let marker = this.libraryMarkerClasses.get(libraryName);
    if (!marker) {
      const annotation = this.findQualifiedClass(['kotlin', 'Annotation']) as ClassSymbol;
      marker = new ClassSymbol('class', libraryName.split('.').at(-1) as string, libraryName, undefined);
      marker.isAnnotation = true;
      marker.isLibrary = true;
      marker.interfaces = [annotation.type];
      this.libraryMarkerClasses.set(libraryName, marker);
    }
    return marker;
  }

  private compileAnnotationExpression(scope: Scope, value: Expression, expected?: KType, isProbe = false): Compiled {
    const savedFlow = this.flow;
    this.flow = new Flow();
    try {
      const context = new FunctionContext(undefined, false, '<annotation>', this.file.isLibrary, undefined, isProbe);
      context.forbidsReturn = true;
      context.isAnnotationValue = true;
      return this.compileExpression(new Scope(scope, context), context, value, expected);
    } finally {
      this.flow = savedFlow;
    }
  }

  protected arrayElementType(type: KType): KType | undefined {
    if (type.kind !== 'class') return undefined;
    if (type.cls === this.core.array) {
      const [argument] = type.args;
      return argument && argument.variance !== 'star' ? argument.type : this.anyType;
    }
    const kind = [...this.core.primitives.entries()].find(
      ([cls]) => cls.name === type.cls.name.replace(/Array$/, '')
    )?.[1];
    return kind && type.cls.name.endsWith('Array') ? this.primitiveType(kind) : undefined;
  }

  private get anyType(): KType {
    return { ...this.core.any.type, nullable: true };
  }

  /**
   * The level of `@Deprecated` among a declaration's annotations: an `ERROR` makes kotlinc reject uses of it, and a
   * `HIDDEN` hides it from them.
   */
  protected deprecationLevel(scope: Scope, modifiers: Modifiers): DeprecationLevel | undefined {
    if (this.file.isLibrary) return undefined;
    const annotations = modifiers.annotations.filter(
      ({ useSiteTarget }) => useSiteTarget === undefined || useSiteTarget === 'property'
    );
    const annotation = this.builtinAnnotation(scope, annotations, 'kotlin.Deprecated');
    if (!annotation) return undefined;
    const args = annotation.args ?? [];
    const level =
      args.find((argument) => argument.name === 'level') ?? (args[2]?.name === undefined ? args[2] : undefined);
    const enumClass = this.findQualifiedClass(['kotlin', 'DeprecationLevel']);
    const [entry] = level ? this.enumEntryNames(scope, enumClass, level.value) : [];
    return entry === 'ERROR' || entry === 'HIDDEN' ? entry : 'WARNING';
  }

  private enumEntryNames(scope: Scope, enumClass: ClassSymbol | undefined, value: Expression): string[] {
    if (!enumClass) return [];
    if (value.kind === 'parenthesized') return this.enumEntryNames(scope, enumClass, value.expression);
    const elements = this.constantArrayArguments(scope, value);
    if (elements) return elements.flatMap((argument) => this.enumEntryNames(scope, enumClass, argument.value));
    if (value.kind === 'name') {
      const imported = this.topLevelPlainValue(value.name, value.row);
      return imported && 'entry' in imported && imported.owner === enumClass ? [imported.entry] : [];
    }
    if (value.kind !== 'member' || value.isSafe) return [];
    const path = qualifiedPath(value.receiver);
    const owner = path && this.findScopedClass(scope, path);
    return owner === enumClass && owner.enumEntries.some(({ name }) => name === value.name) ? [value.name] : [];
  }
}

function isArrayFactoryName(name: string): boolean {
  return /^(?:arrayOf|[a-z]+ArrayOf|emptyArray)$/.test(name);
}

/** The names of `a.b.C`, which may name a class. */
function qualifiedPath(expression: Expression): string[] | undefined {
  if (expression.kind === 'name') return [expression.name];
  if (expression.kind !== 'member' || expression.isSafe) return undefined;
  const receiver = qualifiedPath(expression.receiver);
  return receiver && [...receiver, expression.name];
}

const CONSTANT_INFIX_OPERATORS = new Set(['shl', 'shr', 'ushr', 'and', 'or', 'xor']);

const CONSTANT_DIVISOR_METHODS = new Set(['div', 'rem', 'mod', 'floorDiv']);

const CONSTANT_METHODS = new Set([
  ...CONSTANT_DIVISOR_METHODS,
  ...CONSTANT_INFIX_OPERATORS,
  'inv',
  'plus',
  'minus',
  'times',
  'compareTo',
  'unaryPlus',
  'unaryMinus',
  'not',
  'toByte',
  'toShort',
  'toInt',
  'toLong',
  'toFloat',
  'toDouble',
  'toChar',
  'toString',
]);

/** The properties of constants that kotlinc folds into constants: a Char's code and a String's length. */
const CONSTANT_PROPERTIES = new Set(['code', 'length']);

const FORBIDDEN_OPT_IN_DECLARATION_TARGETS = new Set(['EXPRESSION', 'FILE', 'TYPE', 'TYPE_PARAMETER']);

const OPT_IN_MARKER_FORBIDDEN_TARGETS: Readonly<Record<string, string>> = {
  FIELD: 'フィールド',
  LOCAL_VARIABLE: 'ローカル変数',
  PROPERTY_GETTER: 'get',
  VALUE_PARAMETER: '引数',
};

function forbiddenOptInMarkerTarget(
  site: AnnotationSite,
  elements: string[],
  useSiteTarget: Annotation['useSiteTarget']
): string | undefined {
  if (!useSiteTarget && site.defaultUseSite === 'field') return undefined;
  for (const element of elements) {
    const target = element ? USE_SITE_TARGETS[element] : site.targets[0];
    if (target && OPT_IN_MARKER_FORBIDDEN_TARGETS[target]) return OPT_IN_MARKER_FORBIDDEN_TARGETS[target];
  }
  return undefined;
}

function annotationTargetAllows(
  allowed: ReadonlySet<string>,
  site: AnnotationSite,
  useSite: Annotation['useSiteTarget']
): boolean {
  const targets = useSite && useSite !== 'all' ? [USE_SITE_TARGETS[useSite]] : site.targets;
  return targets.some((target) => allowed.has(target));
}

function isAnnotationConstant(compiled: Compiled, value: Expression): boolean {
  switch (value.kind) {
    case 'reference': {
      return compiled.isClassLiteral === true;
    }
    case 'member':
    case 'name': {
      return compiled.isEnumEntry === true;
    }
    default: {
      return false;
    }
  }
}
