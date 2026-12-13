import { CompileError } from '../interpreter/diagnostics';
import type { BoundArgument, BoundDeconstructTarget, BoundExpression, BoundLValue } from './bound';
import { isValueType } from './types';
import { isVariable } from './variables';

/**
 * The operands an expression evaluates through `evaluate`, in the order it evaluates them, which an `await` among
 * them must keep. A variable's operands are those that finding its storage evaluates. The expressions that order
 * their operands themselves (`&&`, `?:`, `??`, `?.`, a switch, a compound assignment's operation) are run by the
 * suspending executor case by case, and the unsafe ones cannot contain an `await` (CS4004).
 */
// code-gauge-allow functionNcss -- One case per kind of expression with operands.
export function operandsOf(expression: BoundExpression): BoundExpression[] {
  switch (expression.kind) {
    case 'field': {
      return [expression.receiver];
    }
    case 'element': {
      return [expression.array, ...expression.indices];
    }
    case 'property':
    case 'call': {
      return [...(expression.receiver ? [expression.receiver] : []), ...argumentOperands(expression.args)];
    }
    case 'invokeDelegate': {
      return [expression.target, ...argumentOperands(expression.args)];
    }
    case 'new': {
      return argumentOperands(expression.args);
    }
    case 'late': {
      return argumentOperands(expression.operands);
    }
    case 'newArray': {
      return [...expression.sizes, ...(expression.elements ?? [])];
    }
    case 'newDelegate': {
      return expression.receiver ? [expression.receiver] : [];
    }
    case 'unary':
    case 'convert':
    case 'is':
    case 'as':
    case 'refType':
    case 'refValue': {
      return [expression.operand];
    }
    case 'binary': {
      return [expression.left, expression.right];
    }
    case 'throw':
    case 'with':
    case 'switch': {
      return [expression.value];
    }
    case 'tuple': {
      return expression.elements;
    }
    case 'concat': {
      return expression.parts;
    }
    case 'interpolated': {
      return expression.parts.flatMap((part) => (typeof part === 'string' ? [] : [part.value]));
    }
    case 'sequence': {
      return [...expression.sideEffects, expression.value];
    }
    case 'assign':
    case 'eventAccessor': {
      return [...variableOperands(expression.target), expression.value];
    }
    case 'compoundAssign':
    case 'increment':
    case 'refAssign':
    case 'makeRef': {
      return variableOperands(expression.target);
    }
    case 'refFieldAssign': {
      return [expression.field.receiver, ...variableOperands(expression.target)];
    }
    // C# evaluates a deconstruction's targets before its value, which every target is assigned from afterwards.
    case 'deconstructAssign': {
      return [...deconstructionOperands(expression.targets), expression.value];
    }
    case 'implicitIndex': {
      return expression.setup;
    }
    // A ref conditional read as a value takes the variable it chooses, as a ref target does.
    case 'refConditional': {
      return variableOperands(expression);
    }
    default: {
      return withoutOperands(expression);
    }
  }
}

/** The expression kinds whose operands {@link operandsOf} lists. */
type OperandKind =
  | 'field'
  | 'element'
  | 'property'
  | 'call'
  | 'invokeDelegate'
  | 'new'
  | 'late'
  | 'newArray'
  | 'newDelegate'
  | 'unary'
  | 'convert'
  | 'is'
  | 'as'
  | 'refType'
  | 'refValue'
  | 'binary'
  | 'throw'
  | 'with'
  | 'switch'
  | 'tuple'
  | 'concat'
  | 'interpolated'
  | 'sequence'
  | 'assign'
  | 'eventAccessor'
  | 'compoundAssign'
  | 'increment'
  | 'refAssign'
  | 'makeRef'
  | 'refFieldAssign'
  | 'deconstructAssign'
  | 'implicitIndex'
  | 'refConditional';

/** The expressions with no operands to run before them, or that order their operands themselves. */
function withoutOperands(expression: Exclude<BoundExpression, { kind: OperandKind }>): BoundExpression[] {
  switch (expression.kind) {
    case 'await':
    case 'logical':
    case 'userLogical':
    case 'conditional':
    case 'coalesce':
    case 'conditionalAccess':
    case 'lambda':
    case 'constant':
    case 'default':
    case 'local':
    case 'staticField':
    case 'this':
    case 'typeOf':
    case 'utf8':
    case 'compoundOperand':
    case 'unbound':
    case 'addressOf':
    case 'deref':
    case 'fixedAddress':
    case 'pointerArith':
    case 'pointerCompare':
    case 'pointerDiff':
    case 'stackalloc': {
      return [];
    }
    default: {
      const unknown: never = expression;
      return unknown;
    }
  }
}

export function argumentOperands(args: BoundArgument[]): BoundExpression[] {
  const order = (args as { sourceOrder?: readonly number[] }).sourceOrder;
  const ordered = order
    ? [...order.map((index) => args[index]), ...args.filter((_arg, index) => !order.includes(index))]
    : args;
  return ordered.flatMap((arg) => (arg.kind === 'refArgument' ? variableOperands(arg.target) : [arg]));
}

export function variableOperands(target: BoundLValue): BoundExpression[] {
  switch (target.kind) {
    case 'field': {
      return holderOperands(target.receiver);
    }
    case 'element': {
      return [target.array, ...target.indices];
    }
    case 'property': {
      return [...(target.receiver ? holderOperands(target.receiver) : []), ...argumentOperands(target.args)];
    }
    case 'call': {
      return [...(target.receiver ? [target.receiver] : []), ...argumentOperands(target.args)];
    }
    case 'invokeDelegate': {
      return [target.target, ...argumentOperands(target.args)];
    }
    case 'deref': {
      return [target.pointer];
    }
    case 'refValue': {
      return [target.operand];
    }
    case 'refConditional': {
      // Only the branch the condition picks runs, so a branch's operands cannot run ahead of the condition.
      if (hasSuspension(target.whenTrue) || hasSuspension(target.whenFalse))
        throw new CompileError([
          { row: target.row, message: 'ref 条件式の分岐の中の `await`は、この採点環境では使えません。' },
        ]);
      return [target.condition];
    }
    case 'local':
    case 'staticField':
    case 'this':
    case 'discard': {
      return [];
    }
    default: {
      const unknown: never = target;
      return unknown;
    }
  }
}

/**
 * The operands of a variable's holder: a struct variable is storage the member lives in, found by its own operands, while
 * another holder's object is read as an operand.
 */
function holderOperands(holder: BoundExpression): BoundExpression[] {
  // An object initializer's object is held by the initializer itself, which has no operands to run first.
  if (holder.kind === 'compoundOperand') return [];
  if (!isValueType(holder.type) || !isVariable(holder, false)) return [holder];
  // An element indexed from the end is found by its lowering's setup; every other kind that `isVariable` accepts is a
  // `BoundLValue`.
  return holder.kind === 'implicitIndex' ? holder.setup : variableOperands(holder as BoundLValue);
}

/** The operands of a deconstruction's targets, from left to right, nested ones included. */
export function deconstructionOperands(targets: BoundDeconstructTarget): BoundExpression[] {
  if (targets.kind === 'single') return targets.target ? variableOperands(targets.target) : [];
  return targets.elements.flatMap((element) => deconstructionOperands(element));
}

/** Whether a part of a bound tree suspends. */
export function hasSuspension(node: unknown): boolean {
  if (typeof node !== 'object' || node === null) return false;
  if ((node as { suspends?: true }).suspends) return true;
  if (Array.isArray(node)) return node.some(hasSuspension);
  if (Object.getPrototypeOf(node) !== Object.prototype) return false;
  return Object.entries(node).some(([key, value]) => key !== 'type' && hasSuspension(value));
}
