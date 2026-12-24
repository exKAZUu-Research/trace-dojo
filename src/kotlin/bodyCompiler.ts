import { propertyAnnotationSite, synchronizedRestriction } from './annotationSites';
// code-gauge-allow-file fileNcss -- the compiler of one area of Kotlin, whose parts call each other closely.
import type { Expression, ParameterDecl, PropertyDecl, SecondaryConstructorDecl, Statement } from './ast';
import type { ArgumentSyntax, Candidate, ResolvedCall } from './callCompiler';
import {
  type Compiled,
  convertRepr,
  type Eval,
  Flow,
  FunctionContext,
  Handoff,
  ReceiverSymbol,
  reprOf,
  Scope,
  typeMismatchMessage,
} from './compilerBase';
import { type FileContext } from './compilerCore';
import { type ClassEntry, DeclarationCompiler, type FunctionEntry, type PropertyEntry } from './declarationCompiler';
import { instanceOf, propertyRepr, returnRepr } from './dispatch';
import { setReifiedAccess } from './reified';
import { approximateAnonymousResult } from './resultInference';
import { Frame, type FunctionInfo, localEnvOf, MISSING, UNASSIGNED } from './runtime';
import { exposedSignatureType } from './signatureVisibility';
import type { ClassSymbol, FunctionSymbol, ParameterSymbol, PropertySymbol } from './symbols';
import { VariableSymbol } from './symbols';
import { TailCallSignal, tailCallsOf } from './tailCalls';
import { anyType, isSameType, isSubtype, substitutionOf } from './typeRelations';
import { type ClassType, isNonNullClass, type KType, resolved } from './types';
import { uninitializedCheck } from './uninitialized';
import { KObject, UNIT, type Value } from './values';

/** A class declared in a function body: the context of what it captures, and where its declaration stores that. */
export interface LocalClass {
  context: FunctionContext;
  declaringInfo: FunctionInfo;
  envVariable: VariableSymbol;
  optIns: ReadonlySet<ClassSymbol>;
}

/**
 * The frame of what a class declared in a function body captured for an instance, made when the instance is first
 * initialized from what the declaration made, as the code creating the instance sees it.
 */
function localFrameOf(caller: Frame, instance: KObject, cls: ClassSymbol, local: LocalClass): Frame {
  const existing = instance.localFrames?.get(cls) as Frame | undefined;
  if (existing) return existing;
  const { envVariable } = local;
  const { captured, declaring } = localEnvOf(caller, envVariable, local.declaringInfo, envVariable.slot);
  const frame = new Frame(caller.runtime, local.context.info, captured, instance, undefined);
  frame.enclosing = declaring;
  instance.localFrames ??= new Map();
  instance.localFrames.set(cls, frame);
  return frame;
}

/**
 * Runs a `tailrec` function's body again in its frame with the arguments of each tail call it makes of itself. The
 * slots after the arguments up to `hiddenEnd` hold what a call passes besides them, as a member extension's instance,
 * which a call of the function itself passes again, so they keep their values while the body's locals start over.
 */
export function restartingOnTailCalls(run: Eval, hiddenEnd: number): Eval {
  return (frame) => {
    for (;;) {
      try {
        return run(frame);
      } catch (error) {
        restartTailCall(frame, error, hiddenEnd);
      }
    }
  };
}

export function restartTailCall(frame: Frame, error: unknown, hiddenEnd: number): void {
  if (!(error instanceof TailCallSignal) || error.frame !== frame) throw error;
  const hidden = frame.locals.slice(error.args.length, hiddenEnd);
  frame.locals.fill(UNASSIGNED);
  for (const [index, value] of error.args.entries()) frame.locals[index] = value;
  for (const [index, value] of hidden.entries()) frame.locals[error.args.length + index] = value;
  frame.runtime.spend();
}

/** Compiles the bodies of functions, the accessors and initializers of properties, and the initializers of classes and objects. */
export abstract class BodyCompiler extends DeclarationCompiler {
  // Phase 4: bodies.

  protected compileBodies(): void {
    for (const entry of this.propertyEntries) this.ensurePropertyCompiled(entry);
    // The defaults need the types of the fields, which inferred properties have only now.
    for (const entry of this.classEntries) this.setFieldDefaults(entry.symbol);
    for (const entry of this.functionEntries) this.ensureFunctionCompiled(entry);
    this.validateOverrideTypes();
    this.validateJvmSignatures();
    this.checkSignatureVisibility();
    for (const entry of this.classEntries) {
      if (this.classesCompiledInScope.has(entry)) continue;
      this.file = entry.file;
      this.compileClassInitializer(entry);
    }
  }

  private checkSignatureVisibility(): void {
    for (const { file, symbol } of [...this.functionEntries, ...this.propertyEntries, ...this.classEntries]) {
      if (file.isLibrary) continue;
      this.file = file;
      const signatures =
        symbol.kind === 'function' || symbol.kind === 'property'
          ? [symbol]
          : [symbol, ...symbol.constructors, ...symbol.ownFields];
      for (const declaration of signatures) {
        const exposed = exposedSignatureType(declaration, this.classifierVisibility);
        if (exposed)
          this.error(
            declaration.row,
            `${declaration.name} の宣言には、公開範囲が狭い型 ${exposed.name} を使えません。`
          );
      }
    }
  }

  private readonly laidOutClasses = new Set<ClassSymbol>();

  /** Lays out a class's fields after its superclass's, with the JVM's default value of each field's type. */
  private setFieldDefaults(cls: ClassSymbol): void {
    const entry = this.entryOfClass.get(cls);
    if (!entry || this.laidOutClasses.has(cls)) return;
    this.laidOutClasses.add(cls);
    if (cls.superclass) this.setFieldDefaults(cls.superclass.cls);
    this.layOutFields(entry);
    const defaults: Value[] = [...(cls.superclass?.cls.fieldDefaults ?? [])];
    defaults.length = cls.fieldCount;
    for (const property of cls.ownFields) defaults[property.slot as number] = this.defaultValueOf(property.type);
    cls.fieldDefaults = defaults;
  }

  /** The classes compiled where a function body or an object expression declares them, which the phases skip. */
  private readonly classesCompiledInScope = new Set<ClassEntry>();

  /** What a class declared in a function body captures, which its members read when they run. */
  protected readonly localClasses = new Map<ClassSymbol, LocalClass>();

  /**
   * Compiles the classes a function body or an object expression declares, there, with the bodies of their members,
   * whose contexts capture what they read through their class's capture context.
   */
  protected compileClassesInScope(entries: ClassEntry[]): void {
    const savedFlow = this.flow;
    const savedFile = this.file;
    const savedBase = this.localFlowBase;
    this.localFlowBase = savedFlow.copy();
    try {
      for (const entry of entries) this.classesCompiledInScope.add(entry);
      for (const entry of this.propertyEntries)
        if (entry.cls && entries.includes(entry.cls)) this.ensurePropertyCompiled(entry);
      for (const entry of entries) this.setFieldDefaults(entry.symbol);
      for (const entry of this.functionEntries)
        if (entry.cls && entries.includes(entry.cls)) this.ensureFunctionCompiled(entry);
      this.validateOverrideTypes();
      for (const entry of entries) {
        this.file = entry.file;
        this.compileClassInitializer(entry);
      }
    } finally {
      this.flow = savedFlow;
      this.file = savedFile;
      this.localFlowBase = savedBase;
    }
  }

  /** The flow around a local class's declaration, whose assigned variables its members may read. */
  private localFlowBase: Flow | undefined;

  /** The capture context of a class declared in a function body, the parent of its members' contexts. */
  protected captureParentOf(cls: ClassSymbol | undefined): FunctionContext | undefined {
    return cls ? this.localClasses.get(cls)?.context : undefined;
  }

  /**
   * What a member of a class declared in a function body runs with: what its context captured, built from the frame
   * of what the class captured, which an instance gets when it is created, and that frame, which leads to the frame
   * that declared the class.
   */
  protected localCapture(
    cls: ClassSymbol | undefined,
    context: FunctionContext
  ): ((caller: Frame, receiver: Value) => { captured: unknown[]; enclosing: Frame | undefined }) | undefined {
    const local = cls && this.localClasses.get(cls);
    if (!local) return undefined;
    const build = this.captureBuilder(local.context, context);
    return (caller, receiver) => {
      const frame = localFrameOf(caller, receiver as KObject, cls, local);
      return { captured: build(frame), enclosing: frame };
    };
  }

  /** The local functions whose bodies are being compiled to infer their result types. */
  protected readonly inferringLocalFunctions = new Set<FunctionSymbol>();

  protected ensureReturnType(func: FunctionSymbol, row: number): KType {
    if (func.returnType) return func.returnType;
    const declaration = this.implementationMemberOf(func);
    const entry = this.entryOfFunction.get(declaration);
    // A local function infers its result type from its body, which then cannot call it.
    if (this.inferringLocalFunctions.has(declaration))
      this.error(row, `関数 ${func.name} は自分を呼んでいるので、戻り値の型を書いてください。`);
    if (!entry) return this.core.unit.type;
    if (entry.state === 'compiling')
      this.error(row, `関数 ${func.name} は自分を呼んでいるので、戻り値の型を書いてください。`);
    this.ensureFunctionCompiled(entry);
    return func.returnType ?? this.core.unit.type;
  }

  protected ensurePropertyType(property: PropertySymbol, row: number): KType {
    if (property.type) return property.type;
    const entry = this.entryOfProperty.get(this.implementationMemberOf(property));
    if (!entry) return anyType(true);
    if (entry.state === 'compiling')
      this.error(row, `プロパティ ${property.name} は自分を使っているので、型を書いてください。`);
    this.ensurePropertyCompiled(entry);
    return property.type ?? anyType(true);
  }

  /**
   * Starts the flow of code compiled on its own, where only the constructor parameters initializers see, and the
   * variables assigned where a local class is declared, are assigned.
   */
  protected startFlow(): void {
    this.startOwnFlow();
    for (const variable of this.initializerVariables) this.flow.assigned.add(variable);
  }

  /** Starts a flow where only the variables assigned where a local class is declared are assigned. */
  private startOwnFlow(): void {
    this.flow = new Flow();
    for (const variable of this.localFlowBase?.assigned ?? []) this.flow.assigned.add(variable);
  }

  /**
   * Compiles an entry in its own file and flow. A failure leaves the entry pending, as a probe that swallows the
   * error, such as one choosing an overload, must not make a later compilation of it look recursive.
   */
  private withSavedState<T>(entry: FunctionEntry | PropertyEntry, compile: () => T): T {
    const { file } = entry;
    const savedFile = this.file;
    const savedFlow = this.flow;
    const savedInitialization = this.uninitializedProperties;
    this.file = file;
    this.startFlow();
    this.uninitializedProperties = undefined;
    const local = entry.cls && this.localClasses.get(entry.cls.symbol);
    const deferUseSiteChecks = this.useSiteChecksDeferred && local?.context.isProbe === true;
    const optIns = [...this.classOptIns(entry.cls?.symbol), ...entry.symbol.optIns, ...(local?.optIns ?? [])];
    try {
      return this.withUseSiteChecksDeferred(deferUseSiteChecks, () => this.withOptInScope(optIns, compile));
    } catch (error) {
      entry.state = 'pending';
      throw error;
    } finally {
      this.file = savedFile;
      this.flow = savedFlow;
      this.uninitializedProperties = savedInitialization;
    }
  }

  // code-gauge-allow functionNcss -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  // code-gauge-allow duplicateLines -- the copies compile the same Kotlin construct in different contexts, whose differences sit between the shared lines.
  // code-gauge-allow functionCognitiveComplexity -- Default arguments, body evaluation, and file initialization share the prepared function frame.
  private ensureFunctionCompiled(entry: FunctionEntry): void {
    if (entry.state !== 'pending') return;
    entry.state = 'compiling';
    this.withSavedState(entry, () => {
      const { decl, symbol } = entry;
      const { context, scope, dispatch } = this.functionScope(entry);
      const variables = symbol.params.map((param, index) =>
        this.newParameter(
          scope,
          context,
          param.name,
          this.parameterValueType(param),
          decl.params[index].row,
          param.inlineMode
        )
      );
      if (dispatch) {
        dispatch.slot = context.allocate('\0dispatchReceiver', dispatch.type, false);
        symbol.dispatchReceiverIndex = dispatch.slot;
      }
      const reified = symbol.typeParameters.filter((param) => param.isReified);
      if (reified.length > 0 && decl.body) {
        // A call passes the reified type arguments after the arguments, in the frame's next slot.
        const slot = context.allocate('\0typeArguments', this.core.any.type, false);
        for (const [index, param] of reified.entries()) setReifiedAccess(param, { info: context.info, slot, index });
        symbol.passesTypeArguments = true;
      }
      if (symbol.isSuspendVersion) {
        for (const [index, variable] of variables.entries())
          variable.suspendInvocable = resolved(symbol.params[index].type).kind === 'function';
      }
      const hiddenEnd = context.info.slotCount;
      const defaults = this.compileParameterDefaults(decl.params, symbol.params, variables, scope, context);
      symbol.defaultsInfo = context.info;
      if (!decl.body) {
        entry.state = 'done';
        return;
      }
      if (symbol.isSuspend) {
        context.isSuspend = true;
        this.compileSuspendFunction(entry, scope, context, defaults, hiddenEnd);
        if (!entry.cls && !symbol.isInline)
          symbol.invokeSuspend = initializeFileBefore(entry.file, symbol.invokeSuspend);
        this.validateOperatorResult(decl, symbol);
        entry.state = 'done';
        return;
      }
      let body: Eval;
      if (decl.body.kind === 'expression') {
        body = this.compileExpressionBody(symbol, decl.body.expression, scope, context);
      } else {
        const returnType = symbol.returnType as KType;
        context.returnType = returnType;
        context.returnRepr = returnRepr(symbol);
        const compiled = this.compileStatementsValue(
          scope,
          context,
          decl.body.block.statements,
          undefined,
          true,
          false
        );
        const isUnit = isNonNullClass(returnType, this.core.unit);
        if (!isUnit && !this.flow.isDead) {
          this.error(decl.body.block.endRow, `関数 ${symbol.name} の最後に return を書いてください。`);
        }
        const evaluate = compiled.eval;
        body = (frame) => {
          evaluate(frame);
          return UNIT;
        };
      }
      this.validateOperatorResult(decl, symbol);
      this.finishFunction(symbol, context, defaults, body, hiddenEnd);
      if (!entry.cls && !symbol.isInline) symbol.invoke = initializeFileBefore(entry.file, symbol.invoke);
      entry.state = 'done';
    });
  }

  private functionScope(entry: FunctionEntry): {
    context: FunctionContext;
    scope: Scope;
    dispatch: ReceiverSymbol | undefined;
  } {
    const { decl, symbol } = entry;
    const context = new FunctionContext(
      this.captureParentOf(entry.cls?.symbol),
      false,
      symbol.name,
      entry.file.isLibrary,
      undefined
    );
    Object.defineProperty(context, 'returnTarget', { value: context });
    context.label = symbol.name;
    if (symbol.isInline) context.inlineDeclaration = { symbol, visibility: symbol.visibility };
    context.info.isAtomic = symbol.isAtomic;
    // An extension declared in a class sees the class's instance, which calls pass, around its extension receiver.
    const dispatch =
      entry.cls && symbol.extensionReceiver && !(entry.cls.symbol.isObject && entry.cls.file.isLibrary)
        ? new ReceiverSymbol(this.thisTypeOf(entry.cls.symbol), context, entry.cls.symbol, entry.cls.symbol.name)
        : undefined;
    let base = this.withOuterReceivers(entry.scope, entry.cls?.symbol, context, dispatch);
    if (dispatch) {
      base = new Scope(base, context);
      base.receiver = dispatch;
    }
    const scope = new Scope(base, context);
    const thisType = this.addReceivers(scope, context, entry.cls, symbol.extensionReceiver, symbol.name);
    if (symbol.isTailrec && decl.body)
      context.tailrec = {
        symbol,
        calls: tailCallsOf(decl.body, symbol.name, isNonNullClass(symbol.returnType, this.core.unit)),
        receiver: scope.receiver,
        dispatch,
      };
    // An object's members show its properties as `Name.x`, as Java's static members do, rather than as `this.x`.
    context.info.showsThis =
      thisType !== undefined && entry.cls !== undefined && !entry.cls.symbol.isObject && !entry.file.isLibrary;
    return { context, scope, dispatch };
  }

  /** The compiler of the standard library, whose declarations a program's compiler has no entries for. */
  private libraryCompiler: BodyCompiler | undefined;

  setLibraryCompiler(compiler: BodyCompiler): void {
    this.libraryCompiler = compiler;
    for (const name of compiler.propertyNames) this.propertyNames.add(name);
  }

  protected suspendVersionOf(symbol: FunctionSymbol, row: number): FunctionSymbol {
    const implementation = this.implementationMemberOf(symbol);
    if (implementation.suspendVersion) return implementation.suspendVersion;
    const entry = this.entryOfFunction.get(implementation);
    if (!entry && this.libraryCompiler) return this.libraryCompiler.suspendVersionOf(implementation, row);
    if (!entry?.decl.body)
      return this.unavailable(
        row,
        `suspend 関数を呼ぶラムダを、関数の中で宣言したインライン関数 ${symbol.name} に渡すこと`
      );
    // The version shares the declaration and the symbol's types, with its own implementation.
    const version = Object.assign(
      Object.create(Object.getPrototypeOf(implementation) as object) as FunctionSymbol,
      implementation
    );
    version.isSuspend = true;
    version.isSuspendVersion = true;
    version.invoke = undefined;
    version.invokeSuspend = undefined;
    version.suspendVersion = undefined;
    implementation.suspendVersion = version;
    this.ensureFunctionCompiled({ ...entry, symbol: version, state: 'pending' });
    return version;
  }

  /** Compiles a suspend function's body as a coroutine's steps, which its `invokeSuspend` runs. */
  protected abstract compileSuspendFunction(
    entry: FunctionEntry,
    scope: Scope,
    context: FunctionContext,
    defaults: (Eval | undefined)[],
    hiddenEnd: number
  ): void;

  private approximatedDeclarationType(type: KType, { visibility, row }: FunctionSymbol | PropertySymbol): KType {
    if (visibility === 'private') return type;
    return approximateAnonymousResult(type, this.core.any.type, () =>
      this.error(row, '親の型が複数ある匿名オブジェクトは、宣言の型を明示してください。')
    );
  }

  protected inferredResultType(compiled: Compiled): KType {
    const type = resolved(compiled.type);
    if (compiled.integerLiteral) return this.primitiveType(this.primitiveOf(type) ?? 'Int');
    return type;
  }

  protected functionResultType(symbol: FunctionSymbol, inferred: KType): KType {
    if (symbol.returnType) return symbol.returnType;
    symbol.returnType = symbol.localEnv ? inferred : this.approximatedDeclarationType(inferred, symbol);
    this.checkResultVariance(symbol);
    return symbol.returnType;
  }

  /**
   * The scope that sees the instances of the classes around an inner class as implicit receivers, nearest first, as
   * `this@Outer` names them, after the inner class's own instance.
   */
  protected withOuterReceivers(
    base: Scope,
    cls: ClassSymbol | undefined,
    context: FunctionContext,
    owner?: ReceiverSymbol
  ): Scope {
    const outers: { cls: ClassSymbol; path: ClassSymbol[] }[] = [];
    let path: ClassSymbol[] = [];
    for (let current = cls; current?.isInner && current.outer; current = current.outer) {
      path = [...path, current];
      outers.push({ cls: current.outer, path });
    }
    let scope = base;
    for (const outer of outers.toReversed()) {
      scope = new Scope(scope, context);
      scope.receiver = new ReceiverSymbol(this.thisTypeOf(outer.cls), context, outer.cls, outer.cls.name, {
        classes: outer.path,
        owner,
      });
    }
    return scope;
  }

  /** Adds the implicit receivers of a member or extension: the class's instance, and an extension's receiver. */
  private addReceivers(
    scope: Scope,
    context: FunctionContext,
    cls: ClassEntry | undefined,
    extension: KType | undefined,
    label?: string
  ): KType | undefined {
    let thisType: KType | undefined;
    if (cls) {
      thisType = this.thisTypeOf(cls.symbol);
      if (!extension) scope.receiver = new ReceiverSymbol(thisType, context, cls.symbol, cls.symbol.name);
    }
    if (extension) {
      scope.receiver = new ReceiverSymbol(extension, context, undefined, label);
      thisType = extension;
    }
    return thisType;
  }

  private finishFunction(
    symbol: FunctionSymbol,
    context: FunctionContext,
    defaults: (Eval | undefined)[],
    body: Eval,
    hiddenEnd: number
  ): void {
    const { info } = context;
    const fillsDefaults = defaults.some((evaluate) => evaluate !== undefined);
    const run: Eval = fillsDefaults
      ? (frame) => {
          for (const [index, evaluate] of defaults.entries()) {
            if (evaluate && frame.locals[index] === MISSING) frame.locals[index] = evaluate(frame);
          }
          return body(frame);
        }
      : body;
    const none: unknown[] = [];
    const runs = context.tailrec ? restartingOnTailCalls(run, hiddenEnd) : run;
    const local = this.localCapture(symbol.owner, context);
    symbol.invoke = local
      ? (caller, receiver, args, callRow) => {
          const { captured, enclosing } = local(caller, instanceOf(symbol, receiver, args));
          return caller.runtime.call(info, caller, captured, receiver, args, callRow, runs, enclosing);
        }
      : (caller, receiver, args, callRow) => caller.runtime.call(info, caller, none, receiver, args, callRow, runs);
  }

  protected compileExpressionBody(
    symbol: FunctionSymbol,
    expression: Expression,
    scope: Scope,
    context: FunctionContext
  ): Eval {
    // A declared result type also checks the returns inside the body, as `= if (c) return x else 0` has.
    if (symbol.returnType) {
      context.returnType = symbol.returnType;
      context.returnRepr = returnRepr(symbol);
    }
    const compiled = this.compileExpression(scope, context, expression, symbol.returnType);
    const returnType = this.finishExpressionBody(symbol, context, this.inferredResultType(compiled), expression.row);
    return convertRepr(
      this.expectType(compiled, returnType, expression.row),
      reprOf(this.core, returnType),
      returnRepr(symbol)
    );
  }

  protected finishExpressionBody(
    symbol: FunctionSymbol,
    context: FunctionContext,
    inferred: KType,
    row: number
  ): KType {
    const declared = symbol.returnType !== undefined;
    const returnType = this.functionResultType(symbol, inferred);
    // The returns of an inferred body must fit the type its value gives, as a declared one checks them as they compile.
    const misfit = context.returnedTypes.find((type) => !isSubtype(type, returnType));
    if (misfit) this.error(row, typeMismatchMessage(returnType, misfit));
    if (!declared) this.rejectDirectReturn(context, row);
    for (const settle of context.inferredReturns) settle(returnRepr(symbol));
    context.returnType = returnType;
    return returnType;
  }

  // code-gauge-allow functionCognitiveComplexity -- The property initializer and delegated or custom accessors share declaration state.
  protected ensurePropertyCompiled(entry: PropertyEntry): void {
    if (entry.state !== 'pending') return;
    entry.state = 'compiling';
    this.withSavedState(entry, () => {
      const { decl, symbol } = entry;
      // Initializers run in the class's initializer, whose scope sees the primary constructor's parameters.
      if (decl.initializer && (!symbol.type || (symbol.isConst && !entry.file.isLibrary)))
        this.preparePropertyInitializer(entry, decl.initializer);
      if (decl.delegate) this.compileMemberDelegate(entry);
      if (decl.getter?.body)
        this.withSavedState(entry, () => this.withAccessorOptIns(entry, 'get', () => this.compileGetter(entry)));
      this.notePropertyForCallResolution(symbol);
      if (decl.setter?.body)
        this.withSavedState(entry, () => this.withAccessorOptIns(entry, 'set', () => this.compileSetter(entry)));
      if (!decl.type) this.checkPropertyVariance(symbol);
      this.validatePropertyStorage(entry);
      if (!entry.cls && !symbol.isConst) {
        symbol.get = initializeFileBefore(entry.file, symbol.get);
        symbol.set = initializeFileBefore(entry.file, symbol.set);
      }
      entry.state = 'done';
    });
  }

  private withAccessorOptIns<T>(entry: PropertyEntry, kind: 'get' | 'set', compile: () => T): T {
    const annotations = this.accessorAnnotations(entry.decl, kind);
    return this.withOptIns(this.optInsOf(entry.scope, annotations), compile);
  }

  private preparePropertyInitializer(entry: PropertyEntry, initializer: Expression): void {
    const { symbol } = entry;
    const context = this.initializerContext(entry);
    const scope = this.initializerScope(entry, context);
    const compiled = this.compileInitializerBeforeLayout(entry, context, () =>
      this.compileExpression(scope, context, initializer, symbol.type)
    );
    entry.initializer = compiled;
    if (!symbol.type) {
      const type = this.approximatedDeclarationType(resolved(compiled.type), symbol);
      symbol.type = compiled.integerLiteral ? this.primitiveType(this.primitiveOf(type) ?? 'Int') : type;
    }
    if (symbol.isConst && !entry.file.isLibrary) {
      const dependencies = new Set<PropertySymbol>();
      if (!this.isConstantExpression(scope, initializer, compiled, dependencies))
        this.error(initializer.row, 'const val の初期値には、定数を書いてください。');
      entry.constantDependencies = dependencies;
    }
  }

  private initializerContexts = new Map<ClassEntry | FileContext, FunctionContext>();
  private activeFileInitializers = new Map<FunctionContext, PropertyEntry>();

  private compileInitializerBeforeLayout(
    entry: PropertyEntry,
    context: FunctionContext,
    compile: () => Compiled
  ): Compiled {
    if (!entry.cls) return this.inPropertyInitializer(entry, context, compile);
    const saved = this.uninitializedProperties;
    const reads: NonNullable<PropertyEntry['initializerFlow']>['reads'] = [];
    const writes: NonNullable<PropertyEntry['initializerFlow']>['writes'] = [];
    this.uninitializedProperties = {
      context,
      properties: new Set(),
      deferred: {
        read: (access, assigned) => reads.push({ ...access, assigned }),
        write: (access) => writes.push(access),
      },
    };
    try {
      const compiled = compile();
      entry.initializerFlow = { reads, writes, flow: this.flow.copy() };
      return compiled;
    } finally {
      this.uninitializedProperties = saved;
    }
  }

  protected inPropertyInitializer<T>(entry: PropertyEntry, context: FunctionContext, compile: () => T): T {
    if (entry.cls) return compile();
    const enclosing = this.activeFileInitializers.get(context);
    this.activeFileInitializers.set(context, entry);
    try {
      return compile();
    } finally {
      if (enclosing) this.activeFileInitializers.set(context, enclosing);
      else this.activeFileInitializers.delete(context);
    }
  }

  protected checkGlobalInitialized(context: FunctionContext, property: PropertySymbol, row: number): void {
    const initializer = this.activeFileInitializers.get(context.directExecutionContext());
    const entry = this.entryOfProperty.get(this.implementationMemberOf(property));
    if (!initializer || !entry || initializer.file !== entry.file) return;
    const { decl } = entry;
    if (entry.symbol.isConst && (entry.cls || !initializer.symbol.isConst)) return;
    if (!decl.delegate && !decl.initializer) return;
    if (initializer.declarationIndex <= entry.declarationIndex)
      this.error(row, `プロパティ ${property.name} には、まだ値が入っていません。`);
  }

  /** The context of a class's initializer, or of the file's for top-level properties. */
  protected initializerContext(entry: { cls: ClassEntry | undefined; file: FileContext }): FunctionContext {
    const key = entry.cls ?? entry.file;
    let context = this.initializerContexts.get(key);
    if (!context) {
      const name = entry.cls ? entry.cls.symbol.name : '<init>';
      context = new FunctionContext(
        this.captureParentOf(entry.cls?.symbol),
        false,
        name,
        entry.file.isLibrary,
        undefined
      );
      context.forbidsReturn = true;
      context.info.showsThis = entry.cls !== undefined && !entry.cls.symbol.isObject && !entry.file.isLibrary;
      this.initializerContexts.set(key, context);
    }
    return context;
  }

  private initializerScopes = new Map<FunctionContext, Scope>();
  private constructorHeaderScopes = new WeakMap<Scope, Scope>();

  protected initializerScope(
    entry: { cls: ClassEntry | undefined; scope: Scope; file: FileContext },
    context: FunctionContext
  ): Scope {
    let scope = this.initializerScopes.get(context);
    if (scope) return scope;
    scope = new Scope(
      entry.cls ? this.withOuterReceivers(entry.cls.scope, entry.cls.symbol, context) : entry.scope,
      context
    );
    if (entry.cls) {
      scope.receiver = new ReceiverSymbol(
        this.thisTypeOf(entry.cls.symbol),
        context,
        entry.cls.symbol,
        entry.cls.symbol.name
      );
      const ctor = entry.cls.constructorSymbol;
      // The header's names do not reach the instance it builds, as in Kotlin, but an inner class's do reach the
      // instances of the classes around it.
      const headerScope = new Scope(this.withOuterReceivers(entry.cls.scope, entry.cls.symbol, context), context);
      for (const [index, param] of (ctor?.params ?? []).entries()) {
        const declaration = entry.cls.decl.primaryConstructor?.params[index];
        const variable = this.newParameter(
          headerScope,
          context,
          param.name,
          this.parameterValueType(param),
          declaration?.row ?? entry.cls.decl.row
        );
        if (!declaration?.binding) scope.variables.set(param.name, variable);
        this.flow.assigned.add(variable);
        this.initializerVariables.add(variable);
      }
      this.constructorHeaderScopes.set(scope, headerScope);
    }
    this.initializerScopes.set(context, scope);
    return scope;
  }

  /** The constructor parameters that class initializers see, which every initializer has assigned. */
  protected readonly initializerVariables = new Set<VariableSymbol>();

  private validatePropertyStorage(entry: PropertyEntry): void {
    const { decl, symbol } = entry;
    const hasBackingField = this.hasBackingField(decl, symbol);
    this.validatePropertyAnnotationSite(entry, hasBackingField);
    if (entry.cls?.symbol.isValue && !entry.file.isLibrary && hasBackingField)
      this.error(decl.row, 'value class には、値を保持するプロパティを追加できません。');
    if (!hasBackingField) {
      if (decl.initializer && !decl.modifiers.keywords.has('external'))
        this.error(decl.row, `バッキングフィールドを持たないプロパティ ${decl.name} には初期値を書けません。`);
      return;
    }
    if (entry.cls) return;
    if (!decl.initializer && !symbol.isLateinit)
      this.error(decl.row, `プロパティ ${decl.name} には初期値を書いてください。`);
    this.bindGlobal(entry);
  }

  private validatePropertyAnnotationSite(entry: PropertyEntry, hasBackingField: boolean): void {
    const { decl, scope } = entry;
    if (entry.file.isLibrary || decl.modifiers.annotations.length === 0) return;
    const site = propertyAnnotationSite(decl, hasBackingField);
    site.synchronizedRestriction = synchronizedRestriction(decl.modifiers, entry.cls?.symbol.isInterface);
    this.validateAnnotations(scope.parent ?? scope, decl.modifiers, site, entry.annotationKeys);
  }

  private bindGlobal(entry: PropertyEntry): void {
    const { symbol } = entry;
    const slot = this.globalDefaults.length;
    this.globalDefaults.push(this.defaultValueOf(symbol.type));
    symbol.slot = slot;
    if (symbol.isConst) symbol.constantSlot = slot;
    const { name } = symbol;
    symbol.get ??= symbol.isLateinit
      ? (frame) => uninitializedCheck(frame, frame.runtime.globals[slot], name)
      : (frame) =>
          symbol.isConst ? (symbol.constantInitializer ?? frame.runtime.globals[slot]) : frame.runtime.globals[slot];
    symbol.set ??= (frame, _receiver, value) => {
      frame.runtime.globals[slot] = value;
    };
  }

  /** A `return` written directly in an expression body needs a declared result type, as kotlinc requires. */
  protected rejectDirectReturn(context: FunctionContext, row: number): void {
    if (context.hasDirectReturn) this.error(row, '= の後の式で return を使うときは、戻り値の型を書いてください。');
  }

  private accessorContext(entry: PropertyEntry, kind: 'get' | 'set'): { context: FunctionContext; scope: Scope } {
    const context = new FunctionContext(
      this.captureParentOf(entry.cls?.symbol),
      false,
      `${kind}-${entry.symbol.name}`,
      entry.file.isLibrary,
      undefined
    );
    Object.defineProperty(context, 'returnTarget', { value: context });
    context.info.showsThis = entry.cls !== undefined && !entry.cls.symbol.isObject && !entry.file.isLibrary;
    const scope = new Scope(this.withOuterReceivers(entry.scope, entry.cls?.symbol, context), context);
    this.addReceivers(scope, context, entry.cls, entry.symbol.extensionReceiver);
    if (this.canHaveBackingField(entry.decl, entry.symbol)) {
      const field = new VariableSymbol(
        'field',
        entry.symbol.type ?? anyType(true),
        entry.symbol.isVar,
        0,
        -1,
        entry.decl.row
      );
      field.owner = context;
      field.backingField = { property: entry.symbol, receiver: scope.receiver };
      scope.variables.set('field', field);
      this.flow.assigned.add(field);
    }
    return { context, scope };
  }

  private compileGetter(entry: PropertyEntry): void {
    const { symbol, decl } = entry;
    const body = decl.getter?.body;
    if (!body) return;
    const { context, scope } = this.accessorContext(entry, 'get');
    context.returnType = symbol.type;
    if (symbol.type) context.returnRepr = propertyRepr(symbol);
    let run: Eval;
    if (body.kind === 'expression') {
      run = this.compileGetterExpression(scope, context, symbol, body.expression);
    } else {
      if (!symbol.type) this.error(decl.row, `プロパティ ${decl.name} の型を書いてください。`);
      const compiled = this.compileStatementsValue(scope, context, body.block.statements, undefined, true, false);
      if (!this.flow.isDead && !isNonNullClass(symbol.type, this.core.unit))
        this.error(body.block.endRow, `get の最後に return を書いてください。`);
      const evaluate = compiled.eval;
      run = (frame) => {
        evaluate(frame);
        return UNIT;
      };
    }
    const { info } = context;
    const none: unknown[] = [];
    const local = this.localCapture(entry.cls?.symbol, context);
    symbol.get = local
      ? (frame, receiver, callRow) => {
          const { captured, enclosing } = local(frame, receiver);
          return frame.runtime.call(info, frame, captured, receiver, [], callRow, run, enclosing);
        }
      : (frame, receiver, callRow) => frame.runtime.call(info, frame, none, receiver, [], callRow, run);
  }

  private compileGetterExpression(
    scope: Scope,
    context: FunctionContext,
    symbol: PropertySymbol,
    expression: Expression
  ): Eval {
    const compiled = this.compileExpression(scope, context, expression, symbol.type);
    if (!symbol.type) {
      this.rejectDirectReturn(context, expression.row);
      symbol.type = this.approximatedDeclarationType(this.inferredResultType(compiled), symbol);
      for (const settle of context.inferredReturns) settle(propertyRepr(symbol));
    }
    return convertRepr(
      this.expectType(compiled, symbol.type, expression.row),
      reprOf(this.core, symbol.type),
      propertyRepr(symbol)
    );
  }

  private compileSetter(entry: PropertyEntry): void {
    const { symbol, decl } = entry;
    const setter = decl.setter;
    if (!setter?.body) return;
    const { context, scope } = this.accessorContext(entry, 'set');
    const type = symbol.type as KType;
    if (setter.type && !isSameType(type, this.resolveType(scope, setter.type)))
      this.error(setter.row, `set の引数の型は、プロパティ ${symbol.name} の型と同じでなければなりません。`);
    context.returnType = this.core.unit.type;
    const value = this.newParameter(scope, context, setter.parameterName ?? 'value', type, setter.row);
    this.flow.assigned.add(value);
    const body = setter.body;
    const evaluate =
      body.kind === 'expression'
        ? this.expectType(
            this.compileExpression(scope, context, body.expression, this.unitType),
            this.unitType,
            body.expression.row
          )
        : this.compileStatementsValue(scope, context, body.block.statements, undefined, true, false).eval;
    const { info } = context;
    const none: unknown[] = [];
    const local = this.localCapture(entry.cls?.symbol, context);
    symbol.set = (frame, receiver, newValue, callRow) => {
      const { captured, enclosing } = local?.(frame, receiver) ?? { captured: none, enclosing: undefined };
      frame.runtime.call(
        info,
        frame,
        captured,
        receiver,
        [newValue],
        callRow,
        (inner) => {
          evaluate(inner);
          return UNIT;
        },
        enclosing
      );
    };
  }

  /** A property delegated with `by`, whose delegate's `getValue` and `setValue` read and write it. */
  // code-gauge-allow functionNcss -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private compileMemberDelegate(entry: PropertyEntry): void {
    const { symbol, decl } = entry;
    const context = this.initializerContext(entry);
    const scope = this.initializerScope(entry, context);
    const { row } = decl;
    const instance: ArgumentSyntax = { row, name: undefined, value: { kind: 'this', row, label: undefined } };
    const noInstance: ArgumentSyntax = { row, name: undefined, value: { kind: 'null', row } };
    const property = this.propertyReference(scope, decl.name, row);
    const delegate = this.compileInitializerBeforeLayout(entry, context, () => {
      const source = this.compileDelegateExpression(
        scope,
        context,
        decl.delegate as Expression,
        symbol.type,
        decl.isVar
      );
      return this.providedDelegate(scope, context, source, [entry.cls ? instance : noInstance, property], row);
    });
    entry.initializer = delegate;
    const holderScope = new Scope(scope, context);
    if (symbol.extensionReceiver)
      holderScope.receiver = new ReceiverSymbol(symbol.extensionReceiver, context, undefined);
    const holder = new VariableSymbol('\0delegate', delegate.type, false, 0, -1, decl.row);
    holder.owner = context;
    const held = new Handoff<{ delegate: Value; value: Value }>();
    holder.delegateRead = () => held.get().delegate;
    holderScope.variables.set(holder.name, holder);
    this.flow.assigned.add(holder);
    const holderCompiled = this.compileName(holderScope, context, holder.name, decl.row);
    const thisArgument = entry.cls || symbol.extensionReceiver ? instance : noInstance;
    const getter = this.compileDelegateCall(
      holderScope,
      context,
      holderCompiled,
      'getValue',
      [thisArgument, property],
      decl.row,
      symbol.type
    );
    if (!symbol.type) symbol.type = this.approximatedDeclarationType(resolved(getter.type), symbol);
    else if (!isSubtype(getter.type, symbol.type)) this.error(decl.row, typeMismatchMessage(symbol.type, getter.type));
    const getEval = this.convertTo(getter, symbol.type, row);
    // A top-level property's delegate lives in the globals, which the file's initializers fill when the run starts.
    const globalSlot = entry.cls ? undefined : this.globalDefaults.length;
    if (globalSlot !== undefined) {
      entry.delegateGlobal = globalSlot;
      this.globalDefaults.push(undefined);
    }
    let setEval: Eval | undefined;
    if (decl.isVar) {
      const valueVariable = new VariableSymbol('\0value', symbol.type, false, 0, -1, decl.row);
      valueVariable.owner = context;
      valueVariable.delegateRead = () => held.get().value;
      holderScope.variables.set(valueVariable.name, valueVariable);
      this.flow.assigned.add(valueVariable);
      setEval = this.compileDelegateCall(
        holderScope,
        context,
        holderCompiled,
        'setValue',
        [
          thisArgument,
          property,
          { row: decl.row, name: undefined, value: { kind: 'name', row: decl.row, name: '\0value' } },
        ],
        decl.row
      ).eval;
    }
    const readDelegate = (frame: Frame, receiver: Value): Value =>
      globalSlot === undefined
        ? (receiver as KObject).fields[entry.delegateSlot as number]
        : frame.runtime.globals[globalSlot];
    const { info } = context;
    const none: unknown[] = [];
    const local = this.localCapture(entry.cls?.symbol, context);
    const runHeld = (frame: Frame, receiver: Value, run: Eval, value?: Value): Value => {
      const { captured, enclosing } = local?.(frame, receiver) ?? { captured: none, enclosing: undefined };
      return frame.runtime.call(
        info,
        frame,
        captured,
        receiver,
        [],
        undefined,
        (inner) => held.run(inner, { delegate: readDelegate(frame, receiver), value }, () => run(inner)),
        enclosing
      );
    };
    symbol.get = (frame, receiver) => runHeld(frame, receiver, getEval);
    const setter = setEval;
    if (setter) {
      symbol.set = (frame, receiver, value) => {
        runHeld(frame, receiver, setter, value);
      };
    }
  }

  // Classes' initializers.

  private compileClassInitializer(entry: ClassEntry): void {
    this.withOptIns(this.classOptIns(entry.symbol), () => this.compileClassInitializerOpted(entry));
  }

  // code-gauge-allow functionNcss -- the parts of the construct this function compiles follow one another, and splitting them would only rename them.
  // code-gauge-allow functionCognitiveComplexity -- each branch is one case of the Kotlin rule this function implements, and they read best side by side.
  private compileClassInitializerOpted(entry: ClassEntry): void {
    const { symbol } = entry;
    if (symbol.isInterface || symbol.isNative) return;
    const owner = { cls: entry, scope: entry.scope, file: entry.file };
    const context = this.initializerContext(owner);
    const scope = this.initializerScope(owner, context);
    this.startFlow();
    const headerScope = this.constructorHeaderScopes.get(scope) ?? scope;
    // Without a primary constructor, each `constructor(...)` calls the superclass's own constructor.
    const delegatesToSecondaries = !entry.decl.primaryConstructor && entry.secondaryConstructors.length > 0;
    const { defaults, superCall, fieldSteps } = this.withOptIns(entry.constructorSymbol?.optIns ?? [], () =>
      this.compileConstructorHeader(entry, scope, headerScope, context, delegatesToSecondaries)
    );
    const steps = [...fieldSteps, ...this.compileMemberSteps(entry, scope, context)];
    const initializedFlow = this.flow.copy();
    if (!delegatesToSecondaries) this.checkValsInitialized(entry);
    if (symbol.kind === 'enum') this.compileEnumArguments(entry);
    const { info } = context;
    info.isAtomic = entry.constructorSymbol?.isAtomic ?? false;
    const run = (frame: Frame): Value => {
      for (const [index, evaluate] of defaults.entries()) {
        if (evaluate && frame.locals[index] === MISSING) frame.locals[index] = evaluate(frame);
      }
      superCall?.(frame);
      for (const step of steps) step(frame);
      return UNIT;
    };
    const none: unknown[] = [];
    const local = this.localCapture(symbol, context);
    const initialize = (caller: Frame, instance: Value, args: Value[], callRow: number | undefined): void => {
      const { captured, enclosing } = local?.(caller, instance) ?? { captured: none, enclosing: undefined };
      caller.runtime.call(info, caller, captured, instance, args, callRow, run, enclosing);
    };
    const initializeForSecondary = (caller: Frame, instance: Value): void => {
      const captured = local?.(caller, instance).captured ?? none;
      // Pass the constructor frame as enclosing so traces show its parameters; caller.enclosing already reaches any local-class frame.
      caller.runtime.call(info, caller, captured, instance, [], undefined, run, caller);
    };
    symbol.initialize = (frame, instance) => initialize(frame, instance, [], undefined);
    if (symbol.isObject) this.objectInitializers.set(symbol, initialize);
    else if (entry.constructorSymbol && !delegatesToSecondaries)
      this.bindConstructor(symbol, entry.constructorSymbol, initialize);
    this.compileSecondaryConstructors(
      entry,
      delegatesToSecondaries ? { initialize: initializeForSecondary, flow: initializedFlow } : undefined
    );
  }

  /**
   * Compiles each `constructor(...)`: its parameters' defaults, the constructor it delegates to, and its body. Without
   * a primary constructor, a delegation to the superclass then runs the class's property initializers and `init`
   * blocks, as `classSteps` does, before the body: in their own frame, whose slots their code was given and whose
   * `enclosing` is the constructor's frame so traces show its parameters.
   */
  // code-gauge-allow functionCognitiveComplexity -- Constructor delegation and body evaluation share frame setup and initialization state.
  // code-gauge-allow functionNcss -- Constructor delegation and body evaluation share frame setup and initialization state.
  private compileSecondaryConstructors(
    entry: ClassEntry,
    classSteps: { initialize: (frame: Frame, instance: Value) => void; flow: Flow } | undefined
  ): void {
    const targets = new Map<FunctionSymbol, FunctionSymbol>();
    for (const { decl, symbol: ctor } of entry.secondaryConstructors) {
      this.file = entry.file;
      const context = new FunctionContext(
        this.captureParentOf(entry.symbol),
        false,
        entry.symbol.name,
        entry.file.isLibrary,
        undefined
      );
      Object.defineProperty(context, 'returnTarget', { value: context });
      context.returnType = this.core.unit.type;
      context.returnRepr = 'ref';
      context.info.isAtomic = ctor.isAtomic;
      context.info.showsThis = !entry.file.isLibrary;
      this.secondaryConstructorContexts.set(context, entry);
      const base = this.withOuterReceivers(entry.scope, entry.symbol, context);
      const headerScope = new Scope(base, context);
      this.startOwnFlow();
      const variables = ctor.params.map((param, index) => {
        const variable = this.newParameter(
          headerScope,
          context,
          param.name,
          this.parameterValueType(param),
          decl.params[index].row
        );
        this.flow.assigned.add(variable);
        return variable;
      });
      const thisType = this.thisTypeOf(entry.symbol);
      this.headerInstance = thisType;
      let delegate: ((frame: Frame, instance: Value) => void) | undefined;
      let defaults: (Eval | undefined)[];
      try {
        defaults = this.withOptIns(ctor.optIns, () =>
          this.compileParameterDefaults(decl.params, ctor.params, variables, headerScope, context)
        );
        delegate = this.withOptIns(ctor.optIns, () =>
          this.compileConstructorDelegation(entry, ctor, decl, headerScope, context, targets)
        );
      } finally {
        this.headerInstance = undefined;
      }
      if (classSteps && decl.delegation?.kind !== 'this') {
        for (const assigned of classSteps.flow.assigned) this.flow.assigned.add(assigned);
        for (const assigned of classSteps.flow.maybeAssigned) this.flow.maybeAssigned.add(assigned);
      }
      // The constructor `this(...)` calls has initialized every property, which the body may not assign again.
      if (decl.delegation?.kind === 'this')
        for (const property of entry.symbol.ownFields) {
          this.flow.assigned.add(property);
          this.flow.maybeAssigned.add(property);
        }
      const bodyScope = new Scope(headerScope, context);
      bodyScope.receiver = new ReceiverSymbol(thisType, context, entry.symbol, entry.symbol.name);
      const initializeClass = decl.delegation?.kind === 'this' ? undefined : classSteps?.initialize;
      const body = this.withOptIns(ctor.optIns, () =>
        this.compileSecondaryBody(entry, bodyScope, context, decl.body?.statements ?? [], initializeClass !== undefined)
      );
      const fillsDefaults = defaults.some((evaluate) => evaluate !== undefined);
      const run = (frame: Frame): Value => {
        if (fillsDefaults)
          for (const [index, evaluate] of defaults.entries()) {
            if (evaluate && frame.locals[index] === MISSING) frame.locals[index] = evaluate(frame);
          }
        delegate?.(frame, frame.thisValue);
        initializeClass?.(frame, frame.thisValue);
        body(frame);
        return UNIT;
      };
      const none: unknown[] = [];
      const local = this.localCapture(entry.symbol, context);
      this.bindConstructor(entry.symbol, ctor, (caller, instance, args, callRow) => {
        const { captured, enclosing } = local?.(caller, instance) ?? { captured: none, enclosing: undefined };
        caller.runtime.call(context.info, caller, captured, instance, args, callRow, run, enclosing);
      });
    }
    this.rejectDelegationCycles(targets);
  }

  private compileSecondaryBody(
    entry: ClassEntry,
    scope: Scope,
    context: FunctionContext,
    statements: Statement[],
    initializes: boolean
  ): Eval {
    const saved = this.uninitializedProperties;
    const returns: Flow[] | undefined = initializes ? [] : undefined;
    if (returns) {
      context.constructorReturns = returns;
      this.uninitializedProperties = { context, properties: new Set() };
    }
    try {
      const body = this.compileStatementsValue(scope, context, statements, undefined, true, false).eval;
      if (returns) this.checkValsInitialized(entry, Flow.merge([this.flow, ...returns]).assigned);
      return body;
    } finally {
      this.uninitializedProperties = saved;
      context.constructorReturns = undefined;
    }
  }

  /** The constructor a `constructor(...)` delegates to: another of its class's with `this(...)`, or the superclass's. */
  private compileConstructorDelegation(
    entry: ClassEntry,
    ctor: FunctionSymbol,
    decl: SecondaryConstructorDecl,
    scope: Scope,
    context: FunctionContext,
    targets: Map<FunctionSymbol, FunctionSymbol>
  ): ((frame: Frame, instance: Value) => void) | undefined {
    const { symbol } = entry;
    const delegation = decl.delegation;
    const args = delegation?.args ?? [];
    const row = delegation?.row ?? decl.row;
    const callRow = this.recordsSteps && !entry.file.isLibrary && delegation ? row : undefined;
    if (delegation?.kind === 'this') {
      const substitution = substitutionOf(symbol.selfType);
      const candidates: Candidate[] = symbol.constructors.map((target) => ({
        symbol: target,
        kind: 'constructor',
        substitution,
        receiverType: undefined,
      }));
      const call = this.resolveCall(
        scope,
        context,
        [candidates],
        args,
        false,
        [],
        undefined,
        undefined,
        row,
        symbol.name
      );
      targets.set(ctor, call.symbol);
      return this.superInitializer(call, callRow);
    }
    if (symbol.kind === 'enum') return this.enumSuperInitializer();
    const superclass = symbol.superclass;
    if (!superclass || superclass.cls === this.core.any) {
      if (args.length > 0) this.error(row, 'Any のコンストラクタには引数を渡せません。');
      return undefined;
    }
    const levels = this.superclassConstructorLevels(scope, superclass);
    if (levels.length === 0) this.error(row, `${superclass.cls.name} のコンストラクタを呼べません。`);
    const call = this.resolveCall(
      scope,
      context,
      levels,
      args,
      false,
      [],
      undefined,
      undefined,
      row,
      superclass.cls.name
    );
    return this.superInitializer(call, callRow);
  }

  private superclassConstructorLevels(scope: Scope, superclass: ClassType): Candidate[][] {
    const { cls, commonContract } = superclass;
    const constructors = commonContract?.constructors ?? cls.constructors;
    const substitution = substitutionOf(superclass);
    const candidates = constructors.map<Candidate>((symbol) => ({
      symbol,
      kind: 'constructor',
      substitution,
      receiverType: undefined,
      commonContract,
    }));
    const { visible, inaccessible } = this.partitionCandidates(candidates, ({ symbol }) =>
      this.isVisible(scope, symbol, undefined)
    );
    return [visible, inaccessible].filter((level) => level.length > 0);
  }

  /** Kotlin's Enum constructor run with the name and ordinal createEnumEntries gave the constant. */
  private enumSuperInitializer(): (frame: Frame, instance: Value) => void {
    const enumCtor = this.core.enum.constructors[0];
    return (frame, instance) => {
      const native = (instance as KObject).native as { name: string; ordinal: number };
      (enumCtor.initialize as NonNullable<FunctionSymbol['initialize']>)(
        frame,
        instance,
        [native.name, native.ordinal],
        undefined
      );
    };
  }

  private rejectDelegationCycles(targets: Map<FunctionSymbol, FunctionSymbol>): void {
    for (const start of targets.keys()) {
      const seen = new Set<FunctionSymbol>();
      for (let current: FunctionSymbol | undefined = start; current; current = targets.get(current)) {
        if (seen.has(current)) this.error(start.row, 'コンストラクタの委譲が循環しています。');
        seen.add(current);
      }
    }
  }

  /** The contexts of `constructor(...)` bodies, by their classes, where a `val` without an initializer may get its value. */
  private readonly secondaryConstructorContexts = new Map<FunctionContext, ClassEntry>();

  private compileConstructorHeader(
    entry: ClassEntry,
    scope: Scope,
    headerScope: Scope,
    context: FunctionContext,
    delegatesToSecondaries: boolean
  ): {
    defaults: (Eval | undefined)[];
    superCall: ((frame: Frame) => void) | undefined;
    fieldSteps: ((frame: Frame) => void)[];
  } {
    this.headerInstance = scope.receiver?.type;
    try {
      return {
        defaults: this.compileConstructorDefaults(entry, headerScope, context),
        superCall: delegatesToSecondaries ? undefined : this.compileSuperConstructorCall(entry, headerScope, context),
        fieldSteps: this.compileFieldSteps(entry, headerScope, context),
      };
    } finally {
      this.headerInstance = undefined;
    }
  }

  private compileConstructorDefaults(entry: ClassEntry, scope: Scope, context: FunctionContext): (Eval | undefined)[] {
    const params = entry.constructorSymbol?.params ?? [];
    const variables = params.map(({ name }) => scope.variables.get(name) as VariableSymbol);
    const saved = context.isAnnotationValue;
    context.isAnnotationValue = entry.symbol.isAnnotation;
    try {
      return this.compileParameterDefaults(
        entry.decl.primaryConstructor?.params ?? [],
        params,
        variables,
        scope,
        context
      );
    } finally {
      context.isAnnotationValue = saved;
    }
  }

  /**
   * A default can read the earlier parameters. A caller may pass the argument instead, so what a default's evaluation
   * shows, such as a smart cast or a `Nothing` result, holds only merged with the path that skips it. The body starts
   * with every parameter assigned.
   */
  protected compileParameterDefaults(
    declarations: ParameterDecl[],
    params: ParameterSymbol[],
    variables: VariableSymbol[],
    scope: Scope,
    context: FunctionContext
  ): (Eval | undefined)[] {
    for (const variable of variables) this.flow.assigned.delete(variable);
    return params.map((param, index) => {
      const value = declarations[index]?.defaultValue;
      const skipped = this.flow.copy();
      const expected = this.parameterValueType(param);
      if (value && context.isAnnotationValue && !this.file.isLibrary)
        this.checkAnnotationValue(scope, value, expected, value.row);
      const evaluate =
        value && this.expectType(this.compileExpression(scope, context, value, expected), expected, value.row);
      this.flow = Flow.merge([skipped, this.flow]);
      if (evaluate) param.defaultValue = evaluate;
      this.flow.assigned.add(variables[index]);
      return evaluate;
    });
  }

  protected abstract checkAnnotationValue(scope: Scope, value: Expression, type: KType, row: number): void;

  /** Stores the delegates of `by` and the properties of the primary constructor's parameters into their fields. */
  private compileFieldSteps(entry: ClassEntry, scope: Scope, context: FunctionContext): ((frame: Frame) => void)[] {
    const steps: ((frame: Frame) => void)[] = [];
    for (const field of entry.delegateFields) {
      const compiled = this.compileExpression(scope, context, field.spec.delegate, field.expressionType);
      const evaluate = this.expectType(compiled, field.type, field.spec.row);
      const { slot } = field;
      steps.push((frame) => {
        (frame.thisValue as KObject).fields[slot] = evaluate(frame);
      });
    }
    // Each property the primary constructor declares is set in a step of its own, as Java's `this.x = x;` is.
    for (const { param, symbol: property, index } of entry.parameterProperties) {
      const slot = property.slot as number;
      const store = (frame: Frame): void => {
        (frame.thisValue as KObject).fields[slot] = frame.locals[index] as Value;
      };
      steps.push(this.withStep(param.row, store, false));
    }
    return steps;
  }

  /**
   * The property initializers and `init` blocks in the order they are written, where kotlinc rejects reading a property
   * by its name or through `this` before its initializer has run.
   */
  private compileMemberSteps(entry: ClassEntry, scope: Scope, context: FunctionContext): ((frame: Frame) => void)[] {
    const { symbol, decl } = entry;
    const uninitialized = new Set(
      decl.members.flatMap((member) =>
        member.kind === 'property' && (member.initializer || member.delegate)
          ? [this.findOwnProperty(symbol, member.name)]
          : []
      )
    );
    const saved = this.uninitializedProperties;
    this.uninitializedProperties = { context, properties: uninitialized };
    const steps: ((frame: Frame) => void)[] = [];
    for (const member of decl.members) {
      if (member.kind === 'property') {
        const property = this.findOwnProperty(symbol, member.name);
        const step = this.compilePropertyStep(entry, member, property, scope, context);
        uninitialized.delete(property);
        if (step) steps.push(step);
      } else if (member.kind === 'init') {
        const evaluate = this.compileBlockValue(scope, context, member.block, undefined, true).eval;
        steps.push((frame) => {
          evaluate(frame);
        });
      }
    }
    this.uninitializedProperties = saved;
    return steps;
  }

  /** The step that stores a property's initializer or delegate into its field, if it has one. */
  private compilePropertyStep(
    entry: ClassEntry,
    member: PropertyDecl,
    property: PropertySymbol,
    scope: Scope,
    context: FunctionContext
  ): ((frame: Frame) => void) | undefined {
    const propertyEntry = this.entryOfProperty.get(property) as PropertyEntry;
    this.applyInitializerFlow(propertyEntry, context);
    if (member.delegate) {
      const delegate = propertyEntry.initializer as Compiled;
      const slot = propertyEntry.delegateSlot as number;
      const evaluate = delegate.eval;
      const store = (frame: Frame): void => {
        (frame.thisValue as KObject).fields[slot] = evaluate(frame);
      };
      return this.withStep(member.row, store, delegate.isCreation === true);
    }
    const { initializer } = member;
    if (!initializer || property.slot === undefined) return undefined;
    const compiled =
      propertyEntry.initializer ??
      this.withOptIns(property.optIns, () => this.compileExpression(scope, context, initializer, property.type));
    const type = property.type as KType;
    const evaluate = convertRepr(
      this.expectType(compiled, type, initializer.row),
      reprOf(this.core, type),
      propertyRepr(property)
    );
    const slot = property.slot;
    const store = (frame: Frame): void => {
      (frame.thisValue as KObject).fields[slot] = evaluate(frame);
    };
    if (compiled.constant !== undefined) property.constantInitializer = compiled.constant;
    const isQuiet = entry.symbol.isObject && (property.isConst || compiled.constant !== undefined);
    return isQuiet ? store : this.withStep(member.row, store, compiled.isCreation === true);
  }

  // code-gauge-allow functionCognitiveComplexity -- One pass reconciles assignment and narrowing from initializer flow.
  private applyInitializerFlow(entry: PropertyEntry, context: FunctionContext): void {
    const effects = entry.initializerFlow;
    if (!effects) return;
    const pending = this.uninitializedProperties?.properties;
    for (const { property, row, assigned } of effects.reads) {
      if (property.isConst && !entry.symbol.isConst) continue;
      if (
        pending?.has(property) ||
        (!assigned && this.mayInitializeVal(context, property) && !this.flow.assigned.has(property))
      )
        this.error(row, `プロパティ ${property.name} には、まだ値が入っていません。`);
    }
    for (const { property, row } of effects.writes) {
      if (this.flow.maybeAssigned.has(property))
        this.error(row, `val で宣言した ${property.name} には、再び代入できません。`);
    }
    for (const property of effects.flow.assigned)
      if (!(property instanceof VariableSymbol)) this.flow.assigned.add(property);
    for (const property of effects.flow.maybeAssigned)
      if (!(property instanceof VariableSymbol)) this.flow.maybeAssigned.add(property);
    if (effects.flow.isDead) this.flow.isDead = true;
  }

  /** Makes a class's constructor create an instance and run the initializer on it, after its companion's. */
  private bindConstructor(
    symbol: ClassSymbol,
    ctor: FunctionSymbol,
    initialize: (caller: Frame, instance: Value, args: Value[], callRow: number | undefined) => void
  ): void {
    ctor.initialize = initialize;
    const fieldCount = (): number => symbol.fieldCount;
    const isAbstract = symbol.isAbstract;
    ctor.invoke = (caller, receiver, args, callRow) => {
      if (isAbstract) return caller.runtime.throwError(caller, 'java.lang.InstantiationError', symbol.qualifiedName);
      this.ensureClassInitialized(caller, symbol);
      const instance = new KObject(symbol, fieldCount());
      // An inner class's constructor takes the instance of the class around it as its receiver.
      if (symbol.isInner) instance.fields[symbol.outerSlot as number] = receiver;
      caller.runtime.allocate(caller, instance.fields.length + 1);
      initialize(caller, instance, args, callRow);
      return instance;
    };
  }

  protected readonly objectInitializers = new Map<
    ClassSymbol,
    (caller: Frame, instance: Value, args: Value[], callRow: number | undefined) => void
  >();

  /** Rejects a `val` property that neither an initializer nor an `init` block gives a value. */
  private checkValsInitialized(entry: ClassEntry, assigned = this.flow.assigned): void {
    for (const member of entry.decl.members) {
      // A property with accessors needs a value only when they use its backing field, which then has a slot.
      if (member.kind !== 'property' || member.initializer || member.delegate) continue;
      const property = this.findOwnProperty(entry.symbol, member.name);
      if (property.isAbstract || property.isLateinit || property.slot === undefined) continue;
      if (!assigned.has(property)) {
        this.error(member.row, `プロパティ ${member.name} には初期値を書くか、init で値を入れてください。`);
      }
    }
  }

  protected mayInitializeVal(context: FunctionContext, symbol: PropertySymbol): boolean {
    if (!symbol.owner) return false;
    const entry = this.entryOfProperty.get(symbol);
    // A lateinit property is read whenever the code says, which throws at run time when nothing assigned it yet.
    if (!entry || entry.decl.initializer || entry.decl.delegate || symbol.isLateinit) return false;
    if (symbol.slot === undefined && !this.hasBackingField(entry.decl, symbol)) return false;
    const owner = this.entryOfClass.get(symbol.owner) as ClassEntry;
    if (this.secondaryConstructorContexts.get(context) === owner && !owner.decl.primaryConstructor) return true;
    return this.initializerContexts.get(owner) === context;
  }

  private compileSuperConstructorCall(
    entry: ClassEntry,
    scope: Scope,
    context: FunctionContext
  ): ((frame: Frame) => void) | undefined {
    const { symbol, decl } = entry;
    // createEnumEntries runs the enum's constructor, with the entry's arguments, before an entry's body initializes.
    if (symbol.kind === 'enumEntry') return undefined;
    if (symbol.kind === 'enum') {
      const initializeEnum = this.enumSuperInitializer();
      return (frame) => initializeEnum(frame, frame.thisValue);
    }
    const superclass = symbol.superclass;
    if (!superclass || superclass.cls === this.core.any) return undefined;
    if (superclass.cls.isNative && superclass.cls.constructors.length === 0) return undefined;
    const spec = decl.supers.find(
      (candidate) =>
        candidate.kind === 'constructorCall' &&
        this.resolveType(entry.scope, candidate.type).kind === 'class' &&
        (this.resolveType(entry.scope, candidate.type) as ClassType).cls === superclass.cls
    );
    const args = spec?.kind === 'constructorCall' ? spec.args : [];
    const levels = this.superclassConstructorLevels(scope, superclass);
    if (levels.length === 0) this.error(decl.row, `${superclass.cls.name} のコンストラクタを呼べません。`);
    const call = this.resolveCall(
      scope,
      context,
      levels,
      args,
      false,
      [],
      undefined,
      undefined,
      spec?.row ?? decl.row,
      superclass.cls.name
    );
    // A superclass constructor called without arguments, as in `: MyTurtle()`, is part of the step of the
    // constructor that calls it, as Java's implicit `super()` is.
    const isExplicit = spec?.kind === 'constructorCall' && spec.args.length > 0;
    const initializer = this.superInitializer(
      call,
      isExplicit && this.recordsSteps && !entry.file.isLibrary ? spec.row : undefined
    );
    return (frame) => initializer(frame, frame.thisValue);
  }

  /** Runs the superclass's constructor on the instance being created, with the arguments the subclass passes. */
  protected abstract superInitializer(
    call: ResolvedCall,
    callRow: number | undefined
  ): (frame: Frame, instance: Value) => void;

  // Objects and enums.

  objectInstance(cls: ClassSymbol): (frame: Frame) => Value {
    // Unit-returning code yields UNIT, which the Unit object must be for equality to hold.
    if (cls === this.core.unit) return () => UNIT;
    const owner = cls.kind === 'companion' ? (cls.outer ?? cls) : cls;
    return (frame) => {
      this.ensureClassInitialized(frame, owner);
      return frame.runtime.objects.get(cls);
    };
  }

  protected ensureClassInitialized(frame: Frame, cls: ClassSymbol): void {
    frame.runtime.initializeClass(frame, cls, () => {
      if (!cls.isInterface) this.initializeClassParents(frame, cls);
      cls.initializeEnumEntries?.(frame);
      if (cls.isObject) this.createObject(frame, cls);
      if (cls.companion) this.createObject(frame, cls.companion);
    });
  }

  private initializeClassParents(frame: Frame, cls: ClassSymbol): void {
    if (cls.superclass) this.ensureClassInitialized(frame, cls.superclass.cls);
    const seen = new Set<ClassSymbol>();
    const visit = (parent: ClassSymbol): void => {
      if (seen.has(parent) || parent.isLibrary) return;
      seen.add(parent);
      for (const { cls } of parent.interfaces) visit(cls);
      if ([...parent.members.values()].some((members) => members.some((member) => this.contributesJvmDefault(member))))
        this.ensureClassInitialized(frame, parent);
    };
    for (const { cls: parent } of cls.interfaces) visit(parent);
  }

  private createObject(frame: Frame, cls: ClassSymbol): void {
    const instance = new KObject(cls);
    frame.runtime.objects.set(cls, instance);
    const initialize = this.objectInitializers.get(cls);
    if (initialize) initialize(frame, instance, [], undefined);
    else cls.initialize?.(frame, instance);
  }

  private createEnumEntries(
    frame: Frame,
    cls: ClassSymbol,
    evaluators: { info: FunctionInfo; entries: { ctor: FunctionSymbol; evaluate: (frame: Frame) => Value[] }[] },
    createList: (entries: KObject[]) => KObject
  ): void {
    const state: { values: KObject[]; entries?: KObject } = { values: [] };
    frame.runtime.enumEntries.set(cls, state);
    // The arguments' temporaries live in slots of their own context, apart from the locals of the function running.
    const argumentFrame = new Frame(frame.runtime, evaluators.info, [], undefined, undefined);
    const roots = [state.values, argumentFrame.locals as Value[], argumentFrame.temporaries];
    frame.runtime.withNativeRoots(roots, () => {
      for (const [ordinal, enumEntry] of cls.enumEntries.entries()) {
        const entryClass = cls.enumEntryClasses.get(enumEntry.name);
        const instance = new KObject(entryClass ?? cls);
        instance.native = { name: enumEntry.name, ordinal };
        state.values.push(instance);
        const { ctor, evaluate } = evaluators.entries[ordinal];
        const initialize = ctor.initialize as NonNullable<FunctionSymbol['initialize']>;
        initialize(frame, instance, evaluate(argumentFrame), undefined);
        entryClass?.initialize?.(frame, instance);
      }
    });
    state.entries = createList(state.values);
  }

  /** Compiles the arguments each enum constant passes to its class's constructor, as `RED(0xFF0000)` does. */
  private compileEnumArguments(entry: ClassEntry): void {
    const context = new FunctionContext(
      undefined,
      false,
      `${entry.symbol.name}-entries`,
      entry.file.isLibrary,
      undefined
    );
    const scope = new Scope(entry.scope, context);
    // A constant calls whichever of its class's constructors its arguments fit, as `MID("abc")` calls `constructor(s)`.
    const candidates: Candidate[] = entry.symbol.constructors.map((symbol) => ({
      symbol,
      kind: 'constructor',
      substitution: new Map(),
      receiverType: undefined,
    }));
    const savedRecords = this.recordsProgramSteps;
    this.recordsProgramSteps = false;
    try {
      const evaluators = entry.decl.enumEntries.map((enumEntry) => {
        const { symbol, evaluateArgs } = this.resolveCall(
          scope,
          context,
          [candidates],
          enumEntry.args,
          false,
          [],
          undefined,
          undefined,
          enumEntry.row,
          enumEntry.name
        );
        return { ctor: symbol, evaluate: evaluateArgs };
      });
      const createList = this.enumEntriesValue();
      entry.symbol.readEnumEntries = (frame) => {
        this.ensureClassInitialized(frame, entry.symbol);
        return frame.runtime.enumEntries.get(entry.symbol);
      };
      entry.symbol.initializeEnumEntries = (frame) =>
        this.createEnumEntries(frame, entry.symbol, { info: context.info, entries: evaluators }, createList);
    } finally {
      this.recordsProgramSteps = savedRecords;
    }
  }

  protected compileEnumEntries(cls: ClassSymbol): Compiled {
    return {
      type: {
        kind: 'class',
        cls: this.enumEntriesClass(),
        args: [{ variance: 'inv', type: cls.type }],
        nullable: false,
      },
      repr: 'ref',
      eval: (frame) => cls.readEnumEntries?.(frame)?.entries,
    };
  }

  /** The class of `entries`, a read-only list of an enum class's constants. */
  protected abstract enumEntriesClass(): ClassSymbol;

  protected abstract enumEntriesValue(): (entries: KObject[]) => KObject;
}

export function initializeFileBefore<Args extends unknown[], Result>(
  file: FileContext,
  invoke: ((frame: Frame, ...args: Args) => Result) | undefined
): ((frame: Frame, ...args: Args) => Result) | undefined {
  const initialization = file.deferredInitialization;
  if (!invoke || !initialization) return invoke;
  const { facade, initializers } = initialization;
  return (frame, ...args) => {
    if (initializers.length > 0) {
      frame.runtime.initializeClass(frame, facade, () => {
        for (const initialize of initializers) initialize(frame);
      });
    }
    return invoke(frame, ...args);
  };
}
