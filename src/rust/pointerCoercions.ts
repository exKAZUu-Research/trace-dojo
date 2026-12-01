import type { Span } from './ast';
import type { Checker } from './checker';
import { normalize, type Unifier } from './infer';
import { compileError } from './items';
import { autoderefSteps, type DerefStep } from './methods';
import { sameType, shallow, type Type } from './types';

/**
 * How a value of type `a` coerces to the raw pointer type `t`: `'fromRef'` when a reference becomes the pointer
 * (`&T` → `*const T`, `&mut [T; N]` → `*mut [T]`), `'pointer'` when a raw pointer stays one (`*mut T` → `*const T`,
 * `*const [T; N]` → `*const [T]`), or undefined when none applies.
 */
export function pointerCoercion(unifier: Unifier, a: Type, t: Type): 'fromRef' | 'pointer' | undefined {
  if (t.kind !== 'adt' || (t.def.builtin !== 'ConstPtr' && t.def.builtin !== 'MutPtr')) return undefined;
  const toMutable = t.def.builtin === 'MutPtr';
  if (a.kind === 'ref')
    return (!toMutable || a.mutable) && pointsTo(unifier, a.target, t.args[0]) ? 'fromRef' : undefined;
  return isRawPointer(a) && keepsPointer(unifier, a, t) ? 'pointer' : undefined;
}

export function isRawPointer(type: Type): type is Type & { kind: 'adt' } {
  return type.kind === 'adt' && (type.def.builtin === 'MutPtr' || type.def.builtin === 'ConstPtr');
}

export function pinnedReferenceUnsizes(
  unifier: Unifier,
  from: Type & { kind: 'ref' },
  to: Type & { kind: 'ref' }
): boolean {
  if (to.mutable && !from.mutable) return false;
  const source = normalize(shallow(from.target));
  const target = normalize(shallow(to.target));
  if (target.kind === 'dyn') return !sameType(source, target);
  if (source.kind === 'array' && target.kind === 'slice') return unifier.tryUnify(source.elem, target.elem);
  return unsizesCellArray(unifier, source, target);
}

export function referenceDerefSteps(
  c: Checker,
  from: Type & { kind: 'ref' },
  to: Type & { kind: 'ref' },
  span: Span
): DerefStep | undefined {
  // Trait object coercions use unsizing alone, without deref.
  const steps = autoderefSteps(c.program, from.target).slice(0, shallow(to.target).kind === 'dyn' ? 1 : undefined);
  const step = steps.find(
    ({ type }) => c.unifier.tryUnify(type, to.target) || unsizesCellArray(c.unifier, type, to.target)
  );
  if (step && to.mutable) {
    for (const [index, deref] of step.derefs.entries()) {
      if (deref === 'ref') compileError(span, '共有参照の先は書き換えられません。');
      if (deref === 'user') c.requireTrait(steps[index].type, 'DerefMut', span);
    }
  }
  return step;
}

/** Whether a raw pointer coerces to another: `*mut` to `*const`, or to a slice of the array it points to. */
function keepsPointer(unifier: Unifier, a: Type & { kind: 'adt' }, t: Type & { kind: 'adt' }): boolean {
  if (a.def.builtin === 'ConstPtr' && t.def.builtin === 'MutPtr') return false;
  const pointee = normalize(shallow(a.args[0]));
  if (pointee.kind === 'array' && normalize(shallow(t.args[0])).kind === 'slice') {
    return pointsTo(unifier, pointee, t.args[0]);
  }
  return a.def.builtin !== t.def.builtin && unifier.tryUnify(a.args[0], t.args[0]);
}

/** Whether a pointer to `from` may point to `to`: the same type, or an array's elements as a slice. */
function pointsTo(unifier: Unifier, from: Type, to: Type): boolean {
  if (unifier.tryUnify(from, to)) return true;
  const array = normalize(shallow(from));
  const slice = normalize(shallow(to));
  return array.kind === 'array' && slice.kind === 'slice' && unifier.tryUnify(array.elem, slice.elem);
}

/** The cells a `Box`, `Rc` or reference may unsize through (`Rc<RefCell<dyn Trait>>`, `&RefCell<[T]>`). */
const CELLS = new Set(['RefCell', 'Mutex', 'RwLock']);

/** Whether a `RefCell` or `Mutex` of an array unsizes to one of a slice (`&RefCell<[T; N]>` to `&RefCell<[T]>`). */
function unsizesCellArray(unifier: Unifier, from: Type, to: Type): boolean {
  const { source, target, cell } = unsizedTargets(from, to);
  return cell && source.kind === 'array' && target.kind === 'slice' && unifier.tryUnify(source.elem, target.elem);
}

export function unsizedTargets(from: Type, to: Type): { source: Type; target: Type; cell: boolean } {
  const source = normalize(shallow(from));
  const target = normalize(shallow(to));
  if (
    source.kind === 'adt' &&
    target.kind === 'adt' &&
    source.def === target.def &&
    CELLS.has(source.def.builtin ?? '')
  ) {
    return { source: normalize(shallow(source.args[0])), target: normalize(shallow(target.args[0])), cell: true };
  }
  return { source, target, cell: false };
}
