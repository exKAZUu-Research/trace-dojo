import type { FnContext } from './annotations';
import type { Expr, Span } from './ast';
import type { Checker } from './checker';
import { compileError } from './items';
import type { Type } from './types';

export interface LoopContext {
  label: string | undefined;
  isBlock?: boolean;
  inWhileCondition?: boolean;
  breakType: Type | undefined;
  breakValues?: [Expr, Type][];
  broke?: boolean;
  context: FnContext;
}

export function inLoop<T>(
  c: Checker,
  label: string | undefined,
  breakType: Type | undefined,
  run: (loop: LoopContext) => T,
  isBlock = false
): T {
  return withLoopScope(c, { label, breakType, context: c.body.fn, isBlock }, run);
}

export function inWhileCondition<T>(c: Checker, run: () => T): T {
  return withLoopScope(c, { label: undefined, breakType: undefined, context: c.body.fn, inWhileCondition: true }, run);
}

function withLoopScope<T>(c: Checker, loop: LoopContext, run: (loop: LoopContext) => T): T {
  c.body.loops.push(loop);
  try {
    return run(loop);
  } finally {
    c.body.loops.pop();
  }
}

export function findLoop(c: Checker, label: string | undefined, span: Span, keyword: string): LoopContext {
  for (let index = c.body.loops.length - 1; index >= 0; index--) {
    const loop = c.body.loops[index];
    if (loop.context !== c.body.fn) break;
    if (loop.inWhileCondition) {
      if (label === undefined) {
        compileError(span, `while の条件に ${keyword} を書くときは、ラベルを指定してください（E0590）。`);
      }
      continue;
    }
    if (label === undefined ? !loop.isBlock : loop.label === label) return loop;
  }
  if (label !== undefined) compileError(span, `ラベル '${label} のループが見つかりません。`);
  return compileError(span, `${keyword} は、ループの中にだけ書けます。`);
}
