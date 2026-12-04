// code-gauge-allow-file fileNcss -- Program assembly and constant validation share the initialization order and global slots.
import { annotationSite } from './annotationSites';
import { arrayComponentOf } from './arrayTypes';
import type { Declaration, KotlinFile } from './ast';
import { initializeFileBefore } from './bodyCompiler';
import type { ArgumentSyntax, Candidate, ResolvedCall } from './callCompiler';
import {
  type Compiled,
  convertRepr,
  type Core,
  type EnumFunctionName,
  type Eval,
  FunctionContext,
  type PackageScope,
  reprOf,
  Scope,
} from './compilerBase';
import { type FileContext, TURTLE_PACKAGE } from './compilerCore';
import { callFunction, parameterReprs, receiverRepr } from './dispatch';
import { invokeFunctionValue } from './lambdaValue';
import { libraryClass } from './natives/registry';
import type { NativeFunction, NativeProperty } from './nativeTypes';
import { hasNonNullReceiver, nonNullParameterIndexes, rejectNullArguments } from './nullArguments';
import { runtimeType } from './reified';
import { type ExceptionFactory, Frame, type FunctionInfo, KotlinThrow, MISSING, Runtime } from './runtime';
import { SuspendCompiler } from './suspendCompiler';
import {
  ClassSymbol,
  FunctionSymbol,
  isTraceConstant,
  type MemberSymbol,
  PropertySymbol,
  type TypeParameterSymbol,
  VariableSymbol,
} from './symbols';
import { isSubtype } from './typeRelations';
import { type ClassType, type CommonClassContract, isNonNullClass, type KType, resolved } from './types';
import { KObject, NULL, UNIT, type Value } from './values';

/** Adds a symbol to the imports of a name, once, since a file's imports are resolved before and after its headers. */
function addOnce<T>(imports: Map<string, T[]>, name: string, symbol: T): void {
  const existing = imports.get(name) ?? [];
  if (!existing.includes(symbol)) imports.set(name, [...existing, symbol]);
}

const ROOT_DEFAULTS_INFO: FunctionInfo = {
  name: '<defaults>',
  locals: [],
  captures: [],
  slotCount: 8,
  isAtomic: false,
  isLibrary: true,
  isLambda: false,
  showsThis: false,
};

/** The prelude's `fun interface`s that stand for Java interfaces on the JVM, such as `java.util.Comparator`. */
const JAVA_SAM_INTERFACES = new Set(['kotlin.Comparator']);

const samImplementations = new WeakMap<ClassSymbol, ClassSymbol>();

/** The class of the objects a lambda converts to for a `fun interface`, whose abstract method calls the lambda. */
function samImplementation(core: Core, cls: ClassSymbol, method: FunctionSymbol): ClassSymbol {
  const existing = samImplementations.get(cls);
  if (existing) return existing;
  const implementation = new ClassSymbol('class', `${cls.name}$Lambda`, `${cls.qualifiedName}$$Lambda`, undefined);
  implementation.interfaces = [cls.type];
  implementation.isLibrary = true;
  for (const [root, member] of cls.vtable) implementation.vtable.set(root, member);
  const reprs = parameterReprs(method);
  const resultRepr = reprOf(core, method.returnType ?? core.unit.type);
  const call = new FunctionSymbol(method.name);
  Object.assign(call, {
    owner: implementation,
    params: method.params,
    returnType: method.returnType,
    root: method.root,
    isOverride: true,
    isLibrary: true,
  });
  call.invoke = (caller, receiver, args) => {
    const boxedArgs = args.map((arg, index) => convertRepr(() => arg, reprs[index], 'ref')(caller));
    const wrapped = (receiver as KObject).fields[0] as KObject;
    const result = invokeFunctionValue(caller, wrapped, boxedArgs);
    return convertRepr(() => result, 'ref', resultRepr)(caller);
  };
  for (const [root, member] of cls.vtable) {
    if (member === method) implementation.vtable.set(root, call);
  }
  samImplementations.set(cls, implementation);
  return implementation;
}

/** A program ready to run. */
export interface CompiledProgram {
  main: Pick<FunctionSymbol, 'name' | 'params' | 'invoke' | 'invokeSuspend'>;
  /** Whether `main` takes the command line's arguments. */
  mainTakesArgs: boolean;
  /** Startup initializers order constants by dependency. Deferred files run their ordinary initializers on first use. */
  initializers: {
    row: number;
    isConstant: boolean;
    run: (frame: Frame) => void;
  }[];
  globalDefaults: readonly Value[];
  /** The top-level properties of the program, which traces show by their names. */
  globals: { name: string; slot: number; type: KType; isConstant: boolean }[];
  /** The objects and companion objects of the program, whose properties traces show as `Name.property`. */
  objects: ClassSymbol[];
}

export interface CompileOptions {
  /** The rows of `// atomic` annotations. */
  atomicRows?: ReadonlySet<number>;
  /** Whether the program records the steps of its statements, for a trace. */
  recordsSteps?: boolean;
}

interface CompilationFile {
  file: KotlinFile;
  isLibrary: boolean;
  isPrimarySource?: boolean;
}

export class Compiler extends SuspendCompiler {
  constructor(
    packages: Map<string, PackageScope>,
    core: Core | undefined,
    natives?: {
      functions: ReadonlyMap<string, NativeFunction>;
      properties: ReadonlyMap<string, NativeProperty>;
    }
  ) {
    super(packages);
    if (core) this.core = core;
    if (natives) {
      this.natives = natives.functions;
      this.nativeProperties = natives.properties;
    }
  }

  setCore(core: Core): void {
    this.core = core;
  }

  /** Compiles files together: their classes first, then their signatures, then their bodies. */
  // code-gauge-allow functionNcss -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  compileFiles(
    files: CompilationFile[],
    afterClasses: () => void,
    afterHeaders: () => void,
    options: CompileOptions = {}
  ): {
    contexts: FileContext[];
    initializers: CompiledProgram['initializers'];
  } {
    this.atomicRows = options.atomicRows ?? new Set();
    this.claimedAtomicRows.clear();
    this.recordsProgramSteps = options.recordsSteps ?? false;
    const prepared = files.map((source, index) => this.prepareFile(source, index, files.length > 1));
    this.prepareCommonClassContracts(prepared);
    for (const { file, context } of prepared) {
      this.file = context;
      this.declareClasses(file, context);
    }
    afterClasses();
    for (const { file, context } of prepared) {
      this.file = context;
      this.resolveImports(file, context, false);
    }
    for (const { file, context } of prepared) {
      if (context.sourceSet !== 'common') continue;
      this.file = context;
      this.resolveImports(file, context);
    }
    for (const { file, context } of prepared) {
      this.file = context;
      const scope = new Scope(undefined, undefined);
      context.optIns = this.optInsOf(scope, file.annotations);
    }
    const classOrder = this.declareHeaders(prepared);
    this.checkAtomicRows();
    this.validateMultiplatformDeclarations(prepared, true);
    for (const { file, context } of prepared) {
      this.file = context;
      this.resolveImports(file, context);
    }
    this.validatePendingAnnotations();
    for (const { file, context } of prepared) {
      if (context.isLibrary) continue;
      this.file = context;
      const fileScope = new Scope(undefined, undefined);
      this.checkAnnotations(fileScope, file.annotations, annotationSite(['FILE'], ['file']));
    }
    this.linkClasses(classOrder);
    afterHeaders();
    this.compileBodies();
    this.validateMainOverloads();
    this.validateMultiplatformDeclarations(prepared);
    return {
      contexts: prepared.map(({ context }) => context),
      initializers: this.compileTopLevelInitializers(),
    };
  }

  // code-gauge-allow functionCognitiveComplexity -- Deferred and eager initializers share file order and constant initialization.
  // code-gauge-allow functionNcss -- Deferred and eager initializers share file order and constant initialization.
  private compileTopLevelInitializers(): CompiledProgram['initializers'] {
    const initializers: (CompiledProgram['initializers'][number] | PropertySymbol)[] = [];
    const deferredFileConstants: PropertySymbol[] = [];
    const constantInitializers = this.declaredConstants;
    const add = (
      file: FileContext,
      initializer: CompiledProgram['initializers'][number],
      constant?: PropertySymbol
    ): void => {
      if (constant) {
        constantInitializers.set(constant, initializer);
        deferredFileConstants.push(constant);
      } else if (!file.deferredInitialization) initializers.push(initializer);
      else file.deferredInitialization.initializers.push(initializer.run);
    };
    for (const entry of this.propertyEntries) {
      this.file = entry.file;
      const { delegateGlobal } = entry;
      if (!entry.cls && delegateGlobal !== undefined && entry.initializer) {
        const evaluate = entry.initializer.eval;
        const { info } = this.initializerContext(entry);
        const isStepped = this.recordsSteps && !entry.file.isLibrary;
        const store = (inner: Frame): void => {
          inner.runtime.globals[delegateGlobal] = evaluate(inner);
        };
        add(entry.file, {
          row: entry.decl.row,
          isConstant: false,
          run: this.initializerRun(info, entry.decl.row, store, isStepped, entry.initializer.isCreation === true),
        });
        continue;
      }
      const { initializer } = entry.decl;
      if (!initializer || (entry.cls && (!entry.symbol.isConst || entry.file.isLibrary))) continue;
      if (entry.symbol.isConst && entry.symbol.constantSlot === undefined) {
        entry.symbol.constantSlot = this.globalDefaults.length;
        this.globalDefaults.push(this.defaultValueOf(entry.symbol.type));
      }
      const slot = entry.symbol.isConst ? entry.symbol.constantSlot : entry.symbol.slot;
      if (slot === undefined) continue;
      // Each initializer starts reachable, whatever the code compiled before it, as a class's throwing `init`, left.
      this.startFlow();
      const context = this.initializerContext(entry);
      const scope = this.initializerScope(entry, context);
      const type = entry.symbol.type as KType;
      const compiled =
        entry.initializer ??
        this.withOptIns(entry.symbol.optIns, () =>
          this.inPropertyInitializer(entry, context, () => this.compileExpression(scope, context, initializer, type))
        );
      const evaluate = convertRepr(
        this.expectType(compiled, type, initializer.row),
        reprOf(this.core, type),
        reprOf(this.core, type)
      );
      if (compiled.constant !== undefined) entry.symbol.constantInitializer = compiled.constant;
      const isStepped =
        this.recordsSteps && !entry.file.isLibrary && !entry.symbol.isConst && compiled.constant === undefined;
      const store = (inner: Frame): void => {
        inner.runtime.globals[slot] = evaluate(inner);
      };
      add(
        entry.file,
        {
          row: entry.decl.row,
          isConstant: entry.symbol.isConst || compiled.constant !== undefined || initializer.kind === 'null',
          run: this.initializerRun(context.info, entry.decl.row, store, isStepped, compiled.isCreation === true),
        },
        entry.symbol.isConst ? entry.symbol : undefined
      );
    }
    return this.orderFileConstants([...deferredFileConstants, ...initializers], constantInitializers);
  }

  private readonly declaredConstants = new Map<PropertySymbol, CompiledProgram['initializers'][number]>();

  // code-gauge-allow functionCognitiveComplexity -- All checks share dependency initialization and the same compile-time frame and exception boundary.
  validateConstants(exceptions: ExceptionFactory): void {
    if (this.constantChecks.length === 0) return;
    const runtime = new Runtime(exceptions);
    runtime.globals = [...this.globalDefaults];
    const context = new FunctionContext(undefined, false, '<constant>', true, undefined);
    const frame = new Frame(runtime, context.info, [], undefined, undefined);
    const initialized = new Set<PropertySymbol>();
    const initialize = (symbol: PropertySymbol): void => {
      if (initialized.has(symbol)) return;
      initialized.add(symbol);
      for (const dependency of this.entryOfProperty.get(symbol)?.constantDependencies ?? []) initialize(dependency);
      this.declaredConstants.get(symbol)?.run(frame);
    };
    for (const { kind, row, evaluate, dependencies } of this.constantChecks) {
      try {
        for (const symbol of dependencies) initialize(symbol);
        const value = evaluate(frame);
        if (kind === 'suppression') {
          if (typeof value === 'string' && value.toLowerCase() === 'deprecation_error')
            this.unavailable(row, '@Suppress でのエラーレベルの非推奨の抑制');
          continue;
        }
        if (kind === 'stringIndex' || (value !== 0 && value !== 0n)) continue;
      } catch (error) {
        if (!(error instanceof KotlinThrow)) throw error;
        if (error.value.cls.qualifiedName === 'java.lang.StringIndexOutOfBoundsException')
          this.error(row, '定数式の文字列の添字が範囲外です。');
        if (error.value.cls.qualifiedName !== 'java.lang.ArithmeticException') throw error;
      }
      this.error(row, '定数式では、整数を 0 で割ることはできません。');
    }
  }

  private orderFileConstants(
    initializers: (CompiledProgram['initializers'][number] | PropertySymbol)[],
    constants: ReadonlyMap<PropertySymbol, CompiledProgram['initializers'][number]>
  ): CompiledProgram['initializers'] {
    const ordered: CompiledProgram['initializers'] = [];
    const visiting = new Set<PropertySymbol>();
    const visited = new Set<PropertySymbol>();
    const visit = (symbol: PropertySymbol): void => {
      if (visited.has(symbol)) return;
      const entry = this.entryOfProperty.get(symbol);
      if (visiting.has(symbol)) {
        this.file = entry?.file ?? this.file;
        this.error(symbol.row, `const val ${symbol.name} は、自分自身を参照しています。`);
      }
      visiting.add(symbol);
      for (const dependency of entry?.constantDependencies ?? []) visit(dependency);
      visiting.delete(symbol);
      visited.add(symbol);
      const initializer = constants.get(symbol);
      if (initializer) ordered.push(initializer);
    };
    for (const initializer of initializers) {
      if (initializer instanceof PropertySymbol) visit(initializer);
      else ordered.push(initializer);
    }
    for (const entry of this.propertyEntries) visit(entry.symbol);
    return ordered;
  }

  private prepareFile(
    { file, isLibrary, isPrimarySource = false }: CompilationFile,
    index: number,
    isMultiFile: boolean
  ): {
    file: KotlinFile;
    context: FileContext;
    expected: Declaration[];
  } {
    const context = this.newFileContext(file.packageName ?? '', isLibrary, isPrimarySource, file.sourceSet);
    if (!isLibrary && isMultiFile) {
      const name = `Source${index}Kt`;
      const qualifiedName = context.packageName ? `${context.packageName}.${name}` : name;
      context.deferredInitialization = {
        facade: new ClassSymbol('class', name, qualifiedName, undefined),
        initializers: [],
      };
    }
    const expected = file.declarations.filter(
      (declaration) => declaration.kind !== 'destructuring' && declaration.modifiers.keywords.has('expect')
    );
    const remaining =
      expected.length === 0
        ? file
        : {
            ...file,
            declarations: file.declarations.filter((each) => !expected.includes(each)),
          };
    return { file: remaining, context, expected };
  }

  /** A stepped initializer runs in its own frame so the trace shows the property's newly stored value. */
  private initializerRun(
    info: FunctionInfo,
    row: number,
    store: (frame: Frame) => void,
    isStepped: boolean,
    onlyCalls: boolean
  ): (frame: Frame) => void {
    return (frame) => {
      frame.runtime.call(info, frame, [], undefined, [], undefined, (inner) => {
        if (isStepped) inner.runtime.steps.runStatement(row, onlyCalls, () => store(inner));
        else store(inner);
        return;
      });
    };
  }

  get globals(): readonly Value[] {
    return this.globalDefaults;
  }

  setGlobalDefaults(defaults: readonly Value[]): void {
    this.globalDefaults = [...defaults];
  }

  /** The top-level properties and objects a file declares, which traces show. */
  shownDeclarations(context: FileContext): Pick<CompiledProgram, 'globals' | 'objects'> {
    const globals = this.propertyEntries
      .filter((entry) => entry.file === context && !entry.cls && entry.symbol.slot !== undefined)
      .map((entry) => ({
        name: entry.symbol.name,
        slot: entry.symbol.slot as number,
        type: entry.symbol.type as KType,
        isConstant: isTraceConstant(entry.symbol),
      }));
    const objects = this.classEntries
      .filter((entry) => entry.file === context && entry.symbol.isObject)
      .map((entry) => entry.symbol);
    return { globals, objects };
  }

  findMain(context: FileContext): CompiledProgram['main'] | undefined {
    const candidates = this.packages.get(context.packageName)?.functions.get('main') ?? [];
    const entryPoints = candidates.filter(
      (symbol) => !symbol.isLibrary && this.isDeclarationInFileScope(symbol, context) && this.isJvmMain(symbol)
    );
    const main =
      chooseMain(entryPoints.filter((symbol) => this.entryOfFunction.get(symbol)?.file === context)) ??
      chooseMain(entryPoints);
    if (!main?.isInline) return main;
    const file = this.entryOfFunction.get(main)?.file ?? context;
    return {
      name: main.name,
      params: main.params,
      invoke: initializeFileBefore(file, main.invoke),
      invokeSuspend: initializeFileBefore(file, main.invokeSuspend),
    };
  }

  // Implementations of the hooks the compiler's layers declare.

  protected importObjectMembers(context: FileContext, name: string, members: MemberSymbol[]): void {
    for (const member of members) {
      if (member.kind === 'function') addOnce(context.importedFunctions, name, member);
      else addOnce(context.importedProperties, name, member);
    }
  }

  protected nativeInvoker(symbol: FunctionSymbol, native: NativeFunction): NonNullable<FunctionSymbol['invoke']> {
    let nonNullParams: number[] | undefined;
    let checksReceiver: boolean | undefined;
    let returnsUnit: boolean | undefined;
    // The JVM's wrapper for default arguments evaluates them before the method checks its parameters for null.
    const call = (caller: Frame, receiver: Value, args: Value[]): Value => {
      nonNullParams ??= nonNullParameterIndexes(symbol);
      checksReceiver ??= hasNonNullReceiver(symbol);
      if (checksReceiver && receiver === NULL) caller.runtime.throwError(caller, 'java.lang.NullPointerException');
      rejectNullArguments(caller, nonNullParams, args);
      returnsUnit ??= isNonNullClass(symbol.returnType, this.core.unit);
      const result = native(caller, receiver, args);
      return returnsUnit ? UNIT : caller.runtime.checkBuiltString(caller, result);
    };
    return (caller, receiver, args) => {
      if (!args.includes(MISSING)) return call(caller, receiver, args);
      // Default values may read the receiver and the earlier parameters, as `missingDelimiterValue: String = this` does.
      const info = symbol.defaultsInfo ?? ROOT_DEFAULTS_INFO;
      const frame = new Frame(caller.runtime, info, [], receiver, undefined);
      for (const [index, arg] of args.entries()) frame.locals[index] = arg;
      for (const [index, arg] of args.entries()) {
        if (arg === MISSING) frame.locals[index] = symbol.params[index].defaultValue?.(frame);
      }
      return call(caller, receiver, frame.locals as Value[]);
    };
  }

  protected samWrap(lambda: Compiled, sam: NonNullable<ReturnType<Compiler['samOf']>>, type: KType): Compiled {
    if (sam.method.isSuspend || sam.method.extensionReceiver)
      this.unavailable(sam.cls.row, 'suspend 関数や拡張関数を持つ fun interface へのラムダ式の変換');
    const implementation = samImplementation(this.core, sam.cls, sam.method);
    const evaluate = lambda.eval;
    const preservesNull = resolved(lambda.type).nullable && resolved(type).nullable;
    const defersNull = JAVA_SAM_INTERFACES.has(sam.cls.qualifiedName);
    return {
      type,
      repr: 'ref',
      eval: (frame) => {
        // A function-valued property read before its initializer ran is null, which a Kotlin fun interface's constructor
        // rejects, while a Java interface's adapter fails only when its method calls the function.
        const fn = evaluate(frame) as KObject | undefined;
        if (!fn && preservesNull) return;
        if (!fn && !defersNull) return frame.runtime.throwError(frame, 'java.lang.NullPointerException');
        const object = new KObject(implementation, 1);
        object.fields[0] = fn;
        return object;
      },
    };
  }

  protected varargType(elementType: KType): KType {
    const kind = this.primitiveOf(elementType);
    if (kind) {
      const arrayClass = this.packages.get('kotlin')?.classes.get(`${kind}Array`);
      if (arrayClass) return arrayClass.type;
    }
    return {
      kind: 'class',
      cls: this.core.array,
      args: [{ variance: 'out', type: elementType }],
      nullable: false,
    };
  }

  protected varargArrayFactory(
    declaredElement: KType,
    resolvedElement: KType
  ): (frame: Frame, values: Value[], singleSpread: KObject | undefined) => KObject {
    const arrayType = resolved(this.varargType(declaredElement)) as ClassType;
    const { cls } = arrayType;
    return (frame, values, singleSpread) => {
      frame.runtime.allocate(frame, values.length + 1);
      const array = new KObject(cls, 0);
      array.items = values;
      if (cls === this.core.array)
        array.arrayComponent =
          singleSpread?.arrayComponent ?? arrayComponentOf(this.core, runtimeType(resolvedElement, frame));
      return array;
    };
  }

  protected superInitializer(call: ResolvedCall, callRow: number | undefined): (frame: Frame, instance: Value) => void {
    const { symbol, evaluateArgs } = call;
    return (frame, instance) => {
      const values = evaluateArgs(frame);
      // The evaluated arguments stay reachable while the callee runs, as an ordinary call keeps them.
      frame.runtime.withNativeRoots([instance, values], () =>
        (symbol.initialize as NonNullable<FunctionSymbol['initialize']>)(frame, instance, values, callRow)
      );
    };
  }

  protected constructorCandidates(
    cls: ClassSymbol,
    row: number,
    contract: CommonClassContract | undefined = this.commonContractOf(cls)
  ): Candidate[] {
    if (!contract && this.isHidden(cls)) return [];
    if (cls.isInterface) this.error(row, `インターフェース ${cls.name} のインスタンスは作れません。`);
    if (cls.isObject) return [];
    if (cls.kind === 'enum') this.error(row, `列挙型 ${cls.name} のインスタンスは作れません。`);
    if (cls.isAbstract) this.error(row, `abstract なクラス ${cls.name} のインスタンスは作れません。`);
    const constructors = contract?.constructors ?? cls.constructors;
    return constructors
      .filter((symbol) => !this.isHidden(symbol))
      .map((symbol) => ({
        symbol,
        kind: 'constructor',
        substitution: new Map(),
        receiverType: undefined,
        commonContract: contract,
      }));
  }

  private readonly enumFunctions = new Map<ClassSymbol, Map<EnumFunctionName, FunctionSymbol>>();

  /** Calls the static `values()` or `valueOf(value)` of an enum, or `enumValues<E>()` or `enumValueOf<E>(name)` for it. */
  protected compileEnumFunction(
    scope: Scope,
    context: FunctionContext,
    cls: ClassSymbol,
    name: EnumFunctionName,
    { args, typeArgs }: { args: ArgumentSyntax[]; typeArgs: KType[] },
    row: number
  ): Compiled {
    const candidate: Candidate = {
      symbol: this.enumFunction(cls, name),
      kind: 'function',
      substitution: new Map(),
      receiverType: undefined,
    };
    return this.resolveInLevels(
      scope,
      context,
      [{ candidates: [candidate], receiver: undefined }],
      args,
      false,
      typeArgs,
      undefined,
      row,
      name
    );
  }

  protected compileReifiedEnumFunction(
    scope: Scope,
    context: FunctionContext,
    param: TypeParameterSymbol,
    name: 'enumValues' | 'enumValueOf',
    args: ArgumentSyntax[],
    row: number
  ): Compiled {
    const paramType: KType = { kind: 'param', param, nullable: false };
    const symbol = new FunctionSymbol(name);
    symbol.isLibrary = true;
    // The enum class of the type argument the run passed, initialized as the JVM initializes it on the call.
    const enumOf = (frame: Frame): ClassSymbol => {
      const actual = resolved(runtimeType(paramType, frame));
      if (actual.kind !== 'class' || actual.cls.kind !== 'enum') throw new Error(`${name} of a type that is no enum`);
      this.objectInstance(actual.cls)(frame);
      return actual.cls;
    };
    const arrayClass = this.core.array;
    if (name === 'enumValues') {
      symbol.returnType = {
        kind: 'class',
        cls: arrayClass,
        args: [{ variance: 'inv', type: paramType }],
        nullable: false,
      };
      symbol.invoke = (frame) => enumValuesArray(frame, enumOf(frame), arrayClass);
    } else {
      symbol.params = [{ name: 'name', type: this.stringType, hasDefault: false, isVararg: false }];
      symbol.returnType = paramType;
      symbol.invoke = (frame, _receiver, [entryName]) => enumEntryNamed(frame, enumOf(frame), entryName);
    }
    const candidate: Candidate = { symbol, kind: 'function', substitution: new Map(), receiverType: undefined };
    const levels = [{ candidates: [candidate], receiver: undefined }];
    return this.resolveInLevels(scope, context, levels, args, false, [], undefined, row, name);
  }

  private enumFunction(cls: ClassSymbol, name: EnumFunctionName): FunctionSymbol {
    let functions = this.enumFunctions.get(cls);
    if (!functions) {
      functions = new Map();
      this.enumFunctions.set(cls, functions);
    }
    const existing = functions.get(name);
    if (existing) return existing;
    const symbol = new FunctionSymbol(name);
    symbol.isLibrary = true;
    symbol.row = cls.row;
    const instance = this.objectInstance(cls);
    if (name === 'values' || name === 'enumValues') {
      const arrayClass = this.core.array;
      symbol.returnType = {
        kind: 'class',
        cls: arrayClass,
        args: [{ variance: 'inv', type: cls.type }],
        nullable: false,
      };
      symbol.invoke = (frame) => {
        instance(frame);
        return enumValuesArray(frame, cls, arrayClass);
      };
    } else {
      symbol.params = [
        {
          name: name === 'enumValueOf' ? 'name' : 'value',
          type: this.stringType,
          hasDefault: false,
          isVararg: false,
        },
      ];
      symbol.returnType = cls.type;
      symbol.invoke = (frame, _receiver, [entryName]) => {
        // The JVM initializes the enum class on entering the static valueOf, before it checks the argument.
        instance(frame);
        return enumEntryNamed(frame, cls, entryName);
      };
    }
    functions.set(name, symbol);
    return symbol;
  }

  protected enumEntriesClass(): ClassSymbol {
    return this.core.list;
  }

  protected enumEntriesValue(): (entries: KObject[]) => KObject {
    const listClass = this.packages.get('kotlin.collections')?.classes.get('EnumEntriesList') ?? this.core.list;
    return (entries) => {
      const list = new KObject(listClass, 0);
      list.items = entries;
      list.readOnlyCollection = true;
      return list;
    };
  }

  protected reportUnknownFunction(name: string, row: number): never {
    this.rejectUnavailableLibraryReference(name, row);
    return this.error(row, `${name} が見つかりません。`);
  }

  /** The `KProperty` a delegate's `getValue` and `setValue` receive, which tells the property's name. */
  protected propertyReference(scope: Scope, name: string, row: number): ArgumentSyntax {
    const variableName = `\0property:${name}`;
    const type: KType = {
      kind: 'class',
      cls: this.core.kProperty,
      args: [{ variance: 'star' }],
      nullable: false,
    };
    const variable = new VariableSymbol(variableName, type, false, 0, -1, row);
    let reference: KObject | undefined;
    variable.delegateRead = () => {
      reference ??= Object.assign(new KObject(libraryClass('kotlin.reflect.PropertyReference'), 0), {
        native: { name },
      });
      return reference;
    };
    scope.variables.set(variableName, variable);
    this.flow.assigned.add(variable);
    return {
      row,
      name: undefined,
      value: { kind: 'name', row, name: variableName },
    };
  }

  protected progressionOf(type: KType): 'Int' | 'Long' | 'Char' | undefined {
    const progressions: [string, 'Int' | 'Long' | 'Char'][] = [
      ['IntProgression', 'Int'],
      ['LongProgression', 'Long'],
      ['CharProgression', 'Char'],
    ];
    for (const [name, kind] of progressions) {
      const cls = this.packages.get('kotlin.ranges')?.classes.get(name);
      if (cls && isSubtype(type, cls.type) && !resolved(type).nullable) return kind;
    }
    return undefined;
  }
}

export { TURTLE_PACKAGE, callFunction, parameterReprs, receiverRepr };
export type { Eval };

function enumValuesArray(frame: Frame, cls: ClassSymbol, arrayClass: ClassSymbol): Value {
  const state = frame.runtime.enumEntries.get(cls);
  // The JVM's array of the constants is null until the class has created them all.
  if (!state?.entries) return frame.runtime.throwError(frame, 'java.lang.NullPointerException');
  const values = state?.values ?? [];
  frame.runtime.allocate(frame, values.length + 1);
  const array = new KObject(arrayClass, 0);
  array.items = [...values];
  array.arrayComponent = cls;
  return array;
}

function chooseMain(matches: FunctionSymbol[]): FunctionSymbol | undefined {
  return matches.find((symbol) => symbol.params.length === 1) ?? matches[0];
}

function enumEntryNamed(frame: Frame, cls: ClassSymbol, entryName: Value): Value {
  if (entryName === undefined) return frame.runtime.throwError(frame, 'java.lang.NullPointerException');
  const found = frame.runtime.enumEntries
    .get(cls)
    ?.values.find((entry) => (entry.native as { name: string }).name === entryName);
  return (
    found ??
    frame.runtime.throwError(
      frame,
      'java.lang.IllegalArgumentException',
      `No enum constant ${cls.kotlinName}.${entryName as string}`
    )
  );
}
