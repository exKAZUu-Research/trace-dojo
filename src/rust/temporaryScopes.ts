import type { ExecutionBudget } from '../interpreter/limits';
import type { Annotations } from './annotations';
import type { Block, Condition, Expr, MacroCall, MatchArm, Pattern } from './ast';
import { forEachDirect } from './astWalk';
import { isPlaceExpr } from './compilerCommon';
import { constInteger } from './constExpressions';
import { constantNeedsDrop } from './constLint';
import { normalize } from './infer';
import { writtenType } from './natives/io';
import { typeAfter } from './regions';
import { type AdtDef, integerConst, intMin, ref, shallow, type Type } from './types';

export function suspendedOperands(
  body: Expr,
  sites: ReadonlyMap<Block, Type[]>,
  annotations: Annotations,
  budget: ExecutionBudget
): void {
  const visited: Type[][] = [];
  const addTypes = (held: Type[], start: number, end = visited.length): void => {
    if (held.length === 0) return;
    budget.spend((end - start) * held.length);
    for (let index = start; index < end; index++) {
      for (const type of held) visited[index].push(type);
    }
  };
  visitSuspensions(body, [], { sites, visited, annotations, budget, addTypes });
}

interface SuspensionAnalysis {
  sites: ReadonlyMap<Block, Type[]>;
  visited: Type[][];
  annotations: Annotations;
  budget: ExecutionBudget;
  addTypes: (held: Type[], start: number, end?: number) => void;
}

function visitSuspensions(expr: Expr, temporaries: Type[], analysis: SuspensionAnalysis): boolean {
  analysis.budget.spend();
  if (expr.kind === 'closure') return false;
  if (expr.kind === 'match') return visitMatchSuspensions(expr, temporaries, analysis);
  if ((expr.kind === 'if' || expr.kind === 'while') && expr.cond.kind === 'let') {
    return visitLetSuspensions(expr.cond, expr, temporaries, analysis);
  }
  if (expr.kind === 'macro' && 'format' in expr.macro && expr.macro.kind !== 'write') {
    const start = analysis.visited.length;
    const suspends = visitOperands(expr, [], analysis);
    if (suspends) analysis.addTypes(temporaries, start);
    return suspends;
  }
  return visitOperands(expr, temporaries, analysis);
}

function visitOperands(expr: Expr, temporaries: Type[], analysis: SuspensionAnalysis): boolean {
  const scoped = hasChildScopes(expr);
  const start = analysis.visited.length;
  const state = expr.kind === 'block' ? analysis.sites.get(expr) : undefined;
  if (state) analysis.visited.push(state);
  let suspends = !!state;
  const pending: Type[] = [];
  forEachDirect(expr, (child) => {
    const nested = scoped ? [] : temporaries;
    const childStart = analysis.visited.length;
    if (visitSuspensions(child, nested, analysis)) {
      analysis.addTypes(pending, childStart);
      suspends = true;
    }
    retainOperand(expr, child, analysis.annotations, nested, pending);
  });
  if (scoped && suspends) analysis.addTypes(temporaries, start);
  return suspends;
}

function visitMatchSuspensions(
  expr: Extract<Expr, { kind: 'match' }>,
  temporaries: Type[],
  analysis: SuspensionAnalysis
): boolean {
  const source = expr.scrutinee;
  let suspends = visitSuspensions(source, temporaries, analysis);
  const owner = temporaryType(source, analysis.annotations);
  const guarded = expr.arms.some((arm) => arm.guard);
  let retained = false;
  for (const arm of expr.arms) {
    const keepsOwner = guarded || !movesWholePattern(arm.pattern, analysis.annotations);
    retained ||= keepsOwner;
    const held: Type[] = [];
    const start = analysis.visited.length;
    const guard = visitGuardSuspensions(arm.guard, held, analysis);
    const bodyStart = analysis.visited.length;
    const body = visitSuspensions(arm.body, [], analysis);
    if (body) analysis.addTypes(held, bodyStart);
    if (owner) analysis.addTypes([owner], start, keepsOwner ? analysis.visited.length : bodyStart);
    if (guard || body) analysis.addTypes(temporaries, start);
    suspends ||= guard || body;
  }
  if (owner && retained) temporaries.push(owner);
  return suspends;
}

function visitGuardSuspensions(guard: MatchArm['guard'], held: Type[], analysis: SuspensionAnalysis): boolean {
  let suspends = false;
  for (const cond of guard ?? []) {
    const source = cond.kind === 'let' ? cond.value : cond.expr;
    const nested = cond.kind === 'let' ? held : [];
    const start = analysis.visited.length;
    if (visitSuspensions(source, nested, analysis)) {
      analysis.addTypes(held, start);
      suspends = true;
    }
    if (cond.kind === 'let' && !movesWholePattern(cond.pattern, analysis.annotations)) {
      const owner = temporaryType(source, analysis.annotations);
      if (owner) held.push(owner);
    }
  }
  return suspends;
}

function visitLetSuspensions(
  cond: Extract<Condition, { kind: 'let' }>,
  expr: Extract<Expr, { kind: 'if' | 'while' }>,
  temporaries: Type[],
  analysis: SuspensionAnalysis
): boolean {
  const held: Type[] = [];
  const start = analysis.visited.length;
  const condition = visitSuspensions(cond.value, held, analysis);
  const bodyStart = analysis.visited.length;
  const body = visitSuspensions(expr.kind === 'if' ? expr.consequent : expr.body, [], analysis);
  if (body) {
    const owner = temporaryType(cond.value, analysis.annotations);
    if (owner && !movesWholePattern(cond.pattern, analysis.annotations)) held.push(owner);
    analysis.addTypes(held, bodyStart);
  }
  const otherwise = expr.kind === 'if' && expr.else && visitSuspensions(expr.else, [], analysis);
  const suspends = Boolean(condition || body || otherwise);
  if (suspends) analysis.addTypes(temporaries, start);
  return suspends;
}

function temporaryType(source: Expr, annotations: Annotations): Type | undefined {
  return isPlaceExpr(source, annotations) ? undefined : source.ty;
}

function movesWholePattern(pattern: Pattern, annotations: Annotations): boolean {
  if (pattern.kind === 'or')
    return pattern.alternatives.every((alternative) => movesWholePattern(alternative, annotations));
  return pattern.kind === 'binding' && !pattern.byRef && annotations.bindings.has(pattern);
}

function retainOperand(
  parent: Expr,
  child: Expr,
  annotations: Annotations,
  temporaries: Type[],
  pending: Type[]
): void {
  if (!child.ty) return;
  const borrowed = operandBorrow(parent, child, annotations);
  if (borrowed || projectsOperand(parent, child)) {
    const owner = temporaryType(child, annotations);
    if (owner) temporaries.push(owner);
  }
  if (borrowed || retainsPreviousOperands(parent)) pending.push(borrowed ?? child.ty);
}

function projectsOperand(parent: Expr, child: Expr): boolean {
  return (
    (parent.kind === 'field' || parent.kind === 'index' || (parent.kind === 'unary' && parent.op === '*')) &&
    parent.operand === child
  );
}

function hasChildScopes(expr: Expr): boolean {
  if (expr.kind === 'binary') return expr.op === '&&' || expr.op === '||';
  return ['block', 'loop', 'while', 'for', 'if', 'match'].includes(expr.kind);
}

function operandBorrow(parent: Expr, child: Expr, annotations: Annotations): Type | undefined {
  if (!child.ty) return;
  if (parent.kind === 'ref') return ref(child.ty, parent.mutable);
  if (parent.kind === 'macro') return formatOperandBorrow(parent.macro, child, child.ty);
  if (parent.kind === 'binary' && ['==', '!=', '<', '<=', '>', '>='].includes(parent.op)) return ref(child.ty);
  if (parent.kind !== 'methodCall' || parent.receiver !== child) return;
  const receiver = annotations.methods.get(parent)?.receiver;
  if (receiver && receiver.autoref !== 'none') {
    return ref(typeAfter(child.ty, receiver.derefs) ?? child.ty, receiver.autoref === 'mut');
  }
}

function formatOperandBorrow(macro: MacroCall, child: Expr, type: Type): Type | undefined {
  if (macro.kind === 'write' && macro.target === child) return ref(writtenType(type), true);
  if (macro.kind === 'assert' && macro.cond === child) return;
  if ('format' in macro) return ref(type);
}

function retainsPreviousOperands(expr: Expr): boolean {
  switch (expr.kind) {
    case 'tuple':
    case 'array':
    case 'struct':
    case 'range':
    case 'call':
    case 'methodCall':
    case 'index':
    case 'assign':
    case 'compoundAssign': {
      return true;
    }
    case 'binary': {
      return expr.op !== '&&' && expr.op !== '||';
    }
    case 'macro': {
      return expr.macro.kind === 'vec' || expr.macro.kind === 'vecRepeat' || expr.macro.kind === 'dbg';
    }
    default: {
      return false;
    }
  }
}

// code-gauge-allow functionCognitiveComplexity -- Traverses the expression forms that extend temporary scopes.
// code-gauge-allow functionNcss -- Traverses the expression forms that extend temporary scopes.
export function markExtendedTemporaries(expr: Expr, annotations: Annotations, mark: (operand: Expr) => void): void {
  const visit = (child: Expr): void => markExtendedTemporaries(child, annotations, mark);
  switch (expr.kind) {
    case 'ref': {
      extendOperand(expr.operand, mark);
      visit(expr.operand);
      return;
    }
    case 'cast': {
      visit(expr.operand);
      return;
    }
    case 'array':
    case 'tuple': {
      for (const child of expr.elems) visit(child);
      return;
    }
    case 'struct': {
      for (const { value } of expr.fields) visit(value);
      return;
    }
    case 'call': {
      const callee = annotations.paths.get(expr.callee);
      if (callee?.kind === 'ctor' || (callee?.kind === 'fn' && callee.fn.nativeKey === 'std::pin::pin_value')) {
        for (const child of expr.args) visit(child);
      }
      return;
    }
    case 'block': {
      if (expr.tail) visit(expr.tail);
      return;
    }
    case 'loop': {
      // A labelled block (`'b: { &temp }`) is a loop that breaks with the block, whose tail extends as a block's does.
      const exit = expr.isBlock ? expr.body.stmts[0] : undefined;
      if (exit?.kind === 'expr' && exit.expr.kind === 'break' && exit.expr.value?.kind === 'block') {
        visit(exit.expr.value);
        // A `let` chain's `if` breaks with its consequent from within the `if`s of its conditions.
        if (expr.label?.startsWith('chain#')) visit(chainConsequent(exit.expr.value));
      }
      return;
    }
    case 'if': {
      if (expr.consequent.tail) visit(expr.consequent.tail);
      if (expr.else) visit(expr.else);
      return;
    }
    case 'match': {
      for (const arm of expr.arms) visit(arm.body);
    }
  }
}

function extendOperand(expr: Expr, mark: (operand: Expr) => void): void {
  mark(expr);
  if (
    expr.kind === 'ref' ||
    expr.kind === 'field' ||
    expr.kind === 'index' ||
    (expr.kind === 'unary' && expr.op === '*')
  ) {
    extendOperand(expr.operand, mark);
  }
}

// code-gauge-allow functionCognitiveComplexity -- Each kind has its own constant-promotion condition.
// code-gauge-allow functionNcss -- Each kind has its own constant-promotion condition.
export function promotable(
  expr: Expr,
  annotations: Annotations,
  budget: ExecutionBudget,
  dropImpls: ReadonlySet<AdtDef>
): boolean {
  budget.spend();
  const child = (value: Expr): boolean => promotable(value, annotations, budget, dropImpls);
  // A value with a destructor is never promoted, as the Rust Reference's rule for constant promotion says; what holds
  // one is decided by its parts, as `None` of an `Option<D>` has none.
  const type = expr.ty && normalize(shallow(expr.ty));
  if (
    (expr.kind === 'struct' || expr.kind === 'call' || expr.kind === 'path') &&
    type?.kind === 'adt' &&
    dropImpls.has(type.def)
  )
    return false;
  switch (expr.kind) {
    case 'int':
    case 'float':
    case 'bool':
    case 'char':
    case 'str': {
      return true;
    }
    case 'array':
    case 'tuple': {
      return expr.elems.every(child);
    }
    case 'arrayRepeat': {
      return child(expr.value) && child(expr.count);
    }
    case 'ref': {
      return !expr.mutable && child(expr.operand);
    }
    case 'unary': {
      return expr.op !== '*' && child(expr.operand);
    }
    case 'binary': {
      return promotableBinary(expr, annotations) && child(expr.left) && child(expr.right);
    }
    case 'block': {
      return expr.stmts.length === 0 && (!expr.tail || child(expr.tail));
    }
    case 'cast':
    case 'field': {
      return child(expr.operand);
    }
    case 'index': {
      const type = expr.operand.ty && normalize(shallow(expr.operand.ty));
      const index = promotionInteger(expr.index, annotations);
      return (
        type?.kind === 'array' && index !== undefined && index >= 0n && index < BigInt(type.len) && child(expr.operand)
      );
    }
    case 'struct': {
      return (!expr.base || child(expr.base)) && expr.fields.every(({ value }) => child(value));
    }
    case 'call': {
      return (
        expr.callee.kind === 'path' && annotations.paths.get(expr.callee)?.kind === 'ctor' && expr.args.every(child)
      );
    }
    case 'path': {
      const resolved = annotations.paths.get(expr);
      if (resolved?.kind === 'ctor' || resolved?.kind === 'builtinConst') return true;
      return resolved?.kind === 'const' && !constantNeedsDrop(resolved.def, annotations, budget, dropImpls);
    }
    default: {
      return false;
    }
  }
}

function promotableBinary(expr: Extract<Expr, { kind: 'binary' }>, annotations: Annotations): boolean {
  const type = expr.left.ty && normalize(shallow(expr.left.ty));
  if (expr.op === '&&' || expr.op === '||') return false;
  if (!type || !['int', 'float', 'bool', 'char'].includes(type.kind)) return false;
  if (type.kind !== 'int' || (expr.op !== '/' && expr.op !== '%')) return true;
  const divisor = promotionInteger(expr.right, annotations);
  if (divisor === undefined || divisor === 0n) return false;
  if (divisor !== -1n) return true;
  const dividend = promotionInteger(expr.left, annotations);
  return dividend !== undefined && dividend !== intMin(type.name);
}

function promotionInteger(expr: Expr, annotations: Annotations): bigint | undefined {
  if (expr.kind === 'int') return expr.value;
  if (expr.kind === 'unary' && expr.op === '-' && expr.operand.kind === 'int') return -expr.operand.value;
  const constant = annotations.paths.get(expr);
  if (constant?.kind === 'builtinConst') return integerConst(constant.name);
  if (constant?.kind !== 'const' || constant.type.kind !== 'int') return;
  const { def, type } = constant;
  const initializer = def.ast.value;
  if (!initializer) return;
  const params = new Map(def.impl?.params.map((param) => [param.name, param]));
  return constInteger(initializer, { module: def.module, params, selfType: def.impl?.selfType }, type);
}

/** The block a `let` chain's `if` gives when its conditions hold, which its innermost `if` breaks with. */
function chainConsequent(chain: Block): Expr {
  let current: Expr | undefined = chain.stmts[0]?.kind === 'expr' ? chain.stmts[0].expr : undefined;
  while (current?.kind === 'if') {
    const first: Block['stmts'][number] | undefined = current.consequent.stmts[0];
    current = first?.kind === 'expr' ? first.expr : undefined;
  }
  return current?.kind === 'break' && current.value ? current.value : { kind: 'tuple', elems: [], span: chain.span };
}
