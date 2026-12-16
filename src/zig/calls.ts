// code-gauge-allow-file fileNcss -- Call resolution, signature analysis, and instantiation share the same compiler state.
import { isHostStackOverflow, LIMITS } from '../interpreter/limits';
import { alignmentOperand, checkNoalias } from './admissibility';
import { PANIC, panic } from './arith';
import { isDiscardName } from './ast';
import type { Expression, ExpressionOf, FunctionDeclaration, SourceFile, Span } from './ast';
import { isInComptime } from './comptimeMemory';
import { constantKey, unwrapResult } from './expressions';
import { FunctionInstance } from './functions';
import { isPublicStdMember } from './library/native';
import { callableNative } from './nativeAdapter';
import { ReflectionCompiler } from './reflection';
import { BranchQuotaExceeded, CompileTimeCallDepthExceeded, type Frame, Jump } from './runtime';
import {
  addDecls,
  copyForFrame,
  errorSetIncludes,
  evaluateHeld,
  FnRef,
  isType,
  known,
  type LibraryFunctionOptions,
  type LocalBinding,
  NATIVE_FN_TYPE,
  NativeFn,
  runtime,
  type Scope,
  staticResultOf,
  TerminalTypeOperand,
  type TExpr,
  valueEvaluators,
} from './semaBase';
import {
  ANYTYPE,
  type Decl,
  type ErrorSetType,
  errorUnionOf,
  type FnType,
  fnType,
  type Namespace,
  pointerTo,
  TYPE,
  type Type,
  typeId,
  typeName,
  VOID,
} from './types';
import { unavailableMessage } from './unavailable';
import { FnValue, Pointer, UNASSIGNED, type Value } from './values';

/** What a function body's compilation needs to know about the function. */
export interface FunctionCompilation {
  instance: FunctionInstance;
  syntax: FunctionDeclaration;
  namespace: Namespace;
  paramTypes: readonly Type[];
  comptimeArgs: readonly (TExpr | undefined)[];
  returnType: Type;
  inferredErrors?: ErrorSetType;
  isMethod: boolean;
  inlineCall?: InlineCallAnalysis;
}

export interface InlineCallAnalysis {
  readonly conditionDepth: number;
  readonly returns: (TExpr | undefined)[];
}

interface InstantiationOptions {
  atCompileTime?: boolean;
  signature?: FnType;
  inlineCall?: InlineCallAnalysis;
}

type Invocation = Span & Pick<ExpressionOf<'call'>, 'args' | 'forceInline'>;

interface NativeArguments {
  readonly operands: Map<Expression, TExpr | undefined>;
  readonly receiver?: TExpr;
  readonly depth: number;
}

class TerminalNativeArgument {
  constructor(readonly operand: TExpr) {}
}

/** How deeply analyses of calls that the compiler runs for their argument values may nest. */
const MAX_COMPILE_TIME_ANALYSIS_DEPTH = 64;

export abstract class CallCompiler extends ReflectionCompiler {
  private nativeArguments?: NativeArguments;

  protected abstract captureInlineWrites<T>(span: Span, lower: () => T): { result: T; replay?: (frame: Frame) => void };

  compileNativeComptimeArgument(expression: Expression): TExpr {
    const previous = this.nativeArguments;
    this.nativeArguments = undefined;
    try {
      return this.compile(expression);
    } finally {
      this.nativeArguments = previous;
    }
  }

  protected checkNativeArgument(expression: Expression, value: TExpr): TExpr {
    const scope = this.nativeArguments;
    if (!scope?.operands.has(expression)) return value;
    if (scope.depth === this.context.comptimeDepth) {
      if (value.type.kind === 'noreturn')
        throw new TerminalNativeArgument(this.completeNativeArguments(scope, expression, value));
      scope.operands.set(expression, value);
    }
    this.refuseComptimeVarReference(value, expression, true);
    return value;
  }

  override compileValueOperand(expression: Expression, type: Type): TExpr {
    const value = super.compileValueOperand(expression, type);
    const scope = this.nativeArguments;
    if (scope?.depth === this.context.comptimeDepth && scope.operands.has(expression))
      scope.operands.set(expression, value);
    return value;
  }

  private readonly instances = new Map<string, FunctionInstance>();
  private readonly parameterScopes = new Map<string, Scope>();
  private readonly instanceIds = new WeakMap<object, number>();
  private nextInstanceId = 1;
  private specializationDepth = 0;
  private specializationOverflowed = false;

  protected abstract compileFunctionBody(compilation: FunctionCompilation): void;
  protected abstract atomicRow(fn: FunctionDeclaration): boolean;

  // Calls -------------------------------------------------------------------------------------------------------------

  protected compileBuiltin(expression: ExpressionOf<'builtinCall'>, resultType: Type | undefined): TExpr {
    if (expression.name !== '@call') return super.compileBuiltin(expression, resultType);
    const { args } = expression;
    if (args.length !== 3)
      this.error(expression, `@call の引数の数が合いません（3 個が必要ですが、${args.length} 個です）。`);
    const modifierType = this.langMember('CallModifier', expression);
    const mode = this.comptimeValue(
      () => this.coerce(this.compile(args[0], modifierType), modifierType, args[0]),
      args[0]
    );
    if (mode.type.kind === 'noreturn') {
      if (this.readsComptimeVarLive()) return mode;
      return this.error(
        args[0],
        '@call の呼び出し方を決める途中で、コンパイル時に実行時の関数から戻ることはできません。'
      );
    }
    const modifier = mode.value;
    const callMode =
      modifier === this.typeMember(modifierType, 'always_inline', expression).value
        ? 'inline'
        : modifier === this.typeMember(modifierType, 'never_inline', expression).value
          ? 'noinline'
          : modifier === this.typeMember(modifierType, 'compile_time', expression).value
            ? 'compile_time'
            : modifier === this.typeMember(modifierType, 'always_tail', expression).value
              ? 'always_tail'
              : undefined;
    return this.compileTupleCall(expression, resultType, callMode);
  }

  private compileTupleCall(
    expression: ExpressionOf<'builtinCall'>,
    resultType: Type | undefined,
    mode: FunctionDeclaration['inlineMode'] | 'compile_time' | 'always_tail'
  ): TExpr {
    const [, callee, tupleSyntax] = expression.args;
    const operand = this.compile(callee);
    if (operand.type.kind === 'noreturn') return operand;
    const forceInline = mode === 'inline';
    const target = forceInline ? this.stageControlOperand(operand) : operand;
    const ref = staticResultOf(target)?.value;
    const typedInline = ref instanceof FnRef && ref.decl.syntax.inlineMode === 'inline';
    const tupleResult =
      forceInline || typedInline ? this.collectOperandExits(() => this.compile(tupleSyntax)) : undefined;
    const tuple = tupleResult?.result ?? this.compile(tupleSyntax);
    if (tuple.type.kind === 'noreturn') return this.completeWithTerminalOperand(expression, [target], tuple);
    if (mode === 'always_tail') return this.error(expression, unavailableMessage('@call:alwaysTail'));
    if (mode === 'inline' || mode === 'noinline') this.checkCallInlineMode(target, mode, expression);
    const lower = (callable: TExpr, args: TExpr): TExpr =>
      this.callTupleValue(callable, args, expression, resultType, forceInline);
    if (mode === 'compile_time') return this.comptimeTupleCall(target, tuple, lower, expression);
    const call = (): TExpr => lower(target, tuple);
    return tupleResult?.conditionalExit ? this.underRuntimeCondition(call) : call();
  }

  private comptimeTupleCall(
    target: TExpr,
    tuple: TExpr,
    lower: (target: TExpr, tuple: TExpr) => TExpr,
    span: Span
  ): TExpr {
    if (this.readsComptimeVarLive()) return this.comptimeValue(() => lower(target, tuple), span);
    const targetFact = staticResultOf(target);
    const tupleFact = staticResultOf(tuple);
    if (!targetFact)
      return this.error(target.span, '@call の .compile_time には、コンパイルのときに決まる関数が必要です。');
    if (!tupleFact)
      return this.error(tuple.span, '@call の .compile_time には、コンパイルのときに決まる引数が必要です。');
    const result = this.comptimeValue(
      () => lower(known(target.type, targetFact.value, target.span), known(tuple.type, tupleFact.value, tuple.span)),
      span
    );
    return target.known && tuple.known ? result : this.evaluateAfterOperands(span, [target, tuple], result);
  }

  private callTupleValue(
    target: TExpr,
    tuple: TExpr,
    expression: ExpressionOf<'builtinCall'>,
    resultType: Type | undefined,
    forceInline: boolean
  ): TExpr {
    const tupleSyntax = expression.args[2];
    if (tuple.type.kind !== 'struct' || !tuple.type.isTuple)
      return this.error(tupleSyntax, '@call の引数は、.{ 1, 2 } のようなタプルにしてください。');
    if (!staticResultOf(tuple)) this.refuseComptimeVarReference(tuple, tupleSyntax);
    const fields = this.structFields(tuple.type, tupleSyntax);
    const slot = tuple.known ? undefined : this.localSlot();
    const calleeSlot = slot === undefined || target.known ? undefined : this.localSlot();
    const source = slot === undefined ? tuple : { ...tuple, eval: (frame: Frame) => frame.slots[slot] };
    const callable = calleeSlot === undefined ? target : { ...target, eval: (frame: Frame) => frame.slots[calleeSlot] };
    const call: Invocation = {
      ...expression,
      forceInline,
      args: fields.map((field, index) => ({
        row: tupleSyntax.row,
        col: tupleSyntax.col,
        endRow: tupleSyntax.endRow,
        kind: 'compiled',
        expression: this.tupleElement(source, index, field, tupleSyntax),
      })),
    };
    const result = this.callValue(callable, undefined, call, resultType);
    if (slot === undefined) return result;
    return {
      ...runtime(
        result.type,
        (frame) => {
          if (calleeSlot !== undefined) frame.slots[calleeSlot] = target.eval(frame);
          try {
            frame.slots[slot] = tuple.eval(frame);
            return result.eval(frame);
          } finally {
            frame.slots[slot] = UNASSIGNED;
            if (calleeSlot !== undefined) frame.slots[calleeSlot] = UNASSIGNED;
          }
        },
        expression
      ),
      staticResult: staticResultOf(result),
      comptimeTransfer: result.comptimeTransfer,
      knownLength: result.knownLength,
      valueFacts: result.valueFacts,
    };
  }

  private checkCallInlineMode(target: TExpr, mode: NonNullable<FunctionDeclaration['inlineMode']>, span: Span): void {
    const fact = staticResultOf(target);
    if (mode === 'inline' && !fact)
      this.error(target.span, '@call の .always_inline には、コンパイルのときに決まる関数が必要です。');
    const value = fact?.value;
    const declared =
      value instanceof FnRef
        ? value.decl.syntax.inlineMode
        : value instanceof FnValue
          ? value.fn.inlineMode
          : undefined;
    if (declared && declared !== mode)
      this.error(span, `@call で指定した呼び出し方は、関数の ${declared} 宣言と両立しません。`);
  }

  protected compileCall(expression: ExpressionOf<'call'>, resultType: Type | undefined): TExpr {
    const { callee } = expression;
    if (callee.kind === 'field') {
      const object = this.compileLocation(callee.object);
      if (object.type.kind === 'noreturn') return object;
      if (object.type.kind === 'type') {
        const member = this.typeMember(this.knownValue(object, '型') as Type, callee.name, callee);
        return this.callValue(member, undefined, expression, resultType);
      }
      const method = this.methodOf(object, callee.name, callee);
      if (method) return this.callValue(method.callee, object, expression, resultType);
      const field = this.fieldAccess(callee, true, object);
      return this.callValue(field, undefined, expression, resultType);
    }
    if (callee.kind === 'enumLiteral' && resultType) {
      // A decl literal such as `.init(42)` names a declaration of the result type, seen through `?` and `!`.
      const namespace = unwrapResult(resultType);
      const member = this.requireKnownDeclarationLiteral(this.typeMember(namespace, callee.name, callee), callee);
      return this.callValue(member, undefined, expression, resultType);
    }
    const target = this.compile(callee);
    return this.callValue(target, undefined, expression, resultType);
  }

  /** The declaration a value's type has for a method call `value.name(...)`, if it has one. */
  private methodOf(object: TExpr, name: string, span: Span): { callee: TExpr } | undefined {
    let type = object.type;
    if (type.kind === 'pointer' && type.size === 'one') type = type.child;
    if (type.kind !== 'struct' && type.kind !== 'enum' && type.kind !== 'union') return undefined;
    if (type.kind === 'struct' && this.fieldIndexes(this.structFields(type, span)).has(name)) return undefined;
    const decl = this.findDecl(type, name);
    if (!decl) {
      if (type.kind === 'union' && this.fieldIndexes(this.unionFields(type)).has(name)) return undefined;
      if (type.namespace.internal && isPublicStdMember(type.namespace.name, name))
        return { callee: this.typeMember(type, name, span) };
      return this.error(span, `${typeName(type)} 型には、メソッド「${name}」がありません。`);
    }
    return { callee: this.resolveDecl(decl, span) };
  }

  private callValue(
    callee: TExpr,
    receiver: TExpr | undefined,
    expression: Invocation,
    resultType: Type | undefined
  ): TExpr {
    if (callee.type.kind === 'noreturn') return callee;
    const value = staticResultOf(callee)?.value;
    const type = callee.type;
    const fnType =
      type.kind === 'fn' ? type : type.kind === 'pointer' && type.child.kind === 'fn' ? type.child : undefined;
    // `.always_inline` inlines a known function pointer's declaration as it does a call by name, with the arguments and
    // result of the pointer's signature.
    const identity = value instanceof FnValue && expression.forceInline ? value.fn.identity : undefined;
    if (identity && isFnDecl(identity) && fnType) {
      const called = this.callDeclaration(new FnRef(identity), receiver, expression, resultType, fnType);
      const result = called.type.kind === 'noreturn' ? called : this.coerce(called, fnType.returnType, expression);
      return callee.known ? result : this.evaluateAfterOperands(expression, [callee], result);
    }
    if (value instanceof NativeFn || value instanceof FnRef) {
      const target = callee.known ? callee : known(callee.type, value, callee.span);
      const result = this.callStatic(target, value, receiver, expression, resultType);
      return callee.known ? result : this.evaluateAfterOperands(expression, [callee], result);
    }
    if (!fnType) return this.error(expression, `${typeName(type)} 型の値は、呼び出せません。`);
    return this.callPointer(callee, fnType, expression, receiver);
  }

  private callStatic(
    callee: TExpr,
    value: FnRef | NativeFn,
    receiver: TExpr | undefined,
    expression: Invocation,
    resultType: Type | undefined
  ): TExpr {
    if (value instanceof NativeFn) {
      if (
        value.signature &&
        callee.type.kind === 'fn' &&
        (callee.type !== value.signature.type || (value.signature.receiver && !receiver))
      )
        return this.callPointer(
          known(callee.type, this.knownFunctionValue(callee, expression), expression),
          callee.type,
          expression,
          receiver
        );
      return this.callNative(value, receiver, expression, resultType);
    }
    const declared = this.declarationType(value.decl, expression);
    const signature = callee.type.kind === 'pointer' ? callee.type.child : callee.type;
    if (signature.kind === 'fn' && signature !== declared && declared.genericParams)
      return this.callDeclaration(value, receiver, expression, resultType, signature);
    if (callee.type.kind === 'fn' && callee.type !== declared)
      return this.callPointer(
        known(callee.type, this.knownFunctionValue(callee, expression), expression),
        callee.type,
        expression,
        receiver
      );
    return this.callDeclaration(value, receiver, expression, resultType);
  }

  private callNative(
    native: NativeFn,
    receiver: TExpr | undefined,
    expression: Invocation,
    resultType: Type | undefined
  ): TExpr {
    if (receiver) this.refuseComptimeVarReference(receiver, receiver.span, true);
    const previous = this.nativeArguments;
    const scope: NativeArguments = {
      operands: new Map(expression.args.map((arg) => [arg, undefined])),
      receiver,
      depth: this.context.comptimeDepth,
    };
    this.nativeArguments = scope;
    try {
      const result = native.compileCall(this, { span: expression, args: expression.args, receiver, resultType });
      return result.known
        ? result
        : { ...result, eval: (frame) => copyForFrame(frame, result.eval(frame), result.type) };
    } catch (error) {
      if (error instanceof TerminalNativeArgument) return error.operand;
      if (error instanceof TerminalTypeOperand && scope.operands.has(error.syntax))
        return this.completeNativeArguments(scope, error.syntax, error.operand);
      throw error;
    } finally {
      this.nativeArguments = previous;
    }
  }

  private completeNativeArguments(scope: NativeArguments, syntax: Expression, terminal: TExpr): TExpr {
    const prefix = scope.receiver ? [scope.receiver] : [];
    for (const [arg, operand] of scope.operands) {
      if (arg === syntax) break;
      if (operand) prefix.push(operand);
    }
    return this.completeWithTerminalOperand(syntax, prefix, terminal);
  }

  private callPointer(callee: TExpr, fnType: FnType, expression: Invocation, receiver?: TExpr): TExpr {
    if (fnType.genericParams)
      this.error(expression, 'ジェネリック関数は、コンパイルのときに決まる場合だけ呼び出せます。');
    this.checkMemoryOperand(callee, expression);
    this.analyzeFunction(callee, expression);
    const argumentsOfCall = receiver ? [receiver, ...expression.args] : expression.args;
    if (argumentsOfCall.length !== fnType.params.length) {
      this.error(
        expression,
        `引数の数が合いません（${fnType.params.length} 個が必要ですが、${argumentsOfCall.length} 個です）。`
      );
    }
    const args = this.compileOperands(argumentsOfCall, expression, (arg, index) => {
      const compiled = isTExpr(arg) ? arg : this.compile(arg, fnType.params[index]);
      if (compiled.type.kind === 'noreturn') return compiled;
      return index === 0 && receiver
        ? this.bindReceiver(compiled, fnType.params[index], expression)
        : this.coerce(compiled, fnType.params[index], isTExpr(arg) ? arg.span : arg);
    });
    if (!Array.isArray(args)) return this.completeWithTerminalOperand(expression, [callee], args);
    for (const arg of args) this.refuseComptimeVarReference(arg, arg.span);
    const evaluateCallee = callee.eval;
    const evaluators = valueEvaluators(args);
    const row = expression.row;
    return runtime(
      fnType.returnType,
      (frame) => {
        const fn = (evaluateCallee(frame) as FnValue).fn;
        return this.invoke(fn, evaluateHeld(frame, evaluators), row, frame, true);
      },
      expression
    );
  }

  private compileArgument(arg: Expression, declared: Type | undefined): TExpr {
    return declared ? this.compileValueOperand(arg, declared) : this.compile(arg);
  }

  // code-gauge-allow functionCognitiveComplexity -- Keeps one operation of the interpreter in one place.
  // code-gauge-allow functionNcss -- Binds each argument to its parameter as Zig's Sema does, comptime and generic ones included.
  private callDeclaration(
    ref: FnRef,
    receiver: TExpr | undefined,
    expression: Invocation,
    resultType: Type | undefined,
    signature?: FnType
  ): TExpr {
    const syntax = ref.decl.syntax;
    const params = syntax.params;
    const inline = syntax.inlineMode === 'inline' || expression.forceInline === true;
    const argExpressions: (Expression | TExpr)[] = receiver ? [receiver, ...expression.args] : [...expression.args];
    if (argExpressions.length !== params.length) {
      const offset = receiver ? 1 : 0;
      this.error(
        expression,
        `引数の数が合いません（${params.length - offset} 個が必要ですが、${argExpressions.length - offset} 個です）。`
      );
    }
    // Zig analyzes a call that the compiler runs for its argument values, so a branch they do not take is not analyzed.
    // Deeper calls share one analysis, which keeps nested analyses within the host's stack; their evaluation still
    // counts against the branch quota.
    const declaredResult = this.specializedReturnType(this.declarationType(ref.decl, expression), signature);
    const implicitComptime = declaredResult !== ANYTYPE && this.requiresComptime(declaredResult, expression);
    if (implicitComptime) this.checkImplicitComptimeCall(expression);
    let atCompileTime =
      implicitComptime ||
      ((this.context.comptimeDepth > 0 || this.analyzedFunction()?.atCompileTime === true) &&
        this.compileTimeAnalyses < MAX_COMPILE_TIME_ANALYSIS_DEPTH);
    // A parameter's type may refer to earlier parameters, as `b: @TypeOf(a)` does.
    const declaredTypes: (Type | undefined)[] = [];
    const args: TExpr[] = [];
    let conditionalExit = false;
    for (const [index, arg] of argExpressions.entries()) {
      const declared = this.parameterType(
        ref.decl,
        index,
        args.map((each) => each.type),
        args.map((arg, position) => this.comptimeArgument(arg, params[position].isComptime || atCompileTime)),
        signature
      );
      declaredTypes.push(declared);
      const expected = signature?.genericParams?.[index] ?? signature?.params[index];
      const argumentType = expected && expected !== ANYTYPE ? expected : declared;
      const bind = (): TExpr =>
        this.bindDeclarationArgument(arg, argumentType, declared, expression, {
          receiver: index === 0 && receiver !== undefined,
          comptime: params[index].isComptime || implicitComptime,
        });
      const lowered: { result: TExpr; conditionalExit: boolean } | undefined =
        inline && !atCompileTime ? this.collectOperandExits(bind, conditionalExit) : undefined;
      conditionalExit = lowered?.conditionalExit ?? false;
      const bound = lowered?.result ?? bind();
      if (bound.type.kind === 'noreturn' && (!params[index].isComptime || this.readsComptimeVarLive()))
        return this.completeWithTerminalOperand(expression, args, bound);
      if (params[index].isComptime && !staticResultOf(bound))
        this.error(
          bound.span,
          `comptime の引数「${params[index].name}」には、コンパイルのときに決まる値を渡してください。`
        );
      args.push(bound);
    }
    if (!atCompileTime && declaredResult === ANYTYPE && this.specializationRequiresComptime(ref, args, expression)) {
      this.checkImplicitComptimeCall(expression);
      atCompileTime = true;
      for (const [index, arg] of args.entries()) {
        if (!staticResultOf(arg)) args[index] = this.comptimeValue(() => arg, arg.span);
      }
    }
    const argTypes = args.map((arg) => arg.type);
    void resultType;
    for (const [index, arg] of args.entries()) {
      if (declaredTypes[index] === undefined && this.requiresComptime(arg.type, arg.span) && !staticResultOf(arg)) {
        this.error(
          params[index],
          'anytype のコンパイルのときだけの引数は、コンパイルのときに値が決まっていなければなりません。'
        );
      }
    }
    const inlineCall: InlineCallAnalysis | undefined =
      inline && !atCompileTime
        ? { conditionDepth: this.context.runtimeConditionDepth + Number(conditionalExit), returns: [] }
        : undefined;
    if (!atCompileTime)
      for (const arg of args) if (!inlineCall || !staticResultOf(arg)) this.refuseComptimeVarReference(arg, arg.span);
    const instantiate = (): FunctionInstance =>
      this.instantiate(ref, argTypes, expression, args, { atCompileTime, signature, inlineCall });
    const { result: instance, replay } = inlineCall
      ? this.captureInlineWrites(expression, instantiate)
      : { result: instantiate(), replay: undefined };
    const evaluators = valueEvaluators(args);
    const row = expression.row;
    const returned = inlineCall?.returns.length === 1 ? inlineCall.returns[0] : undefined;
    const call = {
      ...runtime(
        instance.returnType,
        (frame) => {
          const value = this.invoke(instance, evaluateHeld(frame, evaluators), row, frame, true);
          replay?.(frame);
          return value;
        },
        expression
      ),
      staticResult: returned && staticResultOf(returned),
    };
    const result = this.requiresComptime(instance.returnType, expression)
      ? this.comptimeCall(ref, instance, args, call)
      : call;
    return signature && signature.returnType !== ANYTYPE
      ? this.coerce(result, signature.returnType, expression)
      : result;
  }

  private bindDeclarationArgument(
    arg: Expression | TExpr,
    expected: Type | undefined,
    declared: Type | undefined,
    span: Span,
    options: { receiver: boolean; comptime: boolean }
  ): TExpr {
    let bound: TExpr;
    if (options.receiver) bound = this.bindReceiver(isTExpr(arg) ? arg : this.compile(arg, expected), expected, span);
    else if (isTExpr(arg))
      bound = expected && arg.type.kind !== 'noreturn' ? this.coerce(arg, expected, arg.span) : arg;
    else if (options.comptime) bound = this.comptimeValue(() => this.compileArgument(arg, expected), arg);
    else bound = this.compileArgument(arg, expected);
    return declared && expected !== declared && bound.type.kind !== 'noreturn'
      ? this.coerce(bound, declared, bound.span)
      : bound;
  }

  private checkImplicitComptimeCall(span: Span): void {
    const { count, quota } = this.context.evalBranches;
    if (count + this.compileTimeAnalyses >= quota) this.error(span, new BranchQuotaExceeded(span.row, quota).message);
    if (this.compileTimeAnalyses >= MAX_COMPILE_TIME_ANALYSIS_DEPTH)
      this.error(
        span,
        `コンパイルのときの関数の解析が ${MAX_COMPILE_TIME_ANALYSIS_DEPTH} 段の深さを超えました（この採点環境の上限です）。`
      );
  }

  private specializationRequiresComptime(ref: FnRef, args: readonly TExpr[], span: Span): boolean {
    const { decl } = ref;
    const values = args.map((arg, index) => this.comptimeArgument(arg, decl.syntax.params[index].isComptime));
    const result = this.inParameterScope(
      decl,
      args.map((arg) => arg.type),
      () => this.compileType(decl.syntax.returnType),
      values
    );
    return this.requiresComptime(result, span);
  }

  private comptimeCall(ref: FnRef, instance: FunctionInstance, args: readonly TExpr[], call: TExpr): TExpr {
    const syntax = ref.decl.syntax;
    const parameters = new Set(syntax.params.map((param) => param.name));
    if (!this.dependsOnParameters(syntax.returnType, parameters))
      return known(instance.returnType, this.evaluateAtCompileTime(call), call.span);
    const evaluators = args.map((arg) => {
      const fact = staticResultOf(arg);
      const value = fact ? known(arg.type, fact.value, arg.span) : arg;
      return (frame: Frame) => copyForFrame(frame, value.eval(frame), value.type);
    });
    const body = runtime(
      instance.returnType,
      (frame) => this.invoke(instance, evaluateHeld(frame, evaluators), call.span.row, frame, true),
      call.span
    );
    const result = this.evaluateAtCompileTime(body);
    return this.combine(args, instance.returnType, () => result, call.span);
  }

  /** Passes a method's receiver, taking its address or dereferencing it to match the first parameter. */
  private bindReceiver(receiver: TExpr, declared: Type | undefined, span: Span): TExpr {
    if (!declared) return receiver;
    const type = receiver.type;
    if (declared.kind === 'pointer' && declared.size === 'one' && type === declared.child) {
      const address = this.addressOf(receiver);
      if (address.type.kind === 'pointer' && address.type.isConst && !declared.isConst) {
        this.error(
          span,
          `定数の値に対して、ポインタを受け取るメソッドは呼び出せません（${typeName(declared)} 型が必要です）。`
        );
      }
      return this.coerce(address, declared, span);
    }
    if (type.kind === 'pointer' && type.size === 'one' && type.child === declared) {
      return this.dereferenced(receiver, span);
    }
    return this.coerce(receiver, declared, span);
  }

  private readonly declarationTypes = new WeakMap<Decl, FnType>();
  private readonly resolvingSignatures = new Set<Decl>();
  private readonly inferredErrorSetOwners = new WeakMap<ErrorSetType, FnRef>();

  /** The inferred error sets of analyses for one call's known arguments. */
  private readonly specializedErrorSets = new WeakSet<ErrorSetType>();
  /** What happens to the sets that consumed each unresolved specialized set, when it resolves. */
  private readonly pendingErrorConsumers = new WeakMap<ErrorSetType, ((set: ErrorSetType) => void)[]>();

  protected absorbPendingErrors(into: ErrorSetType, from: ErrorSetType, mismatch?: () => never): boolean {
    if (from.resolved !== false || !this.specializedErrorSets.has(from)) return false;
    const grows = this.growsErrorSet(into);
    if (!grows && (into.resolved === false || !mismatch)) return false;
    const settle = grows
      ? (set: ErrorSetType): void => {
          if (!into.names) return;
          const before = into.names.size;
          if (set.names) for (const name of set.names) into.names.add(name);
          else into.names = undefined;
          if (into.resolved !== false && into.names?.size !== before) this.settleAbsorbedErrors(into);
        }
      : (set: ErrorSetType): void => {
          if (!errorSetIncludes(into, set)) mismatch?.();
        };
    const consumers = this.pendingErrorConsumers.get(from);
    if (consumers) consumers.push(settle);
    else this.pendingErrorConsumers.set(from, [settle]);
    return true;
  }

  /**
   * Gives a resolved specialized set's errors to the sets that consumed it. They stay registered: a staged body evaluates
   * its final return after its analysis resolves the set, so errors that return passes on arrive later and settle again.
   */
  protected settleAbsorbedErrors(set: ErrorSetType): void {
    for (const settle of this.pendingErrorConsumers.get(set) ?? []) settle(set);
  }

  /** The declaration of each specialized analysis's own inferred error set. */
  private readonly specializedErrorSetSources = new WeakMap<ErrorSetType, FnRef>();

  protected resolveInferredErrorSet(type: ErrorSetType, span: Span): void {
    if (type.resolved !== false) return;
    // A staged compile-time body is analyzed only when its call is evaluated, so a caller consuming its set earlier
    // takes the errors of the declaration, which its ordinary analysis resolves, as the most the call can return.
    const source = this.specializedErrorSetSources.get(type);
    const sourceResult = source && this.declarationType(source.decl, span).returnType;
    if (sourceResult?.kind === 'error_union') {
      this.resolveInferredErrorSet(sourceResult.errorSet, span);
      const names = sourceResult.errorSet.names;
      if (names && type.names) for (const name of names) type.names.add(name);
      else type.names = undefined;
      type.resolved = true;
      return;
    }
    const owner = this.inferredErrorSetOwners.get(type);
    if (owner) this.instantiate(owner, this.declarationType(owner.decl, span).params, span);
    this.compilePendingBodies();
    if (type.resolved === false) this.error(span, 'この関数から推論されるエラー集合が決まりません。');
  }

  protected declarationType(decl: Extract<Decl, { kind: 'fn' }>, span: Span): FnType {
    const cached = this.declarationTypes.get(decl);
    if (cached) return cached;
    if (this.resolvingSignatures.has(decl)) return this.error(span, '関数の型が、それ自身に依存しています。');
    this.resolvingSignatures.add(decl);
    try {
      const { params, declared, unknown } = this.signatureParams(decl);
      let result = this.dependsOnParameters(decl.syntax.returnType, unknown)
        ? ANYTYPE
        : this.inParameterScope(decl, params, () => this.compileType(decl.syntax.returnType));
      const syntax = decl.syntax;
      // The attributes see the declaring namespace but not the function's parameters.
      this.inParameterScope(decl, [], () => {
        if (syntax.alignment) decl.alignment = alignmentOperand(this, syntax.alignment);
        if (syntax.addressSpace) this.addressSpace(syntax.addressSpace);
      });
      if (decl.syntax.inferredErrorSet && result !== ANYTYPE) {
        const errors: ErrorSetType = {
          kind: 'error_set',
          names: new Set(),
          inferredFrom: `${decl.namespace.name}.${decl.syntax.name}`,
          resolved: false,
        };
        if (unknown.size === 0) this.inferredErrorSetOwners.set(errors, new FnRef(decl));
        result = errorUnionOf(errors, result);
      }
      const isGeneric = unknown.size > 0 || result === ANYTYPE;
      const type = fnType(params, result, {
        genericParams: isGeneric ? declared : undefined,
        noalias: syntax.params.map((param) => param.isNoalias),
        comptimeParams: syntax.params.map((param) => param.isComptime),
        callingConvention: syntax.inlineMode === 'inline' ? 'inline' : undefined,
      });
      this.declarationTypes.set(decl, type);
      return type;
    } finally {
      this.resolvingSignatures.delete(decl);
    }
  }

  /**
   * A function's parameter types, with anytype for a generic one; the types they declare, for `@typeInfo`; and the
   * names of the generic ones, which make the types that use them generic too.
   */
  private signatureParams(decl: Extract<Decl, { kind: 'fn' }>): {
    params: Type[];
    declared: (Type | undefined)[];
    unknown: Set<string>;
  } {
    const unknown = new Set<string>();
    const params: Type[] = [];
    const declared: (Type | undefined)[] = [];
    for (const [index, param] of decl.syntax.params.entries()) {
      if (param.isVarargs)
        this.error(param, '可変個の引数（...）は、C の呼び出し規約（callconv(.c)）の関数にだけ書けます。');
      const dependent = !param.type || this.dependsOnParameters(param.type, unknown);
      const parameter = dependent ? undefined : this.parameterType(decl, index, params);
      const generic = !parameter || param.isComptime || this.requiresComptime(parameter, param);
      declared.push(parameter);
      params.push(generic ? ANYTYPE : parameter);
      if (generic) unknown.add(param.name);
      const type = params[index];
      if (param.isNoalias && type !== ANYTYPE) checkNoalias(this, type, param);
    }
    return { params, declared, unknown };
  }

  private dependsOnParameters(node: unknown, names: ReadonlySet<string>): boolean {
    if (names.size === 0) return false;
    this.spendCompilation();
    if (!node || typeof node !== 'object') return false;
    if ('kind' in node && node.kind === 'identifier' && 'name' in node && typeof node.name === 'string')
      return names.has(node.name);
    return Object.values(node).some((value) => this.dependsOnParameters(value, names));
  }

  /** The declared type of a parameter (undefined for `anytype`), seeing the earlier parameters' types. */
  private parameterType(
    decl: Extract<Decl, { kind: 'fn' }>,
    index: number,
    previous: readonly Type[],
    values: readonly (TExpr | undefined)[] = [],
    signature?: FnType
  ): Type | undefined {
    const param = decl.syntax.params[index];
    const declared = this.declarationTypes.get(decl);
    const target = signature?.genericParams?.[index] ?? signature?.params[index];
    if (target && target !== ANYTYPE && declared?.params[index] === ANYTYPE && !declared.genericParams?.[index])
      return target;
    if (!param?.type) return undefined;
    const fixed = declared?.params[index];
    if (fixed && fixed !== ANYTYPE) return fixed;
    const typeExpression = param.type;
    return this.inParameterScope(decl, previous, () => this.compileType(typeExpression), values);
  }

  /** Runs code in a function's declaration scope with its first parameters bound, for types that refer to them. */
  private inParameterScope<T>(
    decl: Extract<Decl, { kind: 'fn' }>,
    types: readonly Type[],
    run: () => T,
    values: readonly (TExpr | undefined)[] = []
  ): T {
    const key = this.specializationKey(decl, types, values);
    const cached = this.parameterScopes.get(key);
    if (cached) return this.withScope(cached, run);
    const locals = new Map<string, LocalBinding>();
    for (const [index, type] of types.entries()) {
      const param = decl.syntax.params[index];
      if (param && !isDiscardName(param)) {
        const argument = values[index];
        locals.set(param.name, {
          kind: 'local',
          name: param.name,
          slot: -1,
          type,
          isConst: true,
          known: argument?.known ?? false,
          value: argument?.value,
        });
      }
    }
    const namespace = decl.namespace;
    const scope: Scope = { locals, parent: { namespace, parent: namespace.scope as Scope | undefined } };
    this.parameterScopes.set(key, scope);
    return this.withScope(scope, run);
  }

  /** The instance of a function for argument types, compiling its body the first time. */
  instantiate(
    ref: FnRef,
    argTypes: readonly Type[],
    span: Span,
    args: readonly TExpr[] = [],
    options: InstantiationOptions = {}
  ): FunctionInstance {
    if (this.specializationDepth >= LIMITS.maxCallDepth)
      return this.error(span, new CompileTimeCallDepthExceeded(span.row).message);
    this.specializationDepth++;
    try {
      return this.instantiateFunction(ref, argTypes, span, args, options);
    } catch (error) {
      if (isHostStackOverflow(error)) {
        if (this.specializationDepth > 1) this.specializationOverflowed = true;
        else if (this.specializationOverflowed && !isInComptime())
          return this.error(span, new CompileTimeCallDepthExceeded(span.row).message);
      }
      throw error;
    } finally {
      this.specializationDepth--;
      if (this.specializationDepth === 0) this.specializationOverflowed = false;
    }
  }

  // code-gauge-allow functionCognitiveComplexity -- Resolves parameter and return types in the same specialization scope.
  // code-gauge-allow functionNcss -- Keeps specialization identity and its compilation inputs together.
  private instantiateFunction(
    ref: FnRef,
    argTypes: readonly Type[],
    span: Span,
    args: readonly TExpr[],
    options: InstantiationOptions
  ): FunctionInstance {
    const { atCompileTime = false, signature, inlineCall } = options;
    const { decl } = ref;
    const syntax = decl.syntax;
    const paramTypes: Type[] = [];
    const comptimeArgs = args.map((arg, index) =>
      this.comptimeArgument(arg, syntax.params[index]?.isComptime || atCompileTime || inlineCall !== undefined)
    );
    for (const [index] of syntax.params.entries()) {
      const type = this.parameterType(decl, index, paramTypes, comptimeArgs, signature) ?? argTypes[index];
      if (!type)
        this.error(span, `関数「${syntax.name}」は anytype の引数を持つので、呼び出さずに値としては使えません。`);
      paramTypes.push(type);
    }
    const key = inlineCall
      ? undefined
      : `${this.specializationKey(decl, paramTypes, comptimeArgs)}${atCompileTime ? ' at compile time' : ''}${signature ? ` as ${typeId(signature)}` : ''}`;
    const existing = key === undefined ? undefined : this.instances.get(key);
    if (existing) {
      if (existing.state === 'pending' && this.resolvingFields === 0) this.compilePendingBodies();
      return existing;
    }
    const { returnType, inferredErrors } = this.inParameterScope(
      decl,
      paramTypes,
      () => this.instantiatedResultType(decl, signature, atCompileTime || inlineCall !== undefined),
      comptimeArgs
    );
    const instance = new FunctionInstance(syntax.name, paramTypes, returnType);
    instance.declarationAlignment = decl.alignment;
    instance.inlineMode = syntax.inlineMode;
    instance.atCompileTime = atCompileTime;
    if (syntax.params.every((param) => param.type !== undefined)) instance.identity = decl;
    instance.internal = decl.namespace.internal ?? false;
    instance.isAtomic = !instance.internal && this.atomicRow(syntax);
    if (key !== undefined) this.instances.set(key, instance);
    const isMethod = decl.namespace !== this.root;
    const compile = (): void =>
      this.compileFunctionBody({
        instance,
        syntax,
        namespace: decl.namespace,
        paramTypes,
        comptimeArgs,
        returnType,
        inferredErrors,
        isMethod,
        inlineCall,
      });
    // A function that a struct's field defaults refer to compiles after the struct, as Zig analyzes it separately.
    const analyze = atCompileTime ? (): void => this.analyzeCompileTimeCall(compile) : compile;
    if (!inlineCall && this.resolvingFields > 0) this.pendingBodies.push(analyze);
    else analyze();
    return instance;
  }

  /**
   * The result type of an instance. An analysis for one call's known arguments, which reaches only their branches,
   * infers into its own error set; only ordinary analysis completes the declaration's.
   */
  private instantiatedResultType(
    decl: Extract<Decl, { kind: 'fn' }>,
    signature: FnType | undefined,
    specialized: boolean
  ): { returnType: Type; inferredErrors?: ErrorSetType } {
    const { syntax } = decl;
    const declared = this.specializedReturnType(this.declarationTypes.get(decl), signature);
    const type = declared && declared !== ANYTYPE ? declared : this.compileType(syntax.returnType);
    if (!syntax.inferredErrorSet) return { returnType: type };
    if (declared?.kind === 'error_union' && declared.errorSet.resolved === false && !specialized)
      return { returnType: declared, inferredErrors: declared.errorSet };
    const payload = declared?.kind === 'error_union' ? declared.payload : type;
    const errors: ErrorSetType = {
      kind: 'error_set',
      names: new Set(),
      inferredFrom: syntax.name,
      resolved: false,
    };
    if (specialized) this.specializedErrorSets.add(errors);
    if (specialized && declared?.kind === 'error_union' && this.inferredErrorSetOwners.has(declared.errorSet))
      this.specializedErrorSetSources.set(errors, new FnRef(decl));
    return { returnType: errorUnionOf(errors, payload), inferredErrors: errors };
  }

  protected analyzeCompileTimeCall<T>(run: () => T): T {
    this.compileTimeAnalyses++;
    try {
      return run();
    } finally {
      this.compileTimeAnalyses--;
    }
  }

  private specializedReturnType(source: FnType, target?: FnType): Type;
  private specializedReturnType(source: FnType | undefined, target?: FnType): Type | undefined;
  private specializedReturnType(source: FnType | undefined, target?: FnType): Type | undefined {
    const result = source?.returnType;
    return result === ANYTYPE && target && target.returnType !== ANYTYPE ? target.returnType : result;
  }

  private comptimeArgument(argument: TExpr, isComptime = false): TExpr | undefined {
    if (!isComptime && !this.requiresComptime(argument.type, argument.span)) return undefined;
    const fact = staticResultOf(argument);
    return fact ? known(argument.type, fact.value, argument.span) : undefined;
  }

  private readonly pendingBodies: (() => void)[] = [];
  /** How many analyses of calls that the compiler runs for their argument values are nested now. */
  private compileTimeAnalyses = 0;

  /** Compiles the bodies that waited for structs' fields. */
  protected compilePendingBodies(): void {
    while (this.pendingBodies.length > 0) (this.pendingBodies.shift() as () => void)();
  }

  private specializationKey(
    decl: Extract<Decl, { kind: 'fn' }>,
    types: readonly Type[],
    values: readonly (TExpr | undefined)[]
  ): string {
    return JSON.stringify([
      this.idOf(decl),
      types.map((type, index) => [
        this.idOf(type as object),
        values[index]?.known ? constantKey(values[index].value, () => this.spendCompilation()) : undefined,
      ]),
    ]);
  }

  private idOf(object: object): number {
    let id = this.instanceIds.get(object);
    if (id === undefined) {
      id = this.nextInstanceId++;
      this.instanceIds.set(object, id);
    }
    return id;
  }

  functionSignature(value: TExpr, span: Span): FnType {
    const type = value.type;
    if (type.kind === 'fn') return type;
    if (type.kind === 'pointer' && type.child.kind === 'fn') return type.child;
    return this.error(span, `関数が必要ですが、${typeName(type)} 型の値です。`);
  }

  /** The function a value calls, for library functions that take a function, such as `std.mem.sort`'s comparator. */
  functionOf(
    value: TExpr,
    span: Span
  ): { call: (frame: Frame, args: Value[]) => Value; params: readonly Type[]; returnType: Type } {
    this.checkMemoryOperand(value, span);
    this.analyzeFunction(value, span);
    const ref = value.value as unknown;
    if (value.known && (ref instanceof FnRef || (ref instanceof NativeFn && ref.signature))) {
      const instance = ref instanceof NativeFn ? callableNative(this, ref, span) : this.instantiate(ref, [], span);
      const original = ref instanceof FnRef ? this.declarationType(ref.decl, span) : ref.signature?.type;
      const signature = value.type === original ? instance : this.functionSignature(value, span);
      return {
        call: (frame, args) => this.invoke(instance, args, frame.nativeCallRow ?? span.row, frame),
        params: signature.params,
        returnType: signature.returnType,
      };
    }
    const type = value.type;
    const fnType =
      type.kind === 'fn' ? type : type.kind === 'pointer' && type.child.kind === 'fn' ? type.child : undefined;
    if (!fnType) return this.error(span, `関数が必要ですが、${typeName(type)} 型の値です。`);
    const evaluate = value.eval;
    return {
      call: (frame, args) => this.invoke((evaluate(frame) as FnValue).fn, args, frame.nativeCallRow ?? span.row, frame),
      params: fnType.params,
      returnType: fnType.returnType,
    };
  }

  private analyzeFunction(expression: TExpr, span: Span): void {
    const value = staticResultOf(expression)?.value;
    if (value instanceof FnValue) value.fn.analyze?.(this, span);
  }

  callFunction(fn: FunctionInstance, args: Value[], frame: Frame, callRow?: number): Value {
    return this.invoke(fn, args, callRow, frame);
  }

  private readonly libraryNamespaces = new WeakMap<SourceFile, WeakMap<Type, Namespace>>();

  libraryFunction(
    file: SourceFile,
    element: Type,
    name: string,
    params: readonly Type[],
    span: Span,
    options: LibraryFunctionOptions = {}
  ): FunctionInstance {
    let types = this.libraryNamespaces.get(file);
    if (!types) {
      types = new WeakMap();
      this.libraryNamespaces.set(file, types);
    }
    let namespace = types.get(element);
    if (!namespace) {
      namespace = { name: options.namespaceName ?? 'std.sort.block', internal: true, decls: new Map() };
      addDecls(namespace, file.members);
      namespace.decls.set('T', { kind: 'native', name: 'T', resolve: () => ({ type: TYPE, value: element }) });
      for (const [name, member] of Object.entries(options.members ?? {}))
        namespace.decls.set(name, { kind: 'native', name, resolve: () => member });
      types.set(element, namespace);
    }
    const decl = namespace.decls.get(name);
    if (decl?.kind !== 'fn') throw new Error(`Missing library function ${name}`);
    return this.instantiate(new FnRef(decl), params, span, options.args ?? []);
  }

  /** Runs a function in a new frame, as the call at `callRow` of the caller's frame. */
  protected invoke(
    fn: FunctionInstance,
    args: Value[],
    callRow: number | undefined,
    caller: Frame,
    argumentsHaveStorage = false
  ): Value {
    const { runtime: rt } = caller;
    rt.spend();
    rt.backwardBranch(callRow);
    if (fn.native) return copyForFrame(caller, fn.native(args, caller), fn.returnType);
    const body = fn.stagedBody ?? fn.body;
    if (!body) return panic('関数がまだ準備できていません。');
    const instance = fn.stagedBody ? compileTimeActivation(fn) : fn;
    const origin = caller.fn.internal ? caller.nativeCallRow : callRow;
    const result = rt.withFrame(
      instance,
      fn.internal ? undefined : (origin ?? callRow),
      fn.internal ? origin : undefined,
      (frame) => {
        for (const [index, slot] of fn.paramSlots.entries())
          frame.slots[slot] = argumentsHaveStorage ? args[index] : copyForFrame(frame, args[index], fn.params[index]);
        return body(frame);
      }
    );
    if (fn.isAtomic) rt.steps.completeAtomicCall();
    if (fn.returnType.kind === 'noreturn') panic(PANIC.noreturnReturned);
    return result;
  }

  protected receiverLocal(binding: LocalBinding): boolean {
    return binding.name === 'self';
  }

  protected jumpOut(kind: Jump['kind'], target: object, value: Value): never {
    throw new Jump(kind, target, value);
  }

  protected fnPointerType(type: FnType): Type {
    return pointerTo(type, true);
  }

  protected isTypeValue2(value: Value): boolean {
    return isType(value);
  }

  protected voidValue(): TExpr {
    return known(VOID, undefined, { row: 0, col: 0, endRow: 0 });
  }

  protected nativeFnType(): Type {
    return NATIVE_FN_TYPE;
  }

  protected pointerValue(value: Value): value is Pointer {
    return value instanceof Pointer;
  }
}

function compileTimeActivation(fn: FunctionInstance): FunctionInstance {
  const instance = new FunctionInstance(fn.name, fn.params, fn.returnType);
  instance.internal = fn.internal;
  instance.atCompileTime = true;
  instance.paramSlots = fn.paramSlots;
  instance.slotCount = fn.paramSlots.length;
  return instance;
}

function isTExpr(value: Expression | TExpr): value is TExpr {
  return 'eval' in value;
}

function isFnDecl(identity: object): identity is Extract<Decl, { kind: 'fn' }> {
  return 'kind' in identity && identity.kind === 'fn' && 'syntax' in identity;
}
