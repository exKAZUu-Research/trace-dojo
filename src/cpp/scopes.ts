import type { ConstantLocation, Expr } from './expr';
import type { LibraryTemplate } from './library/registry';
import type { Exec, Frame, LocalInfo } from './runtime';
import type { Syntax } from './syntax';
import {
  type ClassInfo,
  type FieldInfo,
  type FunctionInfo,
  type GlobalInfo,
  sameType,
  type StaticFieldInfo,
  type Type,
} from './types';
import type { Box, Value } from './values';

export interface ConstantReference {
  value?: number | bigint;
  foldedValue?: number | bigint;
  constantLocation?: ConstantLocation;
}

export type Entity =
  | {
      kind: 'local';
      local: LocalInfo;
      isReference: boolean;
      isConstexpr?: boolean;
      constant?: number | bigint;
      foldedValue?: number | bigint;
      /** The value of a constexpr array or object, which constant evaluation reads in place of the variable's. */
      constantStore?: Box;
      constantReference?: ConstantReference;
      staticStorage?: GlobalInfo;
    }
  | { kind: 'global'; global: GlobalInfo; isReference: boolean; constant?: number | bigint }
  | { kind: 'functions'; functions: FunctionInfo[] }
  /** A member; `folded` is the value of a lambda's capture of a constant, which reads use in place of the member. */
  | { kind: 'field'; field: FieldInfo; folded?: Pick<Expr, 'constant' | 'foldedValue'> }
  | { kind: 'staticField'; field: StaticFieldInfo }
  /**
   * A name that declarations of several scopes give, which clang++ cannot choose between: the program's and
   * `using namespace std;`'s, or those of the qualified `candidates`, which namespaces nominated together declare.
   */
  | { kind: 'ambiguous'; name: string; candidates?: string[] }
  | { kind: 'class'; cls: ClassInfo }
  | { kind: 'hiddenClass'; cls: ClassInfo }
  | { kind: 'type'; type: Type }
  | { kind: 'template'; template: LibraryTemplate }
  /** A library object or constant, such as `std::cout` or `INT_MAX`. */
  | { kind: 'value'; make: (row: number) => Expr }
  /** A namespace the program defines, or `std` when `ns` is undefined. */
  | { kind: 'namespace'; name: string; ns?: NamespaceInfo }
  /** A template parameter pack, or a function parameter pack, whose elements an expansion (`xs...`) uses. */
  | { kind: 'pack'; items: Entity[] }
  /** A library name the interpreter leaves out, such as `std::thread`. */
  | { kind: 'unsupported'; feature: string };

/**
 * A declaration of automatic variables in a block, with what makes its variables when a jump passes it: false when
 * one of them needs initialization, which no jump may bypass (C++20 [stmt.dcl]p3).
 */
export interface BlockDeclaration {
  node: Syntax;
  enter: Exec | false;
}

export class Scope {
  readonly names = new Map<string, Entity>();
  isTryBlock = false;
  usesStd = false;
  usesStdLiterals = false;
  /** The namespaces `using namespace` directives in this scope nominate, whose names unqualified lookup finds. */
  readonly usings: NamespaceInfo[] = [];
  /** The variables declared in this block whose destruction has an effect, by slot. */
  readonly destructibles = new Map<number, (frame: Frame, value: Value) => void>();
  /** The slots of the variables declared in this block, which go out of scope with it. */
  readonly slots: number[] = [];
  /** The slots of the block's static variables, whose storage outlives the block. */
  readonly statics: number[] = [];
  /** The block's declarations of automatic variables, in order, which a `goto` may jump past. */
  readonly declarations: BlockDeclaration[] = [];
  /** The variables declared in this block that a `return` may still return without copying (clang's return slots). */
  readonly returnSlots = new Set<LocalInfo>();
  /**
   * The variable the `return` statements compiled in this block return without copying; false when one of them
   * must copy, and undefined before any.
   */
  namedReturn: LocalInfo | false | undefined;

  constructor(readonly conflictingDeclarations?: ReadonlyMap<string, Entity>) {}
}

/** What a lambda's body sees of the scopes around it: the variables it captures and the enclosing object. */
export interface CaptureLookup {
  /** What a name denotes in the enclosing scopes, as a member of the closure when the lambda captures it. */
  lookup(name: string): Entity | undefined;
  /** The enclosing object, which the body's `this` and implicit member accesses use, when the lambda captures it. */
  thisObject(row: number): Expr | undefined;
  /** Whether the enclosing object the lambda's body uses is const, capturing it when the lambda may. */
  isThisConst(row: number): boolean | undefined;
  readonly closure: ClassInfo;
  /** Whether the lambda's call operator is const, which makes its copies of captured variables const. */
  readonly callOperatorIsConst: boolean;
  /** The class of the object `this` denotes in the lambda, which enclosing lambdas pass on from a member function. */
  readonly enclosingClass: ClassInfo | undefined;
  /** The function the lambda is written in, whose friendships its body has. */
  readonly enclosingFunction: FunctionInfo | undefined;
}

export class FunctionContext {
  readonly locals: LocalInfo[] = [];
  readonly scopes: Scope[] = [new Scope()];
  slotCount = 0;
  loopDepth = 0;
  switchDepth = 0;
  /** The locals that a `return` returns without copying, which the result shares (NRVO). */
  readonly namedReturns = new Set<LocalInfo>();
  /** The labels of the function's statements, by name, with their rows and the declarations in scope there. */
  readonly labels = new Map<string, { row: number; declarations: readonly BlockDeclaration[] }>();
  /**
   * The labels the function's `goto` statements jump to, with their rows, the declarations in scope there, and
   * whether the jump only enters blocks, which the interpreter can do, rather than a loop or a branch of an `if`.
   */
  readonly gotos: {
    label: string;
    row: number;
    declarations: ReadonlySet<BlockDeclaration>;
    isReachable: boolean;
  }[] = [];
  /** The labels each statement list around the statement compiled now may jump to, the innermost last. */
  readonly enclosingLabels: ReadonlyMap<string, number>[] = [];

  /** The scopes around a local class, whose names its member functions see after their own. */
  readonly outerScopes: Scope[] = [];
  /** The `auto` return type the function declares, which every `return` must deduce the same type from. */
  autoReturn: Type | undefined;
  captures: CaptureLookup | undefined;
  /** Whether the statement compiled now is the discarded branch of an `if constexpr`, which never runs. */
  isDiscarding = false;

  /** @param returnType The function's return type, which its first `return` decides when it is `auto`. */
  constructor(
    readonly fn: FunctionInfo | undefined,
    readonly cls: ClassInfo | undefined,
    public returnType: Type
  ) {}

  /** The context of a local class's member declarations, which see the names of the function's blocks. */
  static classBody(enclosing: FunctionContext): FunctionContext {
    const context = new FunctionContext(undefined, undefined, enclosing.returnType);
    context.outerScopes.push(...enclosing.scopes.toReversed(), ...enclosing.outerScopes);
    return context;
  }

  get scope(): Scope {
    return this.scopes.at(-1) as Scope;
  }

  declarationsInScope(): BlockDeclaration[] {
    return this.scopes.flatMap((scope) => scope.declarations);
  }

  get isConstMember(): boolean {
    return this.fn?.isConst === true;
  }

  get isStaticContext(): boolean {
    return !this.cls || this.fn?.isStatic === true;
  }

  declareLocal(name: string, type: Type, isParameter: boolean): LocalInfo {
    const local: LocalInfo = { name, slot: this.slotCount++, type, isParameter };
    this.locals.push(local);
    this.scope.slots.push(local.slot);
    if (!isParameter && type.kind !== 'reference') this.scope.returnSlots.add(local);
    return local;
  }

  /**
   * Notes a `return` statement, which returns `local` by name or else another value, choosing the variables whose
   * returns skip the copy as clang++ does at every optimization level (its `Scope::updateNRVOCandidate`): a
   * variable qualifies while no `return` in the scopes it is visible in returns something else.
   */
  noteReturn(local: LocalInfo | undefined): void {
    let canSkipCopy = false;
    for (const scope of this.scopes) {
      const hasSlot = local !== undefined && scope.returnSlots.has(local);
      scope.returnSlots.clear();
      if (hasSlot) {
        scope.returnSlots.add(local);
        canSkipCopy = true;
      }
    }
    this.scope.namedReturn = canSkipCopy ? local : false;
  }

  /** Ends a block scope, passing what its `return` statements return on to the enclosing one (`Scope::applyNRVO`). */
  popScope(): void {
    const scope = this.scopes.pop() as Scope;
    this.applyNamedReturn(scope);
    if (scope.namedReturn !== undefined) this.scope.namedReturn = scope.namedReturn;
  }

  endBody(): void {
    this.applyNamedReturn(this.scopes[0]);
  }

  private applyNamedReturn(scope: Scope): void {
    const local = scope.namedReturn;
    if (local && scope.slots.includes(local.slot)) this.namedReturns.add(local);
  }

  lookupLocal(name: string, accept?: (entity: Entity) => boolean): Entity | undefined {
    for (let index = this.scopes.length - 1; index >= 0; index--) {
      const entity = this.scopes[index].names.get(name);
      if (entity && (!accept || accept(entity))) return entity;
    }
    // A local class sees the names of the enclosing blocks, but of their variables only the constexpr and static ones.
    for (const scope of this.outerScopes) {
      const entity = scope.names.get(name);
      const isVisible = entity?.kind !== 'local' || entity.isConstexpr || entity.staticStorage;
      if (entity && isVisible && (!accept || accept(entity))) return entity;
    }
  }

  /** Whether a name is an automatic variable of a block enclosing the local class this function is a member of. */
  namesEnclosingAutomatic(name: string): boolean {
    return this.outerScopes.some((scope) => {
      const entity = scope.names.get(name);
      return entity?.kind === 'local' && !entity.isConstexpr && !entity.staticStorage;
    });
  }
}

/** A namespace the program defines (`namespace geo { ... }`), whose declarations its scope holds. */
export class NamespaceInfo {
  readonly scope = new Scope();
  /** The inline namespaces in this one, whose members are members of this one too. */
  readonly inlineNamespaces: NamespaceInfo[] = [];

  constructor(
    readonly name: string,
    readonly parent: NamespaceInfo | undefined
  ) {}

  /** The name with the enclosing namespaces, such as `geo::detail`, which names its members in messages. */
  get qualifiedName(): string {
    return this.parent ? `${this.parent.qualifiedName}::${this.name}` : this.name;
  }

  /**
   * What `name` denotes as a qualified member of this namespace: its own and its inline namespaces' declarations, or
   * else those of the namespaces it nominates (C++20 [namespace.qual]p2).
   */
  member(name: string, seen = new Set<NamespaceInfo>()): Entity | undefined {
    if (seen.has(this)) return undefined;
    seen.add(this);
    return (
      this.declared(name, seen) ??
      combineEntities(
        name,
        this.scope.usings.map((ns) => [ns.member(name, seen), ns.qualifiedName])
      )
    );
  }

  /** What this namespace and its inline namespaces declare `name` as. */
  declared(name: string, seen = new Set<NamespaceInfo>([this])): Entity | undefined {
    return combineEntities(name, [
      [this.scope.names.get(name), this.qualifiedName],
      ...this.inlineNamespaces.map((inner): FoundEntity => [inner.member(name, seen), inner.qualifiedName]),
    ]);
  }
}

/** An entity a lookup found, with the qualified name of the namespace (`''` for the global one) that declares it. */
export type FoundEntity = readonly [Entity | undefined, string];

/**
 * What the declarations of `name` that one lookup finds in several namespaces denote together: their functions as one
 * overload set, the entity they all denote, or else an ambiguity (C++20 [basic.lookup]p1).
 */
export function combineEntities(name: string, found: readonly FoundEntity[]): Entity | undefined {
  const present = found.filter((item): item is readonly [Entity, string] => item[0] !== undefined);
  const [first] = present;
  if (!first || present.length === 1) return first?.[0];
  if (present.every(([entity]) => entity.kind === 'functions'))
    return {
      kind: 'functions',
      functions: [...new Set(present.flatMap(([entity]) => (entity.kind === 'functions' ? entity.functions : [])))],
    };
  if (present.every(([entity]) => sameEntity(entity, first[0]))) return first[0];
  const candidates = present.flatMap(([entity, place]) =>
    entity.kind === 'ambiguous' && entity.candidates ? entity.candidates : [`${place}::${name}`]
  );
  return { kind: 'ambiguous', name, candidates: [...new Set(candidates)] };
}

function sameEntity(a: Entity, b: Entity): boolean {
  if (a === b) return true;
  if (a.kind === 'namespace' && b.kind === 'namespace') return a.ns === b.ns;
  if (a.kind === 'class' && b.kind === 'class') return a.cls === b.cls;
  if (a.kind === 'template' && b.kind === 'template') return a.template === b.template;
  if (a.kind === 'global' && b.kind === 'global') return a.global === b.global;
  return a.kind === 'type' && b.kind === 'type' && sameType(a.type, b.type);
}
