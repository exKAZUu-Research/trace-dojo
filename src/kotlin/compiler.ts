import { annotationSite } from './annotationSites';
import type { Declaration, Expression, KotlinFile } from './ast';
import type { ArgumentSyntax, Candidate, ResolvedCall } from './callCompiler';
import {
  type Compiled,
  convertRepr,
  type Core,
  type EnumFunctionName,
  type Eval,
  type FunctionContext,
  type PackageScope,
  reprOf,
  Scope,
  typeMismatchMessage,
} from './compilerBase';
import { type FileContext, TURTLE_PACKAGE } from './compilerCore';
import { callFunction, parameterReprs, receiverRepr } from './dispatch';
import { jvmParameterDescriptor } from './jvmSignatures';
import { libraryClass } from './natives/registry';
import type { NativeFunction, NativeProperty } from './nativeTypes';
import { hasNonNullReceiver, nonNullParameterIndexes, rejectNullArguments } from './nullArguments';
import { runtimeType } from './reified';
import { Frame, type FunctionInfo, MISSING } from './runtime';
import { SuspendCompiler } from './suspendCompiler';
import { ClassSymbol, FunctionSymbol, type MemberSymbol, type TypeParameterSymbol, VariableSymbol } from './symbols';
import { anyType, fixVariable, isSubtype } from './typeRelations';
import { type ClassType, classType, type FunctionType, isNonNullClass, type KType, resolved } from './types';
import { KObject, NULL, type Value } from './values';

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
  const reprs = method.params.map((param) => reprOf(core, param.type));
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
    const { function: wrapped } = receiver as KObject;
    if (!wrapped) return caller.runtime.throwError(caller, 'java.lang.NullPointerException');
    const result = wrapped.call(caller, boxedArgs);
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
  main: FunctionSymbol;
  /** Whether `main` takes the command line's arguments. */
  mainTakesArgs: boolean;
  /** Initializes top-level properties, the library's first, in declaration order. */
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
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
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
    const prepared = files.map((source) => this.prepareFile(source));
    for (const { file, context } of prepared) {
      this.file = context;
      this.declareClasses(file, context);
    }
    afterClasses();
    for (const { file, context } of prepared) {
      this.file = context;
      this.resolveImports(file, context);
    }
    for (const { file, context } of prepared) {
      this.file = context;
      const scope = new Scope(undefined, undefined);
      context.optIns = this.optInsOf(scope, file.annotations);
      context.suppressesDeprecationError = this.suppressesDeprecationError(scope, file.annotations);
    }
    const classOrder = this.declareHeaders(prepared);
    this.checkAtomicRows();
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
      for (const { annotation, target } of file.looseAnnotations)
        this.checkAnnotations(fileScope, [annotation], annotationSite([target]));
    }
    this.linkClasses(classOrder);
    afterHeaders();
    this.compileBodies();
    this.validateMultiplatformDeclarations(prepared);
    const initializers: CompiledProgram['initializers'] = [];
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
        initializers.push({
          row: entry.decl.row,
          isConstant: false,
          run: this.initializerRun(info, entry.decl.row, store, isStepped, entry.initializer.isCreation === true),
        });
        continue;
      }
      const { initializer } = entry.decl;
      if (entry.cls || !initializer || entry.symbol.slot === undefined) continue;
      // Each initializer starts reachable, whatever the code compiled before it, as a class's throwing `init`, left.
      this.startFlow();
      const context = this.initializerContext(entry);
      const scope = this.initializerScope(entry, context);
      const type = entry.symbol.type as KType;
      const compiled =
        entry.initializer ??
        this.withDeprecationSuppression(this.declarationSuppressesDeprecation(entry.symbol), () =>
          this.withOptIns(entry.symbol.optIns, () =>
            this.inPropertyInitializer(entry, context, () => this.compileExpression(scope, context, initializer, type))
          )
        );
      const evaluate = convertRepr(
        this.expectType(compiled, type, initializer.row),
        reprOf(this.core, type),
        reprOf(this.core, type)
      );
      const { slot } = entry.symbol;
      if (compiled.constant !== undefined) entry.symbol.constantInitializer = compiled.constant;
      const isStepped = this.recordsSteps && !entry.file.isLibrary && compiled.constant === undefined;
      const store = (inner: Frame): void => {
        inner.runtime.globals[slot] = evaluate(inner);
      };
      initializers.push({
        row: entry.decl.row,
        isConstant: compiled.constant !== undefined || initializer.kind === 'null',
        run: this.initializerRun(context.info, entry.decl.row, store, isStepped, compiled.isCreation === true),
      });
    }
    return { contexts: prepared.map(({ context }) => context), initializers };
  }

  /**
   * Runs a top-level property's initializer in a frame of its own, recording its step there, as a Java static field's
   * initializer records one in its class's initializer: the step shows the property's new value.
   */
  private prepareFile({ file, isLibrary, isPrimarySource = false }: CompilationFile): {
    file: KotlinFile;
    context: FileContext;
    expected: Declaration[];
  } {
    const context = this.newFileContext(file.packageName ?? '', isLibrary, isPrimarySource);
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
        isConstant: !entry.symbol.isVar && entry.symbol.constantInitializer !== undefined,
      }));
    const objects = this.classEntries
      .filter((entry) => entry.file === context && entry.symbol.isObject)
      .map((entry) => entry.symbol);
    return { globals, objects };
  }

  findMain(context: FileContext): FunctionSymbol | undefined {
    const candidates = this.packages.get(context.packageName)?.functions.get('main') ?? [];
    const entryPoints = candidates.filter(
      (symbol) => !symbol.isLibrary && !symbol.extensionReceiver && isNonNullClass(symbol.returnType, this.core.unit)
    );
    return (
      entryPoints.find((symbol) => symbol.visibility !== 'private' && this.isArgsParameter(symbol)) ??
      entryPoints.find((symbol) => symbol.params.length === 0)
    );
  }

  private isArgsParameter(symbol: FunctionSymbol): boolean {
    return symbol.params.length === 1 && jvmParameterDescriptor(this.core, symbol.params[0]) === '[Ljava/lang/String;';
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
    // The JVM's wrapper for default arguments evaluates them before the method checks its parameters for null.
    const call = (caller: Frame, receiver: Value, args: Value[]): Value => {
      nonNullParams ??= nonNullParameterIndexes(symbol);
      checksReceiver ??= hasNonNullReceiver(symbol);
      if (checksReceiver && receiver === NULL) caller.runtime.throwError(caller, 'java.lang.NullPointerException');
      rejectNullArguments(caller, nonNullParams, args);
      return caller.runtime.checkBuiltString(caller, native(caller, receiver, args));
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

  /** `Comparator<Int> { a, b -> ... }`: a lambda or function value converted to a `fun interface` by its constructor. */
  protected samConstructorCall(
    scope: Scope,
    context: FunctionContext,
    cls: ClassSymbol,
    args: ArgumentSyntax[],
    typeArgs: KType[],
    expected: KType | undefined
  ): Compiled | undefined {
    const [argument] = args;
    if (!cls.isFunInterface || args.length !== 1 || typeArgs.length > cls.typeParameters.length) return undefined;
    // Kotlin names the parameter of a `fun interface`'s constructor `function`.
    if (argument.name !== undefined && argument.name !== 'function')
      this.error(argument.row, `${cls.name} に ${argument.name} という引数はありません。`);
    return this.compileSamConstructor(scope, context, cls, argument.value, typeArgs, expected);
  }

  /**
   * A `fun interface`'s constructor takes its type arguments from the call or from a complete expected type, as
   * `Comparator<Int> { ... }` and `sortedWith(Comparator { ... })` do, or else infers them as kotlinc does: from the
   * types the lambda declares for its parameters, as `Comparator { a: Int, b: Int -> ... }`, and from its result.
   */
  private compileSamConstructor(
    scope: Scope,
    context: FunctionContext,
    cls: ClassSymbol,
    argument: Expression,
    typeArgs: KType[],
    expected: KType | undefined
  ): Compiled {
    const expectedType = expected ? resolved(expected) : undefined;
    let type: ClassType;
    if (typeArgs.length === cls.typeParameters.length) type = classType(cls, typeArgs);
    else if (
      expectedType?.kind === 'class' &&
      expectedType.cls === cls &&
      expectedType.args.every((typeArgument) => typeArgument.variance !== 'star')
    )
      type = { ...expectedType, nullable: false };
    else type = this.inferredSamType(scope, cls, argument);
    const sam = this.samOf(type) as NonNullable<ReturnType<Compiler['samOf']>>;
    // The lambda's parameters need their types, which variables of an expected type such as `Comparator<in T>` give.
    for (const param of sam.functionType.params) {
      const actual = resolved(param);
      if (actual.kind === 'variable' && !actual.variable.fixed && !fixVariable(actual.variable))
        this.error(argument.row, `${cls.name} の型引数を推論できません。${cls.name}<型> { ... } と書いてください。`);
    }
    const compiled = this.compileSamFunction(scope, context, argument, sam.functionType);
    for (const typeArgument of type.args) {
      const actual = typeArgument.variance === 'star' ? undefined : resolved(typeArgument.type);
      if (actual?.kind === 'variable' && !actual.variable.fixed)
        actual.variable.fixed = fixVariable(actual.variable) ?? anyType(true);
    }
    return { ...this.samWrap(compiled, sam, type), isCreation: true };
  }

  /**
   * The type of a `fun interface`'s constructor written without type arguments: a type variable for each, which the
   * types the lambda declares for the parameters of the interface's function fix.
   */
  private inferredSamType(scope: Scope, cls: ClassSymbol, argument: Expression): ClassType {
    const variables = cls.typeParameters.map((param) => ({ param, lower: [], upper: [], fixed: undefined }));
    const type = classType(
      cls,
      variables.map((variable) => ({ kind: 'variable', variable, nullable: false }) as KType)
    );
    const sam = this.samOf(type);
    const declared = argument.kind === 'lambda' ? (argument.params ?? []) : [];
    for (const [index, param] of (sam?.functionType.params ?? []).entries()) {
      const actual = resolved(param);
      const declaredType = declared[index]?.type;
      if (actual.kind === 'variable' && !actual.variable.fixed && declaredType)
        actual.variable.fixed = this.resolveType(scope, declaredType);
    }
    return type;
  }

  /** The function a `fun interface`'s constructor wraps: a lambda, or a value of a function type such as `(Int, Int) -> Int`. */
  private compileSamFunction(
    scope: Scope,
    context: FunctionContext,
    argument: Expression,
    functionType: FunctionType
  ): Compiled {
    if (argument.kind !== 'lambda') {
      const compiled = this.compileExpression(scope, context, argument, functionType);
      if (!isSubtype(compiled.type, functionType))
        this.error(argument.row, typeMismatchMessage(functionType, compiled.type));
      return compiled;
    }
    const compiled = this.compileLambda(scope, context, argument, resolved(functionType) as FunctionType, false);
    const bodyType = (resolved(compiled.type) as FunctionType).returnType;
    if (!isSubtype(bodyType, functionType.returnType) && !isNonNullClass(functionType.returnType, this.core.unit)) {
      this.error(argument.row, typeMismatchMessage(functionType.returnType, bodyType));
    }
    return compiled;
  }

  protected samWrap(lambda: Compiled, sam: NonNullable<ReturnType<Compiler['samOf']>>, type: KType): Compiled {
    if (sam.method.isSuspend || sam.method.extensionReceiver)
      this.unavailable(sam.cls.row, 'suspend 関数や拡張関数を持つ fun interface へのラムダ式の変換');
    const implementation = samImplementation(this.core, sam.cls, sam.method);
    const evaluate = lambda.eval;
    const defersNull = JAVA_SAM_INTERFACES.has(sam.cls.qualifiedName);
    return {
      type,
      repr: 'ref',
      eval: (frame) => {
        // A function-valued property read before its initializer ran is null, which a Kotlin fun interface's constructor
        // rejects, while a Java interface's adapter fails only when its method calls the function.
        const fn = evaluate(frame) as KObject | undefined;
        if (!fn && !defersNull) return frame.runtime.throwError(frame, 'java.lang.NullPointerException');
        const object = new KObject(implementation, 0);
        object.function = fn?.function;
        object.env = fn?.env;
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

  protected varargArrayFactory(elementType: KType): (frame: Frame, values: Value[]) => KObject {
    const arrayType = resolved(this.varargType(elementType)) as ClassType;
    const { cls } = arrayType;
    return (frame, values) => {
      frame.runtime.allocate(frame, values.length + 1);
      const array = new KObject(cls, 0);
      array.items = values;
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

  protected constructorCandidates(cls: ClassSymbol, row: number): Candidate[] {
    if (this.isHidden(cls)) return [];
    if (cls.isInterface) this.error(row, `インターフェース ${cls.name} のインスタンスは作れません。`);
    if (cls.isObject) return [];
    if (cls.kind === 'enum') this.error(row, `列挙型 ${cls.name} のインスタンスは作れません。`);
    if (cls.isAbstract) this.error(row, `abstract なクラス ${cls.name} のインスタンスは作れません。`);
    return cls.constructors
      .filter((symbol) => !this.isHidden(symbol))
      .map((symbol) => ({
        symbol,
        kind: 'constructor',
        substitution: new Map(),
        receiverType: undefined,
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
  return array;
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
