import type { ExecutionBudget } from '../interpreter/limits';
import type { Annotations, LocalVar } from './annotations';
import type { Block, Expr, Stmt } from './ast';
import { forEachDirect } from './astWalk';
import { suspendedOperands } from './temporaryScopes';
import { shallow, type Type } from './types';

export function coroutineStorage(
  body: Expr,
  reached: ReadonlyMap<Block, Set<LocalVar>>,
  sites: ReadonlyMap<Block, LocalVar[]>,
  annotations: Annotations,
  budget: ExecutionBudget
): { common: Type[]; variants: Type[][] } {
  if (reached.size === 0) return { common: [], variants: [] };
  const shared = sharedLocals(reached, sites, budget);
  const uses = new SuspensionUses(body, annotations, budget);
  const common = new Set<LocalVar>();
  const states = new Map<Block, Type[]>();
  for (const [block, locals] of reached) {
    const fields: Type[] = [];
    budget.spend(1 + locals.size);
    for (const local of locals) {
      if (!uses.needsStorage(local, block)) continue;
      if (shared.has(local)) common.add(local);
      else fields.push(local.type);
    }
    states.set(block, fields);
  }
  suspendedOperands(body, states, annotations, budget);
  return { common: [...common].map(({ type }) => type), variants: [...states.values()] };
}

function sharedLocals(
  reached: ReadonlyMap<Block, Set<LocalVar>>,
  sites: ReadonlyMap<Block, LocalVar[]>,
  budget: ExecutionBudget
): Set<LocalVar> {
  const scoped = new Set<LocalVar>();
  const shared = new Set<LocalVar>();
  for (const block of reached.keys()) {
    const locals = sites.get(block) ?? [];
    budget.spend(1 + locals.length);
    // A local still in scope at another await can coexist with that state's locals between the two awaits.
    for (const local of locals) {
      if (scoped.has(local)) shared.add(local);
      scoped.add(local);
    }
  }
  return shared;
}

class SuspensionUses {
  private readonly uses = new Map<LocalVar, number>();
  private readonly awaits = new Map<Block, number>();
  private position = 0;
  private mayRepeat = false;

  constructor(
    body: Expr,
    private readonly annotations: Annotations,
    private readonly budget: ExecutionBudget
  ) {
    this.visit(body);
  }

  needsStorage(local: LocalVar, site: Block): boolean {
    if (!plainCopy(local.type, this.budget)) return true;
    const last = this.uses.get(local);
    return last !== undefined && (this.mayRepeat || last > (this.awaits.get(site) ?? 0));
  }

  private visit(expr: Expr, copy = false): void {
    this.budget.spend();
    this.position++;
    switch (expr.kind) {
      case 'block': {
        this.visitBlock(expr);
        return;
      }
      case 'path': {
        this.visitLocal(expr, copy);
        return;
      }
      case 'closure': {
        const captures = this.annotations.closures.get(expr)?.context.captures ?? [];
        this.budget.spend(captures.length);
        for (const local of captures) this.uses.set(local, Infinity);
        return;
      }
      case 'index': {
        const array = expr.operand.ty && shallow(expr.operand.ty).kind === 'array';
        this.visit(expr.operand, copy && array === true);
        this.visit(expr.index);
        return;
      }
      case 'loop':
      case 'for':
      case 'while': {
        this.mayRepeat ||= expr.kind !== 'loop' || !expr.isBlock;
        break;
      }
    }
    forEachDirect(expr, (child) => this.visit(child));
  }

  private visitBlock(block: Block): void {
    for (const stmt of block.stmts) this.visitStatement(stmt);
    if (block.isAwait) this.awaits.set(block, this.position);
    else if (block.tail) this.visit(block.tail);
  }

  private visitStatement(stmt: Stmt): void {
    if (stmt.kind === 'expr') this.visit(stmt.expr);
    if (stmt.kind !== 'let') return;
    const copy = stmt.pattern.kind === 'binding' && !stmt.pattern.byRef;
    if (stmt.init) this.visit(stmt.init, copy);
    if (stmt.else) this.visit(stmt.else);
  }

  private visitLocal(expr: Extract<Expr, { kind: 'path' }>, copy: boolean): void {
    const resolved = this.annotations.paths.get(expr);
    if (resolved?.kind !== 'local' && resolved?.kind !== 'capture') return;
    const last = this.uses.get(resolved.local) ?? 0;
    this.uses.set(resolved.local, copy ? Math.max(last, this.position) : Infinity);
  }
}

function plainCopy(type: Type, budget: ExecutionBudget): boolean {
  let t = shallow(type);
  while (t.kind === 'array') {
    budget.spend();
    t = shallow(t.elem);
  }
  return t.kind === 'int' || t.kind === 'float' || t.kind === 'char' || t.kind === 'bool';
}
