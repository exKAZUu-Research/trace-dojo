import { CompileError, type SourceDiagnostic } from '../interpreter/diagnostics';
import { ExecutionBudget, isHostStackOverflow } from '../interpreter/limits';
import { misplacedAtomicMessage } from '../interpreter/traceAnnotations';
import { panic } from './arith';
import type { FunctionDeclaration, SourceFile, Span } from './ast';
import { checkSource } from './astCheck';
import { BufferMemorySpace } from './bufferMemory';
import { duringComptime, isInComptime } from './comptimeMemory';
import { FunctionInstance } from './functions';
import { withMemoryAccounting } from './memoryAccounting';
import { MemoryFault } from './memoryFault';
import { parseZig } from './parse';
import './library/registry';
import { PROCESS_INIT } from './library/std';
import { TURTLE } from './library/turtle';
import { BranchQuotaExceeded, CompileTimeCallDepthExceeded, Frame, Runtime, ZigPanic } from './runtime';
import { addDecls, FnRef, type TExpr } from './semaBase';
import { StatementCompiler } from './statements';
import { type Decl, type Namespace, type StructType, TYPE, type Type, typeName, VOID } from './types';
import { UnavailableOperation } from './unavailable';
import { type Slots, UNASSIGNED, type Value } from './values';

/** A container-level variable, which the trace shows as Java shows a static field. */
export interface GlobalVariable {
  name: string;
  type: Type;
  cell: Slots;
}

export interface CompiledProgram {
  bufferMemory: BufferMemorySpace;
  main: FunctionInstance;
  mainTakesInit: boolean;
  globals: GlobalVariable[];
}

export interface CompileOptions {
  /** The rows of `// atomic` annotations, when the program is traced. */
  atomicRows?: ReadonlySet<number>;
  budget?: ExecutionBudget;
}

export function compileSource(source: string, options: CompileOptions = {}): CompiledProgram {
  const budget = options.budget ?? new ExecutionBudget();
  return compileProgram(parseZig(source, budget), { ...options, budget });
}

/** Checks and compiles a file, starting from `main` and analyzing only what it uses, as Zig does. */
export function compileProgram(file: SourceFile, options: CompileOptions = {}): CompiledProgram {
  const budget = options.budget ?? new ExecutionBudget();
  const astErrors = checkSource(file, ['Turtle'], budget);
  if (astErrors.fatal) throw new CompileError(firstErrors(astErrors.errors));
  let compiled: CompiledProgram;
  try {
    const compiler = new Compiler(file, { ...options, budget });
    compiled = withMemoryAccounting(
      {
        space: compiler.bufferMemory,
        spend: (cost) => budget.spend(cost),
        reserve: (count) => compiler.reservePhysicalSlots(count),
      },
      () => compiler.compileMain()
    );
  } catch (error) {
    // Zig reports type errors together with unused locals and similar errors, which do not stop its analysis.
    if (!(error instanceof CompileError) || astErrors.errors.length === 0) throw error;
    throw new CompileError(firstErrors([...astErrors.errors, ...error.diagnostics]));
  }
  if (astErrors.errors.length > 0) throw new CompileError(firstErrors(astErrors.errors));
  budget.spend();
  return compiled;
}

function firstErrors(errors: readonly SourceDiagnostic[]): SourceDiagnostic[] {
  return errors.toSorted((a, b) => a.row - b.row).slice(0, 5);
}

class Compiler extends StatementCompiler {
  readonly bufferMemory = new BufferMemorySpace();
  protected readonly tracing: boolean;
  private readonly atomicRows: ReadonlySet<number>;
  private readonly atomicFunctions = new WeakSet<FunctionDeclaration>();
  private root_: StructType | undefined;

  constructor(
    private readonly file: SourceFile,
    options: CompileOptions
  ) {
    const root: Namespace = { name: 'main', decls: new Map() };
    super(root, options.budget);
    addDecls(root, file.members);
    if (!root.decls.has('Turtle')) {
      root.decls.set('Turtle', {
        kind: 'native',
        name: 'Turtle',
        resolve: () => ({ type: TYPE, value: TURTLE }),
      });
    }
    this.tracing = options.atomicRows !== undefined;
    this.atomicRows = options.atomicRows ?? new Set();
    this.checkAnnotations();
  }

  compileMain(): CompiledProgram {
    const decl = this.root.decls.get('main');
    const span: Span = { row: 0, col: 0, endRow: 0 };
    if (decl?.kind !== 'fn') return this.error(span, 'pub fn main() を宣言してください。');
    const syntax = decl.syntax;
    if (!syntax.isPub) this.error(syntax, "main は pub fn main() と宣言してください（'pub' が要ります）。");
    if (syntax.params.length > 1) this.error(syntax, 'main の引数は、なしか (init: std.process.Init) にしてください。');
    const argTypes: Type[] = [];
    if (syntax.params.length === 1) {
      const type = this.withScope({ namespace: this.root }, () =>
        syntax.params[0].type ? this.compileType(syntax.params[0].type) : undefined
      );
      if (type !== PROCESS_INIT)
        this.error(syntax.params[0], 'main の引数は (init: std.process.Init) にしてください。');
      argTypes.push(PROCESS_INIT);
    }
    this.runComptimeBlocks(this.file.comptimeBlocks, this.root);
    // The signature evaluates the declaration's attributes, such as align(...), as for any other function.
    this.declarationType(decl, syntax);
    const main = this.instantiate(new FnRef(decl), argTypes, syntax);
    this.compilePendingBodies();
    this.checkMainReturn(main, syntax);
    return {
      main,
      mainTakesInit: argTypes.length === 1,
      globals: this.globalVariables,
      bufferMemory: this.bufferMemory,
    };
  }

  private checkMainReturn(main: FunctionInstance, syntax: FunctionDeclaration): void {
    const type = main.returnType;
    const payload = type.kind === 'error_union' ? type.payload : type;
    const fine =
      payload.kind === 'void' ||
      payload.kind === 'noreturn' ||
      (payload.kind === 'int' && payload.bits === 8 && !payload.signed);
    if (!fine)
      this.error(
        syntax,
        `main の戻り値の型は void・u8・!void・!u8 のどれかにしてください（${typeName(type)} 型です）。`
      );
  }

  /** Every `// atomic` must stand on a function's header, from `fn` to the body's `{`. */
  private checkAnnotations(): void {
    if (this.atomicRows.size === 0) return;
    const rows = [...this.atomicRows].toSorted((a, b) => {
      this.compilationBudget.spend();
      return a - b;
    });
    const covered = new Set<number>();
    for (const fn of this.file.functions) {
      this.compilationBudget.spend();
      let low = 0;
      let high = rows.length;
      while (low < high) {
        this.compilationBudget.spend();
        const mid = low + Math.floor((high - low) / 2);
        if (rows[mid] < fn.row) low = mid + 1;
        else high = mid;
      }
      for (let index = low; index < rows.length && rows[index] <= fn.bodyRow; index++) {
        this.compilationBudget.spend();
        covered.add(rows[index]);
        this.atomicFunctions.add(fn);
      }
    }
    for (const row of rows) if (!covered.has(row)) throw new CompileError([{ row, message: misplacedAtomicMessage }]);
  }

  protected atomicRow(fn: FunctionDeclaration): boolean {
    return this.atomicFunctions.has(fn);
  }

  protected rootType(): Type {
    this.root_ ??= {
      kind: 'struct',
      isTuple: false,
      namespace: this.root,
      layout: 'auto',
      fields: [],
    };
    return this.root_;
  }

  /**
   * Runs code in the enclosing compile-time activation or in one that can only access the slots it owns.
   */
  protected evaluateAtCompileTime(expression: TExpr, firstSlot = Number.POSITIVE_INFINITY): Value {
    const frame =
      this.context.comptimeFrame?.frame ??
      this.createComptimeFrame(this.analyzedFunction() ?? new FunctionInstance('comptime', [], VOID), firstSlot);
    return this.runComptimeFrame(expression.span, () => expression.eval(frame));
  }

  protected createComptimeFrame(instance: FunctionInstance, firstSlot: number): Frame {
    const runtime = new Runtime(undefined, this.compilationBudget);
    runtime.bufferMemory = this.bufferMemory;
    runtime.branchCount = this.context.evalBranches;
    runtime.comptimeTrace = this.createComptimeTraceSink();
    const frame = new Frame(runtime, instance, undefined, 0);
    const outsideOwn = (key: string | symbol): boolean =>
      typeof key === 'string' && /^-?\d+$/.test(key) && Number(key) < firstSlot;
    frame.slots = new Proxy(frame.slots, {
      get: (target, key, receiver) => {
        if (outsideOwn(key)) panic('unable to resolve comptime value');
        return Reflect.get(target, key, receiver);
      },
      set: (target, key, value, receiver) => {
        if (outsideOwn(key)) panic('unable to resolve comptime value');
        // A block's locals outlive it here, as a pointer to one may leave the code with its value (no slot is reused).
        if (value === UNASSIGNED) return true;
        return Reflect.set(target, key, value, receiver);
      },
    });
    return frame;
  }

  runComptimeFrame<T>(span: Span, run: () => T): T {
    this.compilePendingBodies();
    try {
      return duringComptime(run);
    } catch (error) {
      return this.reportComptimeError(span, error);
    }
  }

  private reportComptimeError(span: Span, error: unknown): never {
    if (error instanceof MemoryFault) return this.error(span, 'undefined のポインタは参照できません。');
    if (error instanceof UnavailableOperation) return this.error(span, error.message);
    if (error instanceof BranchQuotaExceeded || error instanceof CompileTimeCallDepthExceeded)
      return this.error({ ...span, row: error.row ?? span.row }, error.message);
    if (isHostStackOverflow(error) && !isInComptime())
      return this.error(span, new CompileTimeCallDepthExceeded(span.row).message);
    if (error instanceof ZigPanic) {
      if (error.text === 'unable to resolve comptime value')
        return this.error(span, 'コンパイルのときに値が決まりません（実行時に決まる値を使っています）。');
      return this.error(span, `コンパイルのときの計算が失敗しました: ${error.text}`);
    }
    throw error;
  }

  protected declVisited(decl: Decl): void {
    void decl;
  }
}
