import type { Position } from './ast';
import type { BoundExpression } from './bound';
import type { BindContext } from './convertBinder';
import type { ExpressionBinder } from './expressionBinder';
import { type ArrayType, type MethodSymbol, type Type } from './types';

/** The parts of an interpolated string, its literal texts and its holes bound to their natural types. */
export type InterpolationParts = Extract<BoundExpression, { kind: 'interpolated' }>['parts'];

/**
 * An interpolated string bound as a `string`, which a conversion to another type (C# spec §10.2.5) binds again from its
 * parts: where it and each hole are, and where it is bound.
 */
export interface InterpolationSource {
  parts: InterpolationParts;
  position: Position;
  holes: Position[];
  context: BindContext;
  /** Whether it is a `+` chain of interpolated strings, which converts to a handler but not to FormattableString. */
  isChain?: true;
}

/** The kind of interpolated string conversion to a type: to FormattableString or IFormattable. */
export function interpolationTargetOf(target: Type): 'formattable' | undefined {
  if (target.kind !== 'named') return undefined;
  const name = target.symbol.fullName;
  return target.symbol.isLibrary && (name === 'System.FormattableString' || name === 'System.IFormattable')
    ? 'formattable'
    : undefined;
}

/**
 * Converts an interpolated string to FormattableString or IFormattable as Roslyn lowers it: a call of
 * `FormattableStringFactory.Create` with the composite format of the parts and the holes as an object array.
 */
export function bindFormattable(
  binder: ExpressionBinder,
  source: InterpolationSource,
  target: Type,
  row: number
): BoundExpression {
  const factory = binder.library.typeNamed('System.Runtime.CompilerServices.FormattableStringFactory');
  const create = factory.methods.find((method) => method.name === 'Create') as MethodSymbol;
  let format = '';
  const elements: BoundExpression[] = [];
  for (const part of source.parts) {
    if (typeof part === 'string') {
      format += part.replaceAll('{', '{{').replaceAll('}', '}}');
      continue;
    }
    const alignment = part.alignment === undefined ? '' : `,${part.alignment}`;
    format += `{${elements.length}${alignment}${part.format === undefined ? '' : `:${part.format}`}}`;
    elements.push(binder.convert(part.value, binder.objectType, row));
  }
  const arrayType: ArrayType = { kind: 'array', element: binder.objectType, rank: 1 };
  const call: BoundExpression = {
    kind: 'call',
    method: create,
    receiver: undefined,
    args: [
      binder.constant(format, binder.stringType, row),
      {
        kind: 'newArray',
        arrayType,
        sizes: [binder.constant(elements.length, binder.intType, row)],
        elements,
        type: arrayType,
        row,
      },
    ],
    typeArgs: [],
    owner: factory.declaredType,
    isVirtual: false,
    type: create.returnType,
    row,
  };
  return binder.convert(call, target, row);
}
