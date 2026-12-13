import { CompileError } from '../interpreter/diagnostics';
import type { BoundBlock, BoundExpression, BoundStatement, BoundSwitchSection, LabelSymbol } from './bound';
import { NULL_REFERENCE } from './evaluatorBase';
import { UnavailableHere } from './natives';
import { PendingException } from './numeric';
import { variableOperands } from './operands';
import { CsThrow, type Frame } from './runtime';
import {
  BREAK,
  type Completion,
  GotoCompletion,
  type Handler,
  headerStep,
  labelIndexIn,
  loopOutcome,
  NEXT,
  StatementExecutor,
  withoutStep,
} from './statementExecutor';
import type { TaskState } from './tasks';
import { awaitedFailure, endsProcess } from './tasks';
import type { LocalSymbol, MethodSymbol, Type } from './types';
import { Cell, copyValue, type CsObject, CsStruct, UNASSIGNED, type Value } from './values';

/**
 * What a suspended body yields to its driver: the value of a `yield return`, or what an `await` waits for: a task,
 * `Task.Yield()`'s request to run the rest later, or a program's awaiter.
 */
export type Suspension = { value: Value } | { awaiting: Awaiting };

export type Awaiting = TaskState | 'yield' | PendingAwaiter;

/** A program's awaiter that is not completed, whose `OnCompleted` or `UnsafeOnCompleted` takes the continuation. */
export interface PendingAwaiter {
  awaiter: Value;
  onCompleted: MethodSymbol;
  row: number;
}

/** The execution of code that may suspend at a `yield return` or an `await`, as a generator of its suspensions. */
export type Steps<T> = Generator<Suspension, T, undefined>;

/** The run of one iterator: its body's frame and generator, and where `MoveNext` has taken it. */
export interface IteratorState {
  method: MethodSymbol;
  frame: Frame;
  elementType: Type;
  steps: Steps<Completion> | undefined;
  status: 'before' | 'suspended' | 'running' | 'after';
  current: Value;
  /** Makes a fresh run for another `GetEnumerator` call of an enumerable, with the arguments the call gave. */
  restart: (() => IteratorState) | undefined;
  /** Whether an enumerable's own `GetEnumerator` has already handed out this run. */
  isTaken: boolean;
  /** For an async iterator, the task of the `MoveNextAsync` whose body is suspended at an `await`. */
  pendingMove?: TaskState;
}

/**
 * Runs iterator bodies (C# spec §15.15): the statements with a `yield return` inside run as generators, which suspend
 * at each `yield return` with its value, and every other statement runs as {@link StatementExecutor.execute} runs it.
 * A suspended body keeps its frame, which each `MoveNext` pushes again while the body runs.
 */
export abstract class IteratorExecutor extends StatementExecutor {
  /** Moves an iterator to its next value, telling whether it has one. */
  moveIterator(state: IteratorState): boolean {
    if (state.status === 'after') return false;
    if (state.status === 'running')
      throw new PendingException(
        'System.InvalidOperationException',
        'Collection was modified; enumeration operation may not execute.'
      );
    const body = state.method.body as BoundBlock;
    state.steps ??= this.executeBlockSteps(body, state.frame, true);
    state.status = 'running';
    this.pushResumed(state);
    try {
      const result = state.steps.next();
      if (result.done) {
        state.status = 'after';
        return false;
      }
      state.current = (result.value as { value: Value }).value;
      state.status = 'suspended';
      return true;
    } catch (error) {
      state.status = 'after';
      throw error;
    } finally {
      this.runtime.popFrame();
    }
  }

  /** Disposes an iterator, running the finally blocks around the `yield return` it is suspended at. */
  disposeIterator(state: IteratorState): void {
    if (this.runtime.isExiting) return;
    if (state.status !== 'suspended' || !state.steps) {
      if (state.status !== 'running') state.status = 'after';
      return;
    }
    state.status = 'running';
    this.pushResumed(state);
    try {
      state.steps.return(undefined);
    } finally {
      state.status = 'after';
      this.runtime.popFrame();
    }
  }

  private pushResumed(state: IteratorState): void {
    this.takeCaller(state);
    this.runtime.pushFrame(state.frame);
  }

  /** Makes the program's call that moves or disposes an iterator, directly or through a library method, its caller. */
  protected takeCaller(state: IteratorState): void {
    state.frame.callRow = this.runtime.drivingRow ?? state.frame.callRow;
  }

  /** Evaluates an expression of a suspending statement, which an `await` inside may suspend in async code. */
  // oxlint-disable-next-line require-yield -- An iterator's expressions never suspend; the async executor overrides this.
  protected *valueSteps(expression: BoundExpression, frame: Frame): Steps<Value> {
    return this.evaluate(expression, frame);
  }

  *executeSteps(statement: BoundStatement, frame: Frame): Steps<Completion> {
    if (!statement.suspends) return this.execute(statement, frame);
    this.runtime.spend();
    frame.statementRow = statement.row;
    try {
      return yield* this.suspendingSteps(statement, frame);
    } catch (error) {
      // As in `execute`, which a statement resumed after a suspension no longer runs under.
      const thrown =
        error instanceof UnavailableHere ? new CompileError([{ row: statement.row, message: error.message }]) : error;
      if (thrown instanceof CompileError) this.runtime.isExiting = true;
      throw thrown;
    }
  }

  // code-gauge-allow functionNcss -- One case per kind of statement that may suspend.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private *suspendingSteps(statement: BoundStatement, frame: Frame): Steps<Completion> {
    switch (statement.kind) {
      case 'yieldReturn': {
        const value = yield* this.stepSteps(statement.row, statement.step, this.valueSteps(statement.value, frame));
        yield { value };
        return undefined;
      }
      case 'expression': {
        yield* this.stepSteps(statement.row, statement.step, this.valueSteps(statement.expression, frame));
        return undefined;
      }
      case 'localDeclaration': {
        yield* this.stepSteps(statement.row, statement.step, this.declarationSteps(statement, frame));
        return undefined;
      }
      case 'return': {
        return { value: statement.value ? copyValue(yield* this.valueSteps(statement.value, frame)) : undefined };
      }
      case 'throw': {
        throw this.throwValue(yield* this.valueSteps(statement.value as BoundExpression, frame));
      }
      case 'block': {
        if ((statement as { isDeclarationGroup?: boolean }).isDeclarationGroup)
          return yield* this.stepSteps(
            statement.row,
            statement.step,
            this.runStatementSteps(statement.statements, frame, 0)
          );
        return yield* this.executeBlockSteps(statement, frame);
      }
      case 'if': {
        if ((yield* this.valueSteps(statement.condition, frame)) as boolean)
          return yield* this.executeSteps(statement.consequence, frame);
        return statement.alternative ? yield* this.executeSteps(statement.alternative, frame) : undefined;
      }
      case 'while': {
        while ((yield* this.valueSteps(statement.condition, frame)) as boolean) {
          const outcome = loopOutcome(yield* this.executeSteps(statement.body, frame));
          if (outcome !== NEXT) return outcome;
        }
        return undefined;
      }
      case 'do': {
        do {
          const outcome = loopOutcome(yield* this.executeSteps(statement.body, frame));
          if (outcome !== NEXT) return outcome;
        } while ((yield* this.valueSteps(statement.condition, frame)) as boolean);
        return undefined;
      }
      case 'for': {
        return yield* this.forSteps(statement, frame);
      }
      case 'foreach': {
        return yield* this.foreachSteps(statement, frame);
      }
      case 'switch': {
        return yield* this.switchSteps(statement, frame);
      }
      case 'try': {
        return yield* this.trySteps(statement, frame);
      }
      case 'labeled': {
        return yield* this.executeSteps(statement.statement, frame);
      }
      case 'lock': {
        if ((yield* this.valueSteps(statement.value, frame)) === undefined)
          throw new PendingException('System.ArgumentNullException', 'Value cannot be null.');
        return yield* this.executeSteps(statement.body, frame);
      }
      case 'using': {
        return yield* this.usingSteps(statement, frame);
      }
      default: {
        return this.execute(statement, frame);
      }
    }
  }

  /** Runs a statement's suspending work, then records its step as {@link StatementExecutor.withStep} does. */
  private *stepSteps<T>(row: number, step: BoundStatement['step'], run: Steps<T>): Steps<T> {
    if (!this.tracing || step === 'none') return yield* run;
    const { steps } = this.runtime;
    const mark = steps.statementMark();
    const result = yield* run;
    steps.completeStatement(row, step === 'callsOnly', mark);
    return result;
  }

  /**
   * A local declaration whose initializer suspends: the operands of a ref local's target, or the value, run first, and
   * the declaration then takes them as `declareLocalValue` does without a suspension.
   */
  private *declarationSteps(
    statement: Extract<BoundStatement, { kind: 'localDeclaration' }>,
    frame: Frame
  ): Steps<undefined> {
    const operands = statement.refTarget
      ? variableOperands(statement.refTarget)
      : statement.value
        ? [statement.value]
        : [];
    const memo = (frame.memo ??= new Map());
    try {
      for (const operand of operands) memo.set(operand, yield* this.valueSteps(operand, frame));
      this.declareLocalValue(statement, frame);
    } finally {
      for (const operand of operands) frame.memo?.delete(operand);
    }
    return undefined;
  }

  protected *executeBlockSteps(block: BoundBlock, frame: Frame, isBody = false): Steps<Completion> {
    return yield* this.inScopeSteps(
      frame,
      isBody ? [] : block.locals,
      block.capturedLocals,
      this.runStatementSteps(block.statements, frame, 0)
    );
  }

  /** A scope's locals get fresh cells when captured, and leave scope when the generator ends or is disposed. */
  private *inScopeSteps<T>(
    frame: Frame,
    locals: readonly LocalSymbol[],
    captured: readonly LocalSymbol[],
    run: Steps<T>
  ): Steps<T> {
    for (const local of captured) frame.slots[local.slot] = new Cell(UNASSIGNED);
    try {
      return yield* run;
    } finally {
      for (const local of locals) frame.slots[local.slot] = UNASSIGNED;
    }
  }

  private *runStatementSteps(statements: BoundStatement[], frame: Frame, start: number): Steps<Completion> {
    for (let index = start; index < statements.length; index++) {
      const completion = yield* this.executeSteps(statements[index], frame);
      if (completion === undefined) continue;
      const target = completion instanceof GotoCompletion ? labelIndexIn(statements, completion.target) : undefined;
      if (target === undefined) return completion;
      index = target - 1;
    }
    return undefined;
  }

  private *forSteps(statement: Extract<BoundStatement, { kind: 'for' }>, frame: Frame): Steps<Completion> {
    return yield* this.inScopeSteps(
      frame,
      statement.locals,
      statement.capturedLocals,
      this.forLoopSteps(statement, frame)
    );
  }

  /** A `for` loop, whose header parts may suspend as its condition and body may, each recording its step. */
  private *forLoopSteps(statement: Extract<BoundStatement, { kind: 'for' }>, frame: Frame): Steps<Completion> {
    if (statement.initializers.length > 0)
      yield* this.stepSteps(
        statement.row,
        headerStep(statement.initializers),
        this.forInitializerSteps(statement, frame)
      );
    while (!statement.condition || ((yield* this.valueSteps(statement.condition, frame)) as boolean)) {
      const outcome = loopOutcome(yield* this.executeSteps(statement.body, frame));
      if (outcome !== NEXT) return outcome;
      if (statement.updates.length > 0)
        yield* this.stepSteps(statement.row, 'step', this.forUpdateSteps(statement, frame));
    }
    return undefined;
  }

  private *forInitializerSteps(statement: Extract<BoundStatement, { kind: 'for' }>, frame: Frame): Steps<undefined> {
    for (const initializer of statement.initializers) yield* this.executeSteps(withoutStep(initializer), frame);
    return undefined;
  }

  private *forUpdateSteps(statement: Extract<BoundStatement, { kind: 'for' }>, frame: Frame): Steps<undefined> {
    for (const update of statement.updates) yield* this.valueSteps(update, frame);
    return undefined;
  }

  private *foreachSteps(statement: Extract<BoundStatement, { kind: 'foreach' }>, frame: Frame): Steps<Completion> {
    const collection = yield* this.valueSteps(statement.collection, frame);
    if (collection === undefined) throw NULL_REFERENCE();
    frame.temporaries.push(collection);
    try {
      const locals = [statement.variable, ...statement.locals];
      return yield* this.inScopeSteps(frame, locals, [], this.foreachLoopSteps(statement, collection, frame));
    } finally {
      frame.temporaries.pop();
    }
  }

  // code-gauge-allow duplicateLines -- The suspending form of StatementExecutor.executeForeach; sharing the loop would make one form run the other's generator or callback.
  private *foreachLoopSteps(
    statement: Extract<BoundStatement, { kind: 'foreach' }>,
    collection: Value,
    frame: Frame
  ): Steps<Completion> {
    const cursor = this.elementsOf(statement, collection, frame);
    let isExiting = false;
    try {
      for (let element = cursor.next(); element; element = cursor.next()) {
        this.bindIteration(statement, frame, element.value);
        const outcome = loopOutcome(yield* this.executeSteps(statement.body, frame));
        if (outcome !== NEXT) return outcome;
      }
      return undefined;
    } catch (error) {
      // A stop that ends the process, as a deadlock or Environment.Exit, leaves the enumerator undisposed.
      isExiting = endsProcess(error);
      throw this.beforeFinally(error);
    } finally {
      if (!isExiting) cursor.close();
    }
  }

  private *switchSteps(statement: Extract<BoundStatement, { kind: 'switch' }>, frame: Frame): Steps<Completion> {
    const value = yield* this.valueSteps(statement.value, frame);
    const locals = statement.sections.flatMap((section) => section.locals);
    return yield* this.inScopeSteps(frame, locals, [], this.sectionSteps(statement, value, frame));
  }

  private *sectionSteps(
    statement: Extract<BoundStatement, { kind: 'switch' }>,
    value: Value,
    frame: Frame
  ): Steps<Completion> {
    let section = yield* this.chooseSectionSteps(statement.sections, value, frame, (guard) =>
      this.valueSteps(guard, frame)
    );
    let start = 0;
    while (section) {
      const completion = yield* this.runStatementSteps(section.statements, frame, start);
      if (completion === BREAK) return undefined;
      if (!(completion instanceof GotoCompletion)) return completion;
      const target: LabelSymbol | BoundSwitchSection = completion.target;
      section = statement.sections.find(
        (candidate) => candidate === target || labelIndexIn(candidate.statements, target) !== undefined
      );
      if (!section) return completion;
      start = section === target ? 0 : (labelIndexIn(section.statements, target) as number);
    }
    return undefined;
  }

  /**
   * A try statement around a suspension. An iterator's has no catch clauses (CS1626); an async function's may, whose
   * catch clause an exception from its body finds as a synchronous try's does: at the throw, running the filters before
   * any finally block inside.
   */
  private *trySteps(statement: Extract<BoundStatement, { kind: 'try' }>, frame: Frame): Steps<Completion> {
    let completion: Completion;
    let isExiting = false;
    const catchesAll = statement.finally?.suspends;
    try {
      completion = yield* this.caughtSteps(statement, frame, catchesAll);
    } catch (error) {
      // `Environment.Exit` ends the process without running finally blocks.
      isExiting = endsProcess(error);
      // The catch-all of a finally that awaits throws the exception again once the finally has run, as a throw of its
      // own, whose catch clause the handlers outside choose then.
      if (catchesAll && error instanceof CsThrow) throw new CsThrow(error.exception);
      // An exception leaving a catch clause finds its catch clause outside before the finally block runs.
      throw statement.finally ? this.beforeFinally(error) : error;
    } finally {
      if (statement.finally && !isExiting) {
        const finallyCompletion = yield* this.executeBlockSteps(statement.finally, frame);
        if (finallyCompletion !== undefined) completion = finallyCompletion;
      }
    }
    return completion;
  }

  /** A try's body, and the catch clause an exception from it goes to, within the catch-all of a finally that awaits. */
  private *caughtSteps(
    statement: Extract<BoundStatement, { kind: 'try' }>,
    frame: Frame,
    catchesAll: true | undefined
  ): Steps<Completion> {
    let thrown: CsThrow | undefined;
    try {
      const handler =
        statement.catches.length > 0 || catchesAll
          ? { statement, frame, catches: statement.catches, catchesAll }
          : undefined;
      return yield* this.guardedSteps(handler, this.executeBlockSteps(statement.body, frame));
    } catch (error) {
      thrown = this.asThrow(error);
      if (!thrown) throw error;
    }
    const handling = this.handleSteps(statement, thrown, frame);
    const handled = yield* catchesAll
      ? this.guardedSteps({ statement, frame, catches: [], catchesAll }, handling)
      : handling;
    if (handled === 'unhandled') throw thrown;
    return handled;
  }

  /**
   * Runs a try body, with the try among the running handlers while the body runs but not while it is suspended, and
   * finds the catch clause of an exception that leaves it before the finally blocks it leaves run.
   */
  private guardedSteps<T>(handler: Handler | undefined, run: Steps<T>): Steps<T> {
    return this.aroundSteps(run, (step) => {
      if (handler) this.handlers.push(handler);
      try {
        return step();
      } catch (error) {
        const thrown = this.asThrow(error);
        if (!thrown) throw error;
        // The exception goes on as the object its catcher was remembered by, which a runtime error is made into here.
        this.rememberCatcher(thrown);
        throw thrown;
      } finally {
        if (handler) this.handlers.pop();
      }
    });
  }

  /**
   * Runs steps one at a time inside `around`, passing their suspensions on. Leaving them at a suspension, as disposing
   * an iterator does, returns from the steps too, so the finally blocks and disposals inside them run.
   */
  private *aroundSteps<T>(
    run: Steps<T>,
    around: (step: () => IteratorResult<Suspension, T>) => IteratorResult<Suspension, T>
  ): Steps<T> {
    let isDone = false;
    try {
      for (;;) {
        const result = around(() => run.next());
        if (result.done) {
          isDone = true;
          return result.value;
        }
        yield result.value;
      }
    } finally {
      if (!isDone) {
        let result = around(() => run.return(undefined as T));
        while (!result.done) {
          yield result.value;
          result = around(() => run.next());
        }
      }
    }
  }

  /** Runs the catch clause of a try that an exception goes to, or tells that it goes elsewhere. */
  private *handleSteps(
    statement: Extract<BoundStatement, { kind: 'try' }>,
    thrown: CsThrow,
    frame: Frame
  ): Steps<Completion | 'unhandled'> {
    const catcher = this.takeCatcher(statement, thrown);
    if (!catcher) return 'unhandled';
    const { clause, filterSlots } = catcher;
    // The filter's locals, cells included, carry into the body; a clause without a filter gets fresh ones.
    for (const [index, local] of clause.locals.entries())
      frame.slots[local.slot] = filterSlots[index] ?? (local.isCaptured ? new Cell(UNASSIGNED) : UNASSIGNED);
    try {
      if (clause.local) this.storeLocal(frame, clause.local, thrown.exception, true);
      return yield* this.withExceptionSteps(thrown, this.executeBlockSteps(clause.body, frame));
    } finally {
      for (const local of clause.locals) frame.slots[local.slot] = UNASSIGNED;
    }
  }

  /**
   * Runs a catch clause's body, with its exception the one `throw;` rethrows while the body runs, which other code
   * running while it is suspended does not see.
   */
  private withExceptionSteps<T>(thrown: CsThrow, run: Steps<T>): Steps<T> {
    return this.aroundSteps(run, (step) => {
      this.currentExceptions.push(thrown);
      try {
        return step();
      } finally {
        this.currentExceptions.pop();
      }
    });
  }

  private *usingSteps(statement: Extract<BoundStatement, { kind: 'using' }>, frame: Frame): Steps<Completion> {
    let isExiting = false;
    try {
      return yield* this.executeSteps(statement.body, frame);
    } catch (error) {
      isExiting = endsProcess(error);
      throw this.beforeFinally(error);
    } finally {
      const result = isExiting ? undefined : this.disposeResource(statement, frame);
      // `await using` waits for the task or ValueTask that DisposeAsync returns.
      if (statement.isAwait && result !== undefined) {
        const holder = result instanceof CsStruct ? (result.fields[0] as CsObject | undefined) : (result as CsObject);
        const task = holder?.native as TaskState | undefined;
        if (task && !task.isDone) yield { awaiting: task };
        // An exception from disposal, or its cancellation, replaces the one leaving the body, as it does in C#.
        const failure = task && awaitedFailure(this.runtime, task);
        // oxlint-disable-next-line no-unsafe-finally
        if (failure) throw failure;
      }
    }
  }
}
