import type { ExecutionBudget } from '../interpreter/limits';
import type { Span } from './ast';
import { disjointProjections } from './loanSlices';
import type { RVar } from './regions';

/** A variable of the program, or a temporary that holds a value while an expression is evaluated. */
export type Var = number;

/** A place rooted in a variable; its projections are field names and indexes, `*` for a deref, `[]` for any element, and
 * those `loanSlices` makes for a slice pattern's elements. */
export interface Place {
  root: Var;
  proj: readonly string[];
}

/**
 * How a point uses a place: reads it (or borrows it shared), writes it shallowly (assigns it), writes it deeply
 * (borrows it mutably or modifies it), moves out of it, or ends its storage.
 */
export type AccessKind = 'read' | 'write' | 'deep' | 'move' | 'storageDead';

export interface Access {
  place: Place;
  kind: AccessKind;
  span: Span;
  /** A two-phase borrow that this access activates, which does not conflict with itself. */
  activates?: Loan;
}

export interface Loan {
  place: Place;
  mutable: boolean;
  region: RVar;
  span: Span;
  point: number;
  /** For a two-phase borrow, the point that activates it, before which it only reserves the place. */
  activation?: number;
  /** A borrow a closure takes of what it captures. */
  captured?: boolean;
  /** rustc's fake shallow borrow of a place a match tests, which conflicts only with what contains the place. */
  shallow?: boolean;
}

export interface Point {
  succ: number[];
  uses: Var[];
  defs: Var[];
  /** Checked against the loans in scope before the point creates its own. */
  accesses: Access[];
  /** Places the point overwrites, which ends the loans of them. */
  kills: Place[];
  gens: Loan[];
}

export interface LoanError {
  span: Span;
  message: string;
}

export class LoanGraph {
  readonly points: Point[] = [];
  readonly names: string[] = [];
  /** The regions of the references in each variable's type, which contain the points where the variable is live. */
  readonly varRegions: RVar[][] = [];
  readonly dropLive = new Map<Var, string[][]>();
  /** Variables whose scope end runs a destructor, not only ends their storage. */
  readonly dropGlue = new Set<Var>();
  readonly dropStores: { point: number; place: Place; regions: RVar[] }[] = [];
  regionCount = 0;
  /** Regions that contain the whole function: those of parameters, captures, the return value, and `'static`. */
  readonly universal = new Set<RVar>();
  /** `[sup, sub]`: region `sup` contains region `sub`. */
  readonly outlives: [RVar, RVar][] = [];
  /**
   * `[sup, sub]`: region `sup` of a call's `impl Trait + 'a` result outlives `sub`, the callee's `'a`, by that bound,
   * though the result also holds the borrows of every input.
   */
  readonly itemBounds: [RVar, RVar][] = [];

  constructor(private readonly budget: ExecutionBudget) {}

  newVar(name: string): Var {
    this.budget.spend();
    this.names.push(name);
    this.varRegions.push([]);
    return this.names.length - 1;
  }

  /** Records the parts of a variable whose drop uses their regions, and whether its scope end runs a destructor. */
  setDrops(v: Var, slots: string[][], glue: boolean): void {
    if (slots.length > 0) this.dropLive.set(v, slots);
    if (glue) this.dropGlue.add(v);
  }

  newRegion(): RVar {
    this.budget.spend();
    return this.regionCount++;
  }

  newPoint(): number {
    this.budget.spend();
    this.points.push({ succ: [], uses: [], defs: [], accesses: [], kills: [], gens: [] });
    return this.points.length - 1;
  }

  /** Checks every access against the loans in scope where it happens, as rustc's NLL borrow checker does. */
  check(errors: LoanError[]): void {
    const loans = this.points.flatMap((point) => point.gens);
    if (loans.length === 0) return;
    const reachable = this.reachable();
    const inScope = this.loansInScope(loans, reachable);
    for (const [index, point] of this.points.entries()) {
      if (!reachable[index]) continue;
      for (const access of point.accesses) {
        this.budget.spend(loans.length);
        const loan = loans.find(
          (candidate, loanIdx) => inScope[index].has(loanIdx) && conflicts(candidate, access, index)
        );
        if (loan) errors.push(this.conflictError(loan, access));
      }
    }
  }

  /**
   * The loans in scope on entry to each point: those created on a path to it, along which their regions contain every
   * point and nothing overwrote the borrowed place.
   */
  // code-gauge-allow functionCognitiveComplexity -- The forward dataflow of rustc's `Borrows` analysis.
  // code-gauge-allow functionNcss -- The forward dataflow of rustc's `Borrows` analysis.
  private loansInScope(loans: Loan[], reachable: boolean[]): BitSet[] {
    this.budget.spend(2 * loans.length * this.points.length);
    const preds = this.points.map((): number[] => []);
    for (const [index, point] of this.points.entries()) for (const succ of point.succ) preds[succ].push(index);
    const regions = this.regions(preds, reachable);
    const loanIndex = new Map(loans.map((loan, index) => [loan, index]));
    const killed = this.points.map((point) => {
      const set = new BitSet(loans.length);
      for (const [index, loan] of loans.entries()) if (killsLoan(point, loan)) set.add(index);
      return set;
    });
    // The loans whose regions do not contain each point, which end there.
    const outOfRegion = this.points.map((_, index) => {
      const set = new BitSet(loans.length);
      for (const [loanIdx, loan] of loans.entries()) if (!regions[loan.region].has(index)) set.add(loanIdx);
      return set;
    });
    const inScope = this.points.map(() => new BitSet(loans.length));
    const outScope = this.points.map(() => new BitSet(loans.length));
    let changed = true;
    while (changed) {
      changed = false;
      for (const [index, point] of this.points.entries()) {
        if (!reachable[index]) continue;
        this.budget.spend(Math.ceil(loans.length / 32) * (preds[index].length + 1));
        const state = new BitSet(loans.length);
        for (const pred of preds[index]) state.unionWith(outScope[pred]);
        state.subtract(outOfRegion[index]);
        inScope[index] = state;
        const out = state.clone();
        out.subtract(killed[index]);
        for (const loan of point.gens) out.add(loanIndex.get(loan) as number);
        if (!out.equals(outScope[index])) {
          outScope[index] = out;
          changed = true;
        }
      }
    }
    return inScope;
  }

  private reachable(): boolean[] {
    const seen = this.points.map(() => false);
    const stack = this.points.length > 0 ? [0] : [];
    while (stack.length > 0) {
      this.budget.spend();
      const index = stack.pop() as number;
      if (seen[index]) continue;
      seen[index] = true;
      stack.push(...this.points[index].succ);
    }
    return seen;
  }

  /** The points each region contains: where variables of types with it are live, and what it outlives. */
  // code-gauge-allow functionCognitiveComplexity -- Region liveness follows scope paths and the outlives relation.
  private regions(preds: number[][], reachable: boolean[]): BitSet[] {
    const liveIn = this.liveness();
    const words = Math.ceil(this.points.length / 32);
    this.budget.spend(this.regionCount * words + this.points.length * this.names.length);
    const regions = Array.from({ length: this.regionCount }, () => new BitSet(this.points.length));
    for (const [index, live] of liveIn.entries()) {
      for (const v of live.values()) for (const region of this.varRegions[v]) regions[region].add(index);
    }
    for (const store of this.dropStores) {
      if (!reachable[store.point]) continue;
      const owners = this.borrowedOwners(store.regions, store.place.root);
      for (const index of this.dropLiveness(store.place, store.point, preds, reachable, owners)) {
        for (const region of store.regions) regions[region].add(index);
      }
    }
    for (const region of this.universal) regions[region].fill();
    let changed = true;
    while (changed) {
      this.budget.spend(this.outlives.length * words);
      changed = false;
      for (const [sup, sub] of this.outlives) if (regions[sup].unionWith(regions[sub])) changed = true;
    }
    return regions;
  }

  /**
   * The points where a value stored at a point may still be dropped. On top of its own drops while initialized, rustc's
   * cleanup path after each destructor run in its scope drops it again even after a move, so a holder moved out
   * (`it.count()`) still keeps its borrows live at the drop, while it is stored, of an owner with drop glue it borrows
   * from (`let it; { let v2 = vec![]; it = show(&v2); }`), but not at the plain `StorageDead` of an `i32`.
   */
  private dropLiveness(
    place: Place,
    definition: number,
    preds: number[][],
    reachable: boolean[],
    owners: ReadonlySet<Var>
  ): Set<number> {
    const { definitions, moves, ends, drops } = this.dropEvents(place, reachable);
    const initialized = this.forward(
      definition,
      (index) => !definitions.has(index) && !moves.has(index) && !ends.has(index)
    );
    const stored = this.forward(definition, (index) => !definitions.has(index) && !ends.has(index));
    const live = this.backward(
      [...drops].filter((drop) => initialized.has(drop)),
      preds,
      (pred) => initialized.has(pred) && !definitions.has(pred) && !moves.has(pred) && !ends.has(pred)
    );
    // rustc drops an overwritten value in a `Drop` terminator before the assignment, where the value is no longer live,
    // so its borrows end there unless the new value holds them.
    for (const drop of drops) if (!ends.has(drop)) live.delete(drop);
    const unwinds = [...stored].filter((index) => !ends.has(index) && this.dropsOwner(index, owners));
    for (const index of this.backward(
      unwinds,
      preds,
      (pred) => stored.has(pred) && !definitions.has(pred) && !ends.has(pred)
    )) {
      live.add(index);
    }
    return live;
  }

  /** The points reached from a point's successors, going on past those that `through` lets pass. */
  private forward(from: number, through: (index: number) => boolean): Set<number> {
    const pending = [...this.points[from].succ];
    const reached = new Set<number>();
    while (pending.length > 0) {
      this.budget.spend();
      const index = pending.pop()!;
      if (reached.has(index)) continue;
      reached.add(index);
      if (through(index)) pending.push(...this.points[index].succ);
    }
    return reached;
  }

  /** The points from which one of `starts` is reached through predecessors that `through` lets pass. */
  private backward(starts: number[], preds: number[][], through: (index: number) => boolean): Set<number> {
    const pending = [...starts];
    const reached = new Set<number>();
    while (pending.length > 0) {
      this.budget.spend();
      const index = pending.pop()!;
      if (reached.has(index)) continue;
      reached.add(index);
      for (const pred of preds[index]) if (through(pred)) pending.push(pred);
    }
    return reached;
  }

  /** The variables other than `holder` that the loans flowing into a stored value's regions borrow. */
  private borrowedOwners(stored: readonly RVar[], holder: Var): Set<Var> {
    const subs = new Map<RVar, RVar[]>();
    for (const [sup, sub] of this.outlives) subs.set(sup, [...(subs.get(sup) ?? []), sub]);
    const targets = new Set(stored);
    const reaches = (region: RVar): boolean => {
      const pending = [region];
      const seen = new Set<RVar>();
      while (pending.length > 0) {
        this.budget.spend();
        const next = pending.pop()!;
        if (targets.has(next)) return true;
        if (seen.has(next)) continue;
        seen.add(next);
        pending.push(...(subs.get(next) ?? []));
      }
      return false;
    };
    const loans = this.points.flatMap((point) => point.gens);
    return new Set(
      loans.filter((loan) => loan.place.root !== holder && reaches(loan.region)).map(({ place }) => place.root)
    );
  }

  /** Whether a point runs the destructor of one of `owners`. */
  private dropsOwner(index: number, owners: ReadonlySet<Var>): boolean {
    return this.points[index].accesses.some(
      (access) =>
        access.kind === 'storageDead' &&
        owners.has(access.place.root) &&
        access.place.proj.length === 0 &&
        this.dropGlue.has(access.place.root)
    );
  }

  // code-gauge-allow functionCognitiveComplexity -- Move, overwrite, and scope exit each change destruction liveness.
  private dropEvents(
    place: Place,
    reachable: boolean[]
  ): {
    definitions: Set<number>;
    moves: Set<number>;
    ends: Set<number>;
    drops: Set<number>;
  } {
    const definitions = new Set<number>();
    const moves = new Set<number>();
    const ends = new Set<number>();
    const drops = new Set<number>();
    this.budget.spend(this.points.length);
    for (const [index, point] of this.points.entries()) {
      if (!reachable[index]) continue;
      this.budget.spend(point.accesses.length);
      if (point.defs.includes(place.root)) definitions.add(index);
      for (const access of point.accesses) {
        if (access.place.root !== place.root || !isPrefix(access.place.proj, place.proj)) continue;
        if (access.kind === 'storageDead' || access.kind === 'write') drops.add(index);
        if (access.kind === 'storageDead') ends.add(index);
        if (access.kind === 'move') moves.add(index);
        if (access.kind === 'write') definitions.add(index);
      }
    }
    return { definitions, moves, ends, drops };
  }

  private liveness(): BitSet[] {
    const words = Math.ceil(this.names.length / 32);
    this.budget.spend(this.points.length * words);
    const liveIn = this.points.map(() => new BitSet(this.names.length));
    let changed = true;
    while (changed) {
      changed = false;
      for (let index = this.points.length - 1; index >= 0; index--) {
        const point = this.points[index];
        this.budget.spend(words * (point.succ.length + 1));
        const live = new BitSet(this.names.length);
        for (const succ of point.succ) live.unionWith(liveIn[succ]);
        for (const v of point.defs) live.delete(v);
        for (const v of point.uses) live.add(v);
        if (!live.equals(liveIn[index])) {
          liveIn[index] = live;
          changed = true;
        }
      }
    }
    return liveIn;
  }

  /** Whether a region must contain one that spans the whole function (`'static`, a parameter's or the result's). */
  private outlivesFunction(region: RVar): boolean {
    const seen = new Set([region]);
    const pending = [region];
    for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
      if (this.universal.has(current)) return true;
      for (const [sup, sub] of this.outlives) {
        if (sup === current && !seen.has(sub)) {
          seen.add(sub);
          pending.push(sub);
        }
      }
    }
    return false;
  }

  /**
   * A borrow that must last the whole function (into `thread::spawn`'s closure, a returned or boxed `dyn Fn`), which
   * rustc reports as E0373 or E0597: no later use keeps it, but where it goes outlives the variable.
   */
  private outlivingBorrowError(loan: Loan, access: Access, name: string): LoanError {
    const scopeEnd = access.span.row + 1;
    // A closure's own capture is fixed by moving the variable in.
    if (loan.captured) {
      return {
        span: loan.span,
        message: `${name} は ${scopeEnd} 行目でスコープの外に出てなくなりますが、それを借りたクロージャはもっと長く使われることがあります。|| の前に move を付けて、${name} をクロージャに移してください。`,
      };
    }
    return {
      span: loan.span,
      message: `${name} は ${scopeEnd} 行目でスコープの外に出てなくなりますが、${loan.span.row + 1} 行目で借りた参照は、それより長く使われるもの（スレッドに渡すクロージャや関数の戻り値など）に渡されています。`,
    };
  }

  private conflictError(loan: Loan, access: Access): LoanError {
    const label = this.names[loan.place.root];
    const name = label === '{temp}' ? 'この値' : label;
    const row = loan.span.row + 1;
    switch (access.kind) {
      case 'storageDead': {
        if (this.outlivesFunction(loan.region)) return this.outlivingBorrowError(loan, access, name);
        return {
          span: loan.span,
          message:
            access.span.row === loan.span.row
              ? `${name} はこのあとすぐになくなるので、その参照を外へ持ち出せません。`
              : `${name} は ${access.span.row + 1} 行目でスコープの外に出てなくなりますが、${row} 行目で借りた参照がその後も使われます。`,
        };
      }
      case 'write': {
        return {
          span: access.span,
          message: `${name} は ${row} 行目で借りられていて、その参照がまだ使われるので、代入できません。`,
        };
      }
      case 'move': {
        return {
          span: access.span,
          message: `${name} は ${row} 行目で借りられていて、その参照がまだ使われるので、ムーブできません。`,
        };
      }
      default: {
        if (loan.mutable) {
          return {
            span: access.span,
            message: `${name} は ${row} 行目で &mut で借りられていて、その参照がまだ使われるので、${access.kind === 'deep' ? 'もう一度 &mut で借りられません' : '使えません'}。`,
          };
        }
        return {
          span: access.span,
          message: `${name} は ${row} 行目で & で借りられていて、その参照がまだ使われるので、書き換えられません。`,
        };
      }
    }
  }
}

function killsLoan(point: Point, loan: Loan): boolean {
  if (point.defs.includes(loan.place.root)) return true;
  for (const place of point.kills)
    if (place.root === loan.place.root && isPrefix(place.proj, loan.place.proj)) return true;
  for (const access of point.accesses) {
    if (access.kind === 'storageDead' && access.place.root === loan.place.root) return true;
  }
  return false;
}

function isPrefix(prefix: readonly string[], proj: readonly string[]): boolean {
  return prefix.length <= proj.length && prefix.every((elem, index) => elem === proj[index]);
}

/** Whether an access at a point conflicts with a loan in scope there, as rustc's `places_conflict` decides. */
function conflicts(loan: Loan, access: Access, at: number): boolean {
  if (loan.place.root !== access.place.root || access.activates === loan || withinShallowLoan(loan, access))
    return false;
  const borrowed = loan.place.proj;
  const accessed = access.place.proj;
  const common = Math.min(borrowed.length, accessed.length);
  for (let index = 0; index < common; index++) {
    const a = borrowed[index];
    const b = accessed[index];
    // A `Deref` impl's target (`&`) borrows its whole owner, and an element (`[]`) may be any of them.
    if (a === '&' || b === '&') break;
    if (disjointProjections(a, b)) return false;
  }
  // Assigning a place, or ending its storage, leaves alone what it refers to.
  const shallow = access.kind === 'write' || access.kind === 'storageDead';
  if (shallow && borrowed.length > accessed.length && borrowed.slice(accessed.length).includes('*')) return false;
  const reserved = loan.activation !== undefined && loan.point < at && at < loan.activation;
  if (access.kind === 'read') return loan.mutable && !reserved;
  return true;
}

/** A shallow borrow leaves alone what is inside the borrowed place. */
function withinShallowLoan(loan: Loan, access: Access): boolean {
  return loan.shallow === true && access.place.proj.length > loan.place.proj.length;
}

class BitSet {
  private words: Uint32Array;

  constructor(readonly size: number) {
    this.words = new Uint32Array((size + 31) >>> 5);
  }

  has(index: number): boolean {
    return (this.words[index >>> 5] & (1 << (index & 31))) !== 0;
  }

  add(index: number): void {
    this.words[index >>> 5] |= 1 << (index & 31);
  }

  delete(index: number): void {
    this.words[index >>> 5] &= ~(1 << (index & 31));
  }

  fill(): void {
    this.words.fill(0xff_ff_ff_ff);
  }

  /** Adds the members of another set, telling whether any were new. */
  unionWith(other: BitSet): boolean {
    let changed = false;
    for (let index = 0; index < this.words.length; index++) {
      const merged = (this.words[index] | other.words[index]) >>> 0;
      if (merged !== this.words[index]) {
        this.words[index] = merged;
        changed = true;
      }
    }
    return changed;
  }

  subtract(other: BitSet): void {
    for (let index = 0; index < this.words.length; index++) this.words[index] &= ~other.words[index];
  }

  equals(other: BitSet): boolean {
    return this.words.every((word, index) => word === other.words[index]);
  }

  clone(): BitSet {
    const copy = new BitSet(this.size);
    copy.words = new Uint32Array(this.words);
    return copy;
  }

  *values(): Generator<number> {
    for (let index = 0; index < this.size; index++) if (this.has(index)) yield index;
  }
}
