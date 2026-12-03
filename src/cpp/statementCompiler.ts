import { promote } from '../c/types';
import { isBaseAccessible } from './access';
import { AUTO, type Declared, hasAuto, isAuto, isDecltypeAuto } from './compilerBase';
import {
  conversionFunctions,
  convertArithmetic,
  implicitConversion,
  permitsQualificationConversion,
} from './conversions';
import { CppException, CppRuntimeError } from './errors';
import {
  constantExpr,
  type ConstantLocation,
  constantLocationOf,
  type Expr,
  type Initializer,
  type InitializerTarget,
  initializerWithConstancy,
  type MemberConstant,
  memberConstantOf,
  NO_CONSTANT_MEMBERS,
  type TemporaryBinding,
} from './expr';
import { ExpressionCompiler, hasMemberNamed } from './expressionCompiler';
import type { SharedClosure } from './lambdas';
import { SequenceValue } from './library/containerValues';
import { bindRetainedTemporary, constructArray, initializeAt, withTemporaries, zeroOf } from './objectCompiler';
import { expandPacks } from './packs';
import { parseAsDeclaration, parseInitializerArguments } from './parse';
import { erasePointee } from './pointerCasts';
import { isSubstitutionFailure } from './programTemplates';
import {
  BREAK,
  type Completion,
  CONTINUE,
  type Eval,
  type Exec,
  type Frame,
  GOTO,
  type LocalInfo,
  RETURN,
} from './runtime';
import { type ConstantReference, type Entity, Scope } from './scopes';
import { isObjectCreation, onlyCalls } from './stepRules';
import { fieldOf, fieldsOf, findReturnStatement, hasToken, type Syntax, tokenOf } from './syntax';
import {
  decay,
  type FunctionInfo,
  type GlobalInfo,
  hasVacuousInitialization,
  intMax,
  intMin,
  isArithmetic,
  isConstType,
  isInteger,
  isLibraryClass,
  isReferenceRelated,
  isScopedEnum,
  LONG,
  nonReference,
  pointerTo,
  referenceTo,
  sameType,
  type Type,
  typeName,
  unqualified,
  VOID,
  withConst,
} from './types';
import {
  ArrayStore,
  Box,
  CObject,
  destroyRetainedTemporary,
  endLifetime,
  holdValues,
  Liveness,
  Ptr,
  RetainedTemporary,
  type Store,
  UNINIT,
  type Value,
} from './values';

export type ReferenceBinding = {
  type: Extract<Type, { kind: 'reference' }>;
  isConstant?: boolean;
  memberConstant?: MemberConstant;
  foldedValue?: number | bigint;
  constantLocation?: ConstantLocation;
} & ({ loc: Eval<Ptr> } | { lifetime: TemporaryBinding });

/** The type an `auto` declarator deduced, which the declaration's other declarators must agree with. */
export interface AutoDeduction {
  name: string;
  type: Type;
}

export interface LocalDeclaration {
  exec: Exec;
  hasInitializer: boolean;
  createsObject: boolean;
  deduced?: AutoDeduction;
  type?: Type;
}

/** How statements compile: to closures that run them at once, or to coroutine statements that may suspend. */
export interface StatementMode<T> {
  statement: (node: Syntax) => T;
  statements: (nodes: readonly Syntax[]) => T;
  scopeExit: (run: T, scope: Scope) => T;
  exec: (exec: Exec) => T;
  /** Whether a statement may suspend, which only `statement` compiles. */
  suspends: (node: Syntax) => boolean;
}

export abstract class StatementCompiler extends ExpressionCompiler {
  /** Whether the program is compiled for tracing, where statements record steps. */
  abstract readonly recordsSteps: boolean;

  /** Records the step of a statement after it runs, as `StepTracker.runStatement` says. */
  withStep(row: number, exec: Exec, isOnlyCall = false): Exec {
    if (!this.recordsSteps || row < 0) return exec;
    return (frame) => frame.runtime.steps.runStatement(row, isOnlyCall, () => exec(frame));
  }

  /** Runs an expression as a full-expression, whose temporaries end their lifetime when it completes. */
  fullExpression<T>(run: Eval<T>): Eval<T> {
    return (frame) => withTemporaries(frame, run);
  }

  protected readonly execMode: StatementMode<Exec> = {
    statement: (node) => this.compileStatement(node),
    statements: (nodes) => this.compileStatements(nodes),
    scopeExit: (exec, scope) => this.withScopeExit(exec, scope),
    exec: (exec) => exec,
    suspends: () => false,
  };

  /** Compiles statements in a new block scope, whose variables end their lifetime when the block completes. */
  inScope(compile: () => Exec, scope = new Scope()): Exec {
    return this.inScopeWith(this.execMode, compile, scope);
  }

  protected inScopeWith<T>(mode: StatementMode<T>, compile: () => T, scope = new Scope()): T {
    this.context.scopes.push(scope);
    let run: T;
    try {
      run = compile();
    } finally {
      this.context.popScope();
    }
    return mode.scopeExit(run, scope);
  }

  /** Ends the lifetime of a scope's variables when its statements complete, however they complete. */
  withScopeExit(exec: Exec, scope: Scope): Exec {
    if (scope.slots.length === 0 && scope.statics.length === 0) return exec;
    return (frame) => {
      let completion: Completion;
      try {
        completion = exec(frame);
      } catch (error) {
        // Only a caught exception unwinds the stack; other errors end the program where they occur.
        if (error instanceof CppException) endScope(frame, scope);
        throw error;
      }
      endScope(frame, scope);
      return completion;
    };
  }

  compileBlock(node: Syntax): Exec {
    return this.inScope(() => this.compileStatements(node.children), new Scope());
  }

  /**
   * Compiles a statement list, which a `goto` to one of its own labels re-enters there; a label inside a nested
   * statement is reported as unsupported by `endBody`.
   */
  compileStatements(nodes: readonly Syntax[]): Exec {
    const labels = new Map<string, number>();
    for (const [index, node] of nodes.entries()) {
      for (const label of labelsIn(node)) labels.set(label, index);
    }
    const { enclosingLabels, scope } = this.context;
    enclosingLabels.push(labels);
    let compiled: Exec[];
    // The slots of the variables each statement declares in the block are `scope.slots` from its start to the next's.
    const slotStarts: number[] = [];
    const declarationStarts: number[] = [];
    try {
      compiled = nodes.map((node) => {
        slotStarts.push(scope.slots.length);
        declarationStarts.push(scope.declarations.length);
        return this.compileStatement(node);
      });
      slotStarts.push(scope.slots.length);
      declarationStarts.push(scope.declarations.length);
    } finally {
      enclosingLabels.pop();
    }
    if (labels.size === 0) {
      if (compiled.length === 1) return compiled[0];
      return (frame) => {
        for (const exec of compiled) {
          const completion = exec(frame);
          if (completion !== undefined) return completion;
        }
        return;
      };
    }
    // A jump past a declaration still makes its variables, which have vacuous initialization.
    const makeBypassed = (frame: Frame, from: number, to: number): void => {
      for (const { enter } of scope.declarations.slice(declarationStarts[from], declarationStarts[to])) {
        if (enter) enter(frame);
      }
    };
    return (frame) => {
      let index = 0;
      while (index < compiled.length) {
        const completion = compiled[index](frame);
        if (completion === GOTO && labels.has(frame.gotoLabel)) {
          const target = labels.get(frame.gotoLabel) as number;
          // Jumping back past a declaration ends the lifetime of its variable (C++20 [stmt.jump]p2).
          if (target <= index) {
            const slots = scope.slots.slice(slotStarts[target], slotStarts[index + 1]);
            endScope(frame, { slots, statics: [], destructibles: scope.destructibles });
          } else {
            makeBypassed(frame, index + 1, target);
          }
          index = target;
          continue;
        }
        if (completion !== undefined) return completion;
        index++;
      }
      return;
    };
  }

  /**
   * Ends a function's body, rejecting its `goto` statements whose label is missing, whose jump bypasses an
   * initialization, or whose jump the interpreter cannot make, described by `unreachable`.
   */
  protected endBody(unreachable: string): void {
    const { gotos, labels } = this.context;
    this.context.endBody();
    for (const { label, row, declarations, isReachable } of gotos) {
      const target = labels.get(label);
      if (!target) return this.error(row, `ラベル ${label} はありません。`);
      const bypassed = target.declarations.find((declaration) => !declaration.enter && !declarations.has(declaration));
      if (bypassed) {
        this.error(
          row,
          `goto でラベル ${label} へ移ると、変数（${bypassed.node.text.split('\n')[0]}）の初期化を飛び越えます。`
        );
      }
      if (!isReachable) this.unsupported(row, unreachable);
    }
  }

  compileStatement(node: Syntax): Exec {
    if (node.row >= 0) this.userRow = node.row;
    return this.budgeted(this.compileStatementBody(node));
  }

  private budgeted(exec: Exec): Exec {
    return (frame) => {
      frame.runtime.spend();
      return exec(frame);
    };
  }

  // code-gauge-allow functionNcss -- One case per statement kind, each delegating to its own compiler.
  private compileStatementBody(node: Syntax): Exec {
    switch (node.type) {
      case 'compound_statement': {
        return this.compileBlock(node);
      }
      case 'labeled_statement': {
        const label = (fieldOf(node, 'label') as Syntax).text;
        const previous = this.context.labels.get(label);
        if (previous) this.error(node.row, `ラベル ${label} はすでに ${previous.row + 1} 行目にあります。`);
        this.context.labels.set(label, { row: node.row, declarations: this.context.declarationsInScope() });
        const statement = node.children.find((child) => child.field !== 'label');
        return statement ? this.compileStatement(statement) : () => {};
      }
      case 'type_definition':
      case 'alias_declaration':
      case 'static_assert_declaration':
      case 'namespace_alias_definition': {
        this.declarationOnly(node);
        return () => {};
      }
      case 'goto_statement': {
        const label = (fieldOf(node, 'label') as Syntax).text;
        const isReachable = this.context.enclosingLabels.some((labels) => labels.has(label));
        const declarations = new Set(this.context.declarationsInScope());
        this.context.gotos.push({ label, row: node.row, declarations, isReachable });
        return this.withStep(node.row, (frame) => {
          frame.gotoLabel = label;
          return GOTO;
        });
      }
      case 'declaration': {
        return this.blockDeclaration(node);
      }
      case 'pragma_operator': {
        return () => {};
      }
      case 'expression_statement': {
        const declaration = this.misreadDeclaration(node);
        if (declaration) return this.blockDeclaration(declaration);
        return this.expressionStatement(node);
      }
      case 'if_statement': {
        return this.ifStatement(node);
      }
      case 'while_statement': {
        return this.whileStatement(node);
      }
      case 'do_statement': {
        return this.doStatement(node);
      }
      case 'for_statement': {
        return this.forStatement(node);
      }
      case 'for_range_loop': {
        return this.rangeFor(node);
      }
      case 'switch_statement': {
        return this.switchStatement(node);
      }
      case 'case_statement': {
        return this.error(node.row, 'case と default は switch 文の中にしか書けません。');
      }
      case 'break_statement': {
        if (this.context.loopDepth === 0 && this.context.switchDepth === 0) {
          this.error(node.row, 'break 文はループや switch 文の中にしか書けません。');
        }
        return () => BREAK;
      }
      case 'continue_statement': {
        if (this.context.loopDepth === 0) this.error(node.row, 'continue 文はループの中にしか書けません。');
        return () => CONTINUE;
      }
      case 'return_statement': {
        return this.returnStatement(node);
      }
      case 'try_statement': {
        return this.tryStatement(node);
      }
      case 'throw_statement': {
        return this.throwStatement(node);
      }
      case 'class_specifier':
      case 'struct_specifier':
      case 'union_specifier': {
        this.rejectAnonymousUnion(node);
        this.resolveTypeSpecifier(node);
        return () => {};
      }
      case 'enum_specifier': {
        this.resolveTypeSpecifier(node);
        return () => {};
      }
      case 'function_definition': {
        const assignment = asZeroAssignment(node);
        if (assignment) return this.compileStatementBody(assignment);
        return this.error(node.row, '関数の中に関数は定義できません（ラムダ式を使ってください）。');
      }
      case 'using_declaration': {
        this.usingDeclaration(node);
        return () => {};
      }
      case 'co_return_statement': {
        return this.coReturnStatement(node);
      }
      default: {
        return this.error(node.row, `${node.text.split('\n')[0]} は文として書けません。`);
      }
    }
  }

  /** A `co_return` outside a coroutine's resumable statements, such as in a handler of its `try`. */
  protected coReturnStatement(node: Syntax): Exec {
    return this.error(node.row, `${node.text.split('\n')[0]} は文として書けません。`);
  }

  /** Brings `std` names into scope, for `using namespace std;` or `using std::cout;`. */
  abstract usingDeclaration(node: Syntax): void;

  protected abstract tupleLikeSize(type: Type): number | undefined;
  protected abstract tupleLikeElement(source: Expr, index: number, row: number): Expr;

  // Declarations -----------------------------------------------------------------------------------------------------

  /**
   * The declaration an expression statement is when its comparisons start with a class template's name
   * (`std::bitset<8> b;`, `std::bitset<8> b = x;`), which the grammar reads as `std::bitset < 8 > b`.
   */
  private misreadDeclaration(node: Syntax): Syntax | undefined {
    let first: Syntax | undefined = node.children[0];
    while (
      first?.type === 'comma_expression' ||
      first?.type === 'binary_expression' ||
      first?.type === 'assignment_expression'
    ) {
      if (first.type === 'binary_expression' && tokenOf(first, ['<']) === '<') break;
      first = fieldOf(first, 'left');
    }
    const name = first?.type === 'binary_expression' ? fieldOf(first, 'left') : undefined;
    if (!name || !this.namedClassTemplate(name)) return undefined;
    return parseAsDeclaration(node);
  }

  /**
   * The type a variable declaration's specifiers give, where a class template's name without arguments takes the
   * arguments its only declarator's initializer deduces.
   */
  protected declarationType(node: Syntax): Type {
    const typeNode = fieldOf(node, 'type');
    const declarators = fieldsOf(node, 'declarator');
    if (!typeNode || declarators.length !== 1 || !this.namedClassTemplate(typeNode))
      return this.specifiedType(node, true);
    const [written] = declarators;
    // The grammar reads `S x(raw);` as a function's declaration, which names no type of a parameter.
    const declarator =
      written.type === 'function_declarator' ? (this.asDirectInitialization(written, written) ?? written) : written;
    const value =
      declarator.type === 'init_declarator' ? (fieldOf(declarator, 'value') ?? declarator.children[1]) : undefined;
    if (!value) return this.specifiedType(node, true);
    const nodes =
      value.type === 'argument_list' || value.type === 'initializer_list' ? expandPacks(this, value.children) : [value];
    const args = nodes.map((arg) => this.argument(arg));
    this.deducingLambdas = new Map();
    for (const [index, arg] of nodes.entries())
      if (arg.type === 'lambda_expression') this.deducingLambdas.set(arg, args[index]);
    return this.withDeducedClass(
      typeNode,
      args,
      () => this.specifiedType(node, true),
      value.type === 'initializer_list'
    );
  }

  /** A declaration among a block's statements, which the block records for the jumps that pass it. */
  private blockDeclaration(node: Syntax): Exec {
    const { exec, enter } = this.localDeclaration(node);
    if (enter !== undefined) this.context.scope.declarations.push({ node, enter });
    return exec;
  }

  private localDeclaration(
    node: Syntax,
    recordStep = true
  ): { exec: Exec; recordsStep: boolean; enter?: Exec | false } {
    try {
      return this.localDeclarationOf(node, recordStep);
    } finally {
      this.deducingLambdas = undefined;
    }
  }

  private localDeclarationOf(
    node: Syntax,
    recordStep: boolean
  ): { exec: Exec; recordsStep: boolean; enter?: Exec | false } {
    // A thread_local variable of a program with one thread is a static one.
    const isStatic =
      this.hasSpecifier(node, 'static') ||
      this.hasSpecifier(node, 'thread_local') ||
      this.hasSpecifier(node, '__thread');
    if (this.hasSpecifier(node, 'extern')) return this.blockExtern(node);
    const base = this.declarationType(node);
    const declarators = fieldsOf(node, 'declarator');
    if (declarators.length === 0) return this.error(node.row, '変数の名前を書いてください。');
    let recordsStep = false;
    let allCreate = true;
    const parts: Exec[] = [];
    let canEnter = true;
    let firstDeduced: AutoDeduction | undefined;
    for (const declarator of declarators) {
      const { exec, hasInitializer, createsObject, deduced, type } = isStatic
        ? this.staticDeclarator(base, declarator, node)
        : isDecltypeAuto(base)
          ? this.withSharedClosures(() => this.localDeclarator(base, declarator, node))
          : this.localDeclarator(base, declarator, node);
      firstDeduced = this.checkAutoDeduction(firstDeduced, deduced, declarator.row);
      parts.push(exec);
      if (hasInitializer || (type && !hasVacuousInitialization(type))) canEnter = false;
      if (hasInitializer || createsObject) recordsStep = true;
      if (!createsObject) allCreate = false;
    }
    const run: Exec = (frame) => {
      for (const part of parts) part(frame);
      return;
    };
    return {
      exec: recordStep && recordsStep ? this.withStep(node.row, run, allCreate) : run,
      recordsStep,
      enter: isStatic ? undefined : canEnter && run,
    };
  }

  /** `extern int g;` in a block, which names the namespace's variable of that name. */
  /**
   * The variable declaration `T name;` that a declaration `T name();` most likely means, when that one is valid: only
   * for a declarator that is the name and its empty parameter list, without constexpr, and of a type a variable can
   * have without an initializer (not void, a reference, const or auto, and default-constructible).
   */
  private plainVariableReading(declaration: Syntax, declarator: Syntax, declared: Declared): string | undefined {
    const fn = declared.function as Syntax;
    const parameters = fieldOf(fn, 'parameters') as Syntax;
    const isPlain =
      declarator === fn &&
      fieldOf(fn, 'declarator')?.type === 'identifier' &&
      parameters.end === fn.end &&
      !parameters.children.some((child) => child.isNamed) &&
      fieldsOf(declaration, 'declarator')[0] === declarator &&
      !this.hasSpecifier(declaration, 'constexpr');
    const { type } = declared;
    if (!isPlain || type.kind === 'void' || type.kind === 'reference' || isConstType(type) || hasAuto(type))
      return undefined;
    if (type.kind === 'class' && !this.defaultConstructs(type, declaration.row)) return undefined;
    return `${declaration.text.slice(0, declarator.start - declaration.start).trim()} ${declared.name ?? ''};`;
  }

  private defaultConstructs(type: Type, row: number): boolean {
    return this.unevaluated(() => {
      try {
        this.directInitialization(type, [], row);
        return true;
      } catch (error) {
        if (isSubstitutionFailure(error)) return false;
        throw error;
      }
    });
  }

  private blockExtern(node: Syntax): { exec: Exec; recordsStep: boolean } {
    const base = this.declarationType(node);
    for (const declarator of fieldsOf(node, 'declarator')) {
      const { name, type } = this.applyDeclarator(base, declarator);
      const entity = name === undefined ? undefined : this.globalScope.names.get(name);
      if (!name || entity?.kind !== 'global')
        return this.unsupported(node.row, '関数の中の extern の宣言で、まだ宣言されていない変数を宣言すること');
      // `extern int a[];` names an array of any bound.
      const matches =
        type.kind === 'array' && type.length === undefined && entity.global.type.kind === 'array'
          ? sameType(type.of, entity.global.type.of)
          : sameType(type, entity.global.type);
      if (!matches) return this.error(declarator.row, `変数 ${name} の型が、前の宣言と違います。`);
      this.context.scope.names.set(name, entity);
    }
    return { exec: () => {}, recordsStep: false };
  }

  private localDeclarator(base: Type, declarator: Syntax, declaration: Syntax): LocalDeclaration {
    const structured = structuredBinding(declarator, `\0binding ${declarator.start}`);
    if (structured) {
      // `auto [a, b] = e;` declares a hidden variable and names its elements (C++20 [dcl.struct.bind]).
      if (!hasAuto(base)) return this.error(declarator.row, '構造化束縛の型には auto を書いてください。');
      const saved = this.deducesArrays;
      this.deducesArrays = true;
      let hidden: LocalDeclaration;
      try {
        hidden = this.localDeclarator(base, structured.declarator, declaration);
      } finally {
        this.deducesArrays = saved;
      }
      const bind = this.bindElements(structured.names, structured.hidden, declarator.row);
      return {
        ...hidden,
        exec: (frame) => {
          hidden.exec(frame);
          return bind(frame);
        },
      };
    }
    const savedVariable = this.allowsVariableLength;
    this.allowsVariableLength = !this.isConstexpr(declaration) && !this.hasSpecifier(declaration, 'static');
    let declared: Declared;
    try {
      declared = this.applyDeclarator(base, declarator);
    } finally {
      this.allowsVariableLength = savedVariable;
    }
    const reread = declared.function ? this.asDirectInitialization(declarator, declared.function) : undefined;
    if (reread) return this.localDeclarator(base, reread, declaration);
    if (declared.function) {
      // `Point p();` declares a function though it is most likely meant as a variable, so the rejection says how to
      // write one.
      const variable = this.plainVariableReading(declaration, declarator, declared);
      const hint = variable === undefined ? '' : `（変数を作るなら ${variable} と書きます）`;
      return this.unsupported(declarator.row, `関数の中での関数の宣言${hint}`);
    }
    const name = declared.name as string;
    if (declared.nameNode?.type === 'qualified_identifier')
      return this.error(declarator.row, `${name} の宣言に :: は書けません。`);
    this.checkRedeclaration(name, declarator.row);
    const value = declarator.type === 'init_declarator' ? fieldOf(declarator, 'value') : undefined;
    let type = this.decltypeAutoType(declared.type, declarator, value, name);
    if (type.kind === 'reference') return this.referenceDeclarator(name, type, declarator);
    if (type.kind === 'void') return this.error(declarator.row, `void 型の変数 ${name} は作れません。`);
    if (type.kind === 'array' && type.variableLength) return this.variableLengthArray(name, type, value, declarator);
    let init: Initializer;
    let createsObject = false;
    let entity: Extract<Entity, { kind: 'local' }>;
    let deduced: AutoDeduction | undefined;
    const listType = isAuto(type) ? this.initializerListDeduction(declarator, value) : undefined;
    if (listType) type = listType;
    if (hasAuto(type)) {
      const source = this.autoInitializer(declarator, value, name);
      const expr = this.withInitializingName(name, type, () => this.compileExpression(source));
      type = this.deduceAuto(type, expr, declarator.row);
      createsObject =
        type.kind === 'class' &&
        expr.isTemporaryObject === true &&
        source === value &&
        value.type !== 'call_expression';
      init = this.copyInitializer(type, expr, declarator.row, value?.type === 'initializer_list');
      entity = this.declareVariable(name, type);
      entity.constant = isConstType(type) ? this.rvalue(expr).constant : undefined;
      deduced = { name, type: deducedType(declared.type, type) };
    } else {
      if (type.kind === 'array' && type.length === undefined && value) type = this.completeArrayType(type, value);
      if (type.kind === 'array' && type.length === undefined)
        return this.error(declarator.row, `配列 ${name} の大きさを書いてください。`);
      // The variable's name is usable in its own initializer (C++20 [basic.scope.pdecl]).
      entity = this.declareVariable(name, type);
      const compiled = this.initializerOf(type, value, declarator, name);
      init = compiled.init;
      entity.constant = compiled.constant;
      createsObject = compiled.createsObject;
    }
    entity.isConstexpr = this.isConstexpr(declaration);
    entity.foldedValue = this.initializerFoldedValue(type, init);
    if (entity.isConstexpr) {
      entity.constant = this.requireConstantInitializer(type, value, declarator.row, !hasToken(declarator, '='));
      entity.constantStore = this.constantObject(type, init);
    }
    // A constexpr variable holds its value from the start, as the compiler evaluated its initializer.
    const evaluated = entity.isConstexpr && isInteger(type) && !init.isConstant ? entity.constant : undefined;
    if (evaluated !== undefined) init = initializerWithConstancy(() => evaluated, true);
    if (this.isClassLike(type) && !value) createsObject = true;
    const { local } = entity;
    const destroy = this.destroyerOf(type, declarator.row);
    if (destroy) this.context.scope.destructibles.set(local.slot, destroy);
    // A variable must be declared before its initializer runs, which may name it (C++20 [basic.scope.pdecl]).
    const exec: Exec = (frame) => {
      this.initializeLocal(frame, local, (target) => init(frame, target));
      return;
    };
    return {
      exec: this.fullExpression(exec),
      hasInitializer: value !== undefined,
      createsObject: createsObject || (type.kind === 'class' && !value),
      deduced,
      type,
    };
  }

  /**
   * A variable-length array (`int a[n];`, a clang extension), whose elements are default-initialized when its
   * declaration runs, as many as its length then is.
   */
  private variableLengthArray(
    name: string,
    type: Extract<Type, { kind: 'array' }>,
    value: Syntax | undefined,
    declarator: Syntax
  ): LocalDeclaration {
    const { row } = declarator;
    if (value) return this.error(row, `大きさが定数でない配列 ${name} には、初期値を書けません。`);
    const length = type.variableLength as Eval<unknown>;
    const element = this.defaultInitializer(type.of, row);
    const destroyElement = this.destroyerOf(type.of, row);
    const { local } = this.declareVariable(name, type);
    const destroy = this.destroyerOf(type, row);
    if (destroy) this.context.scope.destructibles.set(local.slot, destroy);
    const exec: Exec = (frame) => {
      const count = Number(length(frame));
      this.initializeLocal(frame, local, (target) =>
        constructArray(
          frame,
          count,
          type.of,
          (current, slot) => element(current, slot instanceof CObject ? slot : undefined),
          destroyElement,
          target instanceof ArrayStore ? target : undefined
        )
      );
      return;
    };
    return { exec: this.fullExpression(exec), hasInitializer: false, createsObject: this.isClassLike(type), type };
  }

  private initializeLocal(
    frame: Frame,
    local: LocalInfo,
    initialize: (target: InitializerTarget | undefined) => Value
  ): void {
    const storage = new Box();
    frame.slots[local.slot] = storage;
    initializeAt(frame, local.type, storage.location(0), UNINIT, initialize);
  }

  /** Rejects `auto x = 1, y = 2.0;`, whose declarators deduce `auto` differently, and returns the first deduction. */
  protected checkAutoDeduction(
    first: AutoDeduction | undefined,
    next: AutoDeduction | undefined,
    row: number
  ): AutoDeduction | undefined {
    if (!first || !next) return first ?? next;
    if (!sameType(first.type, next.type)) {
      this.error(
        row,
        `auto が、${first.name} の宣言では ${typeName(first.type)} 型、${next.name} の宣言では ${typeName(next.type)} 型と、違う型になりました。`
      );
    }
    return first;
  }

  /** The `std::initializer_list<T>` that `auto x = {1, 2};` deduces from its elements, all of type `T`. */
  private initializerListDeduction(declarator: Syntax, value: Syntax | undefined): Type | undefined {
    if (value?.type !== 'initializer_list' || value.children.length === 0 || !hasToken(declarator, '=')) return;
    const types = value.children.map((node) =>
      node.type === 'initializer_list'
        ? this.error(node.row, 'auto x = {...} の要素には {...} を書けません。')
        : unqualified(decay(nonReference(this.compileExpression(node).type)))
    );
    const [first] = types;
    if (types.some((type) => !sameType(type, first)))
      return this.error(declarator.row, 'auto x = {...} の要素の型がそろっていないので、型を決められません。');
    const entity = this.findStdName('initializer_list');
    const info = entity?.kind === 'template' ? entity.template : undefined;
    if (!info || info.takesArrayBound)
      return this.error(declarator.row, 'auto x = {...} を使うには #include <initializer_list> を書いてください。');
    return info.instantiate([first], declarator.row);
  }

  /** Rejects `auto x = {1, 2};`, which deduces `std::initializer_list`. */
  protected rejectInitializerListDeduction(declarator: Syntax, value: Syntax | undefined): void {
    if (value?.type === 'initializer_list' && value.children.length > 0 && hasToken(declarator, '=')) {
      this.unsupported(declarator.row, 'std::initializer_list（auto x = {1, 2}; など）');
    }
  }

  /** The type a variable declared `decltype(auto)` has: `decltype` of its initializer (C++20 [dcl.type.auto.deduct]). */
  protected decltypeAutoType(declared: Type, declarator: Syntax, value: Syntax | undefined, name: string): Type {
    return isDecltypeAuto(declared) ? this.decltypeOf(this.autoInitializer(declarator, value, name)) : declared;
  }

  protected autoInitializer(declarator: Syntax, value: Syntax | undefined, name: string): Syntax {
    if (value && value.type !== 'initializer_list' && value.type !== 'argument_list') return value;
    this.rejectInitializerListDeduction(declarator, value);
    if (value?.children.length === 1) return value.children[0];
    return this.error(declarator.row, `auto の変数 ${name} には初期値を1つ書いてください。`);
  }

  private declareVariable(name: string, type: Type): Extract<Entity, { kind: 'local' }> {
    const local = this.context.declareLocal(name, type, false);
    const entity: Extract<Entity, { kind: 'local' }> = { kind: 'local', local, isReference: false };
    this.context.scope.names.set(name, entity);
    return entity;
  }

  /** A declarator, or the variable with arguments that `asDirectInitialization` reads it as. */
  protected variableOrFunctionDeclarator(base: Type, declarator: Syntax): Syntax {
    const declared = this.applyDeclarator(base, declarator);
    return (declared.function ? this.asDirectInitialization(declarator, declared.function) : undefined) ?? declarator;
  }

  /**
   * Reads `Turtle t(x, y);` as a variable with constructor arguments when the grammar took it for a function
   * declaration: its "parameters" are names of variables, not types, so C++ reads it as a variable.
   */
  asDirectInitialization(declarator: Syntax, functionDeclarator: Syntax): Syntax | undefined {
    const parameters = fieldOf(functionDeclarator, 'parameters');
    const name = fieldOf(functionDeclarator, 'declarator');
    if (!parameters || !name || functionDeclarator.all.some((child) => child !== parameters && child !== name))
      return undefined;
    if (!parameters.children.some((parameter) => this.parameterStartsWithValue(parameter))) return undefined;
    const argumentList = parseInitializerArguments(parameters);
    if (!argumentList) return undefined;
    const variable = { ...replaceDeclarator(declarator, functionDeclarator, name), field: 'declarator' };
    return {
      ...declarator,
      type: 'init_declarator',
      children: [variable, argumentList],
      all: [variable, argumentList],
    };
  }

  private parameterStartsWithValue(parameter: Syntax): boolean {
    const type = fieldOf(parameter, 'type');
    const named = type?.type === 'template_type' ? fieldOf(type, 'name') : type;
    if (named?.type !== 'type_identifier' && named?.type !== 'qualified_identifier') return false;
    const entity = named.type === 'qualified_identifier' ? this.lookupQualified(named) : this.findName(named.text);
    if (entity?.kind === 'template') return entity.template.program?.kind === 'variable';
    return entity !== undefined && entity.kind !== 'class' && entity.kind !== 'hiddenClass' && entity.kind !== 'type';
  }

  private isClassLike(type: Type): boolean {
    if (type.kind === 'class') return true;
    return type.kind === 'array' && this.isClassLike(type.of);
  }

  /** The initializer of a variable of a type that is no reference, with what the trace needs to know of it. */
  private initializerOf(
    type: Type,
    value: Syntax | undefined,
    declarator: Syntax,
    name: string
  ): { init: Initializer; constant?: number | bigint; createsObject: boolean } {
    const { row } = declarator;
    if (!value) return { init: this.defaultInitializer(type, row), createsObject: this.isClassLike(type) };
    if (value.type === 'initializer_list') {
      const init = this.listInitializer(type, value, row, !hasToken(declarator, '='));
      return {
        init,
        constant: this.initializerConstant(type, init),
        createsObject: (type.kind === 'class' && !isLibraryClass(type)) || isObjectCreation(value),
      };
    }
    if (value.type === 'argument_list') {
      const args = expandPacks(this, value.children).map((arg) => this.argument(arg));
      if (type.kind === 'class')
        return {
          init: this.copyInitializer(type, this.constructObject(type.cls, args, row, false), row, false),
          createsObject: !type.cls.library,
        };
      if (args.length !== 1) return this.error(row, `${name} の初期値には値を1つだけ書いてください。`);
      const expr = this.directInitializerArgument(type, args[0]);
      if (type.kind === 'array')
        return this.error(row, `配列 ${name} は (...) では初期化できません。{...} を使ってください。`);
      return {
        init: this.copyInitializer(type, expr, row, false),
        constant: isConstType(type) ? this.constantOf(expr, type) : undefined,
        createsObject: false,
      };
    }
    const expr = this.compileExpression(value);
    const createsObject =
      type.kind === 'class' && expr.isTemporaryObject === true && !type.cls.library && value.type !== 'call_expression';
    return {
      init: this.copyInitializer(type, expr, row, false),
      constant: isConstType(type) ? this.constantOf(expr, type) : undefined,
      createsObject: createsObject || value.type === 'new_expression',
    };
  }

  /** The constant value a const variable of arithmetic type takes, when its initializer is a constant expression. */
  constantOf(expr: Expr, type: Type): number | bigint | undefined {
    if (!isArithmetic(type)) return undefined;
    const value = this.rvalue(expr);
    if (!isArithmetic(value.type)) return undefined;
    try {
      return this.constantValueOf(this.convert(value, unqualified(type), expr.row));
    } catch {
      return undefined;
    }
  }

  protected initializerConstant(type: Type, init: Initializer): number | bigint | undefined {
    if (init.isConstant && isArithmetic(type) && isConstType(type)) return init.memberConstant?.(NO_CONSTANT_MEMBERS);
  }

  protected initializerFoldedValue(type: Type, init: Initializer): number | bigint | undefined {
    if (isArithmetic(type) && isConstType(type)) return init.foldedValue;
  }

  protected requireConstantInitializer(
    type: Type,
    value: Syntax | undefined,
    row: number,
    direct = false
  ): number | bigint | undefined {
    const plain = unqualified(type);
    if (plain.kind === 'class' && plain.cls.isLibrarySource && typeName(plain).startsWith('std::optional<'))
      return this.unsupported(row, 'constexpr の std::optional の変数');
    if (!value) return this.error(row, 'constexpr の変数には初期値を書いてください。');
    if (!isArithmetic(type) && type.kind !== 'nullptr') return undefined;
    const isList = value.type === 'initializer_list';
    const args = isList || value.type === 'argument_list' ? value.children : [value];
    if (args.length === 0 && isList) return type.kind === 'nullptr' ? undefined : (zeroOf(type) as number | bigint);
    let constant: number | bigint | undefined;
    if (args.length === 1) {
      const expr = this.compileExpression(args[0]);
      if (type.kind === 'nullptr') {
        const converted = this.convert(expr, unqualified(type), row);
        if (this.isConstantInitializer(converted)) return undefined;
      }
      constant = this.constantOf(
        direct && (isList || value.type === 'argument_list') ? this.directInitializerArgument(type, expr) : expr,
        type
      );
    }
    if (constant === undefined) return this.error(row, 'constexpr の変数の初期値には定数式を書いてください。');
    return constant;
  }

  /** The length of an array declared without one, which its initializer decides. */
  completeArrayType(type: Extract<Type, { kind: 'array' }>, value: Syntax): Type {
    if (value.type === 'initializer_list') return { ...type, length: this.bracedArrayLength(type, value) };
    if (value.type === 'string_literal' || value.type === 'concatenated_string') {
      const literal = this.compileExpression(value);
      if (literal.literalBytes !== undefined) return { ...type, length: literal.literalBytes.length + 1 };
      // A wide or Unicode string literal (`L"abc"`) initializes an array of its character type.
      if (literal.type.kind === 'array' && sameType(unqualified(literal.type.of), unqualified(type.of)))
        return { ...type, length: literal.type.length };
    }
    return this.error(value.row, '配列の初期値には {...} か文字列リテラルを書いてください。');
  }

  abstract bracedArrayLength(type: Extract<Type, { kind: 'array' }>, list: Syntax): number;

  private referenceDeclarator(
    name: string,
    declared: Extract<Type, { kind: 'reference' }>,
    declarator: Syntax
  ): { exec: Exec; hasInitializer: boolean; createsObject: boolean; deduced?: AutoDeduction } {
    const binding = this.bindReference(name, declared, declarator);
    const { type } = binding;
    const deduced = hasAuto(declared.to) ? { name, type: deducedType(declared, type) } : undefined;
    const local = this.context.declareLocal(name, type, false);
    this.context.scope.names.set(name, {
      kind: 'local',
      local,
      isReference: true,
      constantReference: this.constantReference(binding, false),
    });
    const { slot } = local;
    if ('lifetime' in binding) {
      return { ...this.extendedReference(slot, name, binding.lifetime), deduced };
    }
    return {
      exec: this.fullExpression<undefined>((frame) => {
        frame.slots[slot] = binding.loc(frame);
        return;
      }),
      hasInitializer: true,
      createsObject: false,
      deduced,
    };
  }

  protected bindReference(
    name: string,
    declared: Extract<Type, { kind: 'reference' }>,
    declarator: Syntax,
    names = this.context.scope.names
  ): ReferenceBinding {
    const value = declarator.type === 'init_declarator' ? fieldOf(declarator, 'value') : undefined;
    return this.withInitializingName(
      name,
      declared,
      () => this.bindReferenceValue(name, declared, value, declarator.row, !hasToken(declarator, '=')),
      names
    );
  }

  /**
   * The closure types of the lambda expressions a declaration compiles, which its initializer, compiled once to deduce
   * `auto` and again to initialize, must denote the same type each time.
   */
  sharedClosures: Map<Syntax, SharedClosure> | undefined;

  protected withSharedClosures<T>(compile: () => T): T {
    if (this.sharedClosures) return compile();
    this.sharedClosures = new Map();
    try {
      return compile();
    } finally {
      this.sharedClosures = undefined;
    }
  }

  protected withInitializingName<T>(name: string, type: Type, compile: () => T, names = this.context.scope.names): T {
    const referent = hasAuto(type) ? undefined : nonReference(type);
    names.set(name, {
      kind: 'value',
      make: (row) => {
        if (!referent) return this.error(row, `auto で宣言した ${name} は、型が決まる前には使えません。`);
        return {
          type: referent,
          isLvalue: true,
          row,
          run: () => {
            throw new CppRuntimeError('uninitialized');
          },
        };
      },
    });
    try {
      return compile();
    } finally {
      names.delete(name);
    }
  }

  protected bindReferenceValue(
    name: string,
    declared: Extract<Type, { kind: 'reference' }>,
    value: Syntax | undefined,
    row: number,
    direct: boolean
  ): ReferenceBinding {
    if (!value) return this.error(row, `参照 ${name} には初期値が要ります。`);
    const isDeduced = hasAuto(declared.to);
    let target: Expr;
    if (value.type === 'initializer_list' && !isDeduced) {
      const bound = this.listReferenceValue(value, declared, direct);
      if (!bound) return this.error(row, `参照 ${name} を {...} の値に束縛できません。`);
      target = bound;
    } else if (value.type === 'initializer_list' || value.type === 'argument_list') {
      if (value.children.length !== 1) return this.error(row, `参照 ${name} の初期値には値を1つだけ書いてください。`);
      target = this.compileExpression(value.children[0]);
    } else {
      target = this.compileExpression(value);
    }
    const type = this.deducedReference(declared, target);
    // A const reference bound to a temporary extends the temporary's lifetime to the reference's, whether the
    // temporary is the initializer's object or a converted value (C++20 [class.temporary]).
    return this.referenceBinding(type, target, row);
  }

  private deducedReference(
    declared: Extract<Type, { kind: 'reference' }>,
    target: Expr
  ): Extract<Type, { kind: 'reference' }> {
    if (!hasAuto(declared.to)) return declared;
    // `auto&&` is a forwarding reference: an lvalue reference for an lvalue, else an rvalue reference.
    if (declared.isRvalue === true && isAuto(declared.to) && !isConstType(declared.to))
      return referenceTo(target.type, !target.isLvalue || target.isXvalue === true);
    return referenceTo(this.deduceAutoReference(declared.to, target), declared.isRvalue);
  }

  protected referenceBinding(type: Extract<Type, { kind: 'reference' }>, target: Expr, row: number): ReferenceBinding {
    const { type: source } = target;
    const { to } = type;
    const isDirect = target.isLvalue && !target.isBitField && isReferenceRelated(source, to);
    const isTemporaryClass =
      !target.isLvalue && source.kind === 'class' && to.kind === 'class' && source.cls.isDerivedFrom(to.cls);
    // A conversion function's lvalue of a related type binds directly, as an argument would (C++20 [dcl.init.ref]p5.1.2).
    const conversion = source.kind === 'class' && !isDirect ? implicitConversion(this, target, type) : undefined;
    const result = conversion?.user?.ret;
    const bindsResult = result?.kind === 'reference' && !result.isRvalue && isReferenceRelated(result.to, to);
    // An lvalue of an unrelated type converts to a temporary, which an rvalue reference binds (C++20 [dcl.init.ref]p5.4).
    if (type.isRvalue && target.isLvalue && !target.isXvalue && isReferenceRelated(source, to))
      return this.error(
        row,
        `右辺値参照（${typeName(type)}）は、左辺値（変数など）には束縛できません（std::move で xvalue にしてください）。`
      );
    // No conversion function's lvalue binds an rvalue reference, even through a copy (C++20 [dcl.init.ref]p5.4.1).
    if (type.isRvalue && source.kind === 'class' && !isDirect && !isTemporaryClass && !conversion)
      return this.error(row, `${typeName(source)} を ${typeName(type)} には変換できません。`);
    if (
      !isDirect &&
      !bindsResult &&
      (isConstType(to) || type.isRvalue === true) &&
      !target.functions &&
      source.kind !== 'void'
    ) {
      if (isTemporaryClass) this.checkBaseConversion(source.cls, to.cls, row);
      const bound = isTemporaryClass ? target : this.convert(target, unqualified(to), row);
      return {
        type,
        isConstant: this.isConstantInitializer(bound),
        memberConstant: memberConstantOf(bound),
        constantLocation: constantLocationOf(bound),
        lifetime: this.temporaryLocation(bound, isTemporaryClass ? to.cls : undefined),
      };
    }
    const member = isDirect ? target.temporaryBinding : undefined;
    if (member) {
      const converted = this.convert(target, type, row);
      return { type, lifetime: converted.temporaryBinding ?? member };
    }
    return {
      type,
      isConstant: isDirect && (target.staticAddress || target.constantReferenceBinding),
      memberConstant: isDirect ? memberConstantOf(target) : undefined,
      foldedValue: isDirect ? target.foldedValue : undefined,
      constantLocation: isDirect ? constantLocationOf(target) : undefined,
      loc: this.convert(target, type, row).run as Eval<Ptr>,
    };
  }

  protected constantReference(binding: ReferenceBinding, isStatic: boolean): ConstantReference | undefined {
    if (!binding.isConstant || (!isStatic && 'lifetime' in binding)) return;
    const isScalar = isArithmetic(binding.type.to);
    return {
      value: isScalar ? binding.memberConstant?.(NO_CONSTANT_MEMBERS) : undefined,
      foldedValue: isScalar ? binding.foldedValue : undefined,
      constantLocation: binding.constantLocation,
    };
  }

  private extendedReference(
    slot: number,
    name: string,
    bind: TemporaryBinding
  ): { exec: Exec; hasInitializer: boolean; createsObject: boolean } {
    const holder = this.context.declareLocal(`\0${name}`, VOID, false);
    this.context.scope.destructibles.set(holder.slot, destroyRetainedTemporary);
    return {
      exec: this.fullExpression<undefined>((frame) => {
        frame.slots[slot] = bindRetainedTemporary(frame, bind, (temporary) => {
          frame.slots[holder.slot] = new Box(new RetainedTemporary(temporary));
        });
        return;
      }),
      hasInitializer: true,
      createsObject: false,
    };
  }

  private staticDeclarator(base: Type, written: Syntax, declaration: Syntax): LocalDeclaration {
    const savedVariable = this.allowsVariableLength;
    this.allowsVariableLength = false;
    try {
      return this.withSharedClosures(() => this.staticVariable(base, written, declaration));
    } finally {
      this.allowsVariableLength = savedVariable;
    }
  }

  private staticVariable(base: Type, written: Syntax, declaration: Syntax): LocalDeclaration {
    const declarator = this.variableOrFunctionDeclarator(base, written);
    const declared = this.applyDeclarator(base, declarator);
    const name = declared.name as string;
    const row = declarator.row;
    if (declared.function) this.unsupported(row, '関数の中での関数の宣言');
    this.checkRedeclaration(name, row);
    const value = declarator.type === 'init_declarator' ? fieldOf(declarator, 'value') : undefined;
    let type = this.decltypeAutoType(declared.type, declarator, value, name);
    const reference = type.kind === 'reference' ? this.bindReference(name, type, declarator) : undefined;
    if (reference) type = reference.type;
    else if (hasAuto(type)) {
      const source = this.autoInitializer(declarator, value, name);
      type = this.deduceAuto(
        type,
        this.withInitializingName(name, type, () => this.compileExpression(source)),
        row
      );
    }
    const deduced = hasAuto(declared.type) ? { name, type: deducedType(declared.type, type) } : undefined;
    if (type.kind === 'array' && type.length === undefined && value) type = this.completeArrayType(type, value);
    if (type.kind === 'array' && type.length === undefined)
      return this.error(row, `配列 ${name} の大きさを書いてください。`);
    if (type.kind === 'void') return this.error(row, `void 型の変数 ${name} は作れません。`);
    const global = this.declareStaticStorage(name, type, row, false);
    global.isConstexpr = this.isConstexpr(declaration);
    const local = this.context.declareLocal(name, type, false);
    const direct = !hasToken(declarator, '=');
    const entity: Extract<Entity, { kind: 'local' }> = {
      kind: 'local',
      local,
      isReference: reference !== undefined,
      constantReference: reference && this.constantReference(reference, true),
      staticStorage: reference ? undefined : global,
    };
    this.context.scope.names.set(name, entity);
    if (!reference && global.isConstexpr) entity.constant = this.requireConstantInitializer(type, value, row, direct);
    const { slot } = local;
    const { index } = global;
    const {
      run: initialize,
      isCreation,
      constant: initializedConstant,
    } = reference
      ? { run: this.staticReferenceInitializer(global, reference, row), isCreation: false, constant: undefined }
      : this.staticInitializer(global, type, value, row, direct);
    entity.constant ??= initializedConstant;
    this.context.scope.slots.splice(this.context.scope.slots.indexOf(slot), 1);
    this.context.scope.returnSlots.delete(local);
    this.context.scope.statics.push(slot);
    return {
      hasInitializer: value !== undefined,
      createsObject: isCreation,
      deduced,
      exec: (frame) => {
        const store = frame.runtime.globals[index];
        if (!reference) frame.slots[slot] = store;
        initialize(frame);
        if (reference) frame.slots[slot] = (store as Box).value as Ptr;
      },
    };
  }

  /** Declares a variable with static storage duration, which the program's start creates. */
  abstract declareStaticStorage(name: string, type: Type, row: number, isShown: boolean): GlobalInfo;

  abstract staticReferenceInitializer(
    global: GlobalInfo,
    binding: ReferenceBinding,
    row: number
  ): (frame: Frame) => void;

  /** Initializes a function's static variable the first time its declaration runs. */
  abstract staticInitializer(
    global: GlobalInfo,
    type: Type,
    value: Syntax | undefined,
    row: number,
    direct?: boolean
  ): { run: Eval<void>; isCreation: boolean; constant?: number | bigint };

  checkRedeclaration(name: string, row: number): void {
    const { names, conflictingDeclarations } = this.context.scope;
    if (names.has(name) || conflictingDeclarations?.has(name))
      this.error(row, `${name} は、同じブロックの中ですでに宣言されています。`);
  }

  // Statements --------------------------------------------------------------------------------------------------------

  private expressionStatement(node: Syntax): Exec {
    const expressionNode = node.children[0];
    if (!expressionNode) return () => {};
    const expr = this.compileExpression(expressionNode);
    if (expr.functions)
      return this.error(node.row, `関数 ${expr.functions.name} の後に (...) を書いて呼び出してください。`);
    const run = this.discardedValue(expr);
    const exec = this.fullExpression<Completion>((frame) => {
      run(frame);
      return;
    });
    return this.withStep(node.row, exec, onlyCalls(expressionNode));
  }

  /**
   * The condition of an `if`, a loop, or a `switch`: an expression, or the declaration of a variable whose value is
   * the condition (`if (int n = f())`), which declares the variable in the current scope.
   */
  private conditionOf(clause: Syntax): Eval<boolean> {
    const value = clause.type === 'condition_clause' ? fieldOf(clause, 'value') : clause;
    if (!value) return this.error(clause.row, '条件を書いてください。');
    const { scope } = this.context;
    const firstSlot = scope.slots.length;
    const { declare, expr } = this.conditionValue(value);
    const condition = this.fullExpression(this.condition(expr, value.row));
    if (!declare) return condition;
    // A loop declares the variable anew on each test, after the previous iteration's variable ends its lifetime.
    const declared = { slots: scope.slots.slice(firstSlot), statics: [], destructibles: scope.destructibles };
    return (frame) => {
      endScope(frame, declared);
      declare(frame);
      return condition(frame);
    };
  }

  /** The value a condition tests, after the declaration of its variable when it declares one. */
  private conditionValue(value: Syntax): { declare?: Exec; expr: Expr } {
    if (value.type !== 'declaration') return { expr: this.compileExpression(value) };
    const declarator = fieldOf(value, 'declarator') as Syntax;
    const initializer = fieldOf(value, 'value');
    if (!initializer) return this.error(value.row, '条件の中で宣言する変数には、初期値を書いてください。');
    const init: Syntax = {
      ...value,
      type: 'init_declarator',
      field: 'declarator',
      all: value.all.filter((child) => child.field === 'declarator' || child.field === 'value' || child.type === '='),
      children: [declarator, initializer],
    };
    const declaration: Syntax = {
      ...value,
      all: [...value.all.filter(isSpecifier), init],
      children: [...value.children.filter(isSpecifier), init],
    };
    const { exec } = this.localDeclaration(declaration, false);
    const name = declaratorName(declarator);
    return { declare: exec, expr: this.entityExpr(this.lookupName(name, value.row), declarator, false) };
  }

  /** Compiles the init-statement of an `if`, a `switch`, or a range `for`, which runs before the rest. */
  private initStatement(clause: Syntax | undefined): Exec | undefined {
    const node = clause?.type === 'init_statement' ? clause.children[0] : clause;
    if (!node) return undefined;
    return this.compileStatement(node);
  }

  private ifStatement(node: Syntax): Exec {
    if (node.all.some((child) => child.type === 'constexpr')) return this.constexprIf(node);
    if (node.all.some((child) => child.type === 'consteval')) {
      // `if consteval` takes its first branch only while a constant expression is evaluated.
      const consequence = this.inScope(() => this.compileStatement(fieldOf(node, 'consequence') as Syntax));
      const alternativeNode = fieldOf(node, 'alternative')?.children[0];
      const alternative = alternativeNode ? this.inScope(() => this.compileStatement(alternativeNode)) : undefined;
      return (frame) => (frame.runtime.isConstantEvaluation ? consequence(frame) : alternative?.(frame));
    }
    return this.inScope(() => {
      const { init, condition, consequence, alternative } = this.ifParts(node, this.execMode);
      return (frame) => {
        init?.(frame);
        return condition(frame) ? consequence(frame) : alternative?.(frame);
      };
    });
  }

  /** The parts of an `if` statement, compiled in the scope of its condition. */
  protected ifParts<T>(
    node: Syntax,
    mode: StatementMode<T>
  ): { init: Exec | undefined; condition: Eval<boolean>; consequence: T; alternative: T | undefined } {
    const clause = fieldOf(node, 'condition') as Syntax;
    const init = this.initStatement(fieldOf(clause, 'initializer'));
    const condition = this.conditionOf(clause);
    const consequence = this.inScopeWith(mode, () => mode.statement(fieldOf(node, 'consequence') as Syntax));
    const alternativeNode = fieldOf(node, 'alternative')?.children[0];
    const alternative = alternativeNode ? this.inScopeWith(mode, () => mode.statement(alternativeNode)) : undefined;
    return { init, condition, consequence, alternative };
  }

  /**
   * `if constexpr`, whose condition is a constant expression that chooses the branch to compile: the other one is
   * discarded, as in a template it is not instantiated (C++20 [stmt.if]p2).
   */
  private constexprIf(node: Syntax): Exec {
    return this.inScope(() => {
      const { init, branch } = this.constexprIfParts(node, this.execMode);
      return (frame) => {
        init?.(frame);
        return branch?.(frame);
      };
    });
  }

  protected constexprIfParts<T>(
    node: Syntax,
    mode: StatementMode<T>
  ): { init: Exec | undefined; branch: T | undefined } {
    const clause = fieldOf(node, 'condition') as Syntax;
    const init = this.initStatement(fieldOf(clause, 'initializer'));
    const valueNode = fieldOf(clause, 'value');
    if (!valueNode || valueNode.type === 'declaration')
      return this.error(node.row, 'if constexpr の条件には定数式を書いてください。');
    const value = this.constantValueOf(this.compileExpression(valueNode));
    if (value === undefined) return this.error(node.row, 'if constexpr の条件には定数式を書いてください。');
    const branches = [fieldOf(node, 'consequence'), fieldOf(node, 'alternative')?.children[0]];
    const chosenIndex = Number(value) !== 0 ? 0 : 1;
    let branch: T | undefined;
    for (const [index, statement] of branches.entries()) {
      if (!statement) continue;
      const compile = (): T => this.inScopeWith(mode, () => mode.statement(statement));
      if (index === chosenIndex) branch = compile();
      // Outside a template, the discarded statement is still checked, though never run (C++20 [stmt.if]p2).
      else if (this.templateScopes.length === 0) this.discarding(compile);
    }
    return { init, branch };
  }

  /** Compiles a discarded statement, which uses no entity (C++20 [basic.def.odr]) and returns no value. */
  private discarding(compile: () => unknown): void {
    const previous = { unevaluated: this.isUnevaluated, discarding: this.context.isDiscarding };
    this.isUnevaluated = true;
    this.context.isDiscarding = true;
    try {
      compile();
    } finally {
      this.isUnevaluated = previous.unevaluated;
      this.context.isDiscarding = previous.discarding;
    }
  }

  private loopBody<T>(mode: StatementMode<T>, node: Syntax, header?: Scope): T {
    this.context.loopDepth++;
    try {
      return this.inScopeWith(
        mode,
        () => (node.type === 'compound_statement' ? mode.statements(node.children) : mode.statement(node)),
        new Scope(header?.names)
      );
    } finally {
      this.context.loopDepth--;
    }
  }

  private whileStatement(node: Syntax): Exec {
    return this.inScope(() => this.whileLoop(node));
  }

  /** The condition and the body of a `while` loop, compiled in the scope of its condition. */
  protected whileParts<T>(node: Syntax, mode: StatementMode<T>): { condition: Eval<boolean>; body: T } {
    const condition = this.conditionOf(fieldOf(node, 'condition') as Syntax);
    return { condition, body: this.loopBody(mode, fieldOf(node, 'body') as Syntax) };
  }

  protected doParts<T>(node: Syntax, mode: StatementMode<T>): { condition: Eval<boolean>; body: T } {
    const body = this.loopBody(mode, fieldOf(node, 'body') as Syntax);
    return { body, condition: this.conditionOf(fieldOf(node, 'condition') as Syntax) };
  }

  private whileLoop(node: Syntax): Exec {
    const { condition, body } = this.whileParts(node, this.execMode);
    return (frame) => {
      while (condition(frame)) {
        frame.runtime.spend();
        const completion = body(frame);
        if (completion === BREAK) break;
        if (completion === RETURN || completion === GOTO) return completion;
      }
      return;
    };
  }

  private doStatement(node: Syntax): Exec {
    const { body, condition } = this.doParts(node, this.execMode);
    return (frame) => {
      do {
        frame.runtime.spend();
        const completion = body(frame);
        if (completion === BREAK) break;
        if (completion === RETURN || completion === GOTO) return completion;
      } while (condition(frame));
      return;
    };
  }

  private forStatement(node: Syntax): Exec {
    const scope = new Scope();
    return this.inScope(() => {
      const { init, condition, update, body } = this.forParts(node, this.execMode, scope);
      return (frame) => {
        init(frame);
        while (condition(frame)) {
          frame.runtime.spend();
          const completion = body(frame);
          if (completion === BREAK) break;
          if (completion === RETURN || completion === GOTO) return completion;
          update(frame);
        }
        return;
      };
    }, scope);
  }

  /** The parts of a `for` loop, compiled in its scope, whose init-statement and update record the loop's steps. */
  protected forParts<T>(
    node: Syntax,
    mode: StatementMode<T>,
    scope: Scope
  ): { init: Eval<void>; condition: Eval<boolean>; update: Eval<void>; body: T } {
    const initNode = fieldOf(node, 'initializer');
    let initialize: Exec = doNothing;
    let initRecords = false;
    if (initNode?.type === 'declaration') {
      const declaration = this.localDeclaration(initNode, false);
      initialize = declaration.exec;
      initRecords = declaration.recordsStep;
    } else if (initNode) {
      const expr = this.compileExpression(initNode);
      const discard = this.discardedValue(expr);
      initialize = this.fullExpression((frame) => (discard(frame), undefined));
      initRecords = true;
    }
    const conditionNode = fieldOf(node, 'condition');
    const condition = conditionNode ? this.conditionOf(conditionNode) : () => true;
    const updateNodes = fieldsOf(node, 'update');
    const updates = updateNodes.map((update) => this.discardedValue(this.compileExpression(update)));
    const runUpdates = this.fullExpression<undefined>((frame) => {
      for (const run of updates) run(frame);
      return;
    });
    const body = this.loopBody(mode, fieldOf(node, 'body') as Syntax, scope);
    const { row } = node;
    const stepInit = this.recordsSteps && row >= 0 && initRecords;
    const stepUpdate = this.recordsSteps && row >= 0 && updates.length > 0;
    return {
      init: (frame) => {
        initialize(frame);
        if (stepInit) frame.runtime.steps.step(row);
      },
      condition,
      update: (frame) => {
        runUpdates(frame);
        if (stepUpdate) frame.runtime.steps.step(row);
      },
      body,
    };
  }

  private rangeFor(node: Syntax): Exec {
    return this.inScope(() => {
      const { init, start, notDone, advance, enter, body, bodyScope } = this.rangeForParts(node, this.execMode);
      const iteration = this.withScopeExit((frame) => {
        enter(frame);
        return body(frame);
      }, bodyScope);
      return (frame) => {
        const completion = init?.(frame);
        if (completion !== undefined) return completion;
        start(frame);
        while (notDone(frame)) {
          frame.runtime.spend();
          const completion = iteration(frame);
          if (completion === BREAK) break;
          if (completion === RETURN || completion === GOTO) return completion;
          advance(frame);
        }
        return;
      };
    });
  }

  /**
   * The parts of a range `for` loop, compiled in its scope: `start` initializes the range and the iterators, and
   * `enter` binds the variable of an iteration in `bodyScope`, the scope of `body`.
   */
  protected rangeForParts<T>(
    node: Syntax,
    mode: StatementMode<T>
  ): {
    init: Exec | undefined;
    start: Eval<void>;
    notDone: Eval<boolean>;
    advance: Eval<unknown>;
    enter: Eval<void>;
    body: T;
    bodyScope: Scope;
  } {
    const init = this.initStatement(fieldOf(node, 'initializer'));
    const rangeNode = fieldOf(node, 'right') as Syntax;
    const { row } = node;
    const range =
      rangeNode.type === 'initializer_list' ? this.braceArray(rangeNode) : this.compileExpression(rangeNode);
    const rangeType = range.type;
    const { initializeRange, rangeRef } = this.bindRangeFor(range, row);
    let begin: Expr;
    let end: Expr;
    if (rangeType.kind === 'array') {
      begin = this.rvalue(rangeRef);
      // A variable-length array's length is its array's at run time.
      const array = rangeRef.run;
      const length: Expr = rangeType.variableLength
        ? {
            type: { kind: 'int', name: 'long' },
            isLvalue: false,
            row,
            run: (frame) => BigInt(((array(frame) as Ptr).read() as ArrayStore).length),
          }
        : {
            type: { kind: 'int', name: 'long' },
            isLvalue: false,
            row,
            run: () => BigInt(rangeType.length ?? 0),
            constant: BigInt(rangeType.length ?? 0),
          };
      end = this.pointerOffset(begin, length, 1, row);
    } else if (rangeType.kind === 'class') {
      // A class without the members takes the functions argument-dependent lookup finds (C++20 [stmt.ranged]p1).
      const hasMembers = hasMemberNamed(rangeType.cls, 'begin') && hasMemberNamed(rangeType.cls, 'end');
      begin = hasMembers
        ? this.callWith(this.member(rangeRef, 'begin', row), [], row)
        : this.rangeCall('begin', rangeRef, row);
      end = hasMembers
        ? this.callWith(this.member(rangeRef, 'end', row), [], row)
        : this.rangeCall('end', rangeRef, row);
    } else {
      return this.error(row, `範囲 for 文では、${typeName(rangeType)} 型の値の要素を順に取り出せません。`);
    }
    const iteratorLocal = this.context.declareLocal('\0begin', begin.type, false);
    const endLocal = this.context.declareLocal('\0end', end.type, false);
    const iterator: Expr = {
      type: begin.type,
      isLvalue: true,
      row,
      run: (frame) => new Ptr(frame.slots[iteratorLocal.slot] as Store, 0),
    };
    const endRef: Expr = {
      type: end.type,
      isLvalue: true,
      row,
      run: (frame) => new Ptr(frame.slots[endLocal.slot] as Store, 0),
    };
    const notDone = this.fullExpression(this.condition(this.binary('!=', iterator, endRef, row), row));
    const advance = this.fullExpression(this.increment(iterator, '++', true, row).run);
    const element = this.dereferenceOperator(iterator, row);
    const bodyScope = new Scope();
    this.context.scopes.push(bodyScope);
    let bind: Exec;
    let variableType: Type;
    let body: T;
    try {
      ({ bind, type: variableType } = this.rangeVariable(node, element));
      body = this.loopBody(mode, fieldOf(node, 'body') as Syntax, bodyScope);
    } finally {
      this.context.popScope();
    }
    const stepsBinding = this.recordsSteps && row >= 0;
    const isAnswered = this.isAnswered(variableType);
    const saveIterator = (local: LocalInfo, run: Expr['run']): Eval<void> =>
      this.fullExpression((frame) => {
        frame.slots[local.slot] = new Box(run(frame) as Value);
      });
    const initializeBegin = saveIterator(iteratorLocal, begin.run);
    const initializeEnd = saveIterator(endLocal, end.run);
    return {
      init,
      start: (frame) => {
        initializeRange(frame);
        initializeBegin(frame);
        initializeEnd(frame);
      },
      notDone,
      advance,
      enter: (frame) => {
        bind(frame);
        if (stepsBinding) frame.runtime.steps.stepBinding(row, isAnswered);
      },
      body,
      bodyScope,
    };
  }

  /** `begin(range)` or `end(range)`, the functions of the range's namespace a range `for` calls. */
  private rangeCall(name: string, range: Expr, row: number): Expr {
    const functions = this.withArgumentDependentLookup(name, [], [range]);
    if (functions.length === 0)
      return this.error(
        row,
        `範囲 for 文では、${typeName(range.type)} 型の値の要素を順に取り出せません（${name} がありません）。`
      );
    const nameNode: Syntax = {
      type: 'identifier',
      text: name,
      row,
      endRow: row,
      start: 0,
      end: 0,
      isNamed: true,
      field: undefined,
      all: [],
      children: [],
    };
    return this.callWith(this.entityExpr({ kind: 'functions', functions }, nameNode, false), [range], row);
  }

  private bindRangeFor(range: Expr, row: number): { initializeRange: Eval<void>; rangeRef: Expr } {
    const { type } = range;
    const local = this.context.declareLocal('\0range', type, false);
    const { slot } = local;
    const rangeRef: Expr = {
      type,
      isLvalue: true,
      row,
      run: range.isLvalue ? (frame) => frame.slots[slot] as Ptr : (frame) => new Ptr(frame.slots[slot] as Box, 0),
    };
    if (range.isLvalue) {
      const initializeRange = range.temporaryBinding
        ? this.extendedReference(slot, 'range', range.temporaryBinding).exec
        : this.fullExpression((frame) => {
            frame.slots[slot] = range.run(frame) as Ptr;
          });
      return { initializeRange, rangeRef };
    }
    const destroy = this.destroyerOf(type);
    if (destroy) this.context.scope.destructibles.set(slot, destroy);
    return {
      initializeRange: this.fullExpression((frame) => {
        this.initializeLocal(
          frame,
          local,
          (target) => range.run(frame, false, target instanceof CObject ? target : undefined) as Value
        );
      }),
      rangeRef,
    };
  }

  /** A temporary array holding the values of a braced list, for `for (int x : {1, 2, 3})`. */
  private braceArray(list: Syntax): Expr {
    const values = list.children;
    if (values.length === 0) return this.error(list.row, '範囲 for 文の {} には値を書いてください。');
    const elementType = this.deduceAuto(AUTO, this.compileExpression(values[0]), list.row);
    for (const value of values.slice(1)) {
      const candidate = this.deduceAuto(AUTO, this.compileExpression(value), value.row);
      if (!sameType(candidate, elementType))
        return this.error(value.row, '範囲 for 文の {} には同じ型の値を書いてください。');
    }
    const type: Type = { kind: 'array', of: withConst(elementType), length: values.length };
    const run = this.listInitializer({ ...type, of: elementType }, list, list.row);
    return { type, isLvalue: false, row: list.row, run: (frame) => run(frame) };
  }

  /** Declares the variable of a range-based for loop, which each iteration binds to an element. */
  private rangeVariable(node: Syntax, element: Expr): { bind: Exec; type: Type } {
    const base = this.specifiedType(node, true);
    const written = fieldOf(node, 'declarator') as Syntax;
    const structured = structuredBinding(written, `\0binding ${written.start}`);
    if (structured) {
      if (!hasAuto(base)) return this.error(written.row, '構造化束縛の型には auto を書いてください。');
      const hidden = this.rangeVariable(
        { ...node, all: node.all.map((child) => (child === written ? structured.declarator : child)) },
        element
      );
      const bind = this.bindElements(structured.names, structured.hidden, written.row);
      return {
        type: hidden.type,
        bind: (frame) => {
          hidden.bind(frame);
          return bind(frame);
        },
      };
    }
    const declarator = written;
    const declared = this.applyDeclarator(base, declarator);
    const name = declared.name as string;
    if (declared.type.kind === 'reference') {
      const type = this.deducedReference(declared.type, element);
      const binding = this.referenceBinding(type, element, node.row);
      const local = this.context.declareLocal(name, type, false);
      this.context.scope.names.set(name, { kind: 'local', local, isReference: true });
      if ('lifetime' in binding) {
        return { bind: this.extendedReference(local.slot, name, binding.lifetime).exec, type: type.to };
      }
      return {
        bind: (frame) => {
          frame.slots[local.slot] = binding.loc(frame);
          return;
        },
        type: type.to,
      };
    }
    const type = this.deduceAuto(declared.type, element, node.row);
    const value = this.copyInitializer(type, element, node.row, false);
    const local = this.context.declareLocal(name, type, false);
    this.context.scope.names.set(name, { kind: 'local', local, isReference: false });
    const destroy = this.destroyerOf(type);
    if (destroy) this.context.scope.destructibles.set(local.slot, destroy);
    return {
      bind: this.fullExpression<undefined>((frame) => {
        this.initializeLocal(frame, local, (target) => value(frame, target));
        return;
      }),
      type,
    };
  }

  /**
   * Declares the names of a structured binding as references to the elements of the hidden variable: an array's
   * elements, a pair's members, a class's public data members, or what a tuple-like class's `get<i>` gives, whose
   * value a prvalue gives lives as long as the name (C++20 [dcl.struct.bind]p4).
   */
  private bindElements(names: Syntax[], hidden: string, row: number): Exec {
    const entity = this.lookupName(hidden, row);
    const source = this.entityExpr(entity, { ...names[0], text: hidden }, false);
    // `get<i>` takes the hidden variable as an lvalue only when it is an lvalue reference, else as an xvalue.
    const declared = entity.kind === 'local' ? entity.local.type : undefined;
    const isLvalueReference = declared?.kind === 'reference' && !declared.isRvalue;
    const elements = this.decompose(
      source,
      names.length,
      row,
      isLvalueReference ? source : { ...source, isXvalue: true }
    );
    const binds = names.map((name, index): Exec => {
      this.checkRedeclaration(name.text, name.row);
      const element = elements[index];
      const type: Extract<Type, { kind: 'reference' }> = element.isLvalue
        ? referenceTo(element.type)
        : { kind: 'reference', to: element.type, isRvalue: true };
      const local = this.context.declareLocal(name.text, type, false);
      this.context.scope.names.set(name.text, { kind: 'local', local, isReference: true });
      if (element.isLvalue) {
        const locate = element.run as Eval<Ptr>;
        return this.fullExpression<undefined>((frame) => {
          frame.slots[local.slot] = locate(frame);
          return;
        });
      }
      const binding = this.referenceBinding(type, element, row);
      if ('lifetime' in binding) return this.extendedReference(local.slot, name.text, binding.lifetime).exec;
      return this.fullExpression<undefined>((frame) => {
        frame.slots[local.slot] = binding.loc(frame);
        return;
      });
    });
    return (frame) => {
      for (const bind of binds) bind(frame);
      return;
    };
  }

  private decompose(source: Expr, count: number, row: number, getArgument: Expr): Expr[] {
    const { type } = source;
    const mismatch = (size: number): never =>
      this.error(row, `${typeName(type)} 型の値は ${size} 個に分かれますが、名前が ${count} 個あります。`);
    if (type.kind === 'array') {
      if (type.length !== count) return mismatch(type.length ?? 0);
      return Array.from({ length: count }, (_, index) =>
        this.subscript(source, constantExpr(LONG, BigInt(index), row), row)
      );
    }
    if (type.kind !== 'class') return this.error(row, `${typeName(type)} 型の値は構造化束縛で分けられません。`);
    const library = type.cls.library;
    if (library?.kind === 'pair') {
      if (count !== 2) return mismatch(2);
      return [this.member(source, 'first', row), this.member(source, 'second', row)];
    }
    if (library?.aggregateArray) {
      const length = library.aggregateArray.type.length ?? 0;
      if (length !== count) return mismatch(length);
      return Array.from({ length: count }, (_, index) =>
        this.subscript(source, constantExpr(LONG, BigInt(index), row), row)
      );
    }
    if (library?.tupleElements) return library.tupleElements(this, source, count, row);
    if (library) return this.error(row, `${typeName(type)} 型の値は構造化束縛で分けられません。`);
    // A class that `std::tuple_size` gives a size splits into what `get<i>` gives (C++20 [dcl.struct.bind]).
    const size = this.tupleLikeSize(type);
    if (size !== undefined) {
      if (!type.cls.isLibrarySource)
        return this.unsupported(row, `std::tuple_size を特殊化したクラス ${typeName(type)} の構造化束縛`);
      if (size !== count) return mismatch(size);
      return Array.from({ length: count }, (_, index) => this.tupleLikeElement(getArgument, index, row));
    }
    const fields = type.cls.fields;
    if (fields.some((field) => field.access !== 'public'))
      return this.error(row, `${typeName(type)} には public でないメンバがあるので、構造化束縛で分けられません。`);
    if (fields.length !== count) return mismatch(fields.length);
    return fields.map((field) => this.fieldAccess(source, field, row));
  }

  /** Whether learners write down a variable's value: numbers, characters, Booleans, and strings. */
  isAnswered(type: Type): boolean {
    return isArithmetic(type) || isLibraryClass(type, 'string');
  }

  private switchStatement(node: Syntax): Exec {
    return this.inScope(() =>
      this.switchParts(node, this.execMode, (begin, statements) => (frame) => {
        const start = begin(frame);
        if (start === undefined) return;
        for (let index = start; index < statements.length; index++) {
          const completion = (statements[index] as Exec)(frame);
          if (completion === BREAK) return;
          if (completion !== undefined) return completion;
        }
        return;
      })
    );
  }

  /**
   * A `switch` statement, compiled in the scope of its condition, which `run` makes from `begin`, which evaluates the
   * condition and gives the index of the statement to start at, and the statements of its body.
   */
  protected switchParts<T>(
    node: Syntax,
    mode: StatementMode<T>,
    run: (begin: Eval<number | undefined>, statements: T[]) => T
  ): T {
    const conditionClause = fieldOf(node, 'condition') as Syntax;
    const init = this.initStatement(fieldOf(conditionClause, 'initializer'));
    const valueNode = fieldOf(conditionClause, 'value');
    if (!valueNode) return this.error(node.row, 'switch 文の () に値を書いてください。');
    const { declare, expr: subjectExpr } = this.conditionValue(valueNode);
    const subject = this.rvalue(this.builtinOperand(subjectExpr));
    // C++20 [stmt.switch] picks the only conversion to an integral type among several conversion functions.
    if (
      subject.type.kind === 'class' &&
      !subject.type.cls.library &&
      conversionFunctions(subject.type.cls).filter((fn) => !fn.isExplicit).length > 1
    )
      return this.unsupported(node.row, '変換関数が複数あるクラスの値での switch');
    if (!isInteger(subject.type))
      return this.error(node.row, `switch 文の () には整数を書いてください（${typeName(subject.type)}）。`);
    const promoted = promote(subject.type);
    const evaluate = this.fullExpression(convertArithmetic(subject, promoted).run);
    const value: Eval<unknown> =
      init || declare
        ? (frame) => {
            init?.(frame);
            declare?.(frame);
            return evaluate(frame);
          }
        : evaluate;
    const body = fieldOf(node, 'body') as Syntax;
    const scoped = isScopedEnum(subject.type) ? subject.type : undefined;
    return this.inScopeWith(mode, () => {
      this.context.switchDepth++;
      try {
        const { begin, statements } = this.switchBody(mode, body, promoted, value, scoped);
        return run(begin, statements);
      } finally {
        this.context.switchDepth--;
      }
    });
  }

  private switchBody<T>(
    mode: StatementMode<T>,
    body: Syntax,
    promoted: Extract<Type, { kind: 'int' }>,
    value: Eval<unknown>,
    scoped: Type | undefined
  ): { begin: Eval<number | undefined>; statements: T[] } {
    const labels = new Map<string, number>();
    let defaultIndex: number | undefined;
    const statements: T[] = [];
    const uninitializedDeclarations: { index: number; execute: Exec }[] = [];
    let initializedBefore: Syntax | undefined;
    const compile = (nodes: readonly Syntax[]): void => {
      for (const node of nodes) {
        if (node.type !== 'case_statement') {
          if (node.type === 'declaration' && !mode.suspends(node)) {
            const { exec, enter } = this.localDeclaration(node);
            if (enter === false) initializedBefore = node;
            else if (enter) uninitializedDeclarations.push({ index: statements.length, execute: enter });
            statements.push(mode.exec(this.budgeted(exec)));
          } else {
            if (node.type === 'declaration') initializedBefore = node;
            statements.push(mode.statement(node));
          }
          continue;
        }
        if (initializedBefore) {
          this.error(
            node.row,
            `case の前の変数（${initializedBefore.text.split('\n')[0]}）の初期化を飛び越えて case に移れません。変数の宣言を {} で囲んでください。`
          );
        }
        const caseValue = fieldOf(node, 'value');
        if (caseValue) {
          const label = this.compileExpression(caseValue);
          const labelValue = this.constantValueOf(label);
          if (!isInteger(label.type) || labelValue === undefined)
            return this.error(node.row, 'case の値には整数の定数を書いてください。');
          if (scoped && !sameType(unqualified(label.type), unqualified(scoped)))
            this.error(node.row, `case の値 ${caseValue.text} は ${typeName(scoped)} 型の列挙子でなければなりません。`);
          const integer = BigInt(labelValue);
          if (integer < intMin(promoted.name) || integer > intMax(promoted.name))
            this.error(node.row, `case の値が ${typeName(promoted)} 型の範囲を超えています。`);
          const key = String(integer);
          if (labels.has(key)) this.error(node.row, `case ${caseValue.text} が重複しています。`);
          labels.set(key, statements.length);
        } else {
          if (defaultIndex !== undefined) this.error(node.row, 'default が重複しています。');
          defaultIndex = statements.length;
        }
        compile(node.children.filter((child) => child.field !== 'value'));
      }
    };
    compile(body.type === 'compound_statement' ? body.children : [body]);
    const begin: Eval<number | undefined> = (frame) => {
      const key = String(value(frame) as number | bigint);
      const start = labels.get(key) ?? defaultIndex;
      if (start === undefined) return;
      for (const { index, execute } of uninitializedDeclarations) {
        if (index >= start) break;
        execute(frame);
      }
      return start;
    };
    return { begin, statements };
  }

  private returnStatement(node: Syntax): Exec {
    const valueNode = node.children[0];
    const isDeduced = hasAuto(this.context.returnType) || this.context.autoReturn !== undefined;
    const precompiled =
      valueNode && valueNode.type !== 'initializer_list' && isDeduced ? this.compileExpression(valueNode) : undefined;
    // A `return` in a discarded statement takes no part in deducing the return type (C++20 [dcl.spec.auto]).
    if (isDeduced && this.context.isDiscarding) return () => RETURN;
    if (hasAuto(this.context.returnType)) {
      this.context.autoReturn = this.context.returnType;
      this.deduceReturnType(precompiled, valueNode, node.row);
    } else if (this.context.autoReturn && valueNode?.type !== 'initializer_list') {
      this.checkReturnDeduction(this.context.autoReturn, precompiled, valueNode, node.row);
    }
    const returnType = this.context.returnType;
    if (!valueNode) {
      if (returnType.kind !== 'void' && !this.context.fn?.isConstructor) {
        this.error(node.row, 'return 文に返す値を書いてください。');
      }
      return () => RETURN;
    }
    if (returnType.kind === 'void') {
      const expr = precompiled ?? this.compileExpression(valueNode);
      if (expr.type.kind !== 'void') this.error(node.row, '戻り値の型が void の関数は値を返せません。');
      const run = this.fullExpression(expr.run);
      return (frame) => {
        run(frame);
        return RETURN;
      };
    }
    const value = this.returnValue(valueNode, returnType, node.row, precompiled);
    const run = this.fullExpression(value);
    return (frame) => {
      frame.returnValue = run(frame);
      return RETURN;
    };
  }

  /**
   * Decides an `auto` return type from the first `return` statement (C++20 [dcl.spec.auto]), whose value later ones
   * must agree with.
   */
  private deduceReturnType(value: Expr | undefined, node: Syntax | undefined, row: number): void {
    const declared = this.context.returnType;
    if (!value) {
      if (declared.kind !== 'class' && declared.kind !== 'void' && !isAuto(declared))
        this.error(row, 'auto の戻り値の型は、値を返さない return 文からは決められません。');
      this.setReturnType(VOID);
      return;
    }
    if (value.type.kind === 'void') {
      this.setReturnType(VOID);
      return;
    }
    this.setReturnType(this.deducedReturnType(declared, value, node as Syntax, row));
  }

  /**
   * The return type an `auto` return type deduces from a value: `auto&&` deduces as a forwarding reference does, and
   * `decltype(auto)` as `decltype` of the returned expression.
   */
  private deducedReturnType(declared: Type, value: Expr, node: Syntax, row: number): Type {
    if (isDecltypeAuto(declared)) {
      if (node.type === 'identifier' || node.type === 'qualified_identifier' || node.type === 'field_expression')
        return this.decltypeOf(node);
      return this.decltypeOfValue(value);
    }
    if (declared.kind !== 'reference') return this.deduceAuto(declared, value, row);
    const isRvalue = declared.isRvalue === true && (!value.isLvalue || value.isXvalue === true);
    return referenceTo(this.deduceAutoReference(declared.to, value), isRvalue);
  }

  /** Rejects a `return` whose value deduces another type than the first one did. */
  private checkReturnDeduction(declared: Type, value: Expr | undefined, node: Syntax | undefined, row: number): void {
    const first = this.context.returnType;
    let type: Type = VOID;
    if (value && value.type.kind !== 'void') type = this.deducedReturnType(declared, value, node as Syntax, row);
    if (!sameType(type, first))
      this.error(
        row,
        `戻り値の型が、前の return 文で決まった ${typeName(first)} 型と、この return 文の ${typeName(type)} 型で違います。`
      );
  }

  private setReturnType(type: Type): void {
    this.context.returnType = type;
    if (this.context.fn) this.context.fn.ret = type;
  }

  private returnValue(node: Syntax, returnType: Type, row: number, precompiled?: Expr): Eval<Value | Ptr> {
    if (node.type === 'initializer_list') {
      if (hasAuto(returnType)) return this.error(row, 'auto の戻り値の型は {...} からは決められません。');
      if (returnType.kind === 'reference') return this.error(row, '参照を返す関数は {...} を返せません。');
      this.context.noteReturn(undefined);
      const initialize = this.listInitializer(returnType, node, row);
      return (frame) => initialize(frame, undefined, false, 'full-expression');
    }
    const expr = precompiled ?? this.compileExpression(node);
    if (returnType.kind === 'reference') {
      return this.convert(expr, returnType, row).run;
    }
    const local = this.namedAutomaticObject(node, expr);
    const canElide = local && !local.isParameter && sameType(expr.type, returnType, false);
    this.context.noteReturn(canElide ? local : undefined);
    const source = local ? this.implicitMoveSource(expr, returnType) : expr;
    const initialize = this.copyInitializer(returnType, source, row, false);
    const copy: Eval<Value> = (frame) => initialize(frame, undefined, false, 'full-expression');
    if (!local || !canElide) return copy;
    const { slot } = local;
    const share: Eval<Value> = (frame) => {
      frame.nrvoSlot = slot;
      return (frame.slots[slot] as Box).value;
    };
    const { namedReturns } = this.context;
    return (frame) => (namedReturns.has(local) ? share(frame) : copy(frame));
  }

  private namedAutomaticObject(
    node: Syntax,
    expr: Expr,
    scopeLimit: 'function' | 'try' = 'function'
  ): LocalInfo | undefined {
    let name = node;
    while (name.type === 'parenthesized_expression' && name.children.length === 1) name = name.children[0];
    if (name.type !== 'identifier' || expr.type.kind !== 'class') return undefined;
    const entity = this.context.lookupLocal(name.text);
    if (entity?.kind !== 'local' || entity.isReference) return undefined;
    const { local } = entity;
    for (const scope of this.context.scopes.toReversed()) {
      if (scope.slots.includes(local.slot)) return local;
      if (scopeLimit === 'try' && scope.isTryBlock) return;
    }
  }

  /**
   * A function-try-block, whose handlers catch what the member initializers and the body throw; a constructor's or a
   * destructor's handler rethrows the exception when it completes (C++20 [except.handle]p15).
   */
  protected functionTryBlock(node: Syntax, initialization: Exec | undefined, fn: FunctionInfo): Exec {
    if (!fn.isConstructor && !fn.isDestructor) return this.tryStatement(node, initialization);
    const all = node.all.map((child) => {
      if (child.type !== 'catch_clause') return child;
      const returnStatement = fn.isConstructor ? findReturnStatement(child) : undefined;
      if (returnStatement)
        this.error(returnStatement.row, 'コンストラクタの関数 try ブロックの catch には return を書けません。');
      return withRethrow(child);
    });
    return this.tryStatement({ ...node, all, children: all.filter((child) => child.isNamed) }, initialization);
  }

  private tryStatement(node: Syntax, prelude?: Exec): Exec {
    const { body: statements, matches, handle } = this.tryParts(node, this.execMode);
    const body: Exec = prelude
      ? (frame) => {
          prelude(frame);
          return statements(frame);
        }
      : statements;
    return (frame) => {
      const { tryBlocks } = frame.runtime;
      tryBlocks.push(matches);
      let isActive = true;
      try {
        return body(frame);
      } catch (error) {
        if (!(error instanceof CppException)) throw error;
        tryBlocks.pop();
        isActive = false;
        return handle(frame, error);
      } finally {
        if (isActive) tryBlocks.pop();
      }
    };
  }

  /**
   * The block of a `try` statement and its handlers: `matches` tells whether one catches an exception, and `handle`
   * runs the one that does, rethrowing an exception none catches.
   */
  protected tryParts<T>(
    node: Syntax,
    mode: StatementMode<T>
  ): {
    body: T;
    matches: (exception: CppException) => boolean;
    handle: (frame: Frame, exception: CppException) => Completion;
  } {
    const block = fieldOf(node, 'body');
    if (!block) return this.error(node.row, 'try の後に {} を書いてください。');
    const scope = new Scope();
    scope.isTryBlock = true;
    const body = this.inScopeWith(mode, () => mode.statements(block.children), scope);
    const clauses = node.children.filter((child) => child.type === 'catch_clause');
    const handlers = clauses.map((clause, index) => {
      if (index < clauses.length - 1 && catchesAll(clause))
        this.error(clause.row, 'catch (...) は最後の catch にしてください。');
      return this.catchClause(clause);
    });
    if (handlers.length === 0) return this.error(node.row, 'try の後に catch を書いてください。');
    return {
      body,
      matches: (exception) => handlers.some((handler) => handler.matches(exception)),
      handle: (frame, exception) => {
        const handler = handlers.find((candidate) => candidate.matches(exception));
        if (!handler) throw exception;
        return runHandler(frame, handler.run, exception);
      },
    };
  }

  private catchClause(clause: Syntax): {
    matches: (error: CppException) => boolean;
    run: (frame: Frame, error: CppException) => Completion;
  } {
    const parameters = fieldOf(clause, 'parameters') as Syntax;
    const bodyNode = fieldOf(clause, 'body') as Syntax;
    const declarations = parameters.children;
    if (catchesAll(clause)) {
      const body = this.compileBlock(bodyNode);
      return { matches: () => true, run: (frame) => body(frame) };
    }
    if (declarations.length !== 1) return this.error(clause.row, 'catch の引数に型を1つ書いてください。');
    const [param] = declarations;
    const base = this.specifiedType(param);
    const declaratorNode = fieldOf(param, 'declarator');
    const declared = declaratorNode ? this.applyDeclarator(base, declaratorNode) : { name: undefined, type: base };
    const handlerType = declared.type.kind === 'array' ? pointerTo(declared.type.of) : declared.type;
    const caught = unqualified(nonReference(handlerType));
    if (caught.kind === 'void') this.error(clause.row, 'catch の型に void は使えません。');
    const incomplete = incompleteExceptionClass(caught);
    if (incomplete) this.error(clause.row, `まだ定義されていないクラス ${incomplete} は catch できません。`);
    if (caught.kind === 'class' && caught.cls.isAbstract && handlerType.kind !== 'reference') {
      this.error(clause.row, `${caught.cls.name} は抽象クラスなので、値として catch できません。`);
    }
    const scope = new Scope();
    this.context.scopes.push(scope);
    let body: Exec;
    let bind: (frame: Frame, error: CppException) => void;
    try {
      bind = this.catchBinding(declared.name, handlerType, caught, param.row);
      body = this.compileStatements(bodyNode.children);
    } finally {
      this.context.popScope();
    }
    const run = this.withScopeExit((frame) => {
      const { handling } = frame.runtime;
      // A throw escaping the handler parameter initializer terminates, even when an outer handler matches.
      frame.runtime.withoutOuterHandlers(() => bind(frame, handling.at(-1) as CppException));
      return body(frame);
    }, scope);
    return { matches: (error) => exceptionMatches(handlerType, error.type), run: (frame) => run(frame) };
  }

  private catchBinding(
    name: string | undefined,
    type: Type,
    caught: Type,
    row: number
  ): (frame: Frame, error: CppException) => void {
    const isReference = type.kind === 'reference';
    if (!name && (caught.kind !== 'class' || isReference)) return doNothing;
    const scope = this.context.scope;
    const local = this.context.declareLocal(name ?? '\0catch', type, false);
    if (name) scope.names.set(name, { kind: 'local', local, isReference });
    if (isReference) return this.catchReference(local, caught);
    // A handler parameter is ineligible for named return value optimization (C++20 [class.copy.elision]).
    scope.returnSlots.delete(local);
    this.requireObjectUse(type, 'copy', row);
    const destroy = this.destroyerOf(type, row);
    if (destroy) scope.destructibles.set(local.slot, destroy);
    const copy = caught.kind === 'class' ? caught.cls.operations?.copy : undefined;
    return (frame, error) =>
      this.initializeLocal(frame, local, (target) => {
        if (copy) return copy(frame, error.value, target instanceof CObject ? target : undefined, false);
        return catchValue(error, caught);
      });
  }

  private catchReference(local: LocalInfo, caught: Type): (frame: Frame, error: CppException) => void {
    const conversion =
      caught.kind === 'pointer' ? this.context.declareLocal('\0catchPointer', caught, false) : undefined;
    return (frame, error) => {
      if (conversion && !sameType(error.type, caught, false)) {
        const storage = new Box(catchValue(error, caught));
        frame.slots[conversion.slot] = storage;
        frame.slots[local.slot] = storage.location(0);
      } else {
        const location = error.location();
        frame.slots[local.slot] = caught.kind === 'class' ? location.forClass(caught.cls) : location;
      }
    };
  }

  private throwStatement(node: Syntax): Exec {
    const valueNode = node.children[0];
    if (!valueNode) {
      return (frame) => {
        const current = frame.runtime.handling.at(-1);
        if (!current) return frame.runtime.terminate(frame);
        return frame.runtime.throwException(frame, current);
      };
    }
    const expr = this.compileExpression(valueNode);
    if (expr.type.kind === 'void') return this.error(node.row, '値を返さない関数（void）の結果は投げられません。');
    const type = expr.type.kind === 'array' ? ({ kind: 'pointer', to: expr.type.of } as Type) : unqualified(expr.type);
    const incomplete = incompleteExceptionClass(type);
    if (incomplete) this.error(node.row, `まだ定義されていないクラス ${incomplete} は投げられません。`);
    if (type.kind === 'class' && type.cls.isAbstract)
      this.error(node.row, `${type.cls.name} は抽象クラスなので投げられません。`);
    this.requireObjectUse(type, 'destroy', node.row);
    const source = this.namedAutomaticObject(valueNode, expr, 'try') ? this.implicitMoveSource(expr, type) : expr;
    const initialize = this.copyInitializer(type, source, node.row, false);
    const makeStorage = this.fullExpression((frame) => {
      const storage = new Box();
      return holdValues(frame, [storage], () => {
        initializeAt(frame, type, storage.location(0), UNINIT, (target) => initialize(frame, target));
        return storage;
      });
    });
    return (frame) => {
      const storage = makeStorage(frame);
      return frame.runtime.throwException(frame, new CppException(storage.value, type, storage));
    };
  }

  // Function bodies --------------------------------------------------------------------------------------------------

  /** Whether a type's objects need destruction (a user-provided destructor, a turtle, or such members). */
  needsDestruction(type: Type): boolean {
    return this.destroyerOf(type) !== undefined;
  }
}

function incompleteExceptionClass(type: Type): string | undefined {
  const object = type.kind === 'pointer' ? type.to : type;
  if (object.kind === 'class' && !object.cls.isComplete) return object.cls.name;
}

export function deducedType(pattern: Type, type: Type): Type {
  if (
    (pattern.kind === 'pointer' || pattern.kind === 'reference') &&
    (type.kind === 'pointer' || type.kind === 'reference')
  )
    return deducedType(pattern.to, type.to);
  return isConstType(pattern) ? withConst(type, false) : type;
}

function catchesAll(clause: Syntax): boolean {
  const parameters = fieldOf(clause, 'parameters');
  const tokens = parameters?.all.filter((parameter) => !['(', ')'].includes(parameter.type));
  return tokens?.length === 1 && ['...', 'variadic_parameter'].includes(tokens[0].type);
}

/** Whether a handler of type `handler` catches an exception of type `thrown` (C++20 [except.handle]). */
function exceptionMatches(handler: Type, thrown: Type): boolean {
  const caught = nonReference(handler);
  if (sameType(caught, thrown, false)) return true;
  if (caught.kind === 'class' && thrown.kind === 'class') return isBaseAccessible(thrown.cls, caught.cls, undefined);
  if (caught.kind !== 'pointer' || (handler.kind === 'reference' && !isConstType(handler.to))) return false;
  if (thrown.kind === 'nullptr') return true;
  if (thrown.kind !== 'pointer') return false;
  const from = thrown.to;
  const to = caught.to;
  if (isConstType(from) && !isConstType(to)) return false;
  if (to.kind === 'void') return from.kind !== 'function';
  if (from.kind === 'class' && to.kind === 'class') return isBaseAccessible(from.cls, to.cls, undefined);
  return permitsQualificationConversion(from, to);
}

function catchValue(error: CppException, caught: Type): Value {
  const { value, type } = error;
  if (caught.kind !== 'pointer' || type.kind !== 'pointer' || !(value instanceof Ptr)) return value;
  const from = type.to;
  const to = caught.to;
  if (to.kind === 'void' && from.kind !== 'void') return erasePointee(value, from);
  if (to.kind === 'class' && from.kind === 'class' && to.cls !== from.cls) return value.forClass(to.cls);
  return value;
}

/** Runs a handler for an exception, which ends the exception unless the handler rethrows it. */
export function runHandler(
  frame: Frame,
  run: (frame: Frame, exception: CppException) => Completion,
  exception: CppException
): Completion {
  frame.runtime.beginHandler(exception);
  exception.handlerCount++;
  let completion: Completion;
  try {
    completion = run(frame, exception);
  } catch (error) {
    exception.handlerCount--;
    if (error !== exception && error instanceof CppException) endException(frame, exception);
    throw error;
  } finally {
    frame.runtime.handling.pop();
  }
  exception.handlerCount--;
  endException(frame, exception);
  return completion;
}

/**
 * Destroys an exception object when the last handler running for it exits other than by rethrowing it
 * (C++20 [except.throw]).
 */
export function endException(frame: Frame, exception: CppException): void {
  if (exception.handlerCount > 0 || exception.references > 0 || exception.isDestroyed) return;
  // An exception `std::rethrow_exception` throws again lives until a handler of the new throw ends.
  if (frame.runtime.isUnwinding(exception)) return;
  exception.isDestroyed = true;
  if (exception.type.kind === 'class') {
    const destroy = exception.type.cls.operations?.destroy;
    if (destroy) holdValues(frame, [exception.value], () => destroy(frame, exception.value));
  }
  exception.endLifetime();
}

/**
 * The structured binding a declarator declares (`[a, b]`, `&[a, b]`), with its names and the declarator that declares
 * the hidden variable of the given name in its place.
 */
function structuredBinding(
  declarator: Syntax,
  hidden: string
): { names: Syntax[]; declarator: Syntax; hidden: string } | undefined {
  if (declarator.type === 'structured_binding_declarator') {
    const name: Syntax = { ...declarator, type: 'identifier', text: hidden, all: [], children: [] };
    return { names: [...declarator.children], declarator: name, hidden };
  }
  const inner = declarator.children.find((child) =>
    ['structured_binding_declarator', 'reference_declarator'].includes(child.type)
  );
  if (!inner || !['init_declarator', 'reference_declarator'].includes(declarator.type)) return undefined;
  const found = structuredBinding(inner, hidden);
  if (!found) return undefined;
  const all = declarator.all.map((child) => (child === inner ? found.declarator : child));
  return { ...found, declarator: { ...declarator, all, children: all.filter((child) => child.isNamed) } };
}

/** Whether a child of a condition's declaration is one of its specifiers rather than its declarator or value. */
function isSpecifier(child: Syntax): boolean {
  return child.field !== 'declarator' && child.field !== 'value' && child.type !== '=';
}

/** A catch clause whose handler ends with `throw;`, which rethrows the exception it handles. */
function withRethrow(clause: Syntax): Syntax {
  const body = fieldOf(clause, 'body') as Syntax;
  const statement: Syntax = {
    ...body,
    type: 'throw_statement',
    text: 'throw;',
    all: [],
    children: [],
    field: undefined,
    row: body.endRow,
  };
  const all = [...body.all.slice(0, -1), statement, ...body.all.slice(-1)];
  const rewritten: Syntax = { ...body, all, children: [...body.children, statement] };
  const parts = clause.all.map((child) => (child === body ? rewritten : child));
  return { ...clause, all: parts, children: parts.filter((child) => child.isNamed) };
}

/** The labels a statement of a list carries itself (`a: b: s;`), which a `goto` reaches in that list. */
function labelsIn(node: Syntax): string[] {
  if (node.type !== 'labeled_statement') return [];
  const label = (fieldOf(node, 'label') as Syntax).text;
  return [label, ...node.children.filter((child) => child.field !== 'label').flatMap(labelsIn)];
}

/** Destroys automatic objects in reverse order and clears the local bindings. */
export function endScope(
  frame: Frame,
  { slots, statics, destructibles }: Pick<Scope, 'slots' | 'statics' | 'destructibles'>
): void {
  for (let index = slots.length - 1; index >= 0; index--) {
    const slot = slots[index];
    const store = frame.slots[slot];
    if (store instanceof Box && store.liveness === Liveness.Alive) {
      if (frame.nrvoSlot === slot) {
        endReturnedReferenceLifetimes(frame, store.value);
      } else {
        if (store.value !== UNINIT) destructibles.get(slot)?.(frame, store.value);
        endLifetime(store);
      }
    }
    frame.slots[slot] = undefined;
  }
  for (const slot of statics) frame.slots[slot] = undefined;
}

function endReturnedReferenceLifetimes(frame: Frame, value: Value): void {
  const members =
    value instanceof SequenceValue
      ? value.items
      : value instanceof CObject || value instanceof ArrayStore
        ? value.values
        : undefined;
  if (!members) return;
  for (let index = members.length - 1; index >= 0; index--) endReturnedReferenceLifetimes(frame, members[index]);
  if (value instanceof CObject) value.destroyReferenceTemporaries(frame);
}

function doNothing(): undefined {}

function replaceDeclarator(node: Syntax, old: Syntax, replacement: Syntax): Syntax {
  if (node === old) return { ...replacement, field: node.field };
  const all = node.all.map((child) => replaceDeclarator(child, old, replacement));
  return { ...node, all, children: all.filter((child) => child.isNamed) };
}

/**
 * Reads `f(x, y) = 0;` in a function body as an assignment to what a call returns. The grammar takes it for a
 * constructor declared pure virtual, which no function body can hold.
 */
function asZeroAssignment(node: Syntax): Syntax | undefined {
  const declarator = fieldOf(node, 'declarator');
  const clause = node.children.find((child) => child.type === 'pure_virtual_clause');
  if (fieldOf(node, 'type') || !clause || declarator?.type !== 'function_declarator') return undefined;
  const name = fieldOf(declarator, 'declarator');
  const parameters = fieldOf(declarator, 'parameters');
  if (name?.type !== 'identifier' || !parameters) return undefined;
  const args: Syntax[] = [];
  for (const parameter of parameters.children) {
    const type = fieldOf(parameter, 'type');
    if (
      parameter.type !== 'parameter_declaration' ||
      parameter.children.length !== 1 ||
      type?.type !== 'type_identifier'
    ) {
      return undefined;
    }
    args.push({ ...type, type: 'identifier', field: undefined });
  }
  const argumentList: Syntax = { ...parameters, type: 'argument_list', field: 'arguments', children: args, all: args };
  const callee: Syntax = { ...name, field: 'function' };
  const call: Syntax = {
    ...declarator,
    type: 'call_expression',
    field: 'left',
    children: [callee, argumentList],
    all: [callee, argumentList],
  };
  const zero: Syntax = { ...clause, type: 'number_literal', text: '0', field: 'right', children: [], all: [] };
  const equals: Syntax = { ...clause, type: '=', text: '=', isNamed: false, field: undefined, children: [], all: [] };
  const assignment: Syntax = {
    ...node,
    type: 'assignment_expression',
    field: undefined,
    children: [call, zero],
    all: [call, equals, zero],
  };
  return { ...node, type: 'expression_statement', children: [assignment], all: [assignment] };
}

/** The name a declarator declares, through its pointer, reference and parenthesized layers. */
function declaratorName(declarator: Syntax): string {
  let current: Syntax | undefined = declarator;
  while (current && current.type !== 'identifier')
    current = fieldOf(current, 'declarator') ?? current.children.find((child) => child.isNamed);
  return current?.text ?? declarator.text;
}
