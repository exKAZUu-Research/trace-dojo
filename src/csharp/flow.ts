// code-gauge-allow-file fileNcss -- The flow module keeps one stage of the C# interpreter together.
import type {
  BoundArgument,
  BoundBlock,
  BoundDeconstructTarget,
  BoundExpression,
  BoundInitializerEntry,
  BoundLValue,
  BoundPattern,
  BoundStatement,
} from './bound';
import { type FieldSymbol, isRefLikeType, LocalSymbol, type MethodSymbol, type Type } from './types';

/** The locals definitely assigned at a point, or every local when the point is unreachable. */
type State = Set<LocalSymbol> | 'unreachable';

interface ConditionalState {
  whenTrue: State;
  whenFalse: State;
}

export interface FlowDiagnostics {
  unassigned(local: LocalSymbol, row: number): void;
  unassignedField(field: FieldSymbol, row: number): void;
  notAllPathsReturn(row: number): void;
  lambdaNotAllPathsReturn(delegateType: Type, row: number): void;
  fallsThrough(label: string, isLast: boolean, row: number): void;
  outNotAssigned(local: LocalSymbol, row: number): void;
  /** A use of a ref local or a ref struct local that an `await` or a `yield return` would have to keep. */
  heldAcrossSuspension(local: LocalSymbol, row: number): void;
}

const SILENT: FlowDiagnostics = {
  unassigned: () => {},
  unassignedField: () => {},
  notAllPathsReturn: () => {},
  lambdaNotAllPathsReturn: () => {},
  fallsThrough: () => {},
  outNotAssigned: () => {},
  heldAcrossSuspension: () => {},
};

function union(a: State, b: State): State {
  if (a === 'unreachable' || b === 'unreachable') return 'unreachable';
  return new Set([...a, ...b]);
}

function intersect(a: State, b: State): State {
  if (a === 'unreachable') return copy(b);
  if (b === 'unreachable') return copy(a);
  return new Set([...a].filter((local) => b.has(local)));
}

/** The state that every one of several paths into a point guarantees. */
function intersectAll(first: State, others: State[]): State {
  let result = first;
  for (const other of others) result = intersect(result, other);
  return result;
}

function copy(state: State): State {
  return state === 'unreachable' ? state : new Set(state);
}

function isAssigned(state: State, local: LocalSymbol): boolean {
  return state === 'unreachable' || state.has(local);
}

function isStructLocal(local: LocalSymbol): boolean {
  return local.type.kind === 'named' && local.type.symbol.isValueType && local.type.symbol.special === undefined;
}

function instanceFieldsOf(local: LocalSymbol): FieldSymbol[] {
  return local.type.kind === 'named'
    ? local.type.symbol.fields.filter((field) => !field.isStatic && !field.isConst)
    : [];
}

function assign(state: State, local: LocalSymbol): State {
  if (state === 'unreachable') return state;
  return new Set([...state, local]);
}

type SwitchSection = Extract<BoundStatement, { kind: 'switch' }>['sections'][number];
type LoopStatement = Extract<BoundStatement, { kind: 'while' | 'do' | 'for' | 'foreach' }>;
type AccessExpression = Extract<
  BoundExpression,
  { kind: 'field' | 'element' | 'call' | 'property' | 'invokeDelegate' | 'conditionalAccess' }
>;
type CreationExpression = Extract<BoundExpression, { kind: 'new' | 'newArray' | 'newDelegate' | 'lambda' | 'with' }>;
type OperatorExpression = Extract<
  BoundExpression,
  { kind: 'unary' | 'convert' | 'as' | 'throw' | 'binary' | 'logical' | 'is' | 'coalesce' | 'conditional' | 'switch' }
>;
type AssignmentExpression = Extract<
  BoundExpression,
  { kind: 'assign' | 'compoundAssign' | 'increment' | 'deconstructAssign' | 'eventAccessor' }
>;

/** A jump out of statements, with the state it carries to where it goes. */
interface Jumps {
  breaks: State[];
  continues: State[];
  returns: State[];
}

/**
 * Checks a function's body as C#'s definite assignment and reachability rules do (§9.4, §13.2): reading a local before
 * every path assigns it, a non-void method whose end is reachable, and a switch section whose end is reachable.
 */
export class FlowAnalyzer {
  private jumps: Jumps = { breaks: [], continues: [], returns: [] };
  /** The locals already reported, which Roslyn reports once and then treats as assigned. */
  private readonly reported = new Set<LocalSymbol>();
  private outParameters: LocalSymbol[] = [];
  /** The locals of the function being analyzed, which a call that never returns leaves assigned. */
  private functionLocals: LocalSymbol[] = [];
  /**
   * The ref locals and ref struct locals that an `await` or a `yield return` took out of the assigned state, since a
   * suspended function cannot keep them; a use of one before it is assigned again is an error of its own.
   */
  private readonly suspended = new Set<LocalSymbol>();

  /** Each local that a suspension took away, in order, from which a try statement tells what its body suspended. */
  private readonly suspensions: LocalSymbol[] = [];
  /** The rows of the uses across a suspension already reported for each local, which a loop's second pass meets again. */
  private readonly heldRows = new Map<LocalSymbol, Set<number>>();
  /** The states that the `goto`s analyzed so far carry to each label or switch section. */
  private readonly gotoStates = new Map<object, State[]>();
  /** The state each label was entered with, which a later `goto` back to it may lack a suspended local of. */
  private readonly labelEntries = new Map<object, State>();
  /** The states each label or switch section has been analyzed again from. */
  private readonly carriedAt = new Map<object, Set<string>>();

  constructor(private diagnostics: FlowDiagnostics) {}

  /**
   * Analyzes a method body that starts with its parameters, except `out` ones, assigned, and tells which locals are
   * definitely assigned at every way it returns, or 'never' when it cannot return.
   */
  analyzeFunction(
    method: MethodSymbol,
    body: BoundBlock,
    initiallyAssigned: Iterable<LocalSymbol>,
    returnsValue: boolean,
    endRow: number
  ): ((local: LocalSymbol) => boolean) | 'never' {
    this.outParameters = method.locals.filter((local) => local.isParameter && local.refKind === 'out');
    this.functionLocals = method.locals;
    const assigned: State = new Set([...initiallyAssigned].filter((local) => local.refKind !== 'out'));
    // An iterator's body runs from its first MoveNext, after a suspension its ref struct parameters lie beyond.
    const start = method.iterator ? this.suspend(assigned) : assigned;
    const saved = this.jumps;
    this.jumps = { breaks: [], continues: [], returns: [] };
    const end = this.statement(body, start);
    if (end !== 'unreachable') {
      if (returnsValue) this.diagnostics.notAllPathsReturn(method.row);
      else this.checkOutParameters(end, endRow);
    }
    const exit = intersectAll(end, this.jumps.returns);
    this.jumps = saved;
    return exit === 'unreachable' ? 'never' : (local) => isAssigned(exit, local);
  }

  private checkOutParameters(state: State, row: number): void {
    for (const parameter of this.outParameters) {
      if (!isAssigned(state, parameter)) this.diagnostics.outNotAssigned(parameter, row);
    }
  }

  // code-gauge-allow functionNcss -- One case per kind of statement.
  /** The state after a statement, given the state before it. */
  statement(statement: BoundStatement, state: State): State {
    switch (statement.kind) {
      case 'block': {
        return this.statements(statement.statements, state);
      }
      case 'empty': {
        return state;
      }
      case 'expression': {
        return this.expression(statement.expression, state);
      }
      case 'localDeclaration': {
        if (statement.refTarget)
          return assign(this.reference(statement.refTarget, state, statement.row), statement.local);
        if (!statement.value) return state;
        return assign(this.expression(statement.value, state), statement.local);
      }
      case 'if': {
        return this.ifStatement(statement, state);
      }
      case 'while':
      case 'do':
      case 'for':
      case 'foreach': {
        return this.loopStatement(statement, state);
      }
      case 'switch': {
        return this.switchStatement(statement, state);
      }
      case 'break': {
        this.jumps.breaks.push(state);
        return 'unreachable';
      }
      case 'continue': {
        this.jumps.continues.push(state);
        return 'unreachable';
      }
      case 'return': {
        const after = statement.refTarget
          ? this.reference(statement.refTarget, state, statement.row)
          : statement.value
            ? this.expression(statement.value, state)
            : state;
        this.checkOutParameters(after, statement.row);
        this.jumps.returns.push(after);
        return 'unreachable';
      }
      case 'throw': {
        if (statement.value) this.expression(statement.value, state);
        return 'unreachable';
      }
      case 'try': {
        return this.tryStatement(statement, state);
      }
      case 'labeled': {
        // A label is reached by falling into it and by the `goto`s before it; one after it carries its state at least.
        const entry = intersectAll(state, this.gotoStates.get(statement.label) ?? []);
        this.labelEntries.set(statement.label, entry);
        return this.statement(statement.statement, entry);
      }
      case 'goto': {
        if (!statement.target) return state;
        const states = this.gotoStates.get(statement.target) ?? [];
        states.push(state);
        this.gotoStates.set(statement.target, states);
        return 'unreachable';
      }
      case 'lock': {
        return this.statement(statement.body, this.expression(statement.value, state));
      }
      case 'using': {
        return this.usingStatement(statement, state);
      }
      case 'yieldReturn': {
        return this.suspend(this.expression(statement.value, state));
      }
      case 'yieldBreak': {
        this.jumps.returns.push(state);
        return 'unreachable';
      }
    }
  }

  /** A `using` statement's body, after which `await using` awaits the disposal, a suspension the code after lies beyond. */
  private usingStatement(statement: Extract<BoundStatement, { kind: 'using' }>, state: State): State {
    const after = this.statement(statement.body, state);
    return statement.isAwait && after !== 'unreachable' ? this.suspend(after) : after;
  }

  /**
   * Analyzes statements; a `goto` back to a label among them that leaves a suspended local unassigned makes the
   * statements from the label analyzed again without it, reporting only uses across the suspension, as a loop does.
   */
  private statements(statements: BoundStatement[], state: State): State {
    let current = state;
    for (const inner of statements) current = this.statement(inner, current);
    // The statements after them also see what a re-analysis left, as the end of the code from a label to theirs.
    const ends: State[] = [];
    this.untilSettled(this.labelTargets(statements, ends), (reanalyze) => reanalyze());
    return intersectAll(current, ends);
  }

  /**
   * The re-analyses of the labels among statements, each of a chain `L: M:` included, from its label to the
   * statements' end, whose states there go to ends.
   */
  private labelTargets(statements: BoundStatement[], ends: State[] = []): (() => boolean)[] {
    return statements.flatMap((inner, index) =>
      labeledChain(inner).map(
        (labeled) => () =>
          this.reanalyzeBackEdge(labeled.label, this.labelEntries.get(labeled.label), (again) => {
            again = this.statement(labeled, again);
            for (const later of statements.slice(index + 1)) again = this.statement(later, again);
            ends.push(again);
          })
      )
    );
  }

  /**
   * Re-analyzes back edges until none carries a suspended local to a target anew: a pass at one target may add a
   * `goto` state to another, as along a chain of backward `goto`s.
   */
  private untilSettled<T>(targets: T[], reanalyze: (target: T) => boolean): void {
    let isChanged = true;
    while (isChanged) {
      isChanged = false;
      for (const target of targets) if (reanalyze(target)) isChanged = true;
    }
  }

  /**
   * Analyzes again, reporting only uses across a suspension, the code at a label or switch section that a `goto`
   * analyzed after it reaches with a suspended local unassigned, or that only such a `goto` reaches at all, from the
   * state that every way into it leaves.
   */
  private reanalyzeBackEdge(target: object, entry: State | undefined, run: (state: State) => void): boolean {
    // The state the target is reached with by falling into it and by every `goto`, those analyzed after it included.
    const reached = intersectAll(entry ?? 'unreachable', this.gotoStates.get(target) ?? []);
    if (reached === 'unreachable') return false;
    const lost =
      entry === undefined || entry === 'unreachable'
        ? [...this.suspended].filter((local) => !reached.has(local))
        : [...entry].filter((local) => this.suspended.has(local) && !reached.has(local));
    const wasUnreachable = entry === undefined || entry === 'unreachable';
    if (lost.length === 0 && !wasUnreachable) return false;
    // Each state is analyzed once at a target, which ends the passes of untilSettled.
    const done = this.carriedAt.get(target) ?? new Set<string>();
    this.carriedAt.set(target, done);
    const key = [...reached]
      .map((local) => `${local.name}@${local.row}:${local.column}`)
      .toSorted()
      .join(',');
    if (done.has(key)) return false;
    done.add(key);
    this.silently(() => run(reached));
    return true;
  }

  private ifStatement(statement: Extract<BoundStatement, { kind: 'if' }>, state: State): State {
    const condition = this.condition(statement.condition, state);
    const constant = constantBool(statement.condition);
    const thenEnd = this.statement(statement.consequence, constant === false ? 'unreachable' : condition.whenTrue);
    const elseStart = constant === true ? 'unreachable' : condition.whenFalse;
    const elseEnd = statement.alternative ? this.statement(statement.alternative, elseStart) : elseStart;
    return intersect(thenEnd, elseEnd);
  }

  private loopStatement(statement: LoopStatement, state: State): State {
    switch (statement.kind) {
      case 'while': {
        return this.loop(state, (start) => {
          const condition = this.condition(statement.condition, start);
          const constant = constantBool(statement.condition);
          const bodyEnd = this.statement(statement.body, constant === false ? 'unreachable' : condition.whenTrue);
          return {
            exit: constant === true ? 'unreachable' : condition.whenFalse,
            next: intersectAll(bodyEnd, this.jumps.continues),
          };
        });
      }
      case 'do': {
        return this.doStatement(statement, state);
      }
      case 'for': {
        return this.forStatement(statement, state);
      }
      case 'foreach': {
        const afterCollection = this.expression(statement.collection, state);
        return this.loop(afterCollection, (start) => {
          let bodyStart = assign(start, statement.variable);
          if (statement.deconstruction) bodyStart = this.expression(statement.deconstruction, bodyStart);
          const bodyEnd = this.statement(statement.body, bodyStart);
          return { exit: start, next: intersectAll(bodyEnd, this.jumps.continues) };
        });
      }
    }
  }

  private doStatement(statement: Extract<BoundStatement, { kind: 'do' }>, state: State): State {
    return this.loop(state, (start) => {
      const bodyEnd = this.statement(statement.body, start);
      const continueState = intersectAll(bodyEnd, this.jumps.continues);
      this.jumps.continues = [];
      const condition = this.condition(statement.condition, continueState);
      const constant = constantBool(statement.condition);
      return {
        exit: constant === true ? 'unreachable' : condition.whenFalse,
        next: constant === false ? 'unreachable' : condition.whenTrue,
      };
    });
  }

  private forStatement(statement: Extract<BoundStatement, { kind: 'for' }>, state: State): State {
    return this.loop(this.statements(statement.initializers, state), (start) => {
      const condition = statement.condition
        ? this.condition(statement.condition, start)
        : { whenTrue: start, whenFalse: 'unreachable' as State };
      const constant = statement.condition ? constantBool(statement.condition) : true;
      const bodyEnd = this.statement(statement.body, constant === false ? 'unreachable' : condition.whenTrue);
      const continueState = intersectAll(bodyEnd, this.jumps.continues);
      this.jumps.continues = [];
      let afterUpdates = continueState;
      for (const update of statement.updates) afterUpdates = this.expression(update, afterUpdates);
      return {
        exit: constant === true ? 'unreachable' : condition.whenFalse,
        next: afterUpdates,
      };
    });
  }

  /**
   * Analyzes a loop, whose exits are its condition's false state and its breaks. A local that a suspension in the body
   * leaves unassigned on the way back to the loop's start is unassigned there too, which a second pass over the body
   * reports only as uses across the suspension.
   */
  private loop(state: State, body: (start: State) => { exit: State; next: State }): State {
    const first = this.loopPass(state, body);
    if (state === 'unreachable') return first.exit;
    const carried = new Set([...state].filter((local) => this.suspended.has(local) && !isAssigned(first.next, local)));
    if (carried.size === 0) return first.exit;
    return this.silently(() => this.loopPass(new Set([...state].filter((local) => !carried.has(local))), body).exit);
  }

  /** Runs a second pass of analysis that reports only uses across a suspension, which the first pass did not see. */
  private silently<T>(run: () => T): T {
    const diagnostics = this.diagnostics;
    this.diagnostics = {
      ...SILENT,
      heldAcrossSuspension: (local, row) => diagnostics.heldAcrossSuspension(local, row),
    };
    try {
      return run();
    } finally {
      this.diagnostics = diagnostics;
    }
  }

  private loopPass(state: State, body: (start: State) => { exit: State; next: State }): { exit: State; next: State } {
    const saved = this.jumps;
    this.jumps = { breaks: [], continues: [], returns: saved.returns };
    const { exit, next } = body(state);
    const breaks = this.jumps.breaks;
    this.jumps = saved;
    return { exit: intersectAll(exit, breaks), next };
  }

  private switchStatement(statement: Extract<BoundStatement, { kind: 'switch' }>, state: State): State {
    const afterValue = this.expression(statement.value, state);
    const saved = this.jumps;
    this.jumps = {
      breaks: [],
      continues: saved.continues,
      returns: saved.returns,
    };
    let hasDefault = false;
    const entries: State[] = [];
    for (const [index, section] of statement.sections.entries()) {
      const matched = this.sectionEntry(section, afterValue);
      const { coversAll } = matched;
      const entry = intersectAll(matched.entry, this.gotoStates.get(section) ?? []);
      entries.push(entry);
      if (coversAll) hasDefault = true;
      if (this.statements(section.statements, entry) !== 'unreachable') {
        const label = section.labels.at(-1);
        const labelText = label === 'default' || label === undefined ? 'default:' : `case ${caseText(label.pattern)}:`;
        this.diagnostics.fallsThrough(labelText, index === statement.sections.length - 1, section.row);
      }
    }
    // A `goto case` back to an earlier section, or a `goto` back to a label in one, carries a suspension back as a
    // loop's back edge does; the labels settle with the sections, as a later section's `goto` reaches them.
    const sectionTargets = statement.sections.map(
      (section, index) => () =>
        this.reanalyzeBackEdge(section, entries[index], (again) => this.statements(section.statements, again))
    );
    const labelTargets = statement.sections.flatMap((section) => this.labelTargets(section.statements));
    this.untilSettled([...sectionTargets, ...labelTargets], (reanalyze) => reanalyze());
    const breaks = this.jumps.breaks;
    this.jumps = saved;
    const exit: State = hasDefault || statement.isComplete ? 'unreachable' : afterValue;
    return intersectAll(exit, breaks);
  }

  /** The state on entry to a switch section, and whether one of its labels matches every value. */
  private sectionEntry(section: SwitchSection, afterValue: State): { entry: State; coversAll: boolean } {
    let entry: State = 'unreachable';
    let coversAll = false;
    for (const label of section.labels) {
      if (label === 'default') {
        coversAll = true;
        entry = intersect(entry, afterValue);
        continue;
      }
      const matched = this.pattern(label.pattern, afterValue, true);
      entry = intersect(entry, label.guard ? this.condition(label.guard, matched).whenTrue : matched);
      if (!label.guard && isIrrefutable(label.pattern)) coversAll = true;
    }
    return { entry, coversAll };
  }

  /**
   * A try statement. A catch clause or the finally block may be entered from any point of what runs before it, so it
   * starts without the locals a suspension there took away; the state after the statement is the finally block's
   * effect on where the body or a catch clause ends.
   */
  private tryStatement(statement: Extract<BoundStatement, { kind: 'try' }>, state: State): State {
    const start = this.suspensions.length;
    const jumpsBefore = this.jumpCounts();
    const tryEnd = this.statement(statement.body, state);
    const handlerEntry = (): State => withoutLocals(state, this.suspensions.slice(start));
    let end = tryEnd;
    const catchEntry = handlerEntry();
    for (const clause of statement.catches) {
      let entry: State = clause.local ? assign(catchEntry, clause.local) : catchEntry;
      if (clause.filter) entry = this.condition(clause.filter, entry).whenTrue;
      end = intersect(end, this.statement(clause.body, entry));
    }
    if (!statement.finally) return end;
    const finallyBlock = statement.finally;
    if (this.statement(finallyBlock, handlerEntry()) === 'unreachable') return 'unreachable';
    // A break, continue, or goto that leaves the try runs the finally block on its way out.
    const afterFinally = (left: State): State =>
      left === 'unreachable' ? left : this.silently(() => this.statement(finallyBlock, left));
    // Jumps to targets in the try statement itself, its finally block's own among them, do not leave it.
    this.applyToLeavingJumps(jumpsBefore, labelsWithin(statement), afterFinally);
    if (end === 'unreachable') return 'unreachable';
    return afterFinally(end);
  }

  /** How many states each kind of jump has recorded, from which a try statement tells the jumps that left it. */
  private jumpCounts(): { breaks: number; continues: number; gotos: Map<object, number> } {
    return {
      breaks: this.jumps.breaks.length,
      continues: this.jumps.continues.length,
      gotos: new Map([...this.gotoStates].map(([target, states]) => [target, states.length])),
    };
  }

  /** Maps the jump states recorded since the counts, except those of a `goto` to a target inside the statement. */
  private applyToLeavingJumps(
    before: ReturnType<FlowAnalyzer['jumpCounts']>,
    inside: Set<object>,
    apply: (state: State) => State
  ): void {
    // Only the states recorded before: applying the finally block may record more, which already passed through it.
    const mapFrom = (states: State[], from: number): void => {
      const end = states.length;
      for (let index = from; index < end; index++) states[index] = apply(states[index]);
    };
    mapFrom(this.jumps.breaks, before.breaks);
    mapFrom(this.jumps.continues, before.continues);
    for (const [target, states] of this.gotoStates)
      if (!inside.has(target)) mapFrom(states, before.gotos.get(target) ?? 0);
  }

  /** The states when a boolean expression is true and when it is false. */
  condition(expression: BoundExpression, state: State): ConditionalState {
    switch (expression.kind) {
      case 'logical': {
        const left = this.condition(expression.left, state);
        if (expression.operator === '&&') {
          const right = this.condition(expression.right, left.whenTrue);
          return {
            whenTrue: right.whenTrue,
            whenFalse: intersect(left.whenFalse, right.whenFalse),
          };
        }
        const right = this.condition(expression.right, left.whenFalse);
        return {
          whenTrue: intersect(left.whenTrue, right.whenTrue),
          whenFalse: right.whenFalse,
        };
      }
      case 'unary': {
        if (expression.operator === '!' && !expression.isLifted) {
          const inner = this.condition(expression.operand, state);
          return { whenTrue: inner.whenFalse, whenFalse: inner.whenTrue };
        }
        break;
      }
      case 'is': {
        const after = this.expression(expression.operand, state);
        const whenTrue = this.pattern(expression.pattern, after, true);
        const whenFalse = this.pattern(expression.pattern, after, false);
        return { whenTrue, whenFalse };
      }
      case 'constant': {
        if (expression.value === true) return { whenTrue: state, whenFalse: 'unreachable' };
        if (expression.value === false) return { whenTrue: 'unreachable', whenFalse: state };
        break;
      }
      default: {
        break;
      }
    }
    const after = this.expression(expression, state);
    return { whenTrue: after, whenFalse: copy(after) };
  }

  /** The state after matching a pattern: when it matched, its variables are assigned. */
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  private pattern(pattern: BoundPattern, state: State, matched: boolean): State {
    switch (pattern.kind) {
      case 'type':
      case 'any': {
        return matched && pattern.local ? assign(state, pattern.local) : state;
      }
      case 'not': {
        return this.pattern(pattern.pattern, state, !matched);
      }
      case 'and': {
        if (matched) return this.pattern(pattern.right, this.pattern(pattern.left, state, true), true);
        return state;
      }
      case 'or': {
        return state;
      }
      case 'list': {
        if (!matched) return state;
        let current = pattern.local ? assign(state, pattern.local) : state;
        for (const sub of [...pattern.before, ...pattern.after]) current = this.pattern(sub, current, true);
        return pattern.slice ? this.pattern(pattern.slice.pattern, current, true) : current;
      }
      case 'recursive': {
        if (!matched) return state;
        let current = pattern.local ? assign(state, pattern.local) : state;
        for (const sub of pattern.positional) current = this.pattern(sub, current, true);
        for (const sub of pattern.properties) current = this.pattern(sub.pattern, current, true);
        return current;
      }
      case 'relational':
      case 'constant': {
        return pattern.kind === 'constant' ? this.expression(pattern.value, state) : state;
      }
    }
  }

  // code-gauge-allow functionNcss -- One case per group of expression kinds, in evaluation order.
  /** The state after evaluating an expression, reporting reads of locals not definitely assigned. */
  expression(expression: BoundExpression, state: State): State {
    switch (expression.kind) {
      case 'local': {
        this.read(expression.local, state, expression.row);
        return state;
      }
      case 'field':
      case 'element':
      case 'call':
      case 'property':
      case 'invokeDelegate':
      case 'conditionalAccess': {
        return this.accessExpression(expression, state);
      }
      case 'new':
      case 'newArray':
      case 'newDelegate':
      case 'lambda':
      case 'with': {
        return this.creationExpression(expression, state);
      }
      case 'unary':
      case 'convert':
      case 'as':
      case 'throw':
      case 'binary':
      case 'logical':
      case 'is':
      case 'coalesce':
      case 'conditional':
      case 'switch': {
        return this.operatorExpression(expression, state);
      }
      case 'await': {
        return this.suspend(this.expression(expression.operand, state));
      }
      case 'implicitIndex': {
        return this.expression(expression.access, this.expressions(expression.setup, state));
      }
      case 'userLogical': {
        // The right operand runs only when the test fails, so it assigns nothing definitely.
        const left = this.expression(expression.left, state);
        this.expression(expression.combine, left);
        return left;
      }
      case 'assign':
      case 'compoundAssign':
      case 'increment':
      case 'deconstructAssign':
      case 'eventAccessor': {
        return this.assignmentExpression(expression, state);
      }
      case 'concat':
      case 'tuple': {
        return this.expressions(expression.kind === 'concat' ? expression.parts : expression.elements, state);
      }
      case 'interpolated': {
        let current = state;
        for (const part of expression.parts)
          if (typeof part !== 'string') current = this.expression(part.value, current);
        return current;
      }
      case 'sequence': {
        let current = state;
        for (const local of expression.locals) current = assign(current, local);
        return this.expression(expression.value, this.expressions(expression.sideEffects, current));
      }
      default: {
        return this.lessCommonExpression(expression, state);
      }
    }
  }

  /** The expressions of `dynamic`, ref reassignment, and pointers, and the ones that read nothing. */
  private lessCommonExpression(expression: BoundExpression, state: State): State {
    switch (expression.kind) {
      case 'late': {
        return this.arguments(expression.operands, state);
      }
      case 'refAssign': {
        return assign(this.reference(expression.target, state, expression.row), expression.local);
      }
      case 'makeRef': {
        return this.reference(expression.target, state, expression.row);
      }
      case 'refFieldAssign': {
        const before = this.targetPrefix(expression.field, state);
        return this.assignTarget(expression.field, this.reference(expression.target, before, expression.row));
      }
      case 'refType':
      case 'refValue': {
        return this.expression(expression.operand, state);
      }
      case 'addressOf': {
        // `&x` needs no value in x, and x is definitely assigned after it (C# spec §24.6.5).
        return this.assignTarget(expression.target, this.targetPrefix(expression.target, state));
      }
      case 'deref': {
        return this.expression(expression.pointer, state);
      }
      case 'pointerArith': {
        return this.expression(expression.offset, this.expression(expression.pointer, state));
      }
      case 'pointerDiff':
      case 'pointerCompare': {
        return this.expression(expression.right, this.expression(expression.left, state));
      }
      case 'stackalloc': {
        return this.expressions(expression.values ?? [], this.expression(expression.length, state));
      }
      case 'fixedAddress': {
        return this.expression(expression.value, state);
      }
      default: {
        return state;
      }
    }
  }

  private expressions(expressions: BoundExpression[], state: State): State {
    let current = state;
    for (const expression of expressions) current = this.expression(expression, current);
    return current;
  }

  private accessExpression(expression: AccessExpression, state: State): State {
    switch (expression.kind) {
      case 'field': {
        return this.readField(expression, state);
      }
      case 'element': {
        return this.expressions(expression.indices, this.expression(expression.array, state));
      }
      case 'call':
      case 'property': {
        const current = expression.receiver ? this.receiver(expression.receiver, state) : state;
        const after = this.arguments(expression.args, current);
        // A call of a local function assigns the captured locals its summary says it definitely assigns, as
        // `void Init() => y = 0;` does. Only a recursive callee's first pass has no summary yet, which counts as
        // assigning all, the optimistic start that later passes narrow.
        if (expression.kind !== 'call' || expression.method.kind !== 'localFunction') return after;
        return this.localFunctionCall(expression.method, expression.row, after);
      }
      case 'invokeDelegate': {
        return this.arguments(expression.args, this.expression(expression.target, state));
      }
      case 'conditionalAccess': {
        const after = this.expression(expression.receiver, state);
        const accessed = this.expression(expression.access, assign(after, expression.temporary));
        return intersect(after, accessed);
      }
    }
  }

  private localFunctionCall(callee: MethodSymbol, row: number, after: State): State {
    // The captured locals the callee reads before assigning must be assigned at the call, where Roslyn reports them.
    for (const local of callee.readsBeforeAssigned) this.read(local, after, row);
    const assignedAtExit = callee.assignedAtExit;
    // What follows a call that never returns reads every local as assigned, while reachability (CS0161) does
    // not know the call never returns, as in Roslyn, so the state stays reachable.
    if (assignedAtExit === 'never') return union(after, new Set(this.functionLocals));
    let assigned = after;
    for (const local of callee.captures)
      if (!assignedAtExit || assignedAtExit(local)) assigned = assign(assigned, local);
    return assigned;
  }

  private creationExpression(expression: CreationExpression, state: State): State {
    switch (expression.kind) {
      case 'new': {
        const current = this.arguments(expression.args, state);
        return expression.initializer ? this.initializer(expression.initializer, current) : current;
      }
      case 'newArray': {
        return this.expressions(expression.elements ?? [], this.expressions(expression.sizes, state));
      }
      case 'newDelegate': {
        const after = expression.receiver ? this.expression(expression.receiver, state) : state;
        // A delegate of a local function may run its body later, so what the body reads must be assigned here, as
        // Roslyn reports it.
        if (expression.method.kind === 'localFunction')
          for (const local of expression.method.readsBeforeAssigned) this.read(local, after, expression.row);
        return after;
      }
      case 'lambda': {
        this.lambda(expression.lambda.method, expression.type, state);
        return state;
      }
      case 'with': {
        let current = this.expression(expression.value, state);
        for (const assignment of expression.assignments)
          if (assignment.value) current = this.expression(assignment.value, current);
        return current;
      }
    }
  }

  private operatorExpression(expression: OperatorExpression, state: State): State {
    switch (expression.kind) {
      case 'unary':
      case 'convert':
      case 'as': {
        return this.expression(expression.operand, state);
      }
      case 'throw': {
        this.expression(expression.value, state);
        return 'unreachable';
      }
      case 'binary': {
        return this.expression(expression.right, this.expression(expression.left, state));
      }
      case 'logical':
      case 'is': {
        const condition = this.condition(expression, state);
        return intersect(condition.whenTrue, condition.whenFalse);
      }
      case 'coalesce': {
        const left = this.expression(expression.left, state);
        const right = this.expression(expression.right, left);
        return intersect(left, right);
      }
      case 'conditional': {
        const condition = this.condition(expression.condition, state);
        const whenTrue = this.expression(expression.whenTrue, condition.whenTrue);
        const whenFalse = this.expression(expression.whenFalse, condition.whenFalse);
        return intersect(whenTrue, whenFalse);
      }
      case 'switch': {
        return this.switchExpression(expression, state);
      }
    }
  }

  private switchExpression(expression: Extract<BoundExpression, { kind: 'switch' }>, state: State): State {
    const afterValue = this.expression(expression.value, state);
    let end: State = 'unreachable';
    for (const arm of expression.arms) {
      let armState = this.pattern(arm.pattern, afterValue, true);
      if (arm.guard) armState = this.condition(arm.guard, armState).whenTrue;
      end = intersect(end, this.expression(arm.value, armState));
    }
    return end === 'unreachable' ? afterValue : end;
  }

  private assignmentExpression(expression: AssignmentExpression, state: State): State {
    switch (expression.kind) {
      case 'assign': {
        return this.assignTarget(
          expression.target,
          this.expression(expression.value, this.targetPrefix(expression.target, state))
        );
      }
      case 'compoundAssign':
      case 'increment': {
        const before = this.targetPrefix(expression.target, state);
        if (expression.target.kind === 'local') this.read(expression.target.local, before, expression.row);
        const after = this.expression(expression.operation, before);
        // The write comes after the operation, which an `await` in it may suspend, through a reference that then ends.
        const root = rootLocal(expression.target);
        if (root && (root.isRefLocal || isRefLikeType(root.type))) this.read(root, after, expression.row);
        return after;
      }
      case 'deconstructAssign': {
        return this.deconstructTargets(expression.targets, this.expression(expression.value, state));
      }
      case 'eventAccessor': {
        return this.expression(expression.value, this.targetPrefix(expression.target, state));
      }
    }
  }

  /** Reads the receiver of a member, where a struct local's member may be read once the local is assigned. */
  private receiver(receiver: BoundExpression, state: State): State {
    return this.expression(receiver, state);
  }

  /** Reads a field of a struct local, which its own assignment makes readable before the whole local is assigned. */
  private readField(expression: Extract<BoundExpression, { kind: 'field' }>, state: State): State {
    const { receiver } = expression;
    if (receiver.kind !== 'local' || !isStructLocal(receiver.local)) return this.receiver(receiver, state);
    const local = receiver.local;
    if (this.usesSuspended(local, state, expression.row)) return state;
    const variable = this.fieldOf(local, expression.field);
    if (local.isHidden || isAssigned(state, local) || isAssigned(state, variable) || this.reported.has(variable))
      return state;
    this.reported.add(variable);
    this.diagnostics.unassignedField(expression.field, expression.row);
    return state;
  }

  /**
   * A struct local's field as a variable of its own (C# spec §9.4.1): assigning every instance field assigns the
   * local, as `Point p; p.X = 1; p.Y = 2;` does.
   */
  private fieldOf(local: LocalSymbol, field: FieldSymbol): LocalSymbol {
    let fields = this.structFields.get(local);
    if (!fields) {
      fields = new Map();
      this.structFields.set(local, fields);
    }
    let variable = fields.get(field);
    if (!variable) {
      variable = new LocalSymbol(`${local.name}.${field.name}`, field.type, local.row, local.column);
      fields.set(field, variable);
    }
    return variable;
  }

  private readonly structFields = new Map<LocalSymbol, Map<FieldSymbol, LocalSymbol>>();

  /** Whether every instance field of a struct local is assigned, which assigns the local. */
  private fieldsAssigned(local: LocalSymbol, state: State): boolean {
    const fields = instanceFieldsOf(local);
    return fields.length > 0 && fields.every((field) => isAssigned(state, this.fieldOf(local, field)));
  }

  /** The state after a suspension, which leaves no ref local or ref struct local assigned. */
  private suspend(state: State): State {
    if (state === 'unreachable') return state;
    const kept = new Set<LocalSymbol>();
    for (const local of state) {
      // A ref struct parameter, which an iterator may take (C# 13), is held across the suspension as a local is.
      if (isRefLikeType(local.type) || (local.isRefLocal && !local.isParameter)) {
        this.suspended.add(local);
        this.suspensions.push(local);
      } else kept.add(local);
    }
    return kept;
  }

  /**
   * Reports a field read, a reference to a field, or a deconstruction into a field, of a struct local that a suspension
   * took away as a use of the local across it, and tells whether it did.
   */
  private usesSuspended(local: LocalSymbol, state: State, row: number): boolean {
    if (!this.suspended.has(local) || isAssigned(state, local)) return false;
    this.read(local, state, row);
    return true;
  }

  private read(local: LocalSymbol, state: State, row: number): void {
    if (local.isHidden || isAssigned(state, local)) return;
    if (this.suspended.has(local)) {
      const rows = this.heldRows.get(local) ?? new Set();
      this.heldRows.set(local, rows);
      if (!rows.has(row)) this.diagnostics.heldAcrossSuspension(local, row);
      rows.add(row);
      return;
    }
    if (this.reported.has(local)) return;
    if (isStructLocal(local) && this.fieldsAssigned(local, state)) return;
    this.reported.add(local);
    this.diagnostics.unassigned(local, row);
  }

  /** Evaluates the parts of an assignment's target that come before its value: a receiver and indices. */
  private targetPrefix(target: BoundLValue, state: State): State {
    switch (target.kind) {
      case 'field': {
        // Assigning a field of a struct local assigns the struct, as far as this analysis tracks it.
        if (
          target.receiver.kind === 'local' &&
          target.receiver.type.kind === 'named' &&
          target.receiver.type.symbol.isValueType
        )
          return state;
        return this.expression(target.receiver, state);
      }
      case 'element': {
        let current = this.expression(target.array, state);
        for (const index of target.indices) current = this.expression(index, current);
        return current;
      }
      case 'property': {
        const current = target.receiver ? this.expression(target.receiver, state) : state;
        return this.arguments(target.args, current);
      }
      case 'call':
      case 'invokeDelegate': {
        return this.expression(target, state);
      }
      case 'deref': {
        return this.expression(target.pointer, state);
      }
      case 'refValue': {
        return this.expression(target.operand, state);
      }
      case 'refConditional': {
        const condition = this.condition(target.condition, state);
        return intersect(
          this.reference(target.whenTrue, condition.whenTrue, target.row),
          this.reference(target.whenFalse, condition.whenFalse, target.row)
        );
      }
      default: {
        return state;
      }
    }
  }

  /** The state after taking a reference to a variable, which must be definitely assigned, as a `ref` argument is. */
  private reference(target: BoundLValue, state: State, row: number): State {
    const current = this.targetPrefix(target, state);
    if (target.kind === 'local') this.read(target.local, current, row);
    else this.referencesSuspendedField(target, current, row);
    return current;
  }

  /** Reports a reference to a field of a struct local that a suspension took away as a use of the local across it. */
  private referencesSuspendedField(target: BoundLValue, state: State, row: number): void {
    if (target.kind === 'field' && target.receiver.kind === 'local' && isStructLocal(target.receiver.local))
      this.usesSuspended(target.receiver.local, state, row);
  }

  /**
   * The state after assigning a target. A store to a field of a struct local a suspension took away is no use of it,
   * except as a deconstruction's target, which Roslyn reports as one (CS4007).
   */
  private assignTarget(target: BoundLValue, state: State, isDeconstruction = false): State {
    if (target.kind === 'local' && target.local.isRefLocal) {
      // Assigning a ref local writes through the reference, which it uses.
      this.read(target.local, state, target.row);
      return state;
    }
    if (target.kind === 'local') return assign(state, target.local);
    if (target.kind === 'field' && target.receiver.kind === 'local' && isStructLocal(target.receiver.local)) {
      const local = target.receiver.local;
      if (isDeconstruction && this.usesSuspended(local, state, target.row)) return state;
      const assigned = assign(state, this.fieldOf(local, target.field));
      return this.fieldsAssigned(local, assigned) ? assign(assigned, local) : assigned;
    }
    return state;
  }

  private deconstructTargets(targets: BoundDeconstructTarget, state: State): State {
    if (targets.kind === 'single')
      return targets.target ? this.assignTarget(targets.target, this.targetPrefix(targets.target, state), true) : state;
    let current = state;
    for (const element of targets.elements) current = this.deconstructTargets(element, current);
    return current;
  }

  private arguments(args: BoundArgument[], state: State): State {
    let current = state;
    for (const arg of args) {
      if (arg.kind === 'refArgument') {
        const target = arg.target;
        current = this.targetPrefix(target, current);
        continue;
      }
      current = this.expression(arg, current);
    }
    // `out` arguments are assigned once the call returns.
    for (const arg of args) {
      if (arg.kind === 'refArgument') {
        if (!this.isOutArgument(arg)) {
          if (arg.target.kind === 'local') this.read(arg.target.local, current, arg.row);
          else this.referencesSuspendedField(arg.target, current, arg.row);
        }
        current = this.assignTarget(arg.target, current);
      }
    }
    return current;
  }

  /** Whether a by-reference argument is `out`, which needs no value, rather than `ref`, which does. */
  private isOutArgument(arg: Extract<BoundArgument, { kind: 'refArgument' }>): boolean {
    return arg.refKind === 'out';
  }

  private initializer(entries: BoundInitializerEntry[], state: State): State {
    let current = state;
    for (const entry of entries) {
      if (entry.kind === 'collectionAdd') current = this.expression(entry.call, current);
      else if (entry.value) current = this.expression(entry.value, current);
      else if (entry.refTarget) current = this.reference(entry.refTarget, current, entry.target.row);
      else if (entry.nested) current = this.initializer(entry.nested, current);
    }
    return current;
  }

  /** Analyzes a lambda's body, which may read the locals assigned where it is created. */
  private lambda(method: MethodSymbol, delegateType: Type, state: State): void {
    if (!method.body) return;
    // A suspension in the lambda's body suspends its own function, not the enclosing one's try statements.
    const savedSuspensions = this.suspensions.length;
    const savedJumps = this.jumps;
    const savedOut = this.outParameters;
    this.jumps = { breaks: [], continues: [], returns: [] };
    this.outParameters = [];
    const parameters = method.locals.filter((local) => local.isParameter && local.owner === method);
    const start = state === 'unreachable' ? state : new Set([...state, ...parameters]);
    const end = this.statement(method.body, start);
    // An async lambda returns what its task type wraps.
    const returnType = method.async ? method.async.resultType : method.returnType;
    if (end !== 'unreachable' && returnType.kind !== 'void' && returnType.kind !== 'error') {
      this.diagnostics.lambdaNotAllPathsReturn(delegateType, method.row);
    }
    this.jumps = savedJumps;
    this.outParameters = savedOut;
    this.suspensions.length = savedSuspensions;
  }
}

function constantBool(expression: BoundExpression): boolean | undefined {
  return expression.kind === 'constant' && typeof expression.value === 'boolean' ? expression.value : undefined;
}

function isIrrefutable(pattern: BoundPattern): boolean {
  return pattern.kind === 'any';
}

/** The text of a case label in CS0163, as `case 1:` shows its constant. */
function caseText(pattern: BoundPattern): string {
  if (pattern.kind === 'constant' && pattern.value.kind === 'constant') {
    const value = pattern.value.value;
    if (typeof value === 'string') return `"${value}"`;
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (value === undefined) return 'null';
    return String(value);
  }
  return '...';
}

/** The local that a target is, or whose struct holds the field that it is. */
function rootLocal(target: BoundLValue): LocalSymbol | undefined {
  let current: BoundExpression = target as BoundExpression;
  while (current.kind === 'field') current = current.receiver;
  return current.kind === 'local' ? current.local : undefined;
}

/** The labeled statements a statement starts with, as `L: M: statement` has both labels. */
function labeledChain(statement: BoundStatement): Extract<BoundStatement, { kind: 'labeled' }>[] {
  const chain: Extract<BoundStatement, { kind: 'labeled' }>[] = [];
  for (let current = statement; current.kind === 'labeled'; current = current.statement) chain.push(current);
  return chain;
}

function withoutLocals(state: State, locals: readonly LocalSymbol[]): State {
  if (state === 'unreachable' || locals.length === 0) return state;
  return new Set([...state].filter((local) => !locals.includes(local)));
}

/** The goto targets a statement holds, its labels and switch sections, which a jump to them never leaves it for. */
function labelsWithin(statement: BoundStatement): Set<object> {
  const found = new Set<object>();
  // A goto's target is a reference to a statement elsewhere, which a cycle of `goto case` would revisit.
  const seen = new Set<object>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) for (const item of node) visit(item);
    else if (isBoundNode(node) && node.kind !== 'lambda' && node.kind !== 'goto' && !seen.has(node)) {
      seen.add(node);
      addTargets(node, found);
      for (const value of Object.values(node)) visit(value);
    }
  };
  visit(statement);
  return found;
}

function isBoundNode(node: unknown): node is { kind?: string } {
  return node !== null && typeof node === 'object' && Object.getPrototypeOf(node) === Object.prototype;
}

function addTargets(node: { kind?: string }, found: Set<object>): void {
  if (node.kind === 'labeled') found.add((node as Extract<BoundStatement, { kind: 'labeled' }>).label);
  if (node.kind === 'switch' && 'sections' in node)
    for (const section of (node as { sections: object[] }).sections) found.add(section);
}
