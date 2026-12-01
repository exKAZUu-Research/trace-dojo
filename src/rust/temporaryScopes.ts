import type { ExecutionBudget } from '../interpreter/limits';
import type { Annotations } from './annotations';
import type { Block, Expr } from './ast';
import { constInteger } from './constExpressions';
import { constantNeedsDrop } from './constLint';
import { normalize } from './infer';
import { type AdtDef, integerConst, intMin, shallow } from './types';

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
