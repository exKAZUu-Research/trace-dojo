import type { BoundExpression, BoundLValue } from './bound';
import type { BindResult } from './memberBinder';
import { isValueType } from './types';

/**
 * Whether an expression denotes a variable, whose struct a member assignment or a method call changes in place: a
 * local, `this`, an array element, a static field, or a field of a class's instance or of a struct that is itself a
 * variable. With `readonlyIsValue`, a readonly field or reference is a value, which a method call changes a copy of.
 */
// code-gauge-allow functionNcss -- One case per kind of bound expression that the C# spec classifies as a variable.
export function isVariable(expression: BoundExpression, readonlyIsValue: boolean): boolean {
  switch (expression.kind) {
    case 'local': {
      // A `ref readonly` local and an `in` or `ref readonly` parameter refer to a variable that they may not change.
      return !(readonlyIsValue && expression.local.refKind === 'in');
    }
    case 'this': {
      return !(readonlyIsValue && expression.isReadonly);
    }
    case 'element':
    case 'deref':
    case 'refValue':
    case 'compoundOperand': {
      return true;
    }
    // `c ? ref a : ref b` is one of its sides, each a variable.
    case 'refConditional': {
      const sides = [expression.whenTrue, expression.whenFalse] as BoundExpression[];
      return sides.every((side) => isVariable(side, readonlyIsValue));
    }
    case 'staticField': {
      return !(readonlyIsValue && expression.field.isReadonly);
    }
    case 'implicitIndex': {
      return isVariable(expression.access, readonlyIsValue);
    }
    case 'call': {
      return expression.method.returnsByRef === 'ref';
    }
    case 'invokeDelegate': {
      return expression.returnsByRef === 'ref';
    }
    case 'property': {
      return expression.property.returnsByRef === 'ref';
    }
    case 'field': {
      if (readonlyIsValue && expression.field.isReadonly) return false;
      const receiver = expression.receiver.type;
      return (
        !(receiver.kind === 'named' && receiver.symbol.isValueType) || isVariable(expression.receiver, readonlyIsValue)
      );
    }
    default: {
      return false;
    }
  }
}

/**
 * Whether a variable is fixed, so that `&` takes its address without a `fixed` statement: a local or value parameter,
 * a field of a struct that is fixed, or what a pointer points to, except an element of a movable fixed-size buffer
 * (C# spec §24.4).
 */
export function isFixedVariable(expression: BoundExpression): boolean {
  switch (expression.kind) {
    case 'local': {
      // A ref parameter or ref local may refer to a movable variable.
      return expression.local.refKind === undefined;
    }
    case 'deref': {
      // An element of a fixed-size buffer, `s.buf[i]`, lies where the buffer does.
      let pointer = expression.pointer;
      while (pointer.kind === 'pointerArith') pointer = pointer.pointer;
      return isFixedBufferAccess(pointer) ? isFixedVariable((pointer as { target: BoundExpression }).target) : true;
    }
    case 'field': {
      return isValueType(expression.receiver.type) && isFixedVariable(expression.receiver);
    }
    default: {
      return false;
    }
  }
}

/** Whether an expression names a fixed-size buffer, which gives a pointer to its first element. */
export function isFixedBufferAccess(expression: BindResult): boolean {
  return expression.kind === 'addressOf' && expression.target.kind === 'field' && !!expression.target.field.fixedBuffer;
}

/**
 * The block depth of what a reference refers to, by the shapes `refContextOf` follows: a local's own, the deeper of a
 * ref conditional's two, a value-type receiver's for its field, a call's narrowest `ref` argument's, a value
 * parameter's outermost block's, and 0 for a parameter passed by reference, an element, or a heap field.
 */
export function referentDepth(target: BoundLValue): number {
  switch (target.kind) {
    case 'local': {
      // A parameter passed by reference outlives the method's blocks; one passed by value lives as its outermost
      // block's locals do.
      if (target.local.isParameter) return target.local.refKind ? 0 : target.local.scopeDepth;
      return target.local.isRefLocal ? target.local.refScopeDepth : target.local.scopeDepth;
    }
    case 'call':
    case 'invokeDelegate': {
      // A reference a call returns lives as long as the narrowest variable it was passed by reference.
      return Math.max(0, ...target.args.map((arg) => (arg.kind === 'refArgument' ? referentDepth(arg.target) : 0)));
    }
    case 'refConditional': {
      return Math.max(referentDepth(target.whenTrue), referentDepth(target.whenFalse));
    }
    case 'field': {
      const { receiver } = target;
      if (target.field.byRef || !isValueType(receiver.type) || !['local', 'field'].includes(receiver.kind)) return 0;
      return referentDepth(receiver as BoundLValue);
    }
    default: {
      return 0;
    }
  }
}
