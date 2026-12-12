import type { TypeContext } from './binderBase';
import type { BoundStatement, LabelSymbol } from './bound';
import { type LocalSymbol, type MethodSymbol, type NamedType, type Type } from './types';

/**
 * The undoing of what a speculative binding declares, recorded while {@link speculatively} runs one: the names, locals,
 * and captures that scopes gain, which the binding's result does not keep.
 */
let undoLog: (() => void)[] | undefined;

/** Runs a binding whose declarations are dropped afterwards, as a probe of an expression's type must leave none. */
export function speculatively<T>(run: () => T): T {
  const outer = undoLog;
  const own: (() => void)[] = [];
  undoLog = own;
  try {
    return run();
  } finally {
    undoLog = outer;
    for (const undo of own.toReversed()) undo();
  }
}

function recordUndo(undo: () => void): void {
  undoLog?.push(undo);
}

/** Adds an item to a list that a speculative binding takes it from again, as a queue of checks made after binding. */
export function pushUndoably<T>(list: T[], item: T): void {
  list.push(item);
  recordUndo(() => {
    list.splice(list.lastIndexOf(item), 1);
  });
}

/** A map whose additions a speculative binding undoes, as a scope's names or a binder's caches of bound syntax. */
export class ScopeMap<K, V> extends Map<K, V> {
  override set(key: K, value: V): this {
    const had = this.has(key);
    const previous = this.get(key);
    super.set(key, value);
    recordUndo(() => (had ? super.set(key, previous as V) : super.delete(key)));
    return this;
  }
}

/** A weak map whose additions a speculative binding undoes, as a binder's caches of bound syntax. */
export class ScopeWeakMap<K extends object, V> extends WeakMap<K, V> {
  override set(key: K, value: V): this {
    const had = this.has(key);
    const previous = this.get(key);
    super.set(key, value);
    recordUndo(() => (had ? super.set(key, previous as V) : super.delete(key)));
    return this;
  }
}

/** A set whose additions a speculative binding undoes. */
class ScopeSet<T> extends Set<T> {
  override add(value: T): this {
    if (!this.has(value)) recordUndo(() => super.delete(value));
    return super.add(value);
  }
}

/** A list whose additions a speculative binding undoes. */
class ScopeList<T> extends Array<T> {
  static override get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  override push(...items: T[]): number {
    const length = super.push(...items);
    recordUndo(() => {
      this.length -= items.length;
    });
    return length;
  }
}

/** The function whose body is being bound: a method, an accessor, a lambda, or a local function. */
export class FunctionScope {
  /** The types that the `return` statements of a lambda return, from which its return type is inferred. */
  readonly returnTypes: Type[] = [];
  /** Whether a `return` statement returned a value, for lambdas whose return type is inferred. */
  returnsValue = false;
  /** The locals of enclosing functions that this function reads or writes. */
  readonly captures: Set<LocalSymbol> = new ScopeSet<LocalSymbol>();
  /** How many loops and switch statements enclose the statement being bound, which `break` may leave. */
  breakDepth = 0;
  /** How many loops enclose the statement being bound, which `continue` may continue. */
  continueDepth = 0;
  /** How many catch clauses enclose the statement being bound, where `throw;` may rethrow. */
  catchDepth = 0;
  /** How many finally blocks enclose the statement being bound, which control may not leave. */
  finallyDepth = 0;
  /** The scope around each finally block being bound, innermost last, which a `goto` out of the block leaves. */
  readonly finallyScopes: LocalScope[] = [];
  /** How many unsafe blocks enclose the statement being bound, where `yield return` may not stand. */
  unsafeBlockDepth = 0;
  /** How many lock statements enclose the statement being bound, where `await` may not stand. */
  lockDepth = 0;
  /** How many catch filters the code being bound is in, where `await` is an error (CS7094). */
  filterDepth = 0;
  /** How many try blocks with catch clauses enclose the statement being bound, where `yield return` may not stand. */
  tryWithCatchDepth = 0;
  /** Whether the function is a lambda that a query clause lowers to, where `await` is an error (CS1995). */
  isQuery = false;
  /** Whether a lambda's function is an anonymous method (`delegate { }`), which Roslyn's messages name as one. */
  isAnonymousMethod = false;
  /** For an iterator, the type of the values its `yield return` statements produce. */
  iteratorElementType: Type | undefined;
  /** The switch statements around the statement being bound, innermost last, which `goto case` jumps within. */
  readonly switches: PendingSwitch[] = [];

  // code-gauge-allow functionParameterCount -- The values that the operation needs, which share no object.
  constructor(
    readonly method: MethodSymbol,
    readonly outer: FunctionScope | undefined,
    /** The names in scope, which a type's field initializers, written in the parts of a partial type, set per field. */
    public typeContext: TypeContext,
    /** The return type, or undefined for a lambda whose return type is being inferred. */
    public returnType: Type | undefined,
    /** Whether `this` is unavailable, as in static members and static lambdas. */
    readonly isStatic: boolean,
    /** The type that `this` has, in instance members. */
    readonly thisType: NamedType | undefined,
    readonly kind: 'member' | 'lambda' | 'localFunction' | 'initializer'
  ) {}

  get locals(): LocalSymbol[] {
    return this.method.locals;
  }

  addLocal(local: LocalSymbol): void {
    local.slot = this.method.locals.length;
    local.owner = this.method;
    this.method.locals.push(local);
    recordUndo(() => {
      this.method.locals.pop();
    });
  }
}

/** A switch statement being bound, with the `goto case` and `goto default` statements to aim once its sections exist. */
export interface PendingSwitch {
  governingType: Type;
  /** How many finally blocks the switch is in, which a `goto case` stays in. */
  finallyDepth: number;
  gotos: { statement: Extract<BoundStatement, { kind: 'goto' }>; value: unknown; row: number; text: string }[];
}

/** A block's names: its locals and local functions, and the names declared later in it, which may not be used yet. */
export class LocalScope {
  readonly variables: Map<string, LocalSymbol> = new ScopeMap<string, LocalSymbol>();
  readonly localFunctions: Map<string, MethodSymbol> = new ScopeMap<string, MethodSymbol>();
  /** The names a block declares anywhere in it, which hide outer names from its start. */
  readonly declaredLater: Set<string> = new ScopeSet<string>();
  readonly locals: LocalSymbol[] = new ScopeList<LocalSymbol>();
  /** The labels of the block's statements, which `goto` in the block and the blocks inside it may jump to. */
  readonly labels: Map<string, LabelSymbol> = new ScopeMap<string, LabelSymbol>();

  constructor(
    readonly parent: LocalScope | undefined,
    readonly owner: FunctionScope
  ) {}

  /** Finds a name from the innermost scope out, telling which function's scope holds it. */
  lookup(
    name: string
  ): { local?: LocalSymbol; localFunction?: MethodSymbol; scope: LocalScope; isDeclaredLater: boolean } | undefined {
    for (const scope of this.chain()) {
      const local = scope.variables.get(name);
      if (local) return { local, scope, isDeclaredLater: false };
      const localFunction = scope.localFunctions.get(name);
      if (localFunction) return { localFunction, scope, isDeclaredLater: false };
      if (scope.declaredLater.has(name)) return { scope, isDeclaredLater: true };
    }
    return undefined;
  }

  /** This scope and the scopes around it, innermost first. */
  *chain(): Generator<LocalScope> {
    yield this;
    for (let scope = this.parent; scope; scope = scope.parent) yield scope;
  }

  /**
   * Whether an enclosing scope of the same function declares the name, before or after this scope, since a name's scope
   * is its whole block. A lambda's or local function's locals and parameters may hide an enclosing function's (since
   * C# 8).
   */
  isDeclaredOutside(name: string): boolean {
    for (let scope = this.parent; scope && scope.owner === this.owner; scope = scope.parent) {
      if (scope.variables.has(name) || scope.localFunctions.has(name) || scope.declaredLater.has(name)) return true;
    }
    return false;
  }
}

/** Makes a function and those around it up to a local's owner capture the local, returning whether any did not yet. */
export function captureUpToOwner(fn: FunctionScope, local: LocalSymbol): boolean {
  let isChanged = false;
  for (
    let current: FunctionScope | undefined = fn;
    current && current.method !== local.owner;
    current = current.outer
  ) {
    if (current.captures.has(local)) continue;
    current.captures.add(local);
    const wasCaptured = local.isCaptured;
    local.isCaptured = true;
    recordUndo(() => (local.isCaptured = wasCaptured));
    isChanged = true;
  }
  return isChanged;
}

/** The type parameter of a name that the enclosing method or types declare, from the innermost out. */
export function typeParameterNamed(name: string, typeContext: TypeContext): Type | undefined {
  for (const parameter of typeContext.methodTypeParameters.toReversed())
    if (parameter.name === name) return parameter.type;
  for (let type = typeContext.type; type; type = type.containing) {
    const parameter = type.typeParameters.find((candidate) => candidate.name === name);
    if (parameter) return parameter.type;
  }
  return undefined;
}

/** How many blocks of a function enclose a scope, counting the scope itself. */
export function depthOf(scope: LocalScope): number {
  let depth = 0;
  for (let current: LocalScope | undefined = scope; current?.owner === scope.owner; current = current.parent) depth++;
  return depth;
}
