import { CompileError } from '../interpreter/diagnostics';
import type { BoundBlock, BoundExpression, BoundInitializerEntry } from './bound';
import { NULL_REFERENCE } from './evaluatorBase';
import {
  type Awaiting,
  IteratorExecutor,
  type IteratorState,
  type PendingAwaiter,
  type Steps,
  type Suspension,
} from './iterators';
import type { PendingException } from './numeric';
import { hasSuspension, operandsOf, variableOperands } from './operands';
import { CsThrow, type Frame } from './runtime';
import { cancellationTokenOf, isCancellationException, taskObject, TaskState, UnhandledAsyncException } from './tasks';
import { type AsyncShape, isValueType, type MethodSymbol, type NamedType, namedType } from './types';
import {
  Cell,
  copyValue,
  CsBox,
  CsDelegate,
  CsObject,
  CsStruct,
  type DelegateEntry,
  UNASSIGNED,
  type Value,
} from './values';
import { isVariable } from './variables';

/**
 * Runs async functions (C# spec §15.14): a call runs the body until its first `await` of an unfinished task, then
 * returns its task, and the body goes on when that task is done, on the scheduler's one thread. An expression with an
 * `await` inside evaluates its operands in order first, suspending at the `await`, and then itself as any expression
 * does, taking the operands' values from its frame's memo; `&&`, `||`, `?:`, `??`, and `?.` keep their order of
 * evaluation explicitly.
 */
export abstract class AsyncExecutor extends IteratorExecutor {
  /** The exception of a switch expression that no arm matches, which the evaluator provides. */
  protected abstract unmatched(
    expression: Extract<BoundExpression, { kind: 'switch' }>,
    value: Value,
    frame: Frame
  ): PendingException;

  protected override *valueSteps(expression: BoundExpression, frame: Frame): Steps<Value> {
    return yield* this.evaluateSteps(expression, frame);
  }

  // code-gauge-allow functionNcss -- One case per kind of expression that orders its operands itself.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  *evaluateSteps(expression: BoundExpression, frame: Frame): Steps<Value> {
    if (!expression.suspends) return this.evaluate(expression, frame);
    switch (expression.kind) {
      case 'await': {
        return yield* this.awaitSteps(expression, frame);
      }
      case 'call': {
        // A call of a partial method without an implementation evaluates nothing, its arguments' awaits included.
        if (expression.method.callsAreRemoved) return undefined;
        return yield* this.operandsFirstSteps(expression, frame);
      }
      case 'logical': {
        const left = (yield* this.evaluateSteps(expression.left, frame)) as boolean;
        if (expression.operator === '&&' ? !left : left) return left;
        return yield* this.evaluateSteps(expression.right, frame);
      }
      case 'userLogical': {
        // A user-defined `&&` or `||` gives its left value when `operator false` or `true` holds for it, and otherwise
        // combines it with its right operand, which runs only then.
        const left = yield* this.evaluateSteps(expression.left, frame);
        const { test, combine } = expression;
        if (this.withOperand(frame, left, () => this.evaluate(test, frame))) return left;
        frame.operands.push(left);
        try {
          return yield* this.evaluateSteps(combine, frame);
        } finally {
          frame.operands.pop();
        }
      }
      case 'conditional': {
        return (yield* this.evaluateSteps(expression.condition, frame))
          ? yield* this.evaluateSteps(expression.whenTrue, frame)
          : yield* this.evaluateSteps(expression.whenFalse, frame);
      }
      case 'coalesce': {
        const left = yield* this.evaluateSteps(expression.left, frame);
        if (left === undefined) return yield* this.evaluateSteps(expression.right, frame);
        const { leftConversion } = expression;
        return leftConversion ? this.withOperand(frame, left, () => this.evaluate(leftConversion, frame)) : left;
      }
      case 'conditionalAccess': {
        const receiver = yield* this.evaluateSteps(expression.receiver, frame);
        if (receiver === undefined) return undefined;
        this.storeLocal(frame, expression.temporary, receiver);
        return yield* this.evaluateSteps(expression.access, frame);
      }
      case 'switch': {
        return yield* this.switchExpressionSteps(expression, frame);
      }
      case 'compoundAssign': {
        return yield* this.compoundAssignSteps(expression, frame);
      }
      case 'with': {
        if (hasSuspension(expression.assignments))
          throw new CompileError([
            { row: expression.row, message: 'オブジェクト初期化子の中の `await`は、この採点環境では使えません。' },
          ]);
        return yield* this.operandsFirstSteps(expression, frame);
      }
      case 'new': {
        const { initializer } = expression;
        if (!initializer?.some((entry) => hasSuspension(entry)))
          return yield* this.operandsFirstSteps(expression, frame);
        // The object comes first, with its constructor's arguments, and then each entry of its initializer in order.
        const created = yield* this.operandsFirstSteps({ ...expression, initializer: undefined }, frame);
        frame.temporaries.push(created);
        frame.operands.push(created);
        try {
          yield* this.initializeSteps(initializer, frame);
        } finally {
          frame.operands.pop();
          frame.temporaries.pop();
        }
        return created;
      }
      default: {
        return yield* this.operandsFirstSteps(expression, frame);
      }
    }
  }

  /** Runs an object or collection initializer's entries, whose object is the frame's operand, as `initialize` does. */
  protected abstract initialize(entries: BoundInitializerEntry[], frame: Frame): void;

  /** The entries of an initializer with an `await` among them, each in order as {@link initialize} runs it. */
  private *initializeSteps(entries: BoundInitializerEntry[], frame: Frame): Steps<void> {
    for (const entry of entries) {
      if (!hasSuspension(entry)) {
        this.initialize([entry], frame);
      } else if (entry.kind === 'collectionAdd') {
        yield* this.evaluateSteps(entry.call, frame);
      } else if (entry.nested) {
        // `[await i] = { ... }` evaluates the index first, as an assignment's target does below.
        const operands = variableOperands(entry.target);
        let nested: Value;
        try {
          for (const operand of operands)
            (frame.memo ??= new Map()).set(operand, yield* this.evaluateSteps(operand, frame));
          nested = this.place(entry.target, frame).get();
        } finally {
          for (const operand of operands) frame.memo?.delete(operand);
        }
        frame.operands.push(nested);
        try {
          yield* this.initializeSteps(entry.nested, frame);
        } finally {
          frame.operands.pop();
        }
      } else {
        // `[i] = await v` evaluates the index before the value, and then assigns the element.
        const operands = variableOperands(entry.target);
        try {
          // An operand stored before one that throws must not stand for a later run, so the finally clears them all.
          for (const operand of operands)
            (frame.memo ??= new Map()).set(operand, yield* this.evaluateSteps(operand, frame));
          const value = yield* this.evaluateSteps(entry.value as BoundExpression, frame);
          this.place(entry.target, frame).set(copyValue(value));
        } finally {
          for (const operand of operands) frame.memo?.delete(operand);
        }
      }
    }
  }

  /**
   * `x op= await y`: the target's storage and value come first, then the operation, which reads the value as its
   * operand, may suspend, as the evaluator does it without one.
   */
  private *compoundAssignSteps(
    expression: Extract<BoundExpression, { kind: 'compoundAssign' }>,
    frame: Frame
  ): Steps<Value> {
    const operands = operandsOf(expression);
    let place: ReturnType<AsyncExecutor['place']>;
    try {
      // An operand stored before one that throws must not stand for a later run, so the finally clears them all.
      for (const operand of operands)
        (frame.memo ??= new Map()).set(operand, yield* this.evaluateSteps(operand, frame));
      place = this.place(expression.target, frame);
    } finally {
      for (const operand of operands) frame.memo?.delete(operand);
    }
    const current = place.get();
    frame.operands.push(current);
    let value: Value;
    try {
      value = yield* this.evaluateSteps(expression.operation, frame);
    } finally {
      frame.operands.pop();
    }
    if (expression.operation.kind !== 'coalesce' || current === undefined) place.set(copyValue(value));
    return value;
  }

  /** A switch expression whose arms' guards or values await, as {@link evaluateSwitch} evaluates one. */
  private *switchExpressionSteps(expression: Extract<BoundExpression, { kind: 'switch' }>, frame: Frame): Steps<Value> {
    const value = yield* this.evaluateSteps(expression.value, frame);
    for (const arm of expression.arms) {
      for (const local of arm.locals) frame.slots[local.slot] = local.isCaptured ? new Cell(UNASSIGNED) : UNASSIGNED;
      try {
        if (!this.matches(arm.pattern, value, frame)) continue;
        if (arm.guard && !((yield* this.evaluateSteps(arm.guard, frame)) as boolean)) continue;
        return yield* this.evaluateSteps(arm.value, frame);
      } finally {
        for (const local of arm.locals) frame.slots[local.slot] = UNASSIGNED;
      }
    }
    throw this.unmatched(expression, value, frame);
  }

  /** Evaluates an expression's operands in order, suspending where they do, and then the expression with their values. */
  private *operandsFirstSteps(expression: BoundExpression, frame: Frame): Steps<Value> {
    const stored: BoundExpression[] = [];
    try {
      for (const operand of operandsOf(expression)) {
        // A class variable's object is read now, as .NET spills it; a struct variable stays the variable.
        if (isVariableReceiver(expression, operand) && isValueType(frame.resolve(operand.type))) {
          yield* this.receiverLocationSteps(operand, frame, stored);
          continue;
        }
        // A value is read when its operand runs, as a spilled temporary copies it, so a later operand's await cannot
        // change it.
        const value = yield* this.evaluateSteps(operand, frame);
        (frame.memo ??= new Map()).set(operand, copyValue(value));
        stored.push(operand);
      }
      return this.evaluate(expression, frame);
    } finally {
      // An operand that the expression did not take, as when an earlier one threw, must not stand for a later run.
      for (const operand of stored) frame.memo?.delete(operand);
    }
  }

  /**
   * Evaluates what locates a call's variable receiver, which the call then reads again: a struct variable assigned
   * during a later operand's await is called as it is then, as .NET's spilled reference to the variable sees it.
   */
  private *receiverLocationSteps(receiver: BoundExpression, frame: Frame, stored: BoundExpression[]): Steps<void> {
    if (receiver.kind === 'local' || receiver.kind === 'this' || receiver.kind === 'staticField') return;
    const parts = receiver.kind === 'field' || receiver.kind === 'element' ? variableOperands(receiver) : undefined;
    if (!parts) {
      (frame.memo ??= new Map()).set(receiver, yield* this.evaluateSteps(receiver, frame));
      stored.push(receiver);
      return;
    }
    for (const part of parts) {
      if (receiver.kind === 'field' && isVariable(part, false) && isValueType(frame.resolve(part.type))) {
        yield* this.receiverLocationSteps(part, frame, stored);
        continue;
      }
      (frame.memo ??= new Map()).set(part, copyValue(yield* this.evaluateSteps(part, frame)));
      stored.push(part);
    }
  }

  /**
   * `await`: an awaiter that is not completed suspends the body until it is done, then gives its result. The
   * library's awaiters wait for their tasks; a program's awaiter is handed the continuation once the body has left
   * its frame, so that its `OnCompleted` may resume the body before it returns, as .NET's state machine allows.
   */
  private *awaitSteps(expression: Extract<BoundExpression, { kind: 'await' }>, frame: Frame): Steps<Value> {
    const awaitable = yield* this.evaluateSteps(expression.operand, frame);
    const awaiter = this.withOperand(frame, awaitable, () => this.evaluate(expression.getAwaiter, frame));
    const isCompleted = this.withOperand(frame, awaiter, () => this.evaluate(expression.isCompleted, frame));
    if (!isCompleted) yield { awaiting: this.awaitingOf(awaiter, expression.row) };
    return this.withOperand(frame, awaiter, () => this.evaluate(expression.getResult, frame));
  }

  /**
   * What an awaiter that is not completed waits for. A program's awaiter takes the continuation through
   * ICriticalNotifyCompletion when its runtime type implements it, as the state machine prefers, and otherwise through
   * INotifyCompletion, which a `dynamic` awaiter that implements neither fails to convert to; a struct awaiter takes
   * it on a copy, as the state machine keeps the awaiter apart from the one whose `GetResult` it calls.
   */
  private awaitingOf(awaiter: Value, row: number): Awaiting {
    const unboxed = awaiter instanceof CsBox ? awaiter.value : awaiter;
    if (unboxed instanceof CsStruct && unboxed.type.symbol.isLibrary) return awaitedTask(unboxed);
    const interfaceType = (name: string): NamedType =>
      namedType(this.runtime.library.typeNamed(`System.Runtime.CompilerServices.${name}`));
    const notify = interfaceType('INotifyCompletion');
    const target = copyValue(this.unbox(awaiter, notify));
    const critical = interfaceType('ICriticalNotifyCompletion');
    const [owner, name] = this.isInstanceOf(target, critical)
      ? [critical, 'UnsafeOnCompleted']
      : [notify, 'OnCompleted'];
    const onCompleted = owner.symbol.methods.find((method) => method.name === name) as MethodSymbol;
    return { awaiter: target, onCompleted, row };
  }

  /**
   * Starts an async function's body, which runs until it first suspends, and returns what the caller gets: the task
   * that its end completes, a `ValueTask` of it, or nothing for `async void`.
   */
  startAsync(method: MethodSymbol, frame: Frame): Value {
    const shape = method.async as AsyncShape;
    const state = this.runtime.scheduler.newTask();
    const steps = this.executeBlockSteps(method.body as BoundBlock, frame, true);
    this.advanceAsync(state, frame, steps, shape);
    const returnType = frame.resolve(method.returnType);
    if (shape.kind === 'void') return undefined;
    if (shape.kind === 'valueTask') {
      const taskType = this.taskType(returnType as NamedType);
      return new CsStruct(returnType as NamedType, [taskObject(taskType, state)]);
    }
    return taskObject(returnType as NamedType, state);
  }

  /** The `Task` or `Task<T>` that a `ValueTask` or `ValueTask<T>` wraps. */
  private taskType(valueTask: NamedType): NamedType {
    const task = this.runtime.library.typeNamed('System.Threading.Tasks.Task', valueTask.args.length);
    return { kind: 'named', symbol: task, args: valueTask.args };
  }

  /** Runs an async body until it suspends or ends, settling its task when it ends. */
  private advanceAsync(state: TaskState, frame: Frame, steps: Steps<unknown>, shape: AsyncShape): void {
    let result: IteratorResult<Suspension, unknown>;
    try {
      result = this.resumeBody(frame, steps);
    } catch (error) {
      const thrown = this.asThrow(error);
      if (!thrown) throw error;
      // An exception that leaves an `async void` method reaches no caller: .NET throws it on the thread pool, which
      // ends the process once the caller, which goes on meanwhile, next waits.
      if (shape.kind === 'void') {
        this.runtime.scheduler.queue(() => {
          throw new UnhandledAsyncException(thrown);
        });
        return;
      }
      // An OperationCanceledException cancels the method's task, whose `await` rethrows it.
      if (isCancellationException(thrown.exception)) state.cancel(cancellationTokenOf(thrown.exception), thrown);
      else state.fault([thrown]);
      return;
    }
    if (result.done) {
      const completion = result.value as { value?: Value } | undefined;
      state.complete(
        completion && typeof completion === 'object' && 'value' in completion ? completion.value : undefined
      );
      return;
    }
    const { awaiting } = result.value as { awaiting: Awaiting };
    const resume = (): void => this.advanceAsync(state, frame, steps, shape);
    this.resumeAfter(awaiting, frame, resume, () => methodPhase(state, frame));
  }

  /** Runs `resume` when what an `await` waits for is done. */
  private resumeAfter(awaiting: Awaiting, frame: Frame, resume: () => void, phase: () => BodyPhase): void {
    if (awaiting === 'yield') this.runtime.scheduler.queue(resume);
    else if (awaiting instanceof TaskState) awaiting.whenDone(resume);
    else this.notifyCompletion(awaiting, frame, resume, phase);
  }

  /**
   * Calls a program's awaiter's `OnCompleted` with the continuation, an Action that resumes the body wherever it is
   * suspended, as .NET's one continuation of a method does for each of its awaits. Invoked after the method ended, it
   * throws the NullReferenceException that .NET's does; invoked while the body is not suspended at an `await`, as while
   * it runs, where .NET would restart the body from its beginning, it is rejected. An exception that leaves `OnCompleted` reaches no caller, as .NET throws it on
   * the thread pool, and ends the process when the scheduler next runs.
   */
  private notifyCompletion(pending: PendingAwaiter, frame: Frame, resume: () => void, phase: () => BodyPhase): void {
    const native = (): Value => {
      const now = phase();
      if (now === 'done') throw NULL_REFERENCE();
      if (now === 'running')
        throw new CompileError([
          {
            row: pending.row,
            message: '`await` で止まっていない非同期メソッドの継続の呼び出しは、この採点環境では使えません。',
          },
        ]);
      resume();
      return undefined;
    };
    const actionType = namedType(this.runtime.library.typeNamed('System.Action'));
    const continuation = new CsDelegate(actionType, [
      { method: undefined, target: undefined, typeArgs: [], owner: undefined, isVirtual: false, native },
    ]);
    const onCompleted: DelegateEntry = {
      method: pending.onCompleted,
      target: pending.awaiter,
      typeArgs: [],
      owner: undefined,
      isVirtual: true,
    };
    // The call comes from the suspended method's frame, as .NET's comes from the state machine's MoveNext.
    this.runtime.pushFrame(frame);
    try {
      this.evaluator().invokeEntry(frame, onCompleted, [continuation], pending.row);
    } catch (error) {
      const thrown = this.asThrow(error);
      if (!thrown) throw error;
      this.runtime.scheduler.queue(() => {
        throw new UnhandledAsyncException(thrown, true);
      });
    } finally {
      this.runtime.popFrame();
    }
  }

  /**
   * `MoveNextAsync` of an async iterator: runs the body to its next `yield return`, whose value the returned task
   * completes with true, through the awaits on the way, or to its end, which completes it with false.
   */
  moveNextAsync(state: IteratorState): TaskState {
    const task = this.runtime.scheduler.newTask();
    if (state.status === 'running' && state.pendingMove) {
      // .NET's iterator shares one value task source, which a second call resets under the first, so awaiting
      // either fails.
      const misuse = (): CsThrow =>
        new CsThrow(
          this.runtime.createException(
            'System.InvalidOperationException',
            'Operation is not valid due to the current state of the object.'
          )
        );
      state.pendingMove.fault([misuse()]);
      task.fault([misuse()]);
    } else if (state.status === 'after') task.complete(false);
    else {
      state.steps ??= this.executeBlockSteps(state.method.body as BoundBlock, state.frame, true);
      this.advanceAsyncIterator(state, task);
    }
    return task;
  }

  private advanceAsyncIterator(state: IteratorState, task: TaskState): void {
    let result: IteratorResult<Suspension, unknown>;
    state.status = 'running';
    try {
      result = this.resumeBody(state.frame, state.steps as Steps<unknown>);
    } catch (error) {
      state.status = 'after';
      const thrown = this.asThrow(error);
      if (!thrown) throw error;
      task.fault([thrown]);
      return;
    }
    if (result.done) {
      state.status = 'after';
      task.complete(false);
      return;
    }
    const suspension = result.value;
    if ('value' in suspension) {
      state.current = suspension.value;
      state.status = 'suspended';
      task.complete(true);
      return;
    }
    state.pendingMove = task;
    const resume = (): void => this.advanceAsyncIterator(state, task);
    this.resumeAfter(suspension.awaiting, state.frame, resume, () => {
      if (state.status === 'after') return 'done';
      return state.status === 'running' && state.frame.isSuspended ? 'awaiting' : 'running';
    });
  }

  /**
   * `DisposeAsync` of an async iterator: runs the finally blocks around the `yield return` it is suspended at, through
   * the awaits in them, and completes the returned task when they end.
   */
  disposeAsyncIterator(state: IteratorState): TaskState {
    const task = this.runtime.scheduler.newTask();
    if (state.status !== 'suspended' || !state.steps) {
      if (state.status !== 'running') state.status = 'after';
      task.complete(undefined);
      return task;
    }
    const steps = state.steps;
    state.status = 'running';
    this.advanceDisposal(state, task, () => this.resumeBody(state.frame, steps, true));
    return task;
  }

  private advanceDisposal(
    state: IteratorState,
    task: TaskState,
    step: () => IteratorResult<Suspension, unknown>
  ): void {
    let result: IteratorResult<Suspension, unknown>;
    try {
      result = step();
    } catch (error) {
      state.status = 'after';
      const thrown = this.asThrow(error);
      if (!thrown) throw error;
      task.fault([thrown]);
      return;
    }
    if (result.done) {
      state.status = 'after';
      task.complete(undefined);
      return;
    }
    // A finally block cannot `yield return` (CS1625), so the body can suspend here only at an `await`.
    const { awaiting } = result.value as { awaiting: Awaiting };
    const steps = state.steps as Steps<unknown>;
    const resume = (): void => this.advanceDisposal(state, task, () => this.resumeBody(state.frame, steps));
    this.resumeAfter(awaiting, state.frame, resume, () => {
      if (state.status === 'after') return 'done';
      return state.frame.isSuspended ? 'awaiting' : 'running';
    });
  }

  /** Runs a suspended body's frame again until the body next suspends or ends. */
  protected resumeBody<T>(frame: Frame, steps: Steps<T>, leaving = false): IteratorResult<Suspension, T> {
    if (frame.isSuspended) this.runtime.suspendedBodies--;
    frame.isSuspended = false;
    this.runtime.pushFrame(frame);
    try {
      // An exception leaving an async body goes to its task, so the handlers of the code that runs it do not catch it.
      const result = this.beyondHandlers(() => (leaving ? steps.return(undefined as T) : steps.next()));
      if (!result.done) {
        frame.isSuspended = true;
        this.runtime.suspendedBodies++;
      }
      return result;
    } finally {
      this.runtime.popFrame();
    }
  }
}

/** Where an async body is when its continuation is invoked: suspended at an `await`, running, or at its end. */
type BodyPhase = 'awaiting' | 'running' | 'done';

function methodPhase(state: TaskState, frame: Frame): BodyPhase {
  if (state.isDone) return 'done';
  return frame.isSuspended ? 'awaiting' : 'running';
}

/** The task that an awaiter of the library waits for, or Task.Yield's request to run the rest later. */
function awaitedTask(awaiter: Value): TaskState | 'yield' {
  const inner = awaiter instanceof CsStruct ? awaiter.fields[0] : undefined;
  if (inner instanceof CsObject) return inner.native as TaskState;
  return 'yield';
}

/** Whether an operand is the variable receiver of a call or property, which the member reads and writes in place. */
function isVariableReceiver(expression: BoundExpression, operand: BoundExpression): boolean {
  if (expression.kind !== 'call' && expression.kind !== 'property') return false;
  return expression.receiver === operand && isVariable(operand, false);
}
