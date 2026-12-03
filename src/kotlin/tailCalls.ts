import { type Block, type Expression, type FunctionBody, isShortCircuit } from './ast';
import type { Frame } from './runtime';
import type { Value } from './values';

/** A call of a `tailrec` function by itself in tail position, which starts the function over in the same frame. */
export class TailCallSignal {
  constructor(
    readonly frame: Frame,
    readonly args: Value[]
  ) {}
}

/** The code a tail call cannot leave from, whose calls are not the function's own result. */
const OPAQUE_KINDS = new Set(['lambda', 'anonymousFunction', 'object', 'try', 'class', 'function']);

/**
 * The calls in tail position of a function's body: whose result is the function's, as the value of `return` or of an
 * expression body, through branches and parentheses, and the last statement of a `Unit` function's block.
 */
export function tailCallsOf(body: FunctionBody, name: string, returnsUnit: boolean): Set<Expression> {
  const calls = new Set<Expression>();
  if (body.kind === 'expression') recordTailExpression(body.expression, calls);
  else if (returnsUnit) recordTailBlock(body.block, calls);
  visitFunctionReturns(body, name, (expression) => recordTailExpression(expression, calls));
  return calls;
}

function recordTailExpression(expression: Expression, calls: Set<Expression>): void {
  switch (expression.kind) {
    case 'call': {
      calls.add(expression);
      break;
    }
    case 'parenthesized': {
      recordTailExpression(expression.expression, calls);
      break;
    }
    case 'binary': {
      if (isShortCircuit(expression)) recordTailExpression(expression.right, calls);
      break;
    }
    case 'if': {
      recordTailBlock(expression.thenBranch, calls);
      if (expression.elseBranch) recordTailBlock(expression.elseBranch, calls);
      break;
    }
    case 'when': {
      for (const entry of expression.entries) recordTailBlock(entry.body, calls);
      break;
    }
    default: {
      break;
    }
  }
}

function recordTailBlock(block: Block, calls: Set<Expression>): void {
  const last = block.statements.at(-1);
  if (last?.kind === 'expressionStatement') recordTailExpression(last.expression, calls);
}

function visitFunctionReturns(node: unknown, name: string, consume: (expression: Expression) => void): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) visitFunctionReturns(child, name, consume);
    return;
  }
  const { kind } = node as { kind?: string };
  if (kind !== undefined && OPAQUE_KINDS.has(kind)) return;
  if (kind === 'return') {
    const { value, label } = node as Extract<Expression, { kind: 'return' }>;
    if (value && (label === undefined || label === name)) consume(value);
  }
  for (const child of Object.values(node)) visitFunctionReturns(child, name, consume);
}
