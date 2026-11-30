import type { Expr } from './ast';
import type { Checker } from './checker';
import { normalize } from './infer';
import { compileError } from './items';
import { shallow, UNIT } from './types';

/**
 * Rejects writing through a `*mut` pointer cast from a `&` reference (`*(&x as *const T as *mut T) = v`, or
 * `&mut *p` of it), as rustc's deny-by-default `invalid_reference_casting` does: it follows the pointer through the
 * variables bound to it and the `as` casts between pointers, and the pointer must start from a `&` reference.
 */
export function rejectReferenceCastWrite(c: Checker, place: Expr, write: 'assign' | 'borrow'): void {
  if (place.kind !== 'unary' || place.op !== '*') return;
  let pointer = initializer(c, place.operand);
  const end = normalize(shallow(pointer.ty ?? UNIT));
  if (end.kind !== 'adt' || end.def.builtin !== 'MutPtr') return;
  // Casts between pointers and the variables bound to them alternate (`let p = &x as *const T; p as *mut T`).
  while (pointer.kind === 'cast' && pointer.type.kind === 'pointer') pointer = initializer(c, pointer.operand);
  const start = normalize(shallow(pointer.ty ?? UNIT));
  if (start.kind !== 'ref' || start.mutable) return;
  compileError(
    place.span,
    write === 'assign'
      ? '& の参照から作った生ポインタを通して書き換えることは、未定義動作です（invalid_reference_casting）。UnsafeCell を使ってください。'
      : '& の参照から作った生ポインタを &mut の参照にすることは、未定義動作です（invalid_reference_casting）。UnsafeCell を使ってください。'
  );
}

/**
 * The expression a value comes from: a block's tail (`unsafe { p as *mut T }`), or what a variable is bound to by
 * `let`, in turn. A `mut` variable may be assigned another value later, so it is where the search stops.
 */
function initializer(c: Checker, expr: Expr): Expr {
  let current = expr;
  for (;;) {
    if (current.kind === 'block' && current.tail) {
      current = current.tail;
      continue;
    }
    const res = current.kind === 'path' ? c.annotations.paths.get(current) : undefined;
    const local = res?.kind === 'local' || res?.kind === 'capture' ? res.local : undefined;
    const init = local && !local.mutable ? c.annotations.letInitializers.get(local) : undefined;
    if (!init) return current;
    current = init;
  }
}
