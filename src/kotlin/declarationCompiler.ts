// code-gauge-allow-file fileNcss -- The declaration compiler shares symbol and class-linking logic.
import { misplacedAtomicMessage } from '../interpreter/traceAnnotations';
import {
  accessorAnnotationSite,
  type AnnotationSite,
  annotationSite,
  functionAnnotationSite,
  parameterAnnotationSite,
  synchronizedRestriction,
} from './annotationSites';
import { memberOwnerModifierError, visibilityOfKeywords, writtenVisibility } from './ast';
import type {
  Accessor,
  Annotation,
  ClassDecl,
  ClassParameterDecl,
  Declaration,
  EnumEntryDecl,
  Expression,
  FunctionDecl,
  Import,
  KotlinFile,
  KotlinSourceSet,
  MemberDecl,
  Modifiers,
  ParameterDecl,
  PropertyDecl,
  SecondaryConstructorDecl,
  SuperSpec,
  TypeAliasDecl,
  TypeParameterDecl,
  TypeRef,
} from './ast';
import {
  type Compiled,
  convertRepr,
  type Flow,
  FunctionContext,
  type PackageScope,
  type Repr,
  Scope,
} from './compilerBase';
import type { Classifier, FileContext, MemberRef } from './compilerCore';
import { describeUnavailableImport, unavailableMessage } from './convertSupport';
import { type DataArrayField, dataArrayField, dataFieldString } from './dataFields';
import { findVarianceConflict } from './declarationVariance';
import {
  callFunction,
  callSuspendFunction,
  getPropertyValue,
  instanceOf,
  isVirtual,
  propertyRepr,
  setPropertyValue,
} from './dispatch';
import type { InitializerAccess } from './expressionCompiler';
import { hashOf, stringHash, valueEquals } from './format';
import {
  aliasedOverrides,
  fitsInheritedContract,
  type InheritedBridge,
  linkInheritedMembers,
  prefersImplementation,
  resultType,
  sameInheritedSignature,
} from './inheritedMembers';
import { jvmParameterDescriptor, jvmSignatures, overriddenMembers } from './jvmSignatures';
import { isKnownLibraryAnnotation, isKnownLibraryPackage } from './libraryApi';
import { type ActualDeclaration, type ExpectedDeclarationBindings, matchExpectedDeclarations } from './multiplatform';
import { arrayContentEquals, arrayContentHash } from './natives/arrays';
import { suspendNatives } from './natives/registry';
import { type NativeFunction, type NativeProperty, typeRefText } from './nativeTypes';
import { nonNullParameterIndexes, rejectNullArguments } from './nullArguments';
import { operatorParameterError, operatorResultError } from './operatorDeclarations';
import { toInt32 } from './operators';
import { type Frame, MISSING } from './runtime';
import { exposedAliasType } from './signatureVisibility';
import { StatementCompiler } from './statementCompiler';
import {
  ClassSymbol,
  type ClassSymbolKind,
  type DeclarationAnnotationEffects,
  FunctionSymbol,
  type MemberSymbol,
  type ParameterSymbol,
  PropertySymbol,
  TypeAliasSymbol,
  TypeParameterSymbol,
  type Visibility,
} from './symbols';
import {
  anyType,
  conflictingSupertypeClassifier,
  functionInterfaceOf,
  isSameType,
  isSubtype,
  substitutionOf,
} from './typeRelations';
import {
  type ClassType,
  classType,
  type CommonClassContract,
  type FunctionType,
  isNonNullClass,
  isNullable,
  type KType,
  resolved,
  substitute,
  type Substitution,
  typeToString,
} from './types';
import { uninitializedCheck } from './uninitialized';
import { KObject, type Value } from './values';

export interface ClassEntry {
  decl: ClassDecl;
  symbol: ClassSymbol;
  file: FileContext;
  /** The scope of the class's body: its type parameters, nested classes, and companion. */
  scope: Scope;
  outer: ClassEntry | undefined;
  /** The fields of the delegates of `: I by expression`, by the interface. */
  delegateFields: {
    type: ClassType;
    expressionType: KType;
    slot: number;
    spec: Extract<SuperSpec, { kind: 'delegated' }>;
  }[];
  constructorSymbol: FunctionSymbol | undefined;
  /** Parameters of the primary constructor that declare properties, with those properties. */
  parameterProperties: { param: ClassParameterDecl; symbol: PropertySymbol; index: number }[];
  /** The constructors written as `constructor(...)` in the body. */
  secondaryConstructors: { decl: SecondaryConstructorDecl; symbol: FunctionSymbol }[];
}

export interface FunctionEntry {
  kind: 'function';
  decl: FunctionDecl;
  symbol: FunctionSymbol;
  file: FileContext;
  scope: Scope;
  cls: ClassEntry | undefined;
  state: 'pending' | 'compiling' | 'done';
}

export interface PropertyEntry {
  kind: 'property';
  annotationKeys: Set<string>;
  declarationIndex: number;
  decl: PropertyDecl;
  symbol: PropertySymbol;
  file: FileContext;
  scope: Scope;
  cls: ClassEntry | undefined;
  state: 'pending' | 'compiling' | 'done';
  /** The initializer retained when type inference or constant checking compiles it before emission. */
  initializer: Compiled | undefined;
  constantDependencies?: ReadonlySet<PropertySymbol>;
  initializerFlow?: {
    reads: (InitializerAccess & { assigned: boolean })[];
    writes: InitializerAccess[];
    flow: Flow;
  };
  /** The slot of a delegate the property is delegated to. */
  delegateSlot: number | undefined;
  /** For a top-level property, the global that holds its delegate. */
  delegateGlobal?: number;
}

function coversVisibility(actual: Visibility, required: Visibility): boolean {
  return actual === required || actual === 'public' || required === 'private';
}

/** The class of an enum entry's body, which extends the enum class with the members of the body. */
function enumEntryClassDecl(decl: ClassDecl, enumEntry: EnumEntryDecl): ClassDecl {
  const { row } = enumEntry;
  return {
    kind: 'class',
    row,
    headerEndRow: row,
    endRow: row,
    classKind: 'class',
    name: enumEntry.name,
    isFunInterface: false,
    modifiers: { keywords: new Set(), annotations: [] },
    typeParameters: [],
    primaryConstructor: undefined,
    supers: [
      { kind: 'type', row, type: { kind: 'named', row, parts: [{ name: decl.name, args: [] }], nullable: false } },
    ],
    members: enumEntry.members ?? [],
    enumEntries: [],
  };
}

/** The modifiers a function's parameter may have. */
const PARAMETER_MODIFIERS = new Set(['vararg', 'noinline', 'crossinline']);

/** The modifiers that only properties may have. */
const PROPERTY_ONLY_MODIFIERS = new Set(['lateinit', 'const']);

function visibilityOf(modifiers: Modifiers): Visibility {
  return visibilityOfKeywords(modifiers.keywords);
}

function inheritsPropertyVisibility(symbol: PropertySymbol, modifiers: Modifiers): boolean {
  return symbol.isOverride && writtenVisibility(modifiers.keywords) === undefined;
}

export function propertyModifiers(modifiers: Modifiers): Modifiers {
  const annotations = modifiers.annotations.filter(
    ({ useSiteTarget }) => useSiteTarget === undefined || useSiteTarget === 'property'
  );
  return { ...modifiers, annotations };
}

export abstract class DeclarationCompiler extends StatementCompiler {
  protected readonly classEntries: ClassEntry[] = [];
  protected readonly entryOfClass = new Map<ClassSymbol, ClassEntry>();
  protected readonly functionEntries: FunctionEntry[] = [];
  protected readonly propertyEntries: PropertyEntry[] = [];
  protected readonly entryOfFunction = new Map<FunctionSymbol, FunctionEntry>();
  protected readonly entryOfProperty = new Map<PropertySymbol, PropertyEntry>();
  private readonly mainOverloads: { entry: FunctionEntry; other: FunctionSymbol }[] = [];
  private readonly delegatedTypes = new WeakMap<MemberSymbol, Substitution>();
  private readonly inheritedBridges: InheritedBridge[] = [];
  protected globalDefaults: Value[] = [];
  protected natives: ReadonlyMap<string, NativeFunction> = new Map();
  protected nativeProperties: ReadonlyMap<string, NativeProperty> = new Map();
  /** The natives a library declaration names that have no implementation, which the library reports at once. */
  readonly missingNatives: string[] = [];

  // Phase 1: classes.

  protected declareClasses(file: KotlinFile, context: FileContext): void {
    const packageScope = this.packageScope(context.packageName);
    for (const declaration of file.declarations) {
      if (declaration.kind === 'typeAlias') {
        if (packageScope.classes.has(declaration.name) || packageScope.typeAliases.has(declaration.name))
          this.error(declaration.row, `${declaration.name} が2回宣言されています。`);
        packageScope.typeAliases.set(declaration.name, this.declareTypeAlias(declaration, context, undefined));
        continue;
      }
      if (declaration.kind !== 'class') continue;
      if (packageScope.classes.has(declaration.name) || packageScope.typeAliases.has(declaration.name)) {
        this.error(declaration.row, `クラス ${declaration.name} が2回宣言されています。`);
      }
      const entry = this.declareClass(declaration, context, undefined);
      packageScope.classes.set(declaration.name, entry.symbol);
    }
  }

  // code-gauge-allow functionNcss -- One flag per modifier of a class.
  private declareClass(
    decl: ClassDecl,
    file: FileContext,
    outer: ClassEntry | undefined,
    kindOverride?: ClassSymbolKind,
    parentScope?: Scope
  ): ClassEntry {
    const kind = kindOverride ?? decl.classKind;
    const packagePrefix = file.packageName ? `${file.packageName}.` : '';
    const prefix = outer ? `${outer.symbol.qualifiedName}$` : packagePrefix;
    const kotlinPrefix = outer ? `${outer.symbol.kotlinName}.` : packagePrefix;
    const symbol = new ClassSymbol(kind, decl.name, `${prefix}${decl.name}`, outer?.symbol);
    symbol.kotlinName = `${kotlinPrefix}${decl.name}`;
    const { keywords } = decl.modifiers;
    symbol.isOpen = keywords.has('open');
    symbol.isAbstract = keywords.has('abstract') || kind === 'interface';
    symbol.isSealed = keywords.has('sealed');
    if (symbol.isSealed) symbol.isAbstract = true;
    symbol.isData = keywords.has('data');
    symbol.isValue = keywords.has('value');
    symbol.isFunInterface = decl.isFunInterface;
    symbol.isAnnotation = keywords.has('annotation');
    symbol.isInner = keywords.has('inner');
    if (symbol.isInner && symbol.isValue) this.error(decl.row, 'value class には inner を付けられません。');
    if (symbol.isInner && (!outer || outer.symbol.isInterface || outer.symbol.isObject || decl.classKind !== 'class'))
      this.error(decl.row, 'inner は、クラスの中のクラスにだけ付けられます。');
    symbol.isNative = file.isLibrary && keywords.has('external');
    symbol.visibility = visibilityOf(decl.modifiers);
    symbol.row = decl.row;
    symbol.isLibrary = file.isLibrary;
    this.recordDeclaration(symbol, decl.modifiers, file);
    symbol.enumEntries = decl.enumEntries.map((entry, ordinal) => ({ name: entry.name, ordinal }));
    this.checkClassHeader(decl, symbol);
    const scope = new Scope(parentScope ?? outer?.scope, undefined);
    scope.staticClass = symbol;
    scope.hidesOuterTypeParameters = outer !== undefined && !symbol.isInner;
    if (symbol.isAnnotation) symbol.annotationOrigin = { annotations: decl.modifiers.annotations, file, scope };
    const entry: ClassEntry = {
      decl,
      symbol,
      file,
      scope,
      outer,
      delegateFields: [],
      constructorSymbol: undefined,
      parameterProperties: [],
      secondaryConstructors: [],
    };
    this.classEntries.push(entry);
    this.entryOfClass.set(symbol, entry);
    this.declareNestedClassifiers(entry);
    return entry;
  }

  // code-gauge-allow functionCognitiveComplexity -- Nested classes and aliases share the declaration namespace and duplicate check.
  private declareNestedClassifiers(entry: ClassEntry): void {
    const { decl, file, symbol } = entry;
    for (const member of decl.members) {
      if (member.kind === 'typeAlias') {
        if (symbol.nested.has(member.name) || symbol.typeAliases.has(member.name))
          this.error(member.row, `${member.name} が2回宣言されています。`);
        symbol.typeAliases.set(member.name, this.declareTypeAlias(member, file, entry));
        continue;
      }
      if (member.kind !== 'class') continue;
      if (symbol.nested.has(member.name) || symbol.typeAliases.has(member.name))
        this.error(member.row, `クラス ${member.name} が2回宣言されています。`);
      if (member.classKind === 'companion' && symbol.companion)
        this.error(member.row, 'companion object は1つしか書けません。');
      const nested = this.declareClass(member, file, entry);
      symbol.nested.set(member.name, nested.symbol);
      if (member.classKind === 'companion') symbol.companion = nested.symbol;
    }
    for (const enumEntry of decl.enumEntries) {
      if (!enumEntry.members) continue;
      const entryClass = this.declareClass(enumEntryClassDecl(decl, enumEntry), file, entry, 'enumEntry');
      symbol.enumEntryClasses.set(enumEntry.name, entryClass.symbol);
    }
  }

  /** Whether the classes' members are declared, which imports of the program's own classes' members need. */
  protected membersDeclared = false;
  private readonly pendingAnnotationChecks: (() => void)[] = [];

  /** The names of the suspend functions the program and a sequence builder's scope declare, whose calls may suspend. */
  protected readonly suspendFunctionNames = new Set(['yield', 'yieldAll']);
  protected readonly inferredPropertyNames = new Set<string>();
  protected readonly propertyNames = new Set<string>();

  /** The type aliases of the program, whose expansions are checked even when nothing uses them. */
  protected readonly typeAliasSymbols: TypeAliasSymbol[] = [];
  private readonly actualDeclarations = new Set<ActualDeclaration>();

  protected prepareCommonClassContracts(files: { context: FileContext; expected: Declaration[] }[]): void {
    for (const { context, expected } of files) {
      for (const declaration of expected) {
        if (declaration.kind === 'class')
          this.commonClassContracts.set(
            `${context.packageName}\0${declaration.name}`,
            this.newCommonContract(declaration, context)
          );
      }
    }
  }

  private newCommonContract(declaration: ClassDecl, file: FileContext): CommonClassContract {
    const nested = new Map<string, CommonClassContract>();
    for (const member of declaration.members) {
      if (member.kind === 'class') nested.set(member.name, this.newCommonContract(member, file));
    }
    const { keywords } = declaration.modifiers;
    return {
      name: declaration.name,
      annotationOrigin: keywords.has('annotation')
        ? { annotations: declaration.modifiers.annotations, file, scope: new Scope(undefined, undefined) }
        : undefined,
      supertypes: undefined,
      nested,
      members: new Map(),
      constructors: [],
      enumEntries: new Map(declaration.enumEntries.map(({ name }) => [name, undefined])),
      isFunInterface: declaration.isFunInterface,
      isInheritable:
        declaration.classKind === 'interface' ||
        keywords.has('open') ||
        keywords.has('abstract') ||
        keywords.has('sealed'),
    };
  }

  private recordDeclaration(
    symbol: ActualDeclaration,
    modifiers: Modifiers,
    file = this.file,
    aliasOwner?: ClassSymbol
  ): void {
    const isActual = modifiers.keywords.has('actual');
    this.recordDeclarationOrigin(symbol, file, isActual, aliasOwner);
    if (isActual) this.actualDeclarations.add(symbol);
  }

  protected validateMultiplatformDeclarations(
    files: { context: FileContext; expected: Declaration[] }[],
    beforeLinking = false
  ): void {
    if (this.actualDeclarations.size === 0 && files.every(({ expected }) => expected.length === 0)) return;
    const matched = new Set<ActualDeclaration>();
    const bind = beforeLinking ? this.commonDeclarationBindings() : undefined;
    for (const { context, expected } of files) {
      if (expected.length === 0) continue;
      this.file = context;
      matchExpectedDeclarations(expected, this.packageScope(context.packageName), matched, {
        isActual: (declaration) => this.actualDeclarations.has(declaration),
        commonClassType: (type, classifier) => this.withCommonContract(type, classifier),
        resolveType: (scope, type) => this.resolveType(scope, type),
        varargType: (element) => this.varargType(element),
        expandAlias: (alias, row) => this.typeAliasExpansion(alias, row),
        unit: this.core.unit.type,
        defaultBound: { ...this.core.any.type, nullable: true },
        beforeLinking,
        members: (type, name, kind) => this.membersOf(type, name, kind),
        bind,
      });
    }
    for (const actual of this.actualDeclarations) {
      if (!matched.has(actual)) this.error(actual.row, `actual ${actual.name} に対応する expect 宣言がありません。`);
    }
    this.commonActuals = matched;
  }

  // code-gauge-allow functionCognitiveComplexity -- Expected signature binding shares the scope and alias substitution across all declarations.
  // code-gauge-allow functionNcss -- Expected signature binding shares the scope and alias substitution across all declarations.
  private commonDeclarationBindings(): ExpectedDeclarationBindings {
    const scopes = new WeakMap<Scope, { contract: CommonClassContract; aliasParameters: Substitution }>();
    const enclosing = (scope: Scope): CommonClassContract | undefined =>
      scope.parent && scopes.get(scope.parent)?.contract;
    const scopeType = (scope: Scope, type: KType): KType => {
      const binding = scopes.get(scope) ?? (scope.parent && scopes.get(scope.parent));
      return binding ? substitute(type, binding.aliasParameters) : type;
    };
    const receiverType = (scope: Scope, type: TypeRef | undefined): KType | undefined =>
      type && scopeType(scope, this.resolveType(scope, type));
    const parameters = (
      scope: Scope,
      declared: ParameterDecl[],
      symbol: FunctionSymbol,
      isInline = false
    ): ParameterSymbol[] =>
      symbol.params.map((param, index) => {
        const declaration = declared[index];
        const type = receiverType(scope, declaration.type) ?? param.type;
        const expected = { ...param, type, hasDefault: false, ...inlineParameterFlags(declaration, type, isInline) };
        this.checkFunctionParameterModifiers(declaration, expected, isInline);
        return expected;
      });
    return {
      classifier: (declaration, classifier, type, scope) => {
        const parent = enclosing(scope);
        const contract = parent ? parent.nested.get(declaration.name) : this.commonContractOf(classifier);
        if (!contract) return;
        if (contract.annotationOrigin) {
          contract.annotationOrigin.scope = scope;
          this.checkMatchedOptInMarker(contract.annotationOrigin);
          this.checkMatchedOptInMarker(type.cls.annotationOrigin);
        }
        this.validateExpectedClassAnnotations(scope, declaration, contract);
        contract.annotations = this.declarationAnnotationEffects(scope, declaration.modifiers);
        contract.supertypes = this.implicitExpectedSupertypes(declaration, { ...type, commonContract: contract });
        const aliasParameters = classifier instanceof TypeAliasSymbol ? this.expectedAliasParameters(type) : new Map();
        scopes.set(scope, { contract, aliasParameters });
        if (parent) this.bindNestedContract(classifier, contract);
      },
      supertype: (type, scope) => {
        const visible = scopeType(scope, type);
        if (visible.kind === 'class') scopes.get(scope)?.contract.supertypes?.push(visible);
      },
      function: (declaration, symbol, scope) => {
        const { keywords } = declaration.modifiers;
        const contract = enclosing(scope);
        const inheritsModifier = (modifier: 'isOperator' | 'isInfix'): boolean =>
          keywords.has('override') && this.inheritsCommonModifier(symbol, contract, modifier);
        this.validateAnnotations(
          scope,
          declaration.modifiers,
          functionAnnotationSite(declaration, symbol.owner?.isInterface)
        );
        this.validateExpectedTypeParameters(scope, declaration.typeParameters);
        this.validateExpectedParameters(scope, declaration.params);
        this.bindCommonMember(
          symbol,
          {
            ...this.expectedMemberAnnotationEffects(scope, declaration.modifiers),
            isInline: keywords.has('inline'),
            params: parameters(scope, declaration.params, symbol, keywords.has('inline')),
            returnType: receiverType(scope, declaration.returnType) ?? this.unitType,
            extensionReceiver: receiverType(scope, declaration.receiver),
            visibility: visibilityOfKeywords(keywords),
            isOpen: keywords.has('open') || keywords.has('abstract') || symbol.owner?.isInterface === true,
            get isOperator() {
              return keywords.has('operator') || inheritsModifier('isOperator');
            },
            get isInfix() {
              return keywords.has('infix') || inheritsModifier('isInfix');
            },
          },
          contract
        );
      },
      property: (declaration, symbol, scope, expectedType) => {
        const { keywords } = declaration.modifiers;
        const visibility = visibilityOfKeywords(keywords);
        const annotationKeys = new Set<string>();
        this.validateAnnotations(
          scope,
          declaration.modifiers,
          {
            ...annotationSite(['PROPERTY'], ['property', 'get', ...(declaration.isVar ? ['set', 'setparam'] : [])]),
            synchronizedRestriction: synchronizedRestriction(declaration.modifiers, symbol.owner?.isInterface),
          },
          annotationKeys
        );
        this.validateAccessorAnnotations(scope, declaration, annotationKeys, symbol.owner?.isInterface);
        this.validateExpectedTypeParameters(scope, declaration.typeParameters);
        this.bindCommonMember(
          symbol,
          {
            ...this.expectedMemberAnnotationEffects(scope, propertyModifiers(declaration.modifiers)),
            setterOptInMarkers: this.setterOptInMarkers(scope, declaration),
            type: expectedType ? scopeType(scope, expectedType) : receiverType(scope, declaration.type),
            extensionReceiver: receiverType(scope, declaration.receiver),
            visibility,
            setterVisibility:
              (declaration.setter && writtenVisibility(declaration.setter.modifiers.keywords)) ?? visibility,
            isOpen: keywords.has('open') || keywords.has('abstract') || symbol.owner?.isInterface === true,
          },
          enclosing(scope)
        );
      },
      constructor: (declaration, symbol, scope) => {
        const contract = scopes.get(scope)?.contract;
        if (contract) {
          this.validateAnnotations(scope, declaration.modifiers, annotationSite(['CONSTRUCTOR']));
          this.validateExpectedParameters(scope, declaration.params);
          this.bindCommonMember(
            symbol,
            {
              ...this.expectedMemberAnnotationEffects(scope, declaration.modifiers),
              params: parameters(scope, declaration.params, symbol),
              visibility: visibilityOfKeywords(declaration.modifiers.keywords),
            },
            contract
          );
        }
      },
    };
  }

  private inheritsCommonModifier(
    member: FunctionSymbol,
    contract: CommonClassContract | undefined,
    modifier: 'isOperator' | 'isInfix'
  ): boolean {
    const parents = contract?.supertypes;
    if (!parents?.length || member.overridden.length === 0) return false;
    const implementations = new Set([...overriddenMembers(member)].map((base) => this.implementationMemberOf(base)));
    return parents.some((parent) =>
      this.membersOf<FunctionSymbol>(parent, member.name, 'function').some(
        ({ symbol }) => implementations.has(this.implementationMemberOf(symbol)) && symbol[modifier]
      )
    );
  }

  private checkMatchedOptInMarker(origin: ClassSymbol['annotationOrigin']): void {
    if (!origin?.annotations.length) return;
    this.pendingAnnotationChecks.push(() =>
      this.withAnnotationOrigin(origin, (scope, annotations) => {
        const marker = this.builtinAnnotation(scope, annotations, 'kotlin.RequiresOptIn');
        if (marker)
          this.error(marker.row, 'オプトインを要求するアノテーションには expect や actual を付けられません。');
      })
    );
  }

  protected withAnnotationOrigin<T>(
    origin: ClassSymbol['annotationOrigin'],
    read: (scope: Scope, annotations: Annotation[]) => T
  ): T | undefined {
    if (!origin) return undefined;
    const caller = this.file;
    this.file = origin.file;
    try {
      return read(origin.scope, origin.annotations);
    } finally {
      this.file = caller;
    }
  }

  private expectedAliasParameters(type: ClassType): Substitution {
    const parameters = new Map<TypeParameterSymbol, KType>();
    for (const [index, argument] of type.args.entries()) {
      if (argument.variance === 'inv' && argument.type.kind === 'param')
        parameters.set(argument.type.param, { kind: 'param', param: type.cls.typeParameters[index], nullable: false });
    }
    return parameters;
  }

  private validateExpectedClassAnnotations(scope: Scope, declaration: ClassDecl, contract: CommonClassContract): void {
    const { modifiers } = declaration;
    this.publishedApi(scope, modifiers, visibilityOfKeywords(modifiers.keywords));
    this.validateAnnotations(
      scope,
      modifiers,
      annotationSite(modifiers.keywords.has('annotation') ? ['ANNOTATION_CLASS', 'CLASS'] : ['CLASS'])
    );
    this.validateExpectedTypeParameters(scope, declaration.typeParameters);
    for (const entry of declaration.enumEntries)
      contract.enumEntries.set(entry.name, this.enumEntryAnnotationEffects(scope, entry.modifiers));
  }

  private enumEntryAnnotationEffects(scope: Scope, modifiers: Modifiers): DeclarationAnnotationEffects {
    this.validateAnnotations(scope, modifiers, annotationSite(['FIELD', 'PROPERTY'], ['field'], 'field'));
    return this.declarationAnnotationEffects(scope, modifiers);
  }

  private expectedMemberAnnotationEffects(
    scope: Scope,
    modifiers: Modifiers
  ): Pick<FunctionSymbol, 'deprecation' | 'optInMarkers' | 'isPublishedApi'> {
    return {
      ...this.declarationAnnotationEffects(scope, modifiers),
      isPublishedApi: this.publishedApi(scope, modifiers, visibilityOfKeywords(modifiers.keywords)),
    };
  }

  private declarationAnnotationEffects(scope: Scope, modifiers: Modifiers): DeclarationAnnotationEffects {
    return {
      deprecation: this.deprecationLevel(scope, modifiers),
      optInMarkers: this.optInMarkersOf(scope, modifiers.annotations),
    };
  }

  private validateExpectedTypeParameters(scope: Scope, parameters: TypeParameterDecl[]): void {
    for (const { annotations } of parameters)
      this.checkAnnotationAfterHeaders(scope, annotations, annotationSite(['TYPE_PARAMETER']));
  }

  private validateExpectedParameters(scope: Scope, parameters: ParameterDecl[]): void {
    for (const { modifiers } of parameters)
      this.validateAnnotations(scope, modifiers, annotationSite(['VALUE_PARAMETER'], ['param']));
  }

  private implicitExpectedSupertypes(declaration: ClassDecl, self: ClassType): ClassType[] {
    if (declaration.classKind === 'enum') return [classType(this.core.enum, [self])];
    if (!declaration.modifiers.keywords.has('annotation')) return [];
    const annotation = this.annotationSupertype();
    return annotation ? [annotation] : [];
  }

  private declareTypeAlias(decl: TypeAliasDecl, file: FileContext, outer: ClassEntry | undefined): TypeAliasSymbol {
    if (!outer && decl.modifiers.keywords.has('protected'))
      this.error(decl.row, 'トップレベルの型の別名に protected は付けられません。');
    const symbol = new TypeAliasSymbol(decl.name, decl.row, () => {
      const saved = this.file;
      this.file = file;
      try {
        const scope = new Scope(outer?.scope, undefined);
        scope.hidesOuterTypeParameters = true;
        const typeParameters = this.declareTypeParameters(scope, decl.typeParameters);
        for (const param of decl.typeParameters) {
          if (param.bounds.length > 0) this.error(param.row, '型の別名の型引数には、上限を書けません。');
          if (param.variance) this.error(param.row, '型の別名の型引数には、in・out を書けません。');
          if (param.isReified) this.error(param.row, '型の別名の型引数には、reified を付けられません。');
        }
        this.validateAnnotations(scope, decl.modifiers, annotationSite(['TYPEALIAS']));
        symbol.deprecation = this.deprecationLevel(scope, decl.modifiers);
        symbol.optInMarkers = this.optInMarkersOf(scope, decl.modifiers.annotations);
        const optIns = [...this.classOptIns(outer?.symbol), ...this.optInsOf(scope, decl.modifiers.annotations)];
        const expansion = this.withOptInScope(optIns, () =>
          this.resolveTypeAliasExpansion(scope, decl.type, typeParameters)
        );
        if (!file.isLibrary) {
          if (resolved(expansion).kind === 'param')
            this.error(decl.row, '型引数そのものには型の別名を付けられません。');
          const exposed = exposedAliasType(expansion, symbol.visibility, outer?.symbol);
          if (exposed)
            this.error(decl.row, `${symbol.name} の宣言には、公開範囲が狭い型 ${exposed.name} を使えません。`);
        }
        return { typeParameters, expansion };
      } finally {
        this.file = saved;
      }
    });
    symbol.visibility = visibilityOf(decl.modifiers);
    symbol.isLibrary = file.isLibrary;
    this.recordDeclaration(symbol, decl.modifiers, file, outer?.symbol);
    if (!file.isLibrary) this.typeAliasSymbols.push(symbol);
    this.recordAliasImportTarget(symbol, file, outer?.scope, decl.type);
    return symbol;
  }

  /**
   * Declares a class of a function body or of an object expression, whose scope is the body's, with the classes
   * nested in it, and resolves their headers, as the phases do for the file's classes.
   */
  protected declareClassInScope(
    decl: ClassDecl,
    scope: Scope,
    isAnonymous: boolean,
    beforeHeaders: (entries: ClassEntry[]) => void
  ): ClassEntry[] {
    const first = this.classEntries.length;
    const entry = this.declareClass(decl, this.file, undefined, undefined, scope);
    entry.symbol.isLocal = true;
    entry.symbol.isAnonymous = isAnonymous;
    entry.symbol.qualifiedName = decl.name;
    if (!isAnonymous) scope.classes.set(decl.name, entry.symbol);
    const entries = this.classEntries.slice(first);
    beforeHeaders(entries);
    for (const each of entries) this.recordDeclarationAnnotations(each.symbol, each.scope, each.decl.modifiers);
    this.checkTypeBoundsAfter(() => {
      this.declareClassHeaders(entries);
    });
    const order = this.classLinkOrder(entries);
    for (const each of entries) this.declareMembers(each);
    for (const each of entries) this.validateClassAnnotations(each);
    this.linkClasses(order);
    return entries;
  }

  private checkClassHeader(decl: ClassDecl, symbol: ClassSymbol): void {
    const params = decl.primaryConstructor?.params ?? [];
    this.rejectDuplicateNames(params);
    this.rejectMultipleVarargs(params, decl.primaryConstructor?.row ?? decl.row);
    if (symbol.isData && symbol.kind === 'class') {
      if (params.length === 0)
        this.error(decl.row, 'data class には、プロパティを1つ以上持つコンストラクタが要ります。');
      const plain = params.find((param) => !param.binding);
      if (plain)
        this.error(plain.row, `data class のコンストラクタの引数 ${plain.name} には、val か var を付けてください。`);
      const vararg = params.find((param) => param.modifiers.keywords.has('vararg'));
      if (vararg) this.error(vararg.row, 'data class の主コンストラクタには vararg を書けません。');
    }
    if (symbol.isData && (symbol.isOpen || symbol.isAbstract || symbol.isSealed)) {
      this.error(decl.row, 'data class は open・abstract・sealed にできません。');
    }
  }

  protected resolveImports(file: KotlinFile, context: FileContext, allowsAliasOwners = true): void {
    for (const declaration of file.imports) {
      if (declaration.isWildcard) {
        this.importWildcard(context, declaration, allowsAliasOwners);
        continue;
      }
      const { path } = declaration;
      const name = declaration.alias ?? (path.at(-1) as string);
      const qualified = path.join('.');
      const packageScope = this.packages.get(path.slice(0, -1).join('.'));
      const declared = packageScope?.classes.has(path.at(-1) as string) === true;
      if (isKnownLibraryAnnotation(qualified) && !declared) {
        this.importClassifier(context, name, qualified, declaration);
        continue;
      }
      if (packageScope) this.importFromPackage(context, packageScope, name, declaration);
      else this.importFromClass(context, name, declaration, allowsAliasOwners);
    }
  }

  private importWildcard(context: FileContext, { path, row }: Import, allowsAliasOwners: boolean): void {
    const name = path.join('.');
    if (!context.isLibrary && name === 'kotlin.jvm.functions') this.rejectImport(row, name);
    const isPackage = this.packages.has(name);
    const owner = isPackage ? undefined : this.findQualifiedClassifier(path, allowsAliasOwners, 'wildcard');
    if (owner) {
      const { cls, contract } = owner;
      if (cls.isObject) this.error(row, `object ${cls.name} からは、* で import できません。`);
      if (!owner.throughOrdinaryAlias) this.importNestedClassifiers(context, cls, contract);
      for (const { name: entry } of cls.enumEntries) {
        if (!contract || contract.enumEntries.has(entry))
          this.importEnumEntry(context, entry, { owner: cls, entry, contract }, 'wildcard');
      }
    } else if (isPackage || isKnownLibraryPackage(name)) {
      if (!context.starPackages.includes(name)) context.starPackages.push(name);
    } else if (allowsAliasOwners) this.rejectImport(row, name);
  }

  private importNestedClassifiers(
    context: FileContext,
    owner: ClassSymbol,
    contract: CommonClassContract | undefined
  ): void {
    for (const [name, symbol] of [...owner.nested, ...owner.typeAliases]) {
      const projected = contract?.nested.get(name);
      if (contract && !projected) continue;
      let candidates = context.starClassifiers.get(name);
      if (!candidates) context.starClassifiers.set(name, (candidates = []));
      if (!candidates.some((candidate) => candidate.symbol === symbol && candidate.contract === projected))
        candidates.push({ symbol, contract: projected });
    }
  }

  /** Imports a class, functions, or properties of a package by their name. */
  private importFromPackage(context: FileContext, packageScope: PackageScope, name: string, source: Import): void {
    const { path, row } = source;
    const original = path.at(-1) as string;
    const declared = packageScope.classes.get(original);
    const cls = declared && this.canName(declared) ? declared : undefined;
    const candidateAlias = packageScope.typeAliases.get(original);
    const alias = candidateAlias && this.canNameTypeAlias(undefined, candidateAlias) ? candidateAlias : undefined;
    const isVisible = (symbol: FunctionSymbol | PropertySymbol): boolean =>
      this.isDeclarationInFileScope(symbol) && this.isDeclarationInSourceSet(symbol);
    const functions = packageScope.functions.get(original)?.filter(isVisible);
    const properties = packageScope.properties.get(original)?.filter(isVisible);
    if (!cls && !alias && !functions?.length && !properties?.length) {
      if (this.membersDeclared) this.rejectImport(row, path.join('.'));
      return;
    }
    if (cls) this.importClassifier(context, name, cls, source);
    if (alias) this.importClassifier(context, name, alias, source);
    if (functions)
      context.importedFunctions.set(name, [...new Set([...(context.importedFunctions.get(name) ?? []), ...functions])]);
    if (properties)
      context.importedProperties.set(name, [
        ...new Set([...(context.importedProperties.get(name) ?? []), ...properties]),
      ]);
  }

  /** Imports a nested class or the members of an object, or a class by its qualified name. */
  // code-gauge-allow functionCognitiveComplexity -- Classifier, enum entry, and object member imports share the resolved owner and its common contract.
  private importFromClass(context: FileContext, name: string, source: Import, allowsAliasOwners: boolean): void {
    const { path, row } = source;
    const resolved = this.findQualifiedClassifier(path.slice(0, -1), allowsAliasOwners, 'qualifier');
    const original = path.at(-1) as string;
    if (!resolved) {
      const target = this.findQualifiedClassifier(path, allowsAliasOwners);
      if (target) this.importClassifier(context, name, target.cls, source, target.contract);
      else if (allowsAliasOwners) this.rejectImport(row, path.join('.'));
      return;
    }
    const { cls: owner, contract } = resolved;
    if (!contract || contract.nested.has(original)) {
      const nested = owner.nested.get(original) ?? owner.typeAliases.get(original);
      if (nested && (!(nested instanceof TypeAliasSymbol) || this.canNameTypeAlias(undefined, nested))) {
        this.importClassifier(context, name, nested, source, contract?.nested.get(original));
        return;
      }
    }
    if (
      owner.kind === 'enum' &&
      (!contract || contract.enumEntries.has(original)) &&
      owner.enumEntries.some((entry) => entry.name === original)
    ) {
      this.importEnumEntry(context, name, { owner, entry: original, contract }, 'explicit');
      return;
    }
    if (!owner.isLibrary && !this.membersDeclared) return;
    const scope = new Scope(undefined, undefined);
    this.checkNestedAccessible(scope, owner, row, contract);
    const members = (contract?.members ?? owner.members)
      .get(original)
      ?.filter((member) => this.isVisible(scope, member, undefined));
    if (!members?.length || !owner.isObject) this.rejectImport(row, path.join('.'));
    this.importObjectMembers(context, name, members);
  }

  private importClassifier(
    context: FileContext,
    name: string,
    symbol: Classifier | string,
    source: Import,
    contract?: CommonClassContract
  ): void {
    const previous = context.importedClassifiers.get(name);
    if (previous && previous.source !== source) this.error(source.row, `import 名 ${name} が重複しています。`);
    context.importedClassifiers.set(name, { symbol, source, contract });
  }

  private importEnumEntry(
    context: FileContext,
    name: string,
    binding: { owner: ClassSymbol; entry: string; contract?: CommonClassContract },
    level: 'explicit' | 'wildcard'
  ): void {
    let candidates = context.importedEnumEntries.get(name);
    if (!candidates) context.importedEnumEntries.set(name, (candidates = { explicit: [], wildcard: [] }));
    if (
      !candidates[level].some(
        (each) => each.owner === binding.owner && each.entry === binding.entry && each.contract === binding.contract
      )
    )
      candidates[level].push(binding);
  }

  /** Imports members of an object, such as `Delegates.observable`, as if they were top-level. */
  protected abstract importObjectMembers(context: FileContext, name: string, members: MemberSymbol[]): void;

  /**
   * The type a parameter's value has inside its function, constructor, or property: for a `vararg`, the array of its
   * elements, which callers pass one by one.
   */
  protected parameterValueType(param: ParameterSymbol): KType {
    return param.isVararg ? this.varargType(param.type) : param.type;
  }

  private rejectImport(row: number, path: string): never {
    this.rejectUnavailableLibraryReference(path, row);
    return this.error(row, unavailableMessage(describeUnavailableImport(path)));
  }

  // Phase 2: headers.

  /** Rejects reified on a class's type parameters, which kotlinc allows only on inline functions'. */
  private rejectReifiedClassParameters(decls: TypeParameterDecl[]): void {
    const reified = decls.find((decl) => decl.isReified);
    if (reified) this.error(reified.row, 'reified な型引数は、インライン関数にだけ書けます。');
  }

  protected declareTypeParameters(scope: Scope, decls: TypeParameterDecl[]): TypeParameterSymbol[] {
    const params = this.registerTypeParameters(scope, decls);
    this.resolveParameterBounds(scope, decls, params);
    return params;
  }

  private registerTypeParameters(scope: Scope, decls: TypeParameterDecl[]): TypeParameterSymbol[] {
    this.rejectDuplicateNames(decls);
    return decls.map((decl) => {
      const param = new TypeParameterSymbol(decl.name, decl.variance ?? 'inv', decl.isReified, decl.onlyInputTypes);
      scope.typeParameters.set(decl.name, param);
      return param;
    });
  }

  private resolveParameterBounds(scope: Scope, decls: TypeParameterDecl[], params: TypeParameterSymbol[]): void {
    for (const decl of decls)
      this.checkAnnotationAfterHeaders(scope, decl.annotations, annotationSite(['TYPE_PARAMETER']));
    // A bound may mention its own parameter, as `T : Enum<T>`, whose bounds the check needs, so it checks after all.
    this.checkTypeBoundsAfter(() => {
      for (const [index, decl] of decls.entries()) {
        params[index].bounds = decl.bounds.map((bound) => this.resolveType(scope, bound));
      }
      const cycle = cyclicTypeBoundIndex(params);
      if (cycle !== -1) this.error(decls[cycle].row, '型引数の上限に循環があります。');
      for (const [index, param] of params.entries()) this.validateParameterBounds(param, decls[index]);
    });
  }

  private validateParameterBounds(param: TypeParameterSymbol, decl: TypeParameterDecl): void {
    const seen = new Set<ClassSymbol | TypeParameterSymbol | string>();
    let hasClass = false;
    for (const [index, bound] of param.bounds.entries()) {
      const { row } = decl.bounds[index];
      const classifier = boundClassifier(bound);
      if (seen.has(classifier)) this.error(row, `型引数 ${param.name} に同じ上限が2回書かれています。`);
      seen.add(classifier);
      if (!this.file.isLibrary && bound.kind === 'param' && param.bounds.length > 1)
        this.error(row, '別の型引数を上限にするときは、他の上限を指定できません。');
      if (bound.kind === 'nothing' || (bound.kind === 'class' && !bound.cls.isInterface)) {
        if (hasClass) this.error(row, '型引数の上限に指定できるクラスは1つだけです。');
        hasClass = true;
      }
    }
    if (param.bounds.length > 1)
      this.checkWhenBoundsAreKnown(() => {
        const conflict = conflictingSupertypeClassifier(param.bounds);
        if (conflict) this.error(decl.row, `型引数 ${param.name} の上限で、${conflict.name} の型引数が一致しません。`);
      });
  }

  /** Resolves the supertypes and members' signatures of every class, and declares the top-level functions and properties. */
  protected declareHeaders(files: { file: KotlinFile; context: FileContext }[]): ClassEntry[] {
    this.membersDeclared = false;
    const classOrder = this.checkTypeBoundsAfter(() => this.resolveClassHierarchy());
    for (const alias of this.typeAliasSymbols) this.typeAliasExpansion(alias, alias.row);
    for (const entry of this.classEntries) {
      this.file = entry.file;
      this.declareMembers(entry);
    }
    for (const entry of this.classEntries) {
      this.file = entry.file;
      this.validateClassAnnotations(entry);
    }
    for (const { file, context } of files) {
      this.file = context;
      const packageScope = this.packageScope(context.packageName);
      const fileScope = new Scope(undefined, undefined);
      for (const declaration of file.declarations) this.declareTopLevel(declaration, fileScope, context, packageScope);
    }
    this.membersDeclared = true;
    return classOrder;
  }

  protected validatePendingAnnotations(): void {
    for (const check of this.pendingAnnotationChecks.splice(0)) check();
    this.validatePendingCommonClassifierUses();
  }

  protected validateAnnotations(scope: Scope, modifiers: Modifiers, site: AnnotationSite, seen?: Set<string>): void {
    this.checkAnnotationAfterHeaders(scope, modifiers.annotations, site, seen);
  }

  protected checkAnnotationAfterHeaders(
    scope: Scope,
    annotations: Annotation[],
    site: AnnotationSite,
    seen?: Set<string>
  ): void {
    if (this.file.isLibrary || annotations.length === 0) return;
    if (this.membersDeclared) {
      this.checkAnnotations(scope, annotations, site, seen);
      return;
    }
    this.pendingAnnotationChecks.push(
      this.preserveSourceContext(() => this.checkAnnotations(scope, annotations, site, seen))
    );
  }

  private resolveClassHierarchy(): ClassEntry[] {
    for (const { file, symbol, scope, decl } of this.classEntries) {
      this.file = file;
      this.recordDeclarationAnnotations(symbol, scope, decl.modifiers);
    }
    this.declareClassHeaders(this.classEntries);
    return this.classLinkOrder();
  }

  private declareClassHeaders(entries: ClassEntry[]): void {
    for (const entry of entries) {
      this.file = entry.file;
      this.rejectReifiedClassParameters(entry.decl.typeParameters);
      entry.symbol.typeParameters = this.registerTypeParameters(entry.scope, entry.decl.typeParameters);
    }
    for (const { file, symbol, scope, decl } of entries) {
      this.file = file;
      symbol.optInMarkers = this.optInMarkersOf(scope, decl.modifiers.annotations);
      symbol.optIns = this.optInsOf(scope, decl.modifiers.annotations);
    }
    const pending = new Set(entries);
    const resolving = new Set<ClassEntry>();
    const findingParent = new Set<ClassEntry>();
    const resolveHierarchy = (entry: ClassEntry | undefined): void => {
      if (!entry) return;
      if (!pending.delete(entry)) {
        if (resolving.has(entry) && !findingParent.has(entry)) {
          findingParent.add(entry);
          try {
            this.file = entry.file;
            const parent = entry.symbol.superclassSymbol ?? this.superclassClassifier(entry);
            if (parent) {
              entry.symbol.pendingSuperclass = parent;
              resolveHierarchy(this.entryOfClass.get(parent));
            }
          } finally {
            findingParent.delete(entry);
          }
        }
        return;
      }
      resolving.add(entry);
      resolveHierarchy(entry.outer);
      this.file = entry.file;
      try {
        this.declareSupertypes(entry);
      } finally {
        resolving.delete(entry);
        entry.symbol.pendingSuperclass = undefined;
      }
      const parent = entry.symbol.superclass?.cls;
      if (parent) resolveHierarchy(this.entryOfClass.get(parent));
    };
    const previous = this.prepareAliasOwnerHierarchy;
    const lexicalOptIns = this.currentOptIns;
    this.prepareAliasOwnerHierarchy = (owner) => {
      const file = this.file;
      try {
        this.withOptInScope(lexicalOptIns, () => resolveHierarchy(this.entryOfClass.get(owner)));
      } finally {
        this.file = file;
      }
    };
    try {
      for (const entry of entries) {
        resolveHierarchy(entry.outer);
        this.file = entry.file;
        this.withOptIns(this.classOptIns(entry.symbol), () =>
          this.resolveParameterBounds(entry.scope, entry.decl.typeParameters, entry.symbol.typeParameters)
        );
      }
      for (const entry of entries) resolveHierarchy(entry);
    } finally {
      this.prepareAliasOwnerHierarchy = previous;
    }
  }

  private superclassClassifier(entry: ClassEntry): ClassSymbol | undefined {
    for (const { kind, type } of entry.decl.supers) {
      if (kind === 'delegated' || type.kind !== 'named') continue;
      const cls = this.findScopedClass(
        entry.scope,
        type.parts.map(({ name }) => name)
      );
      if (cls && !cls.isInterface) return cls;
    }
    return undefined;
  }

  private classLinkOrder(entries = this.classEntries): ClassEntry[] {
    const included = new Set(entries);
    const ordered: ClassEntry[] = [];
    const done = new Set<ClassEntry>();
    const active = new Set<ClassEntry>();
    const visit = (entry: ClassEntry): void => {
      if (done.has(entry)) return;
      if (active.has(entry)) {
        this.file = entry.file;
        this.error(entry.decl.row, `${entry.symbol.name} の継承関係が循環しています。`);
      }
      active.add(entry);
      if (entry.outer && included.has(entry.outer)) visit(entry.outer);
      for (const { cls } of entry.symbol.supertypes) {
        const parent = this.entryOfClass.get(cls);
        if (parent && included.has(parent)) visit(parent);
      }
      active.delete(entry);
      done.add(entry);
      ordered.push(entry);
    };
    for (const entry of entries) visit(entry);
    return ordered;
  }

  private declareTopLevel(
    declaration: Declaration,
    fileScope: Scope,
    context: FileContext,
    packageScope: PackageScope
  ): void {
    const checks = !context.isLibrary;
    if (declaration.kind === 'function') {
      const entry = this.declareFunction(declaration, fileScope, undefined, context);
      const { symbol } = entry;
      if (checks) {
        const existing = (packageScope.functions.get(symbol.name) ?? []).filter(
          (other) => this.conflictsAcrossFiles(symbol, other) && !this.deferMainOverload(entry, other)
        );
        this.checkDuplicateFunction(existing, symbol, declaration.row);
      }
      packageScope.addFunction(symbol);
    } else if (declaration.kind === 'property') {
      const { symbol } = this.declareProperty(declaration, fileScope, undefined, context);
      const isDuplicate = packageScope.properties
        .get(symbol.name)
        ?.some(
          (other) =>
            this.conflictsAcrossFiles(symbol, other) && matchingReceiverSubstitution(other, symbol) !== undefined
        );
      if (checks && isDuplicate) this.error(declaration.row, `プロパティ ${declaration.name} が2回宣言されています。`);
      packageScope.addProperty(symbol);
    } else if (declaration.kind === 'destructuring') {
      this.error(declaration.row, '分解宣言は、関数の中の変数にだけ使えます。');
    }
  }

  private deferMainOverload(entry: FunctionEntry, other: FunctionSymbol): boolean {
    const { symbol } = entry;
    if (other.isLibrary || this.declarationsShareFile(symbol, other)) return false;
    if (!this.hasMainParameters(symbol) || !this.hasMainParameters(other)) return false;
    this.mainOverloads.push({ entry, other });
    return true;
  }

  protected validateMainOverloads(): void {
    for (const { entry, other } of this.mainOverloads) {
      if (this.isJvmMain(entry.symbol) && this.isJvmMain(other)) continue;
      this.file = entry.file;
      this.checkDuplicateFunction([other], entry.symbol, entry.decl.row);
    }
  }

  protected isJvmMain(symbol: FunctionSymbol): boolean {
    return this.hasMainParameters(symbol) && isNonNullClass(symbol.returnType, this.core.unit);
  }

  private hasMainParameters(symbol: FunctionSymbol): boolean {
    return (
      symbol.name === 'main' &&
      !symbol.extensionReceiver &&
      symbol.typeParameters.length === 0 &&
      (symbol.params.length === 0 ||
        (symbol.visibility !== 'private' &&
          symbol.params.length === 1 &&
          jvmParameterDescriptor(this.core, symbol.params[0]) === '[Ljava/lang/String;'))
    );
  }

  private conflictsAcrossFiles(
    first: FunctionSymbol | PropertySymbol,
    second: FunctionSymbol | PropertySymbol
  ): boolean {
    return (
      first.visibility !== 'private' || second.visibility !== 'private' || this.declarationsShareFile(first, second)
    );
  }

  /**
   * Checks a class's annotations once every class has its members, as an annotation's arguments go to the constructor
   * of an annotation class, which may come later in the program.
   */
  private validateClassAnnotations(entry: ClassEntry): void {
    const { symbol } = entry;
    const site = annotationSite(symbol.isAnnotation ? ['ANNOTATION_CLASS', 'CLASS'] : ['CLASS']);
    this.withOptIns(this.classOptIns(symbol), () => this.validateAnnotations(entry.scope, entry.decl.modifiers, site));
  }

  private declareSupertypes(entry: ClassEntry): void {
    const { symbol } = entry;
    if (!entry.file.isLibrary) this.checkValueClassAnnotation(entry);
    this.withOptIns(this.classOptIns(symbol), () => this.declareSupertypesOpted(entry));
  }

  private checkValueClassAnnotation({ decl, scope, symbol }: ClassEntry): void {
    const marker = this.builtinAnnotation(scope, decl.modifiers.annotations, 'kotlin.jvm.JvmInline');
    if (symbol.isValue && !decl.modifiers.keywords.has('inline') && !marker)
      this.error(decl.row, 'value class には @JvmInline を付けてください。');
    if (marker && !symbol.isValue) this.error(marker.row, '@JvmInline は value class にだけ付けられます。');
  }

  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private declareSupertypesOpted(entry: ClassEntry): void {
    const { symbol } = entry;
    for (const spec of entry.decl.supers) {
      if (spec.kind === 'delegated' && symbol.isInterface)
        this.error(spec.row, 'インターフェースの宣言では、委譲（by）を使えません。');
      const written = this.resolveType(entry.scope, spec.type);
      this.checkVariance(symbol, written, 'out', spec.row);
      const type = written.kind === 'function' ? this.functionInterfaceType(written, spec.row) : (written as ClassType);
      if (type.kind !== 'class') this.error(spec.row, '親にはクラスかインターフェースを書いてください。');
      if (type.nullable) this.error(spec.row, '親には null かもしれない型を書けません。');
      if (type.args.some(({ variance }) => variance !== 'inv'))
        this.error(spec.row, '親の型引数に in・out・* は直接書けません。');
      if (type.cls.isInterface) this.declareInterface(entry, spec, type, written);
      else if (symbol.kind === 'enum' && !entry.file.isLibrary)
        this.error(spec.row, 'enum class は、ほかのクラスを継承できません。');
      else this.declareSuperclass(entry, spec, type);
    }
    if (symbol.isAnnotation) this.declareAnnotationSupertype(entry);
    for (const [index, enumEntry] of entry.decl.enumEntries.entries())
      symbol.enumEntries[index].annotations = this.enumEntryAnnotationEffects(entry.scope, enumEntry.modifiers);
    if (symbol.kind === 'enum') symbol.superclass = classType(this.core.enum, [symbol.type]);
    if (!symbol.superclass && !symbol.isInterface && symbol !== this.core?.any)
      symbol.superclass = this.core ? anyType() : undefined;
  }

  /** An annotation class implements `kotlin.Annotation` and nothing else, and holds only its parameters. */
  private declareAnnotationSupertype(entry: ClassEntry): void {
    const { symbol, decl } = entry;
    if (decl.classKind !== 'class') this.error(decl.row, 'annotation 修飾子は、クラスにだけ付けられます。');
    if (decl.supers.length > 0) this.error(decl.supers[0].row, 'アノテーションクラスは、ほかの型を継承できません。');
    if (decl.typeParameters.length > 0 && !entry.file.isLibrary)
      this.unavailable(decl.row, '型引数を持つアノテーションクラス');
    for (const member of decl.members) {
      if (member.kind === 'class') continue;
      this.error(member.row, 'アノテーションクラスの本体には、入れ子のクラスと companion object だけを書けます。');
    }
    for (const param of decl.primaryConstructor?.params ?? []) {
      if (param.binding !== 'val') this.error(param.row, 'アノテーションクラスの引数には val を付けてください。');
    }
    const annotation = this.annotationSupertype();
    if (annotation) symbol.interfaces.push(annotation);
  }

  private annotationSupertype(): ClassType | undefined {
    return this.findQualifiedClass(['kotlin', 'Annotation'])?.type;
  }

  /** The `FunctionN` interface that a function type written as a supertype stands for. */
  private functionInterfaceType(type: FunctionType, row: number): ClassType {
    if (type.nullable) this.error(row, '親には null かもしれない型を書けません。');
    if (type.receiver) this.error(row, '拡張関数型は、親に書けません。');
    if (type.isSuspend) this.unavailable(row, 'suspend 関数型の継承');
    const found = functionInterfaceOf(type);
    if (!found) this.error(row, '引数が多すぎる関数型は、親に書けません。');
    if (type.hasImmediateProjections) this.error(row, '親の型引数に in・out・* は直接書けません。');
    return found;
  }

  private declareInterface(entry: ClassEntry, spec: SuperSpec, type: ClassType, expressionType: KType): void {
    const { symbol } = entry;
    const parent = type.cls;
    if (spec.kind === 'constructorCall')
      this.error(spec.row, `インターフェース ${parent.name} にはコンストラクタがないので、() を付けられません。`);
    if (symbol.interfaces.some((existing) => existing.cls === parent))
      this.error(spec.row, `${parent.name} が2回書かれています。`);
    symbol.interfaces.push(type);
    if (parent.isSealed) this.declareSealedCase(symbol, parent, spec, 'sealed interface');
    if (spec.kind === 'delegated') entry.delegateFields.push({ type, expressionType, slot: -1, spec });
  }

  private declareSuperclass(entry: ClassEntry, spec: SuperSpec, type: ClassType): void {
    const { symbol, decl } = entry;
    const parent = type.cls;
    if (spec.kind === 'delegated') this.error(spec.row, '委譲（by）できるのはインターフェースだけです。');
    if (symbol.superclass) this.error(spec.row, '親のクラスは1つだけ書けます。');
    if (symbol.isInterface) this.error(spec.row, 'インターフェースの親にはインターフェースだけを書けます。');
    if (symbol.kind !== 'enumEntry') this.checkInheritable(type, spec.row);
    if (parent.isInner) this.unavailable(spec.row, 'inner クラスの継承');
    if (
      symbol.kind !== 'enumEntry' &&
      spec.kind === 'type' &&
      !symbol.isInterface &&
      // A class of the program has its primary constructor, which phase 2 declares only after the supertypes.
      (parent.constructors.length > 0 || !parent.isLibrary) &&
      (decl.primaryConstructor !== undefined || !this.hasSecondaryConstructors(decl))
    ) {
      this.error(spec.row, `${parent.name} の後に、コンストラクタを呼ぶ () を書いてください。`);
    }
    // Without a primary constructor, each constructor(...) calls the superclass's, as kotlinc requires.
    if (spec.kind === 'constructorCall' && decl.primaryConstructor === undefined && this.hasSecondaryConstructors(decl))
      this.error(
        spec.row,
        `主コンストラクタのないクラスでは、${parent.name} のコンストラクタを constructor(...) の : super(...) で呼んでください。`
      );
    if (parent.isSealed) this.declareSealedCase(symbol, parent, spec, 'sealed class');
    symbol.superclass = type;
  }

  private checkInheritable({ cls: parent, commonContract }: ClassType, row: number): void {
    const inherits = commonContract?.isInheritable ?? parent.isInheritable;
    if (!inherits && !parent.isLibrary) this.error(row, `クラス ${parent.name} は open ではないので、継承できません。`);
    if (!inherits && parent.isLibrary && parent !== this.core.any)
      this.error(row, `クラス ${parent.name} は継承できません。`);
    if (parent.isObject || parent.kind === 'enum') this.error(row, `${parent.name} は継承できません。`);
  }

  private declareSealedCase(symbol: ClassSymbol, parent: ClassSymbol, spec: SuperSpec, what: string): void {
    const root = this.entryOfClass.get(parent)?.file;
    const child = this.entryOfClass.get(symbol)?.file ?? this.file;
    const differentSourceSet = root?.sourceSet !== child.sourceSet && !this.commonContractOf(parent);
    if (
      symbol.isLocal ||
      parent.isLibrary !== symbol.isLibrary ||
      root?.packageName !== child.packageName ||
      differentSourceSet
    )
      this.error(spec.row, `${what} ${parent.name} は継承できません。`);
    parent.sealedSubclasses.push(symbol);
  }

  private hasSecondaryConstructors(decl: ClassDecl): boolean {
    return decl.members.some((member) => member.kind === 'constructor');
  }

  private declareMembers(entry: ClassEntry): void {
    if (!entry.file.isLibrary && entry.symbol.isSubclassOf(this.core.throwable)) {
      for (let cls: ClassSymbol | undefined = entry.symbol; cls; cls = cls.isInner ? cls.outer : undefined) {
        if (cls.typeParameters.length > 0)
          this.error(
            entry.decl.row,
            'Throwable を継承するクラスと、その inner クラスを囲むクラスには、型引数を宣言できません。'
          );
      }
    }
    this.withOptIns(this.classOptIns(entry.symbol), () => this.declareMembersOpted(entry));
  }

  private declareMembersOpted(entry: ClassEntry): void {
    const { symbol, decl } = entry;
    const usesConsistentCopyVisibility = this.usesConsistentCopyVisibility(entry);
    const primary = decl.primaryConstructor;
    if (primary && symbol.isObject) this.error(decl.row, 'object にはコンストラクタを書けません。');
    if (primary && symbol.isInterface) this.error(decl.row, 'インターフェースにはコンストラクタを書けません。');
    if (!symbol.isInterface && !symbol.isObject) {
      const constructorSymbol = this.declarePrimaryConstructor(entry);
      for (const [index, param] of (primary?.params ?? []).entries()) {
        this.declareParameterProperty(entry, param, this.parameterValueType(constructorSymbol.params[index]), index);
      }
    }
    for (const member of decl.members) this.declareMember(entry, member);
    if (symbol.isValue) this.checkValueClassStorage(entry);
    if (
      symbol.isAnnotation ||
      symbol.isData ||
      symbol.isValue ||
      (symbol.isObject && decl.modifiers.keywords.has('data'))
    )
      this.declareDataMembers(entry, usesConsistentCopyVisibility);
  }

  private usesConsistentCopyVisibility({ decl, scope, symbol }: ClassEntry): boolean {
    const { annotations } = decl.modifiers;
    const consistent = this.builtinAnnotation(scope, annotations, 'kotlin.ConsistentCopyVisibility');
    const exposed = this.builtinAnnotation(scope, annotations, 'kotlin.ExposedCopyVisibility');
    const marker = consistent ?? exposed;
    if (!marker) return false;
    if (symbol.kind !== 'class' || !symbol.isData)
      this.error(marker.row, `@${marker.name} は data class にだけ付けられます。`);
    if (consistent && exposed)
      this.error(exposed.row, '@ConsistentCopyVisibility と @ExposedCopyVisibility は同時に使えません。');
    return consistent !== undefined;
  }

  /**
   * A value class stores exactly its constructor's one `val`, as kotlinc requires; `validatePropertyStorage` rejects
   * body properties with backing fields once their accessors show whether they use `field`.
   */
  private checkValueClassStorage(entry: ClassEntry): void {
    const [stored] = entry.parameterProperties;
    if (!stored || entry.decl.primaryConstructor?.params.length !== 1)
      this.error(entry.decl.row, 'value class には、プロパティを1つだけ持つコンストラクタが要ります。');
    if (stored.param.binding === 'var') this.error(stored.param.row, 'value class のプロパティは val にしてください。');
    for (const member of entry.decl.members) {
      if (member.kind === 'property' && member.delegate)
        this.error(member.row, 'value class には、値を保持するプロパティを追加できません。');
    }
  }

  private declarePrimaryConstructor(entry: ClassEntry): FunctionSymbol {
    const { symbol, decl, scope } = entry;
    const primary = decl.primaryConstructor;
    if (primary) this.validateAnnotations(scope, primary.modifiers, annotationSite(['CONSTRUCTOR']));
    const constructorSymbol = this.newConstructor(entry, primary?.row ?? decl.row, decl, primary?.modifiers);
    constructorSymbol.isImplicitPrimaryConstructor = !primary;
    const ctorScope = this.constructorParameterScope(scope, constructorSymbol, primary?.modifiers);
    constructorSymbol.params = this.withOptIns(constructorSymbol.optIns, () =>
      (primary?.params ?? []).map((param) => {
        const parameter = this.declareParameter(ctorScope, param);
        if (symbol.isAnnotation && !entry.file.isLibrary) this.checkAnnotationParameter(parameter.type, param.row);
        return parameter;
      })
    );
    // An external class of the library has only the constructors it declares: the natives make the others' instances,
    // as `EmptyList`'s, which a program cannot create.
    const isExternal = entry.file.isLibrary && decl.modifiers.keywords.has('external');
    if (!(primary === undefined && (this.hasSecondaryConstructors(decl) || (entry.file.isLibrary && isExternal)))) {
      symbol.constructors.push(constructorSymbol);
    }
    entry.constructorSymbol = constructorSymbol;
    return constructorSymbol;
  }

  private constructorVisibility(cls: ClassSymbol, modifiers: Modifiers | undefined, row: number): Visibility {
    const written = modifiers && writtenVisibility(modifiers.keywords);
    if (cls.kind === 'enum') {
      if (written && written !== 'private') this.error(row, 'enum のコンストラクタは private にしてください。');
      return 'private';
    }
    if (cls.isSealed) {
      if (written && written !== 'private' && written !== 'protected')
        this.error(row, 'sealed class のコンストラクタは private か protected にしてください。');
      return written ?? 'protected';
    }
    return written ?? 'public';
  }

  private checkAnnotationParameter(type: KType, row: number): void {
    const actual = resolved(type);
    if (isNullable(actual)) this.error(row, 'アノテーションの引数の型は null を許容できません。');
    if (actual.kind === 'class') {
      const { cls } = actual;
      if (this.core.primitives.has(cls) || cls === this.core.boolean || this.isAnnotationReferenceType(actual)) return;
      const element = actual.args[0];
      if (cls === this.core.array && element?.variance === 'inv' && this.isAnnotationReferenceType(element.type))
        return;
      if (
        cls.isLibrary &&
        /^kotlin\.(?:U?Byte|U?Short|U?Int|U?Long|Float|Double|Boolean|Char)Array$/.test(cls.kotlinName)
      )
        return;
    }
    this.error(row, 'アノテーションの引数には、この型を使えません。');
  }

  private isAnnotationReferenceType(type: KType): boolean {
    const actual = resolved(type);
    if (actual.kind !== 'class' || actual.nullable) return false;
    const { cls } = actual;
    return (
      cls === this.core.string ||
      cls.isAnnotation ||
      cls.kind === 'enum' ||
      (cls.isLibrary && cls.kotlinName === 'kotlin.reflect.KClass')
    );
  }

  /** The property that a primary constructor's parameter declares with `val` or `var`. */
  private declareParameterProperty(entry: ClassEntry, param: ClassParameterDecl, type: KType, index: number): void {
    const { symbol } = entry;
    if (!param.binding) {
      if (param.modifiers.keywords.has('override') || param.modifiers.keywords.has('open')) {
        this.error(param.row, 'val か var を付けていない引数には、override や open を付けられません。');
      }
      return;
    }
    const property = new PropertySymbol(param.name);
    property.owner = symbol;
    property.type = type;
    this.notePropertyForCallResolution(property);
    property.isVar = param.binding === 'var';
    this.applyMemberModifiers(property, param.modifiers, symbol);
    property.setterVisibility = property.visibility;
    this.recordDeclarationAnnotations(property, entry.scope, param.modifiers);
    const { annotations } = propertyModifiers(param.modifiers);
    property.optInMarkers = this.optInMarkersOf(entry.scope, annotations);
    property.optIns = this.optInsOf(entry.scope, annotations);
    property.setterOptInMarkers = this.optInMarkersOf(
      entry.scope,
      param.modifiers.annotations.filter(({ useSiteTarget }) => useSiteTarget === 'set')
    );
    property.row = param.row;
    property.isLibrary = entry.file.isLibrary;
    this.checkPropertyVariance(property);
    symbol.addMember(property);
    entry.parameterProperties.push({ param, symbol: property, index });
  }

  protected notePropertyForCallResolution(property: PropertySymbol): void {
    this.propertyNames.add(property.name);
    const type = property.type && resolved(property.type);
    if (type?.kind === 'function' && type.isSuspend) this.suspendFunctionNames.add(property.name);
    if (!type && !this.file.isLibrary) this.inferredPropertyNames.add(property.name);
  }

  private declareMember(entry: ClassEntry, member: MemberDecl): void {
    switch (member.kind) {
      case 'function': {
        const functionEntry = this.declareFunction(member, entry.scope, entry, entry.file);
        this.checkDuplicateFunction(
          entry.symbol.members
            .get(member.name)
            ?.filter((existing): existing is FunctionSymbol => existing.kind === 'function') ?? [],
          functionEntry.symbol,
          member.row
        );
        entry.symbol.addMember(functionEntry.symbol);
        break;
      }
      case 'property': {
        const propertyEntry = this.declareProperty(member, entry.scope, entry, entry.file);
        const { extensionReceiver } = propertyEntry.symbol;
        const isDuplicate = entry.symbol.members
          .get(member.name)
          ?.some(
            (existing) =>
              existing.kind === 'property' &&
              (existing.extensionReceiver === undefined) === (extensionReceiver === undefined) &&
              (!existing.extensionReceiver ||
                !extensionReceiver ||
                isSameType(existing.extensionReceiver, extensionReceiver))
          );
        if (isDuplicate) this.error(member.row, `プロパティ ${member.name} が2回宣言されています。`);
        entry.symbol.addMember(propertyEntry.symbol);
        break;
      }
      case 'constructor': {
        if (entry.file.isLibrary && member.modifiers.keywords.has('external'))
          this.declareNativeConstructor(entry, member);
        else this.declareSecondaryConstructor(entry, member);
        break;
      }
      default: {
        break;
      }
    }
  }

  /** A constructor written as `constructor(...)`, which delegates to another constructor before its body runs. */
  private declareSecondaryConstructor(entry: ClassEntry, member: SecondaryConstructorDecl): void {
    const { symbol: cls } = entry;
    if (cls.isInterface || cls.isObject) this.error(member.row, `${cls.name} にはコンストラクタを書けません。`);
    if (cls.isAnnotation) this.error(member.row, 'アノテーションクラスにはコンストラクタを書けません。');
    this.validateAnnotations(entry.scope, member.modifiers, annotationSite(['CONSTRUCTOR']));
    const ctor = this.newConstructor(entry, member.row, member, member.modifiers);
    const scope = this.constructorParameterScope(entry.scope, ctor, member.modifiers);
    this.rejectDuplicateNames(member.params);
    this.rejectMultipleVarargs(member.params, member.row);
    ctor.params = this.withOptIns(ctor.optIns, () =>
      member.params.map((param) => {
        const parameter = this.declareParameter(scope, param);
        this.checkFunctionParameterModifiers(param, parameter, false);
        return parameter;
      })
    );
    this.checkDuplicateFunction(cls.constructors, ctor, member.row);
    if (!member.delegation && entry.decl.primaryConstructor)
      this.error(member.row, '主コンストラクタがあるクラスでは、: this(...) で主コンストラクタに委譲してください。');
    // An enum's constructors call Enum's, which only its constants' declarations give the arguments of.
    if (member.delegation?.kind === 'super' && cls.kind === 'enum')
      this.error(member.delegation.row, 'enum のコンストラクタからは super(...) を呼べません。');
    if (member.delegation?.kind === 'super' && entry.decl.primaryConstructor)
      this.error(member.row, '主コンストラクタがあるクラスでは、: this(...) で委譲してください。');
    cls.constructors.push(ctor);
    entry.secondaryConstructors.push({ decl: member, symbol: ctor });
  }

  private constructorParameterScope(ownerScope: Scope, ctor: FunctionSymbol, modifiers: Modifiers | undefined): Scope {
    const scope = new Scope(ownerScope, undefined);
    scope.isConstructorHeader = true;
    if (modifiers) this.recordConstructorAnnotations(ctor, scope, modifiers);
    return scope;
  }

  private recordConstructorAnnotations(symbol: FunctionSymbol, scope: Scope, modifiers: Modifiers): void {
    this.recordDeclarationAnnotations(symbol, scope, modifiers);
    symbol.optIns = this.optInsOf(scope, modifiers.annotations);
    symbol.optInMarkers = this.optInMarkersOf(scope, modifiers.annotations);
  }

  private newConstructor(
    { symbol, file }: ClassEntry,
    row: number,
    header: Pick<ClassDecl, 'row' | 'headerEndRow'>,
    modifiers: Modifiers | undefined
  ): FunctionSymbol {
    const constructor = new FunctionSymbol(symbol.name);
    constructor.isConstructor = true;
    constructor.owner = symbol;
    constructor.row = row;
    constructor.isLibrary = file.isLibrary;
    constructor.isAtomic = !file.isLibrary && this.claimAtomicRange(header.row, header.headerEndRow);
    constructor.returnType = this.core.unit.type;
    constructor.visibility = this.constructorVisibility(symbol, modifiers, row);
    return constructor;
  }

  /** A constructor of a library class that a native implements, which initializes the instance `invoke` creates. */
  // code-gauge-allow functionNcss -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private declareNativeConstructor(entry: ClassEntry, member: Extract<MemberDecl, { kind: 'constructor' }>): void {
    const { symbol: cls } = entry;
    const ctor = new FunctionSymbol(cls.name);
    ctor.isConstructor = true;
    ctor.owner = cls;
    ctor.isLibrary = true;
    ctor.returnType = this.core.unit.type;
    ctor.visibility = visibilityOf(member.modifiers);
    const scope = new Scope(entry.scope, undefined);
    ctor.params = member.params.map((param) => this.declareParameter(scope, param));
    const key = `${cls.kotlinName}.<init>(${member.params.map(nativeParameterText).join(', ')})`;
    const native = this.natives.get(key);
    if (!native) {
      this.missingNatives.push(key);
      return;
    }
    const defaults = member.params.map((param, index) => {
      const value = param.defaultValue;
      if (!value) return;
      const context = new FunctionContext(undefined, false, '<init>', true, undefined);
      const compiled = this.compileExpression(new Scope(scope, context), context, value, ctor.params[index].type);
      return this.expectType(compiled, ctor.params[index].type, value.row);
    });
    for (const [index, evaluate] of defaults.entries()) if (evaluate) ctor.params[index].defaultValue = evaluate;
    const nonNullParams = nonNullParameterIndexes(ctor);
    ctor.initialize = (caller, instance, args) => {
      rejectNullArguments(caller, nonNullParams, args);
      const filled = args.map((arg, index) => (arg === MISSING ? ctor.params[index].defaultValue?.(caller) : arg));
      native(caller, instance, filled);
    };
    ctor.invoke = (caller, _receiver, args, callRow) => {
      const instance = new KObject(cls, cls.fieldCount);
      (ctor.initialize as NonNullable<FunctionSymbol['initialize']>)(caller, instance, args, callRow);
      return instance;
    };
    cls.constructors.push(ctor);
  }

  /** Rejects two functions with the same parameter types, which Kotlin reports as a conflicting overload. */
  protected checkDuplicateFunction(existing: FunctionSymbol[], symbol: FunctionSymbol, row: number): void {
    for (const other of existing) {
      if (other === symbol || other.params.length !== symbol.params.length) continue;
      const substitution = matchingReceiverSubstitution(other, symbol);
      if (!substitution) continue;
      const sameParameters = other.params.every((param, index) => {
        const parameter = symbol.params[index];
        return (
          param.isVararg === parameter.isVararg && isSameType(substitute(param.type, substitution), parameter.type)
        );
      });
      if (sameParameters) {
        this.error(row, `同じ引数の型の関数 ${symbol.name} が2回宣言されています。`);
      }
    }
  }

  protected declareParameter(scope: Scope, param: ParameterDecl, isInline = false): ParameterSymbol {
    const binding = 'binding' in param ? (param as ClassParameterDecl).binding : undefined;
    this.validateAnnotations(scope, param.modifiers, parameterAnnotationSite(binding));
    if (!param.type) this.error(param.row, `引数 ${param.name} の型を書いてください。`);
    const { keywords } = param.modifiers;
    const type = this.resolveType(scope, param.type);
    const isVararg = keywords.has('vararg');
    if (isVararg) this.checkVarargElement(type, param.row);
    return {
      name: param.name,
      type,
      hasDefault: param.defaultValue !== undefined,
      isVararg,
      ...inlineParameterFlags(param, type, isInline),
      invokesExactlyOnce:
        this.file.isLibrary && param.modifiers.annotations.some(({ name }) => name === 'CallsExactlyOnce'),
    };
  }

  protected checkVarargElement(type: KType, row: number): void {
    const element = resolved(type);
    if (element.kind === 'nothing' || (element.kind === 'class' && element.cls.isValue))
      this.error(row, `vararg の要素には ${typeToString(type)} を指定できません。`);
  }

  private applyMemberModifiers(symbol: MemberSymbol, modifiers: Modifiers, owner: ClassSymbol | undefined): void {
    const { keywords } = modifiers;
    symbol.visibility = visibilityOf(modifiers);
    symbol.isAbstract = keywords.has('abstract');
    symbol.isOverride = keywords.has('override');
    symbol.isOpen = keywords.has('open') || (symbol.isOverride && !keywords.has('final'));
    if (owner?.isInterface && !keywords.has('private')) symbol.isOpen = true;
    if (symbol.isAbstract && owner && !owner.isAbstract && owner.kind !== 'enum') {
      this.error(symbol.row, `abstract なメンバー ${symbol.name} は、abstract なクラスにだけ書けます。`);
    }
    // An object that is no companion has no subclasses, so its members cannot be protected, as kotlinc says.
    if (keywords.has('protected') && owner?.isObject && owner.outer?.companion !== owner && !owner.isAnonymous)
      this.error(symbol.row, 'object のメンバーには protected を付けられません。');
    const ownerError = memberOwnerModifierError(keywords, owner?.isInterface);
    if (ownerError) this.error(symbol.row, ownerError);
    const inheritable = ['open', 'abstract', 'override'].find((keyword) => keywords.has(keyword));
    if (owner && keywords.has('private') && inheritable) {
      this.error(symbol.row, `private と ${inheritable} は、いっしょには書けません。`);
    }
  }

  private declareFunction(
    decl: FunctionDecl,
    ownerScope: Scope,
    cls: ClassEntry | undefined,
    file: FileContext
  ): FunctionEntry {
    const markers = this.optInMarkersOf(ownerScope, decl.modifiers.annotations);
    const optIns = this.optInsOf(ownerScope, decl.modifiers.annotations);
    const entry = this.withOptIns([...this.classOptIns(cls?.symbol), ...optIns], () =>
      this.declareFunctionOpted(decl, ownerScope, cls, file)
    );
    entry.symbol.optInMarkers = markers;
    entry.symbol.optIns = optIns;
    return entry;
  }

  // code-gauge-allow functionNcss -- the parts of the construct this function compiles follow one another, and splitting them would only rename them.
  private declareFunctionOpted(
    decl: FunctionDecl,
    ownerScope: Scope,
    cls: ClassEntry | undefined,
    file: FileContext
  ): FunctionEntry {
    this.validateAnnotations(ownerScope, decl.modifiers, functionAnnotationSite(decl, cls?.symbol.isInterface));
    const symbol = new FunctionSymbol(decl.name);
    symbol.owner = cls?.symbol;
    symbol.row = decl.row;
    symbol.isLibrary = file.isLibrary;
    symbol.packageName = file.packageName;
    const scope = new Scope(ownerScope, undefined);
    symbol.typeParameters = this.declareTypeParameters(scope, decl.typeParameters);
    const { keywords } = decl.modifiers;
    this.applyMemberModifiers(symbol, decl.modifiers, cls?.symbol);
    this.checkJvmStaticPlacement(ownerScope, decl.modifiers.annotations, cls?.symbol, keywords.has('override'));
    symbol.isJavaDefaultMethod =
      file.isLibrary && decl.modifiers.annotations.some(({ name }) => name === 'JavaDefaultMethod');
    symbol.positionalArgumentsOnly =
      file.isLibrary && decl.modifiers.annotations.some(({ name }) => name === 'PositionalArgumentsOnly');
    symbol.isInline = keywords.has('inline');
    symbol.isTailrec = keywords.has('tailrec');
    symbol.isSuspend = keywords.has('suspend');
    if (symbol.isSuspend) this.suspendFunctionNames.add(symbol.name);
    symbol.resolvesByLambdaResult =
      this.builtinAnnotation(ownerScope, decl.modifiers.annotations, 'kotlin.OverloadResolutionByLambdaReturnType') !==
      undefined;
    this.recordDeclarationAnnotations(symbol, ownerScope, decl.modifiers);
    if (file.isLibrary && decl.modifiers.annotations.some(({ name }) => name === 'DeprecatedError'))
      symbol.deprecation = 'ERROR';
    symbol.isInfix = keywords.has('infix');
    symbol.isOperator = keywords.has('operator');
    symbol.isAtomic = !file.isLibrary && this.claimAtomicRange(decl.row, decl.headerEndRow);
    if (decl.receiver) symbol.extensionReceiver = this.resolveType(scope, decl.receiver);
    symbol.params = decl.params.map((param) => this.declareParameter(scope, param, symbol.isInline));
    if (!file.isLibrary) this.checkFunctionModifiers(decl, symbol, cls?.symbol);
    this.rejectDuplicateNames(decl.params);
    if (decl.returnType) symbol.returnType = this.resolveType(scope, decl.returnType);
    else if (decl.body?.kind !== 'expression') symbol.returnType = this.core.unit.type;
    this.checkFunctionVariance(symbol);
    this.checkFunctionBody(decl, symbol, cls?.symbol);
    this.validateOperatorResult(decl, symbol);
    if (keywords.has('external')) this.bindNativeFunction(symbol, decl, cls?.symbol, file);
    const entry: FunctionEntry = { kind: 'function', decl, symbol, file, scope, cls, state: 'pending' };
    this.functionEntries.push(entry);
    this.entryOfFunction.set(symbol, entry);
    return entry;
  }

  private checkFunctionVariance(symbol: FunctionSymbol): void {
    if (symbol.visibility === 'private') return;
    this.checkVariance(symbol.owner, symbol.extensionReceiver, 'in', symbol.row);
    for (const { type } of symbol.params) this.checkVariance(symbol.owner, type, 'in', symbol.row);
    for (const parameter of symbol.typeParameters) {
      for (const bound of parameter.bounds) this.checkVariance(symbol.owner, bound, 'in', symbol.row);
    }
    this.checkResultVariance(symbol);
  }

  protected checkResultVariance(symbol: FunctionSymbol): void {
    if (symbol.visibility !== 'private') this.checkVariance(symbol.owner, symbol.returnType, 'out', symbol.row);
  }

  protected checkPropertyVariance(symbol: PropertySymbol): void {
    if (symbol.visibility === 'private') return;
    this.checkVariance(symbol.owner, symbol.extensionReceiver, 'in', symbol.row);
    this.checkVariance(symbol.owner, symbol.type, symbol.isVar ? 'inv' : 'out', symbol.row);
  }

  private checkVariance(
    owner: ClassSymbol | undefined,
    type: KType | undefined,
    position: TypeParameterSymbol['variance'],
    row: number
  ): void {
    if (!owner || !type || owner.isLibrary) return;
    const parameters = new Set<TypeParameterSymbol>();
    for (let current: ClassSymbol | undefined = owner; current; current = current.isInner ? current.outer : undefined) {
      for (const parameter of current.typeParameters) {
        if (parameter.variance !== 'inv') parameters.add(parameter);
      }
    }
    if (parameters.size === 0) return;
    const conflict = findVarianceConflict(type, position, parameters);
    if (conflict) {
      const { parameter, position: occurrence } = conflict;
      const variance = occurrence === 'inv' ? 'invariant' : occurrence;
      this.error(row, `${parameter.variance} と宣言した型引数 ${parameter.name} は ${variance} の位置には使えません。`);
    }
  }

  protected checkJvmStaticPlacement(
    scope: Scope,
    annotations: Annotation[],
    owner: ClassSymbol | undefined,
    isOverride = false
  ): void {
    if (this.file.isLibrary || owner?.kind === 'companion') return;
    const marker = this.builtinAnnotation(scope, annotations, 'kotlin.jvm.JvmStatic');
    if (!marker) return;
    if (!owner?.isObject)
      this.error(marker.row, '@JvmStatic は、object と companion object のメンバーにだけ付けられます。');
    if (isOverride) this.error(marker.row, 'object の override メンバーには @JvmStatic を付けられません。');
  }

  /** Checks the modifiers of a function and its parameters that kotlinc restricts. */
  protected checkFunctionModifiers(decl: FunctionDecl, symbol: FunctionSymbol, owner: ClassSymbol | undefined): void {
    if (
      symbol.isInfix &&
      (symbol.params.length !== 1 || symbol.params[0].isVararg || (!owner && !symbol.extensionReceiver))
    ) {
      this.error(decl.row, 'infix 修飾子は、vararg でない引数が1つのメンバー関数か拡張関数にだけ書けます。');
    }
    if (decl.modifiers.keywords.has('operator')) {
      const error = operatorParameterError(decl, owner !== undefined);
      if (error) this.error(decl.row, error);
    }
    if (decl.typeParameters.some((param) => param.isReified) && !symbol.isInline)
      this.error(decl.row, 'reified な型引数は、インライン関数にだけ書けます。');
    this.rejectMultipleVarargs(decl.params, decl.row);
    for (const [index, param] of decl.params.entries())
      this.checkFunctionParameterModifiers(param, symbol.params[index], symbol.isInline);
    // An open member of a final class or object has no overrides, as kotlinc counts it.
    if (symbol.isTailrec && (owner?.isInterface || (symbol.isOpen && owner?.isInheritable)))
      this.error(decl.row, 'tailrec は、オーバーライドできない関数にだけ付けられます。');
    if (symbol.isInline) this.checkInlineMember(symbol);
    const misplaced = [...decl.modifiers.keywords].find((keyword) => PROPERTY_ONLY_MODIFIERS.has(keyword));
    if (misplaced) this.error(decl.row, `関数には ${misplaced} 修飾子を付けられません。`);
  }

  protected rejectMultipleVarargs(params: ParameterDecl[], row: number): void {
    if (params.filter((param) => param.modifiers.keywords.has('vararg')).length > 1)
      this.error(row, 'vararg の引数は1つだけ書けます。');
  }

  protected checkFunctionParameterModifiers(
    param: ParameterDecl,
    symbol: Pick<ParameterSymbol, 'type' | 'isVararg'>,
    isInline: boolean
  ): void {
    const { keywords } = param.modifiers;
    const misplaced = [...keywords].find((keyword) => !PARAMETER_MODIFIERS.has(keyword));
    if (misplaced) this.error(param.row, `引数には ${misplaced} 修飾子を付けられません。`);
    const noinline = keywords.has('noinline');
    const crossinline = keywords.has('crossinline');
    if (noinline && crossinline) this.error(param.row, 'noinline と crossinline は、いっしょには書けません。');
    const type = resolved(symbol.type);
    const isFunction = type.kind === 'function' && !symbol.isVararg;
    if ((noinline || crossinline) && (!isInline || !isFunction))
      this.error(param.row, 'noinline・crossinline は、インライン関数の関数型の引数にだけ付けられます。');
    if (isInline && isFunction && type.nullable && !noinline)
      this.error(param.row, 'インライン関数の null を許す関数型の引数には、noinline を付けてください。');
  }

  private checkInlineMember(symbol: MemberSymbol): void {
    if (symbol.isAbstract || (symbol.isOpen && symbol.owner?.isInheritable))
      this.error(symbol.row, 'オーバーライドできるメンバーには inline を付けられません。');
  }

  protected validateOperatorResult(decl: FunctionDecl, symbol: FunctionSymbol): void {
    if (symbol.isLibrary || !decl.modifiers.keywords.has('operator')) return;
    const error = operatorResultError(symbol, this.core);
    if (error) this.error(decl.row, error);
  }

  private checkFunctionBody(decl: FunctionDecl, symbol: FunctionSymbol, owner: ClassSymbol | undefined): void {
    const { keywords } = decl.modifiers;
    const isInterface = owner?.isInterface ?? false;
    if (!decl.body && !symbol.isAbstract && !isInterface && !keywords.has('external')) {
      this.error(decl.row, `関数 ${decl.name} に本体を書いてください。`);
    }
    if (decl.body && symbol.isAbstract) this.error(decl.row, `abstract な関数 ${decl.name} には本体を書けません。`);
    if (!decl.body && isInterface) {
      symbol.isAbstract = true;
      if (keywords.has('private')) this.error(decl.row, `本体のない関数 ${decl.name} は、private にできません。`);
    }
  }

  protected checkAtomicRows(): void {
    for (const row of this.atomicRows) {
      if (!this.claimedAtomicRows.has(row)) this.error(row, misplacedAtomicMessage);
    }
  }

  private claimAtomicRange(firstRow: number, lastRow: number): boolean {
    if (!this.file.isPrimarySource) return false;
    let claimed = false;
    for (const row of this.atomicRows) {
      if (row < firstRow || row > lastRow) continue;
      this.claimedAtomicRows.add(row);
      claimed = true;
    }
    return claimed;
  }

  /** The key that names the native implementation of a library declaration. */
  protected nativeKey(
    owner: ClassSymbol | undefined,
    file: FileContext,
    receiverText: string | undefined,
    name: string
  ): string {
    if (owner) return `${owner.kotlinName}.${name}`;
    const scope = file.packageName;
    return receiverText ? `${scope}.${receiverText}.${name}` : `${scope}.${name}`;
  }

  private bindNativeFunction(
    symbol: FunctionSymbol,
    decl: FunctionDecl,
    owner: ClassSymbol | undefined,
    file: FileContext
  ): void {
    const receiverText = decl.receiver ? typeRefText(decl.receiver) : undefined;
    const base = this.nativeKey(owner, file, receiverText, decl.name);
    const key = `${base}(${decl.params.map(nativeParameterText).join(', ')})`;
    const suspendNative = suspendNatives.get(key);
    if (suspendNative) {
      symbol.invokeSuspend = suspendNative;
      return;
    }
    const native = this.natives.get(key);
    if (!native) {
      this.missingNatives.push(key);
      return;
    }
    symbol.passesTypeArguments = symbol.typeParameters.some((parameter) => parameter.isReified);
    symbol.invoke = this.nativeInvoker(symbol, native);
  }

  /** Wraps a native as a function's implementation, which fills in the default values of the arguments left out. */
  protected abstract nativeInvoker(
    symbol: FunctionSymbol,
    native: NativeFunction
  ): NonNullable<FunctionSymbol['invoke']>;

  private declareProperty(
    decl: PropertyDecl,
    ownerScope: Scope,
    cls: ClassEntry | undefined,
    file: FileContext
  ): PropertyEntry {
    if (cls && decl.receiver && !file.isLibrary) this.unavailable(decl.row, 'クラスの中での拡張プロパティの宣言');
    const isOverride = decl.modifiers.keywords.has('override');
    for (const modifiers of [decl.modifiers, decl.getter?.modifiers, decl.setter?.modifiers]) {
      if (modifiers) this.checkJvmStaticPlacement(ownerScope, modifiers.annotations, cls?.symbol, isOverride);
    }
    const { annotations } = propertyModifiers(decl.modifiers);
    const markers = this.optInMarkersOf(ownerScope, annotations);
    const optIns = this.optInsOf(ownerScope, annotations);
    const entry = this.withOptIns([...this.classOptIns(cls?.symbol), ...optIns], () =>
      this.declarePropertyOpted(decl, ownerScope, cls, file)
    );
    entry.symbol.optInMarkers = markers;
    entry.symbol.optIns = optIns;
    entry.symbol.setterOptInMarkers = this.setterOptInMarkers(ownerScope, decl);
    return entry;
  }

  private setterOptInMarkers(scope: Scope, decl: PropertyDecl): ClassSymbol[] {
    return this.optInMarkersOf(scope, this.accessorAnnotations(decl, 'set'));
  }

  protected accessorAnnotations(decl: PropertyDecl, kind: 'get' | 'set'): Annotation[] {
    const explicit = kind === 'get' ? decl.getter : decl.setter;
    const targeted = decl.modifiers.annotations.filter(({ useSiteTarget }) => useSiteTarget === kind);
    return [...targeted, ...(explicit?.modifiers.annotations ?? [])];
  }

  // code-gauge-allow functionNcss -- the parts of the construct this function compiles follow one another, and splitting them would only rename them.
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private declarePropertyOpted(
    decl: PropertyDecl,
    ownerScope: Scope,
    cls: ClassEntry | undefined,
    file: FileContext
  ): PropertyEntry {
    const annotationKeys = new Set<string>();
    this.validateAccessorAnnotations(ownerScope, decl, annotationKeys, cls?.symbol.isInterface);
    const symbol = new PropertySymbol(decl.name);
    symbol.owner = cls?.symbol;
    symbol.row = decl.row;
    symbol.isLibrary = file.isLibrary;
    symbol.packageName = file.packageName;
    symbol.isVar = decl.isVar;
    const scope = new Scope(ownerScope, undefined);
    symbol.typeParameters = this.declareTypeParameters(scope, decl.typeParameters);
    this.applyMemberModifiers(symbol, decl.modifiers, cls?.symbol);
    this.recordDeclarationAnnotations(symbol, ownerScope, decl.modifiers);
    if (decl.receiver) symbol.extensionReceiver = this.resolveType(scope, decl.receiver);
    if (decl.type) symbol.type = this.resolveType(scope, decl.type);
    this.checkPropertyVariance(symbol);
    this.notePropertyForCallResolution(symbol);
    symbol.hasCustomGetter = decl.getter?.body !== undefined || decl.delegate !== undefined;
    symbol.setterVisibility = this.propertySetterVisibility(decl.setter, symbol.visibility);
    if (!inheritsPropertyVisibility(symbol, decl.modifiers)) this.checkGetterVisibility(decl.getter, symbol.visibility);
    if (
      !decl.type &&
      !decl.initializer &&
      !decl.getter?.body &&
      !decl.delegate &&
      !decl.modifiers.keywords.has('external')
    ) {
      this.error(decl.row, `プロパティ ${decl.name} の型を書くか、初期値を書いてください。`);
    }
    if (decl.receiver && decl.initializer) {
      this.error(decl.row, '拡張プロパティには初期値を書けません。get() を書いてください。');
    }
    const isInterface = cls?.symbol.isInterface ?? false;
    if (isInterface && decl.initializer) this.error(decl.row, 'インターフェースのプロパティには初期値を書けません。');
    if (isInterface && !decl.getter?.body) symbol.isAbstract = true;
    if (symbol.isAbstract && decl.initializer)
      this.error(decl.row, `abstract なプロパティ ${decl.name} には初期値を書けません。`);
    if (decl.modifiers.keywords.has('abstract') && (decl.getter?.body || decl.setter?.body))
      this.error(decl.row, `abstract なプロパティ ${decl.name} には get() や set() の中身を書けません。`);
    if (decl.modifiers.keywords.has('external')) this.bindNativeProperty(symbol, decl, cls?.symbol, file);
    // What the modifiers make the property, which the library's declarations need too, as Int.MAX_VALUE is a constant.
    symbol.isConst = decl.modifiers.keywords.has('const');
    if (!file.isLibrary) this.checkPropertyModifiers(decl, symbol, cls?.symbol);
    const entry: PropertyEntry = {
      kind: 'property',
      annotationKeys,
      declarationIndex: this.propertyEntries.length,
      decl,
      symbol,
      file,
      scope,
      cls,
      state: 'pending',
      initializer: undefined,
      delegateSlot: undefined,
    };
    this.propertyEntries.push(entry);
    this.entryOfProperty.set(symbol, entry);
    return entry;
  }

  private propertySetterVisibility(setter: Accessor | undefined, propertyVisibility: Visibility): Visibility {
    return (setter && writtenVisibility(setter.modifiers.keywords)) ?? propertyVisibility;
  }

  private checkGetterVisibility(getter: Accessor | undefined, propertyVisibility: Visibility): void {
    if (!getter || this.file.isLibrary) return;
    const visibility = writtenVisibility(getter.modifiers.keywords);
    if (visibility && visibility !== propertyVisibility)
      this.error(getter.row, 'get の公開範囲は、プロパティと同じにしてください。');
  }

  private validateAccessorAnnotations(
    scope: Scope,
    decl: PropertyDecl,
    seen: Set<string>,
    interfaceMember = false
  ): void {
    const restriction = synchronizedRestriction(decl.modifiers, interfaceMember);
    if (decl.getter)
      this.validateAnnotations(scope, decl.getter.modifiers, accessorAnnotationSite('get', restriction), seen);
    if (!decl.setter) return;
    this.validateAnnotations(scope, decl.setter.modifiers, accessorAnnotationSite('set', restriction), seen);
    this.checkAnnotationAfterHeaders(
      scope,
      decl.setter.parameterAnnotations,
      annotationSite(['VALUE_PARAMETER'], [], 'setparam'),
      seen
    );
  }

  private recordDeclarationAnnotations(
    symbol: ClassSymbol | FunctionSymbol | PropertySymbol,
    scope: Scope,
    modifiers: Modifiers
  ): void {
    symbol.deprecation = this.deprecationLevel(scope, modifiers);
    this.recordDeclaration(symbol, modifiers);
    if (symbol instanceof ClassSymbol || !symbol.isOverride || writtenVisibility(modifiers.keywords) !== undefined)
      symbol.isPublishedApi = this.publishedApi(scope, modifiers, symbol.visibility);
  }

  protected publishedApi(scope: Scope, modifiers: Modifiers, visibility: Visibility | 'local'): boolean {
    const annotation = this.builtinAnnotation(scope, modifiers.annotations, 'kotlin.PublishedApi');
    if (!annotation) return false;
    if (visibility !== 'internal' && !this.file.isLibrary)
      this.error(annotation.row, '@PublishedApi は internal の宣言にだけ付けられます。');
    return visibility === 'internal';
  }

  // code-gauge-allow functionCognitiveComplexity -- Interacting property modifiers are checked in one place.
  private checkPropertyModifiers(decl: PropertyDecl, symbol: PropertySymbol, owner: ClassSymbol | undefined): void {
    const { keywords } = decl.modifiers;
    if (keywords.has('lateinit')) {
      symbol.isLateinit = true;
      if (!decl.isVar) this.error(decl.row, 'lateinit は var にだけ付けられます。');
      if (decl.initializer) this.error(decl.row, 'lateinit のプロパティには初期値を書けません。');
      if (decl.getter?.body || decl.setter?.body)
        this.error(decl.row, 'lateinit のプロパティには get・set を書けません。');
      if (decl.delegate || decl.receiver || symbol.isAbstract)
        this.error(decl.row, 'このプロパティには lateinit を付けられません。');
      this.checkLateinitType(symbol.type, decl.row);
    }
    if (keywords.has('const')) {
      if (symbol.type && !this.isConstantType(symbol.type))
        this.error(decl.row, 'const val の型は、基本型か String にしてください。');
      if (owner && !owner.isObject) this.error(decl.row, 'const val は、トップレベルか object の中にだけ書けます。');
      if (decl.isVar) this.error(decl.row, 'const は val にだけ付けられます。');
      if (decl.getter?.body || decl.delegate) this.error(decl.row, 'const val には get や by を書けません。');
      if (!decl.initializer) this.error(decl.row, 'const val には初期値を書いてください。');
    }
    if (decl.typeParameters.some((param) => param.isReified))
      this.error(decl.row, 'reified な型引数は、インライン関数にだけ書けます。');
  }

  /** Whether a type can be a constant's, as kotlinc requires of a const val: a non-null primitive type or String. */
  protected isConstantType(type: KType): boolean {
    const actual = resolved(type);
    return (
      actual.kind === 'class' &&
      !actual.nullable &&
      (this.core.primitives.has(actual.cls) || actual.cls === this.core.boolean || actual.cls === this.core.string)
    );
  }

  protected checkLateinitType(type: KType | undefined, row: number): void {
    if (!type) return this.error(row, 'lateinit のプロパティには型を書いてください。');
    const actual = resolved(type);
    if (actual.nullable) this.error(row, 'lateinit のプロパティの型には、null かもしれない型を使えません。');
    if (
      actual.kind === 'class' &&
      (actual.cls.isValue || this.core.primitives.has(actual.cls) || actual.cls === this.core.boolean)
    )
      this.error(row, `lateinit のプロパティの型には、${actual.cls.name} を使えません。`);
    if (actual.kind === 'param' && isNullable(actual))
      this.error(row, 'lateinit のプロパティの型には、null かもしれない型引数を使えません。');
  }

  /** Whether an expression is a compile-time constant: literals, `const val`s, and operators on them. */
  protected abstract isConstantExpression(
    scope: Scope,
    expression: Expression,
    compiled?: Compiled,
    dependencies?: Set<PropertySymbol>
  ): boolean;

  private bindNativeProperty(
    symbol: PropertySymbol,
    decl: PropertyDecl,
    owner: ClassSymbol | undefined,
    file: FileContext
  ): void {
    const key = this.nativeKey(owner, file, decl.receiver ? typeRefText(decl.receiver) : undefined, decl.name);
    const native = this.nativeProperties.get(key);
    if (!native) {
      this.missingNatives.push(key);
      return;
    }
    symbol.get = native.get;
    symbol.set = native.set;
  }

  private declareDataMembers(entry: ClassEntry, usesConsistentCopyVisibility: boolean): void {
    const { symbol } = entry;
    const properties = entry.parameterProperties.map((item) => item.symbol);
    this.declareDataAnyMembers(symbol, properties);
    if (symbol.isObject || symbol.isValue || symbol.isAnnotation) return;
    for (const [index, property] of properties.entries()) {
      const name = `component${index + 1}`;
      const declared = declaredFunction(symbol, name, 0);
      if (declared) this.error(declared.row, `data class が作る関数 ${name} と同じ引数の関数は宣言できません。`);
      addGenerated(
        symbol,
        name,
        [],
        property.type as KType,
        (_frame, receiver) => (receiver as KObject).fields[property.slot as number],
        false
      );
    }
    this.declareCopy(entry, usesConsistentCopyVisibility);
  }

  private declareDataAnyMembers(symbol: ClassSymbol, properties: PropertySymbol[]): void {
    const arrayFields = properties.map((property) => dataArrayField(property.type));
    if (!declaredFunction(symbol, 'toString', 0)) {
      addGenerated(
        symbol,
        'toString',
        [],
        this.core.string.type,
        (frame, receiver) => this.dataObjectString(frame, receiver as KObject, symbol, properties, arrayFields),
        true
      );
    }
    const definesHash = declaredFunction(symbol, 'hashCode', 0);
    const equalityParameter = anyType(true);
    const definesEquality = symbol.members.get('equals')?.some((member) => {
      if (member.kind !== 'function' || member.extensionReceiver || member.params.length !== 1) return false;
      const [parameter] = member.params;
      return !parameter.isVararg && isSameType(parameter.type, equalityParameter);
    });
    if (symbol.isObject && !symbol.isLibrary && (definesHash || definesEquality)) {
      this.error(symbol.row, 'data object では、equals や hashCode を独自に定義できません。');
    }
    if (!definesHash) {
      addGenerated(
        symbol,
        'hashCode',
        [],
        this.primitiveType('Int'),
        (frame, receiver) => this.dataObjectHash(frame, receiver as KObject, symbol, properties, arrayFields),
        true
      );
    }
    if (!definesEquality) {
      addGenerated(
        symbol,
        'equals',
        [{ name: 'other', type: equalityParameter, hasDefault: false, isVararg: false }],
        this.booleanType,
        (frame, receiver, [other]) => this.dataObjectEquals(frame, receiver as KObject, other, properties),
        true
      );
    }
  }

  private dataObjectString(
    frame: Frame,
    receiver: KObject,
    symbol: ClassSymbol,
    properties: PropertySymbol[],
    arrays: (DataArrayField | undefined)[]
  ): string {
    if (symbol.isObject) return symbol.name;
    // Checking the length as fields render stops a rendering beyond the limit before it is built.
    const name = symbol.isAnnotation ? `@${symbol.kotlinName}` : symbol.name;
    let length = name.length;
    const fields = properties.map((property, index) => {
      const field = `${property.name}=${dataFieldString(frame, this.boxedField(receiver, property), arrays[index], symbol.isAnnotation)}`;
      length += field.length + 2;
      frame.runtime.checkStringLength(frame, length);
      return field;
    });
    frame.runtime.allocateString(frame, length);
    return `${name}(${fields.join(', ')})`;
  }

  private dataObjectHash(
    frame: Frame,
    receiver: KObject,
    symbol: ClassSymbol,
    properties: PropertySymbol[],
    arrays: (DataArrayField | undefined)[]
  ): number {
    if (symbol.isObject) return stringHash(symbol.kotlinName, frame);
    let hash = 0;
    for (const [index, property] of properties.entries()) {
      const value = this.boxedField(receiver, property);
      const array = arrays[index];
      const elementHash = array ? arrayContentHash(frame, value, array.storage) : hashOf(frame, value);
      hash = symbol.isAnnotation
        ? toInt32(hash + (Math.imul(stringHash(property.name, frame), 127) ^ elementHash))
        : toInt32(Math.imul(hash, 31) + elementHash);
    }
    return hash;
  }

  private dataObjectEquals(frame: Frame, receiver: KObject, other: Value, properties: PropertySymbol[]): boolean {
    if (receiver === other) return true;
    if (!(other instanceof KObject) || other.cls !== receiver.cls) return false;
    return properties.every((property) => {
      const first = this.boxedField(receiver, property);
      const second = this.boxedField(other, property);
      const array = receiver.cls.isAnnotation && dataArrayField(property.type);
      return array ? arrayContentEquals(frame, first, second, array.storage) : valueEquals(frame, first, second);
    });
  }

  /** `copy` of a data class, whose omitted arguments are the receiver's properties. */
  private declareCopy(entry: ClassEntry, usesConsistentCopyVisibility: boolean): void {
    const ctor = entry.constructorSymbol as FunctionSymbol;
    const copyParams: ParameterSymbol[] = ctor.params.map((param) => ({
      name: param.name,
      type: param.type,
      hasDefault: true,
      isVararg: false,
    }));
    // The fields' slots are laid out after the members are declared, so copy reads them when it runs.
    const copiedProperties = ctor.params.map(
      (_, index) => entry.parameterProperties.find((item) => item.index === index)?.symbol
    );
    const copy = addGenerated(
      entry.symbol,
      'copy',
      copyParams,
      entry.symbol.selfType,
      (frame, receiver, args) => {
        const values = args.map((arg, index) => {
          if (arg !== MISSING) return arg;
          const slot = copiedProperties[index]?.slot;
          return slot === undefined ? undefined : (receiver as KObject).fields[slot];
        });
        return (ctor.invoke as NonNullable<FunctionSymbol['invoke']>)(frame, undefined, values, undefined);
      },
      false
    );
    if (usesConsistentCopyVisibility) copy.visibility = ctor.visibility;
  }

  /** A property's value in an instance, boxed as a reference for natives that format and compare it. */
  protected boxedField(object: KObject, property: PropertySymbol): Value {
    const value = object.fields[property.slot as number];
    const repr = propertyRepr(property);
    return repr === 'ref' ? value : convertRepr(() => value, repr, 'ref')(undefined as unknown as Frame);
  }

  /** The JVM's default value of a field of the type, before its initializer runs. */
  protected defaultValueOf(type: KType | undefined): Value {
    const kind = type ? this.primitiveOf(type) : undefined;
    if (kind === undefined)
      return type && this.isClass(type, this.core.boolean) && !resolved(type).nullable ? false : undefined;
    return kind === 'Long' || kind === 'ULong' ? 0n : 0;
  }

  // Phase 3: layout, overrides, and dispatch.

  protected linkClasses(entries: ClassEntry[]): void {
    for (const entry of entries) {
      this.file = entry.file;
      const parents = entry.symbol.supertypes;
      if (!entry.file.isLibrary && parents.length > 1) {
        const conflict = conflictingSupertypeClassifier(parents);
        if (conflict) this.error(entry.decl.row, `親から継承する ${conflict.name} の型引数が一致しません。`);
      }
      this.linkOverrides(entry);
    }
  }

  protected layOutFields(entry: ClassEntry): void {
    const { symbol } = entry;
    let count = symbol.superclass?.cls.fieldCount ?? 0;
    if (symbol.isInner) symbol.outerSlot = count++;
    for (const field of entry.delegateFields) field.slot = count++;
    for (const { symbol: property } of entry.parameterProperties) {
      property.slot = count++;
      symbol.ownFields.push(property);
      this.bindFieldAccessors(property);
    }
    for (const member of entry.decl.members) {
      if (member.kind !== 'property') continue;
      const property = this.findOwnProperty(symbol, member.name);
      const propertyEntry = this.entryOfProperty.get(property) as PropertyEntry;
      if (member.delegate) {
        propertyEntry.delegateSlot = count++;
        continue;
      }
      if (this.hasBackingField(member, property)) {
        property.slot = count++;
        symbol.ownFields.push(property);
        this.bindFieldAccessors(property);
      }
    }
    symbol.fieldCount = count;
  }

  protected findOwnProperty(cls: ClassSymbol, name: string): PropertySymbol {
    return cls.members
      .get(name)
      ?.find((member): member is PropertySymbol => member.kind === 'property') as PropertySymbol;
  }

  protected hasBackingField(decl: PropertyDecl, symbol: PropertySymbol): boolean {
    return (
      this.canHaveBackingField(decl, symbol) &&
      (!decl.getter?.body || (decl.isVar && !decl.setter?.body) || symbol.backingFieldReferenced)
    );
  }

  protected canHaveBackingField(decl: PropertyDecl, symbol: PropertySymbol): boolean {
    return (
      !symbol.isAbstract &&
      !symbol.owner?.isInterface &&
      !decl.modifiers.keywords.has('external') &&
      !decl.receiver &&
      !decl.delegate
    );
  }

  /** Reads and writes a property's backing field directly, as its default accessors do. */
  protected bindFieldAccessors(property: PropertySymbol): void {
    const slot = property.slot as number;
    const { name } = property;
    property.get ??= property.isLateinit
      ? (frame, receiver) => uninitializedCheck(frame, (receiver as KObject).fields[slot], name)
      : (_frame, receiver) => (receiver as KObject).fields[slot];
    property.set ??= (_frame, receiver, value) => {
      (receiver as KObject).fields[slot] = value;
    };
  }

  private linkOverrides(entry: ClassEntry): void {
    const { symbol } = entry;
    for (const supertype of symbol.supertypes) {
      for (const [root, implementation] of supertype.cls.vtable) {
        const inherited = symbol.vtable.get(root);
        if (prefersImplementation(implementation, inherited)) symbol.vtable.set(root, implementation);
      }
    }
    for (const members of symbol.members.values()) for (const member of members) this.linkMember(entry, member);
    this.linkDelegates(entry);
    if (!symbol.isLibrary) {
      this.inheritedBridges.push(
        ...linkInheritedMembers(
          symbol,
          (parent, name, kind) => this.membersOf<MemberSymbol>(parent, name, kind),
          (first, second) => this.sameMemberSignature(first, second),
          (name) =>
            this.error(symbol.row, `${symbol.name} は ${name} の実装を複数継承するので、override を書いてください。`)
        )
      );
      if (!symbol.isAbstract) this.checkImplemented(symbol);
    }
    if (symbol.isFunInterface) this.linkSamInterface(symbol);
  }

  private sameMemberSignature(first: MemberRef, second: MemberRef): boolean {
    return sameInheritedSignature(first, second, (parameter) => this.parameterValueType(parameter));
  }

  private linkSamInterface(symbol: ClassSymbol): void {
    const abstract = new Set([...symbol.vtable.values()].filter((member) => member.isAbstract));
    const names = new Set([...abstract].map((member) => member.name));
    const contracts: MemberRef<FunctionSymbol>[] = [];
    for (const name of names) {
      if (
        this.membersOf<PropertySymbol>(symbol.selfType, name, 'property').some(
          ({ symbol: property }) => symbol.dispatch(property).isAbstract
        )
      )
        this.error(symbol.row, 'fun interface に抽象プロパティは書けません。');
      contracts.push(
        ...this.membersOf<FunctionSymbol>(symbol.selfType, name, 'function').filter(
          ({ symbol: method }) => symbol.dispatch(method).isAbstract
        )
      );
    }
    const match = contracts.find((candidate) =>
      contracts.every(
        (contract) => this.sameMemberSignature(candidate, contract) && fitsInheritedContract(candidate, contract)
      )
    );
    if (!match || match.symbol.typeParameters.length > 0)
      this.error(symbol.row, 'fun interface には、型引数を持たない抽象関数が一つだけ必要です。');
    const inheritedSignature = match.symbol.owner !== symbol && (contracts.length > 1 || match.substitution.size > 0);
    if (!inheritedSignature && match.symbol.params.some((param) => param.hasDefault && !param.defaultOwner))
      this.error(symbol.row, 'fun interface の抽象関数では、引数の初期値を指定できません。');
    const method = this.samMethodWithDefaults(symbol, match, contracts);
    symbol.samMethod = method;
    for (const [root, member] of symbol.vtable) {
      if (abstract.has(member)) symbol.vtable.set(root, method);
    }
  }

  private samMethodWithDefaults(
    owner: ClassSymbol,
    { symbol, substitution }: MemberRef<FunctionSymbol>,
    contracts: MemberRef<FunctionSymbol>[]
  ): FunctionSymbol {
    if (
      contracts.length === 1 ||
      !contracts.some((contract) => contract.symbol.params.some((param) => param.hasDefault))
    )
      return symbol;
    const method = Object.assign(new FunctionSymbol(symbol.name), symbol, { owner, row: owner.row });
    method.overridden = contracts.map((contract) => contract.symbol);
    method.extensionReceiver = symbol.extensionReceiver && substitute(symbol.extensionReceiver, substitution);
    method.returnType = symbol.returnType && substitute(symbol.returnType, substitution);
    method.params = symbol.params.map((param) => ({
      ...param,
      type: substitute(param.type, substitution),
      hasDefault: false,
      defaultOwner: undefined,
    }));
    this.inheritDefaults(method, method.overridden);
    owner.addMember(method);
    return method;
  }

  /** Links a member to the members of the supertypes that it overrides, checking that it may override them. */
  // code-gauge-allow functionNcss -- Linking keeps override validation and inherited modifiers together.
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private linkMember(entry: ClassEntry, member: MemberSymbol): void {
    const { symbol } = entry;
    const direct = this.findOverridden(symbol, member);
    if (symbol.isData && member.isOverride && this.isGenerated(member) && direct.some(isFinalClassMember)) {
      const members = symbol.members.get(member.name) as MemberSymbol[];
      symbol.members.set(
        member.name,
        members.filter((candidate) => candidate !== member)
      );
      return;
    }
    const overridden = aliasedOverrides(symbol, direct);
    if (overridden.length === 0) {
      if (member.isOverride && !(member.kind === 'function' && symbol.isLibrary)) {
        this.error(member.row, `override を付けた ${member.name} は、親のクラスやインターフェースにありません。`);
      }
      if (isVirtual(member) || member.isOpen || member.isAbstract) symbol.vtable.set(member, member);
      return;
    }
    if (!member.isOverride && !symbol.isLibrary && !this.isGenerated(member)) {
      this.error(member.row, `${member.name} は親の ${member.name} を上書きするので、override を付けてください。`);
    }
    if (member.kind === 'property') this.inheritPropertyVisibility(entry, member, overridden);
    else this.inheritFunctionVisibility(entry, member, overridden);
    for (const base of overridden) this.checkOverridable(member, base);
    this.checkOverrideOptIns(symbol, member, direct);
    member.overridden = overridden;
    member.root = overridden[0].root;
    // An override of an operator or infix function is one as well, as Kotlin inherits these modifiers.
    if (member.kind === 'function') {
      this.inheritDefaults(member, overridden);
      for (const base of overridden) {
        if (base.kind !== 'function') continue;
        member.isOperator ||= base.isOperator;
        member.isInfix ||= base.isInfix;
      }
      if (!member.isOverride && this.isGenerated(member)) member.isOverride = true;
    }
    for (const base of overridden) symbol.vtable.set(base.root, member);
  }

  private inheritPropertyVisibility(entry: ClassEntry, property: PropertySymbol, overridden: MemberSymbol[]): void {
    const decl = this.entryOfProperty.get(property)?.decl;
    const modifiers =
      decl?.modifiers ?? entry.parameterProperties.find(({ symbol }) => symbol === property)?.param.modifiers;
    if (!modifiers || !inheritsPropertyVisibility(property, modifiers)) return;
    const visibility = this.inheritedVisibility(overridden);
    property.visibility = visibility;
    const inheritedSetters = overridden.filter(
      (base): base is PropertySymbol => base.kind === 'property' && base.isVar
    );
    property.setterVisibility =
      property.isVar &&
      inheritedSetters.length > 0 &&
      (!decl?.setter || !writtenVisibility(decl.setter.modifiers.keywords))
        ? this.combineVisibility(inheritedSetters.map((base) => base.setterVisibility))
        : this.propertySetterVisibility(decl?.setter, visibility);
    this.checkGetterVisibility(decl?.getter, visibility);
    property.isPublishedApi = this.publishedApi(entry.scope, modifiers, visibility);
  }

  private inheritFunctionVisibility(entry: ClassEntry, member: FunctionSymbol, overridden: MemberSymbol[]): void {
    const modifiers = this.entryOfFunction.get(member)?.decl.modifiers;
    if (!modifiers || !member.isOverride || writtenVisibility(modifiers.keywords) !== undefined) return;
    member.visibility = this.inheritedVisibility(overridden);
    member.isPublishedApi = this.publishedApi(entry.scope, modifiers, member.visibility);
  }

  private inheritedVisibility(overridden: MemberSymbol[]): Visibility {
    return this.combineVisibility(overridden.map((member) => member.visibility));
  }

  private combineVisibility(visibilities: Visibility[]): Visibility {
    let visibility: Visibility = 'private';
    for (const inherited of visibilities) {
      if (!coversVisibility(visibility, inherited))
        visibility = coversVisibility(inherited, visibility) ? inherited : 'public';
    }
    return visibility;
  }

  private checkOverrideOptIns(owner: ClassSymbol, member: MemberSymbol, overridden: MemberSymbol[]): void {
    if (owner.isLibrary) return;
    const markers = overridden.flatMap((base) => base.optInMarkers);
    if (markers.length === 0) return;
    this.withOptIns([...this.classOptIns(owner), ...member.optIns], () =>
      this.requireOptIn(markers, member.name, member.row)
    );
  }

  // code-gauge-allow functionCognitiveComplexity -- Each inherited parameter must agree on the default owner.
  private inheritDefaults(member: FunctionSymbol, overridden: MemberSymbol[]): void {
    if (!member.isLibrary && member.params.some((parameter) => parameter.hasDefault)) {
      this.error(member.row, `override する関数 ${member.name} では、引数の初期値を指定できません。`);
    }
    for (const base of overridden) {
      if (base.kind !== 'function') continue;
      for (const [index, inherited] of base.params.entries()) {
        if (!inherited.hasDefault) continue;
        const parameter = member.params[index];
        const owner = inherited.defaultOwner ?? base;
        if (parameter.defaultOwner && parameter.defaultOwner !== owner && !member.isLibrary) {
          this.error(member.row, `${member.name} の引数 ${parameter.name} の初期値が複数あります。`);
        }
        if (parameter.hasDefault) continue;
        parameter.hasDefault = true;
        parameter.defaultOwner = owner;
      }
    }
  }

  private checkOverridable(member: MemberSymbol, base: MemberSymbol): void {
    // An override stays open unless it is `final`, which `isOpen` records, so `isOverride` alone allows nothing.
    if (isFinalClassMember(base)) {
      this.error(member.row, `${base.owner?.name ?? ''}.${member.name} は open ではないので、上書きできません。`);
    }
    if (base.kind !== 'property' || member.kind !== 'property' || !base.isVar) return;
    if (!member.isVar) this.error(member.row, `var の ${member.name} を val で上書きすることはできません。`);
    if (!coversVisibility(member.setterVisibility, base.setterVisibility))
      this.error(member.row, `${member.name} の set は、上書きするプロパティの set より公開範囲を狭くできません。`);
  }

  /** Rejects a class that is not abstract but leaves an abstract member without an implementation. */
  private checkImplemented(symbol: ClassSymbol): void {
    for (const [root, implementation] of symbol.vtable) {
      if (!implementation.isAbstract) continue;
      const kind = root.kind === 'function' ? '関数' : 'プロパティ';
      // An enum class leaves its abstract members to its entries, each of which must implement them in its body.
      if (symbol.kind === 'enum') {
        const plain = symbol.enumEntries.find(({ name }) => !symbol.enumEntryClasses.has(name));
        if (plain)
          this.error(
            symbol.row,
            `列挙型の定数 ${plain.name} には、${kind} ${root.name} を実装する本体を書いてください。`
          );
        continue;
      }
      this.error(
        symbol.row,
        `クラス ${symbol.name} は abstract ではないので、${kind} ${root.name} を実装してください。`
      );
    }
  }

  private isGenerated(member: MemberSymbol): boolean {
    return member.kind === 'function' && !this.entryOfFunction.has(member) && !member.isLibrary;
  }

  /** The members of the supertypes that a member overrides: same name, and for functions the same parameter types. */
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private findOverridden(
    cls: ClassSymbol,
    member: MemberSymbol,
    memberTypes: Substitution = new Map()
  ): MemberSymbol[] {
    const found: MemberSymbol[] = [];
    for (const supertype of cls.supertypes) {
      const candidates = this.membersOf<MemberSymbol>(supertype, member.name, member.kind);
      for (const { symbol: candidate, substitution } of candidates) {
        if (candidate.visibility === 'private') continue;
        // The function's own type parameters correspond by position, as `fun <T> map(x: T)` overrides its parent's.
        const paired =
          member.kind === 'function' && candidate.kind === 'function'
            ? this.matchOverrideParameters(member, candidate, memberTypes, substitution)
            : memberTypes;
        if (!paired) continue;
        if ((member.extensionReceiver === undefined) !== (candidate.extensionReceiver === undefined)) continue;
        if (
          member.extensionReceiver &&
          candidate.extensionReceiver &&
          !isSameType(
            substitute(candidate.extensionReceiver, substitution),
            substitute(member.extensionReceiver, paired)
          )
        )
          continue;
        if (member.kind === 'function' && candidate.kind === 'function' && member.isSuspend !== candidate.isSuspend)
          this.error(member.row, `${member.name} の suspend 修飾子を、親の宣言とそろえてください。`);
        this.checkOverrideType(cls, member, candidate, substitution, paired);
        if (!found.includes(candidate)) found.push(candidate);
      }
    }
    return found;
  }

  private matchOverrideParameters(
    member: FunctionSymbol,
    candidate: FunctionSymbol,
    memberTypes: Substitution,
    substitution: Substitution
  ): Substitution | undefined {
    if (candidate.params.length !== member.params.length) return undefined;
    if (candidate.typeParameters.length !== member.typeParameters.length) return undefined;
    const paired = new Map(memberTypes);
    for (const [index, param] of member.typeParameters.entries())
      paired.set(param, { kind: 'param', param: candidate.typeParameters[index], nullable: false });
    if (!sameTypeParameterBounds(candidate.typeParameters, substitution, member.typeParameters, paired))
      return undefined;
    return candidate.params.every((param, index) =>
      isSameType(
        substitute(this.parameterValueType(param), substitution),
        substitute(this.parameterValueType(member.params[index]), paired)
      )
    )
      ? paired
      : undefined;
  }

  protected validateOverrideTypes(): void {
    for (const { symbol, file } of this.classEntries) {
      if (symbol.isLibrary) continue;
      this.file = file;
      for (const members of symbol.members.values()) {
        for (const member of members) {
          if (member.overridden.length > 0) this.findOverridden(symbol, member);
        }
      }
    }
    for (const { cls, implementation, contract } of this.inheritedBridges) {
      this.validateInheritedBridge(cls, implementation, contract);
    }
  }

  private validateInheritedBridge(cls: ClassSymbol, implementation: MemberRef, contract: MemberRef): void {
    const target = implementation.symbol;
    const base = contract.symbol;
    if (!coversVisibility(target.visibility, base.visibility) || !fitsInheritedContract(implementation, contract)) {
      this.error(cls.row, `${cls.name} が継承した ${target.name} は、${base.owner?.name ?? ''} の宣言と合いません。`);
    }
  }

  protected validateJvmSignatures(): void {
    const byFile = Map.groupBy(
      [...this.functionEntries, ...this.propertyEntries].filter(({ cls, file }) => !cls && !file.isLibrary),
      (entry) => entry.file
    );
    for (const entries of byFile.values()) this.checkJvmSignatures(entries.map((entry) => entry.symbol));
    for (const { symbol } of this.classEntries) {
      if (symbol.isLibrary) continue;
      const inherited = this.inheritedJvmSignatures(symbol);
      for (const [signature, bases] of inherited) {
        if (bases.some((base) => !base.isLibrary && bases.some((other) => !compatibleJvmInheritance(base, other))))
          this.error(symbol.row, `JVM では継承した ${signature} が重複しています。`);
      }
      this.checkJvmSignatures([...declaredJvmMembers(symbol)], inherited);
    }
  }

  private checkJvmSignatures(members: MemberSymbol[], inherited = new Map<string, MemberSymbol[]>()): void {
    const declared = new Set<string>();
    for (const member of members) {
      const overridden = new Set([...overriddenMembers(member)].map((base) => this.implementationMemberOf(base)));
      const signatures = new Set([
        ...this.jvmSignaturesOf(member),
        ...[...overridden].flatMap((base) => this.jvmSignaturesOf(base)),
      ]);
      for (const signature of signatures) {
        if (declared.has(signature) || inherited.get(signature)?.some((base) => !overridden.has(base)))
          this.error(member.row, `JVM では ${signature} が重複しています。`);
        declared.add(signature);
      }
    }
  }

  private inheritedJvmSignatures(symbol: ClassSymbol): Map<string, MemberSymbol[]> {
    const signatures = new Map<string, MemberSymbol[]>();
    const seen = new Set<ClassSymbol>();
    const visit = (parent: ClassSymbol): void => {
      if (seen.has(parent)) return;
      seen.add(parent);
      for (const member of declaredJvmMembers(parent)) {
        if (member.visibility === 'private') continue;
        for (const signature of this.jvmSignaturesOf(member)) {
          const declarations = signatures.get(signature) ?? [];
          declarations.push(member);
          signatures.set(signature, declarations);
        }
      }
      for (const { cls } of parent.supertypes) visit(cls);
    };
    for (const { cls } of symbol.supertypes) visit(cls);
    return signatures;
  }

  protected contributesJvmDefault(member: MemberSymbol): boolean {
    if (member.visibility === 'private') return false;
    if (!member.isAbstract && (member.kind === 'function' || member.hasCustomGetter)) return true;
    const declared = this.jvmSignaturesOf(member);
    return [...overriddenMembers(member)].some((base) =>
      this.jvmSignaturesOf(base).some((signature) => !declared.includes(signature))
    );
  }

  private jvmSignaturesOf(member: MemberSymbol): string[] {
    const property = member.kind === 'property' ? this.entryOfProperty.get(member)?.decl : undefined;
    const accessors = property && {
      constant: property.modifiers.keywords.has('const'),
      customSetter: property.setter?.body !== undefined,
    };
    return jvmSignatures(this.core, member, accessors, this.delegatedTypes.get(member));
  }

  private checkOverrideType(
    cls: ClassSymbol,
    member: MemberSymbol,
    base: MemberSymbol,
    substitution: Substitution,
    memberTypes: Substitution
  ): void {
    if (cls.isLibrary) return;
    if (!coversVisibility(member.visibility, base.visibility)) {
      this.error(
        member.row,
        `${member.name} は、上書きする ${base.owner?.name ?? ''}.${member.name} より公開範囲を狭くできません。`
      );
    }
    const own = member.kind === 'function' ? member.returnType : member.type;
    const inherited = base.kind === 'function' ? base.returnType : base.type;
    // A type that the member's body has yet to infer is checked against the inherited one where it is inferred.
    if (!own || !inherited) return;
    const expected = substitute(inherited, substitution);
    const actual = substitute(own, memberTypes);
    const fits = base.kind === 'property' && base.isVar ? isSameType(actual, expected) : isSubtype(actual, expected);
    if (!fits) {
      this.error(
        member.row,
        `${member.name} の型 ${typeToString(own)} は、上書きする ${base.owner?.name ?? ''}.${member.name} の型 ${typeToString(expected)} と合いません。`
      );
    }
  }

  private linkDelegates(entry: ClassEntry): void {
    const { symbol } = entry;
    const delegates = new Map<MemberSymbol, ClassEntry['delegateFields'][number]>();
    for (const field of entry.delegateFields) {
      for (const { symbol: member, substitution } of delegateMembers(field.type))
        this.linkDelegateMember(symbol, member, substitution, field, delegates);
    }
  }

  private linkDelegateMember(
    symbol: ClassSymbol,
    member: MemberSymbol,
    substitution: Substitution,
    field: ClassEntry['delegateFields'][number],
    delegates: Map<MemberSymbol, ClassEntry['delegateFields'][number]>
  ): void {
    if (member.kind === 'function' && member.isJavaDefaultMethod) return;
    if (symbol.vtable.get(member.root)?.owner === symbol) {
      const prior = delegates.get(member.root);
      if (prior === undefined || prior === field) return;
      this.error(field.spec.row, `${member.name} は複数の委譲先にあるため、override を書いてください。`);
    }
    const bases = aliasedOverrides(symbol, this.findOverridden(symbol, member, substitution));
    const final = bases.find((base) => !base.owner?.isInterface && !base.isOpen && !base.isAbstract);
    if (final) {
      this.error(field.spec.row, `委譲では ${final.owner?.name ?? ''}.${final.name} を上書きできません。`);
    }
    const forward = this.forwarder(member, field, symbol);
    forward.isLibrary = symbol.isLibrary;
    forward.overridden = bases;
    forward.row = field.spec.row;
    this.delegatedTypes.set(forward, substitution);
    for (const base of bases) {
      delegates.set(base.root, field);
      symbol.vtable.set(base.root, forward);
    }
  }

  /** A member that calls the delegate's implementation of `member`. */
  private forwarder(
    member: MemberSymbol,
    field: ClassEntry['delegateFields'][number],
    owner: ClassSymbol
  ): MemberSymbol {
    const delegate = (receiver: Value): Value => (receiver as KObject).fields[field.slot];
    if (member.kind === 'function') {
      const forward = new FunctionSymbol(member.name);
      Object.assign(forward, member, { owner, isAbstract: false, root: member.root });
      const forwarded = (receiver: Value, args: Value[]): { receiver: Value; args: Value[] } => {
        const dispatcher = delegate(instanceOf(member, receiver, args));
        const index = member.dispatchReceiverIndex;
        if (index === undefined) return { receiver: dispatcher, args };
        const forwardedArgs = [...args];
        forwardedArgs[index] = dispatcher;
        return { receiver, args: forwardedArgs };
      };
      forward.invoke = (frame, receiver, args, callRow) => {
        const target = forwarded(receiver, args);
        return callFunction(member, frame, target.receiver, target.args, callRow);
      };
      if (member.isSuspend)
        forward.invokeSuspend = (frame, receiver, args, callRow) => {
          const target = forwarded(receiver, args);
          return callSuspendFunction(member, frame, target.receiver, target.args, callRow);
        };
      return forward;
    }
    const forward = new PropertySymbol(member.name);
    Object.assign(forward, member, { owner, isAbstract: false, root: member.root });
    forward.get = (frame, receiver) => getPropertyValue(member, frame, delegate(receiver));
    if (member.isVar) {
      forward.set = (frame, receiver, value) => setPropertyValue(member, frame, delegate(receiver), value);
    }
    return forward;
  }

  // Helpers for subclasses.

  protected propertyReprOf(symbol: PropertySymbol): Repr {
    return propertyRepr(symbol);
  }

  protected newFileContext(
    packageName: string,
    isLibrary: boolean,
    isPrimarySource: boolean,
    sourceSet: KotlinSourceSet | undefined
  ): FileContext {
    return {
      packageName,
      isLibrary,
      isPrimarySource,
      sourceSet,
      importedClassifiers: new Map(),
      starClassifiers: new Map(),
      importedEnumEntries: new Map(),
      optIns: [],
      importedFunctions: new Map(),
      importedProperties: new Map(),
      starPackages: [],
    };
  }
}

function cyclicTypeBoundIndex(params: readonly TypeParameterSymbol[]): number {
  interface BoundNode {
    remaining: number;
    dependents: BoundNode[];
  }
  const nodes = new Map<TypeParameterSymbol, BoundNode>(
    params.map((param) => [param, { remaining: 0, dependents: [] }])
  );
  for (const [parameter, node] of nodes) {
    for (const bound of parameter.bounds) {
      const type = resolved(bound);
      const dependency = type.kind === 'param' ? nodes.get(type.param) : undefined;
      if (!dependency) continue;
      dependency.dependents.push(node);
      node.remaining++;
    }
  }
  const ordered = [...nodes.values()].filter(({ remaining }) => remaining === 0);
  for (const node of ordered) {
    for (const dependent of node.dependents) {
      dependent.remaining--;
      if (dependent.remaining === 0) ordered.push(dependent);
    }
  }
  return [...nodes.values()].findIndex(({ remaining }) => remaining > 0);
}

function boundClassifier(bound: KType): ClassSymbol | TypeParameterSymbol | string {
  if (bound.kind === 'class') return bound.cls;
  if (bound.kind === 'param') return bound.param;
  if (bound.kind === 'function') {
    const arity = bound.params.length + Number(bound.receiver !== undefined);
    return functionInterfaceOf(bound)?.cls ?? `${bound.isSuspend ? 'SuspendFunction' : 'Function'}${arity}`;
  }
  return bound.kind;
}

function matchingReceiverSubstitution(first: MemberSymbol, second: MemberSymbol): Substitution | undefined {
  if (first.typeParameters.length !== second.typeParameters.length) return undefined;
  const substitution = new Map<TypeParameterSymbol, KType>(
    first.typeParameters.map((parameter, index) => [
      parameter,
      { kind: 'param', param: second.typeParameters[index], nullable: false },
    ])
  );
  if (!sameTypeParameterBounds(first.typeParameters, substitution, second.typeParameters)) return undefined;
  const left = first.extensionReceiver;
  const right = second.extensionReceiver;
  return (left && right ? isSameType(substitute(left, substitution), right) : left === right)
    ? substitution
    : undefined;
}

function sameTypeParameterBounds(
  first: TypeParameterSymbol[],
  firstTypes: Substitution,
  second: TypeParameterSymbol[],
  secondTypes?: Substitution
): boolean {
  return first.every(({ bounds }, index) => {
    const expected = second[index].bounds;
    const left = bounds.length > 0 ? bounds.map((bound) => substitute(bound, firstTypes)) : [anyType(true)];
    const right = expected.length > 0 ? expected : [anyType(true)];
    return (
      left.length === right.length &&
      right.every((bound) =>
        left.some((actual) => isSameType(actual, secondTypes ? substitute(bound, secondTypes) : bound))
      )
    );
  });
}

function compatibleJvmInheritance(a: MemberSymbol, b: MemberSymbol): boolean {
  return a === b || overriddenMembers(a).has(b) || overriddenMembers(b).has(a) || sameSourceDeclaration(a, b);
}

function declaredJvmMembers(symbol: ClassSymbol): Set<MemberSymbol> {
  const members = new Set([...symbol.members.values()].flat());
  for (const implementation of symbol.vtable.values()) {
    if (implementation.owner === symbol) members.add(implementation);
  }
  return members;
}

function delegateMembers(type: ClassType): Iterable<MemberRef> {
  const selected = new Map<MemberSymbol, MemberRef>();
  const visited = new Set<ClassSymbol>();
  const pending = [type];
  for (const current of pending) {
    if (visited.has(current.cls)) continue;
    visited.add(current.cls);
    const substitution = substitutionOf(current);
    for (const symbol of [...current.cls.members.values()].flat()) {
      if (symbol.visibility === 'private') continue;
      const candidate = { symbol, substitution };
      const previous = selected.get(symbol.root);
      if (!previous || narrowerDelegate(candidate, previous)) selected.set(symbol.root, candidate);
    }
    pending.push(...current.cls.supertypes.map((parent) => substitute(parent, substitution) as ClassType));
  }
  return selected.values();
}

function narrowerDelegate(candidate: MemberRef, previous: MemberRef): boolean {
  if (overriddenMembers(candidate.symbol).has(previous.symbol)) return true;
  const result = resultType(candidate);
  const earlier = resultType(previous);
  return result !== undefined && earlier !== undefined && isSubtype(result, earlier) && !isSubtype(earlier, result);
}

function sameSourceDeclaration(a: MemberSymbol, b: MemberSymbol): boolean {
  if (a.kind !== b.kind || a.name !== b.name) return false;
  const leftReceiver = a.extensionReceiver;
  const rightReceiver = b.extensionReceiver;
  const sameReceiver =
    leftReceiver && rightReceiver ? isSameType(leftReceiver, rightReceiver) : leftReceiver === rightReceiver;
  if (!sameReceiver) return false;
  if (a.kind === 'function' && b.kind === 'function') {
    if (a.params.length !== b.params.length) return false;
    if (!a.params.every((parameter, index) => isSameType(parameter.type, b.params[index].type))) return false;
  }
  const first = a.kind === 'property' ? a.type : a.returnType;
  const second = b.kind === 'property' ? b.type : b.returnType;
  return !first || !second || isSubtype(first, second) || isSubtype(second, first);
}

/** A parameter as the key of a native names it, such as `vararg T`. */
function nativeParameterText(param: ParameterDecl): string {
  const type = param.type ? typeRefText(param.type) : '';
  return param.modifiers.keywords.has('vararg') ? `vararg ${type}` : type;
}

function isFinalClassMember(member: MemberSymbol): boolean {
  return !member.isOpen && !member.isAbstract && !member.owner?.isInterface;
}

function declaredFunction(symbol: ClassSymbol, name: string, paramCount: number): FunctionSymbol | undefined {
  return symbol.members
    .get(name)
    ?.find(
      (member): member is FunctionSymbol =>
        member.kind === 'function' && !member.extensionReceiver && member.params.length === paramCount
    );
}

/** Adds a member that Kotlin generates for a data class, such as `toString` or `component1`. */
function addGenerated(
  symbol: ClassSymbol,
  name: string,
  params: ParameterSymbol[],
  returnType: KType,
  invoke: FunctionSymbol['invoke'],
  isOverride: boolean
): FunctionSymbol {
  const generated = new FunctionSymbol(name);
  generated.owner = symbol;
  generated.params = params;
  generated.returnType = returnType;
  generated.isOverride = isOverride;
  generated.isOperator = name.startsWith('component');
  generated.isLibrary = symbol.isLibrary;
  generated.invoke = invoke;
  generated.row = symbol.row;
  symbol.addMember(generated);
  return generated;
}

function inlineParameterFlags(
  param: ParameterDecl,
  type: KType,
  isInline: boolean
): Pick<ParameterSymbol, 'inlineMode' | 'blocksNonlocalControl'> {
  const { keywords } = param.modifiers;
  const inlinable =
    isInline && !keywords.has('vararg') && !keywords.has('noinline') && resolved(type).kind === 'function';
  return {
    inlineMode: inlinable ? (keywords.has('crossinline') ? 'crossinline' : 'inline') : undefined,
    blocksNonlocalControl: keywords.has('crossinline') || keywords.has('noinline'),
  };
}
