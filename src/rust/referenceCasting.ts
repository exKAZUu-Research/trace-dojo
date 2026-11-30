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

/** The expression a variable is bound to by `let`, through the variables it names in turn. */
function initializer(c: Checker, expr: Expr): Expr {
  let current = expr;
  for (;;) {
    const res = current.kind === 'path' ? c.annotations.paths.get(current) : undefined;
    const init =
      res?.kind === 'local' || res?.kind === 'capture' ? c.annotations.letInitializers.get(res.local) : undefined;
    if (!init) return current;
    current = init;
  }
}
