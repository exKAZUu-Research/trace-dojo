// code-gauge-allow-file fileNcss -- the file holds one layer of the compiler, whose parts share its state.
import { type AnnotationSite, annotationSite } from './annotationSites';
import type {
  Annotation,
  Expression,
  Import,
  KotlinSourceSet,
  Modifiers,
  NamedTypeRef,
  Statement,
  TypeProjectionRef,
  TypeRef,
} from './ast';
import {
  compileError,
  type Core,
  type Eval,
  Flow,
  FunctionContext,
  nestedClassifiersInHierarchy,
  PackageScope,
  readSlot,
  ReceiverSymbol,
  Scope,
  typeMismatchMessage,
} from './compilerBase';
import { unavailableFunction, unavailableJavaFeature, unavailableMessage } from './convertSupport';
import { keyOf } from './flowKeys';
import { assignedNames } from './flowWrites';
import { isJavaTypeAlias, knownLibraryDeclaration } from './libraryApi';
import type { Frame } from './runtime';
import type {
  ClassSymbol,
  DeclarationAnnotationEffects,
  DeprecationLevel,
  FunctionSymbol,
  InlineParameterMode,
  MemberSymbol,
  PropertySymbol,
  TypeParameterSymbol,
  Visibility,
} from './symbols';
import { TypeAliasSymbol, VariableSymbol } from './symbols';
import {
  anyType,
  approximatedReadType,
  asSuper,
  declaredSupertypes,
  isSubtype,
  memberSubstitutionOf,
  substitutionOf,
} from './typeRelations';
import {
  childTypes,
  type ClassType,
  classType,
  type CommonClassContract,
  isNullable,
  type KType,
  NOTHING,
  nullable,
  physicalType,
  resolved,
  substitute,
  type Substitution,
  type TypeArgument,
} from './types';
import { Cell, type KObject, type PrimitiveKind, type Value } from './values';

/** The package of `Turtle`, which no program can name. */
export const TURTLE_PACKAGE = 'tracedojo';

/** The packages every Kotlin file imports, and `Turtle`'s, which trace-dojo provides to every program. */
export const DEFAULT_IMPORTS = [
  TURTLE_PACKAGE,
  'kotlin',
  'kotlin.annotation',
  'kotlin.collections',
  'kotlin.comparisons',
  'kotlin.io',
  'kotlin.ranges',
  'kotlin.sequences',
  'kotlin.text',
  'java.lang',
  'kotlin.jvm',
];

export type Classifier = ClassSymbol | TypeAliasSymbol;

interface ClassifierBinding {
  symbol: Classifier;
  contract?: CommonClassContract;
}

interface ImportClassBinding extends ClassBinding {
  throughOrdinaryAlias?: boolean;
}

export interface ClassBinding {
  alias?: TypeAliasSymbol;
  cls: ClassSymbol;
  contract?: CommonClassContract;
}

/** The names a file sees beyond its own scopes: its package, its imports, and the default imports. */
export interface FileContext {
  packageName: string;
  isLibrary: boolean;
  isPrimarySource: boolean;
  sourceSet: KotlinSourceSet | undefined;
  deferredInitialization?: { facade: ClassSymbol; initializers: ((frame: Frame) => void)[] };
  importedClassifiers: Map<string, { symbol: Classifier | string; source: Import; contract?: CommonClassContract }>;
  starClassifiers: Map<string, ClassifierBinding[]>;
  /**
   * The enum entries the file imports by name, by the name it uses, which an alias may give, as `RED` of
   * `import demo.Color.RED`: their enum class and their own name.
   */
  importedEnumEntries: Map<string, { explicit: ImportedEnumEntry[]; wildcard: ImportedEnumEntry[] }>;
  importedFunctions: Map<string, FunctionSymbol[]>;
  importedProperties: Map<string, PropertySymbol[]>;
  /** The packages of the file's `import p.*`, which come before the default imports. */
  starPackages: string[];
  /** The opt-in markers that `@file:OptIn` opts the whole file in to. */
  optIns: ClassSymbol[];
}

interface ImportedEnumEntry {
  owner: ClassSymbol;
  entry: string;
  contract?: CommonClassContract;
}

type FileDeclaration = ClassSymbol | FunctionSymbol | PropertySymbol | TypeAliasSymbol;

interface TypeBoundCheck {
  type: KType;
  row: number;
  includesChildren: boolean;
  deferred: ReadonlySet<TypeParameterSymbol>;
}

/** A member found on a receiver's type, with the type arguments that the receiver gives its class. */
export interface MemberRef<T extends MemberSymbol = MemberSymbol> {
  symbol: T;
  substitution: Substitution;
}

export abstract class CompilerCore {
  protected core!: Core;
  readonly packages: Map<string, PackageScope>;
  protected readonly packagePrefixes = new Set<string>();
  protected file!: FileContext;
  protected flow = new Flow();
  /** The rows of `// atomic` annotations, which mark the functions declared on or before them. */
  protected atomicRows: ReadonlySet<number> = new Set();
  protected readonly claimedAtomicRows = new Set<number>();
  /** Whether the program records the steps of its statements, which only traces do. */
  protected recordsProgramSteps = false;

  protected get recordsSteps(): boolean {
    return this.recordsProgramSteps && this.file.isPrimarySource;
  }
  private pendingTypeBounds: (() => void)[] | undefined;
  private aliasParameters: ReadonlySet<TypeParameterSymbol> = new Set();
  private readonly aliasImportTargets = new WeakMap<
    TypeAliasSymbol,
    { file: FileContext; scope: Scope | undefined; path: string[] }
  >();

  constructor(packages: Map<string, PackageScope>) {
    this.packages = packages;
    for (const name of packages.keys()) this.recordPackagePrefixes(name);
  }

  protected error(row: number, message: string): never {
    throw compileError(row, message);
  }

  protected unavailable(row: number, what: string): never {
    throw compileError(row, unavailableMessage(what));
  }

  protected rejectUnavailableLibraryReference(path: string, row: number): void {
    const known = knownLibraryDeclaration(path, this.visiblePackageLevels());
    const qualified = known && isJavaPath(known) ? known : path;
    const unavailable = unavailableJavaFeature(qualified);
    if (unavailable) this.unavailable(row, unavailable);
    if (isJavaPath(qualified)) {
      this.unavailable(row, `Java のクラスの直接の利用（${qualified}）`);
    }
    if (known) this.unavailable(row, known);
    const unavailableName = unavailableFunction(path);
    if (unavailableName) this.unavailable(row, unavailableName);
  }

  protected abstract validateAnnotations(scope: Scope, modifiers: Modifiers, site: AnnotationSite): void;
  protected abstract checkAnnotations(
    scope: Scope,
    annotations: Annotation[],
    site: AnnotationSite,
    seen?: Set<string>
  ): void;
  protected abstract checkAnnotationAfterHeaders(scope: Scope, annotations: Annotation[], site: AnnotationSite): void;

  protected resolvedAnnotationClass(scope: Scope, annotation: Annotation): ClassSymbol | undefined {
    return this.findScopedClass(scope, annotation.path);
  }

  protected builtinAnnotation(
    scope: Scope,
    annotations: readonly Annotation[],
    qualifiedName: string
  ): Annotation | undefined {
    if (annotations.length === 0) return undefined;
    const builtin = this.findQualifiedClass(qualifiedName.split('.'));
    if (!builtin?.isLibrary) return undefined;
    return annotations.find((annotation) => this.resolvedAnnotationClass(scope, annotation) === builtin);
  }

  /** The opt-in markers among annotations: annotation classes that `@RequiresOptIn` marks with an error level. */
  protected abstract optInMarkersOf(scope: Scope, annotations: Annotation[]): ClassSymbol[];

  /** The markers annotations opt their declaration in to: those `@OptIn` names and the markers it carries. */
  protected abstract optInsOf(scope: Scope, annotations: Annotation[]): ClassSymbol[];

  /** The opt-in markers the code being compiled is opted in to. */
  protected currentOptIns: ReadonlySet<ClassSymbol> = new Set();
  protected optInChecksDeferred = false;

  protected withExpressionAnnotations<T>(
    scope: Scope,
    target: { kind: string; annotations?: Annotation[] },
    run: () => T,
    expected?: KType
  ): T {
    const annotations = target.annotations ?? [];
    const optIns = this.optInsOf(scope, annotations);
    const isFunction = target.kind === 'lambda' || target.kind === 'anonymousFunction';
    const site = annotationSite(isFunction ? ['FUNCTION', 'EXPRESSION'] : ['EXPRESSION']);
    const type = expected && resolved(expected);
    if (isFunction && type?.kind === 'function' && type.isSuspend) site.synchronizedRestriction = 'suspend 関数';
    return this.withOptIns(optIns, () => {
      if (!this.file.isLibrary) this.checkAnnotations(scope, annotations, site);
      return run();
    });
  }

  protected withOptIns<T>(added: Iterable<ClassSymbol>, run: () => T): T {
    return this.withOptInScope([...this.currentOptIns, ...added], run);
  }

  protected withOptInScope<T>(markers: Iterable<ClassSymbol>, run: () => T): T {
    const saved = this.currentOptIns;
    this.currentOptIns = new Set(markers);
    try {
      return run();
    } finally {
      this.currentOptIns = saved;
    }
  }

  /** The markers code in a class is opted in to: the file's, and each enclosing class's. */
  protected classOptIns(cls: ClassSymbol | undefined): ClassSymbol[] {
    const optIns = [...this.file.optIns];
    for (let current = cls; current; current = current.outer) optIns.push(...current.optIns);
    return optIns;
  }

  protected requireOptIn(markers: readonly ClassSymbol[], name: string, row: number): void {
    if (this.file.isLibrary || this.optInChecksDeferred) return;
    const marker = markers.find((candidate) => !this.currentOptIns.has(candidate));
    if (!marker) return;
    this.error(row, `${name} を使うには、${marker.kotlinName} へのオプトインが必要です。`);
  }

  protected requireClassifierOptIn(cls: ClassSymbol, row: number, contract = this.commonContractOf(cls)): void {
    for (const { owner, common } of this.classifierOwnersWithContracts(cls, contract)) {
      if (common) this.checkCommonClassifierAnnotations(owner, row, common);
      else this.requireOptIn(owner.optInMarkers, owner.name, row);
    }
  }

  protected *classifierOwnersWithContracts(
    cls: ClassSymbol,
    contract = this.commonContractOf(cls)
  ): Iterable<{ owner: ClassSymbol; common: CommonClassContract | undefined }> {
    for (let owner: ClassSymbol | undefined = cls; owner; owner = owner.outer) {
      yield { owner, common: owner === cls ? contract : this.commonContractOf(owner) };
    }
  }

  protected withOptInChecksDeferred<T>(deferred: boolean, run: () => T): T {
    const saved = this.optInChecksDeferred;
    this.optInChecksDeferred = deferred;
    try {
      return run();
    } finally {
      this.optInChecksDeferred = saved;
    }
  }

  /** The level of a declaration's `@Deprecated`, whose `ERROR` and `HIDDEN` reject uses of the declaration. */
  protected abstract deprecationLevel(scope: Scope, modifiers: Modifiers): DeprecationLevel | undefined;

  private readonly declarationOrigins = new WeakMap<
    FileDeclaration,
    { file: FileContext; owner: ClassSymbol | undefined; isActual: boolean }
  >();
  protected commonActuals: ReadonlySet<FileDeclaration> | undefined;
  protected readonly commonClassContracts = new Map<string, CommonClassContract>();
  private readonly contractsByClassifier = new WeakMap<Classifier, CommonClassContract>();
  private readonly commonMemberViews = new WeakMap<MemberSymbol, MemberSymbol>();
  protected readonly commonMemberContracts = new WeakMap<MemberSymbol, CommonClassContract>();
  private readonly jvmMemberViews = new WeakMap<MemberSymbol, MemberSymbol>();
  private readonly implementationMembers = new WeakMap<MemberSymbol, MemberSymbol>();
  private readonly pendingCommonClassifierUses: (() => void)[] = [];

  protected recordDeclarationOrigin(
    symbol: FileDeclaration,
    file: FileContext,
    isActual: boolean,
    aliasOwner?: ClassSymbol
  ): void {
    if (file.isLibrary) return;
    const owner = 'owner' in symbol ? symbol.owner : 'outer' in symbol ? symbol.outer : aliasOwner;
    this.declarationOrigins.set(symbol, { file, owner, isActual });
    if ('outer' in symbol) symbol.isCommonSource = file.sourceSet === 'common';
    if (!owner && isActual && (symbol instanceof TypeAliasSymbol || 'outer' in symbol)) {
      const contract = this.commonClassContracts.get(`${file.packageName}\0${symbol.name}`);
      if (contract) this.contractsByClassifier.set(symbol, contract);
    }
  }

  protected isDeclarationInFileScope(
    symbol: FileDeclaration,
    file = this.file,
    visibility: Visibility = symbol.visibility
  ): boolean {
    if (file.isLibrary) return true;
    const origin = this.declarationOrigins.get(symbol);
    return !origin || file === origin.file || visibility !== 'private' || origin.owner !== undefined;
  }

  protected declarationsShareFile(first: FileDeclaration, second: FileDeclaration): boolean {
    return this.declarationOrigins.get(first)?.file === this.declarationOrigins.get(second)?.file;
  }

  protected isDeclarationInSourceSet(symbol: FileDeclaration): boolean {
    if (this.file.sourceSet !== 'common') return true;
    const actual = 'root' in symbol ? this.implementationMemberOf(symbol) : symbol;
    const origin = this.declarationOrigins.get(actual);
    if (origin?.file.sourceSet !== 'jvm' || origin.owner) return true;
    return this.commonActuals?.has(actual) ?? origin.isActual;
  }

  protected commonContractOf(symbol: Classifier): CommonClassContract | undefined {
    return this.file.sourceSet === 'common' ? this.contractsByClassifier.get(symbol) : undefined;
  }

  protected bindNestedContract(symbol: Classifier, contract: CommonClassContract): void {
    this.contractsByClassifier.set(symbol, contract);
  }

  protected withCommonContract(type: ClassType, symbol: Classifier): ClassType {
    const commonContract = this.commonContractOf(symbol);
    return commonContract ? { ...type, commonContract } : type;
  }

  protected typeInSource<T extends KType>(type: T): T {
    return this.file.sourceSet === 'jvm' ? (physicalType(type) as T) : type;
  }

  protected readonly boundsInSource = (parameter: TypeParameterSymbol): KType[] =>
    parameter.bounds.map((type) => this.typeInSource(type));

  protected implementationMemberOf<T extends MemberSymbol>(symbol: T): T {
    return (this.implementationMembers.get(symbol) as T | undefined) ?? symbol;
  }

  protected bindCommonMember<T extends MemberSymbol>(
    symbol: T,
    signature: Partial<T>,
    contract: CommonClassContract | undefined
  ): void {
    const view = new Proxy(symbol, {
      get(target, key, receiver) {
        return Object.hasOwn(signature, key) ? Reflect.get(signature, key) : Reflect.get(target, key, receiver);
      },
    });
    this.registerMemberView(view, symbol);
    if (!contract) this.commonMemberViews.set(symbol, view);
    else if (view.kind === 'function' && view.isConstructor) contract.constructors.push(view);
    else {
      const members = contract.members.get(symbol.name) ?? [];
      members.push(view);
      contract.members.set(symbol.name, members);
    }
    if (contract) this.commonMemberContracts.set(view, contract);
  }

  // code-gauge-allow functionCognitiveComplexity -- The two source views preserve the identity and signatures of the same symbol.
  protected memberInSource<T extends MemberSymbol>(symbol: T): T {
    if (this.file.sourceSet === 'common') return (this.commonMemberViews.get(symbol) as T | undefined) ?? symbol;
    if (this.file.sourceSet !== 'jvm') return symbol;
    const declaration = this.implementationMemberOf(symbol);
    if (this.declarationOrigins.get(declaration)?.file.sourceSet !== 'common') return symbol;
    const existing = this.jvmMemberViews.get(declaration) as T | undefined;
    if (existing) return existing;
    const view = new Proxy(declaration, {
      get(target, key, receiver) {
        if (key === 'extensionReceiver') return target.extensionReceiver && physicalType(target.extensionReceiver);
        if (target.kind === 'property' && key === 'type') return target.type && physicalType(target.type);
        if (target.kind === 'function') {
          if (key === 'returnType') return target.returnType && physicalType(target.returnType);
          if (key === 'params') return target.params.map((param) => ({ ...param, type: physicalType(param.type) }));
        }
        return Reflect.get(target, key, receiver);
      },
    });
    this.registerMemberView(view, declaration);
    this.jvmMemberViews.set(declaration, view);
    return view;
  }

  private registerMemberView(view: MemberSymbol, symbol: MemberSymbol): void {
    this.implementationMembers.set(view, symbol);
    const origin = this.declarationOrigins.get(symbol);
    if (origin) this.declarationOrigins.set(view, origin);
  }

  protected canNameTypeAlias(scope: Scope | undefined, alias: TypeAliasSymbol): boolean {
    if (
      !this.isDeclarationInFileScope(alias) ||
      !this.isDeclarationInSourceSet(alias) ||
      (!this.file.isLibrary && this.effectiveDeprecation(alias) === 'HIDDEN')
    )
      return false;
    const owner = this.declarationOrigins.get(alias)?.owner;
    if (!owner || (alias.visibility !== 'private' && alias.visibility !== 'protected')) return true;
    return this.canSeeNestedClass(scope, owner, alias.visibility);
  }

  protected isHidden(symbol: ClassSymbol | FunctionSymbol | PropertySymbol): boolean {
    return (
      !this.isDeclarationInFileScope(symbol) ||
      !this.isDeclarationInSourceSet(symbol) ||
      (!this.file.isLibrary && this.effectiveDeprecation(symbol) === 'HIDDEN')
    );
  }

  protected checkDeprecated(symbol: FileDeclaration, row: number, contract?: CommonClassContract): void {
    this.checkDeprecationLevel(this.effectiveDeprecation(symbol, contract), symbol.name, row, symbol.isLibrary);
  }

  protected checkDeprecationLevel(
    level: DeprecationLevel | undefined,
    name: string,
    row: number,
    isLibrary: boolean
  ): void {
    if (this.file.isLibrary) return;
    if (level === 'HIDDEN') this.error(row, `${name} が見つかりません。`);
    if (level === 'ERROR')
      this.error(
        row,
        isLibrary
          ? `${name} は Kotlin で非推奨になり、使用できません。`
          : `${name} は @Deprecated で使えなくされています。`
      );
  }

  private effectiveDeprecation(symbol: FileDeclaration, contract?: CommonClassContract): DeprecationLevel | undefined {
    if ('root' in symbol) return this.memberInSource(symbol).deprecation;
    const common = contract ?? this.commonContractOf(symbol);
    return common ? common.annotations?.deprecation : symbol.deprecation;
  }

  protected checkCommonClassifierAnnotations(symbol: Classifier, row: number, contract: CommonClassContract): void {
    if (contract.annotations) {
      this.checkDeprecated(symbol, row, contract);
      this.requireOptIn(contract.annotations.optInMarkers, symbol.name, row);
      return;
    }
    this.pendingCommonClassifierUses.push(
      this.preserveSourceContext(() => this.checkCommonClassifierAnnotations(symbol, row, contract))
    );
  }

  protected preserveSourceContext(check: () => void): () => void {
    const { file, currentOptIns } = this;
    return () => {
      const saved = this.file;
      this.file = file;
      try {
        this.withOptInScope(currentOptIns, check);
      } finally {
        this.file = saved;
      }
    };
  }

  protected validatePendingCommonClassifierUses(): void {
    for (const check of this.pendingCommonClassifierUses.splice(0)) check();
  }

  protected enclosingInlineDeclaration(context: FunctionContext | undefined): FunctionContext['inlineDeclaration'] {
    for (let current = context; current; current = current.parent) {
      if (current.inlineDeclaration) return current.inlineDeclaration;
    }
    return undefined;
  }

  protected publishedInlineCaller(context: FunctionContext | undefined): FunctionContext['inlineDeclaration'] {
    const caller = this.enclosingInlineDeclaration(context);
    return caller && caller.visibility !== 'private' && isPublishedDeclaration(caller.symbol) ? caller : undefined;
  }

  protected checkInlineVisibility(
    context: FunctionContext | undefined,
    symbol: ClassSymbol | FunctionSymbol | PropertySymbol,
    row: number,
    visibility = symbol.visibility
  ): void {
    if (this.file.isLibrary) return;
    const caller = this.publishedInlineCaller(context);
    if (!caller) return;
    if (
      !isPublishedDeclaration(symbol, visibility) ||
      (caller.visibility !== 'protected' && visibility === 'protected')
    )
      this.error(row, `公開されたインライン関数から ${symbol.name} にはアクセスできません。`);
  }

  protected packageScope(name: string): PackageScope {
    let scope = this.packages.get(name);
    if (!scope) {
      scope = new PackageScope();
      this.packages.set(name, scope);
      this.recordPackagePrefixes(name);
    }
    return scope;
  }

  private recordPackagePrefixes(name: string): void {
    for (let end = name.lastIndexOf('.'); end > 0; end = name.lastIndexOf('.', end - 1)) {
      const prefix = name.slice(0, end);
      if (this.packagePrefixes.has(prefix)) break;
      this.packagePrefixes.add(prefix);
    }
  }

  /** The packages whose top-level declarations a file sees, nearest first, grouped by how near they are. */
  protected visiblePackageLevels(): string[][] {
    return [[this.file.packageName], [...new Set(this.file.starPackages)], DEFAULT_IMPORTS];
  }

  // Types.

  /** @param allowsBareClass Whether a generic class may be written without arguments, as `is List` may. */
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  resolveType(scope: Scope, ref: TypeRef, allowsBareClass = false): KType {
    if (ref.annotations?.length)
      this.checkAnnotationAfterHeaders(
        scope,
        ref.annotations,
        annotationSite(['TYPE'], ref.isExtensionReceiver ? ['receiver'] : [])
      );
    if (ref.kind === 'function') {
      return {
        kind: 'function',
        receiver: ref.receiver ? this.resolveType(scope, ref.receiver) : undefined,
        params: ref.params.map((param) => this.resolveType(scope, param)),
        returnType: this.resolveType(scope, ref.returnType),
        nullable: ref.nullable,
        isSuspend: ref.isSuspend || undefined,
      };
    }
    const [first, ...rest] = ref.parts;
    if (rest.length === 0) {
      const simple = this.resolveSimpleType(scope, ref, first);
      if (simple) return simple;
    }
    const local = this.findClassBinding(scope, first.name, rest.length > 0);
    const names = ref.parts.map((part) => part.name);
    const alias = !local && rest.length > 0 ? this.resolveQualifiedTypeAlias(scope, ref, names) : undefined;
    if (alias) return alias;
    const found = local ? undefined : this.findQualifiedClass(names);
    const qualified = found && this.canName(found) ? this.qualifiedClassRoot(found) : undefined;
    const cls = local?.cls ?? qualified?.cls;
    if (!cls) {
      if (this.findWildcardClassifiers(scope, first.name).length > 1)
        this.error(ref.row, `型 ${first.name} が複数の * import にあります。`);
      const path = names.join('.');
      this.rejectUnavailableLibraryReference(path, ref.row);
      this.error(ref.row, `型 ${path} が見つかりません。`);
    }
    const consumed = qualified ? ref.parts.length - qualified.depth : 1;
    const contract = local ? local.contract : this.commonContractOf(cls);
    return this.resolveClassType(scope, ref, cls, consumed, allowsBareClass, contract);
  }

  private resolveQualifiedTypeAlias(scope: Scope, ref: NamedTypeRef, names: string[]): KType | undefined {
    const qualifier = names.slice(0, -1);
    const part = ref.parts[qualifier.length];
    const alias =
      this.packages.get(qualifier.join('.'))?.typeAliases.get(part.name) ??
      this.findQualifiedClass(qualifier)?.typeAliases.get(part.name);
    if (!alias) return undefined;
    this.checkStaticQualifierArguments(ref, qualifier.length);
    return this.expandTypeAlias(scope, alias, part.args, ref.nullable, ref.row);
  }

  // code-gauge-allow functionCognitiveComplexity -- Type parameters, Nothing, and aliases share precedence over the remaining lookup.
  private resolveSimpleType(scope: Scope, ref: NamedTypeRef, first: NamedTypeRef['parts'][number]): KType | undefined {
    const param = this.findTypeParameter(scope, first.name);
    if (param) {
      if (first.args.length > 0) this.error(ref.row, `型引数 ${first.name} には型引数を書けません。`);
      if (ref.nonNullIntersection) this.checkNonNullIntersection(scope, ref.nonNullIntersection, param, ref.row);
      return {
        kind: 'param',
        param,
        nullable: ref.nullable,
        definitelyNonNull: ref.nonNullIntersection ? true : undefined,
        allowsUnsafeVariance:
          ref.annotations && this.builtinAnnotation(scope, ref.annotations, 'kotlin.UnsafeVariance') ? true : undefined,
      };
    }
    if (ref.nonNullIntersection) this.error(ref.row, '& Any の前には、型引数を書いてください。');
    if (first.name === 'Nothing' && !this.findClass(scope, 'Nothing')) {
      return ref.nullable ? nullable(NOTHING) : NOTHING;
    }
    const alias = this.findTypeAlias(scope, first.name);
    return alias && this.expandTypeAlias(scope, alias, first.args, ref.nullable, ref.row);
  }

  private checkNonNullIntersection(scope: Scope, right: TypeRef, param: TypeParameterSymbol, row: number): void {
    const type = resolved(this.resolveType(scope, right));
    if (type.kind !== 'class' || type.cls !== this.core.any || type.nullable)
      this.error(right.row, '& の後には、null を許容しない kotlin.Any を書いてください。');
    this.checkWhenBoundsAreKnown(() => {
      if (!isNullable({ kind: 'param', param, nullable: false }))
        this.error(row, '& の前には、null を許容する境界を持つ型引数を書いてください。');
    });
  }

  // code-gauge-allow functionCognitiveComplexity -- The qualified type walk tracks outer arguments and the common declaration together.
  private resolveClassType(
    scope: Scope,
    ref: NamedTypeRef,
    cls: ClassSymbol,
    consumed: number,
    allowsBareClass: boolean,
    commonContract: CommonClassContract | undefined
  ): KType {
    const argumentsPart = ref.parts[consumed - 1];
    // A qualifier such as `Map` in `Map.Entry<K, V>` can leave out its own type arguments.
    const isQualifier = consumed < ref.parts.length;
    let outer = cls.isInner && cls.outer ? this.implicitOuterType(scope, cls.outer, ref.row) : undefined;
    let args = this.resolveClassPartArguments(scope, cls, argumentsPart, outer, ref.row, isQualifier, allowsBareClass);
    for (const [index, part] of ref.parts.slice(consumed).entries()) {
      const nestedContract = commonContract?.nested.get(part.name);
      if (commonContract && !nestedContract) this.error(ref.row, `型 ${cls.name}.${part.name} が見つかりません。`);
      const nestedAlias = cls.typeAliases.get(part.name);
      if (nestedAlias && index === ref.parts.length - consumed - 1) {
        this.checkStaticQualifierArguments(ref, consumed + index);
        return this.expandTypeAlias(scope, nestedAlias, part.args, ref.nullable, ref.row);
      }
      const nested: ClassSymbol | undefined = cls.nested.get(part.name);
      if (!nested) this.error(ref.row, `型 ${cls.name}.${part.name} が見つかりません。`);
      if (!nested.isInner) this.checkStaticQualifierArguments(ref, consumed + index);
      if (nested.isInner && args.length !== cls.typeParameters.length)
        this.error(ref.row, `内部クラス ${nested.name} の前に、型 ${cls.name} の型引数を書いてください。`);
      outer = nested.isInner ? { kind: 'class', cls, args, outer, nullable: false, commonContract } : undefined;
      cls = nested;
      commonContract = nestedContract;
      const qualifiesNested = index < ref.parts.length - consumed - 1;
      args = this.resolveClassPartArguments(scope, cls, part, outer, ref.row, qualifiesNested, allowsBareClass);
    }
    this.checkNestedAccessible(scope, cls, ref.row, commonContract, true);
    const type: ClassType = { kind: 'class', cls, args, nullable: ref.nullable, outer, commonContract };
    return this.functionTypeOfClass(type) ?? this.typeInSource(type);
  }

  private implicitOuterType(scope: Scope, outer: ClassSymbol, row: number): ClassType {
    for (let current: Scope | undefined = scope; current; current = current.parent) {
      const cls = current.staticClass;
      if (!cls) continue;
      const match = asSuper(cls.selfType, outer);
      if (match) return match;
      if (!cls.isInner && !cls.isLocal) break;
    }
    const type = outer.selfType;
    for (let enclosing: ClassType | undefined = type; enclosing; enclosing = enclosing.outer)
      if (enclosing.args.length > 0)
        this.error(row, `内部クラスの前に、型 ${enclosing.cls.name} の型引数を書いてください。`);
    return type;
  }

  private functionTypeOfClass({ cls, args, nullable }: ClassType): KType | undefined {
    if (this.file.isLibrary || !this.core.functionInterfaces.includes(cls)) return undefined;
    const types = args.flatMap((argument) => (argument.variance === 'star' ? [] : [argument.type]));
    if (types.length !== args.length) return undefined;
    return {
      kind: 'function',
      receiver: undefined,
      params: types.slice(0, -1),
      returnType: types.at(-1) as KType,
      nullable,
      hasImmediateProjections: args.some(({ variance }) => variance !== 'inv') ? true : undefined,
    };
  }

  private checkStaticQualifierArguments(ref: NamedTypeRef, qualifierCount: number): void {
    const explicit = ref.parts.slice(0, qualifierCount).find((part) => part.args.length > 0);
    if (explicit) this.error(ref.row, `入れ子の型の前に書く ${explicit.name} には、型引数を書けません。`);
  }

  // code-gauge-allow functionParameterCount -- the qualifiers and the optional inference context determine omitted type arguments.
  private resolveClassPartArguments(
    scope: Scope,
    cls: ClassSymbol,
    part: NamedTypeRef['parts'][number],
    outer: ClassType | undefined,
    row: number,
    isQualifier: boolean,
    allowsBareClass: boolean
  ): TypeArgument[] {
    if (part.args.length === 0) {
      if (isQualifier) return [];
      if (allowsBareClass) return cls.typeParameters.map(() => ({ variance: 'star' }));
    }
    return this.resolveArguments(scope, cls, part.args, row, outer);
  }

  private qualifiedClassRoot(target: ClassSymbol): { cls: ClassSymbol; depth: number } {
    let cls = target;
    let depth = 0;
    while (cls.outer) {
      cls = cls.outer;
      depth++;
    }
    return { cls, depth };
  }

  private resolveArguments(
    scope: Scope,
    cls: ClassSymbol,
    refs: TypeProjectionRef[],
    row: number,
    outer?: ClassType
  ): TypeArgument[] {
    if (refs.length !== cls.typeParameters.length) {
      if (refs.length === 0) this.error(row, `型 ${cls.name} には型引数が ${cls.typeParameters.length} 個要ります。`);
      this.error(row, `型 ${cls.name} の型引数の数が違います。`);
    }
    const args = refs.map((projection, index): TypeArgument => {
      if (projection.star) return { variance: 'star' };
      const variance = projection.variance ?? 'inv';
      const parameter = cls.typeParameters[index];
      if (variance !== 'inv' && parameter.variance !== 'inv' && variance !== parameter.variance)
        this.error(
          row,
          `型 ${cls.name} の型引数 ${parameter.name} では ${parameter.variance} と ${variance} が競合します。`
        );
      return { variance, type: this.resolveType(scope, projection.type) };
    });
    if (!this.file.isLibrary && cls.typeParameters.length > 0) {
      const type: ClassType = { kind: 'class', cls, args, nullable: false, outer };
      this.queueTypeBounds(type, row, false);
    }
    return args;
  }

  protected checkTypeBoundsAfter<T>(resolve: () => T): T {
    if (this.pendingTypeBounds) return resolve();
    const pending: NonNullable<CompilerCore['pendingTypeBounds']> = [];
    this.pendingTypeBounds = pending;
    try {
      const result = resolve();
      for (const check of pending) check();
      return result;
    } finally {
      this.pendingTypeBounds = undefined;
    }
  }

  private queueTypeBounds(type: KType, row: number, includesChildren: boolean): void {
    const check = { type, row, includesChildren, deferred: this.aliasParameters };
    this.checkWhenBoundsAreKnown(() => this.checkTypeBounds(check));
  }

  protected checkWhenBoundsAreKnown(check: () => void): void {
    if (this.pendingTypeBounds) this.pendingTypeBounds.push(this.preserveSourceContext(check));
    else check();
  }

  private checkTypeBounds({ type, row, includesChildren, deferred }: TypeBoundCheck): void {
    for (const { argument, bound } of this.typeBounds(type, includesChildren)) {
      if (deferred.size > 0 && (mentionsParameter(argument, deferred) || mentionsParameter(bound, deferred))) continue;
      if (!isSubtype(argument, bound)) this.error(row, typeMismatchMessage(bound, argument));
    }
  }

  protected *typeBounds(type: KType, includesChildren: boolean): Iterable<{ argument: KType; bound: KType }> {
    if (type.kind === 'class') {
      const substitution = substitutionOf(type);
      for (const [index, parameter] of type.cls.typeParameters.entries()) {
        const argument = type.args[index];
        if (!argument || argument.variance === 'star') continue;
        for (const bound of this.boundsInSource(parameter))
          yield { argument: argument.type, bound: substitute(bound, substitution) };
      }
    }
    if (includesChildren) for (const child of childTypes(type)) yield* this.typeBounds(child, true);
  }

  protected findTypeParameter(scope: Scope | undefined, name: string): TypeParameterSymbol | undefined {
    for (let current = scope; current; current = current.parent) {
      const found = current.typeParameters.get(name);
      if (found) return found;
      if (current.hidesOuterTypeParameters) break;
    }
    return undefined;
  }

  /** A type alias's expansion with the type arguments of a use, as `StrMap<Int>` is `Map<String, Int>`. */
  protected expandTypeAlias(
    scope: Scope,
    alias: TypeAliasSymbol,
    refs: TypeProjectionRef[],
    isNullable: boolean,
    row: number
  ): KType {
    if (!this.canNameTypeAlias(scope, alias)) this.error(row, `型の別名 ${alias.name} はここから使えません。`);
    const expansion = this.typeAliasExpansion(alias, row);
    if (refs.length !== alias.typeParameters.length) this.error(row, `型の別名 ${alias.name} の型引数の数が違います。`);
    const argumentsByParameter = new Map<TypeParameterSymbol, KType>();
    for (const [index, projection] of refs.entries()) {
      if (projection.star || projection.variance) this.unavailable(row, '型の別名に書く型引数の型投影');
      argumentsByParameter.set(alias.typeParameters[index], this.resolveType(scope, projection.type));
    }
    const type = substitute(expansion, argumentsByParameter);
    if (!this.file.isLibrary) this.queueTypeBounds(type, row, true);
    const visible = this.checkTypeAliasUse(alias, row, type);
    return isNullable ? nullable(visible) : visible;
  }

  protected checkTypeAliasUse(alias: TypeAliasSymbol, row: number, type = this.typeAliasExpansion(alias, row)): KType {
    const contract = this.commonContractOf(alias);
    if (contract) this.checkCommonClassifierAnnotations(alias, row, contract);
    else {
      this.checkDeprecated(alias, row);
      this.requireOptIn(alias.optInMarkers, alias.name, row);
    }
    const visible = this.typeInSource(type.kind === 'class' ? this.withCommonContract(type, alias) : type);
    if (visible.kind === 'class') this.requireClassifierOptIn(visible.cls, row, visible.commonContract);
    return visible;
  }

  protected resolveTypeAliasExpansion(scope: Scope, ref: TypeRef, parameters: TypeParameterSymbol[]): KType {
    const previous = this.aliasParameters;
    this.aliasParameters = new Set(parameters);
    try {
      return this.resolveType(scope, ref);
    } finally {
      this.aliasParameters = previous;
    }
  }

  protected prepareAliasOwnerHierarchy?: (owner: ClassSymbol) => void;

  protected typeAliasExpansion(alias: TypeAliasSymbol, row: number): KType {
    if (!alias.expansion && this.prepareAliasOwnerHierarchy) {
      const owner = this.declarationOrigins.get(alias)?.owner;
      if (owner) this.prepareAliasOwnerHierarchy(owner);
    }
    if (alias.expansion) return alias.expansion;
    if (alias.isResolving) this.error(row, `型の別名 ${alias.name} が自分自身を使っています。`);
    alias.isResolving = true;
    try {
      const { typeParameters, expansion } = alias.resolve();
      alias.typeParameters = typeParameters;
      alias.expansion = expansion;
      return expansion;
    } finally {
      alias.isResolving = false;
    }
  }

  /**
   * The type alias a simple name stands for, when no class of the name is nearer: in the classes around the scope, then
   * the file's explicit imports, its package, and its star imports.
   */
  protected findTypeAlias(scope: Scope | undefined, name: string): TypeAliasSymbol | undefined {
    const classifier = this.findClassifier(scope, name)?.symbol;
    return classifier instanceof TypeAliasSymbol ? classifier : undefined;
  }

  /**
   * The class a simple name stands for: in the scopes, then the file's explicit imports, its package, its star imports,
   * and the defaults. A type alias of a class stands for that class.
   */
  findClass(scope: Scope | undefined, name: string): ClassSymbol | undefined {
    return this.findClassBinding(scope, name)?.cls;
  }

  protected findClassBinding(scope: Scope | undefined, name: string, asQualifier = false): ClassBinding | undefined {
    const binding = this.findClassifier(scope, name);
    if (!binding) return undefined;
    const { symbol } = binding;
    const contract = binding.contract ?? this.commonContractOf(symbol);
    if (!(symbol instanceof TypeAliasSymbol)) return { cls: symbol, contract };
    if (asQualifier && !this.commonContractOf(symbol)) return undefined;
    const expansion = this.typeInSource(resolved(this.typeAliasExpansion(symbol, symbol.row)));
    return expansion.kind === 'class'
      ? { cls: expansion.cls, contract: contract ?? expansion.commonContract, alias: symbol }
      : undefined;
  }

  // code-gauge-allow functionCognitiveComplexity -- The order of local, explicit, package, and wildcard lookup controls precedence.
  private findClassifier(scope: Scope | undefined, name: string): ClassifierBinding | undefined {
    const local = this.findScopedClassifier(scope, name);
    if (local) return { symbol: local };
    const explicit = this.file.importedClassifiers.get(name);
    if (explicit && typeof explicit.symbol !== 'string' && this.canNameImportedClassifier(scope, explicit.symbol))
      return { symbol: explicit.symbol, contract: explicit.contract };
    const own = this.packageClassifier(scope, this.file.packageName, name);
    if (own) return { symbol: own };
    const wildcard = this.findWildcardClassifiers(scope, name);
    if (wildcard.length > 0) return wildcard.length === 1 ? wildcard[0] : undefined;
    const omittedJava = this.file.starPackages.filter(isJavaPath);
    const javaImport = knownLibraryDeclaration(name, [omittedJava]);
    const fromDefaults = this.findClassInPackages(name, DEFAULT_IMPORTS);
    if (fromDefaults && (!javaImport || isJavaTypeAlias(javaImport, fromDefaults.kotlinName)))
      return { symbol: fromDefaults };
    const inaccessible = this.findScopedClassifier(scope, name, true);
    return inaccessible && { symbol: inaccessible };
  }

  private findScopedClassifier(
    scope: Scope | undefined,
    name: string,
    allowInaccessible = false
  ): Classifier | undefined {
    for (let current = scope; current; current = current.parent) {
      const local = current.classes.get(name);
      if (local && !this.isHidden(local)) return local;
      for (let cls = current.staticClass; cls; cls = cls.outer) {
        for (const nested of nestedClassifiersInHierarchy(cls, name)) {
          if (nested instanceof TypeAliasSymbol) {
            if (this.canNameTypeAlias(scope, nested)) return nested;
          } else if (!this.isHidden(nested) && (allowInaccessible || !this.inaccessibleNestedClass(scope, nested))) {
            return nested;
          }
        }
      }
    }
    return undefined;
  }

  private packageClassifier(scope: Scope | undefined, packageName: string, name: string): Classifier | undefined {
    const declarations = this.packages.get(packageName);
    const cls = declarations?.classes.get(name);
    if (cls && this.canName(cls)) return cls;
    const alias = declarations?.typeAliases.get(name);
    return alias && this.canNameTypeAlias(scope, alias) ? alias : undefined;
  }

  private findWildcardClassifiers(scope: Scope | undefined, name: string): ClassifierBinding[] {
    const fromPackages = this.file.starPackages.flatMap((packageName) => {
      const symbol = this.packageClassifier(scope, packageName, name);
      return symbol ? [{ symbol, contract: this.commonContractOf(symbol) }] : [];
    });
    const fromClasses = (this.file.starClassifiers.get(name) ?? []).filter(
      ({ symbol }) =>
        this.canNameImportedClassifier(scope, symbol) &&
        (symbol instanceof TypeAliasSymbol || !this.inaccessibleNestedClass(scope, symbol))
    );
    const candidates: ClassifierBinding[] = [];
    for (const binding of [...fromPackages, ...fromClasses]) {
      if (!candidates.some(({ symbol, contract }) => symbol === binding.symbol && contract === binding.contract))
        candidates.push(binding);
    }
    return candidates;
  }

  private canNameImportedClassifier(scope: Scope | undefined, symbol: Classifier): boolean {
    return symbol instanceof TypeAliasSymbol ? this.canNameTypeAlias(scope, symbol) : !this.isHidden(symbol);
  }

  protected importedAnnotationName(name: string): string | undefined {
    const symbol = this.file.importedClassifiers.get(name)?.symbol;
    return typeof symbol === 'string' ? symbol : undefined;
  }

  protected canNameEnumEntry(owner: ClassSymbol, name: string, contract = this.commonContractOf(owner)): boolean {
    if (contract && !contract.enumEntries.has(name)) return false;
    const entry = owner.enumEntries.find((candidate) => candidate.name === name);
    if (!entry) return false;
    const annotations = contract ? contract.enumEntries.get(name) : entry.annotations;
    return this.file.isLibrary || annotations?.deprecation !== 'HIDDEN';
  }

  protected enumEntryAnnotations(
    owner: ClassSymbol,
    name: string,
    contract = this.commonContractOf(owner)
  ): DeclarationAnnotationEffects | undefined {
    return contract
      ? contract.enumEntries.get(name)
      : owner.enumEntries.find((entry) => entry.name === name)?.annotations;
  }

  private findClassInPackages(name: string, packages: string[]): ClassSymbol | undefined {
    for (const packageName of packages) {
      const found = this.packages.get(packageName)?.classes.get(name);
      if (found && this.canName(found)) return found;
    }
    return undefined;
  }

  /**
   * Whether the code compiling may name a class: a program sees only the library's public classes, as code outside a
   * module sees, so the internal classes that implement the library, as java.util.TreeMap, read as unknown to it.
   */
  protected canName(cls: ClassSymbol): boolean {
    return this.file.isLibrary || (!this.isHidden(cls) && (!cls.isLibrary || cls.visibility === 'public'));
  }

  protected findScopedClass(scope: Scope | undefined, path: string[]): ClassSymbol | undefined {
    return this.findScopedClassBinding(scope, path)?.cls;
  }

  protected findScopedClassBinding(scope: Scope | undefined, path: string[]): ClassBinding | undefined {
    const [first, ...nested] = path;
    if (nested.length === 0) return this.findClassBinding(scope, first);
    let inaccessible: ClassBinding | undefined;
    for (const match of this.scopedClassMatches(scope, first, nested)) {
      if (!this.inaccessibleNestedClass(scope, match.cls)) return match;
      inaccessible ??= match;
    }
    const qualified = this.findQualifiedClassifier(path, true, 'annotation');
    return qualified && !this.inaccessibleNestedClass(scope, qualified.cls) ? qualified : (inaccessible ?? qualified);
  }

  private *scopedClassMatches(scope: Scope | undefined, first: string, nested: string[]): Iterable<ClassBinding> {
    for (let current: Scope | undefined = scope; ; current = current.parent) {
      const root = this.findClassBinding(current, first, true);
      const match = root && this.classBindingUnder(root, nested, new Set(), scope);
      if (match && this.canName(match.cls)) yield match;
      if (!current) break;
    }
    for (const packageName of this.visiblePackageLevels().flat()) {
      const cls = this.packages.get(packageName)?.classes.get(first);
      if (!cls || !this.canName(cls)) continue;
      const match = this.classBindingUnder({ cls, contract: this.commonContractOf(cls) }, nested, new Set(), scope);
      if (match && this.canName(match.cls)) yield match;
    }
  }

  /** The class a fully qualified name such as `kotlin.collections.List` stands for. */
  protected findQualifiedClass(path: string[]): ClassSymbol | undefined {
    return this.findQualifiedClassifier(path)?.cls;
  }

  protected findQualifiedClassifier(
    path: string[],
    allowsAliases = false,
    lookup: 'classifier' | 'qualifier' | 'wildcard' | 'annotation' = 'classifier',
    visited?: Set<TypeAliasSymbol>
  ): ImportClassBinding | undefined {
    const terminalAliases =
      allowsAliases && (lookup === 'wildcard' || lookup === 'annotation')
        ? (visited ?? new Set<TypeAliasSymbol>())
        : visited;
    // A split of 0 looks the path up in the default package, as `Config.Companion` names a class there.
    for (let split = path.length - 1; split >= 0; split--) {
      const scope = this.packages.get(path.slice(0, split).join('.'));
      const name = path[split];
      const cls = scope?.classes.get(name);
      if (cls && this.isDeclarationInFileScope(cls) && this.isDeclarationInSourceSet(cls)) {
        return this.classBindingUnder(
          { cls, contract: this.commonContractOf(cls) },
          path.slice(split + 1),
          terminalAliases
        );
      }
      const alias = allowsAliases ? scope?.typeAliases.get(name) : undefined;
      if (!alias || !this.canNameTypeAlias(undefined, alias)) continue;
      const contract = this.commonContractOf(alias);
      if (!contract && (lookup === 'qualifier' || split < path.length - 1)) continue;
      const target = this.aliasImportBinding(alias, visited ?? new Set());
      if (!target) continue;
      const view = contract ?? (this.file.sourceSet === 'common' ? target.contract : undefined);
      if (!contract && lookup === 'wildcard') return { cls: target.cls, contract: view, throughOrdinaryAlias: true };
      if (lookup === 'annotation' && split === path.length - 1) return { cls: target.cls, contract: view, alias };
      if (!view && !visited) continue;
      return this.classBindingUnder({ cls: target.cls, contract: view }, path.slice(split + 1), terminalAliases);
    }
    return undefined;
  }

  protected classBindingUnder(
    root: ClassBinding,
    path: string[],
    terminalAliases?: Set<TypeAliasSymbol>,
    scope?: Scope
  ): ImportClassBinding | undefined {
    let { cls, contract } = root;
    for (const [index, name] of path.entries()) {
      if (contract && !contract.nested.has(name)) return undefined;
      const nested = cls.nested.get(name);
      if (!nested && terminalAliases && index === path.length - 1) {
        const alias = cls.typeAliases.get(name);
        if (!alias || !this.canNameTypeAlias(scope, alias)) return undefined;
        const target = this.aliasImportBinding(alias, terminalAliases);
        const projected = contract?.nested.get(name) ?? this.commonContractOf(alias);
        const view = projected ?? (this.file.sourceSet === 'common' ? target?.contract : undefined);
        return target && { cls: target.cls, contract: view, alias, throughOrdinaryAlias: !projected };
      }
      if (!nested || !this.isDeclarationInFileScope(nested)) return undefined;
      cls = nested;
      contract = contract?.nested.get(name);
    }
    return { cls, contract };
  }

  protected recordAliasImportTarget(
    alias: TypeAliasSymbol,
    file: FileContext,
    scope: Scope | undefined,
    ref: TypeRef
  ): void {
    if (ref.kind === 'named')
      this.aliasImportTargets.set(alias, { file, scope, path: ref.parts.map(({ name }) => name) });
  }

  private aliasImportBinding(alias: TypeAliasSymbol, visited: Set<TypeAliasSymbol>): ClassBinding | undefined {
    if (visited.has(alias)) return undefined;
    const target = this.aliasImportTargets.get(alias);
    if (!target) return undefined;
    const saved = this.file;
    this.file = target.file;
    visited.add(alias);
    try {
      const [first, ...nested] = target.path;
      const local = this.findClassifier(target.scope, first);
      if (!local) return this.findQualifiedClassifier(target.path, true, 'classifier', visited);
      if (nested.length > 0 && local.symbol instanceof TypeAliasSymbol && !this.commonContractOf(local.symbol))
        return undefined;
      const root =
        local.symbol instanceof TypeAliasSymbol
          ? this.aliasImportBinding(local.symbol, visited)
          : { cls: local.symbol, contract: undefined };
      const contract = local.contract ?? this.commonContractOf(local.symbol) ?? root?.contract;
      return root && this.classBindingUnder({ cls: root.cls, contract }, nested, visited, target.scope);
    } finally {
      this.file = saved;
      visited.delete(alias);
    }
  }

  /**
   * The functions of a name in the visible packages, nearest first, each level a group of equally near ones; explicit
   * imports come before the current package, as in Kotlin.
   */
  protected topLevelFunctions(name: string, includeEmpty = false): FunctionSymbol[][] {
    const imported = this.file.importedFunctions.get(name) ?? [];
    const own = this.packages.get(this.file.packageName)?.functions.get(name) ?? [];
    const levels = [imported, own.filter((symbol) => !imported.includes(symbol))];
    for (const level of this.visiblePackageLevels().slice(1)) {
      levels.push(level.flatMap((packageName) => this.packages.get(packageName)?.functions.get(name) ?? []));
    }
    const visible = levels.map((level) =>
      level.filter((symbol) => !this.isHidden(symbol)).map((symbol) => this.memberInSource(symbol))
    );
    return includeEmpty ? visible : visible.filter((level) => level.length > 0);
  }

  protected topLevelProperties(name: string, includeEmpty = false): PropertySymbol[][] {
    const imported = this.file.importedProperties.get(name) ?? [];
    const own = this.packages.get(this.file.packageName)?.properties.get(name) ?? [];
    const levels = [imported, own.filter((symbol) => !imported.includes(symbol))];
    for (const level of this.visiblePackageLevels().slice(1)) {
      levels.push(level.flatMap((packageName) => this.packages.get(packageName)?.properties.get(name) ?? []));
    }
    const visible = levels.map((level) =>
      level.filter((symbol) => !this.isHidden(symbol)).map((symbol) => this.memberInSource(symbol))
    );
    return includeEmpty ? visible : visible.filter((level) => level.length > 0);
  }

  protected topLevelPlainValue(name: string, row: number): PropertySymbol | ImportedEnumEntry | undefined {
    const enums = this.file.importedEnumEntries.get(name);
    const enumLevels = [enums?.explicit, undefined, enums?.wildcard];
    for (const [priority, level] of this.topLevelProperties(name, true).entries()) {
      const properties = new Set(level.filter((candidate) => !candidate.extensionReceiver));
      const [property] = properties;
      const entries =
        enumLevels[priority]?.filter(({ owner, entry, contract }) => this.canNameEnumEntry(owner, entry, contract)) ??
        [];
      if (entries.length > 1) this.error(row, `${name} が、どの enum エントリーか決められません。`);
      const entry = entries[0];
      if (properties.size > 1 || (entry && property)) this.error(row, `${name} が、どの宣言を指すか決められません。`);
      if (entry || property) return entry ?? property;
    }
    return undefined;
  }

  protected topLevelPlainProperty(name: string, row: number): PropertySymbol | undefined {
    const value = this.topLevelPlainValue(name, row);
    return value && 'kind' in value ? value : undefined;
  }

  // Members.

  /** The members of a name on a receiver type, those of subclasses hiding the ones they override. */
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  // code-gauge-allow functionNcss -- Member selection follows the same inherited type and substitution through the whole traversal.
  protected membersOf<T extends MemberSymbol>(type: KType, name: string, kind: T['kind']): MemberRef<T>[] {
    const actual = resolved(type);
    if (actual.kind === 'param') {
      const bounds = actual.param.bounds.length > 0 ? actual.param.bounds : [anyType()];
      return bounds.flatMap((bound) => this.membersOf<T>(bound, name, kind));
    }
    if (actual.kind === 'function') {
      if (actual.reflectiveInterface)
        return this.membersOf<T>(classType(actual.reflectiveInterface, [actual.returnType]), name, kind);
      return this.membersOf<T>(
        { kind: 'class', cls: this.core.function, args: [{ variance: 'star' }], nullable: false },
        name,
        kind
      );
    }
    if (actual.kind === 'nothing') return [];
    if (actual.kind !== 'class') return [];
    const found: MemberRef<T>[] = [];
    const visited = new Set<ClassSymbol | CommonClassContract>();
    const queue: ClassType[] = [actual];
    while (queue.length > 0) {
      const current = queue.shift() as ClassType;
      const classifier = current.commonContract ?? current.cls;
      if (visited.has(classifier)) continue;
      visited.add(classifier);
      const substitution = memberSubstitutionOf(current);
      const declared = (current.commonContract?.members ?? current.cls.members).get(name) ?? [];
      for (const raw of declared) {
        const member = this.memberInSource(raw);
        if (member.kind !== kind) continue;
        const types = allowsProjectedSearch(member)
          ? new Map([...substitution].map(([param, type]) => [param, approximatedReadType(type)]))
          : substitution;
        this.addMemberReference(found, { symbol: member as T, substitution: types }, actual.cls);
      }
      const supertypes = declaredSupertypes(current);
      for (const supertype of supertypes) queue.push(substitute(supertype, substitution) as ClassType);
      if (supertypes.length === 0 && current.cls !== this.core.any) {
        queue.push(anyType());
      }
    }
    return found;
  }

  private addMemberReference<T extends MemberSymbol>(
    found: MemberRef<T>[],
    member: MemberRef<T>,
    receiver: ClassSymbol
  ): void {
    const implementation = receiver.dispatch(member.symbol);
    const same = found.findIndex(
      (existing) =>
        existing.symbol.root === member.symbol.root ||
        overrides(existing.symbol, member.symbol) ||
        receiver.dispatch(existing.symbol) === implementation
    );
    if (same === -1) found.push(member);
    else if (member.symbol.root === implementation.root && found[same].symbol.root !== implementation.root)
      found[same] = member;
  }

  /** The type of a class's own `this`, with the class's type parameters as its arguments. */
  protected thisTypeOf(cls: ClassSymbol): ClassType {
    return cls.selfType;
  }

  protected supertypeAs(type: KType, cls: ClassSymbol): ClassType | undefined {
    const actual = resolved(type);
    if (actual.kind === 'class') return asSuper(actual, cls);
    if (actual.kind === 'param') {
      for (const bound of this.boundsInSource(actual.param)) {
        const found = this.supertypeAs(bound, cls);
        if (found) return found;
      }
    }
    return undefined;
  }

  // Variables, receivers, and captures.

  /** The implicit receivers a scope sees, innermost first. */
  protected receiversOf(scope: Scope): ReceiverSymbol[] {
    const receivers: ReceiverSymbol[] = [];
    for (let current: Scope | undefined = scope; current; current = current.parent) {
      if (current.receiver) receivers.push(current.receiver);
    }
    return receivers;
  }

  /**
   * Drops the smart casts of the variables that code assigns, for code that may run again after its own writes (a
   * loop body, a lambda that may be invoked again) or that an exception may enter after any of them (a catch clause).
   */
  protected forgetAssignedIn(scope: Scope, code: Statement[] | Expression): void {
    for (const name of assignedNames(code)) {
      const variable = this.findVariable(scope, name);
      if (variable) this.flow.forget(keyOf(variable));
    }
  }

  protected primitiveType(kind: PrimitiveKind): ClassType {
    return this.core.primitiveClasses[kind].type;
  }

  protected primitiveOf(type: KType): PrimitiveKind | undefined {
    const actual = resolved(type);
    if (actual.kind !== 'class' || actual.nullable) return undefined;
    return this.core.primitives.get(actual.cls);
  }

  /**
   * Where the class a simple name means sits among the levels of `topLevelFunctions`: -1 for a class of the scopes,
   * then explicit imports, the current package, star imports and the defaults, as `findClass` looks them up.
   */
  protected classLevel(scope: Scope, name: string, alias?: TypeAliasSymbol): number {
    const imported = this.file.importedClassifiers.get(name)?.symbol;
    const own = this.packageClassifier(scope, this.file.packageName, name);
    const wildcard = this.findWildcardClassifiers(scope, name);
    if (alias) {
      if (imported === alias) return 0;
      if (own === alias) return 1;
      if (wildcard.some(({ symbol }) => symbol === alias)) return 2;
      return -1;
    }
    if (this.findScopedClassifier(scope, name)) return -1;
    if (imported && typeof imported !== 'string' && this.canNameImportedClassifier(scope, imported)) return 0;
    if (own) return 1;
    return wildcard.length === 1 ? 2 : 3;
  }

  protected localFunctionLevels(scope: Scope, name: string): FunctionSymbol[][] {
    const levels: FunctionSymbol[][] = [];
    for (let current: Scope | undefined = scope; current; current = current.parent) {
      const found = current.functions.get(name)?.filter((symbol) => !this.isHidden(symbol));
      if (found && found.length > 0) levels.push(found);
    }
    return levels;
  }

  protected findVariable(scope: Scope, name: string): VariableSymbol | undefined {
    for (let current: Scope | undefined = scope; current; current = current.parent) {
      const found = current.variables.get(name);
      if (found) return found;
    }
    return undefined;
  }

  protected inlineParameterAt(scope: Scope, expression: Expression): VariableSymbol | undefined {
    if (this.file.isLibrary) return undefined;
    let value = expression;
    while (value.kind === 'parenthesized') value = value.expression;
    const variable = value.kind === 'name' ? this.findVariable(scope, value.name) : undefined;
    return variable?.inlineMode ? variable : undefined;
  }

  protected rejectInlineParameterValue(variable: VariableSymbol, row: number): never {
    return this.error(
      row,
      `インライン引数 ${variable.name} は、呼び出すか別のインライン引数に渡してください。値として使うには noinline を付けてください。`
    );
  }

  /** Where a variable's value lives as `context` sees it: its own frame's slot, or what a lambda captured. */
  protected variableAccess(
    context: FunctionContext,
    variable: VariableSymbol
  ): { read: Eval; write: (frame: Frame, value: Value) => void } {
    if (variable.owner === context) {
      const { slot } = variable;
      return {
        read: (frame) => readSlot(frame.locals[slot]),
        write: (frame, value) => {
          const current = frame.locals[slot];
          if (current instanceof Cell) current.value = value;
          else frame.locals[slot] = variable.isCell ? new Cell(value) : value;
        },
      };
    }
    if (variable.isVar) variable.isCell = true;
    const index = context.captureIndex(variable);
    return {
      read: (frame) => readSlot(frame.captured[index]),
      write: (frame, value) => {
        (frame.captured[index] as Cell).value = value;
      },
    };
  }

  protected backingFieldAccess(
    context: FunctionContext,
    field: NonNullable<VariableSymbol['backingField']>
  ): { read: Eval; write: (frame: Frame, value: Value) => void } {
    const { property } = field;
    if (!context.isProbe) property.backingFieldReferenced = true;
    const receiver = field.receiver && this.receiverAccess(context, field.receiver);
    const storage = receiver
      ? (frame: Frame) => (receiver(frame) as KObject).fields
      : (frame: Frame) => frame.runtime.globals;
    return {
      read: (frame) => storage(frame)[property.slot as number],
      write: (frame, value) => {
        storage(frame)[property.slot as number] = value;
      },
    };
  }

  /**
   * The instance whose constructor header (defaults, superclass arguments, delegates) is compiling. The header's scope
   * leaves the instance out, as Kotlin does, so this only words the error for a name that only its members declare.
   */
  protected headerInstance: KType | undefined;

  /** Rejects a name that nothing but a member of the instance a constructor header builds declares. */
  protected rejectHeaderMember(name: string, row: number): void {
    const instance = this.headerInstance;
    if (!instance) return;
    if (this.membersOf(instance, name, 'property').length + this.membersOf(instance, name, 'function').length > 0)
      this.error(row, 'インスタンスの初期化が終わる前なので、this やそのメンバーは使えません。');
  }

  /** Reads an implicit receiver, which a lambda inside the function that has it captures. */
  protected receiverAccess(context: FunctionContext, receiver: ReceiverSymbol): Eval {
    const path = receiver.outerPath;
    if (receiver.context === context && path) {
      const owner = path.owner && this.receiverAccess(context, path.owner);
      return (frame) => {
        let value = owner ? owner(frame) : frame.thisValue;
        for (const inner of path.classes) value = (value as KObject).fields[inner.outerSlot as number];
        return value;
      };
    }
    const { slot } = receiver;
    if (receiver.context === context && slot !== undefined) return (frame) => frame.locals[slot] as Value;
    if (receiver.context === context) return (frame) => frame.thisValue;
    const index = context.captureIndex(receiver);
    return (frame) => frame.captured[index] as Value;
  }

  /** The frame of an enclosing function, which a `return` in a lambda of an inline call leaves. */
  protected frameAccess(context: FunctionContext, target: FunctionContext): (frame: Frame) => Frame {
    if (target === context) return (frame) => frame;
    const index = context.captureIndex(target);
    return (frame) => frame.captured[index] as Frame;
  }

  /**
   * Makes code that calls a local function or creates a local class elsewhere than where it is declared capture what
   * the declaration made, as it captures a variable, so that a lambda outliving the declaring block keeps it.
   */
  protected useLocalEnv(context: FunctionContext, envVariable: VariableSymbol | undefined): void {
    if (!envVariable || envVariable.owner === context) return;
    const index = context.captureIndex(envVariable);
    (context.info.localEnvs ??= new Map()).set(envVariable, index);
  }

  /** Builds what a lambda captures, as the function creating it sees each captured thing. */
  protected captureBuilder(outer: FunctionContext, lambda: FunctionContext): (frame: Frame) => unknown[] {
    const readers = lambda.captures.map((source): ((frame: Frame) => unknown) => {
      if (source instanceof VariableSymbol) {
        if (source.owner === outer) {
          const { slot } = source;
          return (frame) => frame.locals[slot];
        }
        const index = outer.captureIndex(source);
        return (frame) => frame.captured[index];
      }
      if (source instanceof ReceiverSymbol) return this.receiverAccess(outer, source);
      return this.frameAccess(outer, source);
    });
    return (frame) => readers.map((read) => read(frame));
  }

  // code-gauge-allow functionParameterCount -- the scope, the function context, and the parts of the call are each needed, and bundling them would only rename them.
  protected newVariable(
    scope: Scope,
    context: FunctionContext,
    name: string | undefined,
    type: KType,
    isVar: boolean,
    row: number,
    isShown = true
  ): VariableSymbol {
    const localName = name ?? '_';
    const slot = context.allocate(localName, type, isShown && !context.info.isLibrary);
    const variable = new VariableSymbol(localName, type, isVar, 0, slot, row);
    variable.owner = context;
    if (name !== undefined) this.bindLocalVariable(scope, variable);
    return variable;
  }

  protected bindLocalVariable(scope: Scope, variable: VariableSymbol): void {
    const { name, row } = variable;
    // The body's scope includes parameters, which Kotlin allows locals to shadow.
    if (!name.startsWith('\0') && scope.variables.get(name)?.isParameter === false) {
      this.error(row, `${name} は、すでに宣言されています。`);
    }
    scope.variables.set(name, variable);
  }

  /** Declares a parameter, which a local of the body may hide. */
  protected newParameter(
    scope: Scope,
    context: FunctionContext,
    name: string | undefined,
    type: KType,
    row: number,
    inlineMode?: InlineParameterMode
  ): VariableSymbol {
    const variable = this.newVariable(scope, context, name, type, false, row, name !== undefined);
    variable.isParameter = true;
    variable.inlineMode = inlineMode;
    return variable;
  }

  protected rejectDuplicateNames(declarations: { name: string | undefined; row: number }[]): void {
    const names = new Set<string>();
    for (const { name, row } of declarations) {
      if (name === undefined) continue;
      if (names.has(name)) this.error(row, `${name} が2回宣言されています。`);
      names.add(name);
    }
  }

  protected checkNestedAccessible(
    scope: Scope | undefined,
    nested: ClassSymbol,
    row: number,
    contract = this.commonContractOf(nested),
    checksOptIn = false
  ): void {
    for (const { owner, common } of this.classifierOwnersWithContracts(nested, contract)) {
      if (!this.isDeclarationInFileScope(owner)) this.error(row, `${owner.name} はこのファイルから使えません。`);
      if (common) this.checkCommonClassifierAnnotations(owner, row, common);
      else {
        this.checkDeprecated(owner, row);
        if (checksOptIn) this.requireOptIn(owner.optInMarkers, owner.name, row);
      }
    }
    this.checkInlineVisibility(scope?.context, nested, row);
    const inaccessible = this.inaccessibleNestedClass(scope, nested);
    if (inaccessible)
      this.error(
        row,
        `${inaccessible.name} は ${inaccessible.visibility} なので、${inaccessible.outer?.name} の外からは使えません。`
      );
  }

  protected inaccessibleNestedClass(scope: Scope | undefined, nested: ClassSymbol): ClassSymbol | undefined {
    for (let current = nested; current.outer; current = current.outer) {
      const { outer, visibility } = current;
      if (visibility !== 'private' && visibility !== 'protected') continue;
      if (this.canSeeNestedClass(scope, outer, visibility)) continue;
      return current;
    }
    return undefined;
  }

  private canSeeNestedClass(
    scope: Scope | undefined,
    outer: ClassSymbol,
    visibility: 'private' | 'protected'
  ): boolean {
    for (let current = scope; current; current = current.parent) {
      for (let cls = current.receiver?.cls ?? current.staticClass; cls; cls = cls.outer) {
        if (visibility === 'private' ? cls === outer : cls.isSubclassOf(outer)) return true;
      }
    }
    return false;
  }
}

function isPublishedDeclaration(
  symbol: ClassSymbol | FunctionSymbol | PropertySymbol,
  visibility = symbol.visibility
): boolean {
  if (visibility === 'private' || (visibility === 'internal' && !symbol.isPublishedApi)) return false;
  const owner = 'owner' in symbol ? symbol.owner : symbol.outer;
  return !owner || isPublishedDeclaration(owner);
}

function mentionsParameter(type: KType, parameters: ReadonlySet<TypeParameterSymbol>): boolean {
  if (type.kind === 'param') return parameters.has(type.param);
  return childTypes(type).some((child) => mentionsParameter(child, parameters));
}

/** Whether `member` overrides `other`, directly or through members in between. */
function overrides(member: MemberSymbol, other: MemberSymbol): boolean {
  return member.overridden.some((overridden) => overridden === other || overrides(overridden, other));
}

export { FunctionContext, Scope };

const COLLECTION_SEARCH_NAMES = new Set([
  'contains',
  'containsAll',
  'containsKey',
  'containsValue',
  'get',
  'getOrDefault',
  'indexOf',
  'lastIndexOf',
  'remove',
  'removeAll',
  'retainAll',
]);

function allowsProjectedSearch(member: MemberSymbol): boolean {
  return (
    member.kind === 'function' &&
    member.isLibrary &&
    member.owner?.kotlinName.startsWith('kotlin.collections.') === true &&
    COLLECTION_SEARCH_NAMES.has(member.name)
  );
}

function isJavaPath(path: string): boolean {
  return path.startsWith('java.') || path.startsWith('javax.');
}
