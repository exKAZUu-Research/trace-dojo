// code-gauge-allow-file fileNcss -- The statement executor runs every kind of statement, which the suspending executor extends.
// oxlint-disable unicorn/prefer-code-point -- C# characters are UTF-16 code units, which code points would merge.
import { CompileError } from '../interpreter/diagnostics';
import type {
  BoundBlock,
  BoundCatch,
  BoundExpression,
  BoundLValue,
  BoundStatement,
  BoundSwitchSection,
  ForeachKind,
  LabelSymbol,
} from './bound';
import { NULL_REFERENCE, Reference } from './evaluatorBase';
import type { Steps } from './iterators';
import { UnavailableHere } from './natives';
import { PendingException } from './numeric';
import { PatternMatcher } from './patternMatcher';
import { CsThrow, type ExceptionState, type Frame, type Resolved, type Slot } from './runtime';
import { endsProcess } from './tasks';
import type { LocalSymbol, MethodSymbol, Type } from './types';
import { Cell, copyValue, type CsArray, CsObject, type CsString, stringText, UNASSIGNED, type Value } from './values';

export const BREAK = Symbol('break');
export const CONTINUE = Symbol('continue');
interface ReturnCompletion {
  value: Value;
}
/** A `goto` on its way to the block or switch that holds its target. */
export class GotoCompletion {
  constructor(readonly target: LabelSymbol | BoundSwitchSection) {}
}
export type Completion = undefined | typeof BREAK | typeof CONTINUE | ReturnCompletion | GotoCompletion;

/** The index of each label among a statement list's statements, for the lists that `goto` has jumped in. */
const labelIndices = new WeakMap<BoundStatement[], Map<LabelSymbol | BoundSwitchSection, number>>();

/** Where a label stands among a list of statements, or undefined when the list does not hold it. */
export function labelIndexIn(
  statements: BoundStatement[],
  target: LabelSymbol | BoundSwitchSection
): number | undefined {
  let indices = labelIndices.get(statements);
  if (!indices) {
    indices = new Map();
    for (const [index, statement] of statements.entries())
      for (let inner = statement; inner.kind === 'labeled'; inner = inner.statement) indices.set(inner.label, index);
    labelIndices.set(statements, indices);
  }
  return indices.get(target);
}

/** That a loop goes on to its next iteration. */
export const NEXT = Symbol('next');

/** The elements of a foreach loop's collection, which `next` gives one by one until it gives none. */
export interface ElementCursor {
  next(): { value: Value } | undefined;
  close(): void;
}

type ForStatement = Extract<BoundStatement, { kind: 'for' }>;
type ForeachStatement = Extract<BoundStatement, { kind: 'foreach' }>;

/** The catch clause an exception goes to, with the slots its filter left for the clause's body. */
export interface Catcher {
  statement: BoundStatement;
  clause: BoundCatch;
  filterSlots: Slot[];
}

/** The evaluator's execution of statements. */
export abstract class StatementExecutor extends PatternMatcher {
  /** The exceptions that catch clauses are handling, which `throw;` rethrows. */
  protected readonly currentExceptions: CsThrow[] = [];

  abstract referenceTo(target: BoundLValue, frame: Frame): Reference;

  /** Makes a ref local refer to a variable; a lambda never captures one, so it is in its own frame's slots. */
  bindReference(frame: Frame, local: LocalSymbol, reference: Reference): void {
    frame.slots[local.slot] = reference;
  }

  /** Runs a statement, recording its step when it completes as the trace's rules say. */
  protected withStep<T>(row: number, step: BoundStatement['step'], run: () => T): T {
    if (!this.tracing || step === 'none') return run();
    return this.runtime.steps.runStatement(row, step === 'callsOnly', run);
  }

  /**
   * Runs a block. Its locals go out of scope when it ends, so the trace stops showing them, except those of a method's
   * body (`isBody`), which the frame holds until the method exits, where the end of the program reads its locals.
   */
  executeBlock(block: BoundBlock, frame: Frame, isBody = false): Completion {
    return this.inScope(frame, isBody ? [] : block.locals, block.capturedLocals, () =>
      this.runStatements(block.statements, frame, 0)
    );
  }

  /** Runs statements from an index, going on from a label of theirs that a `goto` among them jumps to. */
  protected runStatements(statements: BoundStatement[], frame: Frame, start: number): Completion {
    for (let index = start; index < statements.length; index++) {
      const completion = this.execute(statements[index], frame);
      if (completion === undefined) continue;
      const target = completion instanceof GotoCompletion ? labelIndexIn(statements, completion.target) : undefined;
      if (target === undefined) return completion;
      index = target - 1;
    }
    return undefined;
  }

  /** Gives a declared local its value, a ref local its variable, or a struct local its default fields. */
  protected declareLocalValue(statement: Extract<BoundStatement, { kind: 'localDeclaration' }>, frame: Frame): void {
    if (statement.refTarget) this.bindReference(frame, statement.local, this.referenceTo(statement.refTarget, frame));
    else if (statement.value) this.storeLocal(frame, statement.local, copyValue(this.evaluate(statement.value, frame)));
    // A struct local without a value has its fields, which the program may assign one by one.
    else if (isStructType(statement.local.type))
      this.storeLocal(frame, statement.local, this.defaultOf(frame.resolve(statement.local.type)));
  }

  private executeReturn(statement: Extract<BoundStatement, { kind: 'return' }>, frame: Frame): Completion {
    // A method that returns by reference returns the variable itself, which its call reads or assigns.
    if (statement.refTarget) return { value: this.referenceTo(statement.refTarget, frame) as unknown as Value };
    return { value: statement.value ? copyValue(this.evaluate(statement.value, frame)) : undefined };
  }

  execute(statement: BoundStatement, frame: Frame): Completion {
    this.runtime.spend();
    frame.statementRow = statement.row;
    try {
      return this.executeKind(statement, frame);
    } catch (error) {
      // A rejection that no native call caught, as from formatting that an interpolation runs, is the statement's.
      const thrown =
        error instanceof UnavailableHere ? new CompileError([{ row: statement.row, message: error.message }]) : error;
      // A rejection ends the process as `Environment.Exit` does, so that no disposal of the library runs the program.
      if (thrown instanceof CompileError) this.runtime.isExiting = true;
      throw thrown;
    }
  }

  // code-gauge-allow functionNcss -- One case per kind of statement.
  private executeKind(statement: BoundStatement, frame: Frame): Completion {
    switch (statement.kind) {
      case 'block': {
        return this.executeBlockStatement(statement, frame);
      }
      case 'empty': {
        return undefined;
      }
      case 'expression': {
        this.withStep(statement.row, statement.step, () => this.evaluate(statement.expression, frame));
        return undefined;
      }
      case 'localDeclaration': {
        this.withStep(statement.row, statement.step, () => this.declareLocalValue(statement, frame));
        return undefined;
      }
      case 'if': {
        if (this.evaluate(statement.condition, frame) as boolean) return this.execute(statement.consequence, frame);
        return statement.alternative ? this.execute(statement.alternative, frame) : undefined;
      }
      case 'while': {
        return this.executeWhile(statement, frame);
      }
      case 'do': {
        return this.executeDo(statement, frame);
      }
      case 'for': {
        return this.executeFor(statement, frame);
      }
      case 'foreach': {
        return this.executeForeach(statement, frame);
      }
      case 'switch': {
        return this.executeSwitch(statement, frame);
      }
      case 'break': {
        return BREAK;
      }
      case 'continue': {
        return CONTINUE;
      }
      case 'return': {
        return this.executeReturn(statement, frame);
      }
      case 'throw': {
        return this.executeThrow(statement, frame);
      }
      case 'try': {
        return this.executeTry(statement, frame);
      }
      case 'labeled': {
        return this.execute(statement.statement, frame);
      }
      case 'goto': {
        return new GotoCompletion(statement.target as LabelSymbol | BoundSwitchSection);
      }
      case 'lock': {
        // Monitor.Enter rejects null; with one thread, taking the lock never waits.
        if (this.evaluate(statement.value, frame) === undefined)
          throw new PendingException('System.ArgumentNullException', 'Value cannot be null.');
        return this.execute(statement.body, frame);
      }
      case 'using': {
        return this.executeUsing(statement, frame);
      }
      case 'yieldBreak': {
        return { value: undefined };
      }
      case 'yieldReturn': {
        throw new Error('A yield return runs only in an iterator body');
      }
    }
  }

  /** Disposes a `using` resource unless it is null, returning what `Dispose` or `DisposeAsync` returned. */
  protected disposeResource(statement: Extract<BoundStatement, { kind: 'using' }>, frame: Frame): Value {
    const resource = this.readLocal(frame, statement.local);
    if (resource === undefined) return undefined;
    if (statement.patternDispose) return this.evaluate(statement.patternDispose, frame);
    const dispose = this.runtime.resolve(statement.dispose, resource, statement.disposable);
    return this.invokeResolved(frame, dispose, resource, statement.row);
  }

  private executeUsing(statement: Extract<BoundStatement, { kind: 'using' }>, frame: Frame): Completion {
    let isExiting = false;
    try {
      return this.execute(statement.body, frame);
    } catch (error) {
      // `Environment.Exit` ends the process without disposing, as it skips finally blocks.
      isExiting = endsProcess(error);
      throw this.beforeFinally(error);
    } finally {
      if (!isExiting) this.disposeResource(statement, frame);
    }
  }

  private executeBlockStatement(statement: Extract<BoundStatement, { kind: 'block' }>, frame: Frame): Completion {
    if ((statement as { isDeclarationGroup?: boolean }).isDeclarationGroup) {
      return this.withStep<Completion>(statement.row, statement.step, () => {
        for (const inner of statement.statements) this.execute(inner, frame);
        return;
      });
    }
    return this.executeBlock(statement, frame);
  }

  private executeWhile(statement: Extract<BoundStatement, { kind: 'while' }>, frame: Frame): Completion {
    while (this.evaluate(statement.condition, frame) as boolean) {
      const outcome = loopOutcome(this.execute(statement.body, frame));
      if (outcome !== NEXT) return outcome;
    }
    return undefined;
  }

  private executeDo(statement: Extract<BoundStatement, { kind: 'do' }>, frame: Frame): Completion {
    do {
      const outcome = loopOutcome(this.execute(statement.body, frame));
      if (outcome !== NEXT) return outcome;
    } while (this.evaluate(statement.condition, frame) as boolean);
    return undefined;
  }

  private executeFor(statement: ForStatement, frame: Frame): Completion {
    return this.inScope(frame, statement.locals, statement.capturedLocals, () => {
      this.runForInitializers(statement, frame);
      while (!statement.condition || (this.evaluate(statement.condition, frame) as boolean)) {
        const outcome = loopOutcome(this.execute(statement.body, frame));
        if (outcome !== NEXT) return outcome;
        this.runForUpdates(statement, frame);
      }
      return;
    });
  }

  protected runForInitializers(statement: ForStatement, frame: Frame): void {
    if (statement.initializers.length === 0) return;
    this.withStep(statement.row, headerStep(statement.initializers), () => {
      for (const initializer of statement.initializers) this.execute(withoutStep(initializer), frame);
    });
  }

  protected runForUpdates(statement: ForStatement, frame: Frame): void {
    if (statement.updates.length === 0) return;
    this.withStep(statement.row, 'step', () => {
      for (const update of statement.updates) this.evaluate(update, frame);
    });
  }

  // code-gauge-allow duplicateLines -- The synchronous form of IteratorExecutor.foreachLoopSteps; sharing the loop would make one form run the other's generator or callback.
  private executeForeach(statement: ForeachStatement, frame: Frame): Completion {
    const collection = this.evaluate(statement.collection, frame);
    if (collection === undefined) throw NULL_REFERENCE();
    frame.temporaries.push(collection);
    try {
      return this.inScope(frame, [statement.variable, ...statement.locals], [], () => {
        const cursor = this.elementsOf(statement, collection, frame);
        let isExiting = false;
        try {
          for (let element = cursor.next(); element; element = cursor.next()) {
            this.bindIteration(statement, frame, element.value);
            const outcome = loopOutcome(this.execute(statement.body, frame));
            if (outcome !== NEXT) return outcome;
          }
          return;
        } catch (error) {
          // `Environment.Exit` ends the process without disposing the enumerator, as it skips finally blocks.
          isExiting = endsProcess(error);
          throw this.beforeFinally(error);
        } finally {
          if (!isExiting) cursor.close();
        }
      });
    } finally {
      frame.temporaries.pop();
    }
  }

  /** Stores an element in a foreach loop's variable, or deconstructs it into the loop's variables. */
  protected bindIteration(statement: ForeachStatement, frame: Frame, element: Value): void {
    if (statement.isRef) {
      // `Current` returns by reference the variable itself, which the loop's variable then refers to.
      this.bindReference(frame, statement.variable, element as unknown as Reference);
      if (this.tracing) this.runtime.steps.stepBinding(statement.row, statement.bindingStoresAnswer);
      return;
    }
    const converted = statement.elementConversion
      ? this.withOperand(frame, element, () => this.evaluate(statement.elementConversion as BoundExpression, frame))
      : element;
    this.storeLocal(frame, statement.variable, copyValue(converted), true);
    if (statement.deconstruction) {
      // Each iteration declares the deconstructed variables anew, so a closure keeps its own iteration's values.
      for (const local of statement.locals) if (local.isCaptured) frame.slots[local.slot] = new Cell(UNASSIGNED);
      this.evaluate(statement.deconstruction, frame);
    }
    if (this.tracing) this.runtime.steps.stepBinding(statement.row, statement.bindingStoresAnswer);
  }

  /**
   * The elements a foreach loop goes through, one at a time: an array's or a string's, or those the collection's
   * `GetEnumerator` returns, whose enumerator `close` disposes, when it implements IDisposable, as the loop ends.
   */
  protected elementsOf(statement: ForeachStatement, collection: Value, frame: Frame): ElementCursor {
    const { iteration } = statement;
    if (iteration.kind === 'array' || iteration.kind === 'string') {
      const values = iteration.kind === 'array' ? (collection as CsArray).values : undefined;
      const text = iteration.kind === 'string' ? stringText(collection as string | CsString) : '';
      const length = values ? values.length : text.length;
      let index = 0;
      return {
        next: () => {
          if (index >= length) return;
          const value = values ? values[index] : text.charCodeAt(index);
          index++;
          return { value };
        },
        close: () => {},
      };
    }
    return this.enumeratorElements(statement, iteration, collection, frame);
  }

  private enumeratorElements(
    statement: ForeachStatement,
    iteration: Extract<ForeachKind, { kind: 'enumerator' }>,
    collection: Value,
    frame: Frame
  ): ElementCursor {
    const enumerator = this.collectionEnumerator(statement, iteration, collection, frame);
    if (enumerator === undefined) throw NULL_REFERENCE();
    frame.temporaries.push(enumerator);
    // The enumerator's static type, as GetEnumerator returns it, names the constructions the loop goes through.
    const staticType = frame.resolve(iteration.enumeratorType);
    const moveNext = this.runtime.resolve(iteration.moveNext, enumerator, staticType);
    const getter = iteration.current.getter as MethodSymbol;
    const current = this.runtime.resolve(getter, enumerator, staticType);
    return {
      next: () => {
        if (!(this.invokeResolved(frame, moveNext, enumerator, statement.row) as boolean)) return;
        const value = this.invokeResolved(frame, current, enumerator, statement.row);
        if (statement.isRef) return { value };
        // A `Current` that returns by reference gives the variable, whose value a loop by value takes.
        const element = value instanceof Reference ? value.get() : value;
        return { value: this.boxedAsCalled(getter, current, element) };
      },
      close: () => {
        frame.temporaries.pop();
        // Only an enumerator that implements IDisposable is disposed, through its implementation of the interface.
        if (this.isInstanceOf(enumerator, iteration.disposable)) {
          const dispose = this.runtime.resolve(iteration.dispose, enumerator, iteration.disposable);
          this.invokeResolved(frame, dispose, enumerator, statement.row);
        }
      },
    };
  }

  /** The enumerator that the collection's GetEnumerator, or an extension GetEnumerator taking it, returns. */
  private collectionEnumerator(
    statement: ForeachStatement,
    iteration: Extract<ForeachKind, { kind: 'enumerator' }>,
    collection: Value,
    frame: Frame
  ): Value {
    const { getEnumerator: declared, extensionTypeArgs } = iteration;
    if (extensionTypeArgs) {
      const environment = this.staticEnvironment(declared, extensionTypeArgs, frame);
      return this.invoke(frame, declared, undefined, [collection], statement.row, environment);
    }
    // The collection's static type picks among the constructions of an interface its type implements several times.
    const staticType = frame.resolve(statement.collection.type);
    const getEnumerator =
      declared.owner.kind === 'interface' || declared.isVirtual
        ? this.runtime.resolve(declared, collection, staticType)
        : { ...this.runtime.resolve(declared, collection, staticType), implementation: declared };
    return this.invokeResolved(frame, getEnumerator, collection, statement.row);
  }

  /** Calls what a resolved call runs, without arguments. */
  protected invokeResolved(frame: Frame, resolved: Resolved, receiver: Value, row: number): Value {
    return this.invoke(frame, resolved.implementation, receiver, [], row, resolved.environment);
  }

  private executeSwitch(statement: Extract<BoundStatement, { kind: 'switch' }>, frame: Frame): Completion {
    const value = this.evaluate(statement.value, frame);
    // Choosing the section binds the patterns' variables, so it runs in the switch block's scope.
    return this.inScope(
      frame,
      statement.sections.flatMap((section) => section.locals),
      [],
      () => {
        let section = this.chooseSection(statement.sections, value, frame);
        let start = 0;
        while (section) {
          const completion = this.runStatements(section.statements, frame, start);
          if (completion === BREAK) return;
          if (!(completion instanceof GotoCompletion)) return completion;
          // `goto case` and `goto default` go to a section of this switch; `goto` to a label in another section.
          const { target } = completion;
          section = statement.sections.find(
            (candidate) => candidate === target || labelIndexIn(candidate.statements, target) !== undefined
          );
          if (!section) return completion;
          start = section === target ? 0 : (labelIndexIn(section.statements, target) as number);
        }
        return;
      }
    );
  }

  /** The section of the first label that matches, or else the default section. */
  protected chooseSection(sections: BoundSwitchSection[], value: Value, frame: Frame): BoundSwitchSection | undefined {
    const evaluate = (guard: BoundExpression): Value => this.evaluate(guard, frame);
    // oxlint-disable-next-line require-yield -- A guard of a statement that does not suspend is evaluated at once.
    const choice = this.chooseSectionSteps(sections, value, frame, function* (guard) {
      return evaluate(guard);
    }).next();
    return choice.value as BoundSwitchSection | undefined;
  }

  /** {@link chooseSection} with the `when` clauses evaluated by `guardSteps`, which may suspend at an `await`. */
  protected *chooseSectionSteps(
    sections: BoundSwitchSection[],
    value: Value,
    frame: Frame,
    guardSteps: (guard: BoundExpression) => Steps<Value>
  ): Steps<BoundSwitchSection | undefined> {
    let defaultSection: BoundSwitchSection | undefined;
    for (const section of sections) {
      for (const label of section.labels) {
        if (label === 'default') {
          defaultSection = section;
          continue;
        }
        if (
          this.matches(label.pattern, value, frame) &&
          (!label.guard || ((yield* guardSteps(label.guard)) as boolean))
        )
          return section;
        // A rejected label's pattern variables belong to its section, which is not entered, so the trace drops them.
        for (const local of section.locals) frame.slots[local.slot] = UNASSIGNED;
      }
    }
    return defaultSection;
  }

  private executeThrow(statement: Extract<BoundStatement, { kind: 'throw' }>, frame: Frame): never {
    if (!statement.value) {
      const current = this.currentExceptions.at(-1);
      if (!current) throw NULL_REFERENCE();
      // `throw;` sends the exception on to the handlers outside, which choose its catch clause anew.
      this.catchers.delete(current);
      throw current;
    }
    throw this.throwValue(this.evaluate(statement.value, frame));
  }

  private executeTry(statement: Extract<BoundStatement, { kind: 'try' }>, frame: Frame): Completion {
    let completion: Completion;
    let isExiting = false;
    try {
      const hasCatches = statement.catches.length > 0;
      if (hasCatches) this.handlers.push({ statement, frame, catches: statement.catches });
      let thrown: CsThrow | undefined;
      try {
        completion = this.executeBlock(statement.body, frame);
      } catch (error) {
        thrown = this.asThrow(error);
        if (!thrown) throw error;
        this.rememberCatcher(thrown);
      } finally {
        if (hasCatches) this.handlers.pop();
      }
      if (thrown) {
        const handled = this.handle(statement, thrown, frame);
        if (handled === 'unhandled') throw thrown;
        completion = handled;
      }
    } catch (error) {
      // `Environment.Exit` ends the process without running finally blocks.
      isExiting = endsProcess(error);
      // An exception leaving a catch clause finds its catch clause outside before the finally block runs.
      throw statement.finally ? this.beforeFinally(error) : error;
    } finally {
      if (statement.finally && !isExiting) {
        const finallyCompletion = this.runFinally(statement.finally, frame);
        if (finallyCompletion !== undefined) completion = finallyCompletion;
      }
    }
    return completion;
  }

  protected runFinally(block: BoundBlock, frame: Frame): Completion {
    return this.executeBlock(block, frame);
  }

  /** The try statements whose bodies are running, innermost last, with their catch clauses. */
  protected readonly handlers: Handler[] = [];

  /** How many of the handlers outside a running catch filter an exception the filter throws cannot reach, as .NET discards it at the filter. */
  private filterFloor = 0;

  /**
   * The catch clause that each throw goes to, or undefined when none takes it, found where it is thrown: the throw keeps
   * it while it leaves the inner tries, and a library's throw of the same exception again, a throw of its own, has it
   * found anew, running the filters again as .NET does.
   */
  private readonly catchers = new WeakMap<CsThrow, Catcher | undefined>();

  /**
   * What an error leaving a statement that disposes or runs a finally block throws on: an exception whose catch clause
   * is found first, running the filters on the way, as .NET does before any finally block or disposal runs.
   */
  protected beforeFinally(error: unknown): unknown {
    if (endsProcess(error)) return error;
    const thrown = this.asThrow(error);
    if (!thrown) return error;
    this.rememberCatcher(thrown);
    return thrown;
  }

  /** Finds an exception's catch clause once, running the filters on the way, before any finally block runs. */
  protected rememberCatcher(thrown: CsThrow): void {
    if (!this.catchers.has(thrown)) this.catchers.set(thrown, this.findCatcher(thrown));
  }

  /** The first catch clause from the innermost try out that accepts an exception, its filter evaluated in its frame. */
  private findCatcher(thrown: CsThrow): Catcher | undefined {
    for (const { statement, frame, catches, catchesAll } of this.handlers.slice(this.filterFloor).toReversed()) {
      for (const clause of catches) {
        if (!this.isInstanceOf(thrown.exception, clause.type)) continue;
        const filterSlots = this.acceptingFilterSlots(clause, thrown, frame);
        if (filterSlots) return { statement, clause, filterSlots };
      }
      if (catchesAll) return undefined;
    }
    return undefined;
  }

  /** The slots of a catch clause's filter locals when the clause accepts an exception, or undefined when it does not. */
  private acceptingFilterSlots(clause: BoundCatch, thrown: CsThrow, frame: Frame): Slot[] | undefined {
    const { filter, local } = clause;
    if (!filter) return [];
    // The filter's locals leave scope with it, since a finally that throws can abandon the clause before its body
    // runs; the body gets them back from the slots kept here, cells included, so closures keep sharing them.
    return this.inScope(frame, clause.locals, [], () => {
      if (local) this.storeLocal(frame, local, thrown.exception, true);
      return this.passesFilter(filter, frame) ? clause.locals.map((symbol) => frame.slots[symbol.slot]) : undefined;
    });
  }

  /** Whether a catch filter holds, counting an exception it throws as false, as .NET discards that exception. */
  private passesFilter(filter: BoundExpression, frame: Frame): boolean {
    return this.beyondHandlers(() => {
      try {
        return this.evaluate(filter, frame) as boolean;
      } catch (error) {
        if (error instanceof CsThrow || error instanceof PendingException) return false;
        throw error;
      }
    });
  }

  /**
   * Runs code whose exceptions the running handlers do not catch, finding their catch clauses among its own: a catch
   * filter's, which .NET discards, and an async body's, which go to its task.
   */
  protected beyondHandlers<T>(run: () => T): T {
    const outerFloor = this.filterFloor;
    this.filterFloor = this.handlers.length;
    try {
      return run();
    } finally {
      this.filterFloor = outerFloor;
    }
  }

  /** The catch clause of a try that an exception goes to, taken so that a library that throws it again finds one anew. */
  protected takeCatcher(statement: Extract<BoundStatement, { kind: 'try' }>, thrown: CsThrow): Catcher | undefined {
    const catcher = this.catchers.get(thrown);
    if (catcher?.statement !== statement) return undefined;
    this.catchers.delete(thrown);
    return catcher;
  }

  /** Runs the catch clause of this try that the exception goes to, or tells that it goes elsewhere. */
  private handle(
    statement: Extract<BoundStatement, { kind: 'try' }>,
    thrown: CsThrow,
    frame: Frame
  ): Completion | 'unhandled' {
    const catcher = this.takeCatcher(statement, thrown);
    if (!catcher) return 'unhandled';
    const { clause, filterSlots } = catcher;
    const { local } = clause;
    this.currentExceptions.push(thrown);
    try {
      return this.inScope(frame, clause.locals, [], () => {
        for (const [index, slot] of filterSlots.entries()) frame.slots[clause.locals[index].slot] = slot;
        if (local) this.storeLocal(frame, local, thrown.exception, true);
        return this.executeBlock(clause.body, frame);
      });
    } finally {
      this.currentExceptions.pop();
    }
  }

  /**
   * Runs code in a scope that declares locals: captured ones get fresh cells, and every way out drops them all from the
   * frame, so the trace stops showing a local once control leaves its scope. A closure keeps a captured cell itself.
   */
  protected inScope<T>(
    frame: Frame,
    locals: readonly LocalSymbol[],
    captured: readonly LocalSymbol[],
    run: () => T
  ): T {
    for (const local of captured) frame.slots[local.slot] = new Cell(UNASSIGNED);
    try {
      return run();
    } finally {
      for (const local of locals) frame.slots[local.slot] = UNASSIGNED;
    }
  }

  /** The C# exception that a host error stands for, if the program can catch it. */
  asThrow(error: unknown): CsThrow | undefined {
    if (error instanceof CsThrow) return error;
    if (error instanceof PendingException) {
      const exception = this.runtime.materialize(error);
      (exception.native as ExceptionState).wasThrown = true;
      return new CsThrow(exception);
    }
    return undefined;
  }

  protected throwValue(value: Value): CsThrow {
    if (!(value instanceof CsObject)) throw NULL_REFERENCE();
    if (value.native) (value.native as ExceptionState).wasThrown = true;
    return new CsThrow(value);
  }
}

/** What a loop does after its body completes: go on, or end with the completion it returns. */
export function loopOutcome(completion: Completion): Completion | typeof NEXT {
  if (completion === undefined || completion === CONTINUE) return NEXT;
  return completion === BREAK ? undefined : completion;
}

/** A for loop's initializers record one step, unless they declare without initializing. */
export function headerStep(initializers: BoundStatement[]): BoundStatement['step'] {
  const recordsStep = initializers.some(
    (initializer) => initializer.step !== 'none' || initializer.kind === 'expression'
  );
  return recordsStep ? 'step' : 'none';
}

export function withoutStep(statement: BoundStatement): BoundStatement {
  return statement.step === 'none' ? statement : ({ ...statement, step: 'none' } as BoundStatement);
}

function isStructType(type: Type): boolean {
  return type.kind === 'named' && type.symbol.kind === 'struct' && type.symbol.special === undefined;
}

export interface Handler {
  statement: Extract<BoundStatement, { kind: 'try' }>;
  frame: Frame;
  /** The catch clauses that take an exception thrown while the handler runs: the try's own, or none for its catch bodies. */
  catches: readonly BoundCatch[];
  /**
   * Whether the try takes every exception, after its own clauses, as Roslyn lowers a finally that awaits into a
   * catch-all that rethrows once the finally has run, so that the handlers outside it see the exception only then.
   */
  catchesAll?: true;
}
