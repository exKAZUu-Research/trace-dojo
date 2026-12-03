// code-gauge-allow-file fileNcss -- Annotation argument and target checks share resolved symbols and declaration scopes.
import { CompileError } from '../interpreter/diagnostics';
import { type AnnotationSite, annotationSite, type OptInSite } from './annotationSites';
import type { Annotation, Argument, Expression, Modifiers } from './ast';
import { BodyCompiler } from './bodyCompiler';
import { mapArguments } from './callCompiler';
import { type Compiled, Flow, FunctionContext, ReceiverSymbol, Scope, typeMismatchMessage } from './compilerBase';
import { sourceIdentifierPath } from './convertSupport';
import { isKnownLibraryAnnotation, knownLibraryDeclaration } from './libraryApi';
import type { ClassSymbol, DeprecationLevel, ParameterSymbol, PropertySymbol } from './symbols';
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
  'kotlin.DslMarker',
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
  private readonly targetsOfClass = new Map<ClassSymbol, ReadonlySet<string>>();

  protected checkAnnotations(
    scope: Scope,
    annotations: Annotation[],
    site: AnnotationSite,
    seen = new Set<string>()
  ): void {
    const argumentScope = this.annotationArgumentScope(scope, site);
    for (const annotation of annotations) {
      const cls = this.annotationClass(scope, annotation);
      if (cls) this.checkKotlinAnnotationSupport(cls, annotation, site);
      if (annotation.useSiteTarget && site.unavailableUseSites?.has(annotation.useSiteTarget))
        this.unavailable(annotation.row, `このプロパティへの @${annotation.useSiteTarget}: `);
      if (annotation.useSiteTarget && !site.useSites.has(annotation.useSiteTarget))
        this.error(annotation.row, `@${annotation.useSiteTarget}: は、ここでは使えません。`);
      if (!cls) continue;
      const targets = this.annotationTargets(cls);
      this.checkAnnotationTarget(targets, annotation, site);
      const elements = this.annotationElements(targets, annotation.useSiteTarget, site);
      this.checkOptInMarkerTarget(cls, annotation, site, elements);
      this.checkAnnotationArguments(argumentScope, cls, annotation.args ?? [], annotation.row);
      this.checkRepeatedAnnotation(cls, annotation, elements, seen);
    }
    if (site.targets.includes('ANNOTATION_CLASS')) this.checkAnnotationDeclaration(scope, annotations);
  }

  protected optInDiagnostic(marker: ClassSymbol, name: string, row: number, context: OptInSite | undefined): string {
    const scope = context?.scope ?? new Scope(undefined, undefined);
    const site = context?.site ?? annotationSite([]);
    const argumentsScope = this.annotationArgumentScope(scope, site);
    const path = marker.kotlinName.split('.');
    const visible = this.visibleMarkerPath(marker, path, argumentsScope, row);
    if (!visible && (this.findQualifiedClass(path) !== marker || this.inaccessibleNestedClass(undefined, marker))) {
      return `${name} に必要なオプトインマーカー ${sourceIdentifierPath(path)} は、ここからアクセスできません。`;
    }
    const markerName = visible
      ? sourceIdentifierPath(visible)
      : this.optInImportAlias('OptInMarker', argumentsScope, row);
    const markerImport = visible ? undefined : `import ${sourceIdentifierPath(path)} as ${markerName}`;
    const existing = this.builtinAnnotation(scope, context?.annotations ?? [], 'kotlin.OptIn');
    if (existing) {
      const addImport = markerImport ? `${markerImport} を追加して、` : '';
      const target = existing.useSiteTarget ? `${existing.useSiteTarget}:` : '';
      const written = `@${target}${sourceIdentifierPath(existing.path)}`;
      return `${name} を使うには、${addImport}${written} のマーカー一覧に ${markerName}::class を追加してください。`;
    }
    const optIn = this.optInAnnotationName(scope, row);
    const imports = [markerImport, optIn.import].filter((line) => line !== undefined);
    const addImports = imports.length > 0 ? `${imports.join(' と ')} を追加して、` : '';
    const useSite = context?.useSiteTarget;
    const prefix = useSite ? `@${useSite}:` : '@';
    const alternate = this.canApplyOptInMarker(marker, site, useSite) ? ` か ${prefix}${markerName}` : '';
    return `${name} を使うには、${addImports}${prefix}${optIn.name}(${markerName}::class)${alternate} が必要です。`;
  }

  private visibleMarkerPath(marker: ClassSymbol, path: string[], scope: Scope, row: number): string[] | undefined {
    const candidates = [path];
    const nested: string[] = [];
    for (let cls: ClassSymbol | undefined = marker; cls; cls = cls.outer) {
      for (const [name, { symbol }] of this.file.importedClassifiers) {
        if (symbol === cls) candidates.push([name, ...nested]);
      }
      candidates.push([cls.name, ...nested]);
      nested.unshift(cls.name);
    }
    return candidates.find((candidate) => this.resolvesOptInClassLiteral(scope, candidate, marker, row));
  }

  private resolvesOptInClassLiteral(scope: Scope, path: string[], marker: ClassSymbol, row: number): boolean {
    if (path.length === 1 && this.findTypeParameter(scope, path[0])) return false;
    try {
      const qualifier = this.compileQualifier(scope, pathExpression(path, row));
      return qualifier?.kind === 'class' && qualifier.cls === marker && this.findScopedClass(scope, path) === marker;
    } catch (error) {
      if (!(error instanceof CompileError)) throw error;
      return false;
    }
  }

  private optInAnnotationName(scope: Scope, row: number): { name: string; import?: string } {
    const canonical = ['kotlin', 'OptIn'];
    const builtin = this.findQualifiedClass(canonical);
    const paths: string[][] = [];
    for (const [name, { symbol }] of this.file.importedClassifiers) {
      if (symbol === builtin) paths.push([name]);
    }
    paths.push([canonical[1]], canonical);
    const visible = paths.find((path) => this.findScopedClass(scope, path) === builtin);
    if (visible) return { name: sourceIdentifierPath(visible) };
    const alias = this.optInImportAlias('OptInAnnotation', scope, row);
    return { name: alias, import: `import ${sourceIdentifierPath(canonical)} as ${alias}` };
  }

  private optInImportAlias(base: string, scope: Scope, row: number): string {
    let alias = base;
    for (let index = 2; this.optInAliasIsShadowed(alias, scope, row); index++) alias = `${base}${index}`;
    return alias;
  }

  private optInAliasIsShadowed(alias: string, scope: Scope, row: number): boolean {
    try {
      return (
        this.file.importedClassifiers.has(alias) ||
        this.findClass(scope, alias) !== undefined ||
        this.findTypeAlias(scope, alias) !== undefined ||
        this.findTypeParameter(scope, alias) !== undefined ||
        this.qualifierHasValue(scope, alias, row)
      );
    } catch (error) {
      if (!(error instanceof CompileError)) throw error;
      return true;
    }
  }

  private canApplyOptInMarker(
    marker: ClassSymbol,
    site: AnnotationSite,
    useSite: Annotation['useSiteTarget']
  ): boolean {
    const allowed = this.annotationTargets(marker);
    return (
      annotationTargetAllows(allowed, site, useSite) &&
      !forbiddenOptInMarkerTarget(site, this.annotationElements(allowed, useSite, site), useSite)
    );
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
    seen: Set<string>
  ): void {
    for (const element of elements) {
      const key = `${cls.qualifiedName}:${element}`;
      if (seen.has(key) && !this.isRepeatable(cls))
        this.error(annotation.row, `@${annotation.name} は、同じ場所に2回書けません。`);
      seen.add(key);
    }
  }

  private checkKotlinAnnotationSupport(cls: ClassSymbol, annotation: Annotation, site: AnnotationSite): void {
    if (this.file.isLibrary) return;
    if (!cls.isLibrary) return;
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
    if (cls.qualifiedName === 'kotlin.Suppress' && annotation.args?.some(isUnsupportedSuppression))
      this.unavailable(annotation.row, '@Suppress でのエラーレベルの非推奨の抑制・文字列リテラル以外の引数');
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

  /**
   * The annotation class an annotation names, or `undefined` for an annotation of Kotlin's library that the prelude
   * does not declare, which changes nothing that runs here.
   */
  private annotationClass(scope: Scope, annotation: Annotation): ClassSymbol | undefined {
    const { path, name, row } = annotation;
    const cls = this.resolvedAnnotationClass(scope, annotation);
    if (cls) {
      this.checkNestedAccessible(scope, cls, row, this.commonContractOf(cls), true);
      if (!cls.isAnnotation) this.error(row, `${path.join('.')} はアノテーションクラスではありません。`);
      return cls;
    }
    const libraryName =
      path.length > 1
        ? path.join('.')
        : (this.importedAnnotationName(name) ?? knownLibraryDeclaration(name, this.visiblePackageLevels()));
    if (libraryName && isKnownLibraryAnnotation(libraryName)) return undefined;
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
  private annotationTargets(cls: ClassSymbol): ReadonlySet<string> {
    const known = this.targetsOfClass.get(cls);
    if (known) return known;
    const targets =
      this.withAnnotationOrigin(cls, (scope, annotations) => {
        const target = this.builtinAnnotation(scope, annotations, 'kotlin.annotation.Target');
        if (!target) return DEFAULT_TARGETS;
        return new Set(this.annotationTargetNames(scope, target));
      }) ?? DEFAULT_TARGETS;
    this.targetsOfClass.set(cls, targets);
    return targets;
  }

  private annotationTargetNames(scope: Scope, target: Annotation): string[] {
    const enumClass = this.findQualifiedClass(['kotlin', 'annotation', 'AnnotationTarget']);
    return (target.args ?? []).flatMap(({ value }) => this.enumEntryNames(scope, enumClass, value));
  }

  private isRepeatable(cls: ClassSymbol): boolean {
    return (
      this.withAnnotationOrigin(
        cls,
        (scope, annotations) => this.builtinAnnotation(scope, annotations, 'kotlin.annotation.Repeatable') !== undefined
      ) ?? false
    );
  }

  private withAnnotationOrigin<T>(
    cls: ClassSymbol,
    read: (scope: Scope, annotations: Annotation[]) => T
  ): T | undefined {
    const origin = cls.annotationOrigin;
    if (!origin) return undefined;
    const caller = this.file;
    this.file = origin.file;
    try {
      return read(origin.scope, origin.annotations);
    } finally {
      this.file = caller;
    }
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
      this.withAnnotationOrigin(cls, (scope, annotations) => {
        const requires = this.builtinAnnotation(scope, annotations, 'kotlin.RequiresOptIn');
        if (!requires || includeWarning) return requires !== undefined;
        const level = requires.args?.find(({ name }) => name === 'level') ?? requires.args?.[1];
        const enumClass = this.findQualifiedClass(['kotlin', 'RequiresOptIn', 'Level']);
        return !level || this.enumEntryNames(scope, enumClass, level.value)[0] !== 'WARNING';
      }) ?? false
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
  // code-gauge-allow functionNcss -- Constant checking pairs each accepted expression shape with its annotation type.
  private checkAnnotationValue(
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
      value.kind === 'collectionLiteral' || allowsLibraryMarker ? this.constantArrayArguments(scope, value) : undefined;
    if (
      arrayArguments &&
      this.checkExpectedAnnotationArray(scope, value, expected, arrayArguments, allowsLibraryMarker)
    ) {
      return;
    }
    if (value.kind === 'call' && expected.kind === 'class' && expected.cls.isAnnotation) {
      const callee = this.compileQualifier(scope, value.callee);
      if (callee?.kind === 'class' && callee.cls.isAnnotation) {
        const annotationType = this.typeInSource({ ...callee.cls.type, commonContract: callee.contract });
        if (!isSubtype(annotationType, expected)) this.error(row, typeMismatchMessage(expected, annotationType));
        this.checkAnnotationArguments(scope, callee.cls, value.args, value.row);
        return;
      }
    }
    if (value.kind === 'reference' && value.name === 'class' && this.isLibraryMarkerReference(scope, value)) {
      const kClass = this.findQualifiedClass(['kotlin', 'reflect', 'KClass']);
      const annotation = this.findQualifiedClass(['kotlin', 'Annotation']);
      if (kClass && annotation) {
        const markerType = classType(kClass, [annotation.type]);
        if (!isSubtype(markerType, expected)) this.error(row, typeMismatchMessage(expected, markerType));
      }
      if (allowsLibraryMarker) return;
      this.unavailable(row, '標準ライブラリのアノテーションクラスへの参照');
    }
    const compiled = this.compileAnnotationExpression(scope, value, expected);
    // An integer literal fits only the integer types it can be, as an argument of a call does.
    if (!this.acceptsArgument(compiled, expected)) this.error(row, typeMismatchMessage(expected, compiled.type));
    if (value.kind === 'call' && this.checkAnnotationArrayCall(scope, value, compiled)) return;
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

  private constantArrayArguments(scope: Scope, value: Expression): Argument[] | undefined {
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
        (symbol) => symbol.isLibrary && symbol.packageName === 'kotlin.collections' && symbol.name === 'arrayOf'
      )
    )
      return undefined;
    if (!mapArguments(functions[0].params, value.args, false))
      this.error(value.row, 'arrayOf の引数の渡し方が正しくありません。');
    return value.args;
  }

  private checkAnnotationArrayCall(
    scope: Scope,
    call: Extract<Expression, { kind: 'call' }>,
    compiled: Compiled
  ): boolean {
    const factory = compiled.calledFunction;
    if (!factory?.isLibrary || factory.packageName !== 'kotlin.collections' || !isArrayFactoryName(factory.name))
      return false;
    const array = resolved(compiled.type);
    const element = this.arrayElementType(array);
    if (!element) return false;
    for (const { isSpread, name, value, row } of call.args)
      this.checkAnnotationValue(scope, value, isSpread || name !== undefined ? array : element, row);
    return true;
  }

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
        return expression.parts.every((part) => typeof part === 'string' || check(part));
      }
      case 'parenthesized': {
        return this.isConstantExpression(scope, expression.expression, compiled, dependencies);
      }
      case 'prefix': {
        return (
          ['-', '+', '!'].includes(expression.operator) &&
          check(expression.operand) &&
          this.isConstantOperator(resolvedValue())
        );
      }
      case 'binary': {
        return (
          !['?:', '..', '..<', '===', '!=='].includes(expression.operator) &&
          check(expression.left) &&
          check(expression.right) &&
          this.isConstantOperator(resolvedValue())
        );
      }
      case 'infix': {
        return (
          CONSTANT_INFIX_OPERATORS.has(expression.name) &&
          check(expression.left) &&
          check(expression.right) &&
          this.isConstantOperator(resolvedValue())
        );
      }
      case 'member':
      case 'name': {
        return this.checkConstantProperty(scope, expression, compiled, dependencies);
      }
      case 'call': {
        return this.isConstantConversion(scope, expression, check, compiled);
      }
      default: {
        return false;
      }
    }
  }

  private isConstantOperator(compiled: Compiled): boolean {
    const symbol = compiled.calledFunction;
    if (!symbol) return true;
    const { owner } = symbol;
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

  private isConstantConversion(
    scope: Scope,
    expression: Extract<Expression, { kind: 'call' }>,
    check: (part: Expression) => boolean,
    compiled: Compiled | undefined
  ): boolean {
    const { callee } = expression;
    if (callee.kind !== 'member' || callee.isSafe || !CONSTANT_CONVERSIONS.has(callee.name)) return false;
    if (
      expression.args.length > 0 ||
      expression.typeArgs.length > 0 ||
      expression.trailingLambda ||
      !check(callee.receiver)
    )
      return false;
    const symbol = (compiled ?? this.compileAnnotationExpression(scope, expression)).calledFunction;
    const owner = symbol?.owner;
    if (!symbol?.isLibrary || !owner) return false;
    return (
      this.core.primitives.has(owner) ||
      (symbol.name === 'toString' && (owner === this.core.boolean || owner === this.core.string))
    );
  }

  /** Whether `X::class` names an opt-in marker of Kotlin's library that the prelude does not declare. */
  private isLibraryMarkerReference(scope: Scope, value: Extract<Expression, { kind: 'reference' }>): boolean {
    const receiver = value.receiver;
    if (receiver?.kind !== 'expression') return false;
    const path = qualifiedPath(receiver.expression);
    if (!path) return false;
    if (
      path.length === 1
        ? this.findClass(scope, path[0]) || this.findVariable(scope, path[0])
        : this.findQualifiedClass(path)
    )
      return false;
    const name = path.join('.');
    const libraryName =
      path.length > 1
        ? name
        : (this.importedAnnotationName(name) ?? knownLibraryDeclaration(name, this.visiblePackageLevels()));
    return libraryName !== undefined && isKnownLibraryAnnotation(libraryName);
  }

  private compileAnnotationExpression(scope: Scope, value: Expression, expected?: KType): Compiled {
    const savedFlow = this.flow;
    this.flow = new Flow();
    try {
      const context = new FunctionContext(undefined, false, '<annotation>', this.file.isLibrary, undefined);
      context.forbidsReturn = true;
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
      const imported = this.importedEnumEntry(value.name, value.row);
      return imported?.owner === enumClass ? [imported.entry] : [];
    }
    if (value.kind !== 'member' || value.isSafe) return [];
    const path = qualifiedPath(value.receiver);
    const owner = path && this.findScopedClass(scope, path);
    return owner === enumClass && owner.enumEntries.some(({ name }) => name === value.name) ? [value.name] : [];
  }
}

function isUnsupportedSuppression({ value, isSpread, name }: Argument): boolean {
  if (isSpread || name !== undefined || value.kind !== 'string') return true;
  return (
    !value.parts.every((part) => typeof part === 'string') || value.parts.join('').toLowerCase() === 'deprecation_error'
  );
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

/** The conversions of constants that kotlinc folds into constants. */
const CONSTANT_CONVERSIONS = new Set([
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

const CONSTANT_INFIX_OPERATORS = new Set(['shl', 'shr', 'ushr', 'and', 'or', 'xor']);

const FORBIDDEN_OPT_IN_DECLARATION_TARGETS = new Set(['EXPRESSION', 'FILE', 'TYPE', 'TYPE_PARAMETER']);

const OPT_IN_MARKER_FORBIDDEN_TARGETS: Readonly<Record<string, string>> = {
  FIELD: 'フィールド',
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

function pathExpression(path: string[], row: number): Expression {
  let expression: Expression = { kind: 'name', name: path[0], row };
  for (const name of path.slice(1)) expression = { kind: 'member', receiver: expression, name, row, isSafe: false };
  return expression;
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
