import type { TypeParameterSymbol } from './symbols';
import type { KType } from './types';

type Position = TypeParameterSymbol['variance'];

// code-gauge-allow functionCognitiveComplexity -- Each kind of type determines how variance reaches its children.
export function findVarianceConflict(
  type: KType,
  position: Position,
  parameters: ReadonlySet<TypeParameterSymbol>
): { parameter: TypeParameterSymbol; position: Position } | undefined {
  switch (type.kind) {
    case 'param': {
      const { param } = type;
      if (
        param.variance !== 'inv' &&
        param.variance !== position &&
        parameters.has(param) &&
        !type.allowsUnsafeVariance
      )
        return { parameter: param, position };
      return undefined;
    }
    case 'class': {
      for (const [index, argument] of type.args.entries()) {
        if (argument.variance === 'star') continue;
        const variance = argument.variance === 'inv' ? type.cls.typeParameters[index].variance : argument.variance;
        const conflict = findVarianceConflict(argument.type, compose(position, variance), parameters);
        if (conflict) return conflict;
      }
      return type.outer && findVarianceConflict(type.outer, position, parameters);
    }
    case 'function': {
      const inputs = [...type.params];
      if (type.receiver) inputs.push(type.receiver);
      for (const input of inputs) {
        const conflict = findVarianceConflict(input, compose(position, 'in'), parameters);
        if (conflict) return conflict;
      }
      return findVarianceConflict(type.returnType, position, parameters);
    }
    default: {
      return undefined;
    }
  }
}

function compose(position: Position, variance: Position): Position {
  if (position === 'inv' || variance === 'inv') return 'inv';
  return position === variance ? 'out' : 'in';
}
