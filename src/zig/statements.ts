import { CompileError } from '../interpreter/diagnostics';
import { alignmentOperand, runtimeVariableType } from './admissibility';
import { valueSlots } from './allocation';
// code-gauge-allow-file duplicateLines -- Library types repeat the same shape of method on purpose, each over its own state.
import { checked, PANIC, panic } from './arith';
import { isDiscardName } from './ast';
import type { Capture, Expression, ExpressionOf, Label, Span, Statement, SwitchCase } from './ast';
import { activeUnionIndex, physicalUnion } from './bufferMemory';
import { CallCompiler, type FunctionCompilation, type InlineCallAnalysis } from './calls';
import { constantText } from './constantText';
import { enumLookup } from './enumLookup';
import { unwrapResult } from './expressions';
import { FunctionInstance } from './functions';
import { alignOf, hasValueDependentWrites, sizeOf } from './layout';
import { memorySpace } from './memoryAccounting';
import { MemoryFault } from './memoryFault';
import { type ComptimeTraceSink, type Frame, Jump, TRACE_REFERENCE_DEPTH, withHeldValues } from './runtime';
import {
  type AnalysisContext,
  copyForFrame,
  copyForStorage,
  errorSetIncludes,
  evaluateHeld,
  hasUndefinedMemory,
  known,
  knownLengthOf,
  type LocalBinding,
  newAnalysisContext,
  runtime,
  type Scope,
  staticResultOf,
  TerminalTypeOperand,
  type TExpr,
  UNASSIGNED,
  undefinedValue,
  valueEvaluators,
} from './semaBase';
import {
  arrayOf,
  BOOL,
  COMPTIME_INT,
  type EnumType,
  errorSetOf,
  type ErrorSetType,
  fitsInt,
  type IntType,
  isScalarType,
  maxInt,
  minInt,
  NORETURN,
  nullablePayloadType,
  pointerTo,
  type PointerType,
  primitiveType,
  projectedPointerType,
  type StructField,
  TYPE,
  type Type,
  typeName,
  U8,
  type UnionField,
  USIZE,
  VOID,
} from './types';
import { unavailableMessage, UnavailableOperation } from './unavailable';
import { payloadFacts, valueFactsOf } from './valueFacts';
import {
  arrayPointerView,
  Cell,
  compileTimeReadable,
  ErrorValue,
  isAllocated,
  NULL,
  optionalPayload,
  optionalSome,
  Pointer,
  requireAllocated,
  Slice,
  type Slots,
  storeInto,
  type Value,
  ZArray,
  type ZStruct,
  type ZUnion,
} from './values';

/** Runs a statement, returning the jump that leaves it, if any. */
export type Exec = (frame: Frame) => Jump | undefined;

/** A compiled statement, and whether it never completes normally. */
interface Stmt {
  exec: Exec;
  noreturn: boolean;
}

interface AssignmentPlace {
  kind: 'place';
  place: NonNullable<TExpr['place']>;
  type: Type;
  from: number;
  conditionalExit: boolean;
}

type AssignmentTarget = AssignmentPlace | { kind: 'terminal'; value: TExpr };
type Destructure = Extract<Statement, { kind: 'destructure' }>;
type DestructurePlaces = ReadonlyMap<Expression, AssignmentPlace>;
interface ComptimeDestructureDeclaration {
  declaration: NonNullable<Destructure['targets'][number]['declaration']>;
  value: TExpr;
}

interface DestructureAddress {
  address: TExpr;
  slot?: number;
}

type DestructurePreparation =
  | { kind: 'places'; places: DestructurePlaces; addresses: DestructureAddress[]; conditionalExit: boolean }
  | { kind: 'terminal'; value: TExpr };

interface FnContext {
  instance: FunctionInstance;
  returnType: Type;
  inferredErrors?: ErrorSetType;
  /** What a `return` jumps to. */
  readonly target: object;
  recordsSteps: boolean;
  targets: JumpTarget[];
  inlineCall?: InlineCallAnalysis;
  /** The name that a struct, enum, or union the function returns takes, as `main.List(i32)` for a generic one. */
  typeName?: string;
}

interface ComptimeTraceSite {
  fn: FunctionInstance;
  scope: Scope;
  steps: Exec[];
}

interface SwitchMatch {
  values: unknown[];
  ranges: [bigint, bigint][];
  isUnnamed: boolean;
}

interface ForOperand {
  rootType?: Type;
  lengthOf?: (frame: Frame, value: Value) => bigint;
  element: (value: Value, index: number, frame: Frame) => Value;
  evaluate: TExpr['eval'];
  type: Type;
  elementTypeAt?: (index: number) => Type;
  staticLength?: bigint;
  elementFact?: { value: Value };
  constantElement?: (index: number) => { value: Value } | undefined;
  loadType?: Type;
}

interface ForRange {
  kind: 'range';
  start: TExpr;
  end: TExpr | undefined;
}

type ForSource = ForRange | { kind: 'sequence'; value: TExpr };
type InlineElement = TExpr | (() => TExpr);

interface InlineWhileIteration {
  condition?: (frame: Frame) => void;
  body: Exec;
  continuation?: Exec;
  binding?: LocalBinding;
}

interface UnrolledOperands {
  slots: readonly number[];
  prepare: (frame: Frame) => void;
}

interface OperandExitScope {
  readonly targets: ReadonlySet<object>;
  readonly conditionDepth: number;
  readonly parent?: OperandExitScope;
  conditionalExit: boolean;
}

/** A block, loop, or switch that `break` and `continue` may leave. */
interface JumpTarget {
  readonly id: object;
  readonly scope: Scope;
  readonly conditionDepth: number;
  readonly label?: string;
  readonly kind: 'for' | 'while' | 'block' | 'switch';
  readonly resultType?: Type;
  /** The values that `break`s give, for the type of a labeled block or loop without a result type. */
  readonly breaks: BreakSite[];
  /** The type a labeled switch's `continue` gives a new operand of. */
  readonly operandType?: Type;
  broken: boolean;
  continued?: boolean;
  /** For an inline loop, the runtime-condition depth where it unrolls, which its `continue` must not be under more of. */
  readonly unrollDepth?: number;
}

interface BreakSite {
  value: TExpr;
  final?: TExpr;
}

interface LexicalDefer {
  statement: Extract<Statement, { kind: 'defer' }>;
  scope: Scope;
  exec?: Exec;
  unwoundAtCompileTime?: boolean;
}

export abstract class StatementCompiler extends CallCompiler {
  protected fn: FnContext | undefined;
  private slotCounter = 0;
  private destructureResults = new Map<Expression, () => TExpr>();
  private destructurePayloads = new Map<Expression, (value: TExpr) => TExpr>();
  private readonly deferScopes = new WeakMap<Scope, LexicalDefer[]>();
  private comptimeTraceSite?: ComptimeTraceSite;
  private comptimeDestructureWrites?: Set<LocalBinding>;
  private unrolledComptimeWrites?: Set<LocalBinding>;
  private operandExitScope?: OperandExitScope;

  override compile(expression: Expression, resultType?: Type): TExpr {
    const destructure = this.destructureResults.get(expression);
    let value: TExpr;
    try {
      value = destructure ? destructure() : super.compile(expression, resultType);
    } catch (error) {
      if (!(error instanceof TerminalTypeOperand)) throw error;
      value = error.operand;
    }
    return this.checkNativeArgument(expression, value);
  }

  protected override compileDeclValue(
    value: Expression,
    declared: Type | undefined,
    name: string,
    owner?: string
  ): TExpr {
    const compile = (): TExpr => super.compileDeclValue(value, declared, name, owner);
    return this.withInitializerContext(value, declared, compile);
  }

  private compileInitializer(value: Expression, type: Type): TExpr {
    return this.withInitializerContext(value, type, () => this.compileValueOperand(value, type));
  }

  private withInitializerContext(value: Expression, type: Type | undefined, compile: () => TExpr): TExpr {
    const target = type && unwrapResult(type);
    if (target?.kind !== 'array' && target?.kind !== 'struct' && target?.kind !== 'union') return compile();
    return this.withOrderedInitializers(value, false, compile);
  }

  private withOrderedInitializers(value: Expression, discard: boolean, compile: () => TExpr): TExpr {
    const operands = new Set<Expression>();
    collectOrderedInitializers(value, operands, () => this.spendCompilation(), discard);
    if (operands.size === 0) return compile();
    const previous = this.orderedInitializers;
    this.orderedInitializers = new Set([...(previous ?? []), ...operands]);
    try {
      return compile();
    } finally {
      this.orderedInitializers = previous;
    }
  }

  protected override destructuringPayload(expression: Expression): ((value: TExpr) => TExpr) | undefined {
    return this.destructurePayloads.get(expression);
  }

  /** The atomic annotations' rows, when the program is traced. */
  protected abstract readonly tracing: boolean;

  protected localSlot(): number {
    const fn = this.fn;
    if (!fn) return this.error({ row: 0, col: 0, endRow: 0 }, '関数の外では変数を宣言できません。');
    const slot = fn.instance.slotCount++;
    this.slotCounter++;
    return slot;
  }

  // Functions -------------------------------------------------------------------------------------------------------

  protected compileFunctionBody(compilation: FunctionCompilation): void {
    const { instance, syntax, comptimeArgs, inlineCall } = compilation;
    if (
      instance.atCompileTime &&
      !this.requiresComptime(compilation.returnType, syntax) &&
      syntax.params.every((_, index) => comptimeArgs[index]?.known)
    ) {
      instance.paramSlots = syntax.params.map((_, index) => index);
      instance.slotCount = instance.paramSlots.length;
      instance.stagedBody = (frame) => this.runCompileTimeFunction(compilation, frame);
      instance.state = 'compiled';
      return;
    }
    const { evalBranches } = this.context;
    this.separateAnalysis(() => {
      if (instance.atCompileTime || inlineCall) this.context.evalBranches = evalBranches;
      if (inlineCall) this.context.runtimeConditionDepth = inlineCall.conditionDepth;
      this.compileFunctionBodyAlone(compilation);
    });
  }

  private runCompileTimeFunction(compilation: FunctionCompilation, frame: Frame): Value {
    const branches = frame.runtime.branchCount;
    return this.analyzeCompileTimeCall(() =>
      this.separateAnalysis(() => {
        if (branches) this.context.evalBranches = branches;
        frame.fn.slotCount = 0;
        this.compileFunctionBodyAlone({ ...compilation, instance: frame.fn }, frame);
        return frame.fn.body?.(frame);
      })
    );
  }

  protected separateAnalysis<T>(run: () => T): T {
    return this.withFunctionAnalysis(undefined, newAnalysisContext(), run);
  }

  private withFunctionAnalysis<T>(currentFn: FnContext | undefined, analysis: AnalysisContext, run: () => T): T {
    const { fn, context } = this;
    this.fn = currentFn;
    this.context = analysis;
    try {
      return run();
    } finally {
      this.fn = fn;
      this.context = context;
    }
  }

  comptimeValue(compileCode: () => TExpr, span: Span): TExpr {
    const targets = this.fn?.targets ?? [];
    const saved = targets.map((target) => ({
      target,
      breaks: target.breaks.length,
      broken: target.broken,
      continued: target.continued,
    }));
    let jump: Jump;
    let destination: JumpTarget | undefined;
    try {
      return this.evaluateComptimeBlock(compileCode, span);
    } catch (error) {
      if (!(error instanceof Jump)) throw error;
      const target = saved.find((entry) => entry.target.id === error.target)?.target;
      if (!target) {
        const fn = this.fn;
        if (error.kind !== 'return' || !fn || fn.target !== error.target) throw error;
        this.checkComptimeReturn(fn, span);
      }
      jump = error;
      destination = target;
    } finally {
      // Analysis registers potential jumps, but the compile-time execution chooses which one actually leaves.
      for (const { target, breaks, broken, continued } of saved) {
        target.breaks.length = breaks;
        target.broken = broken;
        target.continued = continued;
      }
    }
    const transfer = destination
      ? this.comptimeJump(jump, destination, span)
      : runtime(
          NORETURN,
          () => {
            throw jump;
          },
          span
        );
    return { ...transfer, comptimeTransfer: transfer };
  }

  private evaluateComptimeBlock(compileCode: () => TExpr, span: Span): TExpr {
    const outer = this.fn;
    // Code outside a function, such as a container-level declaration's value, declares its locals in a frame of its own.
    const fn: FnContext = outer ?? {
      instance: new FunctionInstance('comptime', [], VOID),
      returnType: VOID,
      target: {},
      recordsSteps: false,
      targets: [],
    };
    const from = fn.instance.slotCount;
    const outerFrame = this.context.comptimeFrame;
    let frame: Frame | undefined;
    const create = (): Frame => this.createComptimeFrame(fn.instance, from);
    this.context.comptimeFrame ??= {
      get frame() {
        return (frame ??= create());
      },
      conditionDepth: this.context.runtimeConditionDepth,
    };
    this.fn = fn;
    this.context.comptimeDepth++;
    try {
      const compiled = compileCode();
      return compiled.known ? compiled : known(compiled.type, this.evaluateAtCompileTime(compiled), span);
    } finally {
      this.context.comptimeDepth--;
      this.context.comptimeFrame = outerFrame;
      this.fn = outer;
    }
  }

  private comptimeJump(jump: Jump, target: JumpTarget, span: Span): TExpr {
    if (!this.context.comptimeFrame) jump = this.unwindComptimeDefers(jump, target);
    if (jump.kind === 'continue') target.continued = true;
    if (jump.kind !== 'break')
      return runtime(
        NORETURN,
        () => {
          throw jump;
        },
        span
      );
    target.broken = true;
    const site: BreakSite = { value: known(jump.type ?? VOID, jump.value, span) };
    target.breaks.push(site);
    return runtime(
      NORETURN,
      (frame) => {
        const result = site.final ?? site.value;
        throw new Jump('break', jump.target, copyJumpValue(result)(frame), result.type, jump.defers);
      },
      span
    );
  }

  private unwindComptimeDefers(jump: Jump, target: JumpTarget): Jump {
    const unwound = new Set(jump.defers?.unwound);
    for (let scope: Scope | undefined = this.scope; scope && scope !== target.scope; scope = scope.parent) {
      const deferred = this.deferScopes.get(scope);
      if (!deferred) continue;
      for (let index = deferred.length - 1; index >= 0; index--) {
        const entry = deferred[index];
        const { statement } = entry;
        if (statement.isErrdefer || unwound.has(statement)) continue;
        this.comptimeValue(
          () => runtime(VOID, (frame) => void this.executeComptimeDefer(entry, frame), statement),
          statement
        );
        unwound.add(statement);
        entry.unwoundAtCompileTime = true;
      }
    }
    return unwound.size > 0
      ? new Jump(jump.kind, jump.target, jump.value, jump.type, { ...jump.defers, unwound })
      : jump;
  }

  /** Counts an iteration that `inline for` or `inline while` unrolls, against the evaluation quota. */
  private countUnrolledIteration(span: Span): void {
    if (++this.context.evalBranches.count > this.context.evalBranches.quota)
      this.error(
        span,
        `コンパイルのときの計算で、ループの繰り返しと関数の呼び出しが合わせて ${this.context.evalBranches.quota} 回を超えました（@setEvalBranchQuota で上限を上げられます）。`
      );
  }

  // code-gauge-allow functionNcss -- Keeps the analysis and the generated code of one construct together, as Zig's Sema does.
  // code-gauge-allow functionCognitiveComplexity -- Keeps the analysis and the generated code of one construct together, as Zig's Sema does.
  private compileFunctionBodyAlone(compilation: FunctionCompilation, activeFrame?: Frame): void {
    const { instance, syntax, namespace } = compilation;
    instance.state = 'compiling';
    instance.recordsSteps = this.tracing && !namespace.internal;
    const outerFn = this.fn;
    const comptimeArgs = compilation.comptimeArgs.flatMap((arg, index) =>
      arg?.known ? [constantText(arg.value, compilation.paramTypes[index], typeName)] : []
    );
    const fn: FnContext = {
      instance,
      returnType: compilation.returnType,
      inferredErrors: compilation.inferredErrors,
      target: {},
      recordsSteps: instance.recordsSteps,
      targets: [],
      inlineCall: compilation.inlineCall,
      typeName:
        unwrapResult(compilation.returnType).kind === 'type' && comptimeArgs.length === syntax.params.length
          ? `${namespace.name}.${syntax.name}(${comptimeArgs.join(',')})`
          : undefined,
    };
    this.fn = fn;
    const locals = new Map<string, LocalBinding>();
    const scope: Scope = {
      locals,
      parent: { namespace, parent: namespace.scope as Scope | undefined },
    };
    try {
      this.withScope(scope, () => {
        instance.paramSlots = syntax.params.map((param, index) => {
          const slot = this.localSlot();
          const type = compilation.paramTypes[index];
          if (!isDiscardName(param)) {
            const binding: LocalBinding = {
              kind: 'local',
              name: param.name,
              slot,
              type,
              isConst: true,
              known: compilation.comptimeArgs[index]?.known ?? false,
              value: compilation.comptimeArgs[index]?.value,
            };
            locals.set(param.name, binding);
            const isReceiver = compilation.isMethod && index === 0 && isSelfType(type, namespace);
            instance.locals.push({ name: param.name, slot, type, isReceiver });
          }
          return slot;
        });
        const frame = activeFrame ?? this.typeFunctionFrame(compilation);
        this.context.comptimeFrame = frame ? { frame, conditionDepth: 0 } : undefined;
        const body = this.blockStatements(syntax.body.statements, syntax.body, true);
        const payload =
          compilation.returnType.kind === 'error_union' ? compilation.returnType.payload : compilation.returnType;
        if (!body.noreturn && payload.kind !== 'void') {
          this.error(
            syntax.body,
            `関数「${syntax.name}」の最後に return がありません（${typeName(compilation.returnType)} 型の値を返してください）。`
          );
        }
        if (!body.noreturn) fn.inlineCall?.returns.push(known(compilation.returnType, undefined, syntax.body));
        instance.body = this.functionBodyEvaluator(fn, body.exec, frame);
      });
    } finally {
      this.fn = outerFn;
    }
    instance.state = 'compiled';
    if (compilation.inferredErrors) {
      compilation.inferredErrors.resolved = true;
      this.settleAbsorbedErrors(compilation.inferredErrors);
      this.errorNamesInOrder(compilation.inferredErrors);
    }
  }

  private functionBodyEvaluator(fn: FnContext, exec: Exec, frame: Frame | undefined): (activation: Frame) => Value {
    const execute = (activation: Frame): Value => {
      try {
        const completion = exec(activation);
        return completion?.kind === 'return' ? completion.value : undefined;
      } catch (error) {
        if (error instanceof Jump && error.target === fn.target) return error.value;
        throw error;
      }
    };
    const analysis = this.context;
    return frame ? () => this.withFunctionAnalysis(fn, analysis, () => execute(frame)) : execute;
  }

  private typeFunctionFrame(compilation: FunctionCompilation): Frame | undefined {
    const { instance, syntax, comptimeArgs } = compilation;
    if (!instance.atCompileTime || !this.requiresComptime(compilation.returnType, syntax)) return undefined;
    if (!instance.paramSlots.every((_, index) => comptimeArgs[index]?.known)) return undefined;
    const frame = this.createComptimeFrame(instance, 0);
    for (const [index, slot] of instance.paramSlots.entries())
      frame.slots[slot] = copyForStorage(comptimeArgs[index]?.value);
    return frame;
  }

  protected functionName(): string | undefined {
    return this.fn?.instance.name;
  }

  protected analyzedFunction(): FunctionInstance | undefined {
    return this.fn?.instance;
  }

  private currentFn(span: Span): FnContext {
    if (!this.fn) return this.error(span, 'この式は、関数の中でだけ書けます。');
    return this.fn;
  }

  /** The row whose step a statement records, when the program is traced. */
  private stepRow(span: Span): number | undefined {
    return this.fn?.recordsSteps ? span.row : undefined;
  }

  // Blocks ----------------------------------------------------------------------------------------------------------

  protected blockStatements(statements: readonly Statement[], span: Span, keepLocals = false): Stmt {
    const locals = new Map<string, LocalBinding>();
    const scope: Scope = { locals, parent: this.scope };
    return this.withScope(scope, () => {
      const compiled: Stmt[] = [];
      const steppingFrame = this.activeComptimeFrame();
      const initialDeferCount = steppingFrame?.defers.length;
      let noreturn = false;
      for (const statement of statements) {
        const stmt = steppingFrame ? this.comptimeStatement(statement, steppingFrame) : this.statement(statement);
        if (stmt) compiled.push(stmt);
        if (stmt?.noreturn) {
          noreturn = true;
          break;
        }
      }
      const deferDeclarations = this.deferScopes.get(scope) ?? [];
      const comptime = deferDeclarations.length > 0 && this.runsAtCompileTime(span);
      for (let index = deferDeclarations.length - 1; index >= 0; index--) {
        const deferred = deferDeclarations[index];
        if (comptime ? !noreturn || !deferred.unwoundAtCompileTime : !noreturn && !deferred.statement.isErrdefer)
          deferred.exec = steppingFrame
            ? (frame) => this.executeComptimeDefer(deferred, frame)
            : this.compileDefer(deferred);
      }
      const slots = keepLocals ? [] : [...locals.values()].map((binding) => binding.slot).filter((slot) => slot >= 0);
      const execs = compiled.map((stmt) => stmt.exec);
      const run = (frame: Frame): Jump | undefined => {
        for (const exec of execs) {
          const completion = exec(frame);
          if (completion) return completion;
        }
        return undefined;
      };
      const clear = (frame: Frame): void => {
        for (const slot of slots) frame.slots[slot] = UNASSIGNED;
      };
      if (deferDeclarations.length === 0) {
        if (slots.length === 0) return { exec: run, noreturn };
        return {
          exec: (frame) => {
            try {
              return run(frame);
            } finally {
              clear(frame);
            }
          },
          noreturn,
        };
      }
      const fnTarget = this.fn?.target;
      return {
        exec: (frame) => {
          const mark = initialDeferCount ?? frame.defers.length;
          try {
            let completion: Jump | undefined;
            try {
              completion = run(frame);
            } catch (error) {
              if (error instanceof Jump) runDefers(frame, mark, error, fnTarget);
              throw error;
            }
            runDefers(frame, mark, completion, fnTarget);
            return completion;
          } finally {
            clear(frame);
          }
        },
        noreturn,
      };
    });
  }

  private comptimeStatement(statement: Statement, frame: Frame): Stmt | undefined {
    let completion: Jump | undefined;
    try {
      const stmt = this.statement(statement);
      if (stmt.noreturn) return stmt;
      completion = this.runComptimeFrame(statement, () => stmt.exec(frame));
    } catch (error) {
      if (!(error instanceof Jump)) throw error;
      completion = error;
    }
    return completion && { exec: () => completion, noreturn: true };
  }

  private declareLocal(
    name: string,
    type: Type,
    isConst: boolean,
    value: TExpr,
    quotedName = false,
    alignment?: number
  ): LocalBinding {
    this.resolveStorage(type, value.span);
    const fact = staticResultOf(value);
    if ((!isConst || !fact) && !this.runsAtCompileTime(value.span)) {
      if (!isConst) runtimeVariableType(this, name, type, value.span, 'local');
      this.refuseComptimeVarReference(value, value.span);
    }
    const fn = this.currentFn(value.span);
    const slot = this.localSlot();
    const binding: LocalBinding = {
      kind: 'local',
      name,
      slot,
      type,
      isConst,
      knownLength: isConst ? value.knownLength : undefined,
      valueFacts: isConst ? valueFactsOf(value) : undefined,
      known: Boolean(isConst && fact),
      value: isConst ? fact?.value : undefined,
      alignment,
    };
    if (!isDiscardName({ name, quotedName })) {
      this.scope.locals?.set(name, binding);
      if (this.context.comptimeDepth === 0) fn.instance.locals.push({ name, slot, type, isReceiver: false });
    }
    return binding;
  }

  // Statements ------------------------------------------------------------------------------------------------------

  private statement(statement: Statement): Stmt {
    return this.withComptimeTraceSite(() => {
      try {
        return this.lowerStatement(statement);
      } catch (error) {
        if (!(error instanceof TerminalTypeOperand)) throw error;
        return this.valueStmt(error.operand);
      }
    });
  }

  private lowerStatement(statement: Statement): Stmt {
    switch (statement.kind) {
      case 'var': {
        return this.variableDeclaration(statement);
      }
      case 'destructure': {
        return this.destructureStatement(statement);
      }
      case 'expression': {
        return this.statementExpression(statement.expression, statement);
      }
      case 'defer': {
        return this.deferStatement(statement);
      }
      case 'comptime': {
        return this.explicitComptimeStatement(statement);
      }
    }
  }

  private explicitComptimeStatement(statement: Extract<Statement, { kind: 'comptime' }>): Stmt {
    const body = statement.body;
    const value = this.comptimeValue(() => {
      if (body.kind !== 'assign') return this.compile(body);
      const exec = this.statementExpression(body, statement).exec;
      return runtime(VOID, (frame) => void exec(frame), body);
    }, statement);
    if (value.type.kind !== 'void' && value.type.kind !== 'noreturn')
      return this.error(body, `${typeName(value.type)} 型の値を使っていません（捨てるときは _ = ... と書きます）。`);
    return this.valueStmt(value);
  }

  private destructureStatement(statement: Extract<Statement, { kind: 'destructure' }>): Stmt {
    const compiled = this.destructure(statement);
    const row = this.stepRow(statement);
    if (!this.tracing) return compiled;
    return {
      exec: (frame) => {
        const trace = frame.runtime.comptimeTrace;
        return trace ? trace.group(frame, statement, row, () => compiled.exec(frame)) : compiled.exec(frame);
      },
      noreturn: compiled.noreturn,
    };
  }

  private variableDeclaration(statement: Extract<Statement, { kind: 'var' }>): Stmt {
    if (statement.addressSpace)
      this.error(
        statement.addressSpace,
        `ローカル変数「${statement.name}」には、アドレス空間（addrspace）を指定できません。`
      );
    if (statement.isComptime) return this.comptimeVariable(statement);
    const declared = statement.type ? this.compileType(statement.type) : undefined;
    const valueSyntax = statement.value as Expression;
    const isUndefined = valueSyntax.kind === 'undefined';
    const initializer = this.compileDeclValue(valueSyntax, declared, statement.name, this.fn?.instance.name);
    if (initializer.type.kind === 'noreturn') return this.valueStmt(initializer);
    const value = declared ? this.coerce(initializer, declared, valueSyntax) : initializer;
    const type = value.type;
    const alignment = statement.alignment ? alignmentOperand(this, statement.alignment) : undefined;
    const binding = this.declareLocal(statement.name, type, statement.isConst, value, statement.quotedName, alignment);
    const { slot } = binding;
    const snapshot = this.traceComptimeReference(binding, statement);
    const evaluate = value.eval;
    const row = isUndefined ? undefined : this.stepRow(statement);
    const run = (frame: Frame): void => {
      const evaluated = evaluate(frame);
      frame.slots[slot] = copyForFrame(frame, snapshot ?? evaluated, type);
    };
    return { exec: this.simple(row, isObjectCreation(valueSyntax), run), noreturn: false };
  }

  /** `comptime var x = v;`, whose value the compiler holds and changes as it compiles the statements after it. */
  private comptimeVariable(statement: Extract<Statement, { kind: 'var' }>): Stmt {
    const value = this.comptimeValue(() => {
      const declared = statement.type ? this.compileType(statement.type) : undefined;
      const value = this.compileDeclValue(statement.value as Expression, declared, statement.name);
      return declared ? this.coerce(value, declared, statement.value as Expression) : value;
    }, statement);
    if (value.type.kind === 'noreturn') return this.valueStmt(value);
    const binding = this.declareComptimeLocal(statement, statement.isConst, value);
    const row = (statement.value as Expression).kind === 'undefined' ? undefined : this.stepRow(statement);
    return this.traceComptimeWrite(binding, statement, row);
  }

  private tracedComptimeDestructure(statement: Extract<Statement, { kind: 'destructure' }>): Stmt {
    const site = this.comptimeTraceSite;
    if (!site || this.comptimeDestructureWrites) return this.comptimeDestructure(statement);
    const writes = new Set<LocalBinding>();
    this.comptimeDestructureWrites = writes;
    try {
      const compiled = this.comptimeDestructure(statement);
      if (writes.size > 0) site.steps.push(this.traceComptimeWrites(writes, statement, this.stepRow(statement)).exec);
      return compiled;
    } finally {
      this.comptimeDestructureWrites = undefined;
    }
  }

  /** `comptime var a, var b = value;`: each declared target is a `comptime var` of its element. */
  private comptimeDestructure(statement: Destructure): Stmt {
    const initializer = unwrapParens(statement.value);
    const elements = initializer.kind === 'arrayInit' && !initializer.type ? initializer.elements : undefined;
    if (!elements && statement.targets.every((target) => !target.declaration)) {
      return this.valueStmt(
        this.comptimeValue(
          () => this.destructureResultValue(this.destructure({ ...statement, isComptime: false }), statement),
          statement
        )
      );
    }
    const declarations: ComptimeDestructureDeclaration[] = [];
    const result = this.comptimeValue(() => {
      const prepared = this.prepareDestructurePlaces(statement);
      if (prepared.kind === 'terminal') return prepared.value;
      const frame = this.context.comptimeFrame!.frame;
      return this.runComptimeFrame(statement, () =>
        this.executeDestructure(frame, prepared.addresses, () => {
          const values = elements ?? this.comptimeDestructureElements(statement);
          this.storeComptimeDestructure(statement, values, declarations, prepared.places);
          return known(VOID, undefined, statement);
        })
      );
    }, statement);
    if (result.type.kind !== 'noreturn')
      for (const { declaration, value } of declarations)
        this.declareComptimeLocal(declaration, declaration.isConst, value);
    return this.valueStmt(result);
  }

  private storeComptimeDestructure(
    statement: Destructure,
    elements: readonly Expression[],
    declarations: ComptimeDestructureDeclaration[],
    places: DestructurePlaces
  ): void {
    if (elements.length !== statement.targets.length)
      this.error(
        statement,
        `分割代入の数が合いません（${statement.targets.length} 個ですが、値は ${elements.length} 個です）。`
      );
    for (const [index, target] of statement.targets.entries()) {
      const element = elements[index];
      const { declaration } = target;
      if (declaration) {
        const type = declaration.type && this.compileType(declaration.type);
        const operand = this.compile(element, type);
        const value = type ? this.coerce(operand, type, element) : operand;
        const stored = value.known ? value : known(value.type, this.evaluateAtCompileTime(value), element);
        declarations.push({ declaration, value: stored });
        continue;
      }
      const destination = target.target as Expression;
      if (destination.kind === 'identifier' && isDiscardName(destination)) {
        this.evaluateAtCompileTime(this.compile(element));
        continue;
      }
      const store = this.destructureElementStore(destination, element, places.get(destination)!, true);
      this.evaluateAtCompileTime(this.destructureResultValue(store, element));
    }
  }

  private comptimeDestructureElements(statement: Destructure): Expression[] {
    const compiled = this.compile(statement.value);
    const value = compiled.known
      ? compiled
      : known(compiled.type, this.evaluateAtCompileTime(compiled), statement.value);
    const { type } = value;
    const fields = type.kind === 'struct' && type.isTuple ? this.structFields(type, statement) : undefined;
    const count = statement.targets.length;
    const length = type.kind === 'array' ? type.length : fields && BigInt(fields.length);
    if (length === undefined) this.error(statement, `${typeName(type)} 型の値は、分割して代入できません。`);
    if (length !== BigInt(count))
      this.error(statement, `分割代入の数が合いません（${count} 個ですが、値は ${length} 個です）。`);
    return statement.targets.map((target, index) => {
      const elementType = type.kind === 'array' ? type.child : fields![index].type;
      return {
        ...target,
        kind: 'compiled',
        expression: this.elementOf(value, index, elementType, type.kind === 'array', target),
      };
    });
  }

  /** A local that the compiler holds: a constant's known value, or the cell of a `comptime var`. */
  private declareComptimeLocal(
    declaration: { name: string; quotedName?: boolean; alignment?: Expression },
    isConst: boolean,
    value: TExpr
  ): LocalBinding {
    const { name } = declaration;
    const alignment = declaration.alignment ? alignmentOperand(this, declaration.alignment) : undefined;
    const isNamed = !isDiscardName(declaration);
    const fn = this.fn?.instance;
    const traced = isNamed && !isConst && fn?.recordsSteps && !fn.atCompileTime && this.context.comptimeDepth === 0;
    const slot = traced ? this.localSlot() : -1;
    const binding: LocalBinding = isConst
      ? { kind: 'local', name, slot, type: value.type, isConst: true, known: true, value: value.value, alignment }
      : {
          kind: 'local',
          name,
          slot,
          type: value.type,
          isConst: false,
          known: false,
          alignment,
          comptimeCell: { slots: [copyForStorage(value.value)], conditionDepth: this.context.runtimeConditionDepth },
        };
    if (isNamed) this.scope.locals?.set(name, binding);
    if (traced) {
      fn.locals.push({ name, slot, type: value.type, isReceiver: false });
      this.comptimeDestructureWrites?.add(binding);
    }
    return binding;
  }

  private destructure(statement: Destructure): Stmt {
    if (statement.isComptime) return this.tracedComptimeDestructure(statement);
    const prepared = this.prepareDestructurePlaces(statement);
    if (prepared.kind === 'terminal') {
      const { eval: evaluate } = prepared.value;
      return { exec: this.simple(this.stepRow(statement), false, (frame) => void evaluate(frame)), noreturn: true };
    }
    const { places, addresses, conditionalExit } = prepared;
    const lower = (): Stmt => this.lowerDestructure(statement, places);
    const continuation = conditionalExit ? this.underRuntimeCondition(lower) : lower();
    return addresses.length > 0
      ? {
          ...continuation,
          exec: (frame) => this.executeDestructure(frame, addresses, () => continuation.exec(frame)),
        }
      : continuation;
  }

  // code-gauge-allow functionNcss -- Keeps aggregate target analysis and generated assignment order together.
  // code-gauge-allow functionCognitiveComplexity -- Keeps aggregate target analysis and generated assignment order together.
  private lowerDestructure(statement: Destructure, places: DestructurePlaces): Stmt {
    const sequential = this.sequentialDestructure(statement, places);
    if (sequential) return sequential;
    const forwarded = this.forwardDestructureResult(statement, places);
    if (forwarded) return this.valueStmt(forwarded);
    const value = this.compileDestructureValue(statement, places);
    const type = value.type;
    if (type.kind === 'noreturn') return this.valueStmt(value);
    const count = statement.targets.length;
    let elementTypes: Type[];
    if (type.kind === 'struct' && type.isTuple) elementTypes = (type.fields ?? []).map((field) => field.type);
    else if (type.kind === 'array') {
      if (type.length !== BigInt(count))
        this.error(statement, `分割代入の数が合いません（${count} 個ですが、値は ${type.length} 個です）。`);
      elementTypes = Array.from({ length: count }, () => type.child);
    } else return this.error(statement, `${typeName(type)} 型の値は、分割して代入できません。`);
    if (elementTypes.length !== count) {
      this.error(statement, `分割代入の数が合いません（${count} 個ですが、値は ${elementTypes.length} 個です）。`);
    }
    const isArray = type.kind === 'array';
    const aggregateSlot = this.localSlot();
    const held = value.known ? value : runtime(type, (frame) => frame.slots[aggregateSlot], statement);
    const stores = statement.targets.map((target, index) => {
      const elementExpression = this.elementOf(held, index, elementTypes[index], isArray, statement);
      if (target.declaration) {
        const declared = target.declaration.type ? this.compileType(target.declaration.type) : undefined;
        return this.destructureDeclaration(
          target,
          declared ? this.coerce(elementExpression, declared, target) : elementExpression
        );
      }
      const destination = target.target as Expression;
      if (destination.kind === 'identifier' && isDiscardName(destination)) return () => {};
      return this.destructureElementStore(
        destination,
        { ...target, kind: 'compiled', expression: elementExpression },
        places.get(destination)!
      ).exec;
    });
    const evaluate = value.eval;
    const row = this.stepRow(statement);
    return {
      exec: this.simple(row, false, (frame) => {
        frame.slots[aggregateSlot] = copyForFrame(frame, evaluate(frame), type);
        try {
          for (const store of stores) store(frame);
        } finally {
          frame.slots[aggregateSlot] = UNASSIGNED;
        }
      }),
      noreturn: false,
    };
  }

  private compileDestructureValue(statement: Destructure, places: DestructurePlaces): TExpr {
    if (!statement.targets.some((target) => target.declaration?.type)) return this.compile(statement.value);
    const previous = this.destructureResults;
    this.destructureResults = new Map(previous);
    try {
      const types = statement.targets.map(({ declaration, target }) =>
        declaration?.type ? this.compileType(declaration.type) : target && places.get(target)?.type
      );
      for (const leaf of resultLocationLeaves(statement.value, () => this.spendCompilation(), {})) {
        if (leaf.kind === 'arrayInit' && !leaf.type)
          this.destructureResults.set(leaf, () => this.positionalTuple(leaf, (index) => types[index], true));
      }
      return this.compile(statement.value);
    } finally {
      this.destructureResults = previous;
    }
  }

  private prepareDestructurePlaces(statement: Destructure): DestructurePreparation {
    const places = new Map<Expression, AssignmentPlace>();
    const addresses: DestructureAddress[] = [];
    let conditionalExit = false;
    for (const { target } of statement.targets) {
      if (!target || (target.kind === 'identifier' && isDiscardName(target))) continue;
      const prepared = this.assignablePlace(target, conditionalExit);
      if (prepared.kind === 'terminal') {
        return {
          kind: 'terminal',
          value: this.completeWithTerminalOperand(
            statement,
            addresses.map(({ address }) => address),
            prepared.value
          ),
        };
      }
      conditionalExit = prepared.conditionalExit;
      const address = this.holdDestructureAddress(prepared, target);
      if (address) addresses.push(address);
      places.set(target, prepared);
    }
    return { kind: 'places', places, addresses, conditionalExit };
  }

  private holdDestructureAddress(prepared: AssignmentPlace, target: Expression): DestructureAddress | undefined {
    const { place, type } = prepared;
    if (place.comptimeVar && !this.readsComptimeVarLive()) {
      const address = place.address?.();
      const fixed = address && staticResultOf(address);
      if (!address || address.known || !(fixed?.value instanceof Pointer)) return undefined;
      prepared.place = { ...place, address: () => known(address.type, fixed.value, target) };
      return { address };
    }
    const addressType = place.pointerType ?? pointerTo(type, place.isConst);
    const slot = this.localSlot();
    prepared.place = {
      ...place,
      locate: (frame) => frame.slots[slot] as Pointer,
      address: () => runtime(addressType, (frame) => frame.slots[slot], target),
    };
    return { address: runtime(addressType, place.locate, target), slot };
  }

  private executeDestructure<T>(frame: Frame, addresses: readonly DestructureAddress[], run: () => T): T {
    const mark = frame.temporaries.length;
    try {
      for (const { address, slot } of addresses) {
        const pointer = address.eval(frame);
        if (slot === undefined) continue;
        frame.slots[slot] = pointer;
        frame.temporaries.push({ value: pointer, type: address.type });
      }
      return run();
    } finally {
      for (const { slot } of addresses) if (slot !== undefined) frame.slots[slot] = UNASSIGNED;
      frame.temporaries.length = mark;
    }
  }

  private forwardDestructureResult(statement: Destructure, places: DestructurePlaces): TExpr | undefined {
    if (statement.targets.some((target) => target.declaration)) return undefined;
    const payloads: Expression[] = [];
    const partialIfs: ExpressionOf<'if'>[] = [];
    const results = resultLocationLeaves(statement.value, () => this.spendCompilation(), { payloads, partialIfs });
    if (results.length <= 1 && results[0] === unwrapParens(statement.value)) return undefined;
    if (!results.some((result) => result.kind === 'arrayInit' && !result.type)) return undefined;
    const previous = this.destructureResults;
    const previousPayloads = this.destructurePayloads;
    this.destructureResults = new Map(previous);
    this.destructurePayloads = new Map(previousPayloads);
    try {
      for (const payload of payloads) {
        this.destructurePayloads.set(payload, (value) =>
          this.destructureResultValue(
            this.lowerDestructure(
              { ...statement, value: { ...value.span, kind: 'compiled', expression: value } },
              places
            ),
            value.span
          )
        );
      }
      for (const result of results) {
        const compileResult = (): TExpr => {
          this.destructureResults.delete(result);
          try {
            return this.destructureResultValue(this.lowerDestructure({ ...statement, value: result }, places), result);
          } finally {
            this.destructureResults.set(result, compileResult);
          }
        };
        this.destructureResults.set(result, compileResult);
      }
      for (const partialIf of partialIfs) {
        this.destructureResults.set(partialIf, () => this.ifCompiled(partialIf, VOID, false, true).value);
      }
      return this.compile(statement.value, VOID);
    } finally {
      this.destructureResults = previous;
      this.destructurePayloads = previousPayloads;
    }
  }

  private destructureResultValue(stmt: Stmt, span: Span): TExpr {
    return runtime(
      stmt.noreturn ? NORETURN : VOID,
      (frame) => {
        const jump = stmt.exec(frame);
        if (jump) throw jump;
        return;
      },
      span
    );
  }

  private sequentialDestructure(statement: Destructure, places: DestructurePlaces): Stmt | undefined {
    const value = unwrapParens(statement.value);
    if (value.kind !== 'arrayInit' || value.type) return undefined;
    if (value.elements.length !== statement.targets.length) {
      this.error(
        statement,
        `分割代入の数が合いません（${statement.targets.length} 個ですが、値は ${value.elements.length} 個です）。`
      );
    }
    const prepared: (Stmt | { target: Destructure['targets'][number]; value: TExpr })[] = [];
    let noreturn = false;
    for (const [index, target] of statement.targets.entries()) {
      const element = this.lowerDestructureElement(target, value.elements[index], places);
      prepared.push(element);
      if ('noreturn' in element && element.noreturn) {
        noreturn = true;
        break;
      }
    }
    const stores = prepared.map<Exec>((item) =>
      'exec' in item ? item.exec : this.destructureDeclaration(item.target, item.value)
    );
    return {
      exec: this.simple(this.stepRow(statement), false, (frame) => {
        for (const store of stores) {
          const jump = store(frame);
          if (jump) throw jump;
        }
      }),
      noreturn,
    };
  }

  private lowerDestructureElement(
    target: Destructure['targets'][number],
    element: Expression,
    places: DestructurePlaces
  ): Stmt | { target: Destructure['targets'][number]; value: TExpr } {
    if (target.declaration) {
      const declared = target.declaration.type ? this.compileType(target.declaration.type) : undefined;
      const value = declared ? this.compileValueOperand(element, declared) : this.compile(element);
      return value.type.kind === 'noreturn' ? this.valueStmt(value) : { target, value };
    }
    const destination = target.target as Expression;
    if (destination.kind === 'identifier' && isDiscardName(destination)) return this.valueStmt(this.compile(element));
    return this.destructureElementStore(destination, element, places.get(destination)!);
  }

  private destructureElementStore(
    target: Expression,
    element: Expression,
    place: AssignmentPlace,
    comptimeOnly = false
  ): Stmt {
    return this.assignment(
      { ...element, kind: 'assign', operator: '=', targets: [target], value: element },
      element,
      false,
      comptimeOnly,
      place
    );
  }

  private destructureDeclaration(
    target: Extract<Statement, { kind: 'destructure' }>['targets'][number],
    value: TExpr
  ): Exec {
    const declaration = target.declaration!;
    const binding = this.declareLocal(declaration.name, value.type, declaration.isConst, value, declaration.quotedName);
    return (frame) => {
      frame.slots[binding.slot] = copyForFrame(frame, value.eval(frame), value.type);
      return;
    };
  }

  private elementOf(value: TExpr, index: number, type: Type, isArray: boolean, span: Span): TExpr {
    if (value.known) {
      return known(type, isArray ? (value.value as ZArray).get(index) : (value.value as ZStruct).slots[index], span);
    }
    const evaluate = value.eval;
    return runtime(
      type,
      (frame) => {
        const aggregate = evaluate(frame);
        return isArray ? (aggregate as ZArray).get(index) : (aggregate as ZStruct).slots[index];
      },
      span
    );
  }

  private assignablePlace(target: Expression, afterConditionalExit = false): AssignmentTarget {
    const from = this.fn?.instance.slotCount ?? 0;
    const { result: expression, conditionalExit } = this.collectOperandExits(
      () => this.compileLocation(target),
      afterConditionalExit
    );
    if (expression.type.kind === 'noreturn') return { kind: 'terminal', value: expression };
    const place = expression.place;
    if (!place) return this.error(target, 'この式には代入できません。');
    if (place.isConst) {
      return this.error(
        target,
        expression.local ? `定数「${expression.local.name}」には代入できません。` : '定数には代入できません。'
      );
    }
    return { kind: 'place', place, type: expression.type, from, conditionalExit };
  }

  private deferStatement(statement: Extract<Statement, { kind: 'defer' }>): Stmt {
    this.currentFn(statement);
    const scope: Scope = { ...this.scope, locals: new Map(this.scope.locals) };
    const deferred: LexicalDefer = { statement, scope };
    const declarations = this.deferScopes.get(this.scope);
    if (declarations) declarations.push(deferred);
    else this.deferScopes.set(this.scope, [deferred]);
    const isErrdefer = statement.isErrdefer;
    return {
      exec: (frame) => {
        frame.defers.push({ isErrdefer, source: statement, run: (deferFrame) => void deferred.exec?.(deferFrame) });
        return;
      },
      noreturn: false,
    };
  }

  private compileDefer(deferred: LexicalDefer, staged = false): Exec {
    const { statement, scope } = deferred;
    const compile = (): Exec => this.statementExpression(statement.body, statement.body).exec;
    return this.withScope({ locals: new Map(), parent: scope }, () =>
      staged ? compile() : this.withUnstagedComptime(compile)
    );
  }

  private executeComptimeDefer(deferred: LexicalDefer, frame: Frame): Jump | undefined {
    const exec = this.compileDefer(deferred, true);
    return this.runComptimeFrame(deferred.statement, () => exec(frame));
  }

  // code-gauge-allow functionCognitiveComplexity -- The same exit walk checks defer ownership and decides whether errors trigger each action.
  private compileExitDefers(
    span: Span,
    stop: Scope | undefined,
    error: 'none' | 'always' | 'possible' = 'none'
  ): Jump['defers'] {
    if (this.runsAtCompileTime(span)) return undefined;
    let actions: Map<object, Exec> | undefined;
    for (let scope: Scope | undefined = this.scope; scope && scope !== stop && !scope.namespace; scope = scope.parent) {
      const entries = this.deferScopes.get(scope);
      if (!entries) continue;
      for (let index = entries.length - 1; index >= 0; index--) {
        const entry = entries[index];
        const { statement } = entry;
        if (statement.isErrdefer && error === 'none') continue;
        const compile = (): Exec => this.compileDefer(entry);
        const exec = statement.isErrdefer && error === 'possible' ? this.underRuntimeCondition(compile) : compile();
        (actions ??= new Map()).set(statement, exec);
      }
    }
    return actions && { actions };
  }

  /** Runs a simple statement and records its step, as `StepTracker.runStatement` decides. */
  private simple(row: number | undefined, onlyCalls: boolean | (() => boolean), run: (frame: Frame) => void): Exec {
    if (row === undefined) {
      return (frame) => {
        run(frame);
        return;
      };
    }
    return (frame) => {
      frame.runtime.steps.runStatement(row, onlyCalls, () => run(frame));
      return;
    };
  }

  private valueStmt(value: TExpr): Stmt {
    return { exec: this.valueExec(value), noreturn: value.type.kind === 'noreturn' };
  }

  private valueExec(value: TExpr): Exec {
    const evaluate = value.eval;
    return (frame) => {
      evaluate(frame);
      return;
    };
  }

  private statementExpression(expression: Expression, span: Span): Stmt {
    return this.withComptimeTraceSite(() => this.lowerStatementExpression(expression, span));
  }

  private lowerStatementExpression(expression: Expression, span: Span): Stmt {
    switch (expression.kind) {
      case 'if': {
        return this.ifStatement(expression);
      }
      case 'while': {
        return this.whileLoop(expression, undefined, true).stmt;
      }
      case 'for': {
        return this.forLoop(expression, undefined, true).stmt;
      }
      case 'switch': {
        return this.switchStatement(expression, undefined, true).stmt;
      }
      case 'block': {
        return this.blockStatement(expression, undefined, true).stmt;
      }
      case 'break':
      case 'continue':
      case 'return': {
        return this.jumpStatement(expression);
      }
      case 'assign': {
        return this.assignment(expression, span);
      }
      case 'paren': {
        return this.statementExpression(expression.operand, span);
      }
      default: {
        return this.expressionStatement(expression, span);
      }
    }
  }

  private expressionStatement(expression: Expression, span: Span): Stmt {
    const value = this.compile(expression);
    const type = value.type;
    this.rejectDiscardedError(type, expression);
    if (type.kind !== 'void' && type.kind !== 'noreturn') {
      this.error(expression, `${typeName(type)} 型の値を使っていません（捨てるときは _ = ... と書きます）。`);
    }
    const evaluate = value.eval;
    const row = this.stepRow(span);
    const onlyCalls = isCallOnly(expression);
    return {
      exec: this.simple(row, onlyCalls, (frame) => void evaluate(frame)),
      noreturn: type.kind === 'noreturn',
    };
  }

  // code-gauge-allow functionNcss -- Keeps the analysis and the generated code of one construct together, as Zig's Sema does.
  // code-gauge-allow functionCognitiveComplexity -- Target analysis, compile-time ownership, and emitted stores share the same place.
  private assignment(
    expression: ExpressionOf<'assign'>,
    span: Span,
    trace = true,
    comptimeOnly = false,
    prepared?: AssignmentPlace
  ): Stmt {
    const row = trace ? this.stepRow(span) : undefined;
    if (expression.targets.length !== 1) return this.error(expression, '書き方に誤りがあります。');
    const [target] = expression.targets;
    if (target.kind === 'identifier' && isDiscardName(target)) {
      const discarded = unwrapParens(expression.value);
      const value = this.withOrderedInitializers(discarded, true, () =>
        discarded.kind === 'catch' ? this.compileCatch(discarded, undefined, true) : this.compile(expression.value)
      );
      this.rejectDiscardedError(value.type, expression.value);
      // Zig does not load a variable that `_ = x;` discards, which a comptime block may name though x is a runtime one.
      const evaluate = discarded.kind === 'identifier' ? () => {} : value.eval;
      return {
        exec: this.simple(row, isCallOnly(expression.value), (frame) => void evaluate(frame)),
        noreturn: value.type.kind === 'noreturn',
      };
    }
    const result = prepared ?? this.assignablePlace(target);
    if (result.kind === 'terminal') {
      return {
        exec: this.simple(row, false, (frame) => void result.value.eval(frame)),
        noreturn: true,
      };
    }
    const { place, type, from, conditionalExit } = result;
    const owner = place.comptimeVar;
    if (comptimeOnly && !owner) this.error(target, 'comptime の分割代入で代入できるのは、comptime var か _ だけです。');
    if (owner) {
      this.refuseComptimeStoreUnderRuntimeCondition(owner, expression, conditionalExit);
      this.comptimeDestructureWrites?.add(owner);
      if (this.context.comptimeDepth === 0 && !this.fn?.instance.atCompileTime)
        return this.comptimeAssignment(expression, type, place, owner, from, row);
    }
    if (expression.operator === '=') {
      const anonymous = this.anonymousInitAssignment(expression.value, type, place);
      if (anonymous) return { exec: this.storeStep(anonymous.store, owner, span, row), noreturn: anonymous.noreturn };
      const value = this.compileInitializer(expression.value, type);
      this.refuseComptimeVarReference(value, expression.value);
      const evaluate = value.eval;
      const onlyCalls = isObjectCreation(expression.value);
      return {
        exec: this.storeStep(
          (frame) => {
            const pointer = place.locate(frame);
            withHeldValues(frame, [pointer], () => storeInto(pointer.target, pointer.index, evaluate(frame)), [
              pointerTo(type, place.isConst),
            ]);
            return pointer;
          },
          owner,
          span,
          row,
          onlyCalls
        ),
        noreturn: value.type.kind === 'noreturn',
      };
    }
    const operator = expression.operator.slice(0, -1);
    const locationSlot = this.localSlot();
    const current = runtime(type, (frame) => (frame.slots[locationSlot] as Pointer).load(), target);
    const combined = this.compoundValue(current, operator, expression.value, expression);
    const evaluate = combined.eval;
    return {
      exec: this.storeStep(
        (frame) => {
          const pointer = place.locate(frame);
          frame.slots[locationSlot] = pointer;
          try {
            storeInto(pointer.target, pointer.index, evaluate(frame));
          } finally {
            frame.slots[locationSlot] = UNASSIGNED;
          }
          return pointer;
        },
        owner,
        span,
        row
      ),
      noreturn: combined.type.kind === 'noreturn',
    };
  }

  private storeStep(
    store: (frame: Frame) => Pointer,
    owner: LocalBinding | undefined,
    span: Span,
    row: number | undefined,
    onlyCalls = false
  ): Exec {
    return this.simple(row, onlyCalls, (frame) => {
      const pointer = store(frame);
      frame.runtime.comptimeTrace?.store(frame, pointer, owner, span, row);
    });
  }

  /** Reads or writes compile-time storage directly, reporting what faults there as a compile error, as evaluation does. */
  private comptimeAccess<T>(span: Span, access: () => T): T {
    try {
      return access();
    } catch (error) {
      if (error instanceof UnavailableOperation) this.error(span, error.message);
      if (error instanceof MemoryFault) this.error(span, 'undefined のポインタは参照できません。');
      throw error;
    }
  }

  private comptimeAssignment(
    expression: ExpressionOf<'assign'>,
    type: Type,
    place: NonNullable<TExpr['place']>,
    owner: LocalBinding,
    from: number,
    row: number | undefined
  ): Stmt {
    const addressType = place.pointerType ?? pointerTo(type, place.isConst);
    const address = place.address?.();
    const exact = address && staticResultOf(address)?.value;
    const fixed = exact instanceof Pointer ? exact : undefined;
    const pointer =
      place.compileTimePointer ??
      fixed ??
      (this.evaluateAtCompileTime(runtime(addressType, place.locate, expression.targets[0]), from) as Pointer);
    const { value } = expression;
    const { result: stored, conditionalExit } = this.collectOperandExits(() =>
      expression.operator === '='
        ? this.compileInitializer(value, type)
        : this.compoundValue(
            known(
              type,
              this.comptimeAccess(expression, () => copyForStorage(pointer.load())),
              expression.targets[0]
            ),
            expression.operator.slice(0, -1),
            value,
            expression
          )
    );
    const evaluateAddress = fixed && address && !address.known ? address.eval : undefined;
    if (stored.type.kind === 'noreturn') {
      return {
        exec: this.simple(row, false, (frame) => {
          evaluateAddress?.(frame);
          stored.eval(frame);
        }),
        noreturn: true,
      };
    }
    this.refuseComptimeStoreUnderRuntimeCondition(owner, expression, conditionalExit);
    this.comptimeAccess(expression, () =>
      storeInto(pointer.target, pointer.index, this.requireComptimeOperand(stored, owner).value)
    );
    const trace = this.traceComptimeWrite(owner, expression, row);
    if (!evaluateAddress && stored.known) return trace;
    return {
      exec: (frame) => {
        evaluateAddress?.(frame);
        if (!stored.known) stored.eval(frame);
        return trace.exec(frame);
      },
      noreturn: false,
    };
  }

  protected compileMemoryWrite(
    span: Span,
    operands: readonly [TExpr, TExpr],
    access: { writesMemory: boolean; conditionalExit: boolean },
    write: (frame: Frame, values: Value[]) => void
  ): TExpr {
    const [destination, input] = operands;
    const evaluators = valueEvaluators(operands, false);
    const execute = runtime(
      VOID,
      (frame) => {
        write(frame, evaluateHeld(frame, evaluators));
        return;
      },
      span
    );
    if (!access.writesMemory) return execute;
    const owner = this.comptimeReferencedVarOf(destination);
    if (!owner) {
      this.refuseComptimeVarReference(input, input.span);
      return execute;
    }
    this.refuseComptimeStoreUnderRuntimeCondition(owner, span, access.conditionalExit);
    if (this.readsComptimeVarLive()) return execute;
    const values = operands.map((operand) => this.requireComptimeOperand(operand, owner).value);
    const { replay } = this.captureComptimeSteps(() => {
      const staged = runtime(
        VOID,
        (frame) => {
          write(frame, values);
          return;
        },
        span
      );
      this.evaluateAtCompileTime(staged);
    });
    if (!replay) return this.combine(operands, VOID, () => {}, span);
    return runtime(
      VOID,
      (frame) => {
        evaluateHeld(frame, evaluators);
        replay(frame);
      },
      span
    );
  }

  protected collectOperandExits<T>(
    lower: () => T,
    afterConditionalExit = false
  ): { result: T; conditionalExit: boolean } {
    if (afterConditionalExit) return { result: this.underRuntimeCondition(lower), conditionalExit: true };
    const fn = this.fn;
    if (!fn?.targets.length) return { result: lower(), conditionalExit: false };
    const scope: OperandExitScope = {
      targets: new Set(fn.targets.map((target) => target.id)),
      conditionDepth: this.context.runtimeConditionDepth,
      parent: this.operandExitScope,
      conditionalExit: false,
    };
    this.operandExitScope = scope;
    try {
      return { result: lower(), conditionalExit: scope.conditionalExit };
    } finally {
      this.operandExitScope = scope.parent;
    }
  }

  private recordOperandExit(target: JumpTarget, kind: 'break' | 'continue'): void {
    if (target.kind === 'for' || (target.kind === 'while' && kind === 'break')) return;
    const depth = this.context.runtimeConditionDepth;
    for (let scope = this.operandExitScope; scope; scope = scope.parent) {
      if (depth > scope.conditionDepth && scope.targets.has(target.id)) scope.conditionalExit = true;
    }
  }

  private withComptimeTraceSite(lower: () => Stmt): Stmt {
    const fn = this.fn;
    if (!fn?.instance.recordsSteps || fn.instance.atCompileTime || this.context.comptimeDepth > 0) return lower();
    const outer = this.comptimeTraceSite;
    const steps: Exec[] = [];
    this.comptimeTraceSite = { fn: fn.instance, scope: this.scope, steps };
    try {
      const statement = lower();
      if (steps.length === 0) return statement;
      return {
        exec: (frame) => {
          for (const step of steps) step(frame);
          return statement.exec(frame);
        },
        noreturn: statement.noreturn,
      };
    } finally {
      this.comptimeTraceSite = outer;
    }
  }

  private captureComptimeSteps<T>(lower: () => T): { result: T; replay?: (frame: Frame) => void } {
    const steps = this.comptimeTraceSite?.steps;
    const start = steps?.length ?? 0;
    const result = lower();
    const captured = steps && steps.length > start ? steps.splice(start) : undefined;
    return {
      result,
      replay: captured
        ? (frame) => {
            for (const step of captured) step(frame);
          }
        : undefined,
    };
  }

  protected captureInlineWrites<T>(span: Span, lower: () => T): { result: T; replay?: (frame: Frame) => void } {
    if (!this.comptimeTraceSite) return { result: lower() };
    const writes = new Set<LocalBinding>();
    const result = this.withUnrolledComptimeWrites(lower, writes);
    return {
      result,
      replay: writes.size > 0 ? this.traceComptimeWrites(writes, span, this.stepRow(span)).exec : undefined,
    };
  }

  private withUnrolledComptimeWrites<T>(lower: () => T, tracked?: Set<LocalBinding>): T {
    if (!this.comptimeTraceSite) return lower();
    const outer = this.unrolledComptimeWrites;
    const writes = tracked ?? new Set<LocalBinding>();
    this.unrolledComptimeWrites = writes;
    try {
      return lower();
    } finally {
      this.unrolledComptimeWrites = outer;
      if (outer) for (const owner of writes) outer.add(owner);
    }
  }

  protected createComptimeTraceSink(): ComptimeTraceSink | undefined {
    const site = this.comptimeTraceSite;
    if (!site) return undefined;
    let group: Set<LocalBinding> | undefined;
    const record = (owners: ReadonlySet<LocalBinding>, frame: Frame, span: Span, row: number | undefined): void => {
      const sourceRow = comptimeTraceRow(frame, site, row);
      site.steps.push(this.traceComptimeWrites(owners, span, sourceRow, site.scope).exec);
    };
    return {
      store: (frame, pointer, owner, span, row) => {
        const changed = owner ?? this.comptimeReferenceOwner(pointer);
        if (!changed) return;
        const writes = this.comptimeDestructureWrites ?? group;
        if (writes) writes.add(changed);
        else record(new Set([changed]), frame, span, row);
      },
      group: (frame, span, row, run) => {
        if (group || this.comptimeDestructureWrites) return run();
        const writes = new Set<LocalBinding>();
        group = writes;
        try {
          return run();
        } finally {
          group = undefined;
          if (writes.size > 0) record(writes, frame, span, row);
        }
      },
    };
  }

  private traceComptimeWrite(owner: LocalBinding, span: Span, row: number | undefined): Stmt {
    if (
      !owner.comptimeCell ||
      !this.fn?.instance.recordsSteps ||
      this.fn.instance.atCompileTime ||
      this.comptimeDestructureWrites
    )
      return { exec: () => {}, noreturn: false };
    return this.traceComptimeWrites(new Set([owner]), span, row);
  }

  // code-gauge-allow functionCognitiveComplexity -- Owner snapshots and their visible aliases are collected for the same source step.
  private traceComptimeWrites(
    owners: ReadonlySet<LocalBinding>,
    span: Span,
    row: number | undefined,
    initialScope = this.scope
  ): Stmt {
    const unrolled = this.unrolledComptimeWrites;
    if (unrolled && unrolled !== owners) for (const owner of owners) unrolled.add(owner);
    const snapshots: { slot: number; value: Value }[] = [];
    for (let scope: Scope | undefined = initialScope; scope && !scope.namespace; scope = scope.parent) {
      for (const binding of scope.locals?.values() ?? []) {
        this.spendCompilation();
        const { slot, type, comptimeCell } = binding;
        if (slot < 0) continue;
        if (comptimeCell && owners.has(binding)) {
          const value =
            this.traceComptimeReference(binding, span) ?? this.copyForCompilation(comptimeCell.slots[0], type, span);
          snapshots.push({ slot, value });
          continue;
        }
        const value = this.traceComptimeReference(binding, span, owners);
        if (value !== undefined) snapshots.push({ slot, value });
      }
    }
    if (snapshots.length === 0) return { exec: () => {}, noreturn: false };
    return {
      exec: this.simple(row, false, (frame) => {
        for (const { slot, value } of snapshots) frame.slots[slot] = value;
      }),
      noreturn: false,
    };
  }

  /** A `comptime` block inside a runtime branch still stores under the branch's condition, which Zig refuses. */
  private refuseComptimeStoreUnderRuntimeCondition(
    variable: LocalBinding,
    span: Span,
    conditionalOperand = false
  ): void {
    const cell = variable.comptimeCell;
    const conditionDepth = this.context.runtimeConditionDepth + Number(conditionalOperand);
    if (!cell || this.fn?.instance.atCompileTime || conditionDepth <= cell.conditionDepth) return;
    if (this.context.comptimeFrame && cell.conditionDepth >= this.context.comptimeFrame.conditionDepth) return;
    // A function whose result exists only at compile time runs its loops then, which the grader analyzes only once.
    if (this.context.comptimeDepth === 0 && this.runsAtCompileTime(span))
      this.error(span, unavailableMessage('syntax:comptimeVarInComptimeLoop'));
    this.error(span, `comptime var「${variable.name}」への代入が、実行時に決まる条件の中にあります。`);
  }

  /** The operand of a store into a `comptime var`, which, analyzed where the assignment stands, must be known then. */
  private requireComptimeOperand(operand: TExpr, variable: LocalBinding): { value: Value } {
    return (
      staticResultOf(operand) ??
      this.error(operand.span, `実行時に決まる値は、comptime var「${variable.name}」には入れられません。`)
    );
  }

  private rejectDiscardedError(type: Type, span: Span): void {
    if (type.kind === 'error_union' || type.kind === 'error_set')
      this.error(span, 'エラーを無視しています。try・catch・if で受け取ってください。');
  }

  /**
   * The new value of `target op= value`. Zig coerces the right operand to the target's type, except for shifts, whose
   * amount has its own type.
   */
  private compoundValue(current: TExpr, operator: string, value: Expression, span: Span): TExpr {
    const operandType = compoundOperandType(current.type, operator);
    const right = operandType
      ? {
          ...value,
          kind: 'compiled' as const,
          expression: this.compileValueOperand(value, operandType),
        }
      : value;
    const synthetic: ExpressionOf<'binary'> = {
      ...span,
      kind: 'binary',
      operator: operator as ExpressionOf<'binary'>['operator'],
      left: { ...current.span, kind: 'compiled', expression: current },
      right,
    };
    const type = current.type;
    const result =
      type.kind === 'pointer' && (type.size === 'many' || type.size === 'c')
        ? this.pointerArithmetic(current, synthetic, true)
        : this.compile(synthetic, type);
    return result.type.kind === 'noreturn' ? result : this.coerce(result, type, span);
  }

  /**
   * `x = .{ ... }` writes each field or element into `x` in turn, as Zig's result locations do, so that later fields see
   * the earlier ones' new values; nested anonymous literals write into the nested fields the same way.
   */
  private anonymousInitAssignment(
    value: Expression,
    type: Type,
    place: NonNullable<TExpr['place']>
  ): { store: (frame: Frame) => Pointer; noreturn: boolean } | undefined {
    const store = this.resultLocationStore(value, type);
    if (!store) return undefined;
    const locate = place.locate;
    return {
      noreturn: store.noreturn,
      store: (frame) => {
        const pointer = locate(frame);
        // The literal writes into the destination in place, which must be an access to allocated storage.
        requireAllocated(pointer.target, pointer.index);
        withHeldValues(frame, [pointer], () => store.exec(frame, pointer.target, pointer.index), [
          pointerTo(type, place.isConst),
        ]);
        return pointer;
      },
    };
  }

  /** The code that writes an anonymous literal into the value at `holder.slots[index]`, or undefined for other values. */
  private resultLocationStore(value: Expression, type: Type, unionPayload = false): ResultStore | undefined {
    value = unwrapParens(value);
    if (
      value.kind === 'structInit' &&
      !value.type &&
      type.kind === 'struct' &&
      !type.isTuple &&
      value.fields.length > 0
    ) {
      return this.fieldStores(value, type, unionPayload);
    }
    if (
      value.kind === 'arrayInit' &&
      !value.type &&
      (type.kind === 'array' || (type.kind === 'struct' && type.isTuple))
    ) {
      return this.positionalResultStore(value, type, unionPayload);
    }
    if (value.kind === 'structInit' && !value.type && type.kind === 'union' && value.fields.length === 1) {
      return this.unionStore(value, type);
    }
    if (type.kind === 'optional') return this.optionalStore(value, type, unionPayload);
    if (type.kind === 'error_union') return this.errorUnionStore(value, type, unionPayload);
    return undefined;
  }

  private positionalResultStore(
    value: ExpressionOf<'arrayInit'>,
    type: Extract<Type, { kind: 'array' | 'struct' }>,
    unionPayload: boolean
  ): ResultStore {
    const array = type.kind === 'array' ? type : undefined;
    const tupleFields = type.kind === 'struct' ? this.structFields(type, value) : [];
    const length = array?.length ?? BigInt(tupleFields.length);
    if (BigInt(value.elements.length) !== length) {
      this.error(value, `配列の長さが合いません（${length} 個が必要ですが、${value.elements.length} 個です）。`);
    }
    const stores: ResultStore[] = [];
    for (const [index, element] of value.elements.entries()) {
      const store = array
        ? this.slotStore(element, array.child, unionPayload)
        : this.fieldStore(element, tupleFields[index], unionPayload);
      stores.push(store);
      if (store.noreturn) break;
    }
    const noreturn = stores.at(-1)?.noreturn ?? false;
    if (!noreturn && array?.sentinel !== undefined) {
      stores.push(this.valueStore(array.child, known(array.child, array.sentinel.value, value), unionPayload));
    }
    return {
      noreturn,
      exec: (frame, holder, index) => {
        const aggregate = holder.slots[index] as ZArray | ZStruct;
        const offset = aggregate instanceof ZArray ? aggregate.offset : 0;
        for (const [position, store] of stores.entries()) store.exec(frame, aggregate, offset + position);
      },
    };
  }

  private errorUnionStore(
    value: Expression,
    type: Extract<Type, { kind: 'error_union' }>,
    unionPayload: boolean
  ): ResultStore | undefined {
    const inner = this.resultLocationStore(value, type.payload, unionPayload);
    if (!inner) return undefined;
    const project = this.errorUnionPayloadPointer(type, value);
    return {
      noreturn: inner.noreturn,
      exec: (frame, holder, index) => {
        const current = holder.slots[index];
        if (current === undefined || current instanceof ErrorValue)
          this.activateResultPayload(frame, holder, index, type);
        const payload = project(new Pointer(holder, index));
        inner.exec(frame, payload.target, payload.index);
      },
    };
  }

  private optionalStore(
    value: Expression,
    type: Extract<Type, { kind: 'optional' }>,
    unionPayload: boolean
  ): ResultStore | undefined {
    const inner = this.resultLocationStore(value, type.child, unionPayload);
    if (!inner) return undefined;
    return {
      noreturn: inner.noreturn,
      exec: (frame, holder, index) => {
        if (holder.slots[index] === NULL) this.activateResultPayload(frame, holder, index, type);
        const payload = this.optionalPayloadPointer(new Pointer(holder, index), type.child);
        inner.exec(frame, payload.target, payload.index);
      },
    };
  }

  private activateResultPayload(
    frame: Frame,
    holder: Slots,
    index: number,
    type: Extract<Type, { kind: 'optional' | 'error_union' }>
  ): void {
    const backing = memorySpace().typedViews.get(holder.slots);
    if (backing) {
      backing.memory.activatePayload(type, backing.offset(index));
      return;
    }
    const retained =
      type.kind === 'optional' ? Pointer.optionalProjection(holder, index) : Pointer.errorProjection(holder, index);
    if (retained) {
      holder.slots[index] = retained.presentValue();
      return;
    }
    const child = type.kind === 'optional' ? type.child : type.payload;
    const slots = child.kind === 'optional' ? 0 : valueSlots(child);
    frame.runtime.reserveStorage(slots);
    frame.runtime.spend(slots);
    const fresh = child.kind === 'optional' ? NULL : undefinedValue(child);
    holder.slots[index] = type.kind === 'optional' ? optionalSome(fresh, child) : fresh;
  }

  private fieldStores(
    value: ExpressionOf<'structInit'>,
    type: Extract<Type, { kind: 'struct' }>,
    unionPayload: boolean
  ): ResultStore {
    const stores: { position: number; store: ResultStore }[] = [];
    for (const { position, field, value: initializer } of this.structInitializerPlan(value, type)) {
      const store = initializer
        ? this.fieldStore(initializer, field, unionPayload)
        : this.valueStore(field.type, known(field.type, field.defaultValue, value), unionPayload);
      stores.push({ position, store });
      if (store.noreturn) break;
    }
    return {
      noreturn: stores.at(-1)?.store.noreturn ?? false,
      exec: (frame, holder, index) => {
        const struct = holder.slots[index] as ZStruct;
        for (const { position, store } of stores) store.exec(frame, struct, position);
      },
    };
  }

  /** Stores a field's initializer, which a comptime field accepts only when it is the field's own value. */
  private fieldStore(initializer: Expression, field: StructField, unionPayload: boolean): ResultStore {
    if (!field.comptimeValue) return this.slotStore(initializer, field.type, unionPayload);
    const compiled = this.compileValueOperand(initializer, field.type);
    if (compiled.type.kind !== 'noreturn') this.checkComptimeField(compiled, field, initializer);
    return this.valueStore(field.type, compiled, unionPayload);
  }

  /** `u = .{ .a = ... }` makes `a` the active field first, so the value sees the new tag, as Zig's result location does. */
  private unionStore(value: ExpressionOf<'structInit'>, type: Extract<Type, { kind: 'union' }>): ResultStore {
    const [init] = value.fields;
    const fields = this.unionFields(type);
    const tag = this.fieldIndexes(fields).get(init.name);
    if (tag === undefined)
      return this.error(init, `${typeName(type)} 型には、フィールド「${init.name}」がありません。`);
    const fieldType = fields[tag].type;
    const slots = sizeOf(fieldType) === 0 ? 0 : valueSlots(fieldType);
    const retainBytes = !this.requiresComptime(type, value);
    const needsRegion = retainBytes && hasValueDependentWrites(fieldType, () => this.spendCompilation());
    const store = this.slotStore(init.value, fieldType, needsRegion);
    const exec: ResultStore['exec'] = (frame, holder, index) => {
      const union = holder.slots[index] as ZUnion;
      const changed = union.tag !== tag;
      if ((changed || needsRegion) && retainBytes) this.retainUnionPayload(type, union, frame, needsRegion);
      const initialize = changed && !union.fieldView;
      let payload: Value;
      if (initialize) {
        frame.runtime.reserveStorage(slots);
        frame.runtime.spend(slots);
        payload = undefinedValue(fieldType);
      }
      union.tag = tag;
      if (initialize) union.slots[0] = payload;
      store.exec(frame, union, 0);
      union.payloadInitialized = true;
    };
    return { noreturn: store.noreturn, exec };
  }

  private retainUnionPayload(
    type: Extract<Type, { kind: 'union' }>,
    union: ZUnion,
    frame: Frame,
    needsRegion: boolean
  ): void {
    if (union.fieldView || !union.payloadInitialized) return;
    if (needsRegion) {
      physicalUnion(type, union);
      return;
    }
    const field = type.fields![union.tag].type;
    if (sizeOf(field) === 0) return;
    if (union.retainedPayloads?.values.has(union.tag) && hasValueDependentWrites(field, () => frame.runtime.spend())) {
      physicalUnion(type, union);
    } else {
      union.retainPayload(type);
    }
  }

  /** The code that writes a field's or element's value: in place for a nested anonymous literal, else as a whole. */
  private slotStore(value: Expression, type: Type, unionPayload: boolean): ResultStore {
    return (
      this.resultLocationStore(value, type, unionPayload) ??
      this.valueStore(type, this.compileInitializer(value, type), unionPayload)
    );
  }

  private valueStore(type: Type, value: TExpr, unionPayload: boolean): ResultStore {
    const evaluate = value.eval;
    if (value.type.kind === 'noreturn') return { exec: (frame) => void evaluate(frame), noreturn: true };
    this.refuseComptimeVarReference(value, value.span);
    if (!unionPayload || type.kind === 'union' || !hasValueDependentWrites(type, () => this.spendCompilation()))
      return { exec: (frame, holder, index) => storeInto(holder, index, evaluate(frame)), noreturn: false };
    const locate = value.place?.locate;
    const exec: ResultStore['exec'] = (frame, holder, index) => {
      const space = memorySpace();
      const target = space.typedViews.get(holder.slots);
      if (!target) return storeInto(holder, index, evaluate(frame));
      const source = locate?.(frame);
      const backing = source && space.pointerRegion(source);
      const offset = target.offset(index);
      if (backing) {
        backing.memory.copyPayloadTo(type, backing.offset, target.memory, offset);
        return;
      }
      const evaluated = source ? source.load() : evaluate(frame);
      target.memory.writeWholePayload(type, offset, copyForFrame(frame, evaluated, type));
    };
    return { noreturn: false, exec };
  }

  // Jumps -------------------------------------------------------------------------------------------------------------

  private findTarget(label: Label | undefined, kind: 'break' | 'continue', span: Span): JumpTarget {
    const fn = this.currentFn(span);
    for (let index = fn.targets.length - 1; index >= 0; index--) {
      const target = fn.targets[index];
      if (label) {
        if (target.label === label.name) return target;
      } else if (target.kind === 'for' || target.kind === 'while') {
        return target;
      }
    }
    return this.error(span, kind === 'break' ? 'break の行き先がありません。' : 'continue の行き先がありません。');
  }

  private jumpStatement(expression: ExpressionOf<'break' | 'continue' | 'return'>): Stmt {
    const make = this.jumpMaker(expression);
    return { exec: (frame) => make(frame), noreturn: true };
  }

  /** The code of a jump: it computes the jump's value and gives the Jump that leaves its target. */
  // code-gauge-allow functionNcss -- The same resolved destination determines the completion kind and defer handling.
  private jumpMaker(expression: ExpressionOf<'break' | 'continue' | 'return'>): (frame: Frame) => Jump {
    if (expression.kind === 'return') {
      return this.returnMaker(expression);
    }
    const target = this.findTarget(expression.label, expression.kind, expression);
    const { id } = target;
    this.recordOperandExit(target, expression.kind);
    if (expression.kind === 'continue') {
      // An inline loop decides each iteration while it unrolls, so a runtime condition cannot choose to continue it.
      if (target.unrollDepth !== undefined && this.context.runtimeConditionDepth > target.unrollDepth)
        this.error(expression, 'inline のループの continue が、実行時に決まる条件の中にあります。');
      target.continued = true;
      if (target.kind === 'switch') {
        const operand = this.coerce(
          this.compile(expression.value as Expression, target.operandType),
          target.operandType as Type,
          expression
        );
        const evaluate = copyJumpValue(operand);
        const defers = this.compileExitDefers(expression, target.scope);
        return (frame) => new Jump('continue', id, evaluate(frame), operand.type, defers);
      }
      const defers = this.compileExitDefers(expression, target.scope);
      return () => new Jump('continue', id, undefined, undefined, defers);
    }
    target.broken = true;
    if (!expression.value) {
      const site: BreakSite = { value: known(VOID, undefined, expression) };
      target.breaks.push(site);
      if (
        target.resultType &&
        target.resultType.kind !== 'void' &&
        (target.kind === 'block' || target.kind === 'switch')
      ) {
        this.coerce(site.value, target.resultType, expression);
      }
      const defers = this.compileExitDefers(expression, target.scope);
      return () => new Jump('break', id, undefined, undefined, defers);
    }
    const value = this.compile(expression.value, target.resultType);
    const site: BreakSite = {
      value: target.resultType ? this.coerce(value, target.resultType, expression.value) : value,
    };
    if (this.context.runtimeConditionDepth > target.conditionDepth)
      this.refuseComptimeVarReference(site.value, expression.value);
    target.breaks.push(site);
    if (target.resultType) site.final = site.value;
    const defers = this.compileExitDefers(expression, target.scope);
    return (frame) =>
      new Jump('break', id, copyJumpValue(site.final ?? site.value)(frame), (site.final ?? site.value).type, defers);
  }

  private returnMaker(expression: ExpressionOf<'return'>): (frame: Frame) => Jump {
    const fn = this.currentFn(expression);
    if (this.context.comptimeDepth > 0) this.checkComptimeReturn(fn, expression);
    const { target, returnType, inlineCall } = fn;
    // A type function names the container it returns after its call, as `main.List(i32)`, under `!` and `?` too.
    const payload = unwrapResult(returnType);
    if (expression.value?.kind === 'container' && fn.typeName && payload.kind === 'type') {
      const type = known(TYPE, this.containerType(expression.value, fn.typeName), expression.value);
      const value = this.coerce(type, returnType, expression.value);
      const evaluate = value.eval;
      const defers = this.compileExitDefers(expression, undefined);
      return (frame) => new Jump('return', target, evaluate(frame), value.type, defers);
    }
    if (!expression.value) {
      const payload = returnType.kind === 'error_union' ? returnType.payload : returnType;
      if (payload.kind !== 'void') this.error(expression, `${typeName(returnType)} 型の値を返してください。`);
      inlineCall?.returns.push(known(returnType, undefined, expression));
      const defers = this.compileExitDefers(expression, undefined);
      return () => new Jump('return', target, undefined, undefined, defers);
    }
    const returned = expression.value;
    const operand = this.withInitializerContext(returned, returnType, () => this.compile(returned, returnType));
    this.recordErrors(operand.type, operand);
    const value = this.coerce(operand, returnType, expression.value);
    this.recordReturnValue(value, expression, inlineCall);
    const evaluate = copyJumpValue(value);
    const result = staticResultOf(operand);
    const alwaysError = operand.type.kind === 'error_set' || result?.value instanceof ErrorValue;
    const mayFail = operand.type.kind === 'error_union' && !errorUnionCannotFail(operand);
    const defers = this.compileExitDefers(
      expression,
      undefined,
      alwaysError ? 'always' : mayFail ? 'possible' : 'none'
    );
    return (frame) => new Jump('return', target, evaluate(frame), value.type, defers);
  }

  private recordReturnValue(value: TExpr, expression: ExpressionOf<'return'>, inlineCall?: InlineCallAnalysis): void {
    const exactInlineReturn =
      inlineCall &&
      inlineCall.returns.length === 0 &&
      this.context.runtimeConditionDepth === inlineCall.conditionDepth &&
      staticResultOf(value);
    if (!exactInlineReturn && !this.runsAtCompileTime(expression))
      this.refuseComptimeVarReference(value, expression.value ?? expression);
    inlineCall?.returns.push(value);
  }

  protected growsErrorSet(set: ErrorSetType): boolean {
    return this.fn?.inferredErrors === set;
  }

  private checkComptimeReturn(fn: FnContext, span: Span): void {
    if (!fn.instance.atCompileTime)
      this.error(span, '実行時に呼ばれる関数は、コンパイルのときに実行するブロックの中から return できません。');
  }

  /** Adds the errors a returned value may hold to the function's inferred error set. */
  private recordErrors(type: Type, value: TExpr | undefined): void {
    const inferred = this.fn?.inferredErrors;
    if (!inferred?.names) return;
    const set = type.kind === 'error_union' ? type.errorSet : type.kind === 'error_set' ? type : undefined;
    if (!set) return;
    if (value && !value.known && this.absorbPendingErrors(inferred, set)) return;
    if (value && !value.known) this.resolveConsumedErrors(set, value.span);
    if (set.names === undefined) {
      inferred.names = undefined;
      return;
    }
    if (value?.known && value.value instanceof ErrorValue) {
      inferred.names.add(value.value.name);
      return;
    }
    for (const name of set.names) inferred.names.add(name);
  }

  // Control flow as expressions ---------------------------------------------------------------------------------------

  protected compileControl(expression: Expression, resultType: Type | undefined): TExpr {
    switch (expression.kind) {
      case 'if': {
        return this.ifExpression(expression, resultType);
      }
      case 'while': {
        return this.whileLoop(expression, resultType, false).value;
      }
      case 'for': {
        return this.forLoop(expression, resultType, false).value;
      }
      case 'switch': {
        return this.switchStatement(expression, resultType, false).value;
      }
      case 'block': {
        return this.blockStatement(expression, resultType, false).value;
      }
      case 'break':
      case 'continue':
      case 'return': {
        const make = this.jumpMaker(expression);
        return runtime(
          NORETURN,
          (frame) => {
            throw make(frame);
          },
          expression
        );
      }
      default: {
        return this.error(expression, '書き方に誤りがあります。');
      }
    }
  }

  /** A block as a statement or an expression; a labeled block's value is what `break :label value` gives. */
  // code-gauge-allow functionNcss -- Keeps the analysis and the generated code of one construct together, as Zig's Sema does.
  // code-gauge-allow functionCognitiveComplexity -- Keeps the analysis and the generated code of one construct together, as Zig's Sema does.
  private blockStatement(
    expression: ExpressionOf<'block'>,
    resultType: Type | undefined,
    asStatement: boolean
  ): { stmt: Stmt; value: TExpr } {
    const fn = this.currentFn(expression);
    if (!expression.label) {
      const stmt = this.blockStatements(expression.statements, expression);
      const exec = stmt.exec;
      const type = stmt.noreturn ? NORETURN : VOID;
      return {
        stmt,
        value: runtime(
          type,
          (frame) => {
            const completion = exec(frame);
            if (completion) throw completion;
            return;
          },
          expression
        ),
      };
    }
    const target: JumpTarget = {
      id: {},
      scope: this.scope,
      conditionDepth: this.context.runtimeConditionDepth,
      label: expression.label.name,
      kind: 'block',
      resultType: asStatement ? undefined : resultType,
      breaks: [],
      broken: false,
    };
    fn.targets.push(target);
    let body: Stmt;
    try {
      body = this.blockStatements(expression.statements, expression);
    } finally {
      fn.targets.pop();
    }
    const type = this.resolveBreaks(target, body.noreturn, expression);
    const exec = body.exec;
    const { id } = target;
    const run = (frame: Frame): Value => {
      let completion: Jump | undefined;
      try {
        completion = exec(frame);
      } catch (error) {
        if (error instanceof Jump && error.target === id) return error.value;
        throw error;
      }
      if (completion) {
        if (completion.target === id) return completion.value;
        throw completion;
      }
      return undefined;
    };
    const stmt: Stmt = {
      exec: (frame) => {
        try {
          run(frame);
        } catch (error) {
          if (error instanceof Jump) return error;
          throw error;
        }
        return;
      },
      noreturn: body.noreturn && !target.broken,
    };
    if (asStatement && type.kind !== 'void' && type.kind !== 'noreturn') {
      this.error(expression, `${typeName(type)} 型の値を使っていません。`);
    }
    return {
      stmt,
      value: this.checkedControlResult({
        ...runtime(stmt.noreturn ? NORETURN : type, run, expression),
        staticResult: this.singleReturningResult([
          ...target.breaks
            .filter((site) => site.value.type.kind !== 'noreturn')
            .map((site) => site.final ?? site.value),
          ...(!body.noreturn ? [known(VOID, undefined, expression)] : []),
        ]),
      }),
    };
  }

  /** The type of what the `break`s of a target give, coercing each to it. */
  private resolveBreaks(target: JumpTarget, bodyNoreturn: boolean, span: Span): Type {
    if (target.resultType) {
      // A labeled block whose end is reachable gives `void` there.
      if (!bodyNoreturn && target.kind === 'block' && target.resultType.kind !== 'void') {
        this.coerce(known(VOID, undefined, span), target.resultType, span);
      }
      return target.resultType;
    }
    const values = target.breaks.map((site) => site.value);
    if (!bodyNoreturn && target.kind === 'block') values.push(known(VOID, undefined, span));
    if (values.length === 0) return bodyNoreturn ? NORETURN : VOID;
    const type = this.peerType(values, span);
    for (const site of target.breaks) site.final = this.coerce(site.value, type, site.value.span);
    return type;
  }

  // If ----------------------------------------------------------------------------------------------------------------

  private ifStatement(expression: ExpressionOf<'if'>): Stmt {
    return this.ifCompiled(expression, undefined, true).stmt;
  }

  private ifExpression(expression: ExpressionOf<'if'>, resultType: Type | undefined): TExpr {
    return this.ifCompiled(expression, resultType, false).value;
  }

  private ifCompiled(
    expression: ExpressionOf<'if'>,
    resultType: Type | undefined,
    asStatement: boolean,
    requiresConsequent = false
  ): { stmt: Stmt; value: TExpr } {
    const source = this.compile(expression.condition);
    if (source.type.kind === 'noreturn') return { stmt: this.valueStmt(source), value: source };
    const condition = this.stageControlOperand(source, expression.capture?.byPointer);
    const conditionResult = staticResultOf(condition);
    const kind = conditionKind(condition.type, expression.capture !== undefined);
    const checkConsequent = (reached: boolean): void => {
      if (requiresConsequent && !reached) this.error(expression, 'void 型の値は、分割して代入できません。');
    };
    if (kind === 'bool') {
      const test = this.coerce(condition, BOOL, expression.condition);
      if (expression.capture) this.error(expression.capture, 'bool の条件からは値を受け取れません。');
      if (expression.elseCapture) this.error(expression.elseCapture, 'bool の条件の else では値を受け取れません。');
      const result = staticResultOf(test);
      checkConsequent(result?.value === true);
      if (result)
        return this.selectedBranch(
          result.value ? expression.consequent : expression.otherwise,
          undefined,
          test,
          (value) => value,
          resultType,
          asStatement
        );
      const then = this.branch(expression.consequent, undefined, resultType, asStatement);
      const otherwise = expression.otherwise
        ? this.branch(expression.otherwise, undefined, resultType, asStatement)
        : undefined;
      const evaluateTest = test.eval;
      return this.combineBranches(expression, then, otherwise, resultType, asStatement, (frame) =>
        evaluateTest(frame) ? 0 : 1
      );
    }
    if (kind === 'optional') {
      const child = nullablePayloadType(condition.type) as Type;
      this.checkMemoryHeader(condition, expression.condition);
      if (expression.elseCapture) this.error(expression.elseCapture, 'optional の条件の else では値を受け取れません。');
      checkConsequent(conditionResult !== undefined && conditionResult.value !== NULL);
      if (conditionResult) {
        const present = conditionResult.value !== NULL;
        return this.selectedBranch(
          present ? expression.consequent : expression.otherwise,
          present ? this.captureBinding(expression.capture, child, condition) : undefined,
          condition,
          optionalPayload,
          resultType,
          asStatement
        );
      }
      const capture = expression.capture;
      const binding = this.captureBinding(capture, child, condition);
      const then = this.withCapture(binding, () =>
        this.branch(expression.consequent, undefined, resultType, asStatement)
      );
      const otherwise = expression.otherwise
        ? this.branch(expression.otherwise, undefined, resultType, asStatement)
        : undefined;
      const evaluate = condition.eval;
      const bind = binding?.bind;
      return this.combineBranches(
        expression,
        then,
        otherwise,
        resultType,
        asStatement,
        (frame) => {
          const pointer = binding?.locate?.(frame);
          const value = pointer ? pointer.load() : evaluate(frame);
          if (value === NULL) return 1;
          bind?.(frame, optionalPayload(value), pointer);
          return 0;
        },
        [binding?.binding]
      );
    }
    // An error union: `if (eu) |value| ... else |err| ...`.
    if (condition.type.kind !== 'error_union') return this.error(expression.condition, 'エラー共用体の値が必要です。');
    const union = condition.type;
    if (!expression.otherwise) return this.error(expression, 'エラー共用体の if には else が要ります。');
    if (conditionResult || errorUnionCannotFail(condition)) {
      const failed = conditionResult?.value instanceof ErrorValue;
      const capture = failed
        ? this.captureBinding(expression.elseCapture, union.errorSet, undefined)
        : this.captureBinding(expression.capture, union.payload, condition);
      return this.selectedBranch(
        failed ? expression.otherwise : expression.consequent,
        capture,
        condition,
        (value) => value,
        resultType,
        asStatement
      );
    }
    const binding = this.captureBinding(expression.capture, union.payload, condition);
    const errorBinding = this.captureBinding(expression.elseCapture, union.errorSet, undefined);
    const then = this.withCapture(binding, () =>
      this.branch(expression.consequent, undefined, resultType, asStatement)
    );
    if (!expression.otherwise) return this.error(expression, 'エラー共用体の if には else が要ります。');
    const otherwise = this.withCapture(errorBinding, () =>
      this.branch(expression.otherwise as Expression, undefined, resultType, asStatement)
    );
    const evaluate = condition.eval;
    const bind = binding?.bind;
    const bindError = errorBinding?.bind;
    return this.combineBranches(
      expression,
      then,
      otherwise,
      resultType,
      asStatement,
      (frame) => {
        const pointer = binding?.locate?.(frame);
        const value = pointer ? pointer.load() : evaluate(frame);
        if (value instanceof ErrorValue) {
          bindError?.(frame, value);
          return 1;
        }
        bind?.(frame, value, pointer);
        return 0;
      },
      [binding?.binding, errorBinding?.binding]
    );
  }

  // code-gauge-allow functionCognitiveComplexity -- Keeps known capture facts and their lexical runtime initialization together.
  private selectedBranch(
    expression: Expression | undefined,
    capture: ReturnType<StatementCompiler['captureBinding']>,
    condition: TExpr,
    payload: (value: Value) => Value,
    resultType: Type | undefined,
    asStatement: boolean
  ): { stmt: Stmt; value: TExpr } {
    if (!expression) {
      const value = this.derived(condition, VOID, () => {});
      return { stmt: this.valueStmt(value), value };
    }
    const conditionResult = staticResultOf(condition);
    if (capture && conditionResult && (!capture.byPointer || capture.locate)) {
      const address = capture.locate ? this.addressOf(condition) : undefined;
      if (!address || address.known) {
        capture.binding = {
          ...capture.binding,
          known: true,
          value: address
            ? (capture.projectPointer?.(address.value as Pointer) ?? address.value)
            : payload(conditionResult.value),
        };
      }
    }
    const chosen = this.withCapture(capture, () => this.branch(expression, undefined, resultType, asStatement, false));
    const run = <T>(frame: Frame, evaluate: (frame: Frame) => T): T => {
      try {
        const pointer = capture?.locate?.(frame);
        const value = pointer ? pointer.load() : condition.eval(frame);
        capture?.bind(frame, payload(value), pointer);
        return evaluate(frame);
      } finally {
        if (capture) frame.slots[capture.binding.slot] = UNASSIGNED;
      }
    };
    const chosenValue = chosen.value;
    const value = chosenValue
      ? {
          ...chosenValue,
          known: chosenValue.known && condition.known,
          staticResult: staticResultOf(chosenValue),
          place: undefined,
          local: undefined,
          eval: (frame: Frame) => run(frame, chosenValue.eval),
        }
      : known(VOID, undefined, condition.span);
    const chosenStmt = chosen.stmt;
    const stmt = chosenStmt
      ? { ...chosenStmt, exec: (frame: Frame) => run(frame, chosenStmt.exec) }
      : this.valueStmt(value);
    return { stmt, value };
  }

  private branch(
    expression: Expression,
    _capture: undefined,
    resultType: Type | undefined,
    asStatement: boolean,
    runtimeCondition = true
  ): { stmt?: Stmt; value?: TExpr } {
    if (!runtimeCondition) {
      if (asStatement) return { stmt: this.statementExpression(expression, expression) };
      return { value: this.compile(expression, resultType) };
    }
    return this.underRuntimeCondition(() => this.branch(expression, undefined, resultType, asStatement, false));
  }

  // code-gauge-allow functionParameterCount -- Keeps the analysis and the generated code of one construct together, as Zig's Sema does.
  // code-gauge-allow functionCognitiveComplexity -- Keeps the analysis and the generated code of one construct together, as Zig's Sema does.
  private combineBranches(
    span: Span,
    then: { stmt?: Stmt; value?: TExpr },
    otherwise: { stmt?: Stmt; value?: TExpr } | undefined,
    resultType: Type | undefined,
    asStatement: boolean,
    select: (frame: Frame) => number,
    captures: readonly (LocalBinding | undefined)[] = []
  ): { stmt: Stmt; value: TExpr } {
    const slots = captures.flatMap((binding) => (binding ? [binding.slot] : []));
    const clear = (frame: Frame): void => {
      for (const slot of slots) frame.slots[slot] = UNASSIGNED;
    };
    if (asStatement) {
      const thenExec = (then.stmt as Stmt).exec;
      const otherwiseExec = otherwise?.stmt?.exec;
      const branch = (frame: Frame): Jump | undefined =>
        select(frame) === 0 ? thenExec(frame) : otherwiseExec?.(frame);
      const stmt: Stmt = {
        exec:
          slots.length === 0
            ? branch
            : (frame) => {
                try {
                  return branch(frame);
                } finally {
                  clear(frame);
                }
              },
        noreturn: Boolean((then.stmt as Stmt).noreturn && otherwise?.stmt?.noreturn),
      };
      return { stmt, value: known(VOID, undefined, span) };
    }
    const thenValue = then.value as TExpr;
    const otherwiseValue = otherwise?.value ?? known(VOID, undefined, span);
    const type =
      resultType && !this.requiresComptime(resultType, span)
        ? resultType
        : this.peerType([thenValue, otherwiseValue], span);
    const a = this.coerce(thenValue, type, thenValue.span);
    const b = this.coerce(otherwiseValue, type, otherwiseValue.span);
    this.refuseComptimeVarReference(a, thenValue.span);
    this.refuseComptimeVarReference(b, otherwiseValue.span);
    const evaluateA = a.eval;
    const evaluateB = b.eval;
    const noreturn = thenValue.type.kind === 'noreturn' && otherwiseValue.type.kind === 'noreturn';
    const choose = (frame: Frame): Value => (select(frame) === 0 ? evaluateA(frame) : evaluateB(frame));
    const value = this.checkedControlResult({
      ...runtime(
        noreturn ? NORETURN : type,
        slots.length === 0
          ? choose
          : (frame) => {
              try {
                return choose(frame);
              } finally {
                clear(frame);
              }
            },
        span
      ),
      staticResult: this.singleReturningResult([
        ...(thenValue.type.kind === 'noreturn' ? [] : [a]),
        ...(otherwiseValue.type.kind === 'noreturn' ? [] : [b]),
      ]),
    });
    return {
      stmt: { exec: (frame) => void value.eval(frame), noreturn },
      value,
    };
  }

  /** A local for a capture such as `|v|` or `|*p|`, with the code that binds it. */
  // code-gauge-allow functionCognitiveComplexity -- Capture storage and its projection share the same operand and pointer qualifiers.
  private captureBinding(
    capture: Capture | undefined,
    type: Type,
    operand: TExpr | undefined
  ):
    | {
        binding: LocalBinding;
        byPointer?: boolean;
        locate?: (frame: Frame) => Pointer;
        projectPointer?: (pointer: Pointer) => Pointer;
        bind: (frame: Frame, value: Value, pointer?: Pointer) => void;
      }
    | undefined {
    if (operand) this.checkNullableCapture(capture, operand.type);
    if (!capture || isDiscardName(capture)) return undefined;
    if (capture.byPointer) {
      const place = operand?.place;
      const pointerType = operand ? this.payloadAddressType(operand, type) : pointerTo(type, true);
      const locate = place?.locate;
      const projectPointer = this.capturePointer(operand);
      const owner = place?.comptimeVar;
      const parent = place?.compileTimePointer;
      const present = operand && staticResultOf(operand);
      const pointer =
        owner && parent && present && present.value !== NULL && !(present.value instanceof ErrorValue)
          ? projectPointer(parent)
          : undefined;
      if (pointer && owner) this.recordComptimeReference(pointer, owner);
      const binding = {
        ...this.newLocal(capture.name, pointerType, true),
        known: pointer !== undefined,
        value: pointer,
      };
      return {
        binding,
        byPointer: true,
        locate,
        projectPointer,
        bind: (frame, value, pointer) => {
          if (!pointer) {
            frame.slots[binding.slot] = new Pointer(new Cell(copyForFrame(frame, value, type)), 0);
            return;
          }
          frame.slots[binding.slot] = projectPointer(pointer);
        },
      };
    }
    const facts =
      operand && (operand.type.kind === 'optional' || operand.type.kind === 'error_union')
        ? payloadFacts(operand)
        : undefined;
    const binding = {
      ...this.newLocal(capture.name, type, true),
      known: facts?.exact !== undefined,
      value: facts?.exact?.value,
      valueFacts: facts,
      knownLength: facts?.length,
    };
    return {
      binding,
      bind: (frame, value) => {
        frame.slots[binding.slot] = copyForFrame(frame, value, binding.type);
      },
    };
  }

  private checkNullableCapture(capture: Capture | undefined, type: Type): void {
    if (type.kind === 'pointer' && type.size === 'c' && capture?.byPointer)
      this.error(capture, 'ポインタで受け取る条件には、optional 型が必要です。');
  }

  private capturePointer(operand: TExpr | undefined): (pointer: Pointer) => Pointer {
    if (operand?.type.kind === 'optional') {
      const { child } = operand.type;
      return (pointer) => this.optionalPayloadPointer(pointer, child);
    }
    if (operand?.type.kind === 'error_union') return this.errorUnionPayloadPointer(operand.type, operand.span);
    return (pointer) => pointer;
  }

  private newLocal(name: string, type: Type, isConst: boolean): LocalBinding {
    const fn = this.currentFn({ row: 0, col: 0, endRow: 0 });
    const slot = this.localSlot();
    const binding: LocalBinding = { kind: 'local', name, slot, type, isConst, known: false };
    fn.instance.locals.push({ name, slot, type, isReceiver: false });
    return binding;
  }

  private withCapture<T>(capture: { binding: LocalBinding } | undefined, run: () => T): T {
    if (!capture) return run();
    const locals = new Map([[capture.binding.name, capture.binding]]);
    const slot = capture.binding.slot;
    const result = this.withScope({ locals, parent: this.scope }, run);
    void slot;
    return result;
  }

  // While -------------------------------------------------------------------------------------------------------------

  private whileLoop(
    expression: ExpressionOf<'while'>,
    resultType: Type | undefined,
    asStatement: boolean
  ): { stmt: Stmt; value: TExpr } {
    const active = this.activeComptimeFrame();
    if (expression.isInline) {
      return active
        ? this.comptimeWhile(expression, asStatement ? undefined : resultType, active)
        : this.withUnrolledComptimeWrites(() => this.inlineWhile(expression, resultType, asStatement));
    }
    if (active) {
      const reusable = this.tryReusableComptimeLoop(expression, () =>
        this.whileLoop(expression, resultType, asStatement)
      );
      return reusable ?? this.comptimeWhile(expression, asStatement ? undefined : resultType, active);
    }
    const fn = this.currentFn(expression);
    const target = this.loopTarget(expression, asStatement ? undefined : resultType);
    // A runtime loop evaluates its condition on every iteration, as its body is.
    const condition = this.underRuntimeCondition(() => this.compile(expression.condition));
    if (condition.type.kind === 'noreturn') return { stmt: this.valueStmt(condition), value: condition };
    const fact = staticResultOf(condition);
    const kind = conditionKind(condition.type, expression.capture !== undefined);
    const infallible = errorUnionCannotFail(condition);
    const row = this.stepRow(expression);
    let binding: ReturnType<StatementCompiler['captureBinding']>;
    let errorBinding: ReturnType<StatementCompiler['captureBinding']>;
    let test: (frame: Frame) => boolean;
    let failure: ((frame: Frame) => void) | undefined;
    let infinite = false;
    if (kind === 'bool') {
      const bool = this.coerce(condition, BOOL, expression.condition);
      if (expression.capture) this.error(expression.capture, 'bool の条件からは値を受け取れません。');
      infinite = staticResultOf(bool)?.value === true;
      const evaluate = bool.eval;
      test = (frame) => evaluate(frame) as boolean;
    } else if (kind === 'optional') {
      const child = nullablePayloadType(condition.type) as Type;
      this.checkMemoryHeader(condition, expression.condition);
      if (expression.elseCapture) this.error(expression.elseCapture, 'optional の条件の else では値を受け取れません。');
      infinite = fact !== undefined && fact.value !== NULL;
      binding = fact?.value === NULL ? undefined : this.captureBinding(expression.capture, child, condition);
      const evaluate = condition.eval;
      const bind = binding?.bind;
      test = (frame) => {
        const pointer = binding?.locate?.(frame);
        const value = pointer ? pointer.load() : evaluate(frame);
        if (value === NULL) return false;
        bind?.(frame, optionalPayload(value), pointer);
        return true;
      };
    } else if (condition.type.kind === 'error_union') {
      const union = condition.type;
      binding = this.captureBinding(expression.capture, union.payload, condition);
      infinite = infallible;
      errorBinding = infallible ? undefined : this.captureBinding(expression.elseCapture, union.errorSet, undefined);
      const evaluate = condition.eval;
      const bind = binding?.bind;
      const bindError = errorBinding?.bind;
      let lastError: Value;
      test = (frame) => {
        const pointer = binding?.locate?.(frame);
        const value = pointer ? pointer.load() : evaluate(frame);
        if (value instanceof ErrorValue) {
          lastError = value;
          return false;
        }
        bind?.(frame, value, pointer);
        return true;
      };
      failure = (frame) => bindError?.(frame, lastError);
    } else {
      return this.error(
        expression.condition,
        `while の条件には bool・optional・エラー共用体を書いてください（${typeName(condition.type)} 型です）。`
      );
    }
    fn.targets.push(target);
    let body: Stmt;
    let continueExec: Exec | undefined;
    try {
      ({ body, continueExec } = this.withCapture(binding, () => {
        const neverRuns =
          fact !== undefined &&
          (kind === 'bool'
            ? fact.value === false
            : kind === 'optional'
              ? fact.value === NULL
              : fact.value instanceof ErrorValue);
        const continuation =
          !neverRuns && expression.continueExpression
            ? this.withoutSteps(() =>
                this.underRuntimeCondition(() =>
                  this.statementExpression(expression.continueExpression as Expression, expression)
                )
              ).exec
            : undefined;
        const body: Stmt = neverRuns ? { exec: () => {}, noreturn: false } : this.loopBody(expression.body);
        return { body, continueExec: continuation };
      }));
    } finally {
      fn.targets.pop();
    }
    const otherwise =
      expression.otherwise && !infinite
        ? this.withCapture(errorBinding, () =>
            this.branch(expression.otherwise as Expression, undefined, target.resultType, asStatement)
          )
        : undefined;
    const { id } = target;
    const bodyExec = body.exec;
    const otherwiseExec = otherwise?.stmt?.exec;
    const valueType = asStatement ? VOID : this.loopType(target, otherwise?.value, infinite, expression);
    const otherwiseValue = otherwise?.value ? this.coerce(otherwise.value, valueType, expression).eval : undefined;
    const hasBinding = binding !== undefined;
    const loopRow = expression.row;
    const captureSlots = [binding?.binding.slot, errorBinding?.binding.slot].filter((slot) => slot !== undefined);
    const loop = clearingLocals(captureSlots, (frame: Frame): Jump | { value: Value } | undefined => {
      for (;;) {
        if (binding) frame.slots[binding.binding.slot] = UNASSIGNED;
        frame.runtime.spend();
        if (!test(frame)) break;
        if (hasBinding) frame.runtime.steps.stepBinding(row, bindingStoresAnswer(binding?.binding, frame));
        const completion = loopExit(runBody(bodyExec, frame, id), id);
        if (completion) return completion;
        if (continueExec) {
          const completion = loopExit(runBody(continueExec, frame, id), id);
          if (completion) return completion;
          frame.runtime.steps.step(row);
        }
        frame.runtime.backwardBranch(loopRow);
      }
      failure?.(frame);
      if (binding) frame.slots[binding.binding.slot] = UNASSIGNED;
      if (otherwiseExec) {
        const completion = otherwiseExec(frame);
        if (completion) return completion;
      }
      if (otherwiseValue) return { value: otherwiseValue(frame) };
      return undefined;
    });
    const stmt: Stmt = {
      exec: (frame) => {
        const result = loop(frame);
        return result instanceof Jump ? result : undefined;
      },
      noreturn: !target.broken && (infinite || otherwise?.stmt?.noreturn === true),
    };
    return {
      stmt,
      value: this.loopResult(
        target,
        otherwise?.value,
        infinite,
        runtime(
          stmt.noreturn ? NORETURN : valueType,
          (frame) => {
            const result = loop(frame);
            if (result instanceof Jump) throw result;
            return result?.value;
          },
          expression
        )
      ),
    };
  }

  private comptimeWhile(
    expression: ExpressionOf<'while'>,
    resultType: Type | undefined,
    frame: Frame
  ): { stmt: Stmt; value: TExpr } {
    const fn = this.currentFn(expression);
    const target = this.loopTarget(expression, resultType);
    let binding: LocalBinding | undefined;
    fn.targets.push(target);
    try {
      for (;;) {
        frame.runtime.spend();
        const condition = this.inlineWhileCondition(expression, true);
        binding = condition.binding;
        if (!condition.matches) break;
        this.withLoopBinding(binding, () => {
          this.executeComptimeIteration(expression.body, target, frame);
          if (expression.continueExpression)
            this.executeComptimeIteration(expression.continueExpression, target, frame);
        });
        this.countUnrolledIteration(expression);
      }
    } catch (error) {
      if (!(error instanceof Jump)) throw error;
      return this.comptimeLoopJump(expression, target, error);
    } finally {
      fn.targets.pop();
    }
    return this.withLoopBinding(binding, () => this.comptimeLoopElse(expression, resultType));
  }

  // code-gauge-allow functionCognitiveComplexity -- The eligibility checks keep speculative lowering away from unresolved declarations.
  private tryReusableComptimeLoop<T>(expression: ExpressionOf<'while' | 'for'>, lower: () => T): T | undefined {
    const declared = new Set<string>();
    const referenced = new Set<string>();
    if (!reusableComptimeLoopSyntax(expression, declared, referenced, () => this.spendCompilation())) return undefined;
    for (const name of referenced) {
      if (declared.has(name)) continue;
      const binding = this.lookup(name);
      const type =
        binding?.kind === 'local' && !binding.comptimeCell
          ? binding.type
          : binding?.kind === 'const' && binding.state === 'resolved'
            ? binding.type
            : undefined;
      if (!type || !reusableComptimeLoopType(type, () => this.spendCompilation())) return undefined;
    }
    try {
      return this.withUnstagedComptime(lower);
    } catch (error) {
      if (!(error instanceof CompileError)) throw error;
      return undefined;
    }
  }

  private withLoopBinding<T>(binding: LocalBinding | undefined, run: () => T): T {
    const locals = new Map<string, LocalBinding>();
    if (binding) locals.set(binding.name, binding);
    return this.withScope({ locals, parent: this.scope }, run);
  }

  private executeComptimeIteration(expression: Expression, target: JumpTarget, frame: Frame): void {
    try {
      const exec = this.statementExpression(expression, expression).exec;
      const completion = this.runComptimeFrame(expression, () => exec(frame));
      if (completion) throw completion;
    } catch (error) {
      if (!(error instanceof Jump && error.target === target.id && error.kind === 'continue')) throw error;
    }
  }

  private comptimeLoopJump(span: Span, target: JumpTarget, jump: Jump): { stmt: Stmt; value: TExpr } {
    if (jump.kind === 'break' && jump.target === target.id) {
      const value = known(jump.type ?? VOID, jump.value, span);
      return { stmt: this.valueStmt(value), value };
    }
    return {
      stmt: { exec: () => jump, noreturn: true },
      value: runtime(
        NORETURN,
        () => {
          throw jump;
        },
        span
      ),
    };
  }

  private comptimeLoopElse(
    expression: ExpressionOf<'while' | 'for'>,
    resultType: Type | undefined
  ): { stmt: Stmt; value: TExpr } {
    const value = expression.otherwise
      ? this.compile(expression.otherwise, resultType)
      : known(VOID, undefined, expression);
    return { stmt: this.valueStmt(value), value };
  }

  /**
   * `inline while`, which the compiler unrolls: it evaluates the condition as it compiles each iteration, so that a
   * `comptime var` that the continue expression changes can stand in the body as a constant.
   */
  // code-gauge-allow functionNcss -- Keeps the unrolling of one construct together, as Zig's Sema unrolls it.
  // code-gauge-allow functionCognitiveComplexity -- The body and continuation of each iteration share its capture scope and jump target.
  private inlineWhile(
    expression: ExpressionOf<'while'>,
    resultType: Type | undefined,
    asStatement: boolean
  ): { stmt: Stmt; value: TExpr } {
    const fn = this.currentFn(expression);
    const target: JumpTarget = {
      ...this.loopTarget(expression, asStatement ? undefined : resultType),
      unrollDepth: this.context.runtimeConditionDepth,
    };
    const iterations: InlineWhileIteration[] = [];
    let noreturn = false;
    let exhausted = false;
    let otherwiseBinding: LocalBinding | undefined;
    let terminalCondition: InlineWhileIteration['condition'];
    for (;;) {
      const { result, replay } = this.captureComptimeSteps(() => this.inlineWhileCondition(expression));
      const { matches, binding, evaluate, terminal } = result;
      const condition =
        replay || evaluate
          ? (frame: Frame) => {
              replay?.(frame);
              evaluate?.(frame);
            }
          : undefined;
      if (!matches) {
        exhausted = !terminal;
        noreturn = terminal === true;
        otherwiseBinding = binding;
        terminalCondition = condition;
        break;
      }
      this.countUnrolledIteration(expression);
      target.continued = false;
      const locals = new Map<string, LocalBinding>();
      if (binding) locals.set(binding.name, binding);
      const snapshot = binding && this.traceComptimeReference(binding, expression);
      fn.targets.push(target);
      try {
        const { body, continuation, advances } = this.withScope({ locals, parent: this.scope }, () => {
          const body = this.loopBody(expression.body, false);
          const reachesContinuation = !body.noreturn || target.continued;
          const next = expression.continueExpression;
          if (!next || !reachesContinuation) return { body, continuation: undefined, advances: reachesContinuation };
          target.continued = false;
          const continuation = this.withoutSteps(() => this.statementExpression(next, expression));
          return { body, continuation: continuation.exec, advances: !continuation.noreturn || target.continued };
        });
        iterations.push({
          condition,
          body: body.exec,
          continuation,
          binding: snapshot && binding ? { ...binding, value: snapshot } : binding,
        });
        if (!advances) {
          noreturn = !target.broken;
          break;
        }
      } finally {
        fn.targets.pop();
      }
    }
    const row = this.stepRow(expression);
    return this.unrolledLoop(
      expression,
      { target, exhausted, noreturn, asStatement, otherwiseBinding, terminalCondition },
      iterations.length,
      (frame, index) => runInlineWhileIteration(frame, iterations[index], target.id, row)
    );
  }

  // code-gauge-allow functionCognitiveComplexity -- Boolean, nullable and error-union conditions share one compile-time evaluation.
  private inlineWhileCondition(
    expression: ExpressionOf<'while'>,
    staged = false
  ): { matches: boolean; binding?: LocalBinding; evaluate?: TExpr['eval']; terminal?: true } {
    const source = this.compile(expression.condition);
    const operand = staged ? this.stageControlOperand(source, expression.capture?.byPointer) : source;
    const { type } = operand;
    if (type.kind === 'noreturn') return { matches: false, evaluate: operand.eval, terminal: true };
    const capturedType = nullablePayloadType(type);
    if (type.kind === 'null' && expression.capture && !expression.elseCapture)
      return { matches: false, evaluate: operand.known ? undefined : operand.eval };
    if (expression.elseCapture && type.kind !== 'error_union')
      this.error(expression.condition, 'エラーを受け取る while の条件には error union 型が必要です。');
    if (expression.capture && !expression.elseCapture && !capturedType)
      this.error(expression.condition, '値を受け取る while の条件には optional 型か C ポインタが必要です。');
    const captures = expression.capture ?? expression.elseCapture;
    const condition = captures ? operand : this.coerce(operand, BOOL, expression.condition);
    const evaluate = condition.known ? undefined : condition.eval;
    this.checkMemoryHeader(condition, expression.condition);
    const fact = staticResultOf(condition);
    if (!fact) this.error(expression.condition, 'inline while の条件が、コンパイルのときに決まりません。');
    if (captures && capturedType) {
      if (fact.value === NULL) return { matches: false, evaluate };
      this.checkNullableCapture(expression.capture, type);
      return {
        matches: true,
        binding: this.knownWhileCapture(expression.capture, capturedType, optionalPayload(fact.value), operand),
        evaluate,
      };
    }
    if (captures && type.kind === 'error_union') {
      if (fact.value instanceof ErrorValue)
        return {
          matches: false,
          binding: this.knownWhileCapture(expression.elseCapture, type.errorSet, fact.value),
          evaluate,
        };
      return {
        matches: true,
        binding: this.knownWhileCapture(expression.capture, type.payload, fact.value, operand),
        evaluate,
      };
    }
    return { matches: fact.value === true, evaluate };
  }

  private knownWhileCapture(
    capture: Capture | undefined,
    type: Type,
    value: Value,
    operand?: TExpr
  ): LocalBinding | undefined {
    if (!capture || isDiscardName(capture)) return undefined;
    if (!capture.byPointer) return { ...this.newLocal(capture.name, type, true), known: true, value };
    if (!operand) return this.error(capture, 'エラーはポインタでは受け取れません。');
    const address = this.addressOf(operand);
    if (!address.known || !(address.value instanceof Pointer))
      return this.error(capture, 'inline while の値のアドレスが、コンパイルのときに決まりません。');
    const pointerType = this.payloadAddressType(operand, type);
    const pointer = this.capturePointer(operand)(address.value);
    this.comptimeVarReference(known(pointerType, pointer, capture), this.comptimeVarOf(operand));
    return { ...this.newLocal(capture.name, pointerType, true), known: true, value: pointer };
  }

  private traceComptimeReference(binding: LocalBinding, span: Span, owners?: ReadonlySet<LocalBinding>): Value {
    const value = binding.comptimeCell ? binding.comptimeCell.slots[0] : binding.value;
    if (!this.tracing || !this.valueContainsComptimeReference(value, new WeakSet(), owners, TRACE_REFERENCE_DEPTH))
      return undefined;
    const snapshots = new WeakMap<Pointer | Slice, Value>();
    return this.copyForCompilation(value, binding.type, span, (reference, type) =>
      this.snapshotTraceReference(reference, type, span, snapshots, TRACE_REFERENCE_DEPTH)
    );
  }

  private snapshotTraceReference(
    value: Pointer | Slice,
    type: PointerType,
    span: Span,
    snapshots: WeakMap<Pointer | Slice, Value>,
    depth: number
  ): Value {
    const previous = snapshots.get(value);
    if (previous !== undefined) return previous;
    if (
      depth === 0 ||
      !this.canReadComptimeTraceReference(value) ||
      !this.valueContainsComptimeReference(value, new WeakSet(), undefined, depth)
    )
      return value;
    const copy = (reference: Pointer | Slice, type: PointerType): Value =>
      this.snapshotTraceReference(reference, type, span, snapshots, depth - 1);
    if (value instanceof Pointer) {
      // An address outside the allocation (as a buffer's end) has no pointee to copy.
      if (!isAllocated(value.target, value.index)) return value;
      const cell = new Cell(undefined);
      const snapshot = new Pointer(cell, 0);
      snapshots.set(value, snapshot);
      cell.slots[0] = this.copyForCompilation(value.load(), type.child, span, copy);
      return snapshot;
    }
    const arrayType = arrayOf(value.lengthValue, type.child, type.sentinel);
    const view = new ZArray(value.target.slots, value.start, value.lengthValue, type.sentinel !== undefined);
    const array = new ZArray([], 0, value.lengthValue, view.hasSentinel);
    const snapshot = new Slice(array, 0, value.lengthValue);
    snapshots.set(value, snapshot);
    array.slots = (this.copyForCompilation(view, arrayType, span, copy) as ZArray).slots;
    return snapshot;
  }

  /**
   * The code of a loop that the compiler unrolled: each iteration's code in turn, which the caller runs, then the else
   * branch, which a loop that unrolled to its end has.
   */
  // code-gauge-allow functionCognitiveComplexity -- Keeps the generated code of one loop and its else branch together.
  // code-gauge-allow functionNcss -- The generated loop and else branch share a single result and jump target.
  private unrolledLoop(
    expression: ExpressionOf<'while' | 'for'>,
    loop: {
      target: JumpTarget;
      exhausted: boolean;
      noreturn: boolean;
      asStatement: boolean;
      otherwiseBinding?: LocalBinding;
      terminalCondition?: InlineWhileIteration['condition'];
    },
    count: number,
    runIteration: (frame: Frame, index: number) => Jump | { value: Value } | undefined,
    operands?: UnrolledOperands
  ): { stmt: Stmt; value: TExpr } {
    const { target, exhausted, asStatement, otherwiseBinding, terminalCondition } = loop;
    const end = exhausted ? expression.otherwise : undefined;
    const { result: otherwise, replay: otherwiseSteps } = this.captureComptimeSteps(() =>
      end
        ? this.withCapture(otherwiseBinding ? { binding: otherwiseBinding } : undefined, () =>
            this.branch(end, undefined, target.resultType, asStatement, false)
          )
        : undefined
    );
    const valueType = asStatement ? VOID : this.loopType(target, otherwise?.value, !exhausted, expression);
    const otherwiseExec = otherwise?.stmt?.exec;
    const otherwiseValue = otherwise?.value ? this.coerce(otherwise.value, valueType, expression).eval : undefined;
    const writes = this.unrolledComptimeWrites;
    const restore = writes?.size ? this.traceComptimeWrites(writes, expression, undefined).exec : undefined;
    const runIterations = (frame: Frame): Jump | { value: Value } | undefined => {
      for (let index = 0; index < count; index++) {
        frame.runtime.spend();
        const completion = runIteration(frame, index);
        if (completion) return completion;
      }
      return undefined;
    };
    const runWithOperands = operands ? withUnrolledOperands(operands, runIterations) : runIterations;
    const runLoop = (frame: Frame): Jump | { value: Value } | undefined => {
      const completion = runWithOperands(frame);
      if (completion) return completion;
      terminalCondition?.(frame);
      otherwiseSteps?.(frame);
      if (otherwiseBinding) frame.slots[otherwiseBinding.slot] = otherwiseBinding.value;
      try {
        if (otherwiseExec) return otherwiseExec(frame);
        return otherwiseValue ? { value: otherwiseValue(frame) } : undefined;
      } finally {
        if (otherwiseBinding) frame.slots[otherwiseBinding.slot] = UNASSIGNED;
      }
    };
    const run = restore ? (frame: Frame) => completeUnrolledTrace(frame, runLoop, restore) : runLoop;
    const stmt: Stmt = {
      exec: (frame) => {
        const result = run(frame);
        return result instanceof Jump ? result : undefined;
      },
      noreturn: !target.broken && (loop.noreturn || otherwise?.stmt?.noreturn === true),
    };
    const value = runtime(
      stmt.noreturn ? NORETURN : valueType,
      (frame) => {
        const result = run(frame);
        if (result instanceof Jump) throw result;
        return result?.value;
      },
      expression
    );
    return { stmt, value: this.loopResult(target, otherwise?.value, !exhausted, value) };
  }

  private loopType(target: JumpTarget, otherwise: TExpr | undefined, infinite: boolean, span: Span): Type {
    const values = target.breaks.map((site) => site.value);
    if (otherwise) values.push(otherwise);
    else if (!infinite) values.push(known(VOID, undefined, span));
    if (target.resultType) {
      for (const site of target.breaks) site.final = this.coerce(site.value, target.resultType, site.value.span);
      return target.resultType;
    }
    if (values.length === 0) return NORETURN;
    const type = this.peerType(values, span);
    for (const site of target.breaks) site.final = this.coerce(site.value, type, site.value.span);
    return type;
  }

  private loopTarget(expression: ExpressionOf<'while' | 'for'>, resultType: Type | undefined): JumpTarget {
    return {
      id: {},
      scope: this.scope,
      conditionDepth: this.context.runtimeConditionDepth,
      label: expression.label?.name,
      kind: expression.kind,
      resultType,
      breaks: [],
      broken: false,
    };
  }

  private loopBody(body: Expression, runtimeLoop = true): Stmt {
    if (runtimeLoop) return this.underRuntimeCondition(() => this.statementExpression(body, body));
    return this.statementExpression(body, body);
  }

  private withoutSteps<T>(run: () => T): T {
    const fn = this.fn;
    if (!fn) return run();
    const records = fn.recordsSteps;
    fn.recordsSteps = false;
    try {
      return run();
    } finally {
      fn.recordsSteps = records;
    }
  }

  // For ---------------------------------------------------------------------------------------------------------------

  private forLoop(
    expression: ExpressionOf<'for'>,
    resultType: Type | undefined,
    asStatement: boolean
  ): { stmt: Stmt; value: TExpr } {
    const fn = this.currentFn(expression);
    const active = this.activeComptimeFrame();
    if (active && !expression.isInline) {
      const reusable = this.tryReusableComptimeLoop(expression, () =>
        this.forLoop(expression, resultType, asStatement)
      );
      if (reusable) return reusable;
    }
    const { sources, conditionalExit } = this.compileForSources(expression);
    if (!Array.isArray(sources)) return { stmt: this.valueStmt(sources), value: sources };
    const atCompileTime = !expression.isInline && this.runsAtCompileTime(expression);
    const tuple = sources.some(isTupleForSource);
    if (active) return this.comptimeFor(expression, asStatement ? undefined : resultType, active, sources);
    if (
      expression.isInline ||
      (atCompileTime && (!this.context.comptimeFrame?.unstaged || tuple) && sources.every(canUnrollForSource))
    ) {
      const lower = (): { stmt: Stmt; value: TExpr } =>
        this.withUnrolledComptimeWrites(() =>
          this.inlineFor(expression, sources, resultType, asStatement, expression.isInline && conditionalExit)
        );
      return conditionalExit ? this.underRuntimeCondition(lower) : lower();
    }
    const target = this.loopTarget(expression, asStatement ? undefined : resultType);
    const operands = this.forOperands(expression, sources);
    const lengths = operands.flatMap((operand) => (operand.staticLength === undefined ? [] : [operand.staticLength]));
    if (lengths.some((length) => length !== lengths[0])) this.error(expression, 'for の対象の長さが違います。');
    if (!atCompileTime && !lengths.includes(0n))
      for (const operand of operands) if (operand.loadType) this.rejectRuntimeComptime(operand.loadType, expression);
    const locals = new Map<string, LocalBinding>();
    const bindings = expression.captures.map((capture, index) => {
      if (isDiscardName(capture)) return;
      const operand = operands[index];
      const binding = {
        ...this.newLocal(capture.name, operand.type, true),
        known: operand.elementFact !== undefined,
        value: operand.elementFact?.value,
      };
      locals.set(capture.name, binding);
      return binding;
    });
    fn.targets.push(target);
    let body: Stmt;
    try {
      body = lengths.includes(0n)
        ? { exec: () => {}, noreturn: false }
        : this.withScope({ locals, parent: this.scope }, () => this.loopBody(expression.body));
    } finally {
      fn.targets.pop();
    }
    const otherwise = expression.otherwise
      ? this.branch(expression.otherwise, undefined, target.resultType, asStatement)
      : undefined;
    const row = this.stepRow(expression);
    const { id } = target;
    const bodyExec = body.exec;
    const otherwiseExec = otherwise?.stmt?.exec;
    const valueType = asStatement ? VOID : this.loopType(target, otherwise?.value, false, expression);
    const otherwiseValue = otherwise?.value ? this.coerce(otherwise.value, valueType, expression).eval : undefined;
    const slots = bindings.map((binding) => binding?.slot);
    const loopRow = expression.row;
    const loop = (frame: Frame): Jump | { value: Value } | undefined => {
      const values = evaluateHeld(
        frame,
        operands.map((operand) =>
          Object.assign((frame: Frame) => operand.evaluate(frame), { valueType: operand.rootType })
        )
      );
      for (const [index, value] of values.entries()) frame.temporaries.push({ value, type: operands[index].rootType });
      try {
        const count = forIterationCount(operands, values, frame);
        for (let position = 0; BigInt(position) < count; position++) {
          frame.runtime.spend();
          frame.runtime.backwardBranch(loopRow);
          for (const [index, slot] of slots.entries()) {
            if (slot !== undefined) frame.slots[slot] = operands[index].element(values[index], position, frame);
          }
          frame.runtime.steps.stepBinding(
            row,
            bindings.some((binding) => bindingStoresAnswer(binding, frame))
          );
          const completion = runBody(bodyExec, frame, id);
          if (completion) {
            if (completion.target !== id) return completion;
            if (completion.kind === 'break') return { value: completion.value };
          }
        }
      } finally {
        frame.temporaries.splice(frame.temporaries.length - values.length, values.length);
        // The captures go out of scope, so that what they held no longer keeps turtles alive.
        for (const slot of slots) if (slot !== undefined) frame.slots[slot] = UNASSIGNED;
      }
      if (otherwiseExec) {
        const completion = otherwiseExec(frame);
        if (completion) return completion;
      }
      if (otherwiseValue) return { value: otherwiseValue(frame) };
      return undefined;
    };
    const stmt: Stmt = {
      exec: (frame) => {
        const result = loop(frame);
        return result instanceof Jump ? result : undefined;
      },
      noreturn: false,
    };
    return {
      stmt,
      value: this.loopResult(
        target,
        otherwise?.value,
        false,
        runtime(
          valueType,
          (frame) => {
            const result = loop(frame);
            if (result instanceof Jump) throw result;
            return result?.value;
          },
          expression
        )
      ),
    };
  }

  private comptimeFor(
    expression: ExpressionOf<'for'>,
    resultType: Type | undefined,
    frame: Frame,
    sources: readonly ForSource[]
  ): { stmt: Stmt; value: TExpr } {
    const fn = this.currentFn(expression);
    const target = this.loopTarget(expression, resultType);
    const operands = this.forOperands(expression, sources, true);
    const values = this.runComptimeFrame(expression, () => operands.map((operand) => operand.evaluate(frame)));
    const count = this.runComptimeFrame(expression, () => forIterationCount(operands, values, frame));
    fn.targets.push(target);
    try {
      for (let position = 0; BigInt(position) < count; position++) {
        frame.runtime.spend();
        this.countUnrolledIteration(expression);
        const locals = new Map<string, LocalBinding>();
        for (const [index, capture] of expression.captures.entries()) {
          if (!isDiscardName(capture)) {
            const operand = operands[index];
            const type = operand.elementTypeAt?.(position) ?? operand.type;
            const value = this.runComptimeFrame(capture, () => operand.element(values[index], position, frame));
            locals.set(capture.name, { ...this.newLocal(capture.name, type, true), known: true, value });
          }
        }
        this.withScope({ locals, parent: this.scope }, () =>
          this.executeComptimeIteration(expression.body, target, frame)
        );
      }
    } catch (error) {
      if (!(error instanceof Jump)) throw error;
      return this.comptimeLoopJump(expression, target, error);
    } finally {
      fn.targets.pop();
    }
    return this.comptimeLoopElse(expression, resultType);
  }

  // code-gauge-allow functionCognitiveComplexity -- Range and sequence inputs share checks for length and unrolling eligibility.
  private forOperands(expression: ExpressionOf<'for'>, sources: readonly ForSource[], comptime = false): ForOperand[] {
    return expression.operands.map((operand, index) => {
      const capture = expression.captures[index];
      const source = sources[index];
      if (source.kind === 'range') {
        const { start, end } = source;
        const evaluateStart = start.eval;
        const evaluateEnd = end?.eval;
        const startFact = staticResultOf(start);
        const endFact = end && staticResultOf(end);
        if (startFact && endFact && (endFact.value as bigint) < (startFact.value as bigint))
          this.error(operand.rangeEnd ?? operand.value, 'for の終わりは、始まり以上にしてください。');
        return {
          type: USIZE,
          evaluate: (frame) => [evaluateStart(frame), evaluateEnd?.(frame)] as unknown as Value,
          lengthOf: evaluateEnd
            ? (_frame, value) => {
                const [from, to] = value as unknown as [bigint, bigint];
                // Zig computes the length as `end - start` in usize.
                if (to < from) panic(PANIC.overflow);
                return to - from;
              }
            : undefined,
          element: (value, position) => checked((value as unknown as [bigint, bigint])[0] + BigInt(position), USIZE),
          staticLength: startFact && endFact ? (endFact.value as bigint) - (startFact.value as bigint) : undefined,
        };
      }
      const type = source.value.type;
      const pointee = type.kind === 'pointer' && type.size === 'one' ? type.child : type;
      if (comptime && pointee.kind === 'struct' && pointee.isTuple) {
        const slot = this.localSlot();
        const tuple = this.inlineTuple(source.value, pointee, capture, slot, operand);
        return {
          type: VOID,
          evaluate: tuple.evaluateOperand ?? source.value.eval,
          lengthOf: () => BigInt(tuple.elements.length),
          elementTypeAt: (index) => tuple.elements[index].type,
          element: (value, index, frame) => {
            frame.slots[slot] = value;
            try {
              return tuple.elements[index].eval(frame);
            } finally {
              frame.slots[slot] = UNASSIGNED;
            }
          },
        };
      }
      return this.forOperand(source.value, capture, operand.value, comptime);
    });
  }

  private compileForSources(expression: ExpressionOf<'for'>): {
    sources: ForSource[] | TExpr;
    conditionalExit: boolean;
  } {
    let conditionalExit = false;
    const compileOperand = (operand: Expression, type?: Type): TExpr => {
      const lower = (): TExpr => {
        return type ? this.compileValueOperand(operand, type) : this.compile(operand);
      };
      if (!expression.isInline) return lower();
      const lowered = this.collectOperandExits(lower, conditionalExit);
      conditionalExit = lowered.conditionalExit;
      return lowered.result;
    };
    const lowerSources = (): ForSource[] | TExpr => this.lowerForSources(expression, compileOperand);
    if (expression.isInline) return { sources: lowerSources(), conditionalExit };
    const lowered = this.collectOperandExits(lowerSources);
    return { sources: lowered.result, conditionalExit: lowered.conditionalExit };
  }

  private lowerForSources(
    expression: ExpressionOf<'for'>,
    compileOperand: (operand: Expression, type?: Type) => TExpr
  ): ForSource[] | TExpr {
    const sources: ForSource[] = [];
    const preceding: TExpr[] = [];
    for (const operand of expression.operands) {
      const start = compileOperand(operand.value, operand.isRange ? USIZE : undefined);
      if (start.type.kind === 'noreturn') return this.completeWithTerminalOperand(expression, preceding, start);
      preceding.push(start);
      if (!operand.isRange) {
        sources.push({ kind: 'sequence', value: start });
        continue;
      }
      const end = operand.rangeEnd ? compileOperand(operand.rangeEnd, USIZE) : undefined;
      if (end?.type.kind === 'noreturn') return this.completeWithTerminalOperand(expression, preceding, end);
      if (end) preceding.push(end);
      sources.push({ kind: 'range', start, end });
    }
    return sources;
  }

  private forOperand(compiled: TExpr, capture: Capture | undefined, span: Span, unrolled = false): ForOperand {
    const byPointer = capture?.byPointer ?? false;
    const readsElement = capture !== undefined && !isDiscardName(capture) && !byPointer;
    // Zig refuses a loop over a comptime var's memory only where it reads the elements or takes their addresses.
    if (!unrolled && (readsElement || byPointer)) this.refuseComptimeVarReference(compiled, span);
    const type = compiled.type;
    let child: Type;
    let viewOf: (value: Value) => { slots: { slots: Value[] }; start: number; length: bigint };
    let evaluate = compiled.eval;
    let staticLength: bigint | undefined;
    if (type.kind === 'array') {
      child = type.child;
      staticLength = type.length;
      if (byPointer) this.error(span, '配列を |*x| で受け取るには、for (&arr) |*x| と書いてください。');
      viewOf = (value) => {
        const array = value as ZArray;
        return { slots: array, start: array.offset, length: array.lengthValue };
      };
    } else if (type.kind === 'pointer' && type.size === 'one' && type.child.kind === 'array') {
      const arrayType = type.child;
      child = arrayType.child;
      staticLength = arrayType.length;
      viewOf = (value) => {
        const array = arrayPointerView(value as Pointer, arrayType, sizeOf(arrayType.child));
        return { slots: array, start: array.offset, length: array.lengthValue };
      };
    } else if (type.kind === 'pointer' && type.size === 'slice') {
      child = type.child;
      const length = knownLengthOf(compiled);
      const value = staticResultOf(compiled)?.value;
      staticLength = value instanceof Slice ? value.lengthValue : length;
      viewOf = (value) => {
        const slice = value as Slice;
        return { slots: slice.target, start: slice.start, length: slice.lengthValue };
      };
    } else if (type.kind === 'struct' && type.isTuple) {
      return this.error(span, 'タプルは inline for で回してください。');
    } else {
      return this.error(span, `${typeName(type)} 型は、for で回せません。`);
    }
    this.resolveStorage(child, span);
    const zero = sizeOf(child) === 0 && !this.requiresComptime(child, span);
    if (type.kind === 'pointer' && type.size === 'slice') this.checkMemoryHeader(compiled, span);
    if (type.kind === 'pointer' && readsElement && !zero && staticLength !== 0n)
      this.checkMemoryOperand(compiled, span);
    if (!compiled.known && type.kind === 'array') {
      const read = evaluate;
      evaluate = (frame) => copyForFrame(frame, read(frame), type);
    }
    const pointerType = byPointer && type.kind === 'pointer' ? type : undefined;
    const stride = sizeOf(child);
    const elementType = pointerType ? projectedPointerType(pointerType, 'one', child, { stride }) : child;
    const elementFact =
      byPointer && hasUndefinedMemory(compiled)
        ? {
            value: zero ? this.zeroPointer(undefinedValue(elementType) as Pointer, child) : undefinedValue(elementType),
          }
        : undefined;
    const readElement = byPointer
      ? (value: Value, index: number) => {
          const view = viewOf(value);
          const pointer = new Pointer(view.slots, view.start + index);
          return zero ? this.zeroPointer(pointer, child, value) : pointer;
        }
      : (value: Value, index: number) => {
          if (zero) return undefinedValue(child);
          const view = viewOf(value);
          return view.slots.slots[view.start + index];
        };
    const fact = staticResultOf(compiled);
    const mutableComptimeElements = unrolled && readsElement && this.comptimeReferenceOwner(fact?.value);
    const knownElements =
      fact && (byPointer || type.kind === 'array' || mutableComptimeElements || compileTimeReadable(fact.value));
    return {
      rootType: type,
      type: elementType,
      elementTypeAt:
        pointerType && unrolled
          ? (index) => projectedPointerType(pointerType, 'one', child, BigInt(index) * BigInt(stride))
          : undefined,
      elementFact,
      constantElement: knownElements
        ? (index) =>
            elementFact ??
            this.constantResult(
              [compiled],
              ([value]) => {
                const element = readElement(value, index);
                return mutableComptimeElements ? this.copyForCompilation(element, child, span) : element;
              },
              span
            )
        : undefined,
      loadType: readsElement || (byPointer && type.kind === 'pointer' && type.size === 'one') ? child : undefined,
      evaluate,
      staticLength,
      lengthOf: (_frame, value) => staticLength ?? viewOf(value).length,
      element:
        byPointer || zero
          ? readElement
          : (value, index, frame) => copyForFrame(frame, readElement(value, index), child),
    };
  }

  /** `inline for`, which the compiler unrolls, binding each capture to a value it may know. */
  // code-gauge-allow functionCognitiveComplexity -- Keeps lexical captures and early exits with the unrolled loop.
  // code-gauge-allow functionNcss -- Keeps lexical captures and early exits with the unrolled loop.
  private inlineFor(
    expression: ExpressionOf<'for'>,
    sources: readonly ForSource[],
    resultType: Type | undefined,
    asStatement: boolean,
    conditionalOperandExit: boolean
  ): { stmt: Stmt; value: TExpr } {
    const fn = this.currentFn(expression);
    const operandSlots = expression.operands.map(() => this.localSlot());
    const known = sources.map((source, index) =>
      source.kind === 'range' && !source.end
        ? undefined
        : this.inlineElements(source, expression.operands[index], expression.captures[index], operandSlots[index])
    );
    const lengths = known.flatMap((each) => (each ? [each.elements.length] : []));
    if (lengths.length === 0) this.error(expression, 'for の対象には、長さの決まるものが1つ以上要ります。');
    if (lengths.some((length) => length !== lengths[0])) this.error(expression, 'for の対象の長さがそろっていません。');
    const count = lengths[0];
    const operands = sources.map((source, index) =>
      source.kind === 'range' && !source.end
        ? this.inlineRange(source, expression.operands[index], count)
        : known[index]!
    );
    const columns = operands.map((operand) => operand.elements);
    const target: JumpTarget = {
      ...this.loopTarget(expression, asStatement ? undefined : resultType),
      unrollDepth: this.context.runtimeConditionDepth,
    };
    const row = this.stepRow(expression);
    const iterations: {
      body: Exec;
      slots: number[];
      evaluators: TExpr['eval'][];
      bindings: (LocalBinding | undefined)[];
    }[] = [];
    let noreturn = false;
    let exhausted = true;
    for (let position = 0; position < count; position++) {
      target.continued = false;
      this.compilationBudget.spend();
      this.countUnrolledIteration(expression);
      const locals = new Map<string, LocalBinding>();
      const elements = columns.map((column) => {
        const element = column[position];
        return typeof element === 'function' ? element() : element;
      });
      const bindings = expression.captures.map((capture, index) => {
        if (!capture || isDiscardName(capture)) return;
        const element = elements[index];
        const fact = staticResultOf(element);
        const binding = {
          ...this.newLocal(capture.name, element.type, true),
          known: fact !== undefined,
          value: fact?.value,
        };
        locals.set(capture.name, binding);
        return binding;
      });
      const evaluators = bindings.flatMap((binding, index) => {
        if (!binding) return [];
        const snapshot = this.traceComptimeReference(binding, expression);
        return [snapshot ? () => snapshot : elements[index].eval];
      });
      fn.targets.push(target);
      try {
        const body = this.withScope({ locals, parent: this.scope }, () => this.loopBody(expression.body, false));
        const slots = bindings.flatMap((binding) => (binding ? [binding.slot] : []));
        iterations.push({
          body: clearingLocals(slots, body.exec),
          slots,
          evaluators,
          bindings,
        });
        if (body.noreturn && !target.continued) {
          noreturn = !target.broken;
          exhausted = false;
          break;
        }
        if (conditionalOperandExit) this.error(expression, 'inline for の反復が、実行時に決まる条件の中にあります。');
      } finally {
        fn.targets.pop();
      }
    }
    const evaluateOperands = operands.map((operand) => operand.evaluateOperand);
    return this.unrolledLoop(
      expression,
      { target, exhausted, noreturn, asStatement },
      iterations.length,
      (frame, index) => {
        const iteration = iterations[index];
        for (const [position, slot] of iteration.slots.entries())
          frame.slots[slot] = iteration.evaluators[position](frame);
        frame.runtime.steps.stepBinding(
          row,
          iteration.bindings.some((binding) => bindingStoresAnswer(binding, frame))
        );
        return loopExit(runBody(iteration.body, frame, target.id), target.id);
      },
      {
        slots: operandSlots,
        prepare: (frame) => {
          for (const [index, evaluate] of evaluateOperands.entries()) {
            if (!evaluate) continue;
            const value = evaluate(frame);
            frame.slots[operandSlots[index]] = value;
            const source = sources[index];
            if (source.kind === 'sequence') frame.temporaries.push({ value, type: source.value.type });
          }
        },
      }
    );
  }

  // code-gauge-allow functionCognitiveComplexity -- Both operand representations yield the same indexed values while retaining capture types.
  private inlineElements(
    input: ForSource,
    operand: ExpressionOf<'for'>['operands'][number],
    capture: Capture | undefined,
    slot: number
  ): { elements: InlineElement[]; evaluateOperand?: TExpr['eval'] } {
    if (input.kind === 'range') return this.inlineRange(input, operand);
    const source = input.value;
    const type = source.type;
    const pointee = type.kind === 'pointer' && type.size === 'one' ? type.child : type;
    if (pointee.kind === 'struct' && pointee.isTuple) {
      return this.inlineTuple(source, pointee, capture, slot, operand);
    }
    const plan = this.forOperand(source, capture, operand, true);
    const fact = staticResultOf(source);
    const count =
      type.kind === 'pointer' && type.size === 'slice' && !(fact?.value instanceof Slice)
        ? undefined
        : plan.staticLength;
    if (count === undefined) this.error(operand, 'inline for の対象の長さがコンパイルのときに決まりません。');
    this.compilationBudget.spend(Number(count));
    const evaluate = source.known ? source.eval : (frame: Frame) => frame.slots[slot];
    const hasCapture = capture && !isDiscardName(capture);
    const owner = this.comptimeReferencedVarOf(source);
    const variable = capture?.byPointer ? owner : undefined;
    const elementAt = (index: number): TExpr => {
      const elementType = plan.elementTypeAt?.(index) ?? plan.type;
      const value = hasCapture ? plan.constantElement?.(index) : undefined;
      return value
        ? this.comptimeVarReference(known(elementType, value.value, operand), variable)
        : runtime(elementType, (frame) => plan.element(evaluate(frame), index, frame), operand);
    };
    const elements = Array.from({ length: Number(count) }, (_, index) =>
      owner && hasCapture && !capture?.byPointer ? () => elementAt(index) : elementAt(index)
    );
    return { elements, evaluateOperand: source.known ? undefined : plan.evaluate };
  }

  /** The indexes of a range operand, which an open range `start..` takes as many of as the other operands have. */
  private inlineRange(
    range: ForRange,
    operand: Span,
    openCount?: number
  ): { elements: InlineElement[]; evaluateOperand?: TExpr['eval'] } {
    const effects: TExpr['eval'][] = [];
    const knownBound = (bound: TExpr): bigint => {
      const fact = staticResultOf(bound);
      if (!fact) return this.knownValue(bound, '範囲') as bigint;
      if (!bound.known) effects.push(bound.eval);
      return fact.value as bigint;
    };
    const start = knownBound(range.start);
    let count = openCount ?? 0;
    if (range.end) {
      const end = knownBound(range.end);
      if (end < start) this.error(operand, '範囲の始まりが終わりより大きくなっています。');
      count = Number(end - start);
    }
    this.compilationBudget.spend(count);
    return {
      elements: Array.from({ length: count }, (_, index) => () => {
        const current = start + BigInt(index);
        if (!fitsInt(current, USIZE)) this.error(operand, `範囲の値 ${current} は usize 型に入りません。`);
        return known(USIZE, current, operand);
      }),
      evaluateOperand:
        effects.length > 0
          ? (frame) => {
              for (const evaluate of effects) evaluate(frame);
              return;
            }
          : undefined,
    };
  }

  private inlineTuple(
    source: TExpr,
    type: Extract<Type, { kind: 'struct' }>,
    capture: Capture | undefined,
    slot: number,
    span: Span
  ): { elements: TExpr[]; evaluateOperand?: TExpr['eval'] } {
    const pointer = source.type.kind === 'pointer';
    if (capture?.byPointer && !pointer)
      this.error(span, 'タプルを |*x| で受け取るには、inline for (&tuple) |*x| と書いてください。');
    const compiled = source.known
      ? source
      : { ...runtime(source.type, (frame) => frame.slots[slot], span), staticResult: staticResultOf(source) };
    const value = pointer ? this.dereferenced(compiled, span) : compiled;
    const fields = this.structFields(type, span);
    this.compilationBudget.spend(fields.length);
    const elements = fields.map((field, index) => {
      if (!pointer) return this.tupleElement(value, index, field, span);
      const member = this.structField(value, type, field.name, span);
      return capture?.byPointer ? this.addressOf(member) : member;
    });
    return {
      elements,
      evaluateOperand: source.known ? undefined : (frame) => copyForFrame(frame, source.eval(frame), source.type),
    };
  }

  // Switch ------------------------------------------------------------------------------------------------------------

  private switchStatement(
    expression: ExpressionOf<'switch'>,
    resultType: Type | undefined,
    asStatement: boolean
  ): { stmt: Stmt; value: TExpr } {
    const source = this.compile(expression.operand);
    if (source.type.kind === 'noreturn') return { stmt: this.valueStmt(source), value: source };
    const operand = this.stageControlOperand(
      source,
      expression.cases.some((each) => each.capture?.byPointer)
    );
    const frame = this.activeComptimeFrame();
    return frame && expression.label
      ? this.comptimeSwitch(expression, resultType, asStatement, operand, frame)
      : this.lowerSwitch(expression, resultType, asStatement, operand);
  }

  private comptimeSwitch(
    expression: ExpressionOf<'switch'>,
    resultType: Type | undefined,
    asStatement: boolean,
    initial: TExpr,
    frame: Frame
  ): { stmt: Stmt; value: TExpr } {
    const id = {};
    let operand = initial;
    for (;;) {
      const compiled = this.lowerSwitch(expression, resultType, asStatement, operand, id);
      try {
        const result = this.runComptimeFrame(expression, () => {
          if (!asStatement) return compiled.value.eval(frame);
          const completion = compiled.stmt.exec(frame);
          if (completion) throw completion;
        });
        const value = known(asStatement ? VOID : compiled.value.type, result, expression);
        return { stmt: this.valueStmt(value), value };
      } catch (error) {
        if (!(error instanceof Jump && error.kind === 'continue' && error.target === id)) throw error;
        operand = known(error.type ?? operand.type, error.value, operand.span);
        this.runComptimeFrame(expression, () => frame.runtime.backwardBranch(expression.row));
      }
    }
  }

  private lowerSwitch(
    expression: ExpressionOf<'switch'>,
    resultType: Type | undefined,
    asStatement: boolean,
    operand: TExpr,
    stagedSwitch?: object
  ): { stmt: Stmt; value: TExpr } {
    const fn = this.currentFn(expression);
    const operandResult = staticResultOf(operand);
    let operandType = operand.type;
    if (operandType.kind === 'comptime_int' && !operandResult)
      this.error(expression.operand, 'switch の値が決まりません。');
    const union = operandType.kind === 'union' ? operandType : undefined;
    const unionFields = union ? this.unionFields(union) : undefined;
    if (union && !union.tagType) this.error(expression.operand, 'タグのない union は、switch で分けられません。');
    const tagType: Type = union ? (union.tagType as EnumType) : operandType;
    if (tagType.kind === 'error_set') this.resolveConsumedErrors(tagType, operand.span);
    const enumTags = union ? this.enumFields(tagType as EnumType) : undefined;
    const tagsByName = enumTags ? this.fieldIndexes(enumTags) : undefined;
    const fieldsByTag = new Map<unknown, UnionField>();
    if (unionFields && enumTags) {
      const fieldsByName = this.fieldIndexes(unionFields);
      for (const tag of enumTags) {
        this.compilationBudget.spend();
        const index = fieldsByName.get(tag.name);
        if (index !== undefined) fieldsByTag.set(tag.value, unionFields[index]);
      }
    }

    if (
      operandType.kind === 'pointer' ||
      operandType.kind === 'optional' ||
      operandType.kind === 'struct' ||
      operandType.kind === 'float'
    ) {
      // Zig points at the first string a prong lists.
      const text = expression.cases.flatMap((each) => each.items).find((item) => item.value.kind === 'string');
      if (text) this.error(text, '文字列では switch できません（std.mem.eql で比べてください）。');
      this.error(expression.operand, `${typeName(operandType)} 型の値は、switch で分けられません。`);
    }
    const target: JumpTarget = {
      id: stagedSwitch ?? {},
      scope: this.scope,
      conditionDepth: this.context.runtimeConditionDepth,
      label: expression.label?.name,
      kind: 'switch',
      resultType: asStatement ? undefined : resultType,
      breaks: [],
      broken: false,
      operandType,
    };
    // The values each prong matches, as keys: bigints for integers and enums, names for errors, and booleans.
    const keyOf = (value: Value): unknown => {
      if (union) {
        const field = unionFields?.[activeUnionIndex(value as ZUnion, 'switch on corrupt value')];
        const index = field ? tagsByName?.get(field.name) : undefined;
        return index === undefined ? undefined : enumTags?.[index].value;
      }
      if (value instanceof ErrorValue) return value.name;
      return value;
    };
    interface Prong {
      values: unknown[];
      ranges: [bigint, bigint][];
      body: Stmt | undefined;
      value: TExpr | undefined;
      bind?: (frame: Frame, operand: Value, pointer: Pointer | undefined) => void;
      isElse: boolean;
      /** Whether the prong is `_ =>`, which a non-exhaustive enum's unnamed values take. */
      isUnnamed?: boolean;
      inline?: Map<unknown, { body: Stmt | undefined; value: TExpr | undefined; bind?: Prong['bind'] }>;
    }
    const seen = new Map<unknown, Span>();
    const matches = expression.cases.map((each) => ({
      each,
      match: this.switchMatches(each, tagType, Boolean(union), keyOf, seen),
    }));
    this.checkCaseRanges(seen);
    const prongs: Prong[] = [];
    let elseProng: Prong | undefined;
    // A labeled switch may `continue` into any prong, so only an unlabeled one skips the prongs it never reaches.
    const selection =
      operandResult && (!expression.label || stagedSwitch)
        ? { ...operandResult, key: keyOf(operandResult.value) }
        : undefined;
    const reached = selection && this.reachedCase(matches, selection.key, tagType);
    const capture = reached?.capture;
    const selectedAddress = capture?.byPointer && !isDiscardName(capture) ? this.addressOf(operand) : undefined;
    const addressResult = selectedAddress && staticResultOf(selectedAddress)?.value;
    const selectedPointer = addressResult instanceof Pointer ? addressResult : undefined;
    fn.targets.push(target);
    try {
      for (const { each, match } of matches) {
        const compileProng = (): unknown =>
          this.switchProng(
            each,
            {
              skipped: reached !== undefined && each !== reached,
              knownOperand: each === reached && selection ? { ...selection, pointer: selectedPointer } : undefined,
              operand,
              operandType,
              tagType,
              union,
              unionFields,
              fieldForTag: (key) => fieldsByTag.get(key),
              resultType: target.resultType,
              asStatement,
              seen,
            },
            match
          );
        // A switch on a runtime value branches on a runtime condition, where a `comptime var` must not change.
        const prong = reached ? compileProng() : this.underRuntimeCondition(compileProng);
        if (each.isElse) {
          if (elseProng) this.error(each, 'else の枝が2つあります。');
          elseProng = prong as Prong;
        } else {
          prongs.push(prong as Prong);
        }
      }
    } finally {
      fn.targets.pop();
    }
    const unnamedProng = prongs.find((prong) => prong.isUnnamed);
    if (unnamedProng && (tagType.kind !== 'enum' || tagType.exhaustive)) {
      this.error(expression, '「_」の枝は、「_」で終わる enum の switch にだけ書けます。');
    }
    const namedValues =
      unnamedProng && tagType.kind === 'enum'
        ? enumLookup(this.enumFields(tagType), () => this.spendCompilation()).byValue
        : undefined;
    this.checkExhaustive(expression, tagType, seen, elseProng !== undefined || unnamedProng !== undefined, union);
    // Dispatch: a map from keys to prongs, then the ranges, then else.
    const table = new Map<unknown, Prong>();
    for (const prong of prongs) for (const value of prong.values) table.set(value, prong);
    const ranged = prongs.flatMap((prong) => prong.ranges.map(([low, high]) => ({ low, high, prong })));
    ranged.sort((a, b) => (a.low < b.low ? -1 : a.low > b.low ? 1 : 0));
    const find = (key: unknown, frame: Frame): Prong | undefined => {
      const direct = table.get(key);
      if (direct) return direct;
      if (typeof key === 'bigint') {
        let start = 0;
        let end = ranged.length;
        while (start < end) {
          frame.runtime.spend();
          const middle = start + Math.floor((end - start) / 2);
          const range = ranged[middle];
          if (key < range.low) end = middle;
          else if (key > range.high) start = middle + 1;
          else return range.prong;
        }
        if (unnamedProng && !namedValues?.has(key as bigint)) return unnamedProng;
      }
      return elseProng;
    };
    const values = [...prongs, ...(elseProng ? [elseProng] : [])]
      .map((prong) => prong.value)
      .filter((value): value is TExpr => value !== undefined);
    let type: Type = VOID;
    if (!asStatement) {
      const all = [...values, ...target.breaks.map((site) => site.value)];
      for (const prong of [...prongs, ...(elseProng ? [elseProng] : [])]) {
        for (const each of prong.inline?.values() ?? []) if (each.value) all.push(each.value);
      }
      type =
        target.resultType && !this.requiresComptime(target.resultType, expression)
          ? target.resultType
          : all.length > 0
            ? this.peerType(all, expression)
            : VOID;
      for (const site of target.breaks) site.final = this.coerce(site.value, type, site.value.span);
    }
    const coerced = new Map<TExpr, TExpr>();
    const valueOf = (value: TExpr | undefined): TExpr | undefined => {
      if (!value || asStatement) return value;
      let result = coerced.get(value);
      if (!result) {
        result = this.coerce(value, type, value.span);
        if (!selection) this.refuseComptimeVarReference(result, value.span);
        coerced.set(value, result);
      }
      return result;
    };
    const evaluators = new Map<object, ((frame: Frame) => Value) | undefined>();
    for (const prong of [...prongs, ...(elseProng ? [elseProng] : [])]) {
      evaluators.set(prong, valueOf(prong.value)?.eval);
      for (const each of prong.inline?.values() ?? []) evaluators.set(each, valueOf(each.value)?.eval);
    }
    const evaluateOperand = operand.eval;
    const place = operand.place;
    const needsPointer = expression.cases.some((each) => each.capture?.byPointer);
    const locate = selectedPointer ? selectedAddress?.eval : needsPointer ? place?.locate : undefined;
    const { id } = target;
    const switchRow = expression.row;
    const run = (frame: Frame): Jump | { value: Value } | undefined => {
      let pointer = locate?.(frame) as Pointer | undefined;
      let value = pointer ? pointer.load() : evaluateOperand(frame);
      for (let first = true; ; first = false) {
        frame.runtime.spend();
        if (!first) frame.runtime.backwardBranch(switchRow);
        const key = keyOf(value);
        const prong = find(key, frame);
        if (!prong) return panic(PANIC.unreachable);
        const chosen = prong.inline?.get(key) ?? prong;
        chosen.bind?.(frame, value, pointer);
        let completion: Jump | undefined;
        let result: Value;
        try {
          if (chosen.body) {
            completion = chosen.body.exec(frame);
          } else {
            const evaluate = evaluators.get(chosen);
            result = evaluate?.(frame);
          }
        } catch (error) {
          if (error instanceof Jump && error.target === id) completion = error;
          else throw error;
        }
        if (!completion) return { value: result };
        if (completion.target !== id) return completion;
        if (completion.kind === 'break') return { value: completion.value };
        if (stagedSwitch) return completion;
        value = completion.value;
        pointer = undefined;
      }
    };
    const allNoreturn =
      [...prongs, ...(elseProng ? [elseProng] : [])]
        .flatMap((prong) => (prong.inline ? [...prong.inline.values()] : [prong]))
        .every((prong) => (prong.body ? prong.body.noreturn : prong.value?.type.kind === 'noreturn')) && !target.broken;
    return {
      stmt: {
        exec: (frame) => {
          const result = run(frame);
          return result instanceof Jump ? result : undefined;
        },
        noreturn: allNoreturn,
      },
      value: this.checkedControlResult(
        {
          ...runtime(
            allNoreturn ? NORETURN : type,
            (frame) => {
              const result = run(frame);
              if (result instanceof Jump) throw result;
              return result?.value;
            },
            expression
          ),
          staticResult: this.singleReturningResult([
            ...[...coerced.entries()].filter(([source]) => source.type.kind !== 'noreturn').map(([, value]) => value),
            ...target.breaks
              .filter((site) => site.value.type.kind !== 'noreturn')
              .map((site) => site.final ?? site.value),
          ]),
        },
        Boolean(operandResult)
      ),
    };
  }

  private loopResult(target: JumpTarget, otherwise: TExpr | undefined, infinite: boolean, value: TExpr): TExpr {
    return this.checkedControlResult({
      ...value,
      staticResult: this.singleReturningResult([
        ...target.breaks.filter((site) => site.value.type.kind !== 'noreturn').map((site) => site.final ?? site.value),
        ...(!infinite && otherwise?.type.kind !== 'noreturn'
          ? [otherwise ? this.coerce(otherwise, value.type, value.span) : known(VOID, undefined, value.span)]
          : []),
      ]),
    });
  }

  private checkedControlResult(value: TExpr, knownControl = false): TExpr {
    // Code that the compiler runs gives its value when it runs, so no runtime condition chooses it.
    if (!this.runsAtCompileTime(value.span) && !knownControl && !staticResultOf(value))
      this.rejectRuntimeComptime(value.type, value.span);
    return value;
  }

  private rejectRuntimeComptime(type: Type, span: Span): void {
    if (this.requiresComptime(type, span)) {
      this.error(
        span,
        `${typeName(type)} 型の値が、実行時の条件で変わります（@as(i32, ...) のように型を決めてください）。`
      );
    }
  }

  private checkCaseRanges(seen: Map<unknown, Span>): void {
    const intervals: { low: bigint; high: bigint; span: Span }[] = [];
    for (const [key, span] of seen) {
      this.compilationBudget.spend();
      if (typeof key === 'bigint') intervals.push({ low: key, high: key, span });
      else if (Array.isArray(key)) intervals.push({ low: key[0], high: key[1], span });
    }
    intervals.sort((a, b) => {
      this.compilationBudget.spend();
      return a.low < b.low ? -1 : a.low > b.low ? 1 : 0;
    });
    for (let index = 1; index < intervals.length; index++) {
      this.compilationBudget.spend();
      if (intervals[index].low <= intervals[index - 1].high)
        this.error(intervals[index].span, '同じ値の枝が2つあります。');
    }
  }

  // code-gauge-allow functionCognitiveComplexity -- Validates the complete case domain before any body specialization.
  private switchMatches(
    each: SwitchCase,
    tagType: Type,
    union: boolean,
    keyOf: (value: Value) => unknown,
    seen: Map<unknown, Span>
  ): SwitchMatch {
    this.compilationBudget.spend();
    const values: unknown[] = [];
    const ranges: [bigint, bigint][] = [];
    const isUnnamed = each.items.some((item) => item.value.kind === 'identifier' && isDiscardName(item.value));
    if (isUnnamed && each.items.length > 1) this.error(each, '「_」の枝には、ほかの値を書けません。');
    for (const item of isUnnamed ? [] : each.items) {
      const first = this.knownValue(
        this.coerce(this.compile(item.value, tagType), tagType, item.value),
        'switch の枝の値'
      );
      if (item.last) {
        if (tagType.kind !== 'int' && tagType.kind !== 'comptime_int')
          this.error(item, '範囲（...）は、整数の switch にだけ書けます。');
        const last = this.knownValue(
          this.coerce(this.compile(item.last, tagType), tagType, item.last),
          'switch の枝の値'
        ) as bigint;
        if (last < (first as bigint)) this.error(item, '範囲の始まりが終わりより大きくなっています。');
        ranges.push([first as bigint, last]);
        seen.set([first as bigint, last], item);
        continue;
      }
      const key = union ? (first as bigint) : keyOf(first);
      if (seen.has(key)) this.error(item, '同じ値の枝が2つあります。');
      seen.set(key, item);
      values.push(key);
    }
    return { values, ranges, isUnnamed };
  }

  private switchProng(
    each: SwitchCase,
    context: {
      operand: TExpr;
      operandType: Type;
      tagType: Type;
      union: Extract<Type, { kind: 'union' }> | undefined;
      unionFields: { name: string; type: Type }[] | undefined;
      fieldForTag: (key: unknown) => UnionField | undefined;
      resultType: Type | undefined;
      asStatement: boolean;
      seen: Map<unknown, Span>;
      skipped: boolean;
      knownOperand?: { value: Value; key: unknown; pointer?: Pointer };
    },
    match: SwitchMatch
  ): unknown {
    this.compilationBudget.spend();
    const { operand, operandType, tagType, union, unionFields, fieldForTag, resultType, asStatement, seen } = context;
    const { values, ranges, isUnnamed } = match;
    if (each.tagCapture && !isDiscardName(each.tagCapture) && !each.isInline)
      this.error(each.tagCapture, 'タグを受け取れるのは inline の枝だけです。');
    if (context.skipped) {
      const never: Stmt = { exec: () => panic(PANIC.unreachable), noreturn: true };
      return {
        values,
        ranges,
        isElse: each.isElse,
        isUnnamed,
        body: asStatement ? never : undefined,
        value: asStatement ? undefined : known(NORETURN, undefined, each.body),
      };
    }
    const knownOperand = context.knownOperand;
    const capturePayload = Boolean(union && (!each.isElse || each.isInline));
    const captureFor = (keys: unknown[]): Type => {
      if (!union || !unionFields) return operandType;
      const types = keys.map((key) => {
        this.compilationBudget.spend();
        return fieldForTag(key)?.type ?? VOID;
      });
      if (types.some((type) => type !== types[0])) {
        this.error(each, 'この枝の値の型がそろわないので受け取れません（inline else を使ってください）。');
      }
      return types[0] ?? VOID;
    };
    // A pointer capture carries the alignment that `align(n)` gives the fields it captures, when they share one.
    // A capture shared by several fields is aligned no better than the weakest of them.
    const alignmentFor = (keys: unknown[]): number | undefined => {
      const fields = keys.map((key) => fieldForTag(key));
      if (fields.every((field) => field?.alignment === undefined)) return undefined;
      return Math.min(...fields.map((field) => field?.alignment ?? (field ? alignOf(field.type) : Infinity)));
    };
    const compileBody = (
      captureType: Type,
      tagValue: TExpr | undefined,
      alignment?: number
    ): {
      body: Stmt | undefined;
      value: TExpr | undefined;
      bind?: (frame: Frame, operand: Value, pointer: Pointer | undefined) => void;
    } => {
      const locals = new Map<string, LocalBinding>();
      let bind: ((frame: Frame, value: Value, pointer: Pointer | undefined) => void) | undefined;
      const capture = each.capture;
      if (capture && !isDiscardName(capture)) {
        if (capture.byPointer) {
          const payloadPointer =
            capturePayload && union ? this.unionPayloadPointer(union, captureType, each) : undefined;
          const owner = operand.place?.comptimeVar;
          const original =
            knownOperand?.pointer ?? (owner && knownOperand ? operand.place?.compileTimePointer : undefined);
          const constant = original && (payloadPointer ? payloadPointer(original) : original);
          if (constant && owner) this.recordComptimeReference(constant, owner);
          const pointerType = capturePayload
            ? this.fieldAddressType(operand, captureType, alignment)
            : this.placePointerType(operand);
          const binding = {
            ...this.newLocal(capture.name, pointerType, true),
            known: constant !== undefined,
            value: constant,
          };
          locals.set(capture.name, binding);
          bind = (frame, value, pointer) => {
            const source = pointer ?? new Pointer(new Cell(value), 0);
            frame.slots[binding.slot] = payloadPointer ? payloadPointer(source, value) : source;
          };
        } else {
          const fact = knownOperand ?? (capturePayload ? undefined : tagValue);
          const knownValue = capturePayload && fact ? (fact.value as ZUnion).slots[0] : fact?.value;
          const binding = {
            ...this.newLocal(capture.name, captureType, true),
            known: fact !== undefined,
            value: knownValue,
          };
          locals.set(capture.name, binding);
          bind = (frame, value) => {
            frame.slots[binding.slot] = copyForFrame(
              frame,
              capturePayload ? (value as ZUnion).slots[0] : value,
              binding.type
            );
          };
        }
      }
      if (each.tagCapture && !isDiscardName(each.tagCapture)) {
        const binding = {
          ...this.newLocal(each.tagCapture.name, tagType, true),
          known: Boolean(tagValue?.known),
          value: tagValue?.value,
        };
        locals.set(each.tagCapture.name, binding);
        const bindPayload = bind;
        bind = (frame, value, pointer) => {
          bindPayload?.(frame, value, pointer);
          frame.slots[binding.slot] = tagValue?.value;
        };
      }
      return this.withScope({ locals, parent: this.scope }, () => {
        const slots = [...locals.values()].map((binding) => binding.slot);
        if (asStatement) {
          const body = this.statementExpression(each.body, each.body);
          return { body: { ...body, exec: clearingLocals(slots, body.exec) }, value: undefined, bind };
        }
        const value = this.compile(each.body, resultType);
        return { body: undefined, value: { ...value, eval: clearingLocals(slots, value.eval) }, bind };
      });
    };
    if (each.isInline) {
      const keys = knownOperand
        ? [knownOperand.key]
        : each.isElse
          ? this.remainingKeys(tagType, seen, each)
          : [...values];
      if (!knownOperand && !each.isElse)
        for (const [first, last] of ranges) {
          this.compilationBudget.spend(Number(last - first + 1n));
          for (let key = first; key <= last; key++) keys.push(key);
        }
      const inline = new Map<
        unknown,
        {
          body: Stmt | undefined;
          value: TExpr | undefined;
          bind?: (frame: Frame, operand: Value, pointer: Pointer | undefined) => void;
        }
      >();
      for (const key of keys) {
        this.compilationBudget.spend();
        const tagValue = known(
          tagType,
          tagType.kind === 'error_set' ? ErrorValue.of(key as string) : (key as Value),
          each
        );
        inline.set(key, compileBody(captureFor([key]), tagValue, union ? alignmentFor([key]) : undefined));
      }
      const first = inline.values().next().value;
      return {
        values,
        ranges,
        body: first?.body,
        value: first?.value,
        bind: first?.bind,
        isElse: each.isElse,
        inline,
      };
    }
    // A prong of an error switch captures the errors it names, and an `else` prong those that no other prong names.
    const errorSwitch = each.capture !== undefined && operandType.kind === 'error_set';
    const captureType =
      errorSwitch && !each.isElse
        ? errorSetOf(values.map(String))
        : errorSwitch && operandType.names !== undefined
          ? errorSetOf(this.remainingKeys(tagType, seen, each).map(String))
          : !each.capture || each.isElse
            ? operandType
            : captureFor(values);
    const capturesFields = union && unionFields && each.capture && !each.isElse;
    const compiled = compileBody(captureType, undefined, capturesFields ? alignmentFor(values) : undefined);
    return { values, ranges, ...compiled, isElse: each.isElse, isUnnamed };
  }

  /** The prong a known operand takes: the one listing its value, else the `else` or `_` prong. */
  private reachedCase(
    matches: readonly { each: SwitchCase; match: SwitchMatch }[],
    key: unknown,
    tagType: Type
  ): SwitchCase | undefined {
    for (const { each, match } of matches) {
      this.compilationBudget.spend(1 + match.values.length + match.ranges.length);
      if (match.values.includes(key)) return each;
      if (typeof key === 'bigint' && match.ranges.some(([first, last]) => key >= first && key <= last)) return each;
    }
    const unnamed =
      tagType.kind === 'enum' &&
      !tagType.exhaustive &&
      !enumLookup(this.enumFields(tagType), () => this.spendCompilation()).byValue.has(key as bigint);
    const fallback = unnamed ? matches.find(({ match }) => match.isUnnamed)?.each : undefined;
    return fallback ?? matches.find(({ each }) => each.isElse)?.each;
  }

  /** The values of an enum, union, bool, or error set that no prong lists, which `else` matches. */
  private remainingKeys(tagType: Type, seen: Map<unknown, Span>, span: Span): unknown[] {
    let all: unknown[];
    if (tagType.kind === 'enum') {
      const fields = this.enumFields(tagType);
      if (!tagType.exhaustive) this.error(span, '名前のない enum の値は、inline else で列挙できません。');
      all = fields.map((field) => field.value);
    } else if (tagType.kind === 'bool') all = [true, false];
    else if (tagType.kind === 'error_set' && tagType.names) all = [...tagType.names];
    else return this.error(span, 'inline else は、enum・union・bool・エラー集合の switch にだけ書けます。');
    this.compilationBudget.spend(all.length);
    return all.filter((key) => !seen.has(key));
  }

  // code-gauge-allow functionNcss -- Keeps the analysis and the generated code of one construct together, as Zig's Sema does.
  // code-gauge-allow functionCognitiveComplexity -- Keeps the analysis and the generated code of one construct together, as Zig's Sema does.
  private checkExhaustive(
    expression: ExpressionOf<'switch'>,
    tagType: Type,
    seen: Map<unknown, Span>,
    hasElse: boolean,
    union: Extract<Type, { kind: 'union' }> | undefined
  ): void {
    let missing: (() => string[]) | undefined;
    let complete = false;
    let covered = false;
    if (tagType.kind === 'enum') {
      const fields = this.enumFields(tagType);
      complete = tagType.exhaustive;
      covered = seen.size === fields.length;
      missing = () => {
        this.compilationBudget.spend(fields.length);
        return fields.filter((field) => !seen.has(field.value)).map((field) => field.name);
      };
    } else if (tagType.kind === 'bool') {
      covered = seen.size === 2;
      missing = () => [true, false].filter((value) => !seen.has(value)).map(String);
      complete = true;
    } else if (tagType.kind === 'error_set' && tagType.names) {
      const names = tagType.names;
      covered = seen.size === names.size;
      missing = () => {
        this.compilationBudget.spend(names.size);
        return [...names].filter((name) => !seen.has(name));
      };
      complete = true;
    } else if (tagType.kind === 'int') {
      complete = coversRange(seen, tagType);
      if (!complete && !hasElse) this.error(expression, 'switch には、すべての値を扱うための else の枝が要ります。');
      if (complete && hasElse) this.unreachableElse(expression);
      return;
    } else if (!hasElse) {
      this.error(expression, 'switch には else の枝が要ります。');
      return;
    }
    if (!complete) {
      if (!hasElse) this.error(expression, 'switch には、すべての値を扱うための else の枝が要ります。');
      return;
    }
    if (!covered && !hasElse) {
      const what = union ? 'union' : tagType.kind === 'enum' ? 'enum' : '値';
      this.error(expression, `switch で扱っていない${what}の値があります: ${missing?.().join(', ')}`);
    }
    if (covered && hasElse) this.unreachableElse(expression);
  }

  private unreachableElse(expression: ExpressionOf<'switch'>): never {
    const prong = expression.cases.find((each) => each.isElse) ?? expression;
    return this.error(prong, 'すべての値を扱っているので、else の枝には決して来ません。');
  }

  // Try and catch -----------------------------------------------------------------------------------------------------

  // code-gauge-allow functionNcss -- Builds the payload and error exit from the same reached operand.
  protected compileTry(expression: ExpressionOf<'try'>, resultType: Type | undefined): TExpr {
    const fn = this.currentFn(expression);
    const operand = this.compile(
      expression.operand,
      expression.operand.kind === 'call' && expression.operand.callee.kind === 'enumLiteral' ? resultType : undefined
    );
    const type = operand.type;
    if (type.kind === 'noreturn') return operand;
    if (type.kind !== 'error_union') {
      return this.error(expression, `try はエラー共用体の値にだけ使えます（${typeName(type)} 型です）。`);
    }
    const errorSet = type.errorSet;
    const returnType = fn.returnType;
    const absorbed =
      !operand.known &&
      returnType.kind === 'error_union' &&
      this.absorbPendingErrors(returnType.errorSet, errorSet, () =>
        this.error(
          expression,
          `try で返すエラー ${typeName(errorSet)} は、戻り値の型 ${typeName(returnType)} に含まれません。`
        )
      );
    if (!absorbed) this.resolveConsumedErrors(errorSet, expression.operand);
    const neverFails = errorUnionCannotFail(operand);
    if (returnType.kind !== 'error_union' && !neverFails) {
      return this.error(expression, `エラーを返さない関数（${typeName(returnType)} 型）では、try は使えません。`);
    }
    if (!neverFails && !absorbed) this.recordErrors(type, operand);
    if (
      !neverFails &&
      !absorbed &&
      returnType.kind === 'error_union' &&
      fn.inferredErrors !== returnType.errorSet &&
      !errorSetIncludes(returnType.errorSet, errorSet)
    ) {
      this.error(
        expression,
        `try で返すエラー ${typeName(errorSet)} は、戻り値の型 ${typeName(returnType)} に含まれません。`
      );
    }
    const alwaysFails = staticResultOf(operand)?.value instanceof ErrorValue;
    const payload = alwaysFails ? NORETURN : type.payload;
    const { target } = fn;
    const evaluate = operand.eval;
    const facts = alwaysFails ? undefined : payloadFacts(operand);
    if (!neverFails) fn.inlineCall?.returns.push(undefined);
    const defers = neverFails ? undefined : this.compileExitDefers(expression, undefined, 'always');
    return {
      ...runtime(
        payload,
        (frame) => {
          const value = evaluate(frame);
          if (value instanceof ErrorValue) throw new Jump('return', target, value, undefined, defers);
          return value;
        },
        expression
      ),
      valueFacts: facts,
      staticResult: facts?.exact,
      knownLength: facts?.length,
    };
  }

  /** `x catch handler`; with `discarded`, as in `_ = x catch handler`, the payload and handler need no common type. */
  // code-gauge-allow functionNcss -- Keeps the success and error result conversions together.
  protected compileCatch(expression: ExpressionOf<'catch'>, resultType: Type | undefined, discarded = false): TExpr {
    const operand = this.stageControlOperand(this.compile(expression.operand));
    if (operand.type.kind === 'noreturn') return operand;
    const operandResult = staticResultOf(operand);
    const type = operand.type;
    const forward = this.destructuringPayload(expression);
    if (type.kind === 'error_set' && !expression.capture) {
      const handler = this.compile(expression.handler, resultType);
      return handler.known
        ? this.fixedResult(operand, handler.type, handler.value, expression)
        : runtime(
            handler.type,
            (frame) => {
              operand.eval(frame);
              return handler.eval(frame);
            },
            expression
          );
    }
    if (type.kind !== 'error_union') {
      return this.error(expression, `catch はエラー共用体の値にだけ使えます（${typeName(type)} 型です）。`);
    }
    this.resolveConsumedErrors(type.errorSet, expression.operand);
    if (errorUnionCannotFail(operand)) {
      if (discarded) this.rejectDiscardedError(type.payload, expression.operand);
      const raw = { ...this.derived(operand, type.payload, (value) => value), valueFacts: payloadFacts(operand) };
      const payload = forward ? forward(raw) : raw;
      return discarded
        ? this.derived(payload, VOID, () => {})
        : resultType
          ? this.coerce(payload, resultType, expression)
          : payload;
    }
    // `x catch unreachable` reports the error it did not expect.
    if (!expression.capture && unwrapParens(expression.handler).kind === 'unreachable') {
      // A library call the compiler folds still runs when the program does, as in Zig.
      const isCall = ['call', 'builtinCall'].includes(unwrapParens(expression.operand).kind);
      if (operand.known && operandResult?.value instanceof ErrorValue && !isCall) {
        this.error(
          expression,
          `エラー error.${operandResult.value.name} が返っているので、catch unreachable にはできません。`
        );
      }
      const evaluateOperand = operand.eval;
      const payload = runtime(
        type.payload,
        (frame) => {
          const value = evaluateOperand(frame);
          if (value instanceof ErrorValue) panic(`attempt to unwrap error: ${value.name}`);
          return value;
        },
        expression
      );
      return forward ? forward(payload) : payload;
    }
    if (operandResult?.value instanceof ErrorValue) {
      const handler = this.selectedBranch(
        expression.handler,
        this.captureBinding(expression.capture, type.errorSet, undefined),
        operand,
        (value) => value,
        discarded ? undefined : resultType,
        false
      ).value;
      if (discarded) {
        this.rejectDiscardedError(handler.type, expression.handler);
        return this.derived(handler, VOID, () => {});
      }
      return handler;
    }
    const capture = this.captureBinding(expression.capture, type.errorSet, undefined);
    // The handler runs only when the operand fails, which the program decides when it runs.
    const handler = this.underRuntimeCondition(() =>
      this.withCapture(capture, () =>
        this.compile(expression.handler, discarded ? undefined : (resultType ?? type.payload))
      )
    );
    if (discarded) {
      this.rejectDiscardedError(type.payload, expression.operand);
      this.rejectDiscardedError(handler.type, expression.handler);
    }
    const payloadSlot = this.localSlot();
    const rawPayload = {
      ...runtime(type.payload, (frame) => frame.slots[payloadSlot], expression),
      valueFacts: payloadFacts(operand),
    };
    const payloadValue = forward ? forward(rawPayload) : rawPayload;
    const resultTypeOf = discarded
      ? VOID
      : handler.type.kind === 'noreturn'
        ? payloadValue.type
        : this.peerType([payloadValue, handler], expression);
    const otherwise = discarded ? handler : this.coerce(handler, resultTypeOf, expression.handler);
    const evaluate = operand.eval;
    const evaluateHandler = clearingLocals(capture ? [capture.binding.slot] : [], otherwise.eval);
    const success = discarded ? payloadValue : this.coerce(payloadValue, resultTypeOf, expression);
    if (!discarded) {
      this.refuseComptimeVarReference(success, expression.operand);
      this.refuseComptimeVarReference(otherwise, expression.handler);
    }
    const bind = capture?.bind;
    return runtime(
      resultTypeOf,
      (frame) => {
        const value = evaluate(frame);
        if (value instanceof ErrorValue) {
          bind?.(frame, value);
          return evaluateHandler(frame);
        }
        frame.slots[payloadSlot] = value;
        try {
          return success.eval(frame);
        } finally {
          frame.slots[payloadSlot] = UNASSIGNED;
        }
      },
      expression
    );
  }

  protected intRange(type: IntType): [bigint, bigint] {
    return [minInt(type), maxInt(type)];
  }

  protected fitsIn(value: bigint, type: IntType): boolean {
    return fitsInt(value, type);
  }

  protected comptimeInt(): Type {
    return COMPTIME_INT;
  }
}

function comptimeTraceRow(frame: Frame, trace: ComptimeTraceSite, row: number | undefined): number | undefined {
  if (row === undefined || frame.fn === trace.fn) return row;
  return frame.runtime.frames[0]?.callRow ?? frame.callRow;
}

function resultLocationLeaves(
  expression: Expression,
  spend: () => void,
  context: { discard?: boolean; payloads?: Expression[]; partialIfs?: ExpressionOf<'if'>[] }
): Expression[] {
  const value = unwrapParens(expression);
  const leaves = (child: Expression): Expression[] => resultLocationLeaves(child, spend, context);
  if (value.kind === 'if') {
    if (value.otherwise || context.discard) return resultOperands(value).flatMap(leaves);
    if (context.partialIfs) {
      context.partialIfs.push(value);
      return leaves(value.consequent);
    }
  }
  if (value.kind === 'switch') return value.cases.flatMap((each) => leaves(each.body));
  if (value.kind === 'block' && value.label) return breakValues(value, value.label.name, false, spend).flatMap(leaves);
  if (value.kind === 'while' || value.kind === 'for') {
    return [...breakValues(value.body, value.label?.name, true, spend), ...resultOperands(value)].flatMap(leaves);
  }
  if (value.kind === 'catch' || (value.kind === 'binary' && value.operator === 'orelse')) {
    context.payloads?.push(value);
    return resultOperands(value).flatMap(leaves);
  }
  return [value];
}

// code-gauge-allow functionCognitiveComplexity -- The same syntax walk carries discard and destination initialization through aggregate result operands.
function collectOrderedInitializers(
  expression: Expression,
  operands: Set<Expression>,
  spend: () => void,
  discard: boolean
): void {
  for (const leaf of resultLocationLeaves(expression, spend, { discard })) {
    spend();
    if (leaf.kind === 'comptime' || leaf.kind === 'nosuspend') {
      collectOrderedInitializers(leaf.operand, operands, spend, discard);
      continue;
    }
    if (leaf.kind !== 'arrayInit' && leaf.kind !== 'structInit') continue;
    if (leaf.kind === 'arrayInit' && (discard || !leaf.type)) operands.add(leaf);
    if (leaf.type) continue;
    const values = leaf.kind === 'arrayInit' ? leaf.elements : leaf.fields.map((field) => field.value);
    for (const value of values) collectOrderedInitializers(value, operands, spend, discard);
  }
}

/** The operands that receive an expression's result location, as Zig forwards it. */
function resultOperands(expression: Expression): Expression[] {
  switch (expression.kind) {
    case 'if': {
      return expression.otherwise ? [expression.consequent, expression.otherwise] : [expression.consequent];
    }
    case 'switch': {
      return expression.cases.map((each) => each.body);
    }
    case 'catch': {
      return [expression.handler];
    }
    case 'binary': {
      return expression.operator === 'orelse' ? [expression.right] : [];
    }
    case 'while':
    case 'for': {
      return expression.otherwise ? [expression.otherwise] : [];
    }
    default: {
      return [];
    }
  }
}

// code-gauge-allow functionCognitiveComplexity -- The same syntax walk preserves explicit labels while nested loops consume unlabeled breaks.
function breakValues(
  expression: Expression,
  label: string | undefined,
  unlabeled: boolean,
  spend: () => void
): Expression[] {
  const values: Expression[] = [];
  const visit = (node: unknown, implicit: boolean): void => {
    if (!node || typeof node !== 'object') return;
    spend();
    const kind = 'kind' in node ? node.kind : undefined;
    if (kind === 'container' || kind === 'compiled') return;
    if (kind === 'break') {
      const jump = node as ExpressionOf<'break'>;
      if (jump.value && (jump.label ? jump.label.name === label : implicit)) values.push(jump.value);
    }
    const loop = kind === 'for' || kind === 'while';
    for (const [field, child] of Object.entries(node)) {
      const innerLoop = loop && (field === 'body' || field === 'continueExpression');
      visit(child, implicit && !innerLoop);
    }
  };
  visit(expression, unlabeled);
  return values;
}

/** The expression inside parentheses and `nosuspend`, which pass the value and its destination through unchanged. */
function unwrapParens(expression: Expression): Expression {
  return expression.kind === 'paren' || expression.kind === 'nosuspend' ? unwrapParens(expression.operand) : expression;
}

function compoundOperandType(type: Type, operator: string): Type | undefined {
  if (operator.startsWith('<<') || operator.startsWith('>>')) return undefined;
  if (type.kind === 'pointer' && (type.size === 'many' || type.size === 'c')) return undefined;
  return type;
}

// code-gauge-allow functionCognitiveComplexity -- The same unwind walk uses the completion to select regular and error-only defers.
function runDefers(frame: Frame, mark: number, completion: Jump | undefined, fnTarget: object | undefined): void {
  const error = completion && isErrorReturn(completion, fnTarget) ? completion.value : undefined;
  withHeldValues(
    frame,
    completion ? [completion.value] : [],
    () => {
      while (frame.defers.length > mark) {
        const deferred = frame.defers.pop();
        if (!deferred) break;
        if (deferred.source && completion?.defers?.unwound?.has(deferred.source)) continue;
        if (deferred.isErrdefer && error === undefined) continue;
        const action = deferred.source === undefined ? undefined : completion?.defers?.actions?.get(deferred.source);
        (action ?? deferred.run)(frame);
      }
    },
    completion?.type ? [completion.type] : undefined
  );
}

function isErrorReturn(jump: Jump, fnTarget: object | undefined): boolean {
  return jump.kind === 'return' && jump.target === fnTarget && jump.value instanceof ErrorValue;
}

/** Runs a loop's body, turning a jump that an expression in it throws into a completion. */
function runBody(body: Exec, frame: Frame, id: object): Jump | undefined {
  try {
    return body(frame);
  } catch (error) {
    if (error instanceof Jump && error.target === id) return error;
    throw error;
  }
}

function loopExit(completion: Jump | undefined, id: object): Jump | { value: Value } | undefined {
  if (!completion) return undefined;
  if (completion.target !== id) return completion;
  return completion.kind === 'break' ? { value: completion.value } : undefined;
}

function completeUnrolledTrace(
  frame: Frame,
  run: (frame: Frame) => Jump | { value: Value } | undefined,
  restore: Exec
): Jump | { value: Value } | undefined {
  let completion: Jump | { value: Value } | undefined;
  try {
    completion = run(frame);
  } catch (error) {
    if (!(error instanceof Jump)) throw error;
    completion = error;
  }
  if (!(completion instanceof Jump) || completion.kind !== 'return') restore(frame);
  return completion;
}

function runInlineWhileIteration(
  frame: Frame,
  { condition, body, continuation, binding }: InlineWhileIteration,
  id: object,
  row: number | undefined
): Jump | { value: Value } | undefined {
  condition?.(frame);
  if (binding) {
    frame.slots[binding.slot] = binding.value;
    frame.runtime.steps.stepBinding(row, bindingStoresAnswer(binding, frame));
  }
  try {
    const completion = loopExit(runBody(body, frame, id), id);
    if (completion || !continuation) return completion;
    const continued = loopExit(runBody(continuation, frame, id), id);
    if (!continued) frame.runtime.steps.step(row);
    return continued;
  } finally {
    if (binding) frame.slots[binding.slot] = UNASSIGNED;
  }
}

const reusableComptimeLoopKinds = new Set([
  'arrayInit',
  'arrayType',
  'assign',
  'binary',
  'block',
  'builtinType',
  'bool',
  'break',
  'continue',
  'deref',
  'expression',
  'field',
  'float',
  'for',
  'identifier',
  'if',
  'index',
  'integer',
  'null',
  'paren',
  'slice',
  'unary',
  'undefined',
  'var',
  'while',
]);

function reusableComptimeLoopType(type: Type, spend: () => void): boolean {
  spend();
  if (type.kind === 'array' || type.kind === 'pointer') return reusableComptimeLoopType(type.child, spend);
  return isScalarType(type) && type.kind !== 'enum' && type.kind !== 'error_set';
}

// code-gauge-allow functionCognitiveComplexity -- One syntax walk collects local names and rejects constructs that require separate analysis.
function reusableComptimeLoopSyntax(
  node: unknown,
  declared: Set<string>,
  referenced: Set<string>,
  spend: () => void
): boolean {
  if (!node || typeof node !== 'object') return true;
  spend();
  if ('kind' in node) {
    if (!reusableComptimeLoopKinds.has(String(node.kind))) return false;
    if ((node.kind === 'break' || node.kind === 'continue') && 'label' in node && node.label) return false;
    if (node.kind === 'identifier') {
      const identifier = node as ExpressionOf<'identifier'>;
      if (!isDiscardName(identifier)) referenced.add(identifier.name);
    }
    if (node.kind === 'for') {
      for (const capture of (node as ExpressionOf<'for'>).captures) {
        if (capture) declared.add(capture.name);
      }
    }
    if (node.kind === 'var') {
      const declaration = node as Extract<Statement, { kind: 'var' }>;
      if (!reusableComptimeLoopLocal(declaration)) return false;
      declared.add(declaration.name);
      return reusableComptimeLoopSyntax(declaration.value, declared, referenced, spend);
    }
  }
  return Object.values(node).every((child) => reusableComptimeLoopSyntax(child, declared, referenced, spend));
}

function reusableComptimeLoopLocal(declaration: Extract<Statement, { kind: 'var' }>): boolean {
  if (declaration.isComptime || declaration.alignment || declaration.addressSpace) return false;
  const type = declaration.type;
  if (!type) return true;
  if (type.kind !== 'identifier' && type.kind !== 'builtinType') return false;
  const primitive = primitiveType(type.name);
  return primitive !== undefined && isScalarType(primitive);
}

function forIterationCount(operands: readonly ForOperand[], values: readonly Value[], frame: Frame): bigint {
  let count: bigint | undefined;
  for (const [index, operand] of operands.entries()) {
    if (!operand.lengthOf) continue;
    const length = operand.lengthOf(frame, values[index]);
    if (count !== undefined && length !== count) panic(PANIC.forLengths);
    count = length;
  }
  return count ?? 0n;
}

function isTupleForSource(source: ForSource): boolean {
  if (source.kind !== 'sequence') return false;
  const { type } = source.value;
  const operand = type.kind === 'pointer' && type.size === 'one' ? type.child : type;
  return operand.kind === 'struct' && operand.isTuple;
}

function canUnrollForSource(source: ForSource): boolean {
  if (source.kind === 'range') return source.start.known && (source.end === undefined || source.end.known);
  const { value } = source;
  if (value.known) return true;
  const type = value.type.kind === 'pointer' && value.type.size === 'one' ? value.type.child : value.type;
  return type.kind === 'struct' && type.isTuple;
}

function conditionKind(type: Type, hasCapture: boolean): 'bool' | 'optional' | 'error_union' {
  if (type.kind === 'optional' || (hasCapture && nullablePayloadType(type))) return 'optional';
  if (type.kind === 'error_union') return 'error_union';
  return 'bool';
}

function bindingStoresAnswer(binding: LocalBinding | undefined, frame: Frame): boolean {
  return binding !== undefined && storesAnswerValue(binding.type, frame.slots[binding.slot]);
}

function storesAnswerValue(type: Type, value: Value): boolean {
  if (isScalarType(type)) return true;
  switch (type.kind) {
    case 'optional': {
      return storesAnswerValue(type.child, optionalPayload(value));
    }
    case 'error_union': {
      return value instanceof ErrorValue || storesAnswerValue(type.payload, value);
    }
    case 'pointer': {
      return (
        (type.size === 'slice' && type.child === U8) ||
        (type.size === 'one' && type.child.kind === 'array' && type.child.child === U8)
      );
    }
    default: {
      return false;
    }
  }
}

/** Whether an expression statement only calls functions, whose own steps show what it did. */
function isCallOnly(expression: Expression): boolean {
  switch (expression.kind) {
    case 'call':
    case 'builtinCall': {
      return true;
    }
    case 'try': {
      return isCallOnly(expression.operand);
    }
    case 'catch': {
      return isCallOnly(expression.operand);
    }
    case 'paren': {
      return isCallOnly(expression.operand);
    }
    default: {
      return false;
    }
  }
}

/** Whether an expression creates an object, as a call to an `init` function or a struct literal does. */
function isObjectCreation(expression: Expression): boolean {
  if (expression.kind === 'call') {
    const callee = expression.callee;
    const name =
      callee.kind === 'field' || callee.kind === 'identifier' || callee.kind === 'enumLiteral' ? callee.name : '';
    return name.startsWith('init');
  }
  if (expression.kind === 'structInit') return true;
  if (expression.kind === 'arrayInit')
    return expression.elements.length > 0 && expression.elements.every((element) => isObjectCreation(element));
  if (expression.kind === 'try' || expression.kind === 'paren') return isObjectCreation(expression.operand);
  return false;
}

function coversRange(seen: Map<unknown, Span>, type: IntType): boolean {
  const low = minInt(type);
  const high = maxInt(type);
  const count = high - low + 1n;
  let covered = 0n;
  for (const key of seen.keys()) {
    if (typeof key === 'bigint') covered++;
    else if (Array.isArray(key)) covered += (key[1] as bigint) - (key[0] as bigint) + 1n;
  }
  return covered >= count;
}

function isSelfType(type: Type, namespace: { name: string }): boolean {
  const target = type.kind === 'pointer' && type.size === 'one' ? type.child : type;
  return (
    (target.kind === 'struct' || target.kind === 'enum' || target.kind === 'union') && target.namespace === namespace
  );
}

export { isObjectCreation };

function copyJumpValue(value: TExpr): (frame: Frame) => Value {
  const evaluate = value.eval;
  return (frame) => copyForFrame(frame, evaluate(frame), value.type);
}

/** Writes a value into `holder.slots[index]`. */
interface ResultStore {
  exec: (frame: Frame, holder: Slots, index: number) => void;
  noreturn: boolean;
}

function withUnrolledOperands<T>(operands: UnrolledOperands, run: (frame: Frame) => T): (frame: Frame) => T {
  return clearingLocals(operands.slots, (frame) => {
    const mark = frame.temporaries.length;
    try {
      operands.prepare(frame);
      return run(frame);
    } finally {
      frame.temporaries.length = mark;
    }
  });
}

function clearingLocals<T>(slots: readonly number[], run: (frame: Frame) => T): (frame: Frame) => T {
  if (slots.length === 0) return run;
  return (frame) => {
    try {
      return run(frame);
    } finally {
      for (const slot of slots) frame.slots[slot] = UNASSIGNED;
    }
  };
}

function errorUnionCannotFail(value: TExpr): boolean {
  if (value.type.kind !== 'error_union') return false;
  const result = staticResultOf(value);
  return result
    ? !(result.value instanceof ErrorValue)
    : value.type.errorSet.resolved !== false && value.type.errorSet.names?.size === 0;
}
